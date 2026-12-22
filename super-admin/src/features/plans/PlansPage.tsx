import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Building2, Clock3, Pencil, Plus } from 'lucide-react';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  KeyValue,
  KeyValueList,
  Page,
  PageHeading,
  Panel,
  Pill,
  Skeleton,
  StatusPill,
  Table,
  cn,
  formatDate,
  formatNumber,
  formatRateCents,
  type TableColumn,
} from '@solara/ui';
import { usePlanHistory, usePlans, type PlanCard, type PlanVersionHistoryRow } from './api';

const CYCLE_LABELS: Record<string, string> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual' };

/** "PV" / "PV + PVB" (S05 card "Job types"). */
export function jobTypesLabel(types: readonly string[]): string {
  return types.length ? types.join(' + ') : '—';
}

/** Rate line of a card or history row: one rate, or "PV … • Battery …" when they differ. */
export function rateSummary(pv: number | null, battery: number | null, unit: 'cents' | 'aud' = 'aud'): string {
  if (pv === null && battery === null) return 'To be confirmed';
  if (pv === battery || battery === null) return formatRateCents(pv, unit);
  if (pv === null) return formatRateCents(battery, unit);
  return `PV ${formatRateCents(pv, unit)} • Battery ${formatRateCents(battery, unit)}`;
}

function PlanCardPanel({ plan, selected, onSelect, canManage }: { plan: PlanCard; selected: boolean; onSelect: () => void; canManage: boolean }) {
  const v = plan.activeVersion;
  const same = v && v.pvRateCents === v.batteryRateCents;
  const big = !v ? '—' : same ? formatRateCents(v.pvRateCents) : `${formatRateCents(v.pvRateCents)} / ${formatRateCents(v.batteryRateCents)}`;
  const caption = !v
    ? 'To be confirmed'
    : same
      ? `per STC • ${formatRateCents(v.pvRateCents, 'aud')}`
      : `PV / battery per STC • ${formatRateCents(v.pvRateCents, 'aud')} / ${formatRateCents(v.batteryRateCents, 'aud')}`;
  return (
    <section
      className={cn('panel stack cursor-pointer', selected && 'ring-2 ring-[#df9c0b]')}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) onSelect();
      }}
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${plan.name} plan`}
    >
      <div className="between">
        <h2>{plan.name}</h2>
        <div className="flex flex-wrap gap-1.5">
          <Pill tone="n" icon={Building2}>
            {`${formatNumber(plan.companiesCount)} ${plan.companiesCount === 1 ? 'company' : 'companies'}`}
          </Pill>
          {plan.pricing === 'pending' ? (
            <Pill tone="y" icon={Clock3}>
              Pending
            </Pill>
          ) : null}
        </div>
      </div>
      <div>
        <div className="big">{big}</div>
        <p className="mut">{caption}</p>
      </div>
      <KeyValueList>
        <KeyValue label="Users" value={v?.userLimit != null ? formatNumber(v.userLimit) : '—'} />
        <KeyValue label="Job types" value={v ? jobTypesLabel(v.eligibleJobTypes) : '—'} />
        <KeyValue label="Renewal" value={v ? (CYCLE_LABELS[v.billingCycle] ?? v.billingCycle) : '—'} />
        {plan.scheduledVersion ? <KeyValue label="Next price" value={`v${plan.scheduledVersion.versionNo} from ${formatDate(plan.scheduledVersion.effectiveFrom)}`} /> : null}
      </KeyValueList>
      {canManage ? (
        <ButtonLink
          to={`/plans/${plan.id}/fee`}
          variant={selected ? 'primary' : 'secondary'}
          icon={Pencil}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Edit pricing for ${plan.name}`}
        >
          Edit pricing
        </ButtonLink>
      ) : null}
    </section>
  );
}

/** S05 Plans & pricing (`/plans?planId=`). */
export default function PlansPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const canManage = useCan('platform.plans.manage');
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const plans = usePlans();
  const items = useMemo(() => plans.data?.items ?? [], [plans.data]);
  const defaultPlan = useMemo(() => [...items].sort((a, b) => b.companiesCount - a.companiesCount || a.sortOrder - b.sortOrder)[0] ?? null, [items]);
  const selectedId = items.some((p) => p.id === params.get('planId')) ? params.get('planId') : (defaultPlan?.id ?? null);
  const selected = items.find((p) => p.id === selectedId) ?? null;
  const history = usePlanHistory(selectedId);

  const select = (planId: string) => {
    const next = new URLSearchParams(params);
    next.set('planId', planId);
    setParams(next, { replace: true });
  };

  const columns: TableColumn<PlanVersionHistoryRow>[] = [
    { id: 'version', header: 'Plan version', cell: (r) => <b>{`${r.name} • v${r.versionNo}`}</b> },
    { id: 'from', header: 'Effective from', cell: (r) => formatDate(r.effectiveFrom) },
    { id: 'rate', header: 'Rate per unit', cell: (r) => rateSummary(r.pvRateCents, r.batteryRateCents, 'aud') },
    {
      id: 'updatedBy',
      header: 'Updated by',
      cell: (r) => (
        <div>
          {r.updatedBy?.name ?? '—'}
          <small className="block">{formatDate(r.updatedAt, { timeZone })}</small>
        </div>
      ),
    },
    { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="planVersion" value={r.status} /> },
  ];

  return (
    <Page>
      <PageHeading
        title="Plans & pricing"
        description="Configure access, validity and charges for each subscription."
        actions={
          canManage ? (
            <ButtonLink to="/plans/new" variant="primary" icon={Plus}>
              Create plan
            </ButtonLink>
          ) : null
        }
      />
      {plans.isError ? (
        <ErrorState error={plans.error} thing="plans" onRetry={() => void plans.refetch()} retrying={plans.isFetching} />
      ) : plans.isPending ? (
        <div className="grid gap-5 md:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-64" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Panel>
          <EmptyState
            title="No plans yet"
            description="Create the first plan before onboarding companies."
            actions={
              canManage ? (
                <Button variant="primary" icon={Plus} onClick={() => navigate('/plans/new')}>
                  Create plan
                </Button>
              ) : null
            }
          />
        </Panel>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {items.map((plan) => (
              <PlanCardPanel key={plan.id} plan={plan} selected={plan.id === selectedId} onSelect={() => select(plan.id)} canManage={canManage} />
            ))}
          </div>
          <Panel title="Price history" description={selected?.name} flush>
            {history.isError ? (
              <ErrorState error={history.error} thing="price history" onRetry={() => void history.refetch()} retrying={history.isFetching} />
            ) : (
              <Table
                caption={`Price history${selected ? ` for ${selected.name}` : ''}`}
                columns={columns}
                rows={history.data?.items ?? []}
                getRowId={(r) => r.id}
                onRowClick={canManage && selected ? (r) => navigate(`/plans/${selected.id}/fee?versionId=${r.id}`) : undefined}
                loading={history.isPending}
                empty={<EmptyState title="No price versions yet." compact />}
              />
            )}
          </Panel>
        </>
      )}
    </Page>
  );
}
