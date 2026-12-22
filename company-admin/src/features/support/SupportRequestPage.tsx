import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CircleCheck, Clock3, History, Minus, ShieldCheck, ShieldOff, XCircle } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Modal,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Skeleton,
  Table,
  Textarea,
  formatTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useSupportDecisions, useSupportRequest, type CompanySupportRequestDetail, type SupportAccessEventView } from './api';
import { EventResultPill, SupportStatusPill, companyTimeZone, durationLabel, eventAction, statusLabel, when } from './labels';

const REASON_MAX = 500;

/** C51 Support request (`/support/:requestId`). Requires support.approve. */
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
    if (isApiError(query.error) && (query.error.status === 404 || query.error.status === 400)) {
      return <NotFoundState backTo="/support" backLabel="Back to support requests" />;
    }
    return (
      <Page>
        <ErrorState error={query.error} thing="this support request" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Page>
    );
  }
  return <SupportRequestView request={query.data} />;
}

/** "12 min left" while the grant is active; null once it has ended. */
function useRemaining(until: string | null, active: boolean): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !until) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [active, until]);
  if (!active || !until) return null;
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return 'ending now';
  const minutes = Math.ceil(ms / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min left` : `${minutes} min left`;
}

function ReasonModal({
  open,
  title,
  description,
  confirmLabel,
  danger,
  pending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  pending: boolean;
  onClose: () => void;
  onConfirm: (reason?: string) => void;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const tooLong = reason.length > REASON_MAX;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      busy={pending}
      size="sm"
      role="alertdialog"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} pending={pending} disabled={tooLong} onClick={() => onConfirm(reason.trim() || undefined)}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <Field label="Reason" name="reason" optional hint="Shown to platform support." error={tooLong ? `Use ${REASON_MAX} characters or fewer.` : undefined}>
        <Textarea value={reason} onChange={(e) => setReason(e.currentTarget.value)} maxLength={REASON_MAX} showCount rows={3} />
      </Field>
    </Modal>
  );
}

function statusAlert(r: CompanySupportRequestDetail, timeZone: string, remaining: string | null) {
  switch (r.status) {
    case 'pending':
      return (
        <Alert tone="y" icon={Clock3} title="Temporary permission">
          {`You can revoke access early. All activity is recorded. This request lapses at ${formatTime(r.requestExpiresAt, timeZone, { zone: true })} if nobody decides.`}
        </Alert>
      );
    case 'granted':
      return (
        <Alert tone="g" icon={ShieldCheck} title="Access active" live="polite">
          {`Platform support can access ${r.scopeLabel.toLowerCase()} until ${formatTime(r.grantedUntil, timeZone, { zone: true })}${remaining ? ` (${remaining})` : ''}. All activity is recorded.`}
        </Alert>
      );
    case 'declined':
      return (
        <Alert tone="r" icon={XCircle} title="Request declined">
          {r.decidedBy ? `Declined by ${r.decidedBy.name}${r.decidedAt ? ` on ${when(r.decidedAt, timeZone)}` : ''}.` : 'This request was declined.'}
        </Alert>
      );
    case 'expired':
      return (
        <Alert tone="n" icon={Minus} title={r.expiredBeforeDecision ? 'Request expired' : 'Access ended'}>
          {r.expiredBeforeDecision ? 'This request expired before a decision.' : `Access expired at ${formatTime(r.grantedUntil, timeZone, { zone: true })}.`}
        </Alert>
      );
    case 'revoked':
      return (
        <Alert tone="n" icon={Minus} title="Access revoked">
          Your company revoked this access early.
        </Alert>
      );
    case 'ended':
      return (
        <Alert tone="n" icon={Minus} title="Access ended">
          Platform support ended this access.
        </Alert>
      );
    case 'withdrawn':
      return (
        <Alert tone="n" icon={Minus} title="Request withdrawn">
          Platform support withdrew this request before a decision.
        </Alert>
      );
    default:
      return null;
  }
}

function SupportRequestView({ request }: { request: CompanySupportRequestDetail }) {
  const me = useMe();
  const timeZone = companyTimeZone(me);
  const toast = useToast();
  const navigate = useNavigate();
  const { grant, decline, revoke } = useSupportDecisions(request.id);
  const [modal, setModal] = useState<'decline' | 'revoke' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const active = request.status === 'granted';
  const remaining = useRemaining(request.grantedUntil, active);

  const fail = (err: unknown) => {
    const message = isApiError(err) ? err.message : 'Something went wrong. Try again.';
    setFailure(message);
    toast.error(message);
  };

  const onGrant = async () => {
    setFailure(null);
    try {
      const result = await grant.mutateAsync();
      toast.success(`Access granted until ${formatTime(result.grantedUntil, timeZone, { zone: true })}`);
      navigate(result.jobId ? `/jobs/${result.jobId}/activity` : '/activity');
    } catch (err) {
      fail(err);
    }
  };

  const onDecline = async (reason?: string) => {
    setFailure(null);
    try {
      await decline.mutateAsync(reason);
      setModal(null);
      toast.success(`Support request ${request.number} declined`);
      navigate('/notifications');
    } catch (err) {
      setModal(null);
      fail(err);
    }
  };

  const onRevoke = async (reason?: string) => {
    setFailure(null);
    try {
      await revoke.mutateAsync(reason);
      setModal(null);
      toast.success('Support access revoked');
    } catch (err) {
      setModal(null);
      fail(err);
    }
  };

  const logColumns: TableColumn<SupportAccessEventView>[] = [
    { id: 'time', header: 'Time', cell: (e) => when(e.occurredAt, timeZone), width: 170 },
    { id: 'actor', header: 'Person', cell: (e) => e.actorName },
    { id: 'action', header: 'Action', cell: (e) => eventAction(e) },
    { id: 'result', header: 'Result', cell: (e) => <EventResultPill event={e} /> },
  ];

  return (
    <Page>
      <PageHeading
        title="Support request"
        description={`${request.number} / ${(me as { company?: { tradingName?: string } | null }).company?.tradingName ?? 'Your company'} / ${statusLabel(request, timeZone)}`}
        meta={<SupportStatusPill request={request} />}
        back={{ to: '/support', label: 'All support requests' }}
      />
      {failure ? (
        <Alert tone="r" title="The decision wasn’t saved" onDismiss={() => setFailure(null)}>
          {failure}
        </Alert>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Requested scope">
          <div className="stack">
            <KeyValueList>
              <KeyValue label="Requester" value={`${request.requesterLabel} (${request.requesterName})`} />
              <KeyValue label="Reason" value={request.reasonLabel} />
              {request.reasonDetail && request.reasonDetail !== request.reasonLabel ? <KeyValue label="Details" value={request.reasonDetail} /> : null}
              <KeyValue label="Job" value={request.job ? <Link to={`/jobs/${request.job.id}`}>{request.job.number}</Link> : 'Not linked to a job'} />
              <KeyValue label="Scope" value={request.scopeLabel} />
              <KeyValue label="Evidence download" value={request.evidenceDownloadAllowed ? 'Allowed' : 'Denied'} />
              <KeyValue label="Duration" value={durationLabel(request.durationMinutes)} />
              <KeyValue label="Requested" value={when(request.createdAt, timeZone)} />
              {request.decidedBy ? <KeyValue label="Decided by" value={`${request.decidedBy.name}${request.decidedAt ? ` • ${when(request.decidedAt, timeZone)}` : ''}`} /> : null}
            </KeyValueList>
            {statusAlert(request, timeZone, remaining)}
            {request.status === 'pending' ? (
              <div className="between">
                <Button icon={XCircle} onClick={() => setModal('decline')} disabled={grant.isPending}>
                  Decline
                </Button>
                <Button variant="primary" icon={ShieldCheck} onClick={() => void onGrant()} pending={grant.isPending} pendingLabel="Granting…">
                  Grant access
                </Button>
              </div>
            ) : null}
            {active ? (
              <div>
                <Button variant="danger" icon={ShieldOff} onClick={() => setModal('revoke')}>
                  Revoke access now
                </Button>
              </div>
            ) : null}
          </div>
        </Panel>
        <Panel
          title="Access history"
          actions={
            <ButtonLink to="/activity?eventType=access" variant="link" icon={History}>
              View all
            </ButtonLink>
          }
        >
          {request.priorRequest ? (
            <KeyValueList>
              <KeyValue label="Prior request" value={request.priorRequest.number} />
              <KeyValue label="Purpose" value={request.priorRequest.purpose} />
              <KeyValue label="Duration" value={durationLabel(request.priorRequest.durationMinutes)} />
              <KeyValue label="Result" value={request.priorRequest.result} />
            </KeyValueList>
          ) : (
            <EmptyState icon={CircleCheck} title="No earlier support requests." compact />
          )}
        </Panel>
      </div>
      <Panel title="Access log" description="Every record platform support opened or tried to open under this request." flush>
        <Table
          caption="Access log"
          columns={logColumns}
          rows={request.accessLog}
          getRowId={(e) => e.id}
          empty={<EmptyState title={active ? 'Platform support hasn’t opened anything yet.' : 'No records were accessed under this request.'} compact />}
        />
      </Panel>
      <ReasonModal
        open={modal === 'decline'}
        title="Decline support request"
        description={`Platform support won’t see any of your records for ${request.number}.`}
        confirmLabel="Decline request"
        pending={decline.isPending}
        onClose={() => setModal(null)}
        onConfirm={(reason) => void onDecline(reason)}
      />
      <ReasonModal
        open={modal === 'revoke'}
        title="Revoke support access"
        description="Access ends immediately. Records already viewed stay in the access log."
        confirmLabel="Revoke access"
        danger
        pending={revoke.isPending}
        onClose={() => setModal(null)}
        onConfirm={(reason) => void onRevoke(reason)}
      />
    </Page>
  );
}
