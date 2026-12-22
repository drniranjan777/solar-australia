import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { can } from '../../../common/auth/decorators';
import { StepUpService } from '../../../common/auth/step-up';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { likePattern, offsetOf, paged } from '../../../common/http/pagination';
import { sha256Hex } from '../../../common/utils/crypto';
import { AuditService } from '../../../core/audit/audit.service';
import { NotifierService } from '../../../core/notifications/notifier.service';
import { ReferenceService } from '../../../core/references/reference.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import {
  declarationTemplates,
  pilotMeasureBaselines,
  planVersions,
  productDataLicences,
  READINESS_APPROVER_ROLES,
  READINESS_DECISIONS,
  READINESS_GATES,
  READINESS_ITEM_KINDS,
  type ReadinessGate,
  releaseReadinessDecisions,
  releaseReadinessItems,
  stcRuleTestRuns,
  stcRuleVersions,
  templateVersions,
  termsDocuments,
} from '../../../database/schema';
import { isUuid, iso, personRef, platformPermissionHolders, readSetting, userNames } from '../shared/platform-support';
import {
  type CreateReadinessItemDto,
  READINESS_SUBJECT_TYPES,
  type ReadinessContentDto,
  type ReadinessDecisionDto,
  type ReadinessListQueryDto,
  type RevokeReadinessItemDto,
  type UpdateReadinessItemDto,
  type WithdrawReadinessItemDto,
} from './dto/readiness.dto';
import type { ReadinessDecisionView, ReadinessItemDetail, ReadinessItemPage, ReadinessItemSummary, ReadinessOptions, ReadinessSummary } from './dto/readiness.response';
import {
  READINESS_APPROVER_ROLE_LABELS,
  READINESS_DECISION_LABELS,
  READINESS_GATE_LABELS,
  READINESS_KIND_LABELS,
  READINESS_STATUS_LABELS,
  READINESS_SUBJECT_LABELS,
} from './readiness-labels';

type ItemRow = typeof releaseReadinessItems.$inferSelect;
type DecisionRow = typeof releaseReadinessDecisions.$inferSelect;

export const READINESS_MANAGE = 'platform.readiness.manage';
export const READINESS_APPROVE = 'platform.readiness.approve';
const REFERENCE_COUNTER = 'readiness';
const REFERENCE_PREFIX = 'RR';

/** Linked tables whose ids can be checked in platform scope. */
const SUBJECT_TABLES = {
  template_version: templateVersions,
  stc_rule_version: stcRuleVersions,
  stc_rule_test_run: stcRuleTestRuns,
  terms_document: termsDocuments,
  declaration_template: declarationTemplates,
  plan_version: planVersions,
  product_data_licence: productDataLicences,
  pilot_measure_baseline: pilotMeasureBaselines,
} as const;

/** Fingerprint of a terms draft: an approval covers exactly this text (checked again at publication). */
export function termsFingerprint(body: string): string {
  return sha256Hex(body);
}

/**
 * Release readiness register (BRD p2-50 "approve the checklist, calculation tests, terms of use and
 * evidence pack ... and record that approval"; p18-03 "each listed decision is resolved before the
 * matching production feature is configured"; p18-46 decision, name, role, date and comments). Items are
 * drafted and submitted by holders of platform.readiness.manage and decided by a different person
 * holding platform.readiness.approve. Other modules call {@link gateState} / {@link assertGate} before
 * enabling a gated feature.
 */
