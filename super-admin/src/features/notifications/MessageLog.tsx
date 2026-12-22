import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Download, RotateCcw } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  FilterSelect,
  KeyValue,
  KeyValueList,
  Modal,
  Pagination,
  Panel,
  SearchInput,
  StatusPill,
  Table,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useMessageActions, useMessageLog, useMessageLogOptions, type MessageLogFilters, type MessageLogItem } from './api';
import { CHANNEL_LABELS, MESSAGE_CHANNEL_OPTIONS, MESSAGE_PERIOD_OPTIONS, MESSAGE_STATUS_OPTIONS, messagePill } from './labels';

const PAGE_SIZE = 20;

function RetryModal({ message, onClose, timeZone }: { message: MessageLogItem; onClose: () => void; timeZone: string }) {
  const toast = useToast();
  const { retry } = useMessageActions();
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      const queued = await retry.mutateAsync(message.id);
      toast.success(`${queued.reference} queued for another attempt`);
      onClose();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={retry.isPending}
      title={`Retry ${message.reference}?`}
      description="The same wording is sent once more to the same recipient. Delivered messages are never sent twice."
      footer={
        <>
          <Button onClick={onClose} disabled={retry.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={RotateCcw} onClick={() => void submit()} disabled={!confirmed} pending={retry.isPending} pendingLabel="Queuing…">
            Retry message
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="r">{error}</Alert> : null}
        <KeyValueList>
          <KeyValue label="Channel" value={CHANNEL_LABELS[message.channel] ?? message.channel} />
          <KeyValue label="Recipient" value={message.recipientMasked} />
          <KeyValue label="Company" value={message.companyName ?? 'Platform message'} />
          <KeyValue label="Attempts" value={`${message.attempts} of ${message.maxAttempts}`} />
          <KeyValue label="Last error" value={message.lastError ?? '—'} />
          {message.failedAt ? <KeyValue label="Failed" value={formatDateTime(message.failedAt, timeZone, { zone: true })} /> : null}
        </KeyValueList>
        {message.carriesSigningLink ? <Alert tone="y">This message carries a signing link. It is only resent while the link is still valid.</Alert> : null}
        <Checkbox
          label={`I confirm ${CHANNEL_LABELS[message.channel] ?? message.channel} is the right channel for this recipient`}
          checked={confirmed}
          onChange={(ev) => setConfirmed(ev.target.checked)}
        />
      </div>
    </Modal>
  );
}

/** UI-11 "Message log" tab: redacted delivery records of every company, with filters, export and safe retry. */
export function MessageLog() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const canManage = useCan('platform.communications.manage');
  const toast = useToast();
  const filters: MessageLogFilters = {
    q: params.get('q') ?? undefined,
    status: params.get('status') ?? undefined,
    channel: params.get('channel') ?? undefined,
    companyId: params.get('companyId') ?? undefined,
    period: params.get('period') ?? undefined,
    includeTests: params.get('includeTests') === 'true' || undefined,
    page: Math.max(1, Number(params.get('page')) || 1),
    pageSize: PAGE_SIZE,
  };
  const list = useMessageLog(filters);
  const options = useMessageLogOptions();
  const { exportCsv } = useMessageActions();
  const [retrying, setRetrying] = useState<MessageLogItem | null>(null);

  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const download = async () => {
    try {
      await exportCsv.mutateAsync(filters);
      toast.success('Message log exported');
    } catch (err) {
      toast.error(isApiError(err) ? err.message : 'The export failed. Try again.');
    }
  };

  const columns: TableColumn<MessageLogItem>[] = [
    {
      id: 'reference',
      header: 'Message',
      cell: (m) => (
        <div>
          <b>{m.reference}</b>
          {m.isTest ? <small className="muted"> • Test</small> : null}
          <br />
          <small className="muted">{formatDateTime(m.queuedAt, timeZone)}</small>
        </div>
      ),
    },
    {
      id: 'subject',
      header: 'Subject',
      cell: (m) => (
        <div>
          {m.subject ?? '—'}
          <br />
          <small className="muted">{m.triggerName ?? m.templateKey}</small>
        </div>
      ),
    },
    { id: 'company', header: 'Company', cell: (m) => m.companyName ?? 'Platform' },
    {
      id: 'recipient',
      header: 'Recipient',
      cell: (m) => (
        <div>
          {m.recipientMasked}
          <br />
          <small className="muted">{CHANNEL_LABELS[m.channel] ?? m.channel}</small>
        </div>
      ),
    },
    { id: 'attempts', header: 'Attempts', cell: (m) => `${m.attempts}/${m.maxAttempts}${m.manualRetryCount ? ` • ${m.manualRetryCount} manual` : ''}` },
    {
      id: 'status',
      header: 'Status',
      cell: (m) => (
        <div>
          <StatusPill domain="message" value={messagePill(m.status)} />
          {m.lastError ? (
            <>
              <br />
              <small className="muted">{m.lastError}</small>
            </>
          ) : null}
        </div>
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (m) =>
        canManage && m.canRetry ? (
          <Button variant="link" icon={RotateCcw} onClick={() => setRetrying(m)} aria-label={`Retry ${m.reference}`}>
            Retry
          </Button>
        ) : null,
    },
  ];

  return (
    <Panel
      title="Message log"
      description="Email, SMS and app notifications sent by the platform. Recipients are masked."
      flush
      actions={
        <Button icon={Download} onClick={() => void download()} pending={exportCsv.isPending} pendingLabel="Exporting…">
          Export CSV
        </Button>
      }
    >
      <div className="row wrap" style={{ padding: '0 16px 12px' }} role="search" aria-label="Message log filters">
        <SearchInput placeholder="Search reference, subject or company" defaultValue={filters.q ?? ''} onDebouncedChange={(v: string) => setParam('q', v.trim() || undefined)} aria-label="Search messages" />
        <FilterSelect label="Status" value={filters.status ?? ''} onChange={(v) => setParam('status', v || undefined)} options={MESSAGE_STATUS_OPTIONS} />
        <FilterSelect label="Channel" value={filters.channel ?? ''} onChange={(v) => setParam('channel', v || undefined)} options={MESSAGE_CHANNEL_OPTIONS} />
        <FilterSelect
          label="Company"
          value={filters.companyId ?? ''}
          onChange={(v) => setParam('companyId', v || undefined)}
          options={[{ value: '', label: 'All companies' }, ...(options.data?.companies ?? [])]}
        />
        <FilterSelect label="Period" value={filters.period ?? ''} onChange={(v) => setParam('period', v || undefined)} options={MESSAGE_PERIOD_OPTIONS} />
        <Checkbox label="Include tests" checked={!!filters.includeTests} onChange={(ev) => setParam('includeTests', ev.target.checked ? 'true' : undefined)} />
      </div>
      {list.isError ? (
        <ErrorState error={list.error} thing="the message log" onRetry={() => void list.refetch()} retrying={list.isFetching} />
      ) : (
        <>
          <Table
            caption="Message log"
            columns={columns}
            rows={list.data?.items ?? []}
            getRowId={(m) => m.id}
            loading={list.isPending}
            empty={<EmptyState title="No messages match these filters." compact />}
          />
          {list.data && list.data.total > PAGE_SIZE ? (
            <Pagination page={filters.page ?? 1} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={(p) => setParam('page', p > 1 ? String(p) : undefined)} noun="messages" />
          ) : null}
        </>
      )}
      {retrying ? <RetryModal message={retrying} onClose={() => setRetrying(null)} timeZone={timeZone} /> : null}
    </Panel>
  );
}
