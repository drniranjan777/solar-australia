import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import { StepUpService } from '../../common/auth/step-up';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { likePattern, offsetOf, orderByFrom, paged } from '../../common/http/pagination';
import { localIsoDate } from '../../common/utils/dates';
import { config } from '../../config/env';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import {
  auditLogs,
  masterApprovals,
  platformMemberships,
  platformSettings,
  rolePermissions,
  stcReferenceSources,
  stcRuleSets,
  stcRuleTestCases,
  stcRuleTestRuns,
  stcRuleVersions,
  users,
  type StcFixtureInputs,
  type StcRuleParameters,
  type StcValidInputs,
} from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';
import type {
  CreateFixtureDto,
  CreateReferenceSourceDto,
  CreateRuleVersionDto,
  ListRuleVersionsQueryDto,
  RuleApprovalDto,
  RuleParametersDto,
  Technology,
  UpdateReferenceSourceDto,
  UpdateRuleVersionDto,
  ValidInputsDto,
} from './dto/stc-rules.dto';
import type {
  ApprovalItem,
  LockReasonItem,
  PersonRef,
  StcFixtureItem,
  StcFixtureList,
  StcReferenceSourceItem,
  StcReferenceSourceList,
  StcRuleControls,
  StcRuleVersionDetail,
  StcRuleVersionPage,
  StcRuleVersionSummary,
  StcTestRunItem,
  StcTestRunPage,
  VersionActions,
} from './dto/stc-rules.response';
import { runFixture } from './engine/engine';
import { parametersHash } from './engine/hash';
import { auDate, boundaryTests, defaultMethodFor, emptyParameters, METHOD_DEFINITIONS, methodFor, nextIsoDate, previousIsoDate, validateParameters } from './engine/methods';
import { AU_STATES, STC_ENGINE_VERSION, type FixtureSnapshot, type RuleVersionSnapshot, type StcTechnology } from './engine/types';
import { toSnapshot } from './stc-engine.service';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type VersionRow = typeof stcRuleVersions.$inferSelect;
type FixtureRow = typeof stcRuleTestCases.$inferSelect;
type RunRow = typeof stcRuleTestRuns.$inferSelect;
type SourceRow = typeof stcReferenceSources.$inferSelect;

interface LoadedVersion {
  row: VersionRow;
  set: { id: string; code: string; name: string; systemType: StcTechnology };
  source: SourceRow | null;
}

export const STC_RULE_PERMISSIONS = {
  read: 'platform.rules.read',
  manage: 'platform.rules.manage',
  publish: 'platform.rules.publish',
} as const;

export const REQUIRED_REVIEWERS_SETTING = 'stcRules.requiredReviewers';

const TECH_LABEL: Record<StcTechnology, string> = { pv: 'PV', battery: 'Battery' };

const ROUNDING_LABELS: Record<string, string> = {
  floor: 'Round down to whole STCs',
  half_up: 'Round to nearest (half up)',
  half_even: 'Round half to even',
  ceil: 'Round up to whole STCs',
};

const REVISION_LABELS: Record<string, string> = {
  date_change: 'Date change',
  factor_change: 'Factor change',
  boundary_change: 'Boundary change',
  correction: 'Correction',
  new_region: 'New region',
  other: 'Other',
};

const DEFAULT_RULE_SETS: Record<StcTechnology, { code: string; name: string; description: string }> = {
  pv: { code: 'PV', name: 'Small-scale solar PV', description: 'PV entitlement by postcode zone, zone rating and deeming period.' },
  battery: { code: 'BATTERY', name: 'Small-scale battery', description: 'Battery entitlement by usable capacity band and installation date band.' },
};

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/**
 * S07 STC calculation rules: drafts of versioned rule parameters, calculator fixtures and test runs,
 * submission, independent second-person approval and publication, retirement, reference sources and
 * control checks. Platform-wide master data (platform scope; RLS shows tenants only published history).
 */
