/*
 * Demo job lifecycle for Bayline Solar (AU-042), so a fresh `npm run db:reset` shows a populated Company
 * Admin for nina@example.test next to the drafts of ./demo.ts: a job in progress with an overdue task, a
 * job that is complete and ready for approval, and an approved job waiting for its export fee (C19). The two complete
 * jobs carry accepted evidence (generated images in storage), accepted serials, signed declarations for
 * every role, a reviewed certificate of electrical safety (and the STC form when that task applies), and a
 * current estimate.
 *
 * Records are written in system scope in the state the jobs, assignment, field, review, signatures,
 * documents and estimates modules leave them. Tasks and slots are materialised with the same functions
 * dispatch uses (TemplateService.materialise + instancesFor). Every value is illustrative: the STC
 * quantities are "externally verified quantities" entered by the demo company (basis
 * manual_reconciliation, second-person reviewed), because the demo STC rules are illustrative only and
 * an example rule never unlocks approval or charging (BRD p11).
 *
 * Sites without a confirmed pin get an illustrative one (version 1) so capture distances can be shown.
 *
 * Idempotent: a job is identified by its demo key in `jobs.notes`; existing ones are skipped.
 */
import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { StorageService } from '../../../core/storage/storage.service';
import type { DemoSeedContext, DemoSeeder } from '../../../database/seed/demo';
import { firstRow, rowsOf } from '../../../database/rows';
import {
  credentials,
  declarationTemplates,
  evidenceAssets,
  jobDeclarations,
  jobDocuments,
  jobEquipment,
  jobStateHistory,
  jobTaskSlots,
  jobTasks,
  jobTeam,
  jobs,
  productVersions,
  products,
  reviewDecisions,
  serialRecords,
  signatureRequests,
  signatures,
  signingTokens,
  sitePinHistory,
  sites,
  stcEstimates,
  taskAttempts,
  users,
  type JobDeclarationSnapshot,
  type JobRole,
  type JobStatus,
  type JobType,
  type SignerRole,
} from '../../../database/schema';
import { settingDefault } from '../../../database/seed/reference/platform-settings';
import { instancesFor, jobQuantities, type PlanLine } from '../../assignments/task-plan';
import { toSnapshot } from '../../catalogue/catalogue.service';
import { TemplateService } from '../../checklists/template.service';
import { documentHashOf, shortAddress } from '../../signatures/signature-rules';
import { capacityText, computeTotals } from '../job-totals';
import { demoLabelPng, demoPdf, demoRoofPng, demoSignaturePng } from './demo-images';

const COMPANY = 'AU-042';
const NINA = 'nina@example.test';
const ZOE = 'zoe@example.test';
const LEO = 'leo@example.test';
const JACK = 'jack@example.test';

type Stage = 'assigned' | 'in_progress' | 'in_review' | 'approved';

interface DemoJob {
  key: string;
  name: string;
  customerName: { first: string; last: string };
  jobType: JobType;
  stage: Stage;
  installationDate: string;
  createdAt: string;
  /** Equipment lines: model and quantity. */
  equipment: Array<{ model: string; quantity: number }>;
  /** STC quantities entered from the external calculation (complete jobs only). */
  stcs?: { pv: number; battery: number };
  /** Task due times in the past (in-progress job: "Overdue" on C01). */
  overdue?: boolean;
  /** Illustrative pin for a site that has none yet. */
  pin?: { latitude: number; longitude: number };
}

/** Scenario of the demo company. Dates are around 20 Dec 2026 (the demo "today"). */
const DEMO_JOBS: readonly DemoJob[] = [
  {
    key: 'demo-job:hawthorn-in-progress',
    name: 'Oak Street solar',
    customerName: { first: 'Mia', last: 'Chen' },
    jobType: 'PV',
    stage: 'in_progress',
    installationDate: '2026-12-18',
    createdAt: '2026-12-08T14:30:00+11:00',
    equipment: [
      { model: 'AX-500', quantity: 8 },
      { model: 'KP10', quantity: 1 },
    ],
    overdue: true,
  },
  {
    key: 'demo-job:elwood-ready',
    name: 'River Street solar',
    customerName: { first: 'Harper', last: 'Tran' },
    jobType: 'PV',
    stage: 'in_review',
    installationDate: '2026-12-17',
    createdAt: '2026-12-02T11:00:00+11:00',
    equipment: [
      { model: 'AX-500', quantity: 12 },
      { model: 'KP10', quantity: 1 },
    ],
    stcs: { pv: 65, battery: 0 },
    pin: { latitude: -37.88231, longitude: 144.98612 },
  },
  {
    key: 'demo-job:brighton-approved',
    name: 'Fleet Road solar',
    customerName: { first: 'Mason', last: 'Drew' },
    jobType: 'PV',
    stage: 'approved',
    installationDate: '2026-12-12',
    createdAt: '2026-11-28T09:40:00+11:00',
    equipment: [
      { model: 'AX-500', quantity: 12 },
      { model: 'KP10', quantity: 1 },
    ],
    stcs: { pv: 62, battery: 0 },
    pin: { latitude: -37.91046, longitude: 144.99318 },
  },
];

