import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Clock3, List, ShieldAlert, ShieldCheck } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { hasPermissions, useMe } from '@solara/api-client/react';
import {
  Alert,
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
  SkeletonText,
  StatusPill,
  Table,
  formatAud,
  formatLongDate,
  formatTime,
  type TableColumn,
} from '@solara/ui';
import { useActivityEvent, type AuditChange, type AuditEventDetail } from './api';
import { ACTOR_KIND_LABELS, CHANNEL_WORDS, MODULE_LABELS, SOURCE_LABELS, referenceHref } from './labels';

const NOT_FOUND = 'This event does not exist or is outside your access.';

const changeColumns: TableColumn<AuditChange>[] = [
  { id: 'field', header: 'Field', cell: (row) => <b>{row.field}</b> },
  { id: 'previous', header: 'Previous', cell: (row) => (row.hidden ? 'Changed (hidden)' : (row.previous ?? '—')) },
  { id: 'new', header: 'New', cell: (row) => (row.hidden ? 'Changed (hidden)' : (row.new ?? '—')) },
];

function utcText(iso: string): string {
  const d = new Date(iso);
  return `${new Intl.DateTimeFormat('en-AU', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d)}, ${new Intl.DateTimeFormat('en-AU', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(d)} UTC`;
}

/** S18-A Activity event (`/activity/:eventId`). */
export default function ActivityEventPage() {
  const { eventId = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const me = useMe();
  const event = useActivityEvent(eventId);

  // "Back to activity" restores the list's filters when the user came from it.
  const back = () => (location.key !== 'default' ? navigate(-1) : navigate('/activity'));

  if (event.isPending) {
    return (
      <Page>
        <PageHeading title="Activity event" />
        <SkeletonText lines={8} />
      </Page>
    );
  }
  if (event.isError) {
    return (
      <Page>
        <PageHeading
          title="Activity event"
          actions={
            <Button icon={ArrowLeft} onClick={back}>
              Back to activity
            </Button>
          }
        />
        {isApiError(event.error) && event.error.status === 404 ? (
          <EmptyState title={NOT_FOUND} />
        ) : (
          <ErrorState error={event.error} thing="this event" onRetry={() => void event.refetch()} />
        )}
      </Page>
    );
  }
  const e: AuditEventDetail = event.data;
  const tz = e.timezone;
  const can = (code: string) => hasPermissions(me, code as never);
  const href = referenceHref(e, can);

  return (
    <Page>
      <PageHeading
        title="Activity event"
        description={`${formatTime(e.occurredAt, tz)}, ${formatLongDate(e.occurredAt, { timeZone: tz, year: true })} / ${e.actorDisplay} / ${e.actionLabel}`}
        actions={
          <Button icon={ArrowLeft} onClick={back}>
            Back to activity
          </Button>
        }
      />

      {e.message && e.message.retryable ? (
        <Alert
          tone="y"
          icon={Clock3}
          title={`Delivery failed • ${e.message.reference}`}
          actions={<Link to={`/notifications?tab=messages&ref=${encodeURIComponent(e.message.reference)}`}>Open message</Link>}
        >
          {`Confirm the recipient channel before retrying the ${CHANNEL_WORDS[e.message.channel] ?? e.message.channel}. No signature link appears in this log.`}
        </Alert>
      ) : null}

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)', alignItems: 'start' }}>
        <div className="stack">
          <Panel title="Changes" flush={e.changes.length > 0}>
            {e.changesWithheld ? (
              <p>Field values of company job records stay in the company’s own activity log.</p>
            ) : e.changes.length ? (
              <Table caption="Changes" columns={changeColumns} rows={e.changes} getRowId={(row) => row.field} />
            ) : (
              <p>No field changes were recorded for this event.</p>
            )}
          </Panel>

          {e.providerEvent ? (
            <Panel title="Provider event (redacted)">
              <KeyValueList>
                <KeyValue label="Provider event" value={e.providerEvent.providerEventId} />
                <KeyValue label="Type" value={e.providerEvent.eventType} />
                <KeyValue label="Amount" value={e.providerEvent.amountCents == null ? '—' : formatAud(e.providerEvent.amountCents)} />
                <KeyValue label="Currency" value={e.providerEvent.currency ?? '—'} />
                <KeyValue label="Merchant" value={e.providerEvent.merchantId ?? '—'} />
                <KeyValue
                  label="Signature"
                  value={e.providerEvent.signatureValid ? <Pill tone="g" icon={ShieldCheck}>Verified</Pill> : <Pill tone="r" icon={ShieldAlert}>Not verified</Pill>}
                />
                <KeyValue
                  label="Matched transaction"
                  value={
                    e.providerEvent.paymentId && e.providerEvent.paymentReference ? (
                      can('platform.payments.read') ? (
                        <Link to={`/transactions/${e.providerEvent.paymentId}`}>{e.providerEvent.paymentReference}</Link>
                      ) : (
                        e.providerEvent.paymentReference
                      )
                    ) : (
                      'Unmatched'
                    )
                  }
                />
                <KeyValue label="Processing" value={e.providerEvent.status.charAt(0).toUpperCase() + e.providerEvent.status.slice(1)} />
              </KeyValueList>
            </Panel>
          ) : null}
        </div>

        <Panel title="Event details">
          <KeyValueList>
            <KeyValue label="Time" value={`${formatLongDate(e.occurredAt, { timeZone: tz, year: true })} at ${formatTime(e.occurredAt, tz)}`} />
            <KeyValue label="UTC" value={utcText(e.occurredAt)} />
            <KeyValue label="Actor" value={e.actorDisplay} />
            <KeyValue label="Actor type" value={ACTOR_KIND_LABELS[e.actorKind] ?? e.actorKind} />
            <KeyValue label="Module" value={e.module ? (MODULE_LABELS[e.module] ?? e.module) : '—'} />
            <KeyValue label="Action" value={e.actionLabel} />
            <KeyValue label="Reference" value={e.reference ? href ? <Link to={href}>{e.reference}</Link> : e.reference : '—'} />
            {e.companyName ? (
              <KeyValue
                label="Company"
                value={e.companyId && can('platform.companies.read') ? <Link to={`/companies/${e.companyId}`}>{e.companyName}</Link> : e.companyName}
              />
            ) : null}
            <KeyValue label="Result" value={<StatusPill domain="activityResult" value={e.result} />} />
            <KeyValue label="Reason" value={e.reason ?? '—'} />
            <KeyValue label="Source" value={e.source ? (SOURCE_LABELS[e.source] ?? e.source) : '—'} />
            <KeyValue label="Correlation ID" value={e.correlationId ? <code>{e.correlationId}</code> : '—'} />
            <KeyValue label="Request ID" value={e.requestId ? <code>{e.requestId}</code> : '—'} />
            {e.ip ? <KeyValue label="IP address" value={e.ip} /> : null}
            <KeyValue
              label="Tamper evidence"
              value={
                e.integrity.status === 'verified' ? (
                  <Pill tone="g" icon={ShieldCheck}>{`Verified • entry ${e.seq}`}</Pill>
                ) : (
                  <Pill tone="r" icon={ShieldAlert}>{`Chain broken • entry ${e.seq}`}</Pill>
                )
              }
            />
          </KeyValueList>
          {e.correlationId && e.relatedCount > 1 ? (
            <div className="action" style={{ marginTop: 16 }}>
              <ButtonLink variant="link" icon={List} to={`/activity?correlationId=${encodeURIComponent(e.correlationId)}`}>
                {`View related events (${e.relatedCount})`}
              </ButtonLink>
            </div>
          ) : null}
        </Panel>
      </div>
    </Page>
  );
}