@Injectable()
export class StcRulesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly stepUp: StepUpService,
  ) {}

  // ================================================================== reads

  async list(actor: Actor, query: ListRuleVersionsQueryDto): Promise<StcRuleVersionPage> {
    return this.db.tx(async (tx) => {
      const filters: SQL[] = [];
      if (query.technology) filters.push(eq(stcRuleSets.systemType, query.technology));
      if (query.status) filters.push(eq(stcRuleVersions.status, query.status));
      if (query.q?.trim()) {
        const q = query.q.trim().replace(/^v/i, '');
        const byNo = /^\d+$/.test(q) ? eq(stcRuleVersions.versionNo, Number(q)) : undefined;
        filters.push(or(ilike(stcRuleVersions.name, likePattern(query.q)), ilike(stcRuleSets.code, likePattern(query.q)), ...(byNo ? [byNo] : []))!);
      }
      const where = filters.length ? and(...filters) : undefined;
      const order = orderByFrom(
        query.sort,
        { versionNo: stcRuleVersions.versionNo, effectiveFrom: stcRuleVersions.effectiveFrom, createdAt: stcRuleVersions.createdAt, updatedAt: stcRuleVersions.updatedAt, status: stcRuleVersions.status },
        desc(stcRuleVersions.versionNo),
      );
      const { limit, offset } = offsetOf(query);
      const rows = await tx
        .select({ version: stcRuleVersions, set: stcRuleSets })
        .from(stcRuleVersions)
        .innerJoin(stcRuleSets, eq(stcRuleSets.id, stcRuleVersions.ruleSetId))
        .where(where)
        .orderBy(asc(stcRuleSets.systemType), order, desc(stcRuleVersions.createdAt))
        .limit(limit)
        .offset(offset);
      const [{ total }] = await tx.select({ total: count() }).from(stcRuleVersions).innerJoin(stcRuleSets, eq(stcRuleSets.id, stcRuleVersions.ruleSetId)).where(where);

      const today = await this.platformToday(tx);
      const serving = await tx
        .select({ version: stcRuleVersions, set: stcRuleSets })
        .from(stcRuleVersions)
        .innerJoin(stcRuleSets, eq(stcRuleSets.id, stcRuleVersions.ruleSetId))
        .where(inArray(stcRuleVersions.status, ['published', 'superseded']));
      const snapshots = serving.map((r) => toSnapshot(r.version, r.set, null));
      const notConfigured: Technology[] = [];
      const illustrativeOnly: Technology[] = [];
      for (const tech of ['pv', 'battery'] as const) {
        const covering = snapshots.filter((s) => s.technology === tech && s.effectiveFrom <= today && (s.effectiveTo === null || s.effectiveTo >= today));
        if (!covering.some((s) => !s.isIllustrative)) {
          notConfigured.push(tech);
          if (covering.length) illustrativeOnly.push(tech);
        }
      }
      return { ...paged(rows.map((r) => this.summary(r.version, r.set)), Number(total), query), notConfigured, illustrativeOnly };
    });
  }

  async detail(actor: Actor, id: string): Promise<StcRuleVersionDetail> {
    return this.db.tx(async (tx) => this.buildDetail(tx, actor, await this.load(tx, id)));
  }

  async controls(): Promise<StcRuleControls> {
    return this.db.tx(async (tx) => ({
      requiredReviewers: await this.requiredReviewers(tx),
      missingRuleBehaviour: 'block_estimate' as const,
      engineVersion: STC_ENGINE_VERSION,
      illustrativeAllowed: config().APP_ENV !== 'production',
      environment: config().APP_ENV,
      methods: Object.values(METHOD_DEFINITIONS).map((m) => ({
        code: m.code,
        technology: m.technology,
        label: m.label,
        description: m.description,
        tables: m.tables.map((t) => ({ key: t.key, label: t.label, columns: t.columns.map((c) => ({ ...c })), requiresFixturePerRow: t.requiresFixturePerRow })),
        validInputs: m.validInputs.map((f) => ({ ...f })),
        fixtureInputs: [...m.fixtureInputs],
      })),
      roundingModes: Object.entries(ROUNDING_LABELS).map(([value, label]) => ({ value, label })),
      revisionReasons: Object.entries(REVISION_LABELS).map(([value, label]) => ({ value, label })),
      regions: [{ value: 'AU', label: 'Australia' }, ...AU_STATES.map((s) => ({ value: s, label: s }))],
    }));
  }

  // ================================================================== versions

  async create(actor: Actor, dto: CreateRuleVersionDto): Promise<StcRuleVersionDetail> {
    if (dto.revisionReason === 'other' && !dto.revisionNote?.trim()) {
      throw ValidationFailedError.field('revisionNote', 'Describe the revision when the reason is "Other".');
    }
    return this.db.tx(async (tx) => {
      const set = await this.ruleSetFor(tx, dto.technology);
      let base: LoadedVersion | null = null;
      if (dto.basedOnVersionId) {
        base = await this.load(tx, dto.basedOnVersionId);
        if (base.set.systemType !== dto.technology) throw ValidationFailedError.field('basedOnVersionId', `Choose a ${TECH_LABEL[dto.technology]} version to base this one on.`);
      }
      await tx.execute(sql`select id from stc_rule_sets where id = ${set.id} for update`);
      const [{ maxNo }] = await tx.select({ maxNo: sql<number | null>`max(${stcRuleVersions.versionNo})` }).from(stcRuleVersions).where(eq(stcRuleVersions.ruleSetId, set.id));
      const versionNo = Number(maxNo ?? 0) + 1;
      const today = await this.platformToday(tx);
      const methodCode = base?.row.methodCode ?? defaultMethodFor(dto.technology);
      const effectiveFrom = base && base.row.effectiveFrom >= today ? nextIsoDate(base.row.effectiveFrom) : today;
      const parameters = base ? structuredClone(base.row.parameters) : emptyParameters(methodCode);
      const id = randomUUID();
      await tx.insert(stcRuleVersions).values({
        id,
        ruleSetId: set.id,
        versionNo,
        name: dto.name?.trim() || base?.row.name || methodFor(methodCode).label,
        status: 'draft',
        methodCode,
        effectiveFrom,
        regions: base ? [...base.row.regions] : [],
        parameters,
        parametersHash: parametersHash(parameters),
        validInputs: base ? structuredClone(base.row.validInputs) : {},
        roundingMode: base?.row.roundingMode ?? 'floor',
        roundingConfirmed: false,
        revisionReason: dto.revisionReason,
        revisionNote: dto.revisionNote?.trim() || null,
        referenceSourceId: base?.row.referenceSourceId ?? null,
        sourceReference: base?.row.sourceReference ?? '',
        sourceUrl: base?.row.sourceUrl ?? null,
        isIllustrative: base?.row.isIllustrative ?? false,
        basedOnVersionId: base?.row.id ?? null,
        createdBy: actor.userId,
      });
      if (base) {
        const fixtures = await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.ruleVersionId, base.row.id)).orderBy(asc(stcRuleTestCases.createdAt));
        if (fixtures.length) {
          await tx.insert(stcRuleTestCases).values(
            fixtures.map((f) => ({
              ruleVersionId: id,
              name: f.name,
              inputs: f.inputs,
              expectedStcs: f.expectedStcs,
              referenceSourceId: f.referenceSourceId,
              referenceCapturedOn: f.referenceCapturedOn,
              source: f.source,
              createdBy: actor.userId,
            })),
          );
        }
      }
      await this.audit.record({
        action: 'stc_rule.version.created',
        entityType: 'stc_rule_version',
        entityId: id,
        companyId: null,
        summary: `Created ${TECH_LABEL[dto.technology]} rule v${versionNo} (draft)${base ? ` based on v${base.row.versionNo}` : ''}`,
        after: { technology: dto.technology, versionNo, methodCode, revisionReason: dto.revisionReason, basedOnVersionId: base?.row.id ?? null, effectiveFrom },
      });
      return this.buildDetail(tx, actor, await this.load(tx, id));
    });
  }

  async update(actor: Actor, id: string, dto: UpdateRuleVersionDto): Promise<StcRuleVersionDetail> {
    return this.db.tx(async (tx) => {
      const current = await this.load(tx, id);
      const row = current.row;
      this.assertDraft(row);
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('rule version');

      const patch: Partial<typeof stcRuleVersions.$inferInsert> = {};
      if (dto.name !== undefined) patch.name = dto.name.trim();
      if (dto.regions !== undefined) patch.regions = [...new Set(dto.regions)].sort();
      if (dto.effectiveFrom !== undefined) patch.effectiveFrom = dto.effectiveFrom;
      if (dto.effectiveTo !== undefined) patch.effectiveTo = dto.effectiveTo;
      if (dto.referenceSourceId !== undefined) {
        if (dto.referenceSourceId) {
          const [src] = await tx.select().from(stcReferenceSources).where(eq(stcReferenceSources.id, dto.referenceSourceId)).limit(1);
          if (!src) throw ValidationFailedError.field('referenceSourceId', 'Choose a reference source from the list.');
          if (!src.active && src.id !== row.referenceSourceId) throw ValidationFailedError.field('referenceSourceId', `"${src.name}" is inactive. Choose an active reference source.`);
        }
        patch.referenceSourceId = dto.referenceSourceId;
      }
      if (dto.sourceReference !== undefined) patch.sourceReference = dto.sourceReference.trim();
      if (dto.sourceUrl !== undefined) patch.sourceUrl = dto.sourceUrl;
      if (dto.revisionReason !== undefined) patch.revisionReason = dto.revisionReason;
      if (dto.revisionNote !== undefined) patch.revisionNote = dto.revisionNote?.trim() || null;
      if (dto.changeNote !== undefined) patch.changeNote = dto.changeNote?.trim() || null;
      if (dto.isIllustrative !== undefined) patch.isIllustrative = dto.isIllustrative;
      if (dto.parameters !== undefined) patch.parameters = normaliseParameters(row.methodCode, dto.parameters);
      if (dto.validInputs !== undefined) patch.validInputs = normaliseValidInputs(row.methodCode, dto.validInputs);

      // Rounding: a changed mode clears the confirmation unless it is confirmed again in the same save.
      const roundingChanged = dto.roundingMode !== undefined && dto.roundingMode !== row.roundingMode;
      if (dto.roundingMode !== undefined) patch.roundingMode = dto.roundingMode;
      const confirmed = dto.roundingConfirmed ?? (roundingChanged ? false : row.roundingConfirmed);
      if (confirmed !== row.roundingConfirmed || (roundingChanged && confirmed)) {
        patch.roundingConfirmed = confirmed;
        patch.roundingConfirmedBy = confirmed ? actor.userId : null;
        patch.roundingConfirmedAt = confirmed ? new Date() : null;
      }

      const next = { ...row, ...patch } as VersionRow;
      const fieldErrors: Record<string, string[]> = {};
      if (next.effectiveTo && next.effectiveTo < next.effectiveFrom) fieldErrors.effectiveTo = ['"Effective to" must be on or after the effective date.'];
      if (next.revisionReason === 'other' && !next.revisionNote) fieldErrors.revisionNote = ['Describe the revision when the reason is "Other".'];
      if (Object.keys(fieldErrors).length) throw new ValidationFailedError(fieldErrors);

      if (patch.parameters !== undefined) patch.parametersHash = parametersHash(patch.parameters as StcRuleParameters);

      if (patch.effectiveFrom !== undefined || patch.effectiveTo !== undefined || patch.regions !== undefined) {
        const { conflicts } = await this.periodConflicts(tx, { ...next, id: row.id });
        if (conflicts.length) {
          const c = conflicts[0];
          throw new ConflictError('OVERLAP', `Overlaps ${TECH_LABEL[current.set.systemType]} v${c.versionNo} (from ${auDate(c.effectiveFrom)}).`, {
            fieldErrors: { effectiveFrom: [`Overlaps ${TECH_LABEL[current.set.systemType]} v${c.versionNo} (from ${auDate(c.effectiveFrom)}).`] },
            versionId: c.id,
          });
        }
      }

      const resultsAffected =
        (patch.parameters !== undefined && patch.parametersHash !== row.parametersHash) ||
        (patch.validInputs !== undefined && JSON.stringify(patch.validInputs) !== JSON.stringify(row.validInputs)) ||
        roundingChanged ||
        (patch.effectiveFrom !== undefined && patch.effectiveFrom !== row.effectiveFrom) ||
        (patch.effectiveTo !== undefined && patch.effectiveTo !== row.effectiveTo);

      const updated = await tx
        .update(stcRuleVersions)
        .set({ ...patch, updatedAt: new Date(), rowVersion: sql`${stcRuleVersions.rowVersion} + 1` })
        .where(and(eq(stcRuleVersions.id, id), eq(stcRuleVersions.rowVersion, dto.rowVersion), eq(stcRuleVersions.status, 'draft')))
        .returning({ id: stcRuleVersions.id });
      if (!updated.length) throw ConflictError.stale('rule version');

      if (resultsAffected) await this.resetFixtures(tx, id);

      await this.audit.recordChange(
        {
          action: 'stc_rule.version.updated',
          entityType: 'stc_rule_version',
          entityId: id,
          companyId: null,
          summary: `Saved draft ${TECH_LABEL[current.set.systemType]} rule v${row.versionNo}${resultsAffected ? ' (fixture results reset)' : ''}`,
        },
        auditView(row),
        auditView(next),
      );
      return this.buildDetail(tx, actor, await this.load(tx, id));
    });
  }

  async remove(actor: Actor, id: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const { row, set } = await this.load(tx, id);
      this.assertDraft(row);
      if (row.submissionNo > 0) {
        throw new ConflictError('REVIEW_HISTORY', 'This draft has review history and is kept for the audit trail. Edit it or leave it unpublished.');
      }
      await tx.delete(stcRuleVersions).where(and(eq(stcRuleVersions.id, id), eq(stcRuleVersions.status, 'draft')));
      await this.audit.record({
        action: 'stc_rule.version.deleted',
        entityType: 'stc_rule_version',
        entityId: id,
        companyId: null,
        summary: `Deleted draft ${TECH_LABEL[set.systemType]} rule v${row.versionNo}`,
        before: auditView(row),
      });
    });
  }

  async submit(actor: Actor, id: string, rowVersion: number): Promise<StcRuleVersionDetail> {
    return this.db.tx(async (tx) => {
      const loaded = await this.load(tx, id);
      const { row, set } = loaded;
      this.assertDraft(row);
      if (row.rowVersion !== rowVersion) throw ConflictError.stale('rule version');
      const gate = await this.gate(tx, loaded);
      if (gate.reasons.length) {
        throw new BusinessRuleError('PUBLICATION_LOCKED', 'Publication locked: confirm rule factors, rounding and all calculator fixtures.', { reasons: gate.reasons });
      }
      const required = await this.requiredReviewers(tx);
      const submissionNo = row.submissionNo + 1;
      const updated = await tx
        .update(stcRuleVersions)
        .set({
          status: 'in_review',
          submissionNo,
          submittedBy: actor.userId,
          submittedAt: new Date(),
          requiredApprovals: required,
          updatedAt: new Date(),
          rowVersion: sql`${stcRuleVersions.rowVersion} + 1`,
        })
        .where(and(eq(stcRuleVersions.id, id), eq(stcRuleVersions.rowVersion, rowVersion), eq(stcRuleVersions.status, 'draft')))
        .returning({ id: stcRuleVersions.id });
      if (!updated.length) throw ConflictError.stale('rule version');

      await this.audit.record({
        action: 'stc_rule.version.submitted',
        entityType: 'stc_rule_version',
        entityId: id,
        companyId: null,
        summary: `Submitted ${TECH_LABEL[set.systemType]} rule v${row.versionNo} for review (${required} approval${required === 1 ? '' : 's'} required)`,
        after: { status: 'in_review', submissionNo, requiredApprovals: required, parametersHash: row.parametersHash },
      });
      const editors = await this.editorsOf(tx, id);
      const reviewers = (await this.usersHolding(tx, STC_RULE_PERMISSIONS.publish)).filter((u) => u !== row.createdBy && u !== actor.userId && !editors.has(u));
      await this.notifier.notify(
        {
          userIds: reviewers,
          companyId: null,
          type: 'stc_rule.review_requested',
          title: `${TECH_LABEL[set.systemType]} rule v${row.versionNo} needs review`,
          body: `${actor.name} submitted ${TECH_LABEL[set.systemType]} rule v${row.versionNo} effective ${auDate(row.effectiveFrom)}. ${required} independent approval${required === 1 ? ' is' : 's are'} required.`,
          severity: 'info',
          link: `/stc-rules/${id}`,
          entityType: 'stc_rule_version',
          entityId: id,
          requiresAction: 'approval',
        },
        tx,
      );
      return this.buildDetail(tx, actor, await this.load(tx, id));
    });
  }

  async decide(actor: Actor, id: string, dto: RuleApprovalDto): Promise<StcRuleVersionDetail> {
    if (dto.decision === 'return' && !dto.comment?.trim()) {
      throw ValidationFailedError.field('comment', 'Enter a comment so the author knows what to change.');
    }
    return this.db.tx(async (tx) => {
      // Row lock: concurrent decisions on one round serialise, so the final approval always sees every earlier one.
      const loaded = await this.load(tx, id, true);
      const { row, set } = loaded;
      if (row.status !== 'in_review') throw new ConflictError('INVALID_STATE', `Version ${row.versionNo} is not awaiting review.`);
      if (row.createdBy === actor.userId) throw new ForbiddenError('You authored this version. Another reviewer must approve it.', 'AUTHOR_CANNOT_APPROVE');
      if (row.submittedBy === actor.userId) throw new ForbiddenError('You submitted this version. Another reviewer must approve it.', 'AUTHOR_CANNOT_APPROVE');
      if ((await this.editorsOf(tx, id)).has(actor.userId)) {
        throw new ForbiddenError('You changed this version. Another reviewer must approve it.', 'AUTHOR_CANNOT_APPROVE');
      }
      const [already] = await tx
        .select({ id: masterApprovals.id })
        .from(masterApprovals)
        .where(and(eq(masterApprovals.stcRuleVersionId, id), eq(masterApprovals.submissionNo, row.submissionNo), eq(masterApprovals.reviewerId, actor.userId)))
        .limit(1);
      if (already) throw new ConflictError('ALREADY_DECIDED', 'You have already recorded a decision for this review round.');
      // Approval can publish a rule for every company: it needs a fresh step-up (returns do not).
      if (dto.decision === 'approve') await this.stepUp.assert(actor);

      const label = `${TECH_LABEL[set.systemType]} rule v${row.versionNo}`;
      if (dto.decision === 'return') {
        await tx.insert(masterApprovals).values({ stcRuleVersionId: id, submissionNo: row.submissionNo, reviewerId: actor.userId, decision: 'returned', comment: dto.comment!.trim() });
        await tx
          .update(stcRuleVersions)
          .set({ status: 'draft', updatedAt: new Date(), rowVersion: sql`${stcRuleVersions.rowVersion} + 1` })
          .where(and(eq(stcRuleVersions.id, id), eq(stcRuleVersions.status, 'in_review')));
        await this.audit.record({
          action: 'stc_rule.version.returned',
          entityType: 'stc_rule_version',
          entityId: id,
          companyId: null,
          summary: `Returned ${label} to draft`,
          reason: dto.comment!.trim(),
          after: { status: 'draft', submissionNo: row.submissionNo },
        });
        if (row.createdBy) {
          await this.notifier.notify(
            {
              userIds: [row.createdBy],
              companyId: null,
              type: 'stc_rule.returned',
              title: `${label} was returned`,
              body: `${actor.name}: ${dto.comment!.trim()}`,
              severity: 'warning',
              link: `/stc-rules/${id}`,
              entityType: 'stc_rule_version',
              entityId: id,
              requiresAction: 'response',
            },
            tx,
          );
        }
        return this.buildDetail(tx, actor, await this.load(tx, id));
      }

      const gate = await this.gate(tx, loaded);
      if (gate.reasons.length) {
        throw new BusinessRuleError('PUBLICATION_LOCKED', 'This version cannot be approved until its fixtures match on the current parameters.', { reasons: gate.reasons });
      }
      await tx.insert(masterApprovals).values({ stcRuleVersionId: id, submissionNo: row.submissionNo, reviewerId: actor.userId, decision: 'approved', comment: dto.comment?.trim() || null });
      const approvals = await this.approvalsInRound(tx, id, row.submissionNo);
      const required = row.requiredApprovals ?? (await this.requiredReviewers(tx));
      await this.audit.record({
        action: 'stc_rule.version.approved',
        entityType: 'stc_rule_version',
        entityId: id,
        companyId: null,
        summary: `Approved ${label} (${approvals} of ${required})`,
        reason: dto.comment?.trim() || null,
        after: { submissionNo: row.submissionNo, approvals, required, parametersHash: row.parametersHash, testRunId: gate.latestRun?.id ?? null },
      });

      if (approvals >= required) {
        const status = await this.publish(tx, loaded, actor);
        if (row.createdBy) {
          await this.notifier.notify(
            {
              userIds: [row.createdBy],
              companyId: null,
              type: 'stc_rule.published',
              title: status === 'published' ? `${label} is active` : `${label} is scheduled`,
              body: status === 'published' ? `${label} now serves estimates from ${auDate(row.effectiveFrom)}.` : `${label} takes effect on ${auDate(row.effectiveFrom)}.`,
              severity: 'success',
              link: `/stc-rules/${id}`,
              entityType: 'stc_rule_version',
              entityId: id,
            },
            tx,
          );
        }
      }
      return this.buildDetail(tx, actor, await this.load(tx, id));
    });
  }

  async retire(actor: Actor, id: string, reason: string): Promise<StcRuleVersionDetail> {
    return this.db.tx(async (tx) => {
      const { row, set } = await this.load(tx, id);
      if (!['published', 'scheduled', 'superseded'].includes(row.status)) {
        throw new ConflictError('INVALID_STATE', `Only active, scheduled or superseded versions can be retired (this one is ${row.status.replace('_', ' ')}).`);
      }
      const now = new Date();
      await tx
        .update(stcRuleVersions)
        .set({ status: 'retired', retiredBy: actor.userId, retiredAt: now, retiredReason: reason.trim(), updatedAt: now, rowVersion: sql`${stcRuleVersions.rowVersion} + 1` })
        .where(eq(stcRuleVersions.id, id));
      // A scheduled successor retired before it took effect reopens the period it had closed.
      let reopened: string[] = [];
      const today = await this.platformToday(tx);
      if (row.status === 'scheduled' && row.effectiveFrom > today) {
        const rows = await tx
          .update(stcRuleVersions)
          .set({ effectiveTo: null, closedByVersionId: null, updatedAt: now, rowVersion: sql`${stcRuleVersions.rowVersion} + 1` })
          .where(eq(stcRuleVersions.closedByVersionId, id))
          .returning({ id: stcRuleVersions.id });
        reopened = rows.map((r) => r.id);
      }
      await this.audit.record({
        action: 'stc_rule.version.retired',
        entityType: 'stc_rule_version',
        entityId: id,
        companyId: null,
        summary: `Retired ${TECH_LABEL[set.systemType]} rule v${row.versionNo}: estimates it covered show "Estimate unavailable" until another version applies`,
        reason: reason.trim(),
        before: { status: row.status },
        after: { status: 'retired', reopenedVersionIds: reopened },
      });
      return this.buildDetail(tx, actor, await this.load(tx, id));
    });
  }

  // ================================================================== fixtures and test runs

  async listFixtures(id: string): Promise<StcFixtureList> {
    return this.db.tx(async (tx) => {
      await this.load(tx, id);
      const rows = await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.ruleVersionId, id)).orderBy(asc(stcRuleTestCases.createdAt), asc(stcRuleTestCases.name));
      return { items: await this.fixtureItems(tx, rows) };
    });
  }

  async addFixture(actor: Actor, id: string, dto: CreateFixtureDto): Promise<StcFixtureItem> {
    return this.db.tx(async (tx) => {
      const { row, set } = await this.load(tx, id);
      this.assertDraft(row);
      const inputs = fixtureInputsFor(row.methodCode, dto.inputs);
      const fieldErrors: Record<string, string[]> = {};
      if (row.methodCode === 'pv_postcode_zone_deeming') {
        if (!inputs.postcode) fieldErrors['inputs.postcode'] = ['Enter the postcode used in the reference calculation.'];
        if (!inputs.capacityKw) fieldErrors['inputs.capacityKw'] = ['Enter the PV capacity in kW.'];
      } else if (!inputs.usableKwh) {
        fieldErrors['inputs.usableKwh'] = ['Enter the usable capacity in kWh.'];
      }
      if (dto.referenceSourceId) {
        const [src] = await tx.select({ id: stcReferenceSources.id }).from(stcReferenceSources).where(eq(stcReferenceSources.id, dto.referenceSourceId)).limit(1);
        if (!src) fieldErrors.referenceSourceId = ['Choose a reference source from the list.'];
      }
      if (Object.keys(fieldErrors).length) throw new ValidationFailedError(fieldErrors);
      const fixtureId = randomUUID();
      await tx.insert(stcRuleTestCases).values({
        id: fixtureId,
        ruleVersionId: id,
        name: dto.name.trim(),
        inputs,
        expectedStcs: dto.expectedStcs,
        referenceSourceId: dto.referenceSourceId ?? row.referenceSourceId ?? null,
        referenceCapturedOn: dto.referenceCapturedOn ?? null,
        source: dto.source?.trim() || null,
        createdBy: actor.userId,
      });
      await this.audit.record({
        action: 'stc_rule.fixture.created',
        entityType: 'stc_rule_test_case',
        entityId: fixtureId,
        companyId: null,
        summary: `Added fixture "${dto.name.trim()}" to ${TECH_LABEL[set.systemType]} rule v${row.versionNo}`,
        after: { ruleVersionId: id, inputs, expectedStcs: dto.expectedStcs },
      });
      const [created] = await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.id, fixtureId));
      return (await this.fixtureItems(tx, [created]))[0];
    });
  }

  async removeFixture(actor: Actor, id: string, fixtureId: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const { row, set } = await this.load(tx, id);
      const [fixture] = await tx
        .select()
        .from(stcRuleTestCases)
        .where(and(eq(stcRuleTestCases.id, fixtureId), eq(stcRuleTestCases.ruleVersionId, id)))
        .limit(1);
      if (!fixture) throw new NotFoundError('Fixture');
      this.assertDraft(row);
      await tx.delete(stcRuleTestCases).where(eq(stcRuleTestCases.id, fixtureId));
      await this.audit.record({
        action: 'stc_rule.fixture.deleted',
        entityType: 'stc_rule_test_case',
        entityId: fixtureId,
        companyId: null,
        summary: `Removed fixture "${fixture.name}" from ${TECH_LABEL[set.systemType]} rule v${row.versionNo}`,
        before: { ruleVersionId: id, inputs: fixture.inputs, expectedStcs: fixture.expectedStcs },
      });
    });
  }

  async runTests(actor: Actor, id: string): Promise<StcTestRunItem> {
    return this.db.tx(async (tx) => {
      const loaded = await this.load(tx, id);
      const { row, set } = loaded;
      if (row.status === 'draft') {
        if (!can(actor, STC_RULE_PERMISSIONS.manage)) throw new ForbiddenError('You need permission to manage STC rules to test a draft.');
      } else if (row.status !== 'in_review') {
        throw new ConflictError('INVALID_STATE', `Version ${row.versionNo} is ${row.status.replace('_', ' ')}; its test results are final.`);
      }
      const fixtures = await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.ruleVersionId, id)).orderBy(asc(stcRuleTestCases.createdAt));
      if (!fixtures.length) throw new BusinessRuleError('NO_FIXTURES', 'Add at least one calculator fixture before running tests.');

      const snapshot = toSnapshot(row, set, loaded.source);
      const hash = parametersHash(row.parameters);
      const startedAt = new Date();
      const results = fixtures.map((f) => runFixture(snapshot, toFixtureSnapshot(f)));
      const matched = results.filter((r) => r.status === 'matched').length;
      const mismatch = results.filter((r) => r.status === 'mismatch').length;
      const errors = results.filter((r) => r.status === 'error').length;
      const status = errors ? 'error' : mismatch ? 'failed' : 'passed';
      const runId = randomUUID();
      const finishedAt = new Date();
      await tx.insert(stcRuleTestRuns).values({
        id: runId,
        ruleVersionId: id,
        parametersHash: hash,
        roundingMode: row.roundingMode,
        engineVersion: STC_ENGINE_VERSION,
        status,
        totalCount: results.length,
        matchedCount: matched,
        mismatchCount: mismatch,
        errorCount: errors,
        results,
        startedBy: actor.userId,
        startedAt,
        finishedAt,
      });
      for (const r of results) {
        await tx
          .update(stcRuleTestCases)
          .set({ lastResult: r.actualStcs, lastStatus: r.status, lastError: r.error ?? null, lastRunId: runId, lastRunAt: finishedAt, updatedAt: finishedAt })
          .where(eq(stcRuleTestCases.id, r.testCaseId));
      }
      await this.audit.record({
        action: 'stc_rule.version.tested',
        entityType: 'stc_rule_version',
        entityId: id,
        companyId: null,
        summary: `Ran ${results.length} fixture${results.length === 1 ? '' : 's'} on ${TECH_LABEL[set.systemType]} rule v${row.versionNo}: ${matched} matched, ${mismatch} mismatched, ${errors} errors`,
        after: { testRunId: runId, status, parametersHash: hash, roundingMode: row.roundingMode, engineVersion: STC_ENGINE_VERSION },
      });
      const [run] = await tx.select().from(stcRuleTestRuns).where(eq(stcRuleTestRuns.id, runId));
      const updatedFixtures = await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.ruleVersionId, id));
      return (await this.runItems(tx, [run], row, updatedFixtures))[0];
    });
  }

  async listTestRuns(id: string, query: { page?: number; pageSize?: number }): Promise<StcTestRunPage> {
    return this.db.tx(async (tx) => {
      const { row } = await this.load(tx, id);
      const { limit, offset } = offsetOf(query);
      const runs = await tx.select().from(stcRuleTestRuns).where(eq(stcRuleTestRuns.ruleVersionId, id)).orderBy(desc(stcRuleTestRuns.startedAt)).limit(limit).offset(offset);
      const [{ total }] = await tx.select({ total: count() }).from(stcRuleTestRuns).where(eq(stcRuleTestRuns.ruleVersionId, id));
      const fixtures = await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.ruleVersionId, id));
      return paged(await this.runItems(tx, runs, row, fixtures), Number(total), query);
    });
  }

  // ================================================================== reference sources

  async listSources(): Promise<StcReferenceSourceList> {
    return this.db.tx(async (tx) => {
      const rows = await tx.select().from(stcReferenceSources).orderBy(desc(stcReferenceSources.active), asc(stcReferenceSources.name));
      const usage = await tx
        .select({ id: stcRuleVersions.referenceSourceId, n: count() })
        .from(stcRuleVersions)
        .where(sql`${stcRuleVersions.referenceSourceId} is not null`)
        .groupBy(stcRuleVersions.referenceSourceId);
      const counts = new Map(usage.map((u) => [u.id, Number(u.n)]));
      return { items: rows.map((r) => sourceItem(r, counts.get(r.id) ?? 0)) };
    });
  }

  async createSource(actor: Actor, dto: CreateReferenceSourceDto): Promise<StcReferenceSourceItem> {
    return this.db.tx(async (tx) => {
      const id = randomUUID();
      await tx.insert(stcReferenceSources).values({ id, name: dto.name.trim(), url: dto.url ?? null, notes: dto.notes?.trim() || null, createdBy: actor.userId });
      await this.audit.record({
        action: 'stc_rule.reference_source.created',
        entityType: 'stc_reference_source',
        entityId: id,
        companyId: null,
        summary: `Added reference source "${dto.name.trim()}"`,
        after: { name: dto.name.trim(), url: dto.url ?? null },
      });
      const [row] = await tx.select().from(stcReferenceSources).where(eq(stcReferenceSources.id, id));
      return sourceItem(row, 0);
    });
  }

  async updateSource(actor: Actor, id: string, dto: UpdateReferenceSourceDto): Promise<StcReferenceSourceItem> {
    return this.db.tx(async (tx) => {
      const [row] = await tx.select().from(stcReferenceSources).where(eq(stcReferenceSources.id, id)).limit(1);
      if (!row) throw new NotFoundError('Reference source');
      if (row.rowVersion !== dto.rowVersion) throw ConflictError.stale('reference source');
      const patch: Partial<typeof stcReferenceSources.$inferInsert> = {};
      if (dto.name !== undefined) patch.name = dto.name.trim();
      if (dto.url !== undefined) patch.url = dto.url;
      if (dto.notes !== undefined) patch.notes = dto.notes?.trim() || null;
      if (dto.active !== undefined) patch.active = dto.active;
      const updated = await tx
        .update(stcReferenceSources)
        .set({ ...patch, updatedAt: new Date(), rowVersion: sql`${stcReferenceSources.rowVersion} + 1` })
        .where(and(eq(stcReferenceSources.id, id), eq(stcReferenceSources.rowVersion, dto.rowVersion)))
        .returning({ id: stcReferenceSources.id });
      if (!updated.length) throw ConflictError.stale('reference source');
      await this.audit.recordChange(
        { action: 'stc_rule.reference_source.updated', entityType: 'stc_reference_source', entityId: id, companyId: null, summary: `Updated reference source "${patch.name ?? row.name}"` },
        { name: row.name, url: row.url, notes: row.notes, active: row.active },
        { name: patch.name ?? row.name, url: patch.url !== undefined ? patch.url : row.url, notes: patch.notes !== undefined ? patch.notes : row.notes, active: patch.active ?? row.active },
      );
      const [fresh] = await tx.select().from(stcReferenceSources).where(eq(stcReferenceSources.id, id));
      const [{ n }] = await tx.select({ n: count() }).from(stcRuleVersions).where(eq(stcRuleVersions.referenceSourceId, id));
      return sourceItem(fresh, Number(n));
    });
  }

  // ================================================================== scheduled activation (worker)

  /**
   * Scheduled versions whose effective date has arrived become active; the predecessors they closed
   * become superseded (they keep serving their own period). Runs in system scope from the job.
   */
  async activateDue(now = new Date()): Promise<{ activated: number }> {
    return this.db.systemTx(async (tx) => {
      const today = await this.platformToday(tx, now);
      const due = await tx
        .select({ id: stcRuleVersions.id, versionNo: stcRuleVersions.versionNo, ruleSetId: stcRuleVersions.ruleSetId })
        .from(stcRuleVersions)
        .where(and(eq(stcRuleVersions.status, 'scheduled'), sql`${stcRuleVersions.effectiveFrom} <= ${today}`));
      for (const v of due) {
        await tx
          .update(stcRuleVersions)
          .set({ status: 'superseded', supersededAt: now, updatedAt: now, rowVersion: sql`${stcRuleVersions.rowVersion} + 1` })
          .where(and(eq(stcRuleVersions.closedByVersionId, v.id), inArray(stcRuleVersions.status, ['published', 'scheduled'])));
        await tx
          .update(stcRuleVersions)
          .set({ status: 'published', publishedAt: now, updatedAt: now, rowVersion: sql`${stcRuleVersions.rowVersion} + 1` })
          .where(and(eq(stcRuleVersions.id, v.id), eq(stcRuleVersions.status, 'scheduled')));
        await this.audit.record(
          {
            action: 'stc_rule.version.activated',
            entityType: 'stc_rule_version',
            entityId: v.id,
            companyId: null,
            actorType: 'system',
            actorUserId: null,
            actorLabel: 'Scheduled activation',
            summary: `Rule version v${v.versionNo} took effect on ${auDate(today)}`,
            after: { status: 'published' },
          },
          tx,
        );
      }
      return { activated: due.length };
    });
  }

  // ================================================================== internals

  private summary(row: VersionRow, set: { id: string; code: string; systemType: StcTechnology }): StcRuleVersionSummary {
    return {
      id: row.id,
      technology: set.systemType,
      ruleSetId: set.id,
      ruleSetCode: set.code,
      versionNo: row.versionNo,
      name: row.name,
      status: row.status,
      methodCode: row.methodCode,
      methodLabel: methodFor(row.methodCode).label,
      regions: row.regions ?? [],
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo ?? null,
      isIllustrative: row.isIllustrative,
      revisionReason: row.revisionReason ?? null,
      publishedAt: iso(row.publishedAt),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async load(tx: Tx, id: string, forUpdate = false): Promise<LoadedVersion> {
    if (forUpdate && UUID_PATTERN.test(id)) await tx.execute(sql`select id from stc_rule_versions where id = ${id} for update`);
    const [r] = await tx
      .select({ version: stcRuleVersions, set: stcRuleSets, source: stcReferenceSources })
      .from(stcRuleVersions)
      .innerJoin(stcRuleSets, eq(stcRuleSets.id, stcRuleVersions.ruleSetId))
      .leftJoin(stcReferenceSources, eq(stcReferenceSources.id, stcRuleVersions.referenceSourceId))
      .where(eq(stcRuleVersions.id, id))
      .limit(1);
    if (!r) throw new NotFoundError('Rule version');
    return { row: r.version, set: { id: r.set.id, code: r.set.code, name: r.set.name, systemType: r.set.systemType }, source: r.source };
  }

  /**
   * Everybody who changed the parameters, settings or fixtures of a version (from the audit trail written in the
   * same transaction as each change). The independence rule refuses their approval: approvals are never the author's.
   */
  private async editorsOf(tx: Tx, id: string): Promise<Set<string>> {
    const rows = await tx
      .selectDistinct({ userId: auditLogs.actorUserId })
      .from(auditLogs)
      .where(
        or(
          and(eq(auditLogs.entityType, 'stc_rule_version'), eq(auditLogs.entityId, id), inArray(auditLogs.action, ['stc_rule.version.created', 'stc_rule.version.updated'])),
          and(
            eq(auditLogs.entityType, 'stc_rule_test_case'),
            or(sql`${auditLogs.after}->>'ruleVersionId' = ${id}`, sql`${auditLogs.before}->>'ruleVersionId' = ${id}`),
          ),
        ),
      );
    const editors = new Set(rows.map((r) => r.userId).filter((x): x is string => !!x));
    return editors;
  }

  private assertDraft(row: VersionRow): void {
    if (row.status !== 'draft') {
      throw new ConflictError('NOT_DRAFT', `Version ${row.versionNo} is ${row.status.replace('_', ' ')}. Published versions are read-only. Create a new version to change this rule.`);
    }
  }

  private async ruleSetFor(tx: Tx, technology: StcTechnology): Promise<{ id: string; code: string }> {
    const [existing] = await tx.select({ id: stcRuleSets.id, code: stcRuleSets.code }).from(stcRuleSets).where(eq(stcRuleSets.systemType, technology)).orderBy(asc(stcRuleSets.createdAt)).limit(1);
    if (existing) return existing;
    const def = DEFAULT_RULE_SETS[technology];
    const id = randomUUID();
    await tx.insert(stcRuleSets).values({ id, code: def.code, name: def.name, systemType: technology, description: def.description });
    return { id, code: def.code };
  }

  private async requiredReviewers(tx: Tx): Promise<number> {
    const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, REQUIRED_REVIEWERS_SETTING)).limit(1);
    const value = row?.value;
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : settingDefault<number>(REQUIRED_REVIEWERS_SETTING);
  }

  private async platformToday(tx: Tx, now = new Date()): Promise<string> {
    const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, 'platform.timezone')).limit(1);
    const tz = typeof row?.value === 'string' && row.value ? row.value : settingDefault<string>('platform.timezone');
    return localIsoDate(now, tz);
  }

  private async resetFixtures(tx: Tx, id: string): Promise<void> {
    await tx
      .update(stcRuleTestCases)
      .set({ lastResult: null, lastStatus: 'not_run', lastError: null, lastRunId: null, lastRunAt: null, updatedAt: new Date() })
      .where(eq(stcRuleTestCases.ruleVersionId, id));
  }

  private async approvalsInRound(tx: Tx, id: string, submissionNo: number): Promise<number> {
    const [{ n }] = await tx
      .select({ n: sql<number>`count(distinct ${masterApprovals.reviewerId})` })
      .from(masterApprovals)
      .where(and(eq(masterApprovals.stcRuleVersionId, id), eq(masterApprovals.submissionNo, submissionNo), eq(masterApprovals.decision, 'approved')));
    return Number(n);
  }

  /** Active platform users whose role grants the permission (notification recipients). */
  private async usersHolding(tx: Tx, permission: string): Promise<string[]> {
    const rows = await tx
      .selectDistinct({ userId: platformMemberships.userId })
      .from(platformMemberships)
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, platformMemberships.roleId))
      .innerJoin(users, eq(users.id, platformMemberships.userId))
      .where(and(eq(platformMemberships.status, 'active'), eq(rolePermissions.permission, permission), eq(users.status, 'active')));
    return rows.map((r) => r.userId);
  }

  private async names(tx: Tx, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map();
    const rows = await tx.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(inArray(users.id, unique));
    return new Map(rows.map((r) => [r.id, `${r.firstName} ${r.lastName}`.trim()]));
  }

  /**
   * Other scheduled/published/superseded versions of the same rule set whose region and period overlap.
   * An open-ended active or scheduled predecessor with the same regions that starts earlier is
   * "closeable": publication ends it the day before this version starts.
   */
  private async periodConflicts(
    tx: Tx,
    v: Pick<VersionRow, 'id' | 'ruleSetId' | 'regions' | 'effectiveFrom' | 'effectiveTo'>,
  ): Promise<{ conflicts: VersionRow[]; closeable: VersionRow[] }> {
    const others = await tx
      .select()
      .from(stcRuleVersions)
      .where(and(eq(stcRuleVersions.ruleSetId, v.ruleSetId), sql`${stcRuleVersions.id} <> ${v.id}`, inArray(stcRuleVersions.status, ['scheduled', 'published', 'superseded'])));
    const regions = v.regions ?? [];
    const conflicts: VersionRow[] = [];
    const closeable: VersionRow[] = [];
    for (const o of others) {
      const oRegions = o.regions ?? [];
      const regionOverlap = (oRegions.length === 0 && regions.length === 0) || oRegions.some((r) => regions.includes(r));
      if (!regionOverlap) continue;
      const periodOverlap = o.effectiveFrom <= (v.effectiveTo ?? '9999-12-31') && v.effectiveFrom <= (o.effectiveTo ?? '9999-12-31');
      if (!periodOverlap) continue;
      const sameRegions = oRegions.length === regions.length && oRegions.every((r) => regions.includes(r));
      if ((o.status === 'published' || o.status === 'scheduled') && o.effectiveTo === null && o.effectiveFrom < v.effectiveFrom && sameRegions) closeable.push(o);
      else conflicts.push(o);
    }
    conflicts.sort((a, b) => b.versionNo - a.versionNo);
    return { conflicts, closeable };
  }

  /** Final approval: closes the open predecessor, then schedules (future date) or activates the version. */
  private async publish(tx: Tx, loaded: LoadedVersion, actor: Actor): Promise<'published' | 'scheduled'> {
    const { row, set } = loaded;
    const { conflicts, closeable } = await this.periodConflicts(tx, row);
    if (conflicts.length) {
      const c = conflicts[0];
      throw new ConflictError('OVERLAP', `Overlaps ${TECH_LABEL[set.systemType]} v${c.versionNo} (from ${auDate(c.effectiveFrom)}).`, { versionId: c.id });
    }
    const today = await this.platformToday(tx);
    const status = row.effectiveFrom > today ? 'scheduled' : 'published';
    const now = new Date();
    for (const p of closeable) {
      await tx
        .update(stcRuleVersions)
        .set({
          effectiveTo: previousIsoDate(row.effectiveFrom),
          closedByVersionId: row.id,
          ...(status === 'published' ? { status: 'superseded' as const, supersededAt: now } : {}),
          updatedAt: now,
          rowVersion: sql`${stcRuleVersions.rowVersion} + 1`,
        })
        .where(eq(stcRuleVersions.id, p.id));
      await this.audit.record({
        action: status === 'published' ? 'stc_rule.version.superseded' : 'stc_rule.version.closed',
        entityType: 'stc_rule_version',
        entityId: p.id,
        companyId: null,
        summary: `${TECH_LABEL[set.systemType]} rule v${p.versionNo} ends on ${auDate(previousIsoDate(row.effectiveFrom))} (succeeded by v${row.versionNo})`,
        before: { status: p.status, effectiveTo: p.effectiveTo },
        after: { status: status === 'published' ? 'superseded' : p.status, effectiveTo: previousIsoDate(row.effectiveFrom), closedByVersionId: row.id },
      });
    }
    await tx
      .update(stcRuleVersions)
      .set({
        status,
        verifiedBy: actor.userId,
        verifiedAt: now,
        publishedBy: actor.userId,
        publishedAt: status === 'published' ? now : null,
        updatedAt: now,
        rowVersion: sql`${stcRuleVersions.rowVersion} + 1`,
      })
      .where(and(eq(stcRuleVersions.id, row.id), eq(stcRuleVersions.status, 'in_review')));
    await this.audit.record({
      action: status === 'published' ? 'stc_rule.version.published' : 'stc_rule.version.scheduled',
      entityType: 'stc_rule_version',
      entityId: row.id,
      companyId: null,
      summary:
        status === 'published'
          ? `Published ${TECH_LABEL[set.systemType]} rule v${row.versionNo} (effective ${auDate(row.effectiveFrom)})`
          : `Scheduled ${TECH_LABEL[set.systemType]} rule v${row.versionNo} for ${auDate(row.effectiveFrom)}`,
      after: { status, verifiedBy: actor.userId, parametersHash: row.parametersHash, isIllustrative: row.isIllustrative, closedVersionIds: closeable.map((c) => c.id) },
    });
    return status;
  }

  /**
   * Publication gate (S07 unlock conditions; also the approval gate): no validation issue, a reference
   * source and citation, rounding confirmed, a fixture for every band/date row, every fixture matched by
   * the latest test run, and that run done on the current parameters hash and rounding mode.
   */
  private async gate(tx: Tx, loaded: LoadedVersion, fixturesIn?: FixtureRow[], latestIn?: RunRow | null): Promise<{ reasons: LockReasonItem[]; latestRun: RunRow | null; issues: ReturnType<typeof validateParameters>; fixtures: FixtureRow[] }> {
    const { row, source } = loaded;
    const fixtures = fixturesIn ?? (await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.ruleVersionId, row.id)));
    const latestRun =
      latestIn !== undefined
        ? latestIn
        : ((await tx.select().from(stcRuleTestRuns).where(eq(stcRuleTestRuns.ruleVersionId, row.id)).orderBy(desc(stcRuleTestRuns.startedAt)).limit(1))[0] ?? null);
    const issues = validateParameters(row.methodCode, row.parameters, row.validInputs, row.effectiveFrom, row.effectiveTo ?? null);
    const reasons: LockReasonItem[] = [];
    if (issues.length) reasons.push({ code: 'validation_errors', message: `Fix ${issues.length} parameter problem${issues.length === 1 ? '' : 's'}.` });
    if (!row.referenceSourceId) reasons.push({ code: 'reference_missing', message: 'Choose the reference source.' });
    else if (source && !source.active && row.status === 'draft') reasons.push({ code: 'reference_inactive', message: `The reference source "${source.name}" is inactive.` });
    if (!row.sourceReference.trim()) reasons.push({ code: 'source_reference_missing', message: 'Enter the citation within the reference source.' });
    if (!row.revisionReason) reasons.push({ code: 'revision_reason_missing', message: 'Choose the revision reason.' });
    if (!row.roundingConfirmed) reasons.push({ code: 'rounding_not_confirmed', message: 'Confirm the rounding against the reference.' });

    if (!fixtures.length) {
      reasons.push({ code: 'no_fixtures', message: 'Add calculator fixtures from the reference.' });
    } else {
      const snapshots = fixtures.map(toFixtureSnapshot);
      const rows = boundaryTests({ methodCode: row.methodCode, parameters: row.parameters }, snapshots);
      const method = methodFor(row.methodCode);
      const perRow = new Set(method.tables.filter((t) => t.requiresFixturePerRow).map((t) => t.key));
      const uncovered = rows.filter((r) => perRow.has(r.table) && r.fixtureIds.length === 0);
      if (uncovered.length) {
        const tables = [...new Set(uncovered.map((u) => method.tables.find((t) => t.key === u.table)?.label.toLowerCase() ?? u.table))];
        reasons.push({ code: 'fixture_missing_for_row', message: `Add a fixture for every ${tables.join(' and ')} row (${uncovered.length} without one).` });
      }
      const unmatched = fixtures.filter((f) => f.lastStatus !== 'matched');
      if (unmatched.length) reasons.push({ code: 'fixtures_not_matched', message: `${unmatched.length} of ${fixtures.length} fixture${fixtures.length === 1 ? '' : 's'} not matched.` });
      const hash = parametersHash(row.parameters);
      const current =
        !!latestRun &&
        latestRun.status === 'passed' &&
        latestRun.parametersHash === hash &&
        row.parametersHash === hash &&
        latestRun.roundingMode === row.roundingMode &&
        fixtures.every((f) => f.lastRunId === latestRun.id);
      if (!current && !unmatched.length) reasons.push({ code: 'tests_not_current', message: 'Run the tests on the current parameters.' });
    }
    const { conflicts } = await this.periodConflicts(tx, row);
    if (conflicts.length && (row.status === 'draft' || row.status === 'in_review')) {
      const c = conflicts[0];
      reasons.push({ code: 'overlap', message: `Overlaps ${TECH_LABEL[loaded.set.systemType]} v${c.versionNo} (from ${auDate(c.effectiveFrom)}).` });
    }
    return { reasons, latestRun, issues, fixtures };
  }

  private async buildDetail(tx: Tx, actor: Actor, loaded: LoadedVersion): Promise<StcRuleVersionDetail> {
    const { row, set, source } = loaded;
    const fixtures = await tx.select().from(stcRuleTestCases).where(eq(stcRuleTestCases.ruleVersionId, row.id));
    const [latest] = await tx.select().from(stcRuleTestRuns).where(eq(stcRuleTestRuns.ruleVersionId, row.id)).orderBy(desc(stcRuleTestRuns.startedAt)).limit(1);
    const approvals = await tx.select().from(masterApprovals).where(eq(masterApprovals.stcRuleVersionId, row.id)).orderBy(desc(masterApprovals.decidedAt));
    const linked = await tx
      .select({ id: stcRuleVersions.id, versionNo: stcRuleVersions.versionNo })
      .from(stcRuleVersions)
      .where(inArray(stcRuleVersions.id, [row.basedOnVersionId, row.closedByVersionId].filter((x): x is string => !!x).concat(['00000000-0000-0000-0000-000000000000'])));
    const ref = (id: string | null) => (id ? (linked.find((l) => l.id === id) ?? null) : null);
    const names = await this.names(tx, [row.createdBy, row.submittedBy, row.verifiedBy, row.publishedBy, row.retiredBy, row.roundingConfirmedBy, latest?.startedBy, ...approvals.map((a) => a.reviewerId)]);
    const person = (id: string | null | undefined): PersonRef | null => (id ? { id, name: names.get(id) ?? 'Former user' } : null);

    const editable = row.status === 'draft' || row.status === 'in_review';
    const gate = editable ? await this.gate(tx, loaded, fixtures, latest ?? null) : null;
    const issues = gate?.issues ?? validateParameters(row.methodCode, row.parameters, row.validInputs, row.effectiveFrom, row.effectiveTo ?? null);
    const reasons = gate?.reasons ?? [];
    const approvalsRecorded = row.status === 'in_review' || row.submissionNo > 0 ? approvals.filter((a) => a.submissionNo === row.submissionNo && a.decision === 'approved').length : 0;
    const requiredApprovals = row.requiredApprovals ?? (await this.requiredReviewers(tx));

    const approvalItems: ApprovalItem[] = approvals.map((a) => ({
      id: a.id,
      submissionNo: a.submissionNo,
      currentRound: a.submissionNo === row.submissionNo,
      reviewer: person(a.reviewerId)!,
      decision: a.decision,
      comment: a.comment ?? null,
      decidedAt: a.decidedAt.toISOString(),
    }));
    const decidedThisRound = approvals.some((a) => a.submissionNo === row.submissionNo && a.reviewerId === actor.userId);
    const canManage = can(actor, STC_RULE_PERMISSIONS.manage);
    const canPublish = can(actor, STC_RULE_PERMISSIONS.publish);
    const isAuthor = row.createdBy === actor.userId;
    const isSubmitter = row.submittedBy === actor.userId;
    const isEditor = row.status === 'in_review' && !isAuthor && !isSubmitter && (await this.editorsOf(tx, row.id)).has(actor.userId);
    let approveBlockedReason: string | null = null;
    if (row.status === 'in_review') {
      if (!canPublish) approveBlockedReason = 'You need permission to verify and publish STC rules.';
      else if (isAuthor) approveBlockedReason = 'You authored this version. Another reviewer must approve it.';
      else if (isSubmitter) approveBlockedReason = 'You submitted this version. Another reviewer must approve it.';
      else if (isEditor) approveBlockedReason = 'You changed this version. Another reviewer must approve it.';
      else if (decidedThisRound) approveBlockedReason = 'You have already recorded a decision for this review round.';
      else if (reasons.length) approveBlockedReason = `Publication locked: ${reasons.map((r) => r.message).join(' ')}`;
    }
    const reviewer = row.status === 'in_review' && canPublish && !isAuthor && !isSubmitter && !isEditor && !decidedThisRound;
    const actions: VersionActions = {
      canEdit: row.status === 'draft' && canManage,
      canSubmit: row.status === 'draft' && canManage && reasons.length === 0,
      canRunTests: (row.status === 'draft' && canManage) || (row.status === 'in_review' && (canManage || canPublish)),
      canApprove: reviewer && reasons.length === 0,
      canReturn: reviewer,
      canRetire: ['published', 'scheduled', 'superseded'].includes(row.status) && canPublish,
      canDelete: row.status === 'draft' && canManage && row.submissionNo === 0,
      canCreateVersion: canManage,
      approveBlockedReason,
    };

    const snapshots = fixtures.map(toFixtureSnapshot);
    return {
      ...this.summary(row, set),
      ruleSetName: set.name,
      parameters: row.parameters as Record<string, unknown>,
      parametersHash: row.parametersHash ?? null,
      validInputs: row.validInputs as Record<string, unknown>,
      roundingMode: row.roundingMode,
      roundingConfirmed: row.roundingConfirmed,
      roundingConfirmedBy: person(row.roundingConfirmedBy),
      roundingConfirmedAt: iso(row.roundingConfirmedAt),
      revisionNote: row.revisionNote ?? null,
      referenceSource: source ? { id: source.id, name: source.name, url: source.url ?? null } : null,
      sourceReference: row.sourceReference,
      sourceUrl: row.sourceUrl ?? null,
      changeNote: row.changeNote ?? null,
      basedOnVersion: ref(row.basedOnVersionId),
      closedByVersion: ref(row.closedByVersionId),
      createdBy: person(row.createdBy),
      submissionNo: row.submissionNo,
      submittedBy: person(row.submittedBy),
      submittedAt: iso(row.submittedAt),
      requiredApprovals,
      approvalsRecorded,
      verifiedBy: person(row.verifiedBy),
      verifiedAt: iso(row.verifiedAt),
      publishedBy: person(row.publishedBy),
      supersededAt: iso(row.supersededAt),
      retiredBy: person(row.retiredBy),
      retiredAt: iso(row.retiredAt),
      retiredReason: row.retiredReason ?? null,
      rowVersion: row.rowVersion,
      validationIssues: issues,
      lockReasons: reasons,
      boundaryTests: boundaryTests({ methodCode: row.methodCode, parameters: row.parameters }, snapshots),
      fixturesSummary: {
        total: fixtures.length,
        matched: fixtures.filter((f) => f.lastStatus === 'matched').length,
        mismatch: fixtures.filter((f) => f.lastStatus === 'mismatch').length,
        error: fixtures.filter((f) => f.lastStatus === 'error').length,
        notRun: fixtures.filter((f) => f.lastStatus === 'not_run').length,
      },
      latestTestRun: latest ? (await this.runItems(tx, [latest], row, fixtures))[0] : null,
      approvals: approvalItems,
      actions,
    };
  }

  private async fixtureItems(tx: Tx, rows: FixtureRow[]): Promise<StcFixtureItem[]> {
    const sourceIds = [...new Set(rows.map((r) => r.referenceSourceId).filter((x): x is string => !!x))];
    const sources = sourceIds.length ? await tx.select().from(stcReferenceSources).where(inArray(stcReferenceSources.id, sourceIds)) : [];
    const names = await this.names(tx, rows.map((r) => r.createdBy));
    return rows.map((r) => {
      const src = sources.find((s) => s.id === r.referenceSourceId);
      return {
        id: r.id,
        name: r.name,
        inputs: r.inputs as unknown as Record<string, unknown>,
        expectedStcs: r.expectedStcs,
        referenceSource: src ? { id: src.id, name: src.name, url: src.url ?? null } : null,
        referenceCapturedOn: r.referenceCapturedOn ?? null,
        source: r.source ?? null,
        lastResult: r.lastResult ?? null,
        lastStatus: r.lastStatus,
        lastError: r.lastError ?? null,
        lastRunAt: iso(r.lastRunAt),
        createdBy: r.createdBy ? { id: r.createdBy, name: names.get(r.createdBy) ?? 'Former user' } : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  private async runItems(tx: Tx, runs: RunRow[], version: VersionRow, fixtures: FixtureRow[]): Promise<StcTestRunItem[]> {
    const names = await this.names(tx, runs.map((r) => r.startedBy));
    const hash = parametersHash(version.parameters);
    const fixtureName = new Map(fixtures.map((f) => [f.id, f.name]));
    return runs.map((run) => ({
      id: run.id,
      status: run.status,
      parametersHash: run.parametersHash,
      current: run.parametersHash === hash && run.roundingMode === version.roundingMode && fixtures.length > 0 && fixtures.every((f) => f.lastRunId === run.id),
      roundingMode: run.roundingMode,
      engineVersion: run.engineVersion,
      totalCount: run.totalCount,
      matchedCount: run.matchedCount,
      mismatchCount: run.mismatchCount,
      errorCount: run.errorCount,
      results: (run.results ?? []).map((r) => ({
        testCaseId: r.testCaseId,
        fixtureName: fixtureName.get(r.testCaseId) ?? null,
        expectedStcs: r.expectedStcs,
        actualStcs: r.actualStcs,
        status: r.status,
        ...(r.error ? { error: r.error } : {}),
        ...(r.trace ? { trace: r.trace } : {}),
      })),
      startedBy: run.startedBy ? { id: run.startedBy, name: names.get(run.startedBy) ?? 'Former user' } : null,
      startedAt: run.startedAt.toISOString(),
      finishedAt: iso(run.finishedAt),
    }));
  }
}

// ------------------------------------------------------------------ pure helpers

function toFixtureSnapshot(f: FixtureRow): FixtureSnapshot {
  return { id: f.id, name: f.name, inputs: f.inputs, expectedStcs: f.expectedStcs, lastStatus: f.lastStatus };
}

function sourceItem(r: SourceRow, versionCount: number): StcReferenceSourceItem {
  return { id: r.id, name: r.name, url: r.url ?? null, notes: r.notes ?? null, active: r.active, versionCount, rowVersion: r.rowVersion, createdAt: r.createdAt.toISOString() };
}

/** Non-parameter fields kept in audit before/after snapshots of a version. */
function auditView(row: VersionRow): Record<string, unknown> {
  return {
    name: row.name,
    regions: row.regions,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    referenceSourceId: row.referenceSourceId,
    sourceReference: row.sourceReference,
    sourceUrl: row.sourceUrl,
    roundingMode: row.roundingMode,
    roundingConfirmed: row.roundingConfirmed,
    revisionReason: row.revisionReason,
    revisionNote: row.revisionNote,
    changeNote: row.changeNote,
    isIllustrative: row.isIllustrative,
    parameters: row.parameters,
    parametersHash: row.parametersHash,
    validInputs: row.validInputs,
  };
}

/**
 * Plain, key-stable copies of the tables the method uses (unused tables dropped, rows in ordinal
 * order), so the stored JSON and its hash do not depend on request class instances or extra keys.
 */
export function normaliseParameters(methodCode: VersionRow['methodCode'], p: RuleParametersDto): StcRuleParameters {
  const byOrdinal = <T extends { ordinal: number }>(rows: T[] | undefined) => [...(rows ?? [])].sort((a, b) => a.ordinal - b.ordinal);
  if (methodCode === 'pv_postcode_zone_deeming') {
    return {
      postcodeZones: (p.postcodeZones ?? []).map((z) => ({ postcodeFrom: z.postcodeFrom, postcodeTo: z.postcodeTo, zone: z.zone })),
      zoneRatings: (p.zoneRatings ?? []).map((z) => ({ zone: z.zone, rating: z.rating, ratingUnit: z.ratingUnit.trim() })),
      deemingPeriods: byOrdinal(p.deemingPeriods).map((d) => ({ ordinal: d.ordinal, installedFrom: d.installedFrom, installedTo: d.installedTo ?? null, years: d.years })),
    };
  }
  return {
    capacityBands: byOrdinal(p.capacityBands).map((b) => ({ ordinal: b.ordinal, lowerKwh: b.lowerKwh, lowerInclusive: b.lowerInclusive, upperKwh: b.upperKwh, factorShare: b.factorShare })),
    dateBands: byOrdinal(p.dateBands).map((d) => ({ ordinal: d.ordinal, installedFrom: d.installedFrom, installedTo: d.installedTo ?? null, factor: d.factor, factorUnit: d.factorUnit.trim() })),
  };
}

export function normaliseValidInputs(methodCode: VersionRow['methodCode'], v: ValidInputsDto): StcValidInputs {
  const list = (xs: string[] | undefined) => (xs ? xs.map((x) => x.trim()) : undefined);
  const out: StcValidInputs =
    methodCode === 'pv_postcode_zone_deeming'
      ? { maxEligibleKw: v.maxEligibleKw, systemClasses: list(v.systemClasses), minPanelCount: v.minPanelCount }
      : { minUsableKwh: v.minUsableKwh, maxUsableKwh: v.maxUsableKwh, configurations: list(v.configurations) };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined && value !== null)) as StcValidInputs;
}

/** Fixture inputs the method uses, as a plain object. */
export function fixtureInputsFor(methodCode: VersionRow['methodCode'], i: CreateFixtureDto['inputs']): StcFixtureInputs {
  const out: StcFixtureInputs =
    methodCode === 'pv_postcode_zone_deeming'
      ? { installationDate: i.installationDate, postcode: i.postcode, capacityKw: i.capacityKw, deemingYears: i.deemingYears, systemClass: i.systemClass?.trim() || undefined }
      : { installationDate: i.installationDate, usableKwh: i.usableKwh, configuration: i.configuration?.trim() || undefined };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined && value !== null)) as unknown as StcFixtureInputs;
}