const PATH: Record<Stage, JobStatus[]> = {
  assigned: ['assigned'],
  in_progress: ['assigned', 'in_progress'],
  in_review: ['assigned', 'in_progress', 'field_submitted', 'in_review'],
  approved: ['assigned', 'in_progress', 'field_submitted', 'in_review', 'approved'],
};

const MINUTE = 60_000;
const at = (iso: string, plusMinutes = 0) => new Date(new Date(iso).getTime() + plusMinutes * MINUTE);
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

export async function seedDemoJobLifecycle(ctx: DemoSeedContext): Promise<void> {
  const { tx } = ctx;
  const companyId = await ctx.companyId(COMPANY);
  const ninaId = await ctx.userId(NINA);
  const ninaMembership = await ctx.membershipId(COMPANY, NINA);
  const zoeId = await ctx.userId(ZOE);
  const storage = new StorageService();
  const templates = new TemplateService(undefined as never);
  const [company] = rowsOf<{ timezone: string }>(await tx.execute(sql`select timezone from companies where id = ${companyId}`));
  const timeZone = company?.timezone ?? 'Australia/Melbourne';

  let created = 0;
  for (const spec of DEMO_JOBS) {
    const existing = firstRow<{ id: string }>(await tx.execute(sql`select id from jobs where company_id = ${companyId} and notes = ${spec.key} limit 1`));
    if (existing) continue;

    // ---------------------------------------------------------------- customer, site, number
    const customer = firstRow<{ id: string; display_name: string | null; email: string | null; mobile: string | null }>(
      await tx.execute(sql`select id, display_name, email, mobile from customers where company_id = ${companyId} and first_name = ${spec.customerName.first} and last_name = ${spec.customerName.last} limit 1`),
    );
    if (!customer) throw new Error(`Demo jobs: customer ${spec.customerName.first} ${spec.customerName.last} not found (run demo.customers first).`);
    const [site] = await ensurePin(ctx, companyId, ninaId, ninaMembership, customer.id, spec.pin);
    const number = await issueJobNumber(ctx, companyId);
    const createdAt = at(spec.createdAt);
    const jobId = randomUUID();
    const lines = await equipmentLines(ctx, spec);
    const { dcAcRatio: _ratio, ...totals } = computeTotals(lines);
    void _ratio;
    const live = true;

    await tx.insert(jobs).values({
      id: jobId,
      companyId,
      jobNumber: number.jobNumber,
      jobSequenceNo: number.sequenceNo,
      jobType: spec.jobType,
      name: spec.name,
      status: 'draft',
      customerId: customer.id,
      siteId: site?.id ?? null,
      clientType: 'individual',
      gridConnection: 'grid_connected',
      nmi: `63050${String(number.sequenceNo).padStart(5, '0')}`,
      installationDate: spec.installationDate,
      ...totals,
      coesRequired: true,
      // C06 details (illustrative); the deeming period is the demo rule's period for 2026 installs.
      classification: 'new',
      buildingStatus: 'existing',
      propertyUse: 'residential',
      storeys: 1,
      mounting: 'building',
      deemingPeriodMode: 'maximum',
      deemingPeriodYears: 5,
      previousFailedClaim: false,
      multipleSystemsAtAddress: false,
      meterBoxSeparate: false,
      wizardStep: live ? 'review' : 'equipment',
      completedSteps: live ? ['customer', 'site', 'equipment', 'details', 'team', 'review'] : ['customer', 'site'],
      visitedSteps: live ? ['customer', 'site', 'equipment', 'details', 'team', 'review'] : ['customer', 'site', 'equipment'],
      validationStatus: live ? 'ready' : 'incomplete',
      notes: spec.key,
      createdAt,
      updatedAt: createdAt,
      statusChangedAt: createdAt,
      createdBy: ninaId,
      updatedBy: ninaId,
    });
    let lineNo = 0;
    const planLines: PlanLine[] = [];
    for (const l of lines) {
      const [row] = await tx
        .insert(jobEquipment)
        .values({
          companyId,
          jobId,
          lineNo: ++lineNo,
          category: l.category,
          productId: l.productId,
          productVersionId: l.productVersionId,
          snapshot: l.snapshot,
          snapshotTakenAt: createdAt,
          listingState: 'active',
          listingCheckedOn: spec.installationDate,
          listingCheckedAt: createdAt,
          quantity: l.quantity,
          createdBy: ninaId,
          updatedBy: ninaId,
        })
        .returning({ id: jobEquipment.id });
      planLines.push({ id: row.id, category: l.category as PlanLine['category'], quantity: l.quantity, moduleCount: l.snapshot.moduleCount ?? 1, serialUnit: l.snapshot.serialUnit, modelLabel: `${l.snapshot.brand} ${l.snapshot.model}` });
    }

    // ---------------------------------------------------------------- team
    const crew: Array<{ email: string; role: JobRole; primary: boolean }> =
      spec.stage === 'assigned' || spec.stage === 'in_progress'
        ? [{ email: LEO, role: 'installer', primary: true }]
        : [
            { email: LEO, role: 'installer', primary: true },
            { email: ZOE, role: 'designer', primary: false },
            { email: JACK, role: 'electrician', primary: false },
          ];
    const assignedAt = at(spec.createdAt, 120);
    const team: Array<{ userId: string; membershipId: string; role: JobRole; name: string }> = [];
    for (const m of crew) {
      const userId = await ctx.userId(m.email);
      const membershipId = await ctx.membershipId(COMPANY, m.email);
      const [person] = await tx.select({ firstName: users.firstName, lastName: users.lastName }).from(users).where(eq(users.id, userId));
      const credentialType = m.role === 'installer' ? 'cec_installer' : m.role === 'designer' ? 'cec_designer' : 'electrical_licence';
      const [credential] = await tx
        .select({ id: credentials.id, number: credentials.number, expiresOn: credentials.expiresOn })
        .from(credentials)
        .where(and(eq(credentials.membershipId, membershipId), eq(credentials.type, credentialType)))
        .limit(1);
      await tx.insert(jobTeam).values({
        companyId,
        jobId,
        membershipId,
        userId,
        jobRole: m.role,
        isPrimary: m.primary,
        status: 'active',
        notifiedAt: assignedAt,
        credentialStatus: 'verified',
        credentialId: credential?.id ?? null,
        credentialCheck: {
          status: 'verified',
          credentialId: credential?.id,
          credentialType,
          credentialNumber: credential?.number ?? undefined,
          expiresOn: credential?.expiresOn ?? null,
          evaluatedFor: { installationDate: spec.installationDate, jobType: spec.jobType, siteState: (site?.state ?? 'VIC') as never },
          issues: [],
        },
      });
      team.push({ userId, membershipId, role: m.role, name: [person?.firstName, person?.lastName].filter(Boolean).join(' ') });
    }
    const lead = team[0];

    // ---------------------------------------------------------------- checklist (as dispatch)
    const [jobRow] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
    const installers = team.filter((t) => t.role === 'installer').map((t) => ({ memberId: t.membershipId, name: t.name }));
    const counts = jobQuantities(planLines, installers.length, jobRow.requiredBoardCount ?? null);
    const conditions = { meter_box_separate: jobRow.meterBoxSeparate === true, coes_required: jobRow.coesRequired === true, returned_item: false, documents_configured: false };
    const checklist = await templates.materialise(spec.jobType, conditions, { tx, counts });
    const arrivalEnd = new Date(`${spec.installationDate}T16:00:00+11:00`);
    const taskRows: Array<{ id: string; code: string; evidenceType: string; required: number; applicable: boolean; slots: Array<{ slotNo: number; jobEquipmentId: string | null }>; label: string }> = [];
    for (const m of checklist.definitions) {
      const d = m.definition;
      const instances = instancesFor(
        { id: d.id, code: d.code, label: d.label, slotLabel: d.slotLabel, quantityRule: d.quantityRule, quantityCategory: d.quantityCategory, minCount: d.minCount, applicable: m.applicable, notRequiredReason: m.notRequiredReason },
        { lines: planLines, installers, counts },
      );
      for (const instance of instances) {
        const role = (d.eligibleRoles[0] ?? null) as never;
        const office = ['reviewer', 'company_user', 'customer'].includes(String(role));
        const assignee = instance.applicability === 'not_required' ? null : instance.subjectMembershipId ?? (office ? ninaMembership : team.find((t) => (d.eligibleRoles as string[]).includes(t.role))?.membershipId ?? lead.membershipId);
        const [task] = await tx
          .insert(jobTasks)
          .values({
            companyId,
            jobId,
            taskDefinitionId: d.id,
            templateVersionId: checklist.version.id,
            code: d.code,
            label: d.label,
            stage: d.stage,
            displayOrder: d.displayOrder,
            evidenceType: d.evidenceType,
            assignmentGroupCode: d.assignmentGroupCode,
            subjectMembershipId: instance.subjectMembershipId,
            jobEquipmentId: instance.jobEquipmentId,
            requiredQuantity: instance.requiredQuantity,
            applicability: instance.applicability,
            notRequiredReason: instance.notRequiredReason,
            status: instance.applicability === 'not_required' ? 'not_required' : 'not_started',
            assigneeMembershipId: assignee,
            assigneeRole: role,
            assignedAt: assignee ? assignedAt : null,
            assignedBy: assignee ? ninaId : null,
            dueAt: instance.applicability === 'not_required' || office ? null : arrivalEnd,
            createdAt: assignedAt,
            updatedAt: assignedAt,
          })
          .returning({ id: jobTasks.id });
        if (instance.slots.length) {
          await tx.insert(jobTaskSlots).values(
            instance.slots.map((s) => ({
              companyId,
              jobId,
              jobTaskId: task.id,
              slotNo: s.slotNo,
              label: s.label,
              jobEquipmentId: s.jobEquipmentId,
              unitNo: s.unitNo,
              moduleNo: s.moduleNo,
              subjectMembershipId: s.subjectMembershipId,
            })),
          );
        }
        taskRows.push({
          id: task.id,
          code: d.code,
          label: d.label,
          evidenceType: d.evidenceType,
          required: instance.requiredQuantity,
          applicable: instance.applicability === 'required',
          slots: instance.slots.map((s) => ({ slotNo: s.slotNo, jobEquipmentId: s.jobEquipmentId })),
        });
      }
    }

    // ---------------------------------------------------------------- lifecycle
    const steps = PATH[spec.stage];
    const fieldDone = at(`${spec.installationDate}T15:10:00+11:00`);
    const stamp: Record<string, Date> = {
      assigned: assignedAt,
      in_progress: at(`${spec.installationDate}T08:12:00+11:00`),
      field_submitted: fieldDone,
      in_review: at(`${spec.installationDate}T15:40:00+11:00`),
      approved: at(`${spec.installationDate}T15:40:00+11:00`, 3 * 24 * 60),
    };
    let from: JobStatus = 'draft';
    for (const to of steps) {
      await tx.insert(jobStateHistory).values({
        companyId,
        jobId,
        fromStatus: from,
        toStatus: to,
        materialVersion: 1,
        actorType: 'user',
        actorUserId: to === 'in_progress' || to === 'field_submitted' ? lead.userId : ninaId,
        actorMembershipId: to === 'in_progress' || to === 'field_submitted' ? lead.membershipId : ninaMembership,
        createdAt: stamp[to],
      });
      from = to;
    }
    const complete = spec.stage === 'in_review' || spec.stage === 'approved';
    if (spec.overdue) {
      await tx.update(jobTasks).set({ dueAt: at(`${spec.installationDate}T15:00:00+11:00`) }).where(and(eq(jobTasks.jobId, jobId), eq(jobTasks.applicability, 'required'), sql`${jobTasks.dueAt} is not null`));
    }

    if (complete) {
      await completeJob(ctx, { storage, companyId, jobId, jobNumber: number.jobNumber, sequenceNo: number.sequenceNo, spec, site, customer, team, lead, taskRows, ninaId, ninaMembership, zoeId, fieldDone, reviewedAt: stamp.in_review, timeZone, planLines });
    }

    const approvedAt = spec.stage === 'approved' ? stamp.approved : null;
    await tx
      .update(jobs)
      .set({
        statusChangedAt: stamp[steps[steps.length - 1]],
        templateVersionId: checklist.version.id,
        assignedAt,
        assignedBy: ninaId,
        firstFieldActivityAt: steps.includes('in_progress') ? stamp.in_progress : null,
        firstFieldActivityBy: steps.includes('in_progress') ? lead.userId : null,
        fieldSubmittedAt: complete ? fieldDone : null,
        fieldSubmittedBy: complete ? lead.userId : null,
        reviewStartedAt: complete ? stamp.in_review : null,
        reviewStartedBy: complete ? ninaId : null,
        approvedAt,
        approvedBy: approvedAt ? ninaId : null,
        approvedMaterialVersion: approvedAt ? 1 : null,
        productVerified: complete,
        installationVerified: complete,
        scheduledStartAt: at(`${spec.installationDate}T08:00:00+11:00`),
        scheduledEndAt: arrivalEnd,
        updatedAt: approvedAt ?? stamp[steps[steps.length - 1]],
      })
      .where(eq(jobs.id, jobId));
    // One update per transition, after the lifecycle columns: jobs_status_transition_guard checks each step.
    for (const to of steps) await tx.update(jobs).set({ status: to }).where(eq(jobs.id, jobId));
    if (approvedAt) {
      await tx.insert(reviewDecisions).values({ companyId, jobId, targetType: 'job', decision: 'approve_job', reviewerId: ninaId, reviewerMembershipId: ninaMembership, jobVersion: 1, previousStatus: 'in_review', resultingStatus: 'approved', createdAt: approvedAt });
      await tx.update(jobDocuments).set({ lockedAt: approvedAt, lockedForJobVersion: 1 }).where(and(eq(jobDocuments.jobId, jobId), isNull(jobDocuments.supersededAt)));
    }
    created++;
  }
  ctx.log(`  jobs lifecycle: ${DEMO_JOBS.length} (${created} new)`);
}

