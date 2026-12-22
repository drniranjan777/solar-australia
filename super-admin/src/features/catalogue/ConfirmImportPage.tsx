import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight, CircleCheck, KeyRound, OctagonAlert, RefreshCw } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  KeyValue,
  KeyValueList,
  NotFoundState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Progress,
  SkeletonText,
  Table,
  formatDate,
  formatNumber,
  formatTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { newIdempotencyKey, useImport, useImportActions, useImportChanges, type ImportChangeItem } from './api';
import { ImportStatusPill } from './components';

const PAGE_SIZE = 20;

function plural(n: number, one: string, many: string) {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}

/** S24 Confirm import (`/catalogue/import/:importId/confirm`). */
export default function ConfirmImportPage() {
  const { importId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const canManage = useCan('platform.catalogue.manage');
  const batch = useImport(importId);
  const [page, setPage] = useState(1);
  const changes = useImportChanges(importId, page, PAGE_SIZE);
  const { commit, revalidate } = useImportActions();
  const [staleError, setStaleError] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());

  const columns = useMemo<TableColumn<ImportChangeItem>[]>(
    () => [
      { id: 'product', header: 'Product', cell: (c) => <b>{c.productLabel}</b> },
      { id: 'column', header: 'Column', cell: (c) => c.columnLabel },
      { id: 'previous', header: 'Previous', cell: (c) => c.previousValue ?? '—' },
      { id: 'new', header: 'New', cell: (c) => c.newValue ?? '—' },
    ],
    [],
  );

  if (batch.isError) {
    if (isApiError(batch.error) && batch.error.status === 404) return <NotFoundState backTo="/catalogue" backLabel="Back to catalogue" />;
    return (
      <Page>
        <PageHeading title="Confirm import" back={{ to: '/catalogue', label: 'Equipment catalogue' }} />
        <ErrorState error={batch.error} thing="this import" onRetry={() => void batch.refetch()} />
      </Page>
    );
  }
  const data = batch.data;
  const stale = staleError || !!data?.stale;
  const checking = data?.status === 'uploaded' || data?.status === 'validating';
  const published = data?.status === 'committed';
  const licenceMissing = !!data && data.licence.required && !data.licence.active;
  const canPublish = canManage && data?.status === 'validated' && !stale && !data.duplicateOf && !licenceMissing;

  const publish = async () => {
    if (!data) return;
    setCommitError(null);
    try {
      const result = await commit.mutateAsync({ id: data.id, rowVersion: data.rowVersion, idempotencyKey: idempotencyKey.current });
      toast.success(`${result.reference} published: ${plural(result.newProducts, 'new product', 'new products')} and ${plural(result.revisions, 'revision', 'revisions')}.`);
      navigate('/catalogue');
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error, 'IMPORT_STALE')) {
        setStaleError(true);
        return;
      }
      idempotencyKey.current = newIdempotencyKey();
      if (isApiError(error, 'STALE_VERSION')) {
        void batch.refetch();
        setCommitError('This batch changed after you opened it. Check it again before publishing.');
        return;
      }
      setCommitError(isApiError(error) ? error.message : 'The batch could not be published. Try again.');
    }
  };

  const validateAgain = async () => {
    if (!data) return;
    try {
      const fresh = await revalidate.mutateAsync({ id: data.id, rowVersion: data.rowVersion });
      setStaleError(false);
      idempotencyKey.current = newIdempotencyKey();
      if (fresh.status === 'blocked') toast.error(`${plural(fresh.counts.blocked, 'row is', 'rows are')} now blocked. Review them before publishing.`);
      else toast.success('Checked again against the current catalogue.');
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The batch could not be checked. Try again.');
    }
  };

  return (
    <Page>
      <PageHeading
        title="Confirm import"
        description={data ? (data.supersedes ? 'The corrected file has passed validation.' : 'The file has passed validation.') : undefined}
        back={{ to: data ? `/catalogue/import/${data.id}` : '/catalogue/import', label: 'Import equipment' }}
      />
      {!data ? (
        <Panel>
          <SkeletonText lines={6} />
        </Panel>
      ) : (
        <>
          {checking ? (
            <Alert tone="b" title={`Checking ${plural(data.totalRows, 'row', 'rows')}…`}>
              <Progress value={0} max={Math.max(1, data.totalRows)} label="Checking rows" valueText="Checking" />
            </Alert>
          ) : null}
          {data.status === 'blocked' ? (
            <Alert
              tone="r"
              icon={OctagonAlert}
              title={`${plural(data.counts.blocked, 'row', 'rows')} blocked`}
              actions={
                <ButtonLink variant="link" to={`/catalogue/import/${data.id}`}>
                  Review rows
                </ButtonLink>
              }
            >
              Resolve them before publishing.
            </Alert>
          ) : null}
          {data.duplicateOf && !published ? (
            <Alert tone="r" title="File already published">
              This file was published as {data.duplicateOf.reference}
              {data.duplicateOf.committedAt ? ` on ${formatDate(data.duplicateOf.committedAt, { timeZone })}` : ''}.
            </Alert>
          ) : null}
          {published ? (
            <Alert
              tone="n"
              icon={CircleCheck}
              title="Published"
              actions={
                <ButtonLink variant="link" to="/catalogue">
                  Back to catalogue
                </ButtonLink>
              }
            >
              Published by {data.committedBy?.name ?? 'an administrator'} at {formatTime(data.committedAt, timeZone, { zone: true })} on {formatDate(data.committedAt, { timeZone })}.
            </Alert>
          ) : null}
          {stale && !published ? (
            <Alert
              tone="y"
              title="The catalogue changed after this file was checked"
              actions={
                canManage ? (
                  <Button icon={RefreshCw} pending={revalidate.isPending} onClick={() => void validateAgain()}>
                    Validate again
                  </Button>
                ) : null
              }
            >
              Validate it again before publishing.
            </Alert>
          ) : null}
          {licenceMissing && !published ? (
            <Alert tone="r" icon={KeyRound} title="Product data licence required">
              This batch publishes live product data. Record an active product data licence with update rights first, or import Demo only data.
            </Alert>
          ) : null}
          {commitError ? <Alert tone="r">{commitError}</Alert> : null}
          {data.status === 'cancelled' || data.status === 'superseded' || data.status === 'failed' || data.status === 'mapping_required' ? (
            <Alert tone="n" actions={<ButtonLink variant="link" to={`/catalogue/import/${data.id}`}>Open the import</ButtonLink>}>
              <span className="inline-flex items-center gap-2">
                <ImportStatusPill status={data.status} /> This batch cannot be published.
              </span>
            </Alert>
          ) : null}

          <div className="grid gap-[18px]" style={{ gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)' }}>
            <Panel title={`Batch ${data.reference}`} flush>
              <div style={{ padding: '0 18px' }}>
                <Alert tone={data.counts.blocked ? 'r' : 'g'} icon={data.counts.blocked ? OctagonAlert : CircleCheck} title={`${plural(data.totalRows, 'row', 'rows')} checked`}>
                  {plural(data.counts.new, 'new product', 'new products')}, {plural(data.counts.revisions, 'revision', 'revisions')} and {plural(data.counts.unchanged, 'unchanged row', 'unchanged rows')}.
                </Alert>
              </div>
              {changes.isError ? (
                <ErrorState error={changes.error} thing="the changes" onRetry={() => void changes.refetch()} />
              ) : (
                <>
                  <Table
                    caption="Changes to publish"
                    columns={columns}
                    rows={changes.data?.items ?? []}
                    getRowId={(c) => c.id}
                    loading={changes.isPending}
                    empty={<EmptyState title="No changes" description="Every row matches the catalogue." compact />}
                  />
                  {changes.data && changes.data.total > 0 ? (
                    <Pagination page={page} pageSize={PAGE_SIZE} total={changes.data.total} onPageChange={setPage} noun="changes" />
                  ) : null}
                </>
              )}
              <div className="flex items-center justify-between" style={{ padding: 18 }}>
                <ButtonLink to={`/catalogue/import/${data.id}`} icon={ArrowLeft}>
                  Go back
                </ButtonLink>
                {canManage && !published ? (
                  <Button variant="primary" iconAfter={ArrowRight} disabled={!canPublish} pending={commit.isPending} onClick={() => void publish()}>
                    Publish batch
                  </Button>
                ) : null}
              </div>
            </Panel>
            <Panel title="Publication">
              <KeyValueList>
                <KeyValue label="Status" value={<ImportStatusPill status={data.status} />} />
                <KeyValue label="Blocked rows" value={formatNumber(data.counts.blocked)} />
                <KeyValue label="Imported by" value={data.uploadedBy?.name ?? '—'} />
                <KeyValue label="File" value={data.fileName} />
                <KeyValue label="Scope" value="All companies" />
                <KeyValue label="Prior jobs" value="Preserve snapshot" />
                <KeyValue
                  label="Data licence"
                  value={data.licence.required ? (data.licence.active ? (data.licence.sourceName ?? 'Active') : 'Not active') : 'Not needed (demo data)'}
                />
              </KeyValueList>
            </Panel>
          </div>
        </>
      )}
    </Page>
  );
}
