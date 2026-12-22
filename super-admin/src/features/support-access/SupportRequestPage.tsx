import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { CircleCheck, Clock3, Eye, Minus, Undo2, XCircle } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ConfirmDialog,
  ErrorState,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Skeleton,
  StatusPill,
  Table,
  formatTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useSupportActions, useSupportRequest, type ScopedResource, type SupportAccessEventView, type SupportRequestDetail } from './api';
import { eventAction, eventResult, pillValue, shortId, statusPhrase, when } from './labels';

/** S20-A Support request, platform view (`/support-access/:requestId`). */
export default function SupportRequestPage() {
  const { requestId = '' } = useParams();
  const query = useSupportRequest(requestId);
  if (query.isPending) {
    return (
      <Page>
        <Skeleton height={48} />
        <Skeleton height={320} />
      </Page>
    );
  }
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <NotFoundState backTo="/support-access" backLabel="Back to support access" />;
    return (
      <Page>
        <ErrorState error={query.error} thing="this support request" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Page>
    );
  }
  return <SupportRequestView request={query.data} />;
}

function decisionText(r: SupportRequestDetail, tz: string): string {
  if (r.status === 'declined') return `Declined by ${r.decidedBy?.name ?? 'the company'}${r.decisionNote ? `: ${r.decisionNote}` : ''}`;
  if (r.decidedBy && r.decidedAt) return `Granted by ${r.decidedBy.name} at ${formatTime(r.decidedAt, tz, { zone: true })}`;
  if (r.status === 'withdrawn') return `Withdrawn ${when(r.withdrawnAt, tz)}`;
  if (r.status === 'lapsed') return 'Not answered before the request lapsed';
  return 'Awaiting decision';
}

function statusAlert(r: SupportRequestDetail, tz: string) {
  switch (r.status) {
    case 'pending':
      return (
        <Alert tone="y" icon={Clock3} title="Awaiting company approval">
          Nothing in this company is visible until an administrator grants access.
        </Alert>
      );
    case 'active':
      return (
        <Alert tone="g" icon={CircleCheck} title="Temporary access active">
          {`Access ends at ${formatTime(r.expiresAt, tz, { zone: true })}. All activity is recorded.`}
        </Alert>
      );
    case 'expired':
      return (
        <Alert tone="n" icon={Minus} title="Access ended">
          {`Expired at ${formatTime(r.expiresAt, tz, { zone: true })}.`}
        </Alert>
      );
    case 'revoked':
      return (
        <Alert tone="n" icon={Minus} title="Access ended">
          {`Revoked by the company at ${formatTime(r.revokedAt, tz, { zone: true })}${r.revokedReason ? `: ${r.revokedReason}` : '.'}`}
        </Alert>
      );
    case 'ended':
      return (
        <Alert tone="n" icon={Minus} title="Access ended">
          {`Revoked by platform support at ${formatTime(r.endedAt, tz, { zone: true })}${r.endReason ? `: ${r.endReason}` : '.'}`}
        </Alert>
      );
    case 'declined':
      return (
        <Alert tone="r" icon={XCircle} title="Request declined">
          {r.decisionNote ?? 'The company declined this request.'}
        </Alert>
      );
    default:
      return null;
  }
}