/** Next number of the company job sequence (same SQL as JobsService.issueNumber). */
async function issueJobNumber(ctx: DemoSeedContext, companyId: string): Promise<{ jobNumber: string; sequenceNo: number }> {
  const { tx } = ctx;
  const company = firstRow<{ settings: { defaultJobPrefix?: string } | null }>(await tx.execute(sql`select settings from companies where id = ${companyId}`));
  const companyPrefix = company?.settings?.defaultJobPrefix;
  const prefix = companyPrefix && /^[A-Z][A-Z0-9]{0,5}$/.test(companyPrefix) ? companyPrefix : settingDefault<string>('jobs.defaultNumberPrefix');
  const first = settingDefault<number>('jobs.firstNumber');
  await tx.execute(sql`insert into job_number_sequences (company_id, prefix, next_value) values (${companyId}, ${prefix}, ${first}) on conflict (company_id) do nothing`);
  for (;;) {
    const row = firstRow<{ n: number; prefix: string }>(
      await tx.execute(sql`update job_number_sequences set next_value = next_value + 1, updated_at = now() where company_id = ${companyId} returning next_value - 1 as n, prefix`),
    );
    const taken = firstRow(await tx.execute(sql`select 1 from jobs where company_id = ${companyId} and job_sequence_no = ${row!.n} limit 1`));
    if (!taken) return { jobNumber: `${row!.prefix}-${row!.n}`, sequenceNo: Number(row!.n) };
  }
}

