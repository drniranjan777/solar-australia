import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowRight, Info, Upload } from 'lucide-react';
import { useMe } from '@solara/api-client/react';
import {
  Alert,
  ButtonLink,
  DropZone,
  ErrorState,
  formatDateTime,
  formatFileSize,
  Panel,
  Progress,
  StatusPill,
  Table,
  Tabs,
  type TableColumn,
} from '@solara/ui';
import { useJobDocuments, type DocumentListGroup, type JobDocumentRow } from './api';
import { describeTypes, GROUP_LABELS, LIST_TABS, stateAdjective } from './labels';
import { useDocumentUpload } from './useUpload';

const GROUPS: readonly DocumentListGroup[] = ['all', 'coes', 'stc_form', 'other'];

/**
 * C17 Job documents (company-admin-2; BRD p10, p13; DOC-01, DOC-02): files and versions with default and
 * review state, group sub-tabs, the required-COES alert and a drop zone for supporting documents.
 */
export default function JobDocumentsTab() {
  const { jobId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const me = useMe();
  const groupParam = params.get('group') as DocumentListGroup | null;
  const group: DocumentListGroup = groupParam && GROUPS.includes(groupParam) ? groupParam : 'all';
  const highlight = params.get('highlight');
  const list = useJobDocuments(jobId, group);
  const data = list.data;
  const upload = useDocumentUpload(jobId, data?.upload ?? { maxBytes: 0, allowedMimeTypes: [] });
  const tz = data?.job.siteTimezone ?? me.timezone;

  if (list.isError && !data) return <ErrorState error={list.error} thing="documents" onRetry={() => void list.refetch()} retrying={list.isFetching} />;

  const coes = data?.requirements.find((r) => r.group === 'coes');
  const defaultCoes = coes?.defaultDocumentId ?? null;
  const adjective = stateAdjective(data?.job.siteState ?? null);

  const columns: TableColumn<JobDocumentRow>[] = [
    {
      id: 'document',
      header: 'Document',
      cell: (r) => (
        <span className="stack gap-0">
          <b>{r.fileName}</b>
          <span className="text-caption text-muted">
            {r.versionLabel} • {formatFileSize(r.sizeBytes)}
          </span>
        </span>
      ),
    },
    { id: 'group', header: 'Group', cell: (r) => r.groupLabel },
    { id: 'uploadedBy', header: 'Uploaded by', cell: (r) => r.uploadedBy.name ?? '—' },
    { id: 'created', header: 'Created', cell: (r) => formatDateTime(r.uploadedAt, tz) },
    { id: 'default', header: 'Default', cell: (r) => (r.isDefault ? 'Yes' : 'No') },
    { id: 'review', header: 'Review', cell: (r) => <StatusPill domain="document" value={r.displayState} /> },
  ];

  const onFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    const result = await upload.start({ file, group: 'other' });
    if (result) navigate(`/jobs/${jobId}/documents/${result.document.id}`);
  };

  const blocked = data && !data.upload.allowed;

  return (
    <div className="stack gap-4">
      {coes?.required && coes.state === 'missing' ? (
        <Alert tone="r" title="COES required">
          Upload the issued certificate before approval.
        </Alert>
      ) : null}
      <Panel
        title="Files and versions"
        actions={
          <span className="row gap-2">
            {defaultCoes ? (
              <ButtonLink to={`/jobs/${jobId}/documents/${defaultCoes}`} variant="link" icon={ArrowRight}>
                Review certificate
              </ButtonLink>
            ) : null}
            {data?.upload.allowed ? (
              <ButtonLink to={`/jobs/${jobId}/documents/new?group=coes`} variant="primary" icon={Upload}>
                Upload certificate
              </ButtonLink>
            ) : null}
          </span>
        }
      >
        <Tabs
          label="Document groups"
          value={group}
          onChange={(id) => {
            const next = new URLSearchParams(params);
            if (id === 'all') next.delete('group');
            else next.set('group', id);
            next.delete('highlight');
            setParams(next, { replace: true });
          }}
          items={LIST_TABS.map((t) => ({ id: t.id, label: t.label, count: data ? data.counts[t.id] : undefined }))}
        >
          <Table
            caption="Files and versions"
            columns={columns}
            rows={data?.items ?? []}
            getRowId={(r) => r.id}
            getRowHref={(r) => `/jobs/${jobId}/documents/${r.id}`}
            rowClassName={(r) => (r.id === highlight ? 'highlight' : undefined)}
            loading={list.isPending}
            empty={group === 'all' ? 'No documents yet.' : `No ${GROUP_LABELS[group as Exclude<DocumentListGroup, 'all'>]} files yet.`}
          />
        </Tabs>
      </Panel>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Add a supporting document" headingLevel={2}>
          {blocked ? (
            <Alert tone="n">{data.upload.reason}</Alert>
          ) : (
            <div className="stack gap-2">
              <DropZone
                accept={data?.upload.allowedMimeTypes ?? []}
                maxSize={data?.upload.maxBytes || undefined}
                disabled={!data || upload.pending}
                onFiles={(files) => void onFiles(files)}
                onReject={(r) => upload.setError(r[0]?.reason === 'size' ? `Files must be ${formatFileSize(data?.upload.maxBytes ?? 0)} or smaller.` : `Upload a ${describeTypes(data?.upload.allowedMimeTypes ?? [])} file.`)}
                title="Add a supporting document"
                description={`${describeTypes(data?.upload.allowedMimeTypes ?? [])} • Original field photos must use the mobile camera`}
                label="Upload a supporting document"
              />
              {upload.progress ? (
                <Progress label="Upload progress" value={upload.progress.sent} max={Math.max(upload.progress.total, 1)} valueText={`${formatFileSize(upload.progress.sent)} of ${formatFileSize(upload.progress.total)}`} />
              ) : null}
              {upload.error ? (
                <Alert tone="r">{upload.error}</Alert>
              ) : null}
            </div>
          )}
        </Panel>
        <Alert tone="b" icon={Info} title="External safety documentation">
          {`Upload the issued ${adjective ? `${adjective} ` : ''}Certificate of Electrical Safety. The platform records and reviews documents only.`}
        </Alert>
      </div>
    </div>
  );
}
