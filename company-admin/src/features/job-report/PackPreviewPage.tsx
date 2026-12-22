import { useParams } from 'react-router';
import { ArrowLeft, Boxes, Calculator, ChevronRight, CreditCard, Download, FileCheck, Home, Images, Lock, Users, FileText } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  formatDateTime,
  formatFileSize,
  Item,
  KeyValue,
  KeyValueList,
  Mark,
  NotFoundState,
  Panel,
  SkeletonText,
  useToast,
  type IconComponent,
} from '@solara/ui';
import { jobsListPath } from '../../lib/listReturn';
import { usePack, usePackDownload, type PackDetail } from './api';
import { PackStatusPill } from './labels';
import { PackSheet } from './PackSheet';

const SECTION_ICONS: Record<string, IconComponent> = {
  '01': Home,
  '02': Users,
  '03': Boxes,
  '04': Images,
  '05': FileCheck,
  '06': Calculator,
};

/** "SL-1048 / v2 / Exported on 17 Dec 2026 at 14:13 AEDT" in the job's time zone. */
export function packSubtitle(p: Pick<PackDetail, 'version' | 'status' | 'generatedAt' | 'requestedAt' | 'job'>): string {
  const when = p.generatedAt ?? p.requestedAt;
  const stamp = formatDateTime(when, p.job.timezone, { year: true, zone: true }).replace(' • ', ' at ');
  const verb = p.status === 'ready' || p.status === 'superseded' ? 'Exported on' : 'Requested on';
  return `${p.job.jobNumber} / v${p.version} / ${verb} ${stamp}`;
}

/**
 * C48 Final pack preview (company-admin-3; BRD p10, p12; T11): the frozen cover and report index of one
 * pack version, its download (signed, logged) and the superseded / locked / generating states.
 */
export default function PackPreviewPage() {
  const { jobId = '', packVersion = '' } = useParams();
  const version = /^\d+$/.test(packVersion) ? Number(packVersion) : NaN;
  const pack = usePack(jobId, version);
  const download = usePackDownload(jobId);
  const toast = useToast();
  const canDownload = useCan('reports.download');

  if (!Number.isInteger(version) || version < 1) return <NotFoundState backTo={`/jobs/${jobId}/report`} backLabel="Back to report" />;
  if (pack.isError && !pack.data) {
    if (isApiError(pack.error) && pack.error.status === 404) return <NotFoundState backTo={`/jobs/${jobId}/report`} backLabel="Back to report" />;
    return <ErrorState error={pack.error} thing="pack" onRetry={() => void pack.refetch()} retrying={pack.isFetching} />;
  }
  const p = pack.data;
  if (!p) return <SkeletonText lines={8} />;

  const onDownload = () =>
    download.mutate(p.version, {
      onSuccess: (link) => window.location.assign(link.url),
      onError: (err) => toast.error(isApiError(err) ? err.message : 'The download link could not be created.'),
    });

  return (
    <div className="stack gap-4">
      <div className="between">
        <div className="heading">
          <h2>Final pack preview</h2>
          <p>{packSubtitle(p)}</p>
        </div>
        <div className="row gap-2">
          <ButtonLink to={jobsListPath()} icon={ArrowLeft}>
            Back to jobs
          </ButtonLink>
          <ButtonLink to={`/jobs/${jobId}/report`}>Back to report</ButtonLink>
        </div>
      </div>

      {p.status === 'superseded' ? (
        <Alert tone="y" title="A newer version exists">
          {p.supersededReason ?? 'The job changed after this pack.'} This version stays available for download.
          {p.latestPackVersion && p.latestPackVersion !== p.version ? (
            <>
              {' '}
              <ButtonLink to={`/jobs/${jobId}/report/${p.latestPackVersion}`} variant="link">
                Open v{p.latestPackVersion}
              </ButtonLink>
            </>
          ) : null}
        </Alert>
      ) : null}
      {p.billing.state === 'locked' ? (
        <Alert tone="r" title="Export locked" icon={Lock}>
          The export fee for this version is not settled{p.billing.eventStatus ? ` (${p.billing.eventStatus.replace(/_/g, ' ')})` : ''}. Downloads stay locked until it is.
        </Alert>
      ) : null}
      {p.status === 'failed' ? (
        <Alert tone="r" title="Generation failed">
          {p.error ?? 'The pack could not be generated.'} Retry from the report tab; the same payment is used.
        </Alert>
      ) : null}
      {p.status === 'queued' || p.status === 'generating' ? (
        <Alert tone="b" title="Generating">
          Pack v{p.version} is being generated. This page refreshes automatically.
        </Alert>
      ) : null}

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)' }}>
        <Panel title={`Evidence pack • v${p.version}`} actions={<PackStatusPill status={p.status} />}>
          <div className="stack">
            {p.cover ? <PackSheet cover={p.cover} state="approved" coverUrl={p.coverUrl} /> : <p className="text-muted">The cover is recorded when the pack is generated.</p>}
            <small className="text-muted">Preview • Cover page only • The PDF contains every section listed in the report index</small>
          </div>
        </Panel>
        <div className="stack">
          <Panel title="Report index">
            {p.sections.length ? (
              p.sections.map((s) => (
                <Item key={s.no} to={s.target} leading={<Mark icon={SECTION_ICONS[s.no] ?? FileText} tone="g" />} title={`${s.no} • ${s.title}`} description={s.subtitle} trailing={<ChevronRight size={16} aria-hidden="true" />} />
              ))
            ) : (
              <p className="text-muted">The index is available once the pack is generated.</p>
            )}
          </Panel>
          <Panel dark>
            <div className="stack">
              <div className="eyebrow">Pack details</div>
              <KeyValueList>
                <KeyValue label="Job version" value={`v${p.jobVersion}${p.latestVersion !== p.jobVersion ? ` (latest v${p.latestVersion})` : ''}`} />
                {p.approvedBy ? <KeyValue label="Approved by" value={p.approvedBy} /> : null}
                {p.pageCount ? <KeyValue label="Pages" value={p.pageCount} /> : null}
                {p.byteSize ? <KeyValue label="Size" value={formatFileSize(p.byteSize)} /> : null}
                {p.sha256 ? <KeyValue label="SHA-256" value={<code title={p.sha256}>{p.sha256.slice(0, 16)}…</code>} /> : null}
                <KeyValue label="Downloads" value={p.downloadCount} />
              </KeyValueList>
              {p.billing.state === 'locked' && p.billing.checkoutPath ? (
                <ButtonLink to={p.billing.checkoutPath} variant="sun" icon={CreditCard}>
                  Review payment
                </ButtonLink>
              ) : canDownload && p.downloadable ? (
                <Button variant="sun" icon={Download} onClick={onDownload} pending={download.isPending} pendingLabel="Preparing download…">
                  Download pack
                </Button>
              ) : null}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
