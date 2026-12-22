import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { can } from '../../../common/auth/decorators';
import { StepUpService } from '../../../common/auth/step-up';
import { type Actor, RequestContext } from '../../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../../common/errors/app-errors';
import { sha256Hex } from '../../../common/utils/crypto';
import { AuditService } from '../../../core/audit/audit.service';
import { NotifierService } from '../../../core/notifications/notifier.service';
import { DbService } from '../../../database/db.service';
import type { Tx } from '../../../database/db.types';
import { declarationTemplates, masterApprovals, SIGNER_ROLES } from '../../../database/schema';
import { SAMPLE_WORDING_NOTICE } from '../../../database/seed/reference/declaration-templates';
import { isUuid, iso, personRef, platformPermissionHolders, userNames } from '../shared/platform-support';
import type { ApproveDeclarationDto, DeclarationListQueryDto, RetireDeclarationDto, ReturnDeclarationDto, UpdateDeclarationDraftDto } from './dto/declarations.dto';
import type { DeclarationDetail, DeclarationList, DeclarationSummary } from './dto/declarations.response';

type DeclarationRow = typeof declarationTemplates.$inferSelect;

export const DECLARATIONS_MANAGE = 'platform.declarations.manage';
export const DECLARATIONS_PUBLISH = 'platform.declarations.publish';

export const SIGNER_ROLE_LABELS: Record<string, string> = {
  installer: 'Installer',
  designer: 'Designer',
  electrician: 'Electrician',
  customer: 'Customer',
};

/**
 * Declaration and electronic-signing consent wording per signer role (BRD p10, p17-20; S21 sub-page
 * /settings/declarations). Draft → submit → second-person approval (platform.declarations.publish, never
 * the author, step-up) publishes the version with fixed hashes and supersedes the previous one. A return
 * sends it back to draft with a comment. Signatures bind to the version they were made on, so replacing
 * wording never changes signed records.
 */
