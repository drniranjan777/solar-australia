/*
 * Frozen inputs of an evidence pack (BRD p10 "Generate one versioned pack": job, map, people and
 * credentials, model snapshots, serial index, captioned evidence, signatures, documents, separate
 * estimates, rule version, reviewer, timestamp). Read in the tenant transaction of the company that
 * owns the job: every query filters by company and job explicitly (RLS is the second layer) and keeps
 * only records of the approved revision — superseded evidence, invalidated signatures, superseded
 * documents and estimates of other revisions never reach a pack.
 */
import { sql } from 'drizzle-orm';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import type { JobReadinessResponse } from '../review/dto/review.response';

export interface PackJob {
  id: string;
  companyId: string;
  jobNumber: string;
  name: string | null;
  jobType: string;
  status: string;
  materialVersion: number;
  approvedMaterialVersion: number | null;
  approvedAt: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  installationDate: string | null;
  gridConnection: string | null;
  dcKw: string | null;
  acKw: string | null;
  batteryNominalKwh: string | null;
  batteryUsableKwh: string | null;
  panelCount: number;
  inverterCount: number;
  batteryModuleCount: number;
  currentEstimateId: string | null;
  exportedAt: string | null;
}

export interface PackCompany {
  tradingName: string;
  timezone: string;
}

export interface PackCustomer {
  displayName: string;
  type: string;
  abn: string | null;
}

export interface PackSite {
  address: string;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  latitude: number | null;
  longitude: number | null;
  pinVersion: number | null;
  pinStatus: string | null;
}

export interface PackTeamMember {
  name: string;
  role: string;
  isPrimary: boolean;
  credentialStatus: string;
  credentialLabel: string | null;
  credentialNumber: string | null;
  credentialExpiresOn: string | null;
}

export interface PackEquipment {
  lineNo: number;
  category: string;
  brand: string;
  model: string;
  quantity: number;
  listingId: string | null;
  listingState: string | null;
}

export interface PackSerial {
  lineNo: number | null;
  category: string;
  serial: string;
  captureMethod: string | null;
  capturedAt: string | null;
}

export interface PackEstimateComponent {
  component: string;
  status: string;
  quantity: number | null;
  ruleLabel: string | null;
  ruleVersionId: string | null;
  illustrative: boolean;
}

export interface PackEstimate {
  id: string;
  basis: string;
  pvStcs: number | null;
  batteryStcs: number | null;
  totalStcs: number | null;
  pvRuleLabel: string | null;
  batteryRuleLabel: string | null;
  ruleVersionIds: string[];
  calculatedAt: string | null;
  components: PackEstimateComponent[];
}

export interface PackEvidence {
  id: string;
  reference: string;
  taskLabel: string;
  stage: string;
  slotNo: number;
  kind: string;
  caption: string | null;
  sha256: string;
  capturedAt: string;
  deviceLocalTime: string | null;
  serverReceivedAt: string;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  distanceM: number | null;
  radiusPolicyM: number | null;
  locationStatus: string;
  locationExceptionAccepted: boolean;
  qualityFlags: string[];
  /** Thumbnail (or preview) key; never the original (BRD p10 "restricted access to original assets"). Not part of the manifest. */
  imageKey: string | null;
}

export interface PackSignature {
  id: string;
  signerRole: string;
  signerName: string;
  signedAt: string;
  channel: string;
  documentHash: string;
  imageSha256: string | null;
  signedRecordSha256: string | null;
}

export interface PackDocument {
  id: string;
  docType: string;
  title: string | null;
  fileName: string;
  versionNo: number;
  sha256: string;
  reviewStatus: string;
  reviewedAt: string | null;
  uploadedAt: string;
}

export interface PackDecisionCount {
  decision: string;
  count: number;
}

export interface PackHistoryEntry {
  fromStatus: string | null;
  toStatus: string;
  revision: number;
  reason: string | null;
  actorName: string | null;
  at: string;
}

