import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { can } from '../../../common/auth/decorators';
import { StepUpService } from '../../../common/auth/step-up';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { AuditService } from '../../../core/audit/audit.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import { releaseReadinessItems, termsAcceptances, termsDocuments } from '../../../database/schema';
import { READINESS_MANAGE, ReadinessService, termsFingerprint } from '../readiness/readiness.service';
import { isUuid, iso, personRef, userNames } from '../shared/platform-support';
import type { CreateTermsDraftDto, PublishTermsDto, RetireTermsDto, TermsListQueryDto, UpdateTermsDraftDto } from './dto/terms.dto';
import type { TermsDetail, TermsList, TermsSummary } from './dto/terms.response';

type TermsRow = typeof termsDocuments.$inferSelect;

export const TERMS_KIND_LABELS: Record<string, string> = { terms_of_use: 'Terms of use', privacy_notice: 'Privacy notice' };
export const TERMS_AUDIENCE_LABELS: Record<string, string> = {
  all: 'Everyone',
  platform_staff: 'Platform staff',
  company_users: 'Company users',
  field_users: 'Field users',
};

/**
 * Terms of use and privacy notice versions (BRD p2-52: "approve the terms of use before live use";
 * acceptances record the version and hash). Drafts are edited freely; publication fixes the text, its
 * sha256 and the effective date, supersedes the previous version and (while "terms_publication" is an
 * enforced gate) needs an approved readiness item covering exactly this text. Asking users to accept
 * at sign-in is the auth module's job and reads the published row.
 */
