/*
 * Evidence pack content (BRD p10; company-admin-2 C19, company-admin-3 C48): the cover snapshot, the
 * "Pack contents" items, the "Report index" sections, the PDF document and the manifest of frozen
 * inputs. Pure functions of PackData: no database access, no clock, no arithmetic on money (the pack
 * carries no prices; the service fee is separate from certificate values, BRD p11).
 */
import { formatLocalDateTime, formatLongDate } from '../../common/utils/dates';
import { PDF_RENDERER_VERSION, type PdfBlock, type PdfDocumentSpec } from '../../core/pdf';
import type { ReportContentItem, ReportCover, ReportSection } from '../../database/schema';
import type { PackData, PackEvidence } from './pack-data';

export type PackKind = 'evidence_pack' | 'draft_preview';

const JOB_TYPE_LABELS: Record<string, string> = { PV: 'PV', PVB: 'PV + battery', pv: 'PV', pvb: 'PV + battery' };
const ROLE_LABELS: Record<string, string> = {
  installer: 'Installer',
  designer: 'Designer',
  electrician: 'Electrician',
  technician: 'Technician',
  field_lead: 'Field lead',
  customer: 'Customer',
};
const CATEGORY_LABELS: Record<string, string> = { panel: 'Panels', inverter: 'Inverter', battery: 'Battery' };
const STAGE_LABELS: Record<string, string> = {
  arrival: 'Arrival',
  baseline: 'Baseline',
  equipment: 'Equipment',
  installation: 'Installation',
  storage: 'Storage',
  completion: 'Completion',
  field_handoff: 'Field hand-off',
  correction: 'Correction',
  signatures: 'Signatures',
  documents: 'Documents',
  office_review: 'Office review',
  export: 'Export',
};
const DOC_TYPE_LABELS: Record<string, string> = {
  coes: 'COES',
  stc_form: 'STC assignment form',
  design: 'Design',
  site_plan: 'Site plan',
  compliance: 'Compliance',
  other: 'Other',
};
const LOCATION_LABELS: Record<string, string> = {
  ok: 'Within the site radius',
  poor_accuracy: 'Low GPS accuracy',
  out_of_range: 'Outside the site radius',
  missing: 'No location fix',
  stale: 'Stale location fix',
  mock_location: 'Mock location detected',
  permission_denied: 'Location permission denied',
  precise_off: 'Precise location off',
};
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];

export const humanise = (code: string): string => {
  const s = code.replace(/_/g, ' ').trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
};
export const countWords = (n: number): string => (n >= 0 && n < WORDS.length ? WORDS[n]! : n.toLocaleString('en-AU'));
export const jobTypeLabel = (t: string): string => JOB_TYPE_LABELS[t] ?? t;
const units = (n: number | null): string => (n === null ? '—' : n.toLocaleString('en-AU'));
const shortHash = (h: string | null): string => (h ? `${h.slice(0, 12)}…${h.slice(-6)}` : '—');
const coord = (v: number | null): string => (v === null ? '—' : v.toFixed(6));

/** "11 kW PV + 30 kWh storage", "6.6 kW PV" (C19 System). Equipment without a rating is named, not left out. */
export function systemLabel(job: PackData['job']): string {
  const pv = job.dcKw ? `${job.dcKw} kW PV` : job.panelCount > 0 ? 'PV capacity not entered' : null;
  const storage = job.batteryUsableKwh ? `${job.batteryUsableKwh} kWh storage` : job.batteryModuleCount > 0 ? 'storage capacity not entered' : null;
  const parts = [pv, storage].filter(Boolean);
  return parts.length ? parts.join(' + ') : jobTypeLabel(job.jobType);
}

/** Signatures and COES on the cover: reviewed only when every signature and the certificate are in. */
export function signaturesDocsStatus(r: PackData['readiness']): ReportCover['signaturesDocsStatus'] {
  const sigsRequired = r.signatures.required > 0;
  const sigsDone = r.signatures.signed >= r.signatures.required;
  if (r.certificates === 'missing') return 'missing';
  if ((sigsRequired && !sigsDone) || r.certificates === 'pending') return 'pending';
  if (!sigsRequired && r.certificates === 'not_required') return 'not_required';
  return 'reviewed';
}