export interface PackData {
  job: PackJob;
  company: PackCompany;
  customer: PackCustomer | null;
  site: PackSite | null;
  team: PackTeamMember[];
  equipment: PackEquipment[];
  serials: PackSerial[];
  estimate: PackEstimate | null;
  evidence: PackEvidence[];
  signatures: PackSignature[];
  documents: PackDocument[];
  decisions: PackDecisionCount[];
  history: PackHistoryEntry[];
  readiness: Pick<JobReadinessResponse, 'serialCounts' | 'signatures' | 'certificates' | 'installerName' | 'pendingEvidenceTasks' | 'estimateStatus' | 'estimateExampleOnly'>;
}

const iso = (v: Date | string | null | undefined): string | null => (v ? (v instanceof Date ? v : new Date(v)).toISOString() : null);
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The job row as the pack prints it (company-filtered). Null when the job is not the company's. */
export async function loadPackJob(tx: Tx, companyId: string, jobId: string): Promise<PackJob | null> {
  const r = firstRow<Record<string, unknown>>(
    await tx.execute(sql`select j.id, j.company_id, j.job_number, j.name, j.job_type, j.status, j.material_version, j.approved_material_version,
        j.approved_at, j.approved_by, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as approved_by_name,
        j.installation_date::text as installation_date, j.grid_connection, j.dc_kw::text as dc_kw, j.ac_kw::text as ac_kw,
        j.battery_nominal_kwh::text as battery_nominal_kwh, j.battery_usable_kwh::text as battery_usable_kwh,
        j.panel_count, j.inverter_count, j.battery_module_count, j.current_estimate_id, j.exported_at
      from jobs j left join users u on u.id = j.approved_by
      where j.id = ${jobId} and j.company_id = ${companyId}`),
  );
  if (!r) return null;
  return {
    id: r.id as string,
    companyId: r.company_id as string,
    jobNumber: r.job_number as string,
    name: (r.name as string | null) ?? null,
    jobType: r.job_type as string,
    status: r.status as string,
    materialVersion: Number(r.material_version),
    approvedMaterialVersion: num(r.approved_material_version),
    approvedAt: iso(r.approved_at as string | null),
    approvedBy: (r.approved_by as string | null) ?? null,
    approvedByName: (r.approved_by_name as string | null) ?? null,
    installationDate: (r.installation_date as string | null) ?? null,
    gridConnection: (r.grid_connection as string | null) ?? null,
    dcKw: trimDecimal(r.dc_kw as string | null),
    acKw: trimDecimal(r.ac_kw as string | null),
    batteryNominalKwh: trimDecimal(r.battery_nominal_kwh as string | null),
    batteryUsableKwh: trimDecimal(r.battery_usable_kwh as string | null),
    panelCount: Number(r.panel_count ?? 0),
    inverterCount: Number(r.inverter_count ?? 0),
    batteryModuleCount: Number(r.battery_module_count ?? 0),
    currentEstimateId: (r.current_estimate_id as string | null) ?? null,
    exportedAt: iso(r.exported_at as string | null),
  };
}

/** "6.600" -> "6.6", "11.000" -> "11". */
export function trimDecimal(v: string | null | undefined): string | null {
  if (v === null || v === undefined || v === '') return null;
  return v.includes('.') ? v.replace(/0+$/, '').replace(/\.$/, '') : v;
}

/**
 * Everything printed in the pack for one revision of a job. `revision` is the approved material version
 * for final packs, or the current material version for draft previews.
 */