@Injectable()
export class DeclarationsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly stepUp: StepUpService,
  ) {}

  list(query: DeclarationListQueryDto): Promise<DeclarationList> {
    return this.db.tx(async (tx) => {
      const where: SQL[] = [];
      if (query.role) where.push(eq(declarationTemplates.role, query.role as DeclarationRow['role']));
      if (query.status) where.push(eq(declarationTemplates.status, query.status as DeclarationRow['status']));
      const rows = await tx
        .select()
        .from(declarationTemplates)
        .where(where.length ? and(...where) : undefined)
        .orderBy(asc(declarationTemplates.role), desc(declarationTemplates.versionNo));
      const roles = SIGNER_ROLES.filter((r) => !query.role || r === query.role).map((role) => {
        const mine = rows.filter((r) => r.role === role).map((r) => this.summaryOf(r));
        return {
          role,
          roleLabel: SIGNER_ROLE_LABELS[role],
          published: mine.find((r) => r.status === 'published') ?? null,
          open: mine.find((r) => r.status === 'draft' || r.status === 'in_review') ?? null,
          history: mine,
        };
      });
      return { roles };
    });
  }

  get(id: string, actor: Actor = RequestContext.requireActor()): Promise<DeclarationDetail> {
    return this.db.tx((tx) => this.detail(tx, id, actor));
  }

  createDraft(role: string, actor: Actor = RequestContext.requireActor()): Promise<DeclarationDetail> {
    return this.db.tx(async (tx) => {
      const r = role as DeclarationRow['role'];
      const versions = await tx.select().from(declarationTemplates).where(eq(declarationTemplates.role, r)).orderBy(desc(declarationTemplates.versionNo));
      const open = versions.find((v) => v.status === 'draft' || v.status === 'in_review');
      if (open) throw new ConflictError('DRAFT_EXISTS', `${SIGNER_ROLE_LABELS[r]} wording already has an open draft (v${open.versionNo}).`, { draftId: open.id });
      const source = versions.find((v) => v.status === 'published') ?? versions[0];
      if (!source) throw new BusinessRuleError('NO_BASE_WORDING', `${SIGNER_ROLE_LABELS[r]} has no wording to start from.`);
      const id = randomUUID();
      const versionNo = versions[0]!.versionNo + 1;
      await tx.insert(declarationTemplates).values({
        id,
        code: source.code,
        role: r,
        versionNo,
        title: source.title,
        body: source.body,
        consentText: source.consentText,
        consentVersion: source.consentVersion,
        prerequisiteTaskCodes: source.prerequisiteTaskCodes,
        basedOnVersionId: source.id,
        status: 'draft',
        createdBy: actor.userId,
      });
      await this.audit.record(
        {
          action: 'declaration.draft_created',
          entityType: 'declaration_template',
          entityId: id,
          companyId: null,
          summary: `Drafted ${SIGNER_ROLE_LABELS[r]} declaration v${versionNo} from v${source.versionNo}`,
          after: { role: r, versionNo, basedOn: source.versionNo },
        },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  updateDraft(id: string, dto: UpdateDeclarationDraftDto, actor: Actor = RequestContext.requireActor()): Promise<DeclarationDetail> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'draft') throw new ConflictError('DECLARATION_NOT_DRAFT', 'Only drafts can be edited. Versions in review are frozen until the decision.');
      const next = {
        title: dto.title?.trim() ?? row.title,
        body: dto.body?.trim() ?? row.body,
        consentText: dto.consentText?.trim() ?? row.consentText,
        prerequisiteTaskCodes: dto.prerequisiteTaskCodes ? [...new Set(dto.prerequisiteTaskCodes)] : row.prerequisiteTaskCodes,
        changeNote: dto.changeNote !== undefined ? dto.changeNote.trim() || null : row.changeNote,
      };
      const updated = await tx
        .update(declarationTemplates)
        .set({ ...next, updatedAt: new Date(), rowVersion: row.rowVersion + 1 })
        .where(and(eq(declarationTemplates.id, id), eq(declarationTemplates.rowVersion, dto.rowVersion)))
        .returning({ id: declarationTemplates.id });
      if (!updated.length) throw ConflictError.stale('declaration draft');
      await this.audit.recordChange(
        { action: 'declaration.draft_updated', entityType: 'declaration_template', entityId: id, companyId: null, summary: `Edited ${SIGNER_ROLE_LABELS[row.role]} declaration v${row.versionNo} draft` },
        { title: row.title, bodyHash: sha256Hex(row.body), consentTextHash: sha256Hex(row.consentText), prerequisiteTaskCodes: row.prerequisiteTaskCodes, changeNote: row.changeNote },
        { title: next.title, bodyHash: sha256Hex(next.body), consentTextHash: sha256Hex(next.consentText), prerequisiteTaskCodes: next.prerequisiteTaskCodes, changeNote: next.changeNote },
        tx,
      );
      return this.detail(tx, id, actor);
    });
  }

  deleteDraft(id: string, rowVersion: number): Promise<void> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'draft') throw new ConflictError('DECLARATION_NOT_DRAFT', 'Only drafts can be deleted.');
      if (row.rowVersion !== rowVersion) throw ConflictError.stale('declaration draft');
      const reviewed = await tx.select({ id: masterApprovals.id }).from(masterApprovals).where(eq(masterApprovals.declarationTemplateId, id)).limit(1);
      if (reviewed.length) throw new ConflictError('DECLARATION_HAS_REVIEWS', 'This draft has review history and cannot be deleted. Keep editing it instead.');
      await tx.delete(declarationTemplates).where(eq(declarationTemplates.id, id));
      await this.audit.record(
        {
          action: 'declaration.draft_deleted',
          entityType: 'declaration_template',
          entityId: id,
          companyId: null,
          summary: `Deleted ${SIGNER_ROLE_LABELS[row.role]} declaration v${row.versionNo} draft`,
          before: { title: row.title, versionNo: row.versionNo },
        },
        tx,
      );
    });
  }

  submit(id: string, rowVersion: number, actor: Actor = RequestContext.requireActor()): Promise<DeclarationDetail> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'draft') throw new ConflictError('DECLARATION_NOT_DRAFT', 'Only drafts can be submitted.');
      if (!row.changeNote || row.changeNote.trim().length < 5) throw ValidationFailedError.field('changeNote', 'Describe what changed before submitting.');
      if (row.body.includes(SAMPLE_WORDING_NOTICE)) throw ValidationFailedError.field('body', 'Remove the sample-wording notice and enter the approved wording.');
      const updated = await tx
        .update(declarationTemplates)
        .set({ status: 'in_review', submissionNo: row.submissionNo + 1, submittedBy: actor.userId, submittedAt: new Date(), updatedAt: new Date(), rowVersion: row.rowVersion + 1 })
        .where(and(eq(declarationTemplates.id, id), eq(declarationTemplates.rowVersion, rowVersion)))
        .returning({ id: declarationTemplates.id });
      if (!updated.length) throw ConflictError.stale('declaration draft');
      await this.audit.record(
        {
          action: 'declaration.submitted',
          entityType: 'declaration_template',
          entityId: id,
          companyId: null,
          summary: `Submitted ${SIGNER_ROLE_LABELS[row.role]} declaration v${row.versionNo} for approval`,
          before: { status: 'draft' },
          after: { status: 'in_review', submissionNo: row.submissionNo + 1 },
        },
        tx,
      );
      const reviewers = (await platformPermissionHolders(tx, DECLARATIONS_PUBLISH)).filter((u) => u !== row.createdBy && u !== actor.userId);
      if (reviewers.length) {
        await this.notifier.notify(
          {
            userIds: reviewers,
            companyId: null,
            type: 'declaration.review_requested',
            title: `Declaration wording awaiting approval • ${SIGNER_ROLE_LABELS[row.role]} v${row.versionNo}`,
            body: row.changeNote.slice(0, 160),
            severity: 'warning',
            link: `/settings/declarations/${id}`,
            entityType: 'declaration_template',
            entityId: id,
            requiresAction: 'approval',
          },
          tx,
        );
      }
      return this.detail(tx, id, actor);
    });
  }

  /** Second-person approval publishes the version (hashes fixed, previous version superseded). */
  async approve(id: string, dto: ApproveDeclarationDto, actor: Actor = RequestContext.requireActor()): Promise<DeclarationDetail> {
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'in_review') throw new ConflictError('DECLARATION_NOT_IN_REVIEW', 'Only wording in review can be approved.');
      if (row.createdBy === actor.userId || row.submittedBy === actor.userId) {
        throw new ForbiddenError('You prepared this wording. Another approver must approve it.', 'SELF_APPROVAL_NOT_ALLOWED');
      }
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('declaration');
      await tx.insert(masterApprovals).values({
        declarationTemplateId: id,
        submissionNo: row.submissionNo,
        reviewerId: actor.userId,
        decision: 'approved',
        comment: dto.comment?.trim() || null,
      });
      const now = new Date();
      const [previous] = await tx
        .select()
        .from(declarationTemplates)
        .where(and(eq(declarationTemplates.role, row.role), eq(declarationTemplates.status, 'published')))
        .limit(1)
        .for('update');
      if (previous) {
        await tx
          .update(declarationTemplates)
          .set({ status: 'superseded', supersededAt: now, updatedAt: now, rowVersion: previous.rowVersion + 1 })
          .where(eq(declarationTemplates.id, previous.id));
      }
      const consentChanged = previous ? previous.consentText !== row.consentText : false;
      const consentVersion = previous ? (consentChanged ? previous.consentVersion + 1 : previous.consentVersion) : row.consentVersion;
      await tx
        .update(declarationTemplates)
        .set({
          status: 'published',
          approvedBy: actor.userId,
          approvedAt: now,
          publishedAt: now,
          consentVersion,
          bodyHash: sha256Hex(row.body),
          consentTextHash: sha256Hex(row.consentText),
          updatedAt: now,
          rowVersion: row.rowVersion + 1,
        })
        .where(eq(declarationTemplates.id, id));
      await this.audit.record(
        {
          action: 'declaration.published',
          entityType: 'declaration_template',
          entityId: id,
          companyId: null,
          summary: `Approved and published ${SIGNER_ROLE_LABELS[row.role]} declaration v${row.versionNo}${consentChanged ? ` (consent wording v${consentVersion})` : ''}`,
          reason: dto.comment?.trim() || null,
          before: previous ? { publishedVersion: previous.versionNo } : null,
          after: { publishedVersion: row.versionNo, consentVersion, bodyHash: sha256Hex(row.body) },
        },
        tx,
      );
      const author = row.submittedBy ?? row.createdBy;
      if (author) {
        await this.notifier.notify(
          {
            userIds: [author],
            companyId: null,
            type: 'declaration.published',
            title: `Declaration wording published • ${SIGNER_ROLE_LABELS[row.role]} v${row.versionNo}`,
            body: 'New signatures use this wording from now on.',
            severity: 'success',
            link: `/settings/declarations/${id}`,
            entityType: 'declaration_template',
            entityId: id,
          },
          tx,
        );
      }
      return this.detail(tx, id, actor);
    });
  }

  async returnForChanges(id: string, dto: ReturnDeclarationDto, actor: Actor = RequestContext.requireActor()): Promise<DeclarationDetail> {
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status !== 'in_review') throw new ConflictError('DECLARATION_NOT_IN_REVIEW', 'Only wording in review can be returned.');
      if (row.createdBy === actor.userId || row.submittedBy === actor.userId) {
        throw new ForbiddenError('You prepared this wording. Withdraw it by asking another approver to return it.', 'SELF_APPROVAL_NOT_ALLOWED');
      }
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('declaration');
      await tx.insert(masterApprovals).values({
        declarationTemplateId: id,
        submissionNo: row.submissionNo,
        reviewerId: actor.userId,
        decision: 'returned',
        comment: dto.comment.trim(),
      });
      await tx
        .update(declarationTemplates)
        .set({ status: 'draft', updatedAt: new Date(), rowVersion: row.rowVersion + 1 })
        .where(eq(declarationTemplates.id, id));
      await this.audit.record(
        {
          action: 'declaration.returned',
          entityType: 'declaration_template',
          entityId: id,
          companyId: null,
          summary: `Returned ${SIGNER_ROLE_LABELS[row.role]} declaration v${row.versionNo} for changes`,
          reason: dto.comment.trim(),
          before: { status: 'in_review' },
          after: { status: 'draft' },
        },
        tx,
      );
      const author = row.submittedBy ?? row.createdBy;
      if (author) {
        await this.notifier.notify(
          {
            userIds: [author],
            companyId: null,
            type: 'declaration.returned',
            title: `Declaration wording returned • ${SIGNER_ROLE_LABELS[row.role]} v${row.versionNo}`,
            body: dto.comment.trim().slice(0, 160),
            severity: 'warning',
            link: `/settings/declarations/${id}`,
            entityType: 'declaration_template',
            entityId: id,
          },
          tx,
        );
      }
      return this.detail(tx, id, actor);
    });
  }

  /** Superseded versions only: the published version stays until a replacement is published. */
  async retire(id: string, dto: RetireDeclarationDto, actor: Actor = RequestContext.requireActor()): Promise<DeclarationDetail> {
    await this.stepUp.assert(actor);
    return this.db.tx(async (tx) => {
      const row = await this.load(tx, id, true);
      if (row.status === 'published') throw new BusinessRuleError('DECLARATION_IN_USE', 'The published wording is in use. Publish a replacement first.');
      if (row.status !== 'superseded') throw new ConflictError('DECLARATION_NOT_RETIRABLE', 'Only superseded versions can be retired.');
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('declaration');
      const now = new Date();
      await tx
        .update(declarationTemplates)
        .set({ status: 'retired', retiredBy: actor.userId, retiredAt: now, retiredReason: dto.reason.trim(), updatedAt: now, rowVersion: row.rowVersion + 1 })
        .where(eq(declarationTemplates.id, id));
      await this.audit.record(
        {
          action: 'declaration.retired',
          entityType: 'declaration_template',
          entityId: id,
          companyId: null,
          summary: `Retired ${SIGNER_ROLE_LABELS[row.role]} declaration v${row.versionNo}`,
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

  private async load(tx: Tx, id: string, forUpdate = false): Promise<DeclarationRow> {
    if (!isUuid(id)) throw new NotFoundError('Declaration wording');
    const q = tx.select().from(declarationTemplates).where(eq(declarationTemplates.id, id)).limit(1);
    const [row] = forUpdate ? await q.for('update') : await q;
    if (!row) throw new NotFoundError('Declaration wording');
    return row;
  }

  private summaryOf(r: DeclarationRow): DeclarationSummary {
    return {
      id: r.id,
      code: r.code,
      role: r.role,
      roleLabel: SIGNER_ROLE_LABELS[r.role],
      versionNo: r.versionNo,
      title: r.title,
      status: r.status,
      consentVersion: r.consentVersion,
      changeNote: r.changeNote,
      isSampleWording: r.body.includes(SAMPLE_WORDING_NOTICE),
      publishedAt: iso(r.publishedAt),
      updatedAt: r.updatedAt.toISOString(),
      rowVersion: r.rowVersion,
    };
  }

  private async detail(tx: Tx, id: string, actor: Actor): Promise<DeclarationDetail> {
    const row = await this.load(tx, id);
    const reviews = await tx.select().from(masterApprovals).where(eq(masterApprovals.declarationTemplateId, id)).orderBy(asc(masterApprovals.decidedAt));
    const names = await userNames(tx, [row.createdBy, row.submittedBy, row.approvedBy, ...reviews.map((r) => r.reviewerId)]);
    const manage = can(actor, DECLARATIONS_MANAGE);
    const publish = can(actor, DECLARATIONS_PUBLISH);
    const independent = row.createdBy !== actor.userId && row.submittedBy !== actor.userId;
    return {
      ...this.summaryOf(row),
      body: row.body,
      consentText: row.consentText,
      prerequisiteTaskCodes: row.prerequisiteTaskCodes,
      bodyHash: row.bodyHash,
      consentTextHash: row.consentTextHash,
      basedOnVersionId: row.basedOnVersionId,
      createdBy: personRef(row.createdBy, names),
      submissionNo: row.submissionNo,
      submittedBy: personRef(row.submittedBy, names),
      submittedAt: iso(row.submittedAt),
      approvedBy: personRef(row.approvedBy, names),
      approvedAt: iso(row.approvedAt),
      supersededAt: iso(row.supersededAt),
      retiredAt: iso(row.retiredAt),
      retiredReason: row.retiredReason,
      reviews: reviews.map((r) => ({
        id: r.id,
        submissionNo: r.submissionNo,
        decision: r.decision,
        reviewer: personRef(r.reviewerId, names)!,
        comment: r.comment,
        decidedAt: r.decidedAt.toISOString(),
      })),
      actions: {
        canEdit: manage && row.status === 'draft',
        canDelete: manage && row.status === 'draft' && row.submissionNo === 0,
        canSubmit: manage && row.status === 'draft',
        canApprove: publish && row.status === 'in_review' && independent,
        canReturn: publish && row.status === 'in_review' && independent,
        canRetire: manage && row.status === 'superseded',
      },
    };
  }
}