@Injectable()
export class TermsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly stepUp: StepUpService,
    private readonly readiness: ReadinessService,
  ) {}

  list(query: TermsListQueryDto): Promise<TermsList> {
    return this.db.tx(async (tx) => {
      const where: SQL[] = [];
      if (query.kind) where.push(eq(termsDocuments.kind, query.kind as TermsRow['kind']));
      if (query.audience) where.push(eq(termsDocuments.audience, query.audience as TermsRow['audience']));
      if (query.status) where.push(eq(termsDocuments.status, query.status as TermsRow['status']));
      const rows = await tx
        .select()
        .from(termsDocuments)
        .where(where.length ? and(...where) : undefined)
        .orderBy(termsDocuments.kind, termsDocuments.audience, desc(termsDocuments.versionNo));
      const counts = await this.acceptanceCounts(
        tx,
        rows.map((r) => r.id),
      );
      const names = await userNames(
        tx,
        rows.map((r) => r.publishedBy),
      );
      const enforced = (await this.readiness.enforcedGates(tx)).includes('terms_publication');
      return { items: rows.map((r) => this.summaryOf(r, names, counts.get(r.id) ?? 0)), publicationGateEnforced: enforced };
    });
  }

  get(id: string, actor: Actor = RequestContext.requireActor()): Promise<TermsDetail> {
    return this.db.tx((tx) => this.detail(tx, id, actor));
  }

  createDraft(dto: CreateTermsDraftDto, actor: Actor = RequestContext.requireActor()): Promise<TermsDetail> {
    return this.db.tx(async (tx) => {
      const kind = dto.kind as TermsRow['kind'];
      const audience = dto.audience as TermsRow['audience'];
      const scope = and(eq(termsDocuments.kind, kind), eq(termsDocuments.audience, audience));
      const [draft] = await tx
        .select({ id: termsDocuments.id })
        .from(termsDocuments)
        .where(and(scope, eq(termsDocuments.status, 'draft')))
        .limit(1);
      if (draft) throw new ConflictError('DRAFT_EXISTS', 'A draft of this document already exists. Edit or delete it first.', { draftId: draft.id });
      const [latest] = await tx.select().from(termsDocuments).where(scope).orderBy(desc(termsDocuments.versionNo)).limit(1);
      const [published] = await tx
        .select()
        .from(termsDocuments)
        .where(and(scope, eq(termsDocuments.status, 'published')))
        .limit(1);
      const title = dto.title?.trim() || published?.title;
      const body = dto.body ?? published?.body;
      if (!title) throw ValidationFailedError.field('title', 'Enter a title for the first version.');
      if (!body?.trim()) throw ValidationFailedError.field('body', 'Enter the text for the first version.');
      const id = randomUUID();
      const versionNo = (latest?.versionNo ?? 0) + 1;
      await tx.insert(termsDocuments).values({
        id,
        kind,
        audience,
        versionNo,
        status: 'draft',
        title,
        body,
        basedOnVersionId: published?.id ?? null,
        requiresReacceptance: true,
        createdBy: actor.userId,
      });
      await this.audit.record(
        {
          action: 'terms.draft_created',
          entityType: 'terms_document',
          entityId: id,
          companyId: null,
          summary: `Drafted ${TERMS_KIND_LABELS[kind]} v${versionNo} (${TERMS_AUDIENCE_LABELS[audience]})`,
          after: { kind, audience, versionNo, title },
        },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  updateDraft(id: string, dto: UpdateTermsDraftDto, actor: Actor = RequestContext.requireActor()): Promise<TermsDetail> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'draft') throw new ConflictError('TERMS_NOT_DRAFT', 'Published terms cannot be edited. Create a new draft instead.');
      const next = {
        title: dto.title?.trim() ?? row.title,
        body: dto.body ?? row.body,
        requiresReacceptance: dto.requiresReacceptance ?? row.requiresReacceptance,
      };
      if (!next.body.trim()) throw ValidationFailedError.field('body', 'Enter the document text.');
      const updated = await tx
        .update(termsDocuments)
        .set({ ...next, updatedAt: new Date(), rowVersion: row.rowVersion + 1 })
        .where(and(eq(termsDocuments.id, id), eq(termsDocuments.rowVersion, dto.rowVersion)))
        .returning({ id: termsDocuments.id });
      if (!updated.length) throw ConflictError.stale('terms draft');
      await this.audit.recordChange(
        { action: 'terms.draft_updated', entityType: 'terms_document', entityId: id, companyId: null, summary: `Edited ${TERMS_KIND_LABELS[row.kind]} v${row.versionNo} draft` },
        { title: row.title, bodySha256: termsFingerprint(row.body), requiresReacceptance: row.requiresReacceptance },
        { title: next.title, bodySha256: termsFingerprint(next.body), requiresReacceptance: next.requiresReacceptance },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  deleteDraft(id: string, rowVersion: number): Promise<void> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'draft') throw new ConflictError('TERMS_NOT_DRAFT', 'Only drafts can be deleted.');
      if (row.rowVersion !== rowVersion) throw ConflictError.stale('terms draft');
      // Pending readiness items pointing at the draft keep their reference text; the link is cleared by withdrawal.
      const linked = await tx
        .select({ id: releaseReadinessItems.id })
        .from(releaseReadinessItems)
        .where(and(eq(releaseReadinessItems.subjectType, 'terms_document'), eq(releaseReadinessItems.subjectId, id), inArray(releaseReadinessItems.status, ['pending_approval', 'approved'])))
        .limit(1);
      if (linked.length) throw new ConflictError('TERMS_DRAFT_IN_REVIEW', 'This draft is linked to a readiness item awaiting or holding approval. Withdraw or revoke it first.');
      await tx.delete(termsDocuments).where(eq(termsDocuments.id, id));
      await this.audit.record(
        {
          action: 'terms.draft_deleted',
          entityType: 'terms_document',
          entityId: id,
          companyId: null,
          summary: `Deleted ${TERMS_KIND_LABELS[row.kind]} v${row.versionNo} draft`,
          before: { title: row.title, versionNo: row.versionNo },
        },
        tx,
      );
    });
  }

  async publish(id: string, dto: PublishTermsDto, actor: Actor = RequestContext.requireActor()): Promise<TermsDetail> {
    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
    if (Number.isNaN(effectiveFrom.getTime())) throw ValidationFailedError.field('effectiveFrom', 'Enter a valid date and time.');
    if (effectiveFrom.getTime() < Date.now() - 5 * 60_000) throw ValidationFailedError.field('effectiveFrom', 'The effective date cannot be in the past.');
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'draft') throw new ConflictError('TERMS_NOT_DRAFT', 'This version has already been published.');
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('terms draft');
      const sha = termsFingerprint(row.body);
      const approval = await this.readiness.assertGate(tx, 'terms_publication', { type: 'terms_document', id, key: sha }, 'Publishing terms');
      if (dto.readinessItemId && approval && approval.id !== dto.readinessItemId) {
        const [chosen] = await tx.select().from(releaseReadinessItems).where(eq(releaseReadinessItems.id, dto.readinessItemId)).limit(1);
        if (!chosen || chosen.status !== 'approved' || chosen.subjectId !== id || chosen.subjectKey !== sha) {
          throw new BusinessRuleError('READINESS_ITEM_MISMATCH', 'The chosen readiness item does not approve this text.');
        }
      }
      const now = new Date();
      const [previous] = await tx
        .select()
        .from(termsDocuments)
        .where(and(eq(termsDocuments.kind, row.kind), eq(termsDocuments.audience, row.audience), eq(termsDocuments.status, 'published')))
        .limit(1)
        .for('update');
      if (previous) {
        await tx
          .update(termsDocuments)
          .set({ status: 'superseded', supersededAt: now, updatedAt: now, rowVersion: previous.rowVersion + 1 })
          .where(eq(termsDocuments.id, previous.id));
      }
      await tx
        .update(termsDocuments)
        .set({
          status: 'published',
          bodySha256: sha,
          changeNote: dto.changeNote.trim(),
          effectiveFrom,
          publishedBy: actor.userId,
          publishedAt: now,
          updatedAt: now,
          rowVersion: row.rowVersion + 1,
        })
        .where(eq(termsDocuments.id, id));
      await this.audit.record(
        {
          action: 'terms.published',
          entityType: 'terms_document',
          entityId: id,
          companyId: null,
          summary: `Published ${TERMS_KIND_LABELS[row.kind]} v${row.versionNo} (${TERMS_AUDIENCE_LABELS[row.audience]})${approval ? ` under ${approval.reference}` : ''}`,
          reason: dto.changeNote.trim(),
          before: previous ? { publishedVersionId: previous.id, versionNo: previous.versionNo } : null,
          after: { versionNo: row.versionNo, bodySha256: sha, effectiveFrom: effectiveFrom.toISOString(), requiresReacceptance: row.requiresReacceptance, readinessItem: approval?.reference ?? null },
        },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  async retire(id: string, dto: RetireTermsDto, actor: Actor = RequestContext.requireActor()): Promise<TermsDetail> {
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (!['published', 'superseded'].includes(row.status)) throw new ConflictError('TERMS_NOT_RETIRABLE', 'Only published or superseded versions can be retired.');
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('terms version');
      const now = new Date();
      await tx
        .update(termsDocuments)
        .set({ status: 'retired', retiredBy: actor.userId, retiredAt: now, retiredReason: dto.reason.trim(), updatedAt: now, rowVersion: row.rowVersion + 1 })
        .where(eq(termsDocuments.id, id));
      await this.audit.record(
        {
          action: 'terms.retired',
          entityType: 'terms_document',
          entityId: id,
          companyId: null,
          summary: `Retired ${TERMS_KIND_LABELS[row.kind]} v${row.versionNo}`,
          reason: dto.reason.trim(),
          before: { status: row.status },
          after: { status: 'retired' },
        },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  // ---------------------------------------------------------------- helpers

  private async load(tx: Tx, id: string, forUpdate = false): Promise<TermsRow> {
    if (!isUuid(id)) throw new NotFoundError('Terms version');
    const q = tx.select().from(termsDocuments).where(eq(termsDocuments.id, id)).limit(1);
    const [row] = forUpdate ? await q.for('update') : await q;
    if (!row) throw new NotFoundError('Terms version');
    return row;
  }

  private async acceptanceCounts(tx: Tx, ids: string[]): Promise<Map<string, number>> {
    if (!ids.length) return new Map();
    const rows = await tx
      .select({ id: termsAcceptances.termsDocumentId, n: count() })
      .from(termsAcceptances)
      .where(inArray(termsAcceptances.termsDocumentId, ids))
      .groupBy(termsAcceptances.termsDocumentId);
    return new Map(rows.map((r) => [r.id, Number(r.n)]));
  }

  private summaryOf(r: TermsRow, names: Map<string, string>, acceptanceCount: number): TermsSummary {
    return {
      id: r.id,
      kind: r.kind,
      kindLabel: TERMS_KIND_LABELS[r.kind],
      audience: r.audience,
      audienceLabel: TERMS_AUDIENCE_LABELS[r.audience],
      versionNo: r.versionNo,
      status: r.status,
      title: r.title,
      changeNote: r.changeNote,
      requiresReacceptance: r.requiresReacceptance,
      effectiveFrom: iso(r.effectiveFrom),
      publishedAt: iso(r.publishedAt),
      publishedBy: personRef(r.publishedBy, names),
      retiredAt: iso(r.retiredAt),
      acceptanceCount,
      updatedAt: r.updatedAt.toISOString(),
      rowVersion: r.rowVersion,
    };
  }

  private async detail(tx: Tx, id: string, actor: Actor): Promise<TermsDetail> {
    const row = await this.load(tx, id);
    const counts = await this.acceptanceCounts(tx, [id]);
    const names = await userNames(tx, [row.publishedBy, row.createdBy, row.retiredBy]);
    const items = await tx
      .select()
      .from(releaseReadinessItems)
      .where(and(eq(releaseReadinessItems.subjectType, 'terms_document'), eq(releaseReadinessItems.subjectId, id)))
      .orderBy(desc(releaseReadinessItems.updatedAt));
    const fingerprint = row.bodySha256 ?? termsFingerprint(row.body);
    const enforced = (await this.readiness.enforcedGates(tx)).includes('terms_publication');
    const approved = items.some((i) => i.status === 'approved' && i.gate === 'terms_publication' && i.subjectKey === fingerprint);
    const manage = can(actor, READINESS_MANAGE);
    return {
      ...this.summaryOf(row, names, counts.get(id) ?? 0),
      body: row.body,
      bodySha256: row.bodySha256,
      basedOnVersionId: row.basedOnVersionId,
      createdBy: personRef(row.createdBy, names)!,
      retiredBy: personRef(row.retiredBy, names),
      retiredReason: row.retiredReason,
      supersededAt: iso(row.supersededAt),
      approvals: items
        .filter((i) => !['withdrawn'].includes(i.status))
        .map((i) => ({ id: i.id, reference: i.reference, status: i.status, matchesText: i.subjectKey === fingerprint })),
      publicationGateEnforced: enforced,
      actions: {
        canEdit: manage && row.status === 'draft',
        canDelete: manage && row.status === 'draft',
        canPublish: manage && row.status === 'draft' && (!enforced || approved),
        canRetire: manage && ['published', 'superseded'].includes(row.status),
      },
    };
  }
}
