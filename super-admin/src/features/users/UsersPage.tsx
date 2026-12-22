import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, UserPlus } from 'lucide-react';
import { useApiClient, useCan, useMe } from '@solara/api-client/react';
import {
  Button,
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
  StatusPill,
  Table,
  Tabs,
  formatDateTime,
  type TableColumn,
} from '@solara/ui';
import { usePlatformRoles, useUsers, type UserAccessFilters, type UserAccessItem, type UserAccessTab } from './api';
import { CompanyAdminModal, InviteAdministratorModal, ManageAccessModal } from './UserAccessModals';

const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'invited', label: 'Invited' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'disabled', label: 'Disabled' },
];
const MFA_OPTIONS = [
  { value: '', label: 'MFA' },
  { value: 'enrolled', label: 'Enrolled' },
  { value: 'not_enrolled', label: 'Not enrolled' },
];

interface CompanyOption {
  id: string;
  tradingName: string;
  code: string;
}

/** UI-03 Users & access (`/users?tab=platform|company-admins`). */
export default function UsersPage() {
  const [params, setParams] = useSearchParams();
  const tab: UserAccessTab = params.get('tab') === 'company-admins' ? 'company-admins' : 'platform';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const filters: UserAccessFilters = {
    tab,
    q: params.get('q') ?? undefined,
    roleId: tab === 'platform' ? (params.get('roleId') ?? undefined) : undefined,
    companyId: tab === 'company-admins' ? (params.get('companyId') ?? undefined) : undefined,
    status: params.get('status') ?? undefined,
    mfa: params.get('mfa') ?? undefined,
    page,
    pageSize: PAGE_SIZE,
  };
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const client = useApiClient();
  const canReadCompanies = useCan('platform.companies.read');
  const list = useUsers(filters);
  const roles = usePlatformRoles();
  const companies = useQuery({
    queryKey: ['platform-users', 'company-options'],
    queryFn: () => client.request<{ items: CompanyOption[] }>('/platform/companies', { query: { pageSize: 100, sort: 'tradingName:asc' } }),
    enabled: tab === 'company-admins' && canReadCompanies,
    staleTime: 60_000,
  });

  const [inviteOpen, setInviteOpen] = useState(false);
  const [managing, setManaging] = useState<UserAccessItem | null>(null);

  const update = (next: Record<string, string | undefined>, resetPage = true) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value);
      else merged.delete(key);
    }
    if (resetPage) merged.delete('page');
    setParams(merged, { replace: true });
  };

  const hasFilters = !!(filters.q || filters.roleId || filters.companyId || filters.status || filters.mfa);
  const counts = list.data?.counts;

  const nameColumn: TableColumn<UserAccessItem> = {
    id: 'name',
    header: 'Name',
    cell: (row) => (
      <div>
        <b>{row.fullName}</b>
        {row.isSelf ? <small> (you)</small> : null}
        <small className="block">{row.email ?? '—'}</small>
      </div>
    ),
  };
  const mfaColumn: TableColumn<UserAccessItem> = { id: 'mfa', header: 'MFA', cell: (row) => <StatusPill domain="mfa" value={row.mfaEnrolled ? 'enrolled' : 'not_enrolled'} /> };
  const signInColumn: TableColumn<UserAccessItem> = {
    id: 'lastSignIn',
    header: 'Last sign-in',
    cell: (row) => (row.lastSignInAt ? formatDateTime(row.lastSignInAt, timeZone, { zone: true }) : '—'),
  };
  const statusColumn: TableColumn<UserAccessItem> = { id: 'status', header: 'Status', cell: (row) => <StatusPill domain="user" value={row.status} /> };

  const columns = useMemo<TableColumn<UserAccessItem>[]>(() => {
    if (tab === 'platform') {
      return [
        nameColumn,
        { id: 'role', header: 'Role', cell: (row) => (<div>{row.roleName}{row.title ? <small className="block">{row.title}</small> : null}</div>) },
        mfaColumn,
        signInColumn,
        statusColumn,
        {
          id: 'action',
          header: 'Action',
          align: 'right',
          cell: (row) => (
            <Button variant="link" onClick={(e) => { e.stopPropagation(); setManaging(row); }} aria-label={`Manage ${row.fullName}`}>
              Manage
            </Button>
          ),
        },
      ];
    }
    return [
      nameColumn,
      { id: 'company', header: 'Company', cell: (row) => (<div>{row.companyName}<small className="block">{row.companyCode}</small></div>) },
      { id: 'role', header: 'Role', cell: (row) => (<div>{row.roleName}{row.isPrimaryAdmin ? <small className="block">Primary administrator</small> : null}</div>) },
      mfaColumn,
      signInColumn,
      statusColumn,
      {
        id: 'action',
        header: 'Action',
        align: 'right',
        cell: (row) => (
          <Button variant="link" onClick={(e) => { e.stopPropagation(); setManaging(row); }} aria-label={`View ${row.fullName}`}>
            View
          </Button>
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, timeZone]);

  const empty = hasFilters ? (
    <NoResultsState onClear={() => update({ q: undefined, roleId: undefined, companyId: undefined, status: undefined, mfa: undefined })} />
  ) : tab === 'company-admins' ? (
    <EmptyState title="No company administrators yet." />
  ) : (
    <EmptyState title="No platform users yet." />
  );

  return (
    <Page>
      <PageHeading
        title="Users & access"
        description="Manage platform administrators and review company administrator access."
        actions={
          tab === 'platform' ? (
            <Button variant="primary" icon={UserPlus} onClick={() => setInviteOpen(true)}>
              Invite administrator
            </Button>
          ) : null
        }
      />
      <Tabs
        label="User groups"
        value={tab}
        onChange={(id) => update({ tab: id === 'platform' ? undefined : id, roleId: undefined, companyId: undefined })}
        items={[
          { id: 'platform', label: 'Platform team', count: counts?.platform },
          { id: 'company-admins', label: 'Company administrators', count: counts?.companyAdmins },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchInput
          key={tab}
          defaultValue={filters.q ?? ''}
          placeholder={tab === 'platform' ? 'Search name or email' : 'Search name, email or company'}
          onDebouncedChange={(q) => update({ q: q || undefined })}
        />
        {tab === 'platform' ? (
          <FilterSelect
            label="Role"
            value={filters.roleId ?? ''}
            onChange={(roleId) => update({ roleId: roleId || undefined })}
            options={[{ value: '', label: 'All roles' }, ...(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))]}
          />
        ) : (
          <FilterSelect
            label="Company"
            value={filters.companyId ?? ''}
            onChange={(companyId) => update({ companyId: companyId || undefined })}
            options={[{ value: '', label: 'All companies' }, ...(companies.data?.items ?? []).map((c) => ({ value: c.id, label: `${c.tradingName} (${c.code})` }))]}
          />
        )}
        <FilterSelect label="Status" value={filters.status ?? ''} onChange={(status) => update({ status: status || undefined })} options={STATUS_OPTIONS} />
        <FilterSelect label="MFA" value={filters.mfa ?? ''} onChange={(mfa) => update({ mfa: mfa || undefined })} options={MFA_OPTIONS} />
      </div>
      <Panel
        title={tab === 'platform' ? 'Platform team' : 'Company administrators'}
        actions={tab === 'platform' && counts ? <Pill tone="g" icon={CircleCheck}>{`${counts.platformActive} active`}</Pill> : null}
        flush
      >
        {list.isError ? (
          <ErrorState error={list.error} thing="users" onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <>
            <Table
              caption={tab === 'platform' ? 'Platform team' : 'Company administrators'}
              columns={columns}
              rows={list.data?.items ?? []}
              getRowId={(row) => `${row.userId}:${row.membershipId ?? 'platform'}`}
              onRowClick={(row) => setManaging(row)}
              loading={list.isPending}
              empty={empty}
            />
            {list.data && list.data.total > 0 ? (
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => update({ page: p > 1 ? String(p) : undefined }, false)} noun="users" />
            ) : null}
          </>
        )}
      </Panel>

      <InviteAdministratorModal open={inviteOpen} onClose={() => setInviteOpen(false)} roles={roles.data ?? []} />
      {managing && tab === 'platform' ? <ManageAccessModal userId={managing.userId} roles={roles.data ?? []} onClose={() => setManaging(null)} timeZone={timeZone} /> : null}
      {managing && tab === 'company-admins' ? (
        <CompanyAdminModal userId={managing.userId} membershipId={managing.membershipId!} onClose={() => setManaging(null)} timeZone={timeZone} />
      ) : null}
    </Page>
  );
}