export async function loadPackData(tx: Tx, job: PackJob, revision: number, readiness: PackData['readiness']): Promise<PackData> {
  const companyId = job.companyId;
  const jobId = job.id;

  const company = firstRow<{ trading_name: string; timezone: string }>(await tx.execute(sql`select trading_name, timezone from companies where id = ${companyId}`));

  const customerRow = firstRow<{ display_name: string | null; type: string; abn: string | null; first_name: string | null; last_name: string | null; organisation_name: string | null }>(
    await tx.execute(sql`select c.display_name, c.type, c.abn, c.first_name, c.last_name, c.organisation_name from jobs j join customers c on c.id = j.customer_id and c.company_id = ${companyId}
      where j.id = ${jobId} and j.company_id = ${companyId}`),
  );
  const customer: PackCustomer | null = customerRow
    ? {
        displayName: text(customerRow.display_name) ?? text(customerRow.organisation_name) ?? ([customerRow.first_name, customerRow.last_name].filter(Boolean).join(' ') || 'Customer'),
        type: customerRow.type,
        abn: customerRow.abn ?? null,
      }
    : null;

  const siteRow = firstRow<Record<string, unknown>>(
    await tx.execute(sql`select s.formatted_address, s.unit_type, s.unit_number, s.street_number, s.street_name, s.street_type, s.suburb, s.state, s.postcode,
        s.latitude, s.longitude, s.pin_version, s.pin_status
      from jobs j join sites s on s.id = j.site_id and s.company_id = ${companyId} where j.id = ${jobId} and j.company_id = ${companyId}`),
  );
  const site: PackSite | null = siteRow
    ? {
        address: siteAddress(siteRow),
        suburb: (siteRow.suburb as string | null) ?? null,
        state: (siteRow.state as string | null) ?? null,
        postcode: (siteRow.postcode as string | null) ?? null,
        latitude: num(siteRow.latitude),
        longitude: num(siteRow.longitude),
        pinVersion: num(siteRow.pin_version),
        pinStatus: (siteRow.pin_status as string | null) ?? null,
      }
    : null;

  const team = rowsOf<{ name: string | null; job_role: string; is_primary: boolean; credential_status: string; label: string | null; number: string | null; expires_on: string | null; ctype: string | null }>(
    await tx.execute(sql`select nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as name, t.job_role, t.is_primary, t.credential_status,
        c.label, c.number, c.expires_on::text as expires_on, c.type as ctype
      from job_team t join users u on u.id = t.user_id left join credentials c on c.id = t.credential_id and c.company_id = ${companyId}
      where t.job_id = ${jobId} and t.company_id = ${companyId} and t.status <> 'removed'
      order by t.is_primary desc, t.job_role, name`),
  ).map((r) => ({
    name: r.name ?? 'Team member',
    role: r.job_role,
    isPrimary: !!r.is_primary,
    credentialStatus: r.credential_status,
    credentialLabel: r.label ?? (r.ctype ? r.ctype.replace(/_/g, ' ') : null),
    credentialNumber: r.number ?? null,
    credentialExpiresOn: r.expires_on ?? null,
  }));

  const equipment = rowsOf<{ id: string; line_no: number; category: string; snapshot: Record<string, unknown>; quantity: number; listing_state: string | null }>(
    await tx.execute(sql`select id, line_no, category, snapshot, quantity, listing_state from job_equipment
      where job_id = ${jobId} and company_id = ${companyId} and removed_at is null order by line_no`),
  );
  const lineNoById = new Map(equipment.map((e) => [e.id, Number(e.line_no)]));

  const serials = rowsOf<{ job_equipment_id: string | null; category: string; serial: string; capture_method: string | null; captured_at: string | Date | null }>(
    await tx.execute(sql`select job_equipment_id, category, serial, capture_method, captured_at from serial_records
      where job_id = ${jobId} and company_id = ${companyId} and status = 'accepted' and superseded_at is null
      order by category, serial`),
  ).map((s) => ({
    lineNo: s.job_equipment_id ? (lineNoById.get(s.job_equipment_id) ?? null) : null,
    category: s.category,
    serial: s.serial,
    captureMethod: s.capture_method ?? null,
    capturedAt: iso(s.captured_at),
  }));

  const estimate = await loadEstimate(tx, job, revision);

  const evidence = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`select a.id, a.reference, t.label as task_label, t.stage, a.slot_no, a.kind, a.caption, a.sha256, a.device_captured_at, a.device_local_time,
        a.server_received_at, a.latitude, a.longitude, a.accuracy_m, a.distance_m, a.radius_policy_m, a.location_status, a.location_exception_accepted,
        a.quality_flags, coalesce(a.thumbnail_key, a.preview_key) as image_key
      from evidence_assets a join job_tasks t on t.id = a.job_task_id and t.company_id = ${companyId}
      where a.job_id = ${jobId} and a.company_id = ${companyId} and a.review_status = 'accepted' and a.superseded_at is null
        and a.kind in ('photo', 'label', 'serial_frame', 'document_scan')
        and (a.captured_job_version is null or a.captured_job_version <= ${revision})
      order by t.display_order, t.code, a.slot_no, a.device_captured_at, a.id`),
  ).map(
    (a): PackEvidence => ({
      id: a.id as string,
      reference: a.reference as string,
      taskLabel: a.task_label as string,
      stage: a.stage as string,
      slotNo: Number(a.slot_no),
      kind: a.kind as string,
      caption: (a.caption as string | null) ?? null,
      sha256: a.sha256 as string,
      capturedAt: iso(a.device_captured_at as string)!,
      deviceLocalTime: (a.device_local_time as string | null) ?? null,
      serverReceivedAt: iso(a.server_received_at as string)!,
      latitude: num(a.latitude),
      longitude: num(a.longitude),
      accuracyM: num(a.accuracy_m),
      distanceM: num(a.distance_m),
      radiusPolicyM: num(a.radius_policy_m),
      locationStatus: a.location_status as string,
      locationExceptionAccepted: !!a.location_exception_accepted,
      qualityFlags: Array.isArray(a.quality_flags) ? (a.quality_flags as string[]).map(String) : [],
      imageKey: (a.image_key as string | null) ?? null,
    }),
  );

  const signatures = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`select id, signer_role, signer_name, signed_at, channel, document_hash, image_sha256, signed_record_sha256 from signatures
      where job_id = ${jobId} and company_id = ${companyId} and status = 'valid' and job_version <= ${revision}
      order by signed_at, id`),
  ).map(
    (s): PackSignature => ({
      id: s.id as string,
      signerRole: s.signer_role as string,
      signerName: s.signer_name as string,
      signedAt: iso(s.signed_at as string)!,
      channel: s.channel as string,
      documentHash: s.document_hash as string,
      imageSha256: (s.image_sha256 as string | null) ?? null,
      signedRecordSha256: (s.signed_record_sha256 as string | null) ?? null,
    }),
  );

  const documents = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`select id, doc_type, title, file_name, version_no, sha256, review_status, reviewed_at, uploaded_at from job_documents
      where job_id = ${jobId} and company_id = ${companyId} and superseded_at is null and review_status <> 'returned'
      order by doc_type, uploaded_at, id`),
  ).map(
    (d): PackDocument => ({
      id: d.id as string,
      docType: d.doc_type as string,
      title: (d.title as string | null) ?? null,
      fileName: d.file_name as string,
      versionNo: Number(d.version_no),
      sha256: d.sha256 as string,
      reviewStatus: d.review_status as string,
      reviewedAt: iso(d.reviewed_at as string | null),
      uploadedAt: iso(d.uploaded_at as string)!,
    }),
  );

  const decisions = rowsOf<{ decision: string; n: number }>(
    await tx.execute(sql`select decision, count(*)::int as n from review_decisions where job_id = ${jobId} and company_id = ${companyId}
      and (job_version is null or job_version <= ${revision}) group by decision order by decision`),
  ).map((d) => ({ decision: d.decision, count: Number(d.n) }));

  const history = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`select h.from_status, h.to_status, h.material_version, h.reason, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as name, h.created_at
      from job_state_history h left join users u on u.id = h.actor_user_id
      where h.job_id = ${jobId} and h.company_id = ${companyId} and h.material_version <= ${revision}
      order by h.created_at, h.id`),
  ).map(
    (h): PackHistoryEntry => ({
      fromStatus: (h.from_status as string | null) ?? null,
      toStatus: h.to_status as string,
      revision: Number(h.material_version),
      reason: (h.reason as string | null) ?? null,
      actorName: (h.name as string | null) ?? null,
      at: iso(h.created_at as string)!,
    }),
  );

  return {
    job,
    company: { tradingName: company?.trading_name ?? '', timezone: company?.timezone ?? 'Australia/Melbourne' },
    customer,
    site,
    team,
    equipment: equipment.map((e) => ({
      lineNo: Number(e.line_no),
      category: e.category,
      brand: String(e.snapshot?.brand ?? e.snapshot?.manufacturer ?? ''),
      model: [e.snapshot?.model, e.snapshot?.variant].filter((x) => typeof x === 'string' && x).join(' '),
      quantity: Number(e.quantity),
      listingId: (e.snapshot?.listingId as string | null | undefined) ?? null,
      listingState: e.listing_state ?? null,
    })),
    serials,
    estimate,
    evidence,
    signatures,
    documents,
    decisions,
    history,
    readiness,
  };
}

