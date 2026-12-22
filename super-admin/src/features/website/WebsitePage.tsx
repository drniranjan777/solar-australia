import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  Field,
  FilterSelect,
  KeyValue,
  KeyValueList,
  Modal,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  Table,
  Tabs,
  Textarea,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useEnquiries, useSignups, useUpdateEnquiry, type CompanySignup, type WebsiteEnquiry } from './api';

const PAGE_SIZE = 20;
const KIND: Record<string, string> = { demo: 'Demo request', contact: 'Message' };
const BUSINESS: Record<string, string> = { installer: 'Solar installer', retailer: 'Solar retailer', electrical_contractor: 'Electrical contractor', builder: 'Builder', stc_agent: 'STC agent', other: 'Other' };
const JOBS: Record<string, string> = { under_20: 'Fewer than 20 jobs a month', '20_50': '20 to 50 jobs a month', '51_100': '51 to 100 jobs a month', over_100: 'More than 100 jobs a month' };
const INSTALLS: Record<string, string> = { solar_pv: 'Solar PV', batteries: 'Batteries', water_heaters: 'Water heaters' };

function useListParams() {
  const [params, setParams] = useSearchParams();
  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  return { params, setParam, q: params.get('q') ?? undefined, page: Math.max(1, Number(params.get('page')) || 1) };
}

