/*
 * C01 "Needs attention" items (company-admin-1 table): pure mapping from the source rows the dashboard
 * service reads to the item shape, then the order r before y, oldest first. Labels are Australian
 * English; times use the company time zone.
 */
import { formatLocalTime, localIsoDate } from '../../common/utils/dates';
import type { CompanyAttentionItem, AttentionType } from './dto/dashboard.response';

export type AttentionSource = AttentionType;

export interface AttentionRow {
  source: AttentionSource;
  source_id: string;
  sub_kind: string | null;
  job_id: string;
  job_number: string;
  since: string | Date;
  label: string | null;
  done: number | null;
  required: number | null;
  distance_m: number | string | null;
  asset_id: string | null;
  due_at: string | Date | null;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "17 Dec • 15:00" in the time zone (C01 compact due time; the zone goes in the cell title). */
export function compactDue(instant: Date, timeZone: string): string {
  const [, m, d] = localIsoDate(instant, timeZone).split('-').map(Number);
  const time = formatLocalTime(instant, timeZone).split(' ')[0];
  return `${String(d).padStart(2, '0')} ${SHORT_MONTHS[m - 1]} • ${time}`;
}

const iso = (v: string | Date) => new Date(v).toISOString();

function toItem(r: AttentionRow, timeZone: string): CompanyAttentionItem {
  const base = { key: `${r.source}:${r.source_id}`, type: r.source, jobId: r.job_id, jobNumber: r.job_number, since: iso(r.since), dueAt: null as string | null };
  switch (r.source) {
    case 'missing_unit': {
      const duplicate = r.sub_kind === 'duplicate_serial';
      const detail = duplicate
        ? 'Duplicate serial found'
        : r.done !== null && r.required !== null && r.required > 0
          ? `${r.done.toLocaleString('en-AU')} of ${r.required.toLocaleString('en-AU')} recorded`
          : 'Serial record missing';
      return {
        ...base,
        title: `${r.job_number} • ${r.label ?? 'Serial numbers'}`,
        detail,
        severity: 'r',
        pill: { label: 'Missing', tone: 'r' },
        targetRoute: `/jobs/${r.job_id}/requirements`,
      };
    }
    case 'location': {
      const distance = r.distance_m === null ? null : Number(r.distance_m);
      return {
        ...base,
        title: `${r.job_number} • Location`,
        detail: distance !== null && Number.isFinite(distance) ? `${Math.round(distance).toLocaleString('en-AU')} m from confirmed site` : 'Captured outside the site radius',
        severity: 'r',
        pill: { label: 'Flagged', tone: 'r' },
        targetRoute: r.asset_id ? `/jobs/${r.job_id}/photos/${r.asset_id}` : `/jobs/${r.job_id}/photos`,
      };
    }
    case 'document':
      return {
        ...base,
        title: `${r.job_number} • ${r.label ?? 'Document'}`,
        detail: r.sub_kind === 'review' ? 'Uploaded, waiting for review' : 'External document required',
        severity: 'y',
        pill: { label: 'Waiting', tone: 'y' },
        targetRoute: `/jobs/${r.job_id}/documents`,
      };
    case 'signature_expired':
      return {
        ...base,
        title: `${r.job_number} • Signature`,
        detail: 'Customer link has expired',
        severity: 'y',
        pill: { label: 'Resend', tone: 'y' },
        targetRoute: `/jobs/${r.job_id}/signatures`,
      };
    case 'overdue_task': {
      const due = r.due_at ? new Date(r.due_at) : null;
      return {
        ...base,
        title: `${r.job_number} • ${r.label ?? 'Task'}`,
        detail: due ? `Due ${compactDue(due, timeZone)}` : 'Overdue',
        severity: 'r',
        pill: { label: 'Overdue', tone: 'r' },
        targetRoute: `/jobs/${r.job_id}/requirements`,
        dueAt: due ? due.toISOString() : null,
      };
    }
  }
}

/** Items ordered by severity (r before y), then oldest first, then key (stable). */
export function buildAttention(rows: AttentionRow[], timeZone: string): CompanyAttentionItem[] {
  const rank = { r: 0, y: 1 } as const;
  return rows
    .map((r) => toItem(r, timeZone))
    .sort((a, b) => rank[a.severity] - rank[b.severity] || a.since.localeCompare(b.since) || a.key.localeCompare(b.key));
}
