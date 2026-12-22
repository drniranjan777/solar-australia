import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, Info, Plus, Users } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import {
  addDaysIso,
  Alert,
  ButtonLink,
  DateInput,
  EmptyState,
  ErrorState,
  Field,
  formatDate,
  formatLongDate,
  IconButton,
  Page,
  PageHeading,
  Panel,
  Pill,
  Select,
  SkeletonText,
  StatusPill,
  Table,
  Tabs,
  TONE_ICONS,
  type TableColumn,
} from '@solara/ui';
import { useSchedule, type ScheduleCellView, type ScheduleRowView, type ScheduleView } from './api';

const SINGULAR: Record<string, string> = { installer: 'installer', technician: 'technician', designer: 'designer', electrician: 'electrician' };

function hours(minutes: number): string {
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} h booked`;
}

function Cell({ cell, week }: { cell: ScheduleCellView | undefined; week: boolean }) {
  if (!cell) return null;
  if (cell.state !== 'booked') {
    return (
      <span className="stack gap-0.5">
        <StatusPill domain="schedule" value={cell.state} />
        {cell.note ? <span className="text-caption text-muted">{cell.note}</span> : null}
      </span>
    );
  }
  return (
    <span className="stack gap-1">
      <span className="row flex-wrap gap-1">
        {cell.entries.map((e) => (
          <Link key={`${e.jobId}-${e.label}`} to={`/jobs/${e.jobId}/team`} className="no-underline" aria-label={`${e.label}, ${e.jobNumber}: open the job team`}>
            <Pill tone={e.tone} icon={TONE_ICONS[e.tone]}>
              {e.label}
            </Pill>
          </Link>
        ))}
      </span>
      {week && cell.bookedMinutes > 0 ? <span className="text-caption text-muted">{hours(cell.bookedMinutes)}</span> : null}
    </span>
  );
}

/** C31 Crew schedule (`/schedule?view=&date=&roles=&memberIds=`). Read only: crews change on the job. */
export default function SchedulePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const canCreate = useCan('jobs.create');
  const canInvite = useCan(['team.invite', 'team.manage'], { mode: 'any' });
  const view = (params.get('view') === 'week' ? 'week' : 'day') as ScheduleView;
  const date = params.get('date') ?? undefined;
  const roles = params.get('roles') ?? undefined;
  const memberIds = params.get('memberIds') ?? undefined;
  const schedule = useSchedule({ view, date, roles, memberIds });
  const data = schedule.data;

  const update = (next: Record<string, string | undefined>) => {
    const merged = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) merged.set(k, v);
      else merged.delete(k);
    }
    setParams(merged, { replace: true });
  };

  const current = data?.date ?? date;
  const step = view === 'week' ? 7 : 1;
  const filterValue = memberIds ? `member:${memberIds}` : roles ? `role:${roles}` : '';
  const filterLabel = useMemo(() => {
    if (!data) return 'All installers';
    if (memberIds) return data.memberOptions.find((m) => m.memberId === memberIds)?.name ?? 'Selected people';
    if (roles) return data.roleOptions.find((r) => r.value === roles)?.label ?? 'Selected roles';
    return 'All installers';
  }, [data, memberIds, roles]);

  const columns: TableColumn<ScheduleRowView>[] = data
    ? [
        {
          id: 'member',
          header: 'Team member',
          cell: (r) => (
            <span className="stack gap-0.5">
              <Link to={`/team/${r.memberId}`}>
                <b>{r.name}</b>
              </Link>
              <span className="text-caption text-muted">{r.roleLabel}</span>
            </span>
          ),
        },
        ...(view === 'day'
          ? data.slots.map((s, i) => ({ id: `slot-${i}`, header: `${s.start}–${s.end}`, cell: (r: ScheduleRowView) => <Cell cell={r.cells[i]} week={false} /> }))
          : data.days.map((d, i) => ({ id: `day-${i}`, header: d.isToday ? <span className="brand-text">{d.label}</span> : d.label, cell: (r: ScheduleRowView) => <Cell cell={r.cells[i]} week /> }))),
      ]
    : [];

  const title = !data ? '' : view === 'week' ? `Week of ${formatDate(data.days[0]?.date ?? data.date)}` : data.date === data.today ? 'Today’s assignments' : `Assignments for ${formatDate(data.date)}`;

  return (
    <Page>
      <PageHeading
        title="Crew schedule"
        description={data ? `${formatLongDate(data.date, { weekday: true, year: false })} / ${filterLabel} / ${data.timezone.split('/').at(-1)?.replace(/_/g, ' ')} local time` : undefined}
        actions={
          canCreate ? (
            <ButtonLink variant="primary" icon={Plus} to="/jobs/new">
              New job
            </ButtonLink>
          ) : null
        }
      />
      <div className="between mb-4 flex-wrap gap-3">
        <Tabs
          label="Schedule view"
          items={[
            { id: 'day', label: 'Day' },
            { id: 'week', label: 'Week' },
            { id: 'list', label: 'List' },
          ]}
          value={view}
          onChange={(id) => {
            if (id === 'list') {
              const d = current ?? data?.today;
              void navigate(d ? `/jobs?from=${d}&to=${view === 'week' ? addDaysIso(d, 6) : d}` : '/jobs');
            } else update({ view: id === 'week' ? 'week' : undefined });
          }}
        />
        <div className="row flex-wrap items-end gap-2">
          <IconButton label={view === 'week' ? 'Previous week' : 'Previous day'} icon={ChevronLeft} appearance="outline" disabled={!current} onClick={() => current && update({ date: addDaysIso(current, -step) })} />
          <Field label="Date" labelHidden>
            <DateInput value={current ?? ''} onChange={(v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && update({ date: v })} />
          </Field>
          <IconButton label={view === 'week' ? 'Next week' : 'Next day'} icon={ChevronRight} appearance="outline" disabled={!current} onClick={() => current && update({ date: addDaysIso(current, step) })} />
          {data && data.date !== data.today ? (
            <ButtonLink variant="link" to={`/schedule${view === 'week' ? '?view=week' : ''}`}>
              Today
            </ButtonLink>
          ) : null}
          <Field label="People" labelHidden>
            <Select
              value={filterValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('role:')) update({ roles: v.slice(5), memberIds: undefined });
                else if (v.startsWith('member:')) update({ memberIds: v.slice(7), roles: undefined });
                else update({ roles: undefined, memberIds: undefined });
              }}
            >
              <option value="">All installers</option>
              {data?.roleOptions.length ? (
                <optgroup label="Roles">
                  {data.roleOptions.map((r) => (
                    <option key={r.value} value={`role:${r.value}`}>
                      {`${r.label} (${r.count})`}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {data?.memberOptions.length ? (
                <optgroup label="People">
                  {data.memberOptions.map((m) => (
                    <option key={m.memberId} value={`member:${m.memberId}`}>
                      {`${m.name} (${m.roleLabel})`}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </Select>
          </Field>
        </div>
      </div>

      {schedule.isPending ? (
        <SkeletonText lines={8} />
      ) : schedule.isError ? (
        <ErrorState error={schedule.error} thing="schedule" onRetry={() => void schedule.refetch()} />
      ) : !data!.hasCrew ? (
        <Panel>
          <EmptyState
            icon={Users}
            title="No field team members yet."
            actions={
              canInvite ? (
                <ButtonLink variant="primary" to="/team/invite">
                  Invite team member
                </ButtonLink>
              ) : null
            }
          />
        </Panel>
      ) : (
        <div className="stack">
          {view === 'day' && !data!.businessHoursSet ? (
            <Alert tone="y" title="Business hours not set" actions={<Link to="/settings">Open company settings</Link>}>
              Set your company’s business hours to see the day in two-hour slots. The week view still shows bookings.
            </Alert>
          ) : null}
          <Panel title={title} flush>
            <Table
              caption={title}
              rows={data!.rows}
              columns={columns}
              getRowId={(r) => r.memberId}
              stickyHeader={data!.rows.length > 30}
              maxHeight={data!.rows.length > 30 ? 640 : undefined}
              empty={<p className="p-4 text-muted">{roles ? `No ${SINGULAR[roles] ?? 'team member'}s match this filter.` : 'No team members match this filter.'}</p>}
            />
          </Panel>
          <Alert tone="b" icon={Info} title="Dispatch check">
            Confirm accreditation and travel time before changing the assigned crew.
          </Alert>
        </div>
      )}
    </Page>
  );
}