async function equipmentLines(ctx: DemoSeedContext, spec: DemoJob) {
  const out = [];
  for (const e of spec.equipment) {
    const [p] = await ctx.tx.select().from(products).where(eq(products.model, e.model)).limit(1);
    if (!p?.currentVersionId) throw new Error(`Demo jobs: catalogue model ${e.model} not found (run demo.catalogue first).`);
    const [v] = await ctx.tx.select().from(productVersions).where(eq(productVersions.id, p.currentVersionId));
    out.push({ productId: p.id, productVersionId: v.id, category: v.category, quantity: e.quantity, snapshot: toSnapshot(v, at(spec.createdAt, 30)) });
  }
  return out;
}

interface CompleteInput {
  storage: StorageService;
  companyId: string;
  jobId: string;
  jobNumber: string;
  sequenceNo: number;
  spec: DemoJob;
  site: typeof sites.$inferSelect | undefined;
  customer: { id: string; display_name: string | null; email: string | null; mobile: string | null };
  team: Array<{ userId: string; membershipId: string; role: JobRole; name: string }>;
  lead: { userId: string; membershipId: string; name: string };
  taskRows: Array<{ id: string; code: string; evidenceType: string; required: number; applicable: boolean; slots: Array<{ slotNo: number; jobEquipmentId: string | null }>; label: string }>;
  ninaId: string;
  ninaMembership: string;
  zoeId: string;
  fieldDone: Date;
  reviewedAt: Date;
  timeZone: string;
  planLines: PlanLine[];
}