export function serialTotals(r: PackData['readiness']): { accepted: number; required: number } {
  const c = r.serialCounts;
  return { accepted: c.pv.accepted + c.inverter.accepted + c.battery.accepted, required: c.pv.required + c.inverter.required + c.battery.required };
}

/** First accepted site photo (arrival/baseline stage first): the cover image. */
export function coverAsset(data: PackData): PackEvidence | null {
  const photos = data.evidence.filter((e) => e.kind === 'photo' && e.imageKey);
  const order = ['arrival', 'baseline', 'completion', 'installation'];
  for (const stage of order) {
    const hit = photos.find((p) => p.stage === stage);
    if (hit) return hit;
  }
  return photos[0] ?? null;
}

export function buildCover(data: PackData): ReportCover {
  const serials = serialTotals(data.readiness);
  const leadInstaller = data.team.find((m) => m.isPrimary && (m.role === 'installer' || m.role === 'field_lead')) ?? data.team.find((m) => m.role === 'installer' || m.role === 'field_lead');
  return {
    jobNumber: data.job.jobNumber,
    jobName: data.job.name ?? data.job.jobNumber,
    siteAddress: data.site?.address ?? '',
    leadInstallerName: data.readiness.installerName ?? leadInstaller?.name ?? null,
    systemLabel: systemLabel(data.job),
    dcKw: data.job.dcKw,
    usableKwh: data.job.batteryUsableKwh,
    serialsAccepted: serials.accepted,
    serialsRequired: serials.required,
    signaturesDocsStatus: signaturesDocsStatus(data.readiness),
    indicativeStcs: data.estimate && data.estimate.basis !== 'example_only' ? data.estimate.totalStcs : null,
    coverAssetId: coverAsset(data)?.id ?? null,
  };
}

/** C19 "Pack contents" with their state for this revision. */
export function buildContents(data: PackData): ReportContentItem[] {
  const r = data.readiness;
  const serials = serialTotals(r);
  const teamState: ReportContentItem['state'] =
    !data.customer || !data.site ? 'missing' : data.team.length === 0 ? 'pending' : data.team.every((m) => ['verified', 'not_required'].includes(m.credentialStatus)) ? 'ready' : 'pending';
  const evidenceState: ReportContentItem['state'] = r.pendingEvidenceTasks === 0 && serials.accepted >= serials.required ? 'ready' : 'pending';
  const declarationState: ReportContentItem['state'] = r.signatures.required === 0 ? 'not_required' : r.signatures.signed >= r.signatures.required ? 'ready' : 'pending';
  const documentState: ReportContentItem['state'] =
    r.certificates === 'reviewed' ? 'ready' : r.certificates === 'not_required' ? 'not_required' : r.certificates === 'missing' ? 'missing' : 'pending';
  const estimateState: ReportContentItem['state'] =
    r.estimateStatus === 'current' && !r.estimateExampleOnly ? 'ready' : r.estimateStatus === 'unavailable' ? 'missing' : 'pending';
  const signers = r.signatures.required;
  return [
    { key: 'customer_site_team', title: 'Customer, site and team', subtitle: 'Credentials and assignments', state: teamState },
    { key: 'evidence_serials', title: 'Evidence and serials', subtitle: 'Original metadata and map', state: evidenceState },
    {
      key: 'declarations',
      title: 'Signed declarations',
      subtitle: signers ? `${countWords(signers)} signer${signers === 1 ? '' : 's'}` : 'No signers required',
      state: declarationState,
    },
    { key: 'documents', title: 'COES and forms', subtitle: 'Reviewed versions', state: documentState },
    { key: 'estimate', title: 'Indicative STC estimate', subtitle: 'PV and battery breakdown with rule versions', state: estimateState },
  ];
}

/** C48 "Report index" (targets are workspace tabs; the PDF holds the frozen content). */
export function buildSections(): ReportSection[] {
  return [
    { no: '01', title: 'Installation overview', subtitle: 'Site and client', target: 'overview' },
    { no: '02', title: 'Team', subtitle: 'Credentials', target: 'team' },
    { no: '03', title: 'System', subtitle: 'Models and serials', target: 'equipment' },
    { no: '04', title: 'Site evidence', subtitle: 'Photos with location and time', target: 'photos' },
    { no: '05', title: 'Forms', subtitle: 'Signatures and COES', target: 'documents' },
    { no: '06', title: 'Estimates', subtitle: 'PV and battery breakdown', target: 'estimate' },
  ];
}

