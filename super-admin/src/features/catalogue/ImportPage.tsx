import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { AlertCircle, ArrowRight, CloudUpload, Copy, Download, FileDown, History, Plus, Upload } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useApiClient, useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ConfirmDialog,
  DropZone,
  EmptyState,
  ErrorState,
  Kpi,
  NotFoundState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  Select,
  Table,
  formatDate,
  formatNumber,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { downloadTemplate, exportImportErrors, IMPORT_COLUMNS, useImport, useImportActions, useImportIssues, type ImportDetail, type ImportIssueItem, type ImportMappingRow } from './api';
import { ImportStatusPill } from './components';
import { FIELD_LABELS } from './labels';

const ISSUE_PAGE_SIZE = 25;
const OPEN_STATUSES = ['uploaded', 'validating', 'mapping_required', 'blocked', 'validated', 'failed'];

/** S10 Import equipment (`/catalogue/import`, `/catalogue/import/:importId`). */
export default function ImportPage() {
  const { importId: routeId } = useParams();
  const [params] = useSearchParams();
  const importId = routeId ?? params.get('importId') ?? undefined;
  const navigate = useNavigate();
  const client = useApiClient();
  const toast = useToast();
  const canManage = useCan('platform.catalogue.manage');
  const batch = useImport(importId);
  const actions = useImportActions();
  const [issuePage, setIssuePage] = useState(1);
  const issues = useImportIssues(batch.data && batch.data.totalRows > 0 && batch.data.status !== 'mapping_required' ? importId : undefined, issuePage, ISSUE_PAGE_SIZE);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [downloading, setDownloading] = useState<'template' | 'errors' | null>(null);
  const correctedInput = useRef<HTMLInputElement>(null);

  useEffect(() => setIssuePage(1), [importId]);

  const data = batch.data;
  const open = !!data && OPEN_STATUSES.includes(data.status);

  const upload = async (file: File, supersedes?: ImportDetail) => {
    try {
      const created = await actions.upload.mutateAsync({ file, supersedesImportId: supersedes?.id });
      if (created.status === 'failed') toast.error(`We couldn't read ${created.fileName}.`);
      else toast.success(`${created.fileName} checked as ${created.reference}`);
      navigate(supersedes && created.status === 'validated' ? `/catalogue/import/${created.id}/confirm` : `/catalogue/import/${created.id}`);
    } catch (error) {
      if (isApiError(error, 'DUPLICATE_SOURCE')) {
        const ref = String(error.details?.reference ?? '');
        const at = typeof error.details?.committedAt === 'string' ? formatDate(error.details.committedAt) : '';
        toast.error(`This file was already published as ${ref}${at ? ` on ${at}` : ''}.`);
        return;
      }
      toast.error(isApiError(error) ? (Object.values(error.fieldErrors)[0]?.[0] ?? error.message) : 'The upload failed. Try again.');
    }
  };

  const runDownload = async (kind: 'template' | 'errors') => {
    setDownloading(kind);
    try {
      if (kind === 'template') await downloadTemplate(client);
      else if (data) await exportImportErrors(client, data.id, data.reference);
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The download failed. Try again.');
    } finally {
      setDownloading(null);
    }
  };

  const issueColumns = useMemo<TableColumn<ImportIssueItem>[]>(
    () => [
      { id: 'row', header: 'Row', cell: (r) => formatNumber(r.rowNo) },
      { id: 'model', header: 'Model', cell: (r) => <b>{r.model}</b> },
      { id: 'column', header: 'Column', cell: (r) => (r.column ? <code>{r.column}</code> : '—') },
      {
        id: 'problem',
        header: 'Problem',
        cell: (r) => (
          <div className="flex flex-col gap-1">
            <Pill tone={r.severity === 'error' ? 'r' : 'y'} icon={AlertCircle}>
              {r.severity === 'error' ? 'Blocked' : 'Warning'}
            </Pill>
            <span>{r.problem}</span>
            {r.originalValue ? <small className="mut">Value: {r.originalValue}</small> : null}
          </div>
        ),
      },
      { id: 'correction', header: 'Correction', cell: (r) => r.correction },
    ],
    [],
  );

  if (importId && batch.isError) {
    if (isApiError(batch.error) && batch.error.status === 404) return <NotFoundState backTo="/catalogue/import" backLabel="Back to import" />;
    return (
      <Page>
        <PageHeading title="Import equipment" back={{ to: '/catalogue', label: 'Equipment catalogue' }} />
        <ErrorState error={batch.error} thing="this import" onRetry={() => void batch.refetch()} />
      </Page>
    );
  }

  const description = data
    ? data.status === 'failed'
      ? 'The file could not be read.'
      : `${formatNumber(data.totalRows)} ${data.totalRows === 1 ? 'row' : 'rows'} • ${formatNumber(data.productTypeCount)} product ${data.productTypeCount === 1 ? 'type' : 'types'} • ${data.columnsMatched ? 'columns matched' : `${data.unrecognisedColumns.length} columns to match`}`
    : 'UTF-8 CSV with the template columns';

  return (
    <Page>
      <PageHeading
        title="Import equipment"
        description="Upload a CSV file, resolve conflicts and confirm what will be published."
        back={{ to: '/catalogue', label: 'Equipment catalogue' }}
        actions={
          <Button icon={FileDown} onClick={() => void runDownload('template')} pending={downloading === 'template'}>
            CSV template
          </Button>
        }
      />

      {!canManage ? <Alert tone="n">You can view imports. Uploading and publishing need catalogue management access.</Alert> : null}

      {data && !open ? (
        <Alert
          tone={data.status === 'committed' ? 'g' : 'n'}
          title={data.reference}
          actions={
            data.supersededBy ? (
              <ButtonLink variant="link" to={`/catalogue/import/${data.supersededBy.id}`}>
                Open {data.supersededBy.reference}
              </ButtonLink>
            ) : data.status === 'committed' ? (
              <ButtonLink variant="link" to={`/catalogue/import/${data.id}/confirm`}>
                View publication
              </ButtonLink>
            ) : null
          }
        >
          <span className="inline-flex items-center gap-2">
            <ImportStatusPill status={data.status} />
            {data.status === 'superseded' ? 'A corrected file replaced this batch.' : data.status === 'cancelled' ? 'This batch was cancelled. The file is kept for audit.' : 'This batch was published.'}
          </span>
        </Alert>
      ) : null}

      <DropZone
        accept={['.csv', 'text/csv']}
        disabled={!canManage || actions.upload.isPending || (!!data && open)}
        onFiles={(files) => files[0] && void upload(files[0])}
        onReject={(rejections) => toast.error(rejections[0]?.message ?? 'Choose a CSV file.')}
        icon={CloudUpload}
        title={data ? data.fileName : 'Drop a CSV file here or browse'}
        description={actions.upload.isPending ? 'Checking the rows…' : description}
        label="Upload a catalogue CSV"
      />

      {data?.status === 'failed' ? (
        <Alert tone="r" title="We couldn't read this file" actions={canManage ? <Button variant="link" icon={Upload} onClick={() => correctedInput.current?.click()}>Upload another file</Button> : null}>
          {data.failureReason}
        </Alert>
      ) : null}

      {data?.status === 'mapping_required' ? <MappingPanel batch={data} canManage={canManage} /> : null}

      {data && data.status !== 'failed' && data.status !== 'mapping_required' ? (
        <>
          <div className="grid gap-[18px]" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <Kpi label="New products" value={formatNumber(data.counts.new)} caption="Ready to insert" icon={Plus} tone="g" />
            <Kpi label="Revisions" value={formatNumber(data.counts.revisions)} caption="Same listing ID" icon={History} tone="b" />
            <Kpi label="Unchanged" value={formatNumber(data.counts.unchanged)} caption="No action needed" icon={Copy} tone="n" />
            <Kpi label="Blocked" value={formatNumber(data.counts.blocked)} caption="Resolve before import" icon={AlertCircle} tone="r" />
          </div>
          <Panel
            title="Rows needing attention"
            flush
            actions={
              <Button icon={Download} onClick={() => void runDownload('errors')} pending={downloading === 'errors'} disabled={!issues.data?.total}>
                Export errors
              </Button>
            }
          >
            {issues.isError ? (
              <ErrorState error={issues.error} thing="the rows" onRetry={() => void issues.refetch()} />
            ) : (
              <>
                <Table
                  caption="Rows needing attention"
                  columns={issueColumns}
                  rows={issues.data?.items ?? []}
                  getRowId={(r, i) => `${r.rowNo}:${r.code}:${r.column ?? ''}:${i}`}
                  loading={issues.isPending}
                  empty={<EmptyState title="Every row passed" description="No row needs attention." compact />}
                />
                {issues.data && issues.data.total > ISSUE_PAGE_SIZE ? (
                  <Pagination page={issuePage} pageSize={ISSUE_PAGE_SIZE} total={issues.data.total} onPageChange={setIssuePage} noun="findings" />
                ) : null}
              </>
            )}
          </Panel>
        </>
      ) : null}

      {data && open && canManage ? (
        <div className="flex items-center justify-between">
          <Button onClick={() => setCancelOpen(true)}>Cancel</Button>
          {data.status === 'validated' ? (
            <ButtonLink variant="primary" iconAfter={ArrowRight} to={`/catalogue/import/${data.id}/confirm`}>
              Continue to confirmation
            </ButtonLink>
          ) : data.status === 'blocked' || data.status === 'failed' ? (
            <Button variant="primary" icon={Upload} pending={actions.upload.isPending} onClick={() => correctedInput.current?.click()}>
              Upload corrected CSV
            </Button>
          ) : null}
        </div>
      ) : null}

      <input
        ref={correctedInput}
        type="file"
        accept=".csv,text/csv"
        hidden
        aria-label="Corrected CSV"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file && data) void upload(file, data);
        }}
      />

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={data ? `Cancel ${data.reference}?` : 'Cancel import'}
        description="Nothing from this file is published. The file is kept for audit."
        confirmLabel="Cancel import"
        cancelLabel="Keep import"
        tone="danger"
        pending={actions.cancel.isPending}
        onConfirm={async () => {
          if (!data) return;
          await actions.cancel.mutateAsync({ id: data.id });
          toast.success(`${data.reference} cancelled`);
          setCancelOpen(false);
          navigate('/catalogue');
        }}
      />
    </Page>
  );
}

