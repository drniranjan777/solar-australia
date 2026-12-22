import { useParams, useSearchParams } from 'react-router';
import { Filter, History, X } from 'lucide-react';
import { Button, EmptyState, ErrorState, formatDateTime, Pagination, Panel, Pill, Table } from '@solara/ui';
import { type ActivityRecordFilters, useJobActivity } from '../api';

/** Event groups of the company activity API (backend COMPANY_EVENT_TYPES) that job pages deep-link to. */
const EVENT_TYPE_LABELS: Record<string, string> = {
  field_capture: 'Field capture',
  corrections: 'Corrections',
  reviews: 'Reviews and approvals',
  signatures: 'Signatures',
  documents: 'Documents',
  estimates: 'Estimates',
  billing: 'Billing',
  exports: 'Exports',
  assignments: 'Assignments',
  jobs: 'Jobs',
  access: 'Access',
};

/** Record deep links (backend ActivityQueryDto assetId / issueId / attemptId / taskId): chip label per key. */
const RECORD_FILTERS: Array<{ key: keyof ActivityRecordFilters; label: string }> = [
  { key: 'assetId', label: 'This evidence item' },
  { key: 'issueId', label: 'This request' },
  { key: 'attemptId', label: 'This attempt' },
  { key: 'taskId', label: 'This requirement' },
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Audit results shown in red (backend AUDIT_RESULTS). */
const BAD = new Set(['failed', 'rejected', 'denied', 'revoked', 'expired']);

/** C30 Activity for one job (`/jobs/:jobId/activity`): the company activity log filtered to the job. */
export default function ActivityTab() {
  const { jobId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page') ?? '1') || 1;
  const requested = params.get('eventType');
  const eventType = requested && requested in EVENT_TYPE_LABELS ? requested : undefined;
  const records: ActivityRecordFilters = {};
  for (const { key } of RECORD_FILTERS) {
    const value = params.get(key);
    if (value && UUID.test(value)) records[key] = value;
  }
  const activeRecords = RECORD_FILTERS.filter((f) => records[f.key]);
  const activity = useJobActivity(jobId, page, eventType, records);
  const tz = activity.data?.timezone;
  const clear = (...keys: string[]) => {
    const next = new URLSearchParams(params);
    for (const k of keys) next.delete(k);
    next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <Panel title="Activity" description="Everything recorded for this job, newest first." flush>
      {eventType || activeRecords.length ? (
        <div className="flex flex-wrap items-center gap-2 p-4">
          {eventType ? (
            <Pill tone="b" icon={Filter}>
              {EVENT_TYPE_LABELS[eventType]}
            </Pill>
          ) : null}
          {activeRecords.map((f) => (
            <span key={f.key} className="inline-flex items-center gap-1">
              <Pill tone="b" icon={Filter}>
                {f.label}
              </Pill>
              <Button variant="link" icon={X} aria-label={`Remove filter: ${f.label}`} onClick={() => clear(f.key)}>
                Remove
              </Button>
            </span>
          ))}
          <Button variant="link" icon={X} onClick={() => clear('eventType', ...RECORD_FILTERS.map((f) => f.key))}>
            Show all activity
          </Button>
        </div>
      ) : null}
      <Table
        caption="Job activity"
        rows={activity.data?.items ?? []}
        getRowId={(a) => a.id}
        loading={activity.isPending}
        error={activity.isError ? <ErrorState error={activity.error} thing="activity" onRetry={() => void activity.refetch()} /> : undefined}
        empty={<EmptyState compact icon={History} title="No activity yet" />}
        columns={[
          { id: 'when', header: 'When', cell: (a) => <span className="num">{formatDateTime(a.occurredAt, tz)}</span> },
          { id: 'who', header: 'By', cell: (a) => a.actorDisplay },
          {
            id: 'what',
            header: 'Activity',
            cell: (a) => (
              <div className="stack gap-0.5">
                <span>{a.actionLabel}</span>
                {a.reason ? <span className="text-caption text-muted">{a.reason}</span> : null}
              </div>
            ),
          },
          { id: 'ref', header: 'Reference', cell: (a) => a.reference ?? '' },
          { id: 'result', header: 'Result', cell: (a) => <Pill tone={BAD.has(a.result) ? 'r' : a.result === 'pending' || a.result === 'draft' ? 'y' : 'g'}>{a.result.charAt(0).toUpperCase() + a.result.slice(1)}</Pill> },
        ]}
      />
      {activity.data ? (
        <div className="p-4">
          <Pagination
            page={page}
            pageSize={activity.data.pageSize}
            total={activity.data.total}
            noun="events"
            hideWhenSinglePage
            onPageChange={(p) => {
              const next = new URLSearchParams(params);
              next.set('page', String(p));
              setParams(next, { replace: true });
            }}
          />
        </div>
      ) : null}
    </Panel>
  );
}