@Injectable()
export class ReadinessService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly references: ReferenceService,
    private readonly notifier: NotifierService,
    private readonly stepUp: StepUpService,
  ) {}

  // ---------------------------------------------------------------- gates (used by other modules)

  /** Gates listed in readiness.enforcedGates. */
  async enforcedGates(tx: Tx): Promise<ReadinessGate[]> {
    const value = await readSetting<unknown>(tx, 'readiness.enforcedGates');
    return Array.isArray(value) ? (value.filter((g) => (READINESS_GATES as readonly string[]).includes(g)) as ReadinessGate[]) : [];
  }

  /** Whether an approved item names the gate (optionally linked to one record), and whether the gate is enforced. */
  async gateState(
    tx: Tx,
    gate: ReadinessGate,
    subject?: { type: string; id?: string | null; key?: string | null },
  ): Promise<{ enforced: boolean; approved: boolean; item: ItemRow | null }> {
    const enforced = (await this.enforcedGates(tx)).includes(gate);
    const where: SQL[] = [eq(releaseReadinessItems.gate, gate), eq(releaseReadinessItems.status, 'approved')];
    if (subject) {
      where.push(eq(releaseReadinessItems.subjectType, subject.type));
      if (subject.id) where.push(eq(releaseReadinessItems.subjectId, subject.id));
      if (subject.key) where.push(eq(releaseReadinessItems.subjectKey, subject.key));
    }
    const [item] = await tx
      .select()
      .from(releaseReadinessItems)
      .where(and(...where))
      .orderBy(desc(releaseReadinessItems.approvedAt))
      .limit(1);
    return { enforced, approved: !!item, item: item ?? null };
  }

  /** 422 READINESS_GATE_NOT_APPROVED when the gate is enforced and no approved item covers it. */
  async assertGate(tx: Tx, gate: ReadinessGate, subject?: { type: string; id?: string | null; key?: string | null }, what?: string): Promise<ItemRow | null> {
    const state = await this.gateState(tx, gate, subject);
    if (state.enforced && !state.approved) {
      throw new BusinessRuleError(
        'READINESS_GATE_NOT_APPROVED',
        `${what ?? READINESS_GATE_LABELS[gate]} needs an approved item in the release readiness register first.`,
        { gate },
      );
    }
    return state.item;
  }

  // ---------------------------------------------------------------- reads

  options(): Promise<ReadinessOptions> {
    return this.db.tx(async (tx) => {
      const enforced = await this.enforcedGates(tx);
      return {
        kinds: READINESS_ITEM_KINDS.map((value) => ({ value, label: READINESS_KIND_LABELS[value] })),
        gates: READINESS_GATES.map((value) => ({ value, label: READINESS_GATE_LABELS[value], enforced: enforced.includes(value) })),
        approverRoles: READINESS_APPROVER_ROLES.map((value) => ({ value, label: READINESS_APPROVER_ROLE_LABELS[value] })),
        subjectTypes: READINESS_SUBJECT_TYPES.map((value) => ({ value, label: READINESS_SUBJECT_LABELS[value] })),
        decisions: READINESS_DECISIONS.map((value) => ({ value, label: READINESS_DECISION_LABELS[value] })),
      };
    });
  }

  summary(): Promise<ReadinessSummary> {
    return this.db.tx(async (tx) => {
      const enforced = await this.enforcedGates(tx);
      const rows = await tx
        .select({ gate: releaseReadinessItems.gate, status: releaseReadinessItems.status, reference: releaseReadinessItems.reference, approvedAt: releaseReadinessItems.approvedAt })
        .from(releaseReadinessItems);
      const countsByStatus: Record<string, number> = {};
      for (const r of rows) countsByStatus[r.status] = (countsByStatus[r.status] ?? 0) + 1;
      const gates = READINESS_GATES.map((gate) => {
        const mine = rows.filter((r) => r.gate === gate);
        const approved = mine.filter((r) => r.status === 'approved').sort((a, b) => (b.approvedAt?.getTime() ?? 0) - (a.approvedAt?.getTime() ?? 0));
        return {
          gate,
          label: READINESS_GATE_LABELS[gate],
          enforced: enforced.includes(gate),
          approved: approved.length > 0,
          approvedReference: approved[0]?.reference ?? null,
          pendingCount: mine.filter((r) => r.status === 'pending_approval').length,
        };
      });
      return { gates, countsByStatus };
    });
  }

  list(query: ReadinessListQueryDto): Promise<ReadinessItemPage> {
    return this.db.tx(async (tx) => {
      const where: SQL[] = [];
      if (query.status) where.push(eq(releaseReadinessItems.status, query.status as ItemRow['status']));
      if (query.gate) where.push(eq(releaseReadinessItems.gate, query.gate as ReadinessGate));
      if (query.kind) where.push(eq(releaseReadinessItems.kind, query.kind as ItemRow['kind']));
      if (query.subjectType) where.push(eq(releaseReadinessItems.subjectType, query.subjectType));
      if (query.subjectId) where.push(eq(releaseReadinessItems.subjectId, query.subjectId));
      if (query.q?.trim()) {
        const p = likePattern(query.q);
        where.push(or(ilike(releaseReadinessItems.title, p), ilike(releaseReadinessItems.reference, p), ilike(releaseReadinessItems.documentReference, p))!);
      }
      const filter = where.length ? and(...where) : undefined;
      const [{ total }] = await tx.select({ total: count() }).from(releaseReadinessItems).where(filter);
      const { limit, offset } = offsetOf(query);
      const rows = await tx.select().from(releaseReadinessItems).where(filter).orderBy(desc(releaseReadinessItems.updatedAt), desc(releaseReadinessItems.reference)).limit(limit).offset(offset);
      const names = await userNames(tx, rows.flatMap((r) => [r.createdBy, r.requestedBy]));
      return paged(
        rows.map((r) => this.summaryOf(r, names)),
        Number(total),
        query,
      );
    });
  }

  get(id: string, actor: Actor = RequestContext.requireActor()): Promise<ReadinessItemDetail> {
    return this.db.tx((tx) => this.detail(tx, id, actor));
  }

  // ---------------------------------------------------------------- writes

  create(dto: CreateReadinessItemDto, actor: Actor = RequestContext.requireActor()): Promise<ReadinessItemDetail> {
    return this.db.tx(async (tx) => {
      const content = await this.contentFrom(tx, dto);
      const id = randomUUID();
      const reference = await this.references.next(REFERENCE_COUNTER, REFERENCE_PREFIX, { pad: 3 }, tx);
      const now = new Date();
      const submit = dto.submit === true;
      await tx.insert(releaseReadinessItems).values({
        id,
        reference,
        ...content,
        status: submit ? 'pending_approval' : 'draft',
        submissionNo: submit ? 1 : 0,
        createdBy: actor.userId,
        requestedBy: submit ? actor.userId : null,
        requestedAt: submit ? now : null,
      });
      await this.audit.record(
        {
          action: submit ? 'readiness.submitted' : 'readiness.created',
          entityType: 'release_readiness_item',
          entityId: id,
          companyId: null,
          summary: `${submit ? 'Submitted' : 'Drafted'} readiness item ${reference} • ${content.title}`,
          after: { reference, ...content, status: submit ? 'pending_approval' : 'draft' },
        },
        tx,
      );
      if (submit) await this.notifyApprovers(tx, id, reference, content.title, actor.userId);
      return this.detail(tx, id, actor);
    });
  }

  update(id: string, dto: UpdateReadinessItemDto, actor: Actor = RequestContext.requireActor()): Promise<ReadinessItemDetail> {
    return this.db.tx(async (tx) => {
      const item = await this.load(tx, id, true);
      if (!['draft', 'returned'].includes(item.status)) throw new ConflictError('ITEM_NOT_EDITABLE', 'Only draft items and items returned for review can be edited.');
      const content = await this.contentFrom(tx, dto);
      const updated = await tx
        .update(releaseReadinessItems)
        .set({ ...content, updatedAt: new Date(), rowVersion: item.rowVersion + 1 })
        .where(and(eq(releaseReadinessItems.id, id), eq(releaseReadinessItems.rowVersion, dto.rowVersion)))
        .returning({ id: releaseReadinessItems.id });
      if (!updated.length) throw ConflictError.stale('readiness item');
      await this.audit.recordChange(
        { action: 'readiness.updated', entityType: 'release_readiness_item', entityId: id, companyId: null, summary: `Updated readiness item ${item.reference}` },
        pick(item, Object.keys(content)),
        content,
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  submit(id: string, rowVersion: number, actor: Actor = RequestContext.requireActor()): Promise<ReadinessItemDetail> {
    return this.db.tx(async (tx) => {
      const item = await this.load(tx, id, true);
      if (!['draft', 'returned'].includes(item.status)) throw new ConflictError('ITEM_NOT_SUBMITTABLE', 'This item has already been submitted or closed.');
      // A linked terms draft may have changed since the item was saved: the approval covers the text as submitted.
      const subjectKey = await this.refreshedSubjectKey(tx, item);
      const updated = await tx
        .update(releaseReadinessItems)
        .set({
          status: 'pending_approval',
          submissionNo: item.submissionNo + 1,
          requestedBy: actor.userId,
          requestedAt: new Date(),
          subjectKey,
          updatedAt: new Date(),
          rowVersion: item.rowVersion + 1,
        })
        .where(and(eq(releaseReadinessItems.id, id), eq(releaseReadinessItems.rowVersion, rowVersion)))
        .returning({ id: releaseReadinessItems.id });
      if (!updated.length) throw ConflictError.stale('readiness item');
      await this.audit.record(
        {
          action: 'readiness.submitted',
          entityType: 'release_readiness_item',
          entityId: id,
          companyId: null,
          summary: `Submitted readiness item ${item.reference} for approval (round ${item.submissionNo + 1})`,
          before: { status: item.status },
          after: { status: 'pending_approval', submissionNo: item.submissionNo + 1 },
        },
        tx,
      );
      await this.notifyApprovers(tx, id, item.reference, item.title, actor.userId);
      return this.detail(tx, id, actor);
    });
  }

  withdraw(id: string, dto: WithdrawReadinessItemDto, actor: Actor = RequestContext.requireActor()): Promise<ReadinessItemDetail> {
    return this.db.tx(async (tx) => {
      const item = await this.load(tx, id, true);
      if (!['draft', 'returned', 'pending_approval'].includes(item.status)) throw new ConflictError('ITEM_NOT_WITHDRAWABLE', 'Approved, withdrawn and revoked items cannot be withdrawn.');
      const now = new Date();
      const updated = await tx
        .update(releaseReadinessItems)
        .set({ status: 'withdrawn', withdrawnBy: actor.userId, withdrawnAt: now, updatedAt: now, rowVersion: item.rowVersion + 1 })
        .where(and(eq(releaseReadinessItems.id, id), eq(releaseReadinessItems.rowVersion, dto.rowVersion)))
        .returning({ id: releaseReadinessItems.id });
      if (!updated.length) throw ConflictError.stale('readiness item');
      await this.audit.record(
        {
          action: 'readiness.withdrawn',
          entityType: 'release_readiness_item',
          entityId: id,
          companyId: null,
          summary: `Withdrew readiness item ${item.reference}`,
          reason: dto.reason ?? null,
          before: { status: item.status },
          after: { status: 'withdrawn' },
        },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  /** Records the approver's decision for the current round (second person, step-up). */
  async decide(id: string, dto: ReadinessDecisionDto, actor: Actor = RequestContext.requireActor()): Promise<ReadinessItemDetail> {
    const problems: Record<string, string[]> = {};
    const evidence = dto.evidenceReference?.trim() ?? '';
    const comment = dto.comment?.trim() ?? '';
    if (dto.decision !== 'review_again' && evidence.length < 3) problems.evidenceReference = ['Enter where the agreement is recorded (minutes, email or document version).'];
    if (dto.decision !== 'approved' && comment.length < 3) problems.comment = ['Add a comment that explains the changes or what to review.'];
    if (Object.keys(problems).length) throw new ValidationFailedError(problems);
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const item = await this.load(tx, id, true);
      if (item.status !== 'pending_approval') throw new ConflictError('ITEM_NOT_PENDING', 'Only items awaiting approval can be decided.');
      if (item.requestedBy === actor.userId) {
        throw new ForbiddenError('You submitted this item. Another approver must record the decision.', 'SELF_APPROVAL_NOT_ALLOWED');
      }
      if (item.rowVersion !== dto.rowVersion) throw ConflictError.stale('readiness item');
      const decisionId = randomUUID();
      const now = new Date();
      await tx.insert(releaseReadinessDecisions).values({
        id: decisionId,
        itemId: id,
        submissionNo: item.submissionNo,
        decision: dto.decision as DecisionRow['decision'],
        requestedBy: item.requestedBy!,
        decidedBy: actor.userId,
        approverName: dto.approverName.trim(),
        approverRole: dto.approverRole as DecisionRow['approverRole'],
        evidenceReference: evidence || null,
        comment: comment || null,
        decidedAt: now,
      });
      const approved = dto.decision !== 'review_again';
      const updated = await tx
        .update(releaseReadinessItems)
        .set(
          approved
            ? { status: 'approved', approvalDecisionId: decisionId, approvedAt: now, updatedAt: now, rowVersion: item.rowVersion + 1 }
            : { status: 'returned', updatedAt: now, rowVersion: item.rowVersion + 1 },
        )
        .where(and(eq(releaseReadinessItems.id, id), eq(releaseReadinessItems.rowVersion, dto.rowVersion)))
        .returning({ id: releaseReadinessItems.id });
      if (!updated.length) throw ConflictError.stale('readiness item');
      const label = READINESS_DECISION_LABELS[dto.decision];
      await this.audit.record(
        {
          action: approved ? 'readiness.approved' : 'readiness.returned',
          entityType: 'release_readiness_item',
          entityId: id,
          companyId: null,
          summary: `${label}: readiness item ${item.reference} (${dto.approverName.trim()}, ${READINESS_APPROVER_ROLE_LABELS[dto.approverRole as keyof typeof READINESS_APPROVER_ROLE_LABELS]})`,
          reason: comment || null,
          before: { status: 'pending_approval' },
          after: { status: approved ? 'approved' : 'returned', decision: dto.decision, evidenceReference: evidence || null, submissionNo: item.submissionNo },
        },
        tx,
      );
      await this.notifier.notify(
        {
          userIds: [item.requestedBy!],
          companyId: null,
          type: approved ? 'readiness.approved' : 'readiness.returned',
          title: `${approved ? 'Readiness item approved' : 'Readiness item returned for review'} • ${item.reference}`,
          body: item.title.slice(0, 160),
          severity: approved ? 'success' : 'warning',
          link: `/settings/readiness/${id}`,
          entityType: 'release_readiness_item',
          entityId: id,
        },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  async revoke(id: string, dto: RevokeReadinessItemDto, actor: Actor = RequestContext.requireActor()): Promise<ReadinessItemDetail> {
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const item = await this.load(tx, id, true);
      if (item.status !== 'approved') throw new ConflictError('ITEM_NOT_APPROVED', 'Only approved items can be revoked.');
      const now = new Date();
      const updated = await tx
        .update(releaseReadinessItems)
        .set({ status: 'revoked', revokedBy: actor.userId, revokedAt: now, revokedReason: dto.reason.trim(), updatedAt: now, rowVersion: item.rowVersion + 1 })
        .where(and(eq(releaseReadinessItems.id, id), eq(releaseReadinessItems.rowVersion, dto.rowVersion)))
        .returning({ id: releaseReadinessItems.id });
      if (!updated.length) throw ConflictError.stale('readiness item');
      await this.audit.record(
        {
          action: 'readiness.revoked',
          entityType: 'release_readiness_item',
          entityId: id,
          companyId: null,
          summary: `Revoked the approval of readiness item ${item.reference}`,
          reason: dto.reason.trim(),
          before: { status: 'approved' },
          after: { status: 'revoked' },
        },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  // ---------------------------------------------------------------- helpers

  private async load(tx: Tx, id: string, forUpdate = false): Promise<ItemRow> {
    if (!isUuid(id)) throw new NotFoundError('Readiness item');
    const query = tx.select().from(releaseReadinessItems).where(eq(releaseReadinessItems.id, id)).limit(1);
    const [row] = forUpdate ? await query.for('update') : await query;
    if (!row) throw new NotFoundError('Readiness item');
    return row;
  }

  /** Validates the linked record and derives its label and fingerprint. */
  private async contentFrom(tx: Tx, dto: ReadinessContentDto) {
    const subjectType = dto.subjectType ?? null;
    const subjectId = dto.subjectId ?? null;
    let subjectKey = dto.subjectKey?.trim() || null;
    let subjectLabel = dto.subjectLabel?.trim() || null;
    if ((subjectId || subjectKey) && !subjectType) throw ValidationFailedError.field('subjectType', 'Choose what the linked record is.');
    if (subjectType && subjectType in SUBJECT_TABLES && subjectId) {
      const table = SUBJECT_TABLES[subjectType as keyof typeof SUBJECT_TABLES];
      const [found] = await tx.select({ id: table.id }).from(table).where(eq(table.id, subjectId)).limit(1);
      if (!found) throw ValidationFailedError.field('subjectId', 'The linked record was not found.');
    }
    if (subjectType === 'terms_document') {
      if (!subjectId) throw ValidationFailedError.field('subjectId', 'Choose the terms version.');
      const [doc] = await tx.select().from(termsDocuments).where(eq(termsDocuments.id, subjectId)).limit(1);
      subjectKey = termsFingerprint(doc!.body);
      subjectLabel ??= `${doc!.kind === 'privacy_notice' ? 'Privacy notice' : 'Terms of use'} v${doc!.versionNo}`;
    }
    if (subjectType === 'declaration_template' && subjectId && !subjectLabel) {
      const [d] = await tx.select({ role: declarationTemplates.role, versionNo: declarationTemplates.versionNo }).from(declarationTemplates).where(eq(declarationTemplates.id, subjectId)).limit(1);
      if (d) subjectLabel = `${d.role.charAt(0).toUpperCase()}${d.role.slice(1)} declaration v${d.versionNo}`;
    }
    return {
      kind: dto.kind as ItemRow['kind'],
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      gate: (dto.gate ?? null) as ItemRow['gate'],
      subjectType,
      subjectId,
      subjectKey,
      subjectLabel,
      documentReference: dto.documentReference?.trim() || null,
      requiredApproverRole: dto.requiredApproverRole as ItemRow['requiredApproverRole'],
    };
  }

  private async refreshedSubjectKey(tx: Tx, item: ItemRow): Promise<string | null> {
    if (item.subjectType !== 'terms_document' || !item.subjectId) return item.subjectKey;
    const [doc] = await tx.select({ body: termsDocuments.body }).from(termsDocuments).where(eq(termsDocuments.id, item.subjectId)).limit(1);
    return doc ? termsFingerprint(doc.body) : item.subjectKey;
  }

  private async notifyApprovers(tx: Tx, id: string, reference: string, title: string, requesterId: string): Promise<void> {
    const approvers = await platformPermissionHolders(tx, READINESS_APPROVE, requesterId);
    if (!approvers.length) return;
    await this.notifier.notify(
      {
        userIds: approvers,
        companyId: null,
        type: 'readiness.approval_requested',
        title: `Readiness item awaiting your decision • ${reference}`,
        body: title.slice(0, 160),
        severity: 'warning',
        link: `/settings/readiness/${id}`,
        entityType: 'release_readiness_item',
        entityId: id,
        requiresAction: 'approval',
      },
      tx,
    );
  }

  private summaryOf(r: ItemRow, names: Map<string, string>): ReadinessItemSummary {
    return {
      id: r.id,
      reference: r.reference,
      kind: r.kind,
      kindLabel: READINESS_KIND_LABELS[r.kind],
      title: r.title,
      gate: r.gate,
      gateLabel: r.gate ? READINESS_GATE_LABELS[r.gate] : null,
      subjectType: r.subjectType,
      subjectId: r.subjectId,
      subjectKey: r.subjectKey,
      subjectLabel: r.subjectLabel,
      documentReference: r.documentReference,
      requiredApproverRole: r.requiredApproverRole,
      requiredApproverRoleLabel: READINESS_APPROVER_ROLE_LABELS[r.requiredApproverRole],
      status: r.status,
      statusLabel: READINESS_STATUS_LABELS[r.status] ?? r.status,
      submissionNo: r.submissionNo,
      createdBy: personRef(r.createdBy, names)!,
      requestedBy: personRef(r.requestedBy, names),
      requestedAt: iso(r.requestedAt),
      approvedAt: iso(r.approvedAt),
      updatedAt: r.updatedAt.toISOString(),
      rowVersion: r.rowVersion,
    };
  }

  private async detail(tx: Tx, id: string, actor: Actor): Promise<ReadinessItemDetail> {
    const item = await this.load(tx, id);
    const decisions = await tx.select().from(releaseReadinessDecisions).where(eq(releaseReadinessDecisions.itemId, id)).orderBy(asc(releaseReadinessDecisions.decidedAt));
    const names = await userNames(tx, [item.createdBy, item.requestedBy, item.withdrawnBy, item.revokedBy, ...decisions.flatMap((d) => [d.decidedBy, d.requestedBy])]);
    const views: ReadinessDecisionView[] = decisions.map((d) => ({
      id: d.id,
      submissionNo: d.submissionNo,
      decision: d.decision,
      decisionLabel: READINESS_DECISION_LABELS[d.decision],
      requestedBy: personRef(d.requestedBy, names)!,
      decidedBy: personRef(d.decidedBy, names)!,
      approverName: d.approverName,
      approverRole: d.approverRole,
      approverRoleLabel: READINESS_APPROVER_ROLE_LABELS[d.approverRole],
      evidenceReference: d.evidenceReference,
      comment: d.comment,
      decidedAt: d.decidedAt.toISOString(),
    }));
    const manage = can(actor, READINESS_MANAGE);
    const approve = can(actor, READINESS_APPROVE);
    const open = ['draft', 'returned'].includes(item.status);
    return {
      ...this.summaryOf(item, names),
      description: item.description,
      approvalDecision: views.find((d) => d.id === item.approvalDecisionId) ?? null,
      decisions: views,
      withdrawnBy: personRef(item.withdrawnBy, names),
      withdrawnAt: iso(item.withdrawnAt),
      revokedBy: personRef(item.revokedBy, names),
      revokedAt: iso(item.revokedAt),
      revokedReason: item.revokedReason,
      actions: {
        canEdit: manage && open,
        canSubmit: manage && open,
        canWithdraw: manage && (open || item.status === 'pending_approval'),
        canDecide: approve && item.status === 'pending_approval' && item.requestedBy !== actor.userId,
        canRevoke: approve && item.status === 'approved',
      },
    };
  }
}

function pick(row: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, row[k]]));
}