export interface PackMeta {
  kind: PackKind;
  versionNo: number;
  /** Job revision the pack describes. */
  revision: number;
  /** Stored request time of the row (fixed: the same input reproduces the same bytes). */
  createdAt: Date;
}

/**
 * Canonical manifest of the frozen inputs (report_exports.manifest_sha256). Excludes volatile values
 * (job status, export time, storage keys) so a retry of the same pack hashes the same.
 */
export function packManifest(data: PackData, meta: Omit<PackMeta, 'createdAt'>): Record<string, unknown> {
  const { status: _status, exportedAt: _exported, ...job } = data.job;
  return {
    generator: PDF_RENDERER_VERSION,
    kind: meta.kind,
    versionNo: meta.versionNo,
    revision: meta.revision,
    job,
    company: data.company,
    customer: data.customer,
    site: data.site,
    team: data.team,
    equipment: data.equipment,
    serials: data.serials,
    estimate: data.estimate,
    evidence: data.evidence.map(({ imageKey: _key, ...rest }) => rest),
    signatures: data.signatures,
    documents: data.documents,
    decisions: data.decisions,
    history: data.history,
    readiness: data.readiness,
  };
}

/** The pack PDF: cover, index, then the six sections and the review summary. */
export function packSpec(data: PackData, meta: PackMeta): PdfDocumentSpec {
  const tz = data.company.timezone;
  const cover = buildCover(data);
  const final = meta.kind === 'evidence_pack';
  const at = (v: string | null) => (v ? formatLocalDateTime(new Date(v), tz) : '—');
  const coverImage = coverAsset(data);
  const blocks: PdfBlock[] = [];

  // ---- cover
  blocks.push(
    { type: 'pill', text: final ? 'Approved' : 'Draft', tone: final ? 'g' : 'y' },
    { type: 'spacer', size: 8 },
    { type: 'eyebrow', text: `Installation report / ${data.job.jobNumber}` },
    { type: 'heading', text: cover.jobName, level: 1 },
    { type: 'paragraph', text: cover.siteAddress || 'Site address not recorded', tone: 'muted' },
    { type: 'spacer', size: 8 },
  );
  if (coverImage?.imageKey) blocks.push({ type: 'image', source: { storageKey: coverImage.imageKey }, caption: `${coverImage.taskLabel} • ${coverImage.reference}`, maxHeight: 200 });
  blocks.push({
    type: 'keyValue',
    columns: 2,
    rows: [
      { label: 'Installer', value: cover.leadInstallerName },
      { label: 'System', value: cover.systemLabel },
      { label: 'Serials', value: `${cover.serialsAccepted.toLocaleString('en-AU')} of ${cover.serialsRequired.toLocaleString('en-AU')}` },
      { label: 'Signatures and COES', value: humanise(cover.signaturesDocsStatus) },
      { label: 'Indicative STCs', value: cover.indicativeStcs === null ? 'Estimate unavailable' : cover.indicativeStcs.toLocaleString('en-AU') },
      { label: 'Pack version', value: final ? `v${meta.versionNo} (job revision v${meta.revision})` : `Draft preview of revision v${meta.revision}` },
      { label: 'Approved by', value: final ? data.job.approvedByName : 'Not approved' },
      { label: 'Approved', value: final ? at(data.job.approvedAt) : '—' },
      { label: 'Company', value: data.company.tradingName },
      { label: 'Generated', value: formatLocalDateTime(meta.createdAt, tz) },
    ],
  });
  if (!final) {
    blocks.push({ type: 'alert', tone: 'y', title: 'Draft preview', text: 'This preview is not an approved evidence pack. Final approval and payment are required before export.' });
  }
  blocks.push(
    { type: 'spacer', size: 10 },
    {
      type: 'table',
      caption: 'Report index',
      columns: [
        { key: 'no', header: '#', width: 0.4 },
        { key: 'title', header: 'Section', width: 2 },
        { key: 'subtitle', header: 'Contents', width: 3 },
      ],
      rows: buildSections().map((s) => ({ no: s.no, title: s.title, subtitle: s.subtitle })),
    },
    { type: 'pageBreak' },
  );

  // ---- 01 Installation overview
  blocks.push(
    { type: 'heading', text: '01 Installation overview', level: 2 },
    {
      type: 'keyValue',
      columns: 2,
      rows: [
        { label: 'Job', value: `${data.job.jobNumber}${data.job.name ? ` • ${data.job.name}` : ''}` },
        { label: 'Job type', value: jobTypeLabel(data.job.jobType) },
        { label: 'Installation date', value: data.job.installationDate ? formatLongDate(data.job.installationDate) : '—' },
        { label: 'Grid connection', value: data.job.gridConnection ? humanise(data.job.gridConnection) : '—' },
        { label: 'Customer', value: data.customer?.displayName ?? '—' },
        { label: 'Customer type', value: data.customer ? humanise(data.customer.type) : '—' },
        { label: 'Site address', value: data.site?.address ?? '—' },
        { label: 'Site pin', value: data.site ? `${coord(data.site.latitude)}, ${coord(data.site.longitude)}${data.site.pinVersion ? ` (pin v${data.site.pinVersion})` : ''}` : '—' },
      ],
    },
  );

  // ---- 02 Team
  blocks.push(
    { type: 'heading', text: '02 Team', level: 2 },
    {
      type: 'table',
      columns: [
        { key: 'name', header: 'Name', width: 2 },
        { key: 'role', header: 'Role', width: 1.3 },
        { key: 'credential', header: 'Credential', width: 2.2 },
        { key: 'status', header: 'Status', width: 1.2 },
        { key: 'expires', header: 'Expires', width: 1.2 },
      ],
      rows: data.team.map((m) => ({
        name: `${m.name}${m.isPrimary ? ' (lead)' : ''}`,
        role: ROLE_LABELS[m.role] ?? humanise(m.role),
        credential: [m.credentialLabel, m.credentialNumber].filter(Boolean).join(' • ') || '—',
        status: humanise(m.credentialStatus),
        expires: m.credentialExpiresOn ? formatLongDate(m.credentialExpiresOn) : '—',
      })),
      emptyText: 'No team members recorded.',
    },
  );

  // ---- 03 System
  blocks.push(
    { type: 'heading', text: '03 System', level: 2 },
    { type: 'paragraph', text: `${systemLabel(data.job)}. Model details are the catalogue snapshots taken when the equipment was added.`, tone: 'muted' },
    {
      type: 'table',
      caption: 'Equipment',
      columns: [
        { key: 'line', header: 'Line', width: 0.5 },
        { key: 'category', header: 'Type', width: 1 },
        { key: 'brand', header: 'Brand', width: 1.5 },
        { key: 'model', header: 'Model', width: 2.2 },
        { key: 'quantity', header: 'Qty', width: 0.6, align: 'right' },
        { key: 'listing', header: 'Listing', width: 1.4 },
      ],
      rows: data.equipment.map((e) => ({
        line: e.lineNo,
        category: CATEGORY_LABELS[e.category] ?? humanise(e.category),
        brand: e.brand || '—',
        model: e.model || '—',
        quantity: e.quantity,
        listing: [e.listingId, e.listingState ? humanise(e.listingState) : null].filter(Boolean).join(' • ') || '—',
      })),
      emptyText: 'No equipment recorded.',
    },
    {
      type: 'table',
      caption: 'Serial index',
      columns: [
        { key: 'line', header: 'Line', width: 0.5 },
        { key: 'category', header: 'Type', width: 1 },
        { key: 'serial', header: 'Serial', width: 2.5 },
        { key: 'method', header: 'Captured by', width: 1.2 },
        { key: 'at', header: 'Captured', width: 2 },
      ],
      rows: data.serials.map((s) => ({
        line: s.lineNo ?? '—',
        category: CATEGORY_LABELS[s.category] ?? humanise(s.category),
        serial: s.serial,
        method: s.captureMethod ? humanise(s.captureMethod) : '—',
        at: at(s.capturedAt),
      })),
      emptyText: 'No accepted serials recorded.',
    },
  );

  // ---- 04 Site evidence
  blocks.push({ type: 'pageBreak' }, { type: 'heading', text: '04 Site evidence', level: 2 });
  blocks.push({
    type: 'paragraph',
    text: 'Accepted in-app captures with device and server times, GPS fix and distance from the site pin. Originals stay in restricted storage; the pack shows reduced copies.',
    tone: 'muted',
  });
  if (!data.evidence.length) blocks.push({ type: 'paragraph', text: 'No accepted evidence recorded.', tone: 'muted' });
  for (const e of data.evidence) {
    const located = e.latitude !== null && e.longitude !== null;
    const outside = e.distanceM !== null && e.radiusPolicyM !== null && e.distanceM > e.radiusPolicyM;
    const item: PdfBlock[] = [{ type: 'heading', text: `${e.taskLabel} • ${e.reference}`, level: 3 }];
    if (e.imageKey) item.push({ type: 'image', source: { storageKey: e.imageKey }, maxHeight: 150, ...(e.caption ? { caption: e.caption } : {}) });
    item.push({
      type: 'keyValue',
      columns: 2,
      rows: [
        { label: 'Stage', value: STAGE_LABELS[e.stage] ?? humanise(e.stage) },
        { label: 'Slot', value: String(e.slotNo) },
        { label: 'Captured (device)', value: `${at(e.capturedAt)}${e.deviceLocalTime ? ` (device clock ${e.deviceLocalTime})` : ''}` },
        { label: 'Received (server)', value: at(e.serverReceivedAt) },
        { label: 'Location', value: located ? `${coord(e.latitude)}, ${coord(e.longitude)}` : 'No fix' },
        { label: 'Accuracy', value: e.accuracyM === null ? '—' : `±${Math.round(e.accuracyM)} m` },
        {
          label: 'Distance from pin',
          value: e.distanceM === null ? '—' : `${Math.round(e.distanceM).toLocaleString('en-AU')} m${e.radiusPolicyM !== null ? ` (radius ${Math.round(e.radiusPolicyM)} m)` : ''}`,
        },
        { label: 'Location check', value: `${LOCATION_LABELS[e.locationStatus] ?? humanise(e.locationStatus)}${e.locationExceptionAccepted ? ' • exception accepted' : ''}` },
        { label: 'Flags', value: e.qualityFlags.length ? e.qualityFlags.map(humanise).join(', ') : 'None' },
        { label: 'SHA-256', value: shortHash(e.sha256) },
      ],
    });
    if (outside || (e.locationStatus !== 'ok' && !e.locationExceptionAccepted)) {
      item.push({ type: 'pill', text: outside ? 'Distance flag' : 'Location flag', tone: 'y' });
    }
    item.push({ type: 'divider' });
    blocks.push({ type: 'keepTogether', blocks: item });
  }

  // ---- 05 Forms
  blocks.push(
    { type: 'pageBreak' },
    { type: 'heading', text: '05 Forms', level: 2 },
    {
      type: 'table',
      caption: 'Signatures',
      columns: [
        { key: 'role', header: 'Role', width: 1.1 },
        { key: 'name', header: 'Signer', width: 1.8 },
        { key: 'at', header: 'Signed', width: 2 },
        { key: 'channel', header: 'Channel', width: 1.1 },
        { key: 'hash', header: 'Document hash', width: 2 },
      ],
      rows: data.signatures.map((s) => ({
        role: ROLE_LABELS[s.signerRole] ?? humanise(s.signerRole),
        name: s.signerName,
        at: at(s.signedAt),
        channel: humanise(s.channel),
        hash: shortHash(s.documentHash),
      })),
      emptyText: 'No signatures recorded.',
    },
    {
      type: 'table',
      caption: 'Documents',
      columns: [
        { key: 'type', header: 'Type', width: 1.3 },
        { key: 'name', header: 'File', width: 2.4 },
        { key: 'version', header: 'Version', width: 0.8 },
        { key: 'review', header: 'Review', width: 1 },
        { key: 'hash', header: 'SHA-256', width: 2 },
      ],
      rows: data.documents.map((d) => ({
        type: DOC_TYPE_LABELS[d.docType] ?? humanise(d.docType),
        name: d.title ? `${d.title} (${d.fileName})` : d.fileName,
        version: `v${d.versionNo}`,
        review: humanise(d.reviewStatus),
        hash: shortHash(d.sha256),
      })),
      emptyText: 'No documents recorded.',
    },
  );

  // ---- 06 Estimates
  const est = data.estimate;
  blocks.push({ type: 'heading', text: '06 Estimates', level: 2 });
  if (!est) {
    blocks.push({ type: 'alert', tone: 'r', title: 'Estimate unavailable', text: 'No current, verified STC estimate exists for this revision.' });
  } else {
    blocks.push(
      {
        type: 'keyValue',
        columns: 2,
        rows: [
          { label: 'PV STCs', value: units(est.pvStcs) },
          { label: 'Battery STCs', value: units(est.batteryStcs) },
          { label: 'Total indicative STCs', value: units(est.totalStcs) },
          { label: 'Basis', value: humanise(est.basis) },
          { label: 'PV rule version', value: est.pvRuleLabel },
          { label: 'Battery rule version', value: est.batteryRuleLabel },
          { label: 'Calculated', value: at(est.calculatedAt) },
        ],
      },
      {
        type: 'table',
        columns: [
          { key: 'component', header: 'Component', width: 1.4 },
          { key: 'status', header: 'Status', width: 1.1 },
          { key: 'quantity', header: 'STCs', width: 0.8, align: 'right' },
          { key: 'rule', header: 'Rule version', width: 2.6 },
        ],
        rows: est.components.map((c) => ({
          component: humanise(c.component),
          status: humanise(c.status),
          quantity: c.quantity === null ? '—' : c.quantity.toLocaleString('en-AU'),
          rule: `${c.ruleLabel ?? '—'}${c.illustrative ? ' (illustrative)' : ''}`,
        })),
        emptyText: 'No component breakdown recorded.',
      },
      {
        type: 'paragraph',
        text: 'Indicative estimate from the published rule versions listed. It is separate from any platform service fee and from any external certificate value.',
        tone: 'small',
      },
    );
  }

  // ---- Review and audit summary
  blocks.push(
    { type: 'heading', text: 'Review and audit summary', level: 2 },
    {
      type: 'keyValue',
      columns: 2,
      rows: [
        { label: 'Approved revision', value: final ? `v${meta.revision}` : 'Not approved' },
        { label: 'Approved by', value: final ? data.job.approvedByName : '—' },
        { label: 'Approved', value: final ? at(data.job.approvedAt) : '—' },
        { label: 'Review decisions', value: data.decisions.reduce((n, d) => n + d.count, 0).toLocaleString('en-AU') },
      ],
    },
    {
      type: 'table',
      caption: 'Review decisions',
      columns: [
        { key: 'decision', header: 'Decision', width: 3 },
        { key: 'count', header: 'Count', width: 1, align: 'right' },
      ],
      rows: data.decisions.map((d) => ({ decision: humanise(d.decision), count: d.count })),
      emptyText: 'No review decisions recorded.',
    },
    {
      type: 'table',
      caption: 'Status history',
      columns: [
        { key: 'at', header: 'When', width: 2 },
        { key: 'change', header: 'Change', width: 2.2 },
        { key: 'rev', header: 'Revision', width: 0.8 },
        { key: 'by', header: 'By', width: 1.5 },
      ],
      rows: data.history.map((h) => ({
        at: at(h.at),
        change: `${h.fromStatus ? humanise(h.fromStatus) : 'Created'} → ${humanise(h.toStatus)}`,
        rev: `v${h.revision}`,
        by: h.actorName ?? 'System',
      })),
      emptyText: 'No status changes recorded.',
    },
  );

  return {
    title: `${data.job.jobNumber} ${final ? `evidence pack v${meta.versionNo}` : 'draft evidence report'}`,
    author: data.company.tradingName,
    subject: `Installation report for ${data.job.jobNumber}`,
    keywords: [data.job.jobNumber, final ? `pack-v${meta.versionNo}` : 'draft', `revision-v${meta.revision}`],
    createdAt: meta.createdAt,
    header: { title: 'Installation report', right: final ? `${data.job.jobNumber} • Pack v${meta.versionNo}` : `${data.job.jobNumber} • Draft` },
    footer: { left: `${data.company.tradingName} • Generated ${formatLocalDateTime(meta.createdAt, tz)}` },
    ...(final ? {} : { watermark: 'DRAFT' }),
    blocks,
  };
}

/** Number of records in the pack that disclose a location (coordinates or a distance). */
export function locatedRecordCount(data: PackData): number {
  return data.evidence.filter((e) => e.latitude !== null || e.distanceM !== null).length + (data.site && data.site.latitude !== null ? 1 : 0);
}