const KIND_BY_TYPE: Record<string, 'photo' | 'selfie' | 'label'> = { photo: 'photo', location: 'photo', selfie: 'selfie', label_photo: 'label' };

/**
 * Field evidence, serials, declarations and signatures, documents and the estimate of a job whose field
 * work is finished and fully reviewed (readiness "ready").
 */
async function completeJob(ctx: DemoSeedContext, c: CompleteInput): Promise<void> {
  const { tx } = ctx;
  const { companyId, jobId, storage } = c;
  const [pin] = c.site?.currentPinHistoryId ? await tx.select().from(sitePinHistory).where(eq(sitePinHistory.id, c.site.currentPinHistoryId)) : [];
  const siteLat = c.site?.latitude ?? null;
  const siteLng = c.site?.longitude ?? null;
  let captureNo = 0;
  let imageNo = c.sequenceNo * 100;
  const started = at(`${c.spec.installationDate}T08:20:00+11:00`);

  const putImage = async (key: string, bytes: Buffer) => {
    await storage.put(key, bytes, { contentType: 'image/png' });
    return { key, sha256: sha(bytes), size: bytes.length };
  };

  for (const t of c.taskRows) {
    if (!t.applicable) continue;
    const kind = KIND_BY_TYPE[t.evidenceType];
    const capturedAt = at(started.toISOString(), 12 * captureNo);
    if (kind || t.evidenceType === 'serial_scan') {
      const attemptId = randomUUID();
      await tx.insert(taskAttempts).values({
        id: attemptId,
        companyId,
        jobId,
        jobTaskId: t.id,
        attemptNo: 1,
        status: 'accepted',
        submittedBy: c.lead.userId,
        membershipId: c.lead.membershipId,
        receivedAt: capturedAt,
        submittedAt: at(capturedAt.toISOString(), 1),
        deviceSubmittedAt: capturedAt,
        idempotencyKey: `demo:attempt:${t.id}`,
        capturedJobVersion: 1,
        resultReceivedCount: t.required,
        resultRequiredCount: t.required,
        acceptedBy: c.ninaId,
        acceptedAt: c.reviewedAt,
        createdAt: capturedAt,
      });
      const slots = t.slots.length ? t.slots : Array.from({ length: t.required }, (_, i) => ({ slotNo: i + 1, jobEquipmentId: null }));
      for (const slot of slots) {
        captureNo++;
        imageNo++;
        const when = at(capturedAt.toISOString(), slot.slotNo);
        const assetKind = t.evidenceType === 'serial_scan' ? 'serial_frame' : kind!;
        const bytes = assetKind === 'label' || assetKind === 'serial_frame' ? demoLabelPng(imageNo) : demoRoofPng(imageNo);
        const assetId = randomUUID();
        const base = StorageService.companyKey(companyId, 'evidence', jobId, assetId);
        const original = await putImage(`${base}.png`, bytes);
        await putImage(`${base}-preview.png`, bytes);
        await putImage(`${base}-thumb.png`, bytes);
        // About 8 m from the confirmed pin, inside every radius policy.
        const lat = siteLat !== null ? siteLat + 0.00007 : null;
        const lng = siteLng !== null ? siteLng : null;
        await tx.insert(evidenceAssets).values({
          id: assetId,
          companyId,
          jobId,
          jobTaskId: t.id,
          attemptId,
          reference: `IMG-${c.sequenceNo}-${String(captureNo).padStart(2, '0')}`,
          slotNo: slot.slotNo,
          kind: assetKind,
          storageKey: original.key,
          previewKey: `${base}-preview.png`,
          thumbnailKey: `${base}-thumb.png`,
          variantsStatus: 'ready',
          variantsReadyAt: when,
          contentType: 'image/png',
          byteSize: original.size,
          sha256: original.sha256,
          deviceSha256: original.sha256,
          widthPx: assetKind === 'label' || assetKind === 'serial_frame' ? 240 : 320,
          heightPx: assetKind === 'label' || assetKind === 'serial_frame' ? 160 : 240,
          capturedBy: c.lead.userId,
          membershipId: c.lead.membershipId,
          cameraFacing: assetKind === 'selfie' ? 'front' : 'rear',
          deviceCapturedAt: when,
          deviceLocalTime: localWallTime(when, c.timeZone),
          deviceTzOffsetMinutes: 660,
          siteTimezone: c.site?.timezone ?? c.timeZone,
          serverReceivedAt: at(when.toISOString(), 1),
          clockDriftS: 1,
          latitude: lat,
          longitude: lng,
          accuracyM: lat !== null ? 5 : null,
          fixAt: lat !== null ? when : null,
          fixAgeS: lat !== null ? 2 : null,
          locationProvider: lat !== null ? 'gps' : null,
          sitePinHistoryId: pin?.id ?? null,
          sitePinVersion: pin ? pin.versionNo : null,
          siteLatitude: siteLat,
          siteLongitude: siteLng,
          distanceM: pin && lat !== null ? 8 : null,
          deviceDistanceM: pin && lat !== null ? 8 : null,
          radiusPolicyM: 100,
          accuracyLimitM: 50,
          maxFixAgeS: 120,
          locationStatus: 'ok',
          connectivity: 'online',
          networkType: 'cellular',
          appVersion: '1.0.0',
          capturedJobVersion: 1,
          caption: `${t.label} • ${slot.slotNo}`,
          reviewStatus: 'accepted',
          reviewedBy: c.ninaId,
          reviewedAt: c.reviewedAt,
          idempotencyKey: `demo:asset:${assetId}`,
          createdAt: when,
        });
        if (t.evidenceType === 'serial_scan' && slot.jobEquipmentId) {
          const line = c.planLines.find((l) => l.id === slot.jobEquipmentId);
          const [eq0] = await tx
            .select({ productId: jobEquipment.productId, productVersionId: jobEquipment.productVersionId, category: jobEquipment.category, snapshot: jobEquipment.snapshot })
            .from(jobEquipment)
            .where(eq(jobEquipment.id, slot.jobEquipmentId));
          const pattern = eq0.snapshot.serialPattern ?? null;
          const serial = demoSerial(line?.modelLabel ?? '', c.sequenceNo, slot.slotNo);
          await tx.insert(serialRecords).values({
            companyId,
            jobId,
            jobTaskId: t.id,
            attemptId,
            jobEquipmentId: slot.jobEquipmentId,
            productId: eq0.productId,
            productVersionId: eq0.productVersionId,
            category: eq0.category,
            slotNo: slot.slotNo,
            serial,
            normalizedSerial: serial,
            decodedValue: serial,
            captureMethod: 'barcode',
            symbology: 'code128',
            frameAssetId: assetId,
            formatCheck: pattern ? 'matched' : 'no_pattern',
            serialPatternApplied: pattern,
            status: 'accepted',
            capturedBy: c.lead.userId,
            membershipId: c.lead.membershipId,
            capturedAt: when,
            duplicateCheckedAt: when,
            reviewedBy: c.ninaId,
            reviewedAt: c.reviewedAt,
            idempotencyKey: `demo:serial:${assetId}`,
            createdAt: when,
          });
        }
      }
      await tx
        .update(jobTasks)
        .set({ status: 'accepted', submittedQuantity: t.required, acceptedQuantity: t.required, currentAttemptId: attemptId, startedAt: capturedAt, submittedAt: at(capturedAt.toISOString(), 1), acceptedAt: c.reviewedAt, acceptedBy: c.ninaId, lastActivityAt: c.reviewedAt })
        .where(eq(jobTasks.id, t.id));
      continue;
    }
    // Checklist, signature, document and office review tasks: complete without captured photos.
    await tx
      .update(jobTasks)
      .set({ status: 'accepted', submittedQuantity: t.required, acceptedQuantity: t.required, startedAt: c.fieldDone, submittedAt: c.fieldDone, acceptedAt: c.reviewedAt, acceptedBy: c.ninaId, lastActivityAt: c.reviewedAt })
      .where(eq(jobTasks.id, t.id));
  }

  // ---------------------------------------------------------------- declarations and signatures
  const lines = await tx
    .select({ category: jobEquipment.category, quantity: jobEquipment.quantity, snapshot: jobEquipment.snapshot })
    .from(jobEquipment)
    .where(eq(jobEquipment.jobId, jobId))
    .orderBy(jobEquipment.lineNo);
  const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId));
  const roles: Array<{ role: SignerRole; member?: (typeof c.team)[number] }> = [
    ...c.team.filter((m) => m.role === 'installer' || m.role === 'designer' || m.role === 'electrician').map((m) => ({ role: m.role as SignerRole, member: m })),
    { role: 'customer' as SignerRole },
  ];
  const sequence: Record<SignerRole, number> = { installer: 1, designer: 2, electrician: 3, customer: 4 };
  let sigNo = 0;
  for (const r of roles) {
    const [template] = await tx.select().from(declarationTemplates).where(and(eq(declarationTemplates.role, r.role), eq(declarationTemplates.status, 'published'))).limit(1);
    if (!template?.consentTextHash) continue; // No published wording: the signatures gate reports it.
    const snapshot: JobDeclarationSnapshot = {
      jobNumber: c.jobNumber,
      jobName: c.spec.name,
      jobType: c.spec.jobType,
      installationDate: c.spec.installationDate,
      customerName: c.customer.display_name ?? '',
      addressShort: shortAddress(c.site ?? null),
      solarKwDc: capacityText(job.dcKw),
      storageUsableKwh: capacityText(job.batteryUsableKwh),
      equipment: lines.map((l) => ({ category: l.category, label: [l.snapshot.brand, l.snapshot.model].filter(Boolean).join(' '), quantity: l.quantity })),
      wordingCode: template.code,
      wordingVersion: template.versionNo,
      declarationText: template.body,
      consentText: template.consentText,
      consentVersion: template.consentVersion,
    };
    const documentHash = documentHashOf(snapshot);
    const declarationId = randomUUID();
    await tx.insert(jobDeclarations).values({
      id: declarationId,
      companyId,
      jobId,
      role: r.role,
      versionNo: 1,
      jobVersion: 1,
      declarationTemplateId: template.id,
      consentVersion: template.consentVersion,
      documentHash,
      snapshot,
      createdBy: c.ninaId,
      createdAt: at(c.fieldDone.toISOString(), -400),
    });
    const signedAt = at(c.fieldDone.toISOString(), -60 + 10 * sigNo++);
    const requestId = randomUUID();
    const customer = r.role === 'customer';
    await tx.insert(signatureRequests).values({
      id: requestId,
      companyId,
      jobId,
      jobDeclarationId: declarationId,
      jobVersion: 1,
      signerRole: r.role,
      signerUserId: customer ? null : r.member!.userId,
      signerMembershipId: customer ? null : r.member!.membershipId,
      customerId: customer ? c.customer.id : null,
      signerName: customer ? (c.customer.display_name ?? 'Customer') : r.member!.name,
      signerEmail: customer ? c.customer.email : null,
      signerMobile: customer ? c.customer.mobile : null,
      declarationTemplateId: template.id,
      declarationVersion: 1,
      documentHash,
      channel: customer ? 'email' : 'in_app',
      status: 'signed',
      sequence: sequence[r.role],
      requestedAt: customer ? at(signedAt.toISOString(), -30) : null,
      sentAt: customer ? at(signedAt.toISOString(), -30) : null,
      expiresAt: customer ? at(signedAt.toISOString(), 72 * 60) : null,
      signedAt,
      createdBy: c.ninaId,
      createdAt: at(c.fieldDone.toISOString(), -400),
    });
    let tokenId: string | null = null;
    if (customer) {
      tokenId = randomUUID();
      await tx.insert(signingTokens).values({
        id: tokenId,
        companyId,
        signatureRequestId: requestId,
        tokenHash: sha(`demo-token:${requestId}`),
        mode: 'remote',
        channel: 'email',
        sentToEmailMasked: maskEmail(c.customer.email),
        ttlHours: 72,
        expiresAt: at(signedAt.toISOString(), 72 * 60),
        source: 'company_admin',
        createdBy: c.ninaId,
        sentAt: at(signedAt.toISOString(), -30),
        firstViewedAt: at(signedAt.toISOString(), -10),
        lastViewedAt: signedAt,
        viewCount: 1,
        otpChannel: 'email',
        otpSentAt: at(signedAt.toISOString(), -8),
        otpSendCount: 1,
        verifiedAt: at(signedAt.toISOString(), -6),
        usedAt: signedAt,
        consumedFor: 'signature',
        closedAt: signedAt,
        createdAt: at(signedAt.toISOString(), -30),
      });
    }
    const image = demoSignaturePng(sigNo + c.sequenceNo);
    const imageKey = StorageService.companyKey(companyId, 'signatures', jobId, `${requestId}.png`);
    await storage.put(imageKey, image, { contentType: 'image/png' });
    await tx.insert(signatures).values({
      companyId,
      jobId,
      signatureRequestId: requestId,
      jobDeclarationId: declarationId,
      signerRole: r.role,
      signerName: customer ? (c.customer.display_name ?? 'Customer') : r.member!.name,
      signerUserId: customer ? null : r.member!.userId,
      signerMembershipId: customer ? null : r.member!.membershipId,
      customerId: customer ? c.customer.id : null,
      signingTokenId: tokenId,
      imageKey,
      imageSha256: sha(image),
      strokes: [
        [
          { x: 12, y: 40, t: 0 },
          { x: 90, y: 22, t: 180 },
          { x: 170, y: 48, t: 420 },
        ],
      ],
      consentVersion: template.consentVersion,
      consentTextHash: template.consentTextHash,
      documentHash,
      jobVersion: 1,
      channel: customer ? 'email_link' : 'in_app',
      signedAt,
      clientTimezone: c.timeZone,
    });
  }

  // ---------------------------------------------------------------- documents (COES and STC form)
  for (const t of c.taskRows.filter((x) => x.applicable && (x.code === 'DOC-01' || x.code === 'DOC-02'))) {
    const coes = t.code === 'DOC-01';
    const title = coes ? 'Certificate of electrical safety' : 'STC assignment form';
    const body = demoPdf(`${title} (demo)`, [`Job ${c.jobNumber} • ${c.spec.name}`, 'Illustrative demo document. Not a real certificate.', `Issued ${c.spec.installationDate}`]);
    const id = randomUUID();
    const key = StorageService.companyKey(companyId, 'documents', jobId, `${id}.pdf`);
    await storage.put(key, body, { contentType: 'application/pdf' });
    const uploaded = at(c.fieldDone.toISOString(), coes ? 5 : 8);
    await tx.insert(jobDocuments).values({
      id,
      companyId,
      jobId,
      seriesId: id,
      docType: coes ? 'coes' : 'stc_form',
      title,
      issuerReference: coes ? `DEMO-COES-${c.sequenceNo}` : null,
      issueDate: coes ? c.spec.installationDate : null,
      versionNo: 1,
      isDefault: true,
      madeDefaultAt: uploaded,
      madeDefaultBy: c.ninaId,
      storageKey: key,
      fileName: coes ? `coes-${c.jobNumber}.pdf` : `stc-form-${c.jobNumber}.pdf`,
      contentType: 'application/pdf',
      byteSize: body.length,
      sha256: sha(body),
      hashVerifiedAt: uploaded,
      source: 'web',
      jobTaskId: t.id,
      uploadedBy: c.ninaId,
      uploadedAt: uploaded,
      submittedByUserId: c.ninaId,
      scanStatus: 'clean',
      scanCheckedAt: at(uploaded.toISOString(), 1),
      reviewStatus: 'accepted',
      reviewedBy: c.ninaId,
      reviewedAt: c.reviewedAt,
    });
  }

  // ---------------------------------------------------------------- estimate (externally verified quantities)
  const stcs = c.spec.stcs!;
  const estimateId = randomUUID();
  await tx.insert(stcEstimates).values({
    id: estimateId,
    companyId,
    jobId,
    jobVersion: 1,
    kind: 'job',
    snapshotNo: 1,
    status: 'current',
    basis: 'manual_reconciliation',
    inputs: { installationDate: c.spec.installationDate, postcode: c.site?.postcode ?? undefined, state: c.site?.state ?? undefined, jobType: c.spec.jobType, pvCapacityKwDc: job.dcKw ?? undefined },
    pvStcs: stcs.pv,
    batteryStcs: stcs.battery || null,
    totalStcs: stcs.pv + stcs.battery,
    reason: 'Demo: quantities entered from an external calculation.',
    reconciliationReason: 'Demo data: externally verified certificate quantities entered by the company (illustrative).',
    reconciliationSource: 'Demo external calculation (illustrative)',
    secondReviewerId: c.zoeId,
    secondReviewedAt: at(c.reviewedAt.toISOString(), -30),
    calculatedBy: c.ninaId,
    calculatedAt: at(c.reviewedAt.toISOString(), -60),
  });
  await tx
    .update(jobs)
    .set({ currentEstimateId: estimateId, estimateStatus: 'current', estimatedStcs: stcs.pv + stcs.battery, estimatedPvStcs: stcs.pv, estimatedBatteryStcs: stcs.battery || null, estimateUpdatedAt: at(c.reviewedAt.toISOString(), -30) })
    .where(eq(jobs.id, jobId));
}

