import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { CircleAlert, Clock3, Shield, UserPlus, Users } from 'lucide-react';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  FilterSelect,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  Table,
  Tooltip,
  formatLongDate,
  parseSort,
  serializeSort,
  type SortState,
  type TableColumn,
} from '@solara/ui';
import { useRoleOptions, useTeamMembers, type LoginAccess, type MemberCredentialStatus, type TeamFilters, type TeamMemberItem } from './api';
import { ACCESS_FILTER_OPTIONS, ACCESS_LABELS, CREDENTIAL_FILTER_OPTIONS, CredentialExpiry, MemberStatusPill } from './labels';

const PAGE_SIZE = 50;
const DEFAULT_SORT: SortState = { key: 'name', direction: 'asc' };

/** C24 Team members (`/team?q=&role=&access=&credential=&sort=&page=`). */
export default function TeamPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const me = useMe();
  const timeZone = me.timezone ?? 'Australia/Melbourne';
  const canInvite = useCan('team.invite');
  const canSeeRoles = useCan(['roles.read', 'roles.manage'], { mode: 'any' });
  const page = Math.max(1, Number(params.get('page')) || 1);
  const sort = parseSort(params.get('sort')) ?? DEFAULT_SORT;
  const filters: TeamFilters = {
    q: params.get('q') ?? undefined,
    roleId: params.get('role') ?? undefined,
    access: (params.get('access') as LoginAccess | null) ?? undefined,
    credential: (params.get('credential') as MemberCredentialStatus | null) ?? undefined,
    sort: serializeSort(sort),
    page,
    pageSize: PAGE_SIZE,
  };
  const list = useTeamMembers(filters);
  const roles = useRoleOptions();

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };
  const hasFilters = !!(filters.q || filters.roleId || filters.access || filters.credential);

  const seats = list.data?.meta.seats;
  const atLimit = !!seats && seats.limit !== null && seats.used >= seats.limit;
  const overLimit = !!seats && seats.limit !== null && seats.used > seats.limit;
  const seatLimitText = seats?.limit != null ? `Your plan allows ${seats.limit} users. Remove a user or contact the platform operator.` : '';

  const columns = useMemo<TableColumn<TeamMemberItem>[]>(
    () => [
      {
        id: 'name',
        header: 'Name',
        sortable: true,
        cell: (row) => (
          <div>
            <b>{row.fullName}</b>
            {row.isSelf ? <small> (you)</small> : null}
            <small className="block">{row.email ?? row.jobTitle ?? '—'}</small>
          </div>
        ),
      },
      { id: 'role', header: 'Role', cell: (row) => row.roles.map((r) => r.name).join(' + ') || '—' },
      { id: 'access', header: 'Access', cell: (row) => ACCESS_LABELS[row.loginAccess] },
      { id: 'credentialExpiry', header: 'Credential expiry', sortable: true, cell: (row) => <CredentialExpiry member={row} /> },
      { id: 'openJobs', header: 'Open jobs', sortable: true, firstSortDirection: 'desc', align: 'right', cell: (row) => row.openJobs },
      { id: 'status', header: 'Status', cell: (row) => <MemberStatusPill member={row} timeZone={timeZone} /> },
    ],
    [timeZone],
  );

  const inviteButton = canInvite ? (
    atLimit ? (
      <Tooltip content={seatLimitText}>
        <Button variant="primary" icon={UserPlus} aria-disabled="true" onClick={(e) => e.preventDefault()}>
          Invite user
        </Button>
      </Tooltip>
    ) : (
      <ButtonLink to="/team/invite" variant="primary" icon={UserPlus}>
        Invite user
      </ButtonLink>
    )
  ) : null;

  const alerts = list.data?.meta.credentialAlerts ?? [];
  const more = list.data?.meta.credentialAlertsMore ?? 0;

  return (
    <Page>
      <PageHeading
        title="Team members"
        description="Manage access, credentials and availability across your company."
        actions={
          <>
            {canSeeRoles ? (
              <ButtonLink to="/roles" icon={Shield}>
                Manage roles
              </ButtonLink>
            ) : null}
            {inviteButton}
          </>
        }
      />
      <div className="between flex-wrap gap-2.5">
        <SearchInput defaultValue={filters.q ?? ''} placeholder="Search people or credentials" onDebouncedChange={(q) => update({ q: q || undefined })} />
        <div className="flex flex-wrap items-center gap-2.5">
          <FilterSelect
            label="Role"
            value={filters.roleId ?? ''}
            onChange={(role) => update({ role: role || undefined })}
            options={[{ value: '', label: 'All roles' }, ...(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))]}
          />
          <FilterSelect label="Mobile access" value={filters.access ?? ''} onChange={(access) => update({ access: access || undefined })} options={ACCESS_FILTER_OPTIONS} />
          <FilterSelect label="Credential status" value={filters.credential ?? ''} onChange={(credential) => update({ credential: credential || undefined })} options={CREDENTIAL_FILTER_OPTIONS} />
        </div>
      </div>
      <Panel
        title="Company directory"
        actions={
          seats ? (
            <Pill tone={overLimit ? 'r' : atLimit ? 'y' : 'b'} icon={Users}>
              {seats.limit !== null ? `${seats.used} / ${seats.limit} seats` : `${seats.used} ${seats.used === 1 ? 'seat' : 'seats'}`}
            </Pill>
          ) : null
        }
        flush
      >
        {list.isError ? (
          <ErrorState error={list.error} thing="team members" onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <>
            <Table
              caption="Company directory"
              columns={columns}
              rows={list.data?.items ?? []}
              getRowId={(row) => row.id}
              getRowHref={(row) => `/team/${row.id}`}
              onRowClick={(row) => void navigate(`/team/${row.id}`)}
              sort={sort}
              onSortChange={(next) => update({ sort: next.key === DEFAULT_SORT.key && next.direction === DEFAULT_SORT.direction ? undefined : serializeSort(next) })}
              loading={list.isPending}
              empty={
                hasFilters ? (
                  <NoResultsState
                    description="No team members match these filters."
                    onClear={() => update({ q: undefined, role: undefined, access: undefined, credential: undefined })}
                  />
                ) : (
                  <EmptyState title="No team members yet." />
                )
              }
            />
            {list.data && list.data.total > 0 ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="members" />
            ) : null}
          </>
        )}
      </Panel>
      {alerts.map((a) =>
        a.kind === 'expired' ? (
          <Alert key={a.memberId} tone="r" icon={CircleAlert} title="Credential expired">
            {a.firstName} can’t be assigned regulated tasks until a current credential is verified.
          </Alert>
        ) : (
          <Alert key={a.memberId} tone="y" icon={Clock3} title="Expiry warning">
            Check {a.firstName}’s renewal before assigning work scheduled after {formatLongDate(a.expiresOn)}.
          </Alert>
        ),
      )}
      {more > 0 ? <p className="muted">and {more} more</p> : null}
    </Page>
  );
}
