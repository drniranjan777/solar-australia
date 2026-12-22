import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CheckCircle2, CircleDashed, Lock, Plus } from 'lucide-react';
import { useCan, useMe } from '@solara/api-client/react';
import { Button, EmptyState, ErrorState, FilterSelect, Item, Page, PageHeading, Pagination, Panel, Pill, SkeletonText, Table, formatDateTime, type TableColumn } from '@solara/ui';
import { useReadinessItems, useReadinessOptions, useReadinessSummary, type ReadinessItemSummary } from './api';
import { ReadinessForm } from './ReadinessForm';
import { READINESS_MANAGE, SettingsTabs, StatePill } from './shared';

const PAGE_SIZE = 20;
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'pending_approval', label: 'Awaiting approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'returned', label: 'Returned' },
  { value: 'withdrawn', label: 'Withdrawn' },
  { value: 'revoked', label: 'Revoked' },
];

/** Release readiness register (BRD p2-50, p18-03; `/settings/readiness`): gates, open decisions and approvals. */
export default function ReadinessPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const canManage = useCan(READINESS_MANAGE);
  const status = params.get('status') ?? '';
  const gate = params.get('gate') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const options = useReadinessOptions();
  const summary = useReadinessSummary();
  const list = useReadinessItems({ status: status || undefined, gate: gate || undefined, page, pageSize: PAGE_SIZE });
  const [creating, setCreating] = useState(false);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const columns: TableColumn<ReadinessItemSummary>[] = [
    {
      id: 'item',
      header: 'Item',
      cell: (r) => (
        <div>
          <b>{r.reference}</b> {r.title}
          <br />
          <small className="muted">
            {r.kindLabel}
            {r.subjectLabel ? ` • ${r.subjectLabel}` : ''}
          </small>
        </div>
      ),
    },
    { id: 'gate', header: 'Unlocks', cell: (r) => r.gateLabel ?? '—' },
    { id: 'approver', header: 'Approver', cell: (r) => r.requiredApproverRoleLabel },
    { id: 'updated', header: 'Updated', cell: (r) => formatDateTime(r.updatedAt, timeZone) },
    { id: 'status', header: 'Status', cell: (r) => <StatePill status={r.status} label={r.statusLabel} /> },
  ];

  return (
    <Page>
      <PageHeading
        title="Release readiness"
        description="Decisions that must be approved before a production feature is turned on."
        actions={
          canManage && options.data ? (
            <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
              Add item
            </Button>
          ) : null
        }
      />
      <SettingsTabs />
      <div className="grid" style={{ gridTemplateColumns: '1fr 2fr' }}>
        <Panel title="Production gates" description="Enforced gates refuse the feature until an item is approved.">
          {summary.isError ? (
            <ErrorState error={summary.error} thing="the gates" onRetry={() => void summary.refetch()} />
          ) : !summary.data ? (
            <SkeletonText lines={6} />
          ) : (
            <ul aria-label="Production gates">
              {summary.data.gates.map((g) => (
                <li key={g.gate}>
                  <Item
                    title={g.label}
                    description={g.approved ? `Approved by ${g.approvedReference}` : g.pendingCount ? `${g.pendingCount} awaiting approval` : 'No approved item'}
                    onClick={() => setParam('gate', g.gate)}
                    trailing={
                      <span className="row">
                        {g.enforced ? (
                          <Pill tone="b" icon={Lock}>
                            Enforced
                          </Pill>
                        ) : null}
                        {g.approved ? (
                          <Pill tone="g" icon={CheckCircle2}>
                            Approved
                          </Pill>
                        ) : (
                          <Pill tone={g.enforced ? 'y' : 'n'} icon={CircleDashed}>
                            Open
                          </Pill>
                        )}
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Register" flush>
          <div className="row wrap" style={{ padding: '0 16px 12px' }} role="search" aria-label="Register filters">
            <FilterSelect label="Status" value={status} onChange={(v) => setParam('status', v)} options={STATUS_OPTIONS} />
            <FilterSelect label="Gate" value={gate} onChange={(v) => setParam('gate', v)} options={[{ value: '', label: 'All gates' }, ...(options.data?.gates ?? []).map((g) => ({ value: g.value, label: g.label }))]} />
          </div>
          {list.isError ? (
            <ErrorState error={list.error} thing="the register" onRetry={() => void list.refetch()} />
          ) : (
            <>
              <Table
                caption="Release readiness items"
                columns={columns}
                rows={list.data?.items ?? []}
                getRowId={(r) => r.id}
                getRowHref={(r) => `/settings/readiness/${r.id}`}
                onRowClick={(r) => navigate(`/settings/readiness/${r.id}`)}
                loading={list.isPending}
                empty={<EmptyState title="No readiness items match." compact />}
              />
              {list.data && list.data.total > PAGE_SIZE ? <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => setParam('page', p > 1 ? String(p) : '')} noun="items" /> : null}
            </>
          )}
        </Panel>
      </div>
      {creating && options.data ? <ReadinessForm options={options.data} onClose={() => setCreating(false)} onSaved={(item) => navigate(`/settings/readiness/${item.id}`)} /> : null}
    </Page>
  );
}