function SupportRequestView({ request }: { request: SupportRequestDetail }) {
  const me = useMe();
  const tz = me?.timezone ?? 'Australia/Melbourne';
  const toast = useToast();
  const actions = useSupportActions(request.id);
  const [confirm, setConfirm] = useState<'withdraw' | 'end' | null>(null);
  const [resource, setResource] = useState<ScopedResource | null>(null);
  const [resourceError, setResourceError] = useState<string | null>(null);

  // At expiry (or any end of access) the scoped panel closes.
  useEffect(() => {
    if (request.status !== 'active') setResource(null);
    if (request.status !== 'active' || !request.expiresAt) return;
    const ms = new Date(request.expiresAt).getTime() - Date.now();
    if (ms <= 0) {
      setResource(null);
      return;
    }
    const timer = window.setTimeout(() => setResource(null), Math.min(ms, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [request.status, request.expiresAt]);

  const fail = (error: unknown) => toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');

  const openView = async () => {
    setResourceError(null);
    try {
      setResource(await actions.open.mutateAsync());
    } catch (error) {
      setResource(null);
      setResourceError(isApiError(error) ? error.message : 'The scoped record could not be opened.');
    }
  };

  const withdraw = async () => {
    try {
      await actions.withdraw.mutateAsync();
      toast.success(`${request.reference} withdrawn`);
      setConfirm(null);
    } catch (error) {
      fail(error);
    }
  };

  const end = async (reason?: string) => {
    try {
      await actions.end.mutateAsync(reason);
      setResource(null);
      toast.success(`Access for ${request.reference} ended`);
      setConfirm(null);
    } catch (error) {
      fail(error);
    }
  };

  const logColumns: TableColumn<SupportAccessEventView>[] = [
    { id: 'time', header: 'Time', cell: (e) => formatTime(e.occurredAt, tz, { zone: false }) },
    { id: 'actor', header: 'Actor', cell: (e) => e.actorName },
    { id: 'action', header: 'Action', cell: (e) => eventAction(e) },
    { id: 'object', header: 'Object', cell: (e) => shortId(e.objectId) },
    { id: 'result', header: 'Result', cell: (e) => eventResult(e) },
  ];

  return (
    <Page>
      <PageHeading
        title="Support request"
        description={`${request.reference} / ${request.company.tradingName} / ${statusPhrase(request, tz)}`}
        back={{ to: '/support-access', label: 'Back to support access' }}
      />
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel title="Requested scope" actions={<StatusPill domain="supportAccess" value={pillValue(request.status)} />}>
          <div className="stack">
            {statusAlert(request, tz)}
            <KeyValueList>
              <KeyValue label="Requester" value={request.requestedBy.name} />
              <KeyValue label="Reason" value={request.purpose} />
              <KeyValue label="Job" value={request.job?.number ?? '—'} />
              <KeyValue label="Scope" value={request.scopeLabel} />
              {request.uploadRef ? <KeyValue label="Upload reference" value={request.uploadRef} /> : null}
              <KeyValue label="Evidence download" value={request.downloadAllowed ? 'Allowed' : 'Denied'} />
              <KeyValue label="Duration" value={`${request.durationMinutes} minutes`} />
              <KeyValue label="Approver" value={request.approverLabel} />
              <KeyValue label="Requested" value={when(request.createdAt, tz)} />
              <KeyValue label="Decision" value={decisionText(request, tz)} />
            </KeyValueList>
            {resourceError ? <Alert tone="r">{resourceError}</Alert> : null}
            {request.status === 'pending' ? (
              <div className="row">
                <Button variant="danger" icon={Undo2} onClick={() => setConfirm('withdraw')}>
                  Withdraw request
                </Button>
              </div>
            ) : null}
            {request.status === 'active' ? (
              <div className="row">
                {request.canOpen ? (
                  <Button variant="primary" icon={Eye} onClick={() => void openView()} pending={actions.open.isPending}>
                    Open scoped view
                  </Button>
                ) : null}
                <Button variant="danger" icon={XCircle} onClick={() => setConfirm('end')}>
                  End access now
                </Button>
              </div>
            ) : null}
          </div>
        </Panel>
        <Panel title="Access log" flush>
          <Table
            caption="Access log"
            size="small"
            columns={logColumns}
            rows={request.accessLog}
            getRowId={(e) => e.id}
            empty={<span>No access yet.</span>}
          />
        </Panel>
      </div>
      {resource && request.status === 'active' ? <ScopedRecordPanel resource={resource} tz={tz} /> : null}

      <ConfirmDialog
        open={confirm === 'withdraw'}
        onClose={() => setConfirm(null)}
        onConfirm={() => void withdraw()}
        title={`Withdraw ${request.reference}?`}
        description={`${request.company.tradingName} will no longer be asked to approve this request.`}
        confirmLabel="Withdraw request"
        tone="danger"
        pending={actions.withdraw.isPending}
        closeOnConfirm={false}
      />
      <ConfirmDialog
        open={confirm === 'end'}
        onClose={() => setConfirm(null)}
        onConfirm={(reason) => void end(reason)}
        title={`End access for ${request.reference}?`}
        description="The grant ends immediately and the company is told. You would need a new request to look again."
        confirmLabel="End access now"
        tone="danger"
        requireReason
        reasonMinLength={5}
        reasonHint="Recorded in the access log and shown to the company."
        reasonLabel="Reason"
        reasonMaxLength={500}
        pending={actions.end.isPending}
        closeOnConfirm={false}
      />
    </Page>
  );
}

function ScopedRecordPanel({ resource, tz }: { resource: ScopedResource; tz: string }) {
  return (
    <Panel title="Scoped record" description={`${resource.title} • read-only until ${formatTime(resource.expiresAt, tz, { zone: true })}. No images or downloads.`}>
      <div className="stack">
        {resource.fields.length ? (
          <KeyValueList>
            {resource.fields.map((f) => (
              <KeyValue key={f.label} label={f.label} value={f.value ?? '—'} />
            ))}
          </KeyValueList>
        ) : null}
        {resource.table ? (
          <Table
            caption={resource.title}
            size="small"
            columns={resource.table.columns.map((c) => ({ id: c.key, header: c.label, cell: (row: Record<string, string | null>) => row[c.key] ?? '—' }))}
            rows={resource.table.rows}
            getRowId={(_row, i) => String(i)}
            empty={<span>No records in scope.</span>}
          />
        ) : null}
      </div>
    </Panel>
  );
}