/** S10 "Match the columns": every file column maps to a catalogue field or Ignore. */
function MappingPanel({ batch, canManage }: { batch: ImportDetail; canManage: boolean }) {
  const { applyMapping } = useImportActions();
  const toast = useToast();
  const [columns, setColumns] = useState<Record<string, string>>(() => Object.fromEntries(batch.mapping.map((m) => [m.header, m.field ?? ''])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    setColumns(Object.fromEntries(batch.mapping.map((m) => [m.header, m.field ?? ''])));
    setErrors({});
  }, [batch.id, batch.rowVersion, batch.mapping]);

  const options = [{ value: 'ignore', label: 'Ignore' }, ...IMPORT_COLUMNS.map((c) => ({ value: c, label: `${FIELD_LABELS[c] ?? c} (${c})` }))];
  const tableColumns: TableColumn<ImportMappingRow>[] = [
    { id: 'header', header: 'File column', cell: (r) => <b>{r.header}</b> },
    { id: 'sample', header: 'Sample value', cell: (r) => r.sample ?? '—' },
    {
      id: 'field',
      header: 'Catalogue field',
      cell: (r) => (
        <div>
          <Select
            aria-label={`Catalogue field for ${r.header}`}
            placeholder="Choose a field"
            options={options}
            value={columns[r.header] ?? ''}
            disabled={!canManage}
            aria-invalid={errors[r.header] ? true : undefined}
            onChange={(e) => setColumns((c) => ({ ...c, [r.header]: e.target.value }))}
          />
          {errors[r.header] ? <small style={{ color: 'var(--red)' }}>{errors[r.header]}</small> : null}
        </div>
      ),
    },
  ];

  const apply = async () => {
    const missing = Object.entries(columns).filter(([, v]) => !v);
    if (missing.length) {
      setErrors(Object.fromEntries(missing.map(([h]) => [h, 'Choose a catalogue field or Ignore.'])));
      return;
    }
    try {
      const saved = await applyMapping.mutateAsync({ id: batch.id, columns, rowVersion: batch.rowVersion });
      toast.success(`Columns matched: ${formatNumber(saved.counts.blocked)} blocked ${saved.counts.blocked === 1 ? 'row' : 'rows'}`);
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        setErrors(Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k.replace(/^columns\./, ''), v[0]])));
        return;
      }
      toast.error(isApiError(error) ? error.message : 'The mapping could not be applied. Try again.');
    }
  };

  return (
    <Panel
      title="Match the columns"
      flush
      actions={
        canManage ? (
          <Button variant="primary" onClick={() => void apply()} pending={applyMapping.isPending}>
            Apply mapping
          </Button>
        ) : null
      }
    >
      <div style={{ padding: '0 18px' }}>
        <Alert tone="y" title="Match the columns">
          {batch.unrecognisedColumns.length} {batch.unrecognisedColumns.length === 1 ? "column wasn't" : "columns weren't"} recognised.{' '}
          <Link to="/catalogue/import">Start again</Link> with the CSV template if the file is not a catalogue export.
        </Alert>
      </div>
      <Table caption="Column mapping" columns={tableColumns} rows={batch.mapping} getRowId={(r) => r.header} />
    </Panel>
  );
}
