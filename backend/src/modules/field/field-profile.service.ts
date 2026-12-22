import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, ne } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ForbiddenError } from '../../common/errors/app-errors';
import { DbService } from '../../database/db.service';
import { credentials, type JobRoleCredentialRequirements } from '../../database/schema';
import { scopeLabel } from '../assignments/assignment-rules';
import { readSetting } from '../checklists/checklist-support';
import { credentialDisplayStatus } from '../team/credential-status';
import { CREDENTIAL_TYPE_LABELS } from '../team/credentials.service';
import { companyToday, credentialSummaryOf, loadMembers, requiredTypesOf, warningDaysFor } from '../team/team-members.query';
import type { FieldMeResponse } from './dto/field.response';
import { assertFieldSession } from './field-access';

/**
 * The signed-in field member's own credentials and the app settings the office controls (M24, M02,
 * offline preparation and local retention). Identity, roles and permissions stay in GET /auth/me.
 */
@Injectable()
export class FieldProfileService {
  constructor(private readonly db: DbService) {}

  async me(actor: Actor): Promise<FieldMeResponse> {
    assertFieldSession(actor);
    const companyId = actor.companyId!;
    const membershipId = actor.membershipId!;
    return this.db.tx(async (tx) => {
      const [member] = await loadMembers(tx, companyId, { ids: [membershipId] });
      if (!member) throw new ForbiddenError();
      const warning = await warningDaysFor(tx, companyId, Number(await readSetting<number>(tx, 'team.credentialExpiringSoonDays')));
      const today = companyToday(warning.timezone);
      const requirements = (await readSetting<JobRoleCredentialRequirements>(tx, 'team.jobRoleCredentialRequirements')) ?? {};
      const ctx = { today, warningDays: warning.days, requirements };
      const rows = await tx
        .select()
        .from(credentials)
        .where(and(eq(credentials.companyId, companyId), eq(credentials.membershipId, membershipId), isNull(credentials.supersededById), ne(credentials.status, 'revoked')))
        .orderBy(asc(credentials.type), desc(credentials.expiresOn), asc(credentials.id));
      const summary = credentialSummaryOf(member, ctx);
      const setting = <T>(key: Parameters<typeof readSetting>[1]) => readSetting<T>(tx, key);
      return {
        credentials: rows.map((c) => ({
          credentialId: c.id,
          type: c.type,
          typeLabel: c.type === 'other' && c.label ? c.label : CREDENTIAL_TYPE_LABELS[c.type],
          number: c.number,
          scopeLabel: scopeLabel(c.scope),
          state: c.state,
          validTo: c.expiresOn,
          status: credentialDisplayStatus(c, today, warning.days),
        })),
        credentialsRequired: requiredTypesOf(member, requirements).length > 0,
        credentialStatus: summary.status,
        credentialExpiresOn: summary.expiresOn,
        settings: {
          offlineSessionMaxHours: Number(await setting<number>('field.offlineSessionMaxHours')),
          localPurgeDays: Number(await setting<number>('field.localPurgeDays')),
          upcomingDays: Number(await setting<number>('field.upcomingDays')),
          completedDays: Number(await setting<number>('field.completedDays')),
          prepareOfflineMaxJobs: Number(await setting<number>('field.prepareOfflineMaxJobs')),
          minAppVersion: (await setting<string | null>('field.minAppVersion')) || null,
          documentMaxBytes: Number(await setting<number>('documents.maxSizeMb')) * 1024 * 1024,
          documentMimeTypes: await setting<string[]>('documents.allowedMimeTypes'),
        },
        locationNotice: { version: String(await setting<string | number>('field.locationNoticeVersion')) },
      };
    });
  }
}
