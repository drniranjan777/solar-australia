import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { sql } from 'drizzle-orm';
import { formatLongDate, localIsoDate } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { JobRunnerService } from '../../core/jobs/job-runner.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import type { CredentialType } from '../../database/schema';
import { RoleRulesService } from '../roles/role-rules.service';
import { addDays } from './credential-status';
import { CREDENTIAL_TYPE_LABELS } from './credentials.service';

export const CREDENTIAL_EXPIRY_JOB = 'team.credential_expiry';

/**
 * Daily credential sweep (BRD p4, p7; C24 alerts):
 * - verified credentials past their expiry date (company time zone) become `expired`;
 * - credentials entering the warning window notify the member and everyone who manages the team,
 *   once per expiry date (credentials.expiry_reminder_sent_at; message template credential_expiry).
 * An expired credential stops satisfying regulated assignments and signatures through the shared
 * credential checks, which read the stored status and expiry.
 */
@Injectable()
export class TeamJobs {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobRunnerService,
    private readonly notifier: NotifierService,
    private readonly audit: AuditService,
    private readonly rules: RoleRulesService,
  ) {}

  @Cron('15 6 * * *', { name: CREDENTIAL_EXPIRY_JOB, timeZone: 'Australia/Sydney' })
  async run(): Promise<void> {
    await this.jobs.run(CREDENTIAL_EXPIRY_JOB, () => this.sweep());
  }

  async sweep(now = new Date()): Promise<{ expired: number; reminded: number }> {
    return this.db.systemTx(async (tx) => {
      const settings = await this.rules.settings(tx);
      const companies = rowsOf<{ id: string; name: string; timezone: string; settings: unknown }>(
        await tx.execute(sql`select c.id, c.trading_name as name, c.timezone, c.settings from companies c where c.status <> 'archived'`),
      );
      let expired = 0;
      let reminded = 0;
      for (const company of companies) {
        const today = localIsoDate(now, company.timezone);
        const cs = (typeof company.settings === 'string' ? JSON.parse(company.settings) : company.settings) as { credentialExpiryWarningDays?: unknown } | null;
        const override = cs?.credentialExpiryWarningDays;
        const warningDays = typeof override === 'number' && override > 0 ? override : settings.credentialExpiringSoonDays;
        expired += await this.expire(tx, company.id, today);
        reminded += await this.remind(tx, company, today, addDays(today, warningDays));
      }
      return { expired, reminded };
    });
  }

  private async expire(tx: Tx, companyId: string, today: string): Promise<number> {
    const rows = rowsOf<{ id: string; membership_id: string; type: CredentialType }>(
      await tx.execute(sql`
        update credentials set status = 'expired', updated_at = now(), row_version = row_version + 1
        where company_id = ${companyId}::uuid and status = 'verified' and superseded_by_id is null and expires_on < ${today}::date
        returning id, membership_id, type`),
    );
    for (const r of rows) {
      await this.audit.record(
        {
          action: 'credential.expired',
          entityType: 'credential',
          entityId: r.id,
          companyId,
          actorType: 'system',
          summary: `${CREDENTIAL_TYPE_LABELS[r.type]} expired`,
          after: { membershipId: r.membership_id },
        },
        tx,
      );
    }
    return rows.length;
  }

  private async remind(tx: Tx, company: { id: string; name: string }, today: string, until: string): Promise<number> {
    const due = rowsOf<{ id: string; type: CredentialType; expires_on: string | Date; membership_id: string; user_id: string; first_name: string; last_name: string; member_status: string }>(
      await tx.execute(sql`
        select c.id, c.type, c.expires_on, c.membership_id, m.user_id, u.first_name, u.last_name, m.status as member_status
        from credentials c
        join memberships m on m.id = c.membership_id
        join users u on u.id = m.user_id
        where c.company_id = ${company.id}::uuid and c.superseded_by_id is null and c.status = 'verified'
          and c.expires_on >= ${today}::date and c.expires_on <= ${until}::date
          and c.expiry_reminder_sent_at is null and m.status = 'active'`),
    );
    if (!due.length) return 0;
    const managers = rowsOf<{ user_id: string }>(
      await tx.execute(sql`
        select distinct m.user_id from memberships m
        join membership_roles mr on mr.membership_id = m.id
        join role_permissions rp on rp.role_id = mr.role_id and rp.permission = 'team.manage'
        where m.company_id = ${company.id}::uuid and m.status = 'active'`),
    ).map((r) => r.user_id);
    for (const c of due) {
      const expiresOn = typeof c.expires_on === 'string' ? c.expires_on.slice(0, 10) : c.expires_on.toISOString().slice(0, 10);
      const memberName = `${c.first_name} ${c.last_name}`.trim();
      const label = CREDENTIAL_TYPE_LABELS[c.type];
      const recipients = [...new Set([...managers, c.user_id])];
      await this.notifier.notify(
        {
          userIds: recipients,
          companyId: company.id,
          type: 'team.credential_expiring',
          title: `${memberName}’s ${label} expires on ${formatLongDate(expiresOn)}`,
          body: `Upload the renewed ${label.toLowerCase()} to keep regulated assignments available.`,
          severity: 'warning',
          link: `/team/${c.membership_id}`,
          entityType: 'membership',
          entityId: c.membership_id,
          channels: ['email'],
          templateKey: 'credential_expiry',
          variables: { 'company.name': company.name, 'member.name': memberName, 'credential.type': label, 'credential.expires_on': formatLongDate(expiresOn) },
        },
        tx,
      );
      await tx.execute(sql`update credentials set expiry_reminder_sent_at = now() where id = ${c.id}::uuid`);
    }
    return due.length;
  }
}