async function loadEstimate(tx: Tx, job: PackJob, revision: number): Promise<PackEstimate | null> {
  if (!job.currentEstimateId) return null;
  const e = firstRow<Record<string, unknown>>(
    await tx.execute(sql`select id, basis, status, job_version, pv_stcs, battery_stcs, total_stcs, pv_rule_label, battery_rule_label, pv_rule_version_id, battery_rule_version_id, calculated_at
      from stc_estimates where id = ${job.currentEstimateId} and job_id = ${job.id} and company_id = ${job.companyId}`),
  );
  // Only the current estimate of this revision (never an estimate of another revision).
  if (!e || e.status !== 'current' || Number(e.job_version) !== revision) return null;
  const components = rowsOf<Record<string, unknown>>(
    await tx.execute(sql`select component, status, quantity, rule_label, rule_version_id, rule_is_illustrative from stc_estimate_components
      where estimate_id = ${e.id as string} and company_id = ${job.companyId} order by component`),
  ).map(
    (c): PackEstimateComponent => ({
      component: c.component as string,
      status: c.status as string,
      quantity: num(c.quantity),
      ruleLabel: (c.rule_label as string | null) ?? null,
      ruleVersionId: (c.rule_version_id as string | null) ?? null,
      illustrative: !!c.rule_is_illustrative,
    }),
  );
  const ruleVersionIds = [...new Set([e.pv_rule_version_id, e.battery_rule_version_id, ...components.map((c) => c.ruleVersionId)].filter((x): x is string => typeof x === 'string'))].sort();
  return {
    id: e.id as string,
    basis: e.basis as string,
    pvStcs: num(e.pv_stcs),
    batteryStcs: num(e.battery_stcs),
    totalStcs: num(e.total_stcs),
    pvRuleLabel: (e.pv_rule_label as string | null) ?? null,
    batteryRuleLabel: (e.battery_rule_label as string | null) ?? null,
    ruleVersionIds,
    calculatedAt: iso(e.calculated_at as string | null),
    components,
  };
}

function siteAddress(r: Record<string, unknown>): string {
  const formatted = text(r.formatted_address);
  if (formatted) return formatted;
  const unit = text(r.unit_number) ? `${text(r.unit_type) ?? 'Unit'} ${text(r.unit_number)}, ` : '';
  const street = [r.street_number, r.street_name, r.street_type].map(text).filter(Boolean).join(' ');
  const locality = [r.suburb, r.state, r.postcode].map(text).filter(Boolean).join(' ');
  return [`${unit}${street}`.trim(), locality].filter(Boolean).join(', ');
}