/** A serial matching the demo product pattern (AX5 + 9 digits, KP10 + 8 digits). */
function demoSerial(modelLabel: string, sequenceNo: number, slotNo: number): string {
  const tail = `${sequenceNo}${String(slotNo).padStart(3, '0')}`;
  if (modelLabel.includes('KP10')) return `KP10${tail.padStart(8, '0').slice(-8)}`;
  return `AX5${tail.padStart(9, '0').slice(-9)}`;
}

function maskEmail(email: string | null): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

/** "2026-12-17T08:20:00" in the given zone (what the device reports as its local time). */
function localWallTime(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(instant);
  const v = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${v('year')}-${v('month')}-${v('day')}T${v('hour')}:${v('minute')}:${v('second')}`;
}

/** Confirms an illustrative pin (version 1) on the customer's site when it has none; returns the site. */
async function ensurePin(ctx: DemoSeedContext, companyId: string, userId: string, membershipId: string, customerId: string, pin: DemoJob['pin']) {
  const { tx } = ctx;
  const [site] = await tx.select().from(sites).where(and(eq(sites.customerId, customerId), eq(sites.companyId, companyId))).limit(1);
  if (!site || !pin || site.currentPinHistoryId) return [site];
  const [history] = await tx
    .insert(sitePinHistory)
    .values({ companyId, siteId: site.id, versionNo: 1, latitude: pin.latitude, longitude: pin.longitude, source: 'manual', reason: 'Pin placed on the roof during job set-up.', changedBy: userId, changedByMembershipId: membershipId })
    .returning({ id: sitePinHistory.id });
  const [updated] = await tx
    .update(sites)
    .set({ latitude: pin.latitude, longitude: pin.longitude, pinVersion: 1, currentPinHistoryId: history.id, pinStatus: 'confirmed', pinSource: 'manual', pinConfirmedBy: userId, pinConfirmedAt: new Date('2026-11-27T15:00:00+11:00') })
    .where(eq(sites.id, site.id))
    .returning();
  return [updated];
}

export const lifecycleSeeder: DemoSeeder = { name: 'jobs.lifecycle', order: 1110, run: seedDemoJobLifecycle };