function EnquiryModal({ enquiry, onClose, timeZone, canManage }: { enquiry: WebsiteEnquiry; onClose: () => void; timeZone: string; canManage: boolean }) {
  const toast = useToast();
  const update = useUpdateEnquiry();
  const [note, setNote] = useState(enquiry.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const handled = enquiry.status === 'handled';

  const save = async () => {
    setError(null);
    try {
      await update.mutateAsync({ id: enquiry.id, status: handled ? 'new' : 'handled', rowVersion: enquiry.rowVersion, ...(note.trim() ? { note: note.trim() } : {}) });
      toast.success(handled ? 'Request reopened' : 'Request marked as handled');
      onClose();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={update.isPending}
      title={enquiry.fullName}
      description={KIND[enquiry.kind] ?? enquiry.kind}
      footer={
        <>
          <Button onClick={onClose} disabled={update.isPending}>
            Close
          </Button>
          {canManage ? (
            <Button variant={handled ? undefined : 'primary'} onClick={() => void save()} pending={update.isPending} pendingLabel="Saving…">
              {handled ? 'Reopen' : 'Mark as handled'}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="r">{error}</Alert> : null}
        <KeyValueList>
          <KeyValue label="Email" value={<a href={`mailto:${enquiry.email}`}>{enquiry.email}</a>} />
          <KeyValue label="Phone" value={enquiry.phone ? <a href={`tel:${enquiry.phone.replace(/[^\d+]/g, '')}`}>{enquiry.phone}</a> : '—'} />
          <KeyValue label="Received" value={formatDateTime(enquiry.createdAt, timeZone, { zone: true })} />
          {enquiry.handledAt ? <KeyValue label="Handled" value={`${formatDateTime(enquiry.handledAt, timeZone)}${enquiry.handledByName ? ` by ${enquiry.handledByName}` : ''}`} /> : null}
        </KeyValueList>
        {enquiry.message ? <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{enquiry.message}</p> : null}
        {canManage ? (
          <Field label="Note" name="note" optional hint="Only the platform team sees this.">
            <Textarea rows={3} maxLength={500} value={note} onChange={(ev) => setNote(ev.target.value)} />
          </Field>
        ) : enquiry.note ? <p>{enquiry.note}</p> : null}
      </div>
    </Modal>
  );
}

function Requests() {
  const { params, setParam, q, page } = useListParams();
  const timeZone = useMe()?.timezone ?? 'Australia/Melbourne';
  const canManage = useCan('platform.companies.manage');
  const status = params.get('status') ?? '';
  const kind = params.get('kind') ?? '';
  const list = useEnquiries({ status, kind, q, page, pageSize: PAGE_SIZE });
  const [open, setOpen] = useState<WebsiteEnquiry | null>(null);

  const columns: TableColumn<WebsiteEnquiry>[] = [
    {
      id: 'name',
      header: 'From',
      cell: (e) => (
        <div>
          <b>{e.fullName}</b>
          <br />
          <small className="muted">{e.email}</small>
        </div>
      ),
    },
    { id: 'phone', header: 'Phone', cell: (e) => e.phone ?? '—' },
    { id: 'kind', header: 'Type', cell: (e) => KIND[e.kind] ?? e.kind },
    { id: 'received', header: 'Received', cell: (e) => formatDateTime(e.createdAt, timeZone) },
    { id: 'status', header: 'Status', cell: (e) => (e.status === 'handled' ? <Pill tone="g">Handled</Pill> : <Pill tone="y">New</Pill>) },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (e) => (
        <Button variant="link" onClick={() => setOpen(e)} aria-label={`Open request from ${e.fullName}`}>
          Open
        </Button>
      ),
    },
  ];

  return (
    <Panel title="Requests" description="Demo bookings and messages sent from the website.">
      <div className="row wrap" style={{ paddingBottom: 12 }} role="search" aria-label="Request filters">
        <SearchInput placeholder="Search name or email" defaultValue={q ?? ''} onDebouncedChange={(v: string) => setParam('q', v.trim() || undefined)} aria-label="Search requests" />
        <FilterSelect
          label="Status"
          value={status}
          onChange={(v) => setParam('status', v || undefined)}
          options={[
            { value: '', label: 'All' },
            { value: 'new', label: 'New' },
            { value: 'handled', label: 'Handled' },
          ]}
        />
        <FilterSelect
          label="Type"
          value={kind}
          onChange={(v) => setParam('kind', v || undefined)}
          options={[
            { value: '', label: 'All' },
            { value: 'demo', label: 'Demo requests' },
            { value: 'contact', label: 'Messages' },
          ]}
        />
      </div>
      {list.isError ? (
        <ErrorState error={list.error} thing="website requests" onRetry={() => void list.refetch()} retrying={list.isFetching} />
      ) : (
        <>
          <Table caption="Website requests" columns={columns} rows={list.data?.items ?? []} getRowId={(e) => e.id} loading={list.isPending} empty={<EmptyState title={q || status || kind ? 'No requests match these filters.' : 'No requests yet.'} compact />} />
          {list.data && list.data.total > PAGE_SIZE ? <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => setParam('page', p > 1 ? String(p) : undefined)} noun="requests" /> : null}
        </>
      )}
      {open ? <EnquiryModal enquiry={open} onClose={() => setOpen(null)} timeZone={timeZone} canManage={canManage} /> : null}
    </Panel>
  );
}

function SignupStatus({ signup }: { signup: CompanySignup }) {
  if (signup.status === 'confirmed') return signup.needsPlan ? <Pill tone="y">Needs a plan</Pill> : <Pill tone="g">Confirmed</Pill>;
  return signup.status === 'expired' ? <Pill tone="n">Link expired</Pill> : <Pill tone="b">Waiting for email</Pill>;
}

function Signups() {
  const { setParam, q, page } = useListParams();
  const timeZone = useMe()?.timezone ?? 'Australia/Melbourne';
  const list = useSignups({ q, page, pageSize: PAGE_SIZE });

  const columns: TableColumn<CompanySignup>[] = [
    {
      id: 'company',
      header: 'Company',
      cell: (s) => (
        <div>
          <b>{s.companyId ? <Link to={`/companies/${s.companyId}`}>{s.tradingName}</Link> : s.tradingName}</b>
          <br />
          <small className="muted">
            ABN {s.abn}
            {s.abnVerified ? ' • Checked with the register' : ' • Not checked with the register'}
          </small>
        </div>
      ),
    },
    {
      id: 'contact',
      header: 'Contact',
      cell: (s) => (
        <div>
          {s.contactName}
          <br />
          <small className="muted">
            {s.email} • {s.mobile}
          </small>
        </div>
      ),
    },
    {
      id: 'business',
      header: 'Business',
      cell: (s) => (
        <div>
          {BUSINESS[s.businessType] ?? s.businessType}
          <br />
          <small className="muted">
            {JOBS[s.jobsPerMonth] ?? s.jobsPerMonth} • {s.installs.map((i) => INSTALLS[i] ?? i).join(', ')}
          </small>
        </div>
      ),
    },
    { id: 'created', header: 'Signed up', cell: (s) => formatDateTime(s.createdAt, timeZone) },
    { id: 'status', header: 'Status', cell: (s) => <SignupStatus signup={s} /> },
  ];

  return (
    <Panel title="Company sign-ups" description="A company is created once the person confirms their email. Give it a plan on its company page.">
      <div className="row wrap" style={{ paddingBottom: 12 }} role="search" aria-label="Sign-up filters">
        <SearchInput placeholder="Search company, ABN or email" defaultValue={q ?? ''} onDebouncedChange={(v: string) => setParam('q', v.trim() || undefined)} aria-label="Search sign-ups" />
      </div>
      {list.isError ? (
        <ErrorState error={list.error} thing="sign-ups" onRetry={() => void list.refetch()} retrying={list.isFetching} />
      ) : (
        <>
          <Table caption="Company sign-ups" columns={columns} rows={list.data?.items ?? []} getRowId={(s) => s.id} loading={list.isPending} empty={<EmptyState title={q ? 'No sign-ups match this search.' : 'No sign-ups yet.'} compact />} />
          {list.data && list.data.total > PAGE_SIZE ? <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => setParam('page', p > 1 ? String(p) : undefined)} noun="sign-ups" /> : null}
        </>
      )}
    </Panel>
  );
}

export default function WebsitePage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'signups' ? 'signups' : 'requests';
  return (
    <Page>
      <PageHeading title="Website" description="Requests and company sign-ups from the public website." />
      <Tabs
        label="Website views"
        items={[
          { id: 'requests', label: 'Requests' },
          { id: 'signups', label: 'Company sign-ups' },
        ]}
        value={tab}
        onChange={(id) => setParams(id === 'signups' ? { tab: id } : {}, { replace: true })}
      >
        {tab === 'signups' ? <Signups /> : <Requests />}
      </Tabs>
    </Page>
  );
}
