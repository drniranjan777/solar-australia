import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { AppError, BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { offsetOf, paged, type Paged } from '../../common/http/pagination';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { companies, companyCreditBalances, creditAdjustments, creditLedgerEntries } from '../../database/schema';
import { userNames } from '../plans/plan-settings';
import type { CreditAdjustmentListQueryDto, RequestCreditAdjustmentDto } from './dto/ledger.dto';
import type { CreatedCreditAdjustment, CreditAdjustmentDetail, ReviewerOption } from './dto/ledger.response';
import { adjustmentStatus, ledgerStatusLabel, signedUnits } from './ledger-labels';
import { LedgerService } from './ledger.service';

type AdjustmentRow = typeof creditAdjustments.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPROVE_PERMISSION = 'platform.ledger.approve';
const ADJUST_PERMISSION = 'platform.ledger.adjust';

/**
 * Manual credit corrections with a named second reviewer (S25 request, S14-A review; BRD p5 "STC
 * controls", p11 second review, p12 no negative balance). The balance changes only on approval, through
 * LedgerService under the balance row lock; certificate estimates and evidence are never touched.
 */
@Injectable()
export class CreditAdjustmentsService {
  constructor(
    private readonly db: DbService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
  ) {}

  /** Active platform users holding platform.ledger.approve, excluding the caller (S25 "Second reviewer"). */
  async reviewers(): Promise<ReviewerOption[]> {
    const actor = RequestContext.requireActor();
    return this.db.tx((tx) => this.eligibleReviewers(tx, actor.userId));
  }

  async list(query: CreditAdjustmentListQueryDto): Promise<Paged<CreditAdjustmentDetail>> {
    return this.db.tx(async (tx) => {
      const conditions: SQL[] = [];
      if (query.companyId) conditions.push(eq(creditAdjustments.companyId, query.companyId));
      if (query.status) conditions.push(eq(creditAdjustments.status, query.status as AdjustmentRow['status']));
      const where = conditions.length ? and(...conditions) : undefined;
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(creditAdjustments).where(where);
      const { limit, offset } = offsetOf(query);
      const rows = await tx.select().from(creditAdjustments).where(where).orderBy(desc(creditAdjustments.requestedAt)).limit(limit).offset(offset);
      const items = await this.details(tx, rows);
      return paged(items, Number(total), query);
    });
  }

  async get(adjustmentId: string): Promise<CreditAdjustmentDetail> {
    return this.db.tx(async (tx) => {
      const row = await this.require(tx, adjustmentId);
      return (await this.details(tx, [row]))[0];
    });
  }

  async request(companyId: string, dto: RequestCreditAdjustmentDto): Promise<CreatedCreditAdjustment> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const [company] = await tx.select().from(companies).where(eq(companies.id, companyId)).limit(1);
      if (!company) throw new NotFoundError('Company', "We can't find this company.");
      if (company.status === 'archived') throw new BusinessRuleError('COMPANY_ARCHIVED', `${company.tradingName} is archived. Its credits can't be adjusted.`);
      if (dto.secondReviewerId === actor.userId) {
        throw ValidationFailedError.field('secondReviewerId', "Choose another person. You can't review your own request.");
      }
      const reviewers = await this.eligibleReviewers(tx, actor.userId);
      const reviewer = reviewers.find((r) => r.id === dto.secondReviewerId);
      if (!reviewer) throw ValidationFailedError.field('secondReviewerId', 'Choose an active Super Admin with approval rights.');
      const [taken] = await tx.select({ id: creditAdjustments.id }).from(creditAdjustments).where(eq(creditAdjustments.reference, dto.reference)).limit(1);
      if (taken) throw new ConflictError('REFERENCE_IN_USE', `${dto.reference} is already used by another adjustment. Enter a different case reference.`);
      if (dto.direction === 'remove') {
        const [balance] = await tx.select().from(companyCreditBalances).where(eq(companyCreditBalances.companyId, companyId)).limit(1);
        const available = balance?.availableUnits ?? 0;
        if (dto.units > available) {
          throw new BusinessRuleError('INSUFFICIENT_CREDITS', `Cannot remove more than ${available.toLocaleString('en-AU')} available units.`, {
            field: 'units',
            availableUnits: available,
          });
        }
      }
      const units = dto.direction === 'add' ? dto.units : -dto.units;
      const [row] = await tx
        .insert(creditAdjustments)
        .values({
          reference: dto.reference,
          companyId,
          units,
          reason: dto.reason,
          status: 'pending',
          requestedBy: actor.userId,
          secondReviewerId: dto.secondReviewerId,
        })
        .returning();
      await this.audit.record(
        {
          action: 'ledger.adjustment_requested',
          entityType: 'credit_adjustment',
          entityId: row.id,
          companyId,
          summary: `Requested ${signedUnits(units)} for ${company.tradingName} (${dto.reference}); reviewer ${reviewer.name}.`,
          after: { reference: dto.reference, units, secondReviewerId: dto.secondReviewerId },
          reason: dto.reason,
        },
        tx,
      );
      await this.notifier.notify(
        {
          userIds: [dto.secondReviewerId],
          companyId: null,
          type: 'ledger.adjustment_review',
          title: `Credit adjustment awaiting your review • ${dto.reference}`,
          body: `${actor.name} requested ${signedUnits(units)} for ${company.tradingName}.`,
          severity: 'warning',
          link: `/ledger/adjustments/${row.id}`,
          entityType: 'credit_adjustment',
          entityId: row.id,
          requiresAction: 'approval',
          channels: ['email'],
          templateKey: 'credit_adjustment_review',
          variables: {
            'company.name': company.tradingName,
            'adjustment.reference': dto.reference,
            'adjustment.units': signedUnits(units),
            'requester.name': actor.name,
          },
        },
        tx,
      );
      return { id: row.id, reference: row.reference, status: 'awaiting_approval', secondReviewer: { id: reviewer.id, name: reviewer.name } };
    });
  }

  async approve(adjustmentId: string, rowVersion: number, note?: string): Promise<CreditAdjustmentDetail> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const row = await this.require(tx, adjustmentId, true);
      this.assertDecidable(row, rowVersion, actor.userId);
      const [company] = await tx.select().from(companies).where(eq(companies.id, row.companyId)).limit(1);
      let posted;
      try {
        posted = await this.ledger.adjust({
          companyId: row.companyId,
          units: row.units,
          adjustmentId: row.id,
          jobId: row.relatedJobId,
          paymentId: row.relatedPaymentId,
          idempotencyKey: `adjustment:${row.id}:approve`,
          description: `Credit adjustment ${row.reference}`,
          reason: row.reason,
          createdBy: row.requestedBy,
          approvedBy: actor.userId,
        });
      } catch (error) {
        if (error instanceof AppError && error.code === 'INSUFFICIENT_CREDITS') {
          const balance = await this.ledger.balance(row.companyId);
          throw new BusinessRuleError(
            'INSUFFICIENT_CREDITS',
            `Only ${balance.availableUnits.toLocaleString('en-AU')} units are available. Ask the requester to submit a new adjustment.`,
            { availableUnits: balance.availableUnits },
          );
        }
        throw error;
      }
      const availableAfter = posted.balance.availableUnits;
      const now = new Date();
      const [updated] = await tx
        .update(creditAdjustments)
        .set({
          status: 'approved',
          decidedBy: actor.userId,
          decidedAt: now,
          decisionNote: note || null,
          availableBefore: availableAfter - row.units,
          availableAfter,
          ledgerEntryId: posted.entry.id,
          updatedAt: now,
          rowVersion: sql`${creditAdjustments.rowVersion} + 1`,
        })
        .where(and(eq(creditAdjustments.id, row.id), eq(creditAdjustments.status, 'pending')))
        .returning();
      await this.audit.record(
        {
          action: 'ledger.adjustment_approved',
          entityType: 'credit_adjustment',
          entityId: row.id,
          companyId: row.companyId,
          summary: `Approved ${row.reference}: ${signedUnits(row.units)} for ${company.tradingName}; ${posted.entry.reference} posted.`,
          before: { status: 'pending', availableUnits: availableAfter - row.units },
          after: { status: 'approved', availableUnits: availableAfter, ledgerEntry: posted.entry.reference },
          reason: note || null,
        },
        tx,
      );
      await this.notifyRequester(tx, updated, `Credit adjustment approved • ${row.reference}`, `${company.tradingName} now has ${availableAfter.toLocaleString('en-AU')} units.`, 'success');
      return (await this.details(tx, [updated]))[0];
    });
  }

  async reject(adjustmentId: string, rowVersion: number, note: string): Promise<CreditAdjustmentDetail> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const row = await this.require(tx, adjustmentId, true);
      this.assertDecidable(row, rowVersion, actor.userId);
      const now = new Date();
      const [updated] = await tx
        .update(creditAdjustments)
        .set({ status: 'rejected', decidedBy: actor.userId, decidedAt: now, decisionNote: note, updatedAt: now, rowVersion: sql`${creditAdjustments.rowVersion} + 1` })
        .where(and(eq(creditAdjustments.id, row.id), eq(creditAdjustments.status, 'pending')))
        .returning();
      await this.audit.record(
        {
          action: 'ledger.adjustment_rejected',
          entityType: 'credit_adjustment',
          entityId: row.id,
          companyId: row.companyId,
          summary: `Rejected ${row.reference} (${signedUnits(row.units)}).`,
          before: { status: 'pending' },
          after: { status: 'rejected' },
          reason: note,
        },
        tx,
      );
      await this.notifyRequester(tx, updated, `Credit adjustment rejected • ${row.reference}`, note, 'warning');
      return (await this.details(tx, [updated]))[0];
    });
  }

  async withdraw(adjustmentId: string, rowVersion: number): Promise<CreditAdjustmentDetail> {
    const actor = RequestContext.requireActor();
    return this.db.tx(async (tx) => {
      const row = await this.require(tx, adjustmentId, true);
      if (row.requestedBy !== actor.userId) throw new ForbiddenError('Only the person who requested this adjustment can withdraw it.', 'NOT_REQUESTER');
      this.assertPending(row);
      if (row.rowVersion !== rowVersion) throw ConflictError.stale('credit adjustment');
      const now = new Date();
      const [updated] = await tx
        .update(creditAdjustments)
        .set({ status: 'withdrawn', withdrawnAt: now, updatedAt: now, rowVersion: sql`${creditAdjustments.rowVersion} + 1` })
        .where(and(eq(creditAdjustments.id, row.id), eq(creditAdjustments.status, 'pending')))
        .returning();
      await this.audit.record(
        {
          action: 'ledger.adjustment_withdrawn',
          entityType: 'credit_adjustment',
          entityId: row.id,
          companyId: row.companyId,
          summary: `Withdrew ${row.reference} (${signedUnits(row.units)}).`,
          before: { status: 'pending' },
          after: { status: 'withdrawn' },
        },
        tx,
      );
      return (await this.details(tx, [updated]))[0];
    });
  }

  // ------------------------------------------------------------------ helpers

  private assertPending(row: AdjustmentRow): void {
    if (row.status !== 'pending') {
      throw new ConflictError('ADJUSTMENT_DECIDED', `${row.reference} is already ${ledgerStatusLabel(row.status).toLowerCase()}. It can't change.`);
    }
  }

  private assertDecidable(row: AdjustmentRow, rowVersion: number, userId: string): void {
    this.assertPending(row);
    if (row.requestedBy === userId) throw new ForbiddenError("You requested this adjustment, so you can't decide it. The named second reviewer must.", 'SELF_APPROVAL_NOT_ALLOWED');
    if (row.secondReviewerId !== userId) throw new ForbiddenError('Only the named second reviewer can decide this adjustment.', 'NOT_NAMED_REVIEWER');
    if (row.rowVersion !== rowVersion) throw ConflictError.stale('credit adjustment');
  }

  private async notifyRequester(tx: Tx, row: AdjustmentRow, title: string, body: string, severity: 'success' | 'warning'): Promise<void> {
    await this.notifier.notify(
      {
        userIds: [row.requestedBy],
        companyId: null,
        type: 'ledger.adjustment_decided',
        title,
        body,
        severity,
        link: `/ledger/adjustments/${row.id}`,
        entityType: 'credit_adjustment',
        entityId: row.id,
      },
      tx,
    );
  }

  private async eligibleReviewers(tx: Tx, excludeUserId: string): Promise<ReviewerOption[]> {
    const rows = rowsOf<{ id: string; first_name: string; last_name: string; title: string | null }>(
      await tx.execute(sql`select distinct on (u.id) u.id, u.first_name, u.last_name, pm.title
        from platform_memberships pm
        join users u on u.id = pm.user_id
        join role_permissions rp on rp.role_id = pm.role_id
        where pm.status = 'active' and u.status = 'active' and rp.permission = ${APPROVE_PERMISSION} and u.id <> ${excludeUserId}
        order by u.id`),
    );
    return rows
      .map((r) => ({ id: r.id, name: `${r.first_name} ${r.last_name}`.trim(), title: r.title }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en-AU'));
  }

  private async require(tx: Tx, id: string, lock = false): Promise<AdjustmentRow> {
    if (!UUID.test(id)) throw new NotFoundError('Credit adjustment', "We can't find this credit adjustment.");
    const query = tx.select().from(creditAdjustments).where(eq(creditAdjustments.id, id)).limit(1);
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw new NotFoundError('Credit adjustment', "We can't find this credit adjustment.");
    return row;
  }

  private async details(tx: Tx, rows: AdjustmentRow[]): Promise<CreditAdjustmentDetail[]> {
    if (!rows.length) return [];
    const actor = RequestContext.requireActor();
    const companyIds = [...new Set(rows.map((r) => r.companyId))];
    const companyRows = await tx
      .select({ id: companies.id, code: companies.code, tradingName: companies.tradingName, status: companies.status })
      .from(companies)
      .where(inArray(companies.id, companyIds));
    const balances = await tx.select().from(companyCreditBalances).where(inArray(companyCreditBalances.companyId, companyIds));
    const entryIds = rows.map((r) => r.ledgerEntryId).filter((id): id is string => !!id);
    const entries = entryIds.length
      ? await tx.select({ id: creditLedgerEntries.id, reference: creditLedgerEntries.reference }).from(creditLedgerEntries).where(inArray(creditLedgerEntries.id, entryIds))
      : [];
    const names = await userNames(tx, rows.flatMap((r) => [r.requestedBy, r.secondReviewerId, r.decidedBy]));
    const canApprove = actor.permissions.has(APPROVE_PERMISSION);
    const canAdjust = actor.permissions.has(ADJUST_PERMISSION);
    const person = (id: string) => ({ id, name: names.get(id) ?? 'Former user' });
    return rows.map((r) => {
      const company = companyRows.find((c) => c.id === r.companyId)!;
      const available = balances.find((b) => b.companyId === r.companyId)?.availableUnits ?? 0;
      const pending = r.status === 'pending';
      const isRequester = r.requestedBy === actor.userId;
      const isReviewer = r.secondReviewerId === actor.userId;
      const entry = entries.find((e) => e.id === r.ledgerEntryId);
      const display = adjustmentStatus(r.status);
      return {
        id: r.id,
        reference: r.reference,
        company,
        direction: r.units > 0 ? 'add' : 'remove',
        units: r.units,
        reasonCode: r.reasonCode,
        reason: r.reason,
        status: r.status,
        displayStatus: display,
        statusLabel: ledgerStatusLabel(display),
        requestedBy: person(r.requestedBy),
        requestedAt: r.requestedAt.toISOString(),
        secondReviewer: person(r.secondReviewerId),
        decidedBy: r.decidedBy ? person(r.decidedBy) : null,
        decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
        decisionNote: r.decisionNote,
        withdrawnAt: r.withdrawnAt ? r.withdrawnAt.toISOString() : null,
        availableBefore: r.availableBefore,
        availableAfter: r.availableAfter,
        currentAvailableUnits: available,
        projectedAvailableUnits: available + r.units,
        ledgerEntry: entry ? { id: entry.id, reference: entry.reference } : null,
        viewer: {
          isRequester,
          isReviewer,
          canApprove: pending && isReviewer && !isRequester && canApprove,
          canReject: pending && isReviewer && !isRequester && canApprove,
          canWithdraw: pending && isRequester && canAdjust,
        },
        rowVersion: r.rowVersion,
      };
    });
  }
}
