import { useNavigate, useParams } from 'react-router';
import { ArrowRight, CircleCheck, CreditCard, Download, Eye, FileText, FileCheck, Images, RotateCcw, ShieldCheck, Signature, Users, Calculator } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  formatAud,
  formatDateTime,
  formatNumber,
  Item,
  KeyValue,
  KeyValueList,
  Mark,
  Panel,
  SkeletonText,
  useToast,
  type IconComponent,
} from '@solara/ui';
import {
  useApproveFromReport,
  useEnsureBillingEvent,
  useGeneratePack,
  useJobReport,
  usePackDownload,
  usePreview,
  useRetryPack,
  type JobReport,
  type PackSummary,
  type ReportContentItem,
} from './api';
import { amountText, ContentPill, exportEyebrow, feeFormula, PackStatusPill } from './labels';
import { PackSheet } from './PackSheet';

const CONTENT_ICONS: Record<ReportContentItem['key'], IconComponent> = {
  customer_site_team: Users,
  evidence_serials: Images,
  declarations: Signature,
  documents: FileCheck,
  estimate: Calculator,
};

/** Generation that runs longer than this gets a "taking longer" note (polling continues). */
export const SLOW_GENERATION_MS = 2 * 60_000;

function errorMessage(err: unknown, fallback: string): string {
  return isApiError(err) ? err.message : fallback;
}

/**
 * C19 Report and export (company-admin-2; UI-JW-10 draft state; BRD p10, p12): the pack cover (draft
 * watermark until approved), pack contents with readiness, and the export panel: approval, fee quote and
 * "Review payment" (billing checkout), generation progress, download, retry and previous exports.
 */
export default function ReportTab() {
  const { jobId = '' } = useParams();
  const report = useJobReport(jobId);
  const data = report.data;

  if (report.isError && !data) return <ErrorState error={report.error} thing="report" onRetry={() => void report.refetch()} retrying={report.isFetching} />;
  if (!data) return <SkeletonText lines={8} />;

  const draft = data.pack.state === 'draft';
  return (
    <div className="stack gap-4">
      <div className="between">
        <p className="text-muted">
          {data.job.jobNumber}
          {data.job.name ? ` / ${data.job.name}` : ''} / {data.job.jobType === 'PVB' ? 'PV + battery' : 'PV'}
        </p>
        <ButtonLink to={`/jobs/${jobId}/estimate`} icon={Calculator}>
          STC breakdown
        </ButtonLink>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)' }}>
        <CoverPanel jobId={jobId} data={data} />
        <div className="stack">
          <Panel title="Pack contents">
            {data.contents.map((c) => (
              <Item
                key={c.key}
                to={c.target}
                leading={<Mark icon={CONTENT_ICONS[c.key] ?? FileText} tone={c.state === 'ready' ? 'g' : c.state === 'missing' ? 'r' : c.state === 'pending' ? 'y' : 'n'} />}
                title={c.title}
                description={c.subtitle}
                trailing={<ContentPill state={c.state} />}
              />
            ))}
          </Panel>
          <ExportPanel jobId={jobId} data={data} />
        </div>
      </div>
      {draft ? null : <PreviousExports jobId={jobId} data={data} />}
    </div>
  );
}

function CoverPanel({ jobId, data }: { jobId: string; data: JobReport }) {
  const preview = usePreview(jobId);
  const toast = useToast();
  const canPreview = useCan(['reports.generate', 'reports.download', 'jobs.approve'], { mode: 'any' });
  const draft = data.pack.state === 'draft';
  const openPreview = () =>
    preview.mutate(undefined, {
      onSuccess: (link) => {
        window.open(link.url, '_blank', 'noopener');
      },
      onError: (err) => toast.error(errorMessage(err, 'The preview could not be created. Try again.')),
    });
  return (
    <Panel
      title={`Evidence pack • v${data.pack.revision}`}
      actions={
        canPreview ? (
          <Button icon={Eye} onClick={openPreview} pending={preview.isPending} pendingLabel="Preparing preview…">
            {draft ? 'Open draft preview' : 'Preview PDF'}
          </Button>
        ) : null
      }
    >
      <div className="stack">
        <PackSheet cover={data.pack.cover} state={data.pack.state} coverUrl={data.pack.coverUrl} watermark={draft} />
        <small className="text-muted">
          {draft
            ? `Draft preview • Version v${data.pack.revision} is not approved • Previews are watermarked DRAFT and never billed`
            : 'Preview • Cover page only • The full pack is generated from the approved records'}
        </small>
      </div>
    </Panel>
  );
}

function ExportPanel({ jobId, data }: { jobId: string; data: JobReport }) {
  const navigate = useNavigate();
  const toast = useToast();
  const canApprove = useCan('jobs.approve');
  const canCheckout = useCan('billing.checkout');
  const canGenerate = useCan('reports.generate');
  const canDownload = useCan('reports.download');
  const canBilling = useCan('billing.read');
  const approve = useApproveFromReport(jobId);
  const ensure = useEnsureBillingEvent(jobId);
  const generate = useGeneratePack(jobId);
  const retry = useRetryPack(jobId);
  const download = usePackDownload(jobId);
  const { fee, current, readiness, job } = data;
  const exportedBefore = data.exports.some((p) => p.status === 'ready' || p.status === 'superseded');

  if (data.pack.state === 'draft') {
    return (
      <Panel dark>
        <div className="stack">
          <div className="eyebrow">Approval required</div>
          <p>
            {readiness.canApprove
              ? `Version v${job.revision} passes every approval gate. Approve it to unlock the final export.`
              : `The final pack is available after version v${job.revision} is approved.`}
          </p>
          {readiness.openItemCount > 0 ? (
            <KeyValueList>
              {readiness.openItems.map((o) => (
                <KeyValue key={o.code} label={o.label} value={formatNumber(o.count)} />
              ))}
            </KeyValueList>
          ) : null}
          <KeyValueList>
            <KeyValue label="Fee quote" value="Available after approval" />
            <KeyValue label="Amount due" value="—" />
          </KeyValueList>
          {canCheckout ? (
            <>
              <Button variant="sun" icon={CreditCard} disabled aria-describedby="export-approval-reason">
                Review payment
              </Button>
              <small id="export-approval-reason">Approve the job before export.</small>
            </>
          ) : null}
          {readiness.canApprove && canApprove ? (
            <Button
              variant="sun"
              icon={ShieldCheck}
              pending={approve.isPending}
              pendingLabel="Approving…"
              onClick={() =>
                approve.mutate(job.rowVersion, {
                  onSuccess: () => toast.success(`Version v${job.revision} approved.`),
                  onError: (err) => toast.error(errorMessage(err, 'The job could not be approved.')),
                })
              }
            >
              Approve version v{job.revision}
            </Button>
          ) : (
            <ButtonLink to={`/jobs/${jobId}/audit`} iconAfter={ArrowRight}>
              Review open items
            </ButtonLink>
          )}
        </div>
      </Panel>
    );
  }

  const settled = fee.state === 'paid' || fee.state === 'covered' || fee.state === 'not_required';

  if (!settled) {
    const formula = feeFormula(fee);
    const reviewPayment = () =>
      ensure.mutate(undefined, {
        onSuccess: (gate) => {
          if (gate.checkoutPath) navigate(gate.checkoutPath);
          else toast.error(gate.blockers[0]?.message ?? 'Payment cannot start yet.');
        },
        onError: (err) => toast.error(errorMessage(err, 'Payment could not be prepared.')),
      });
    return (
      <Panel dark>
        <div className="stack">
          <div className="eyebrow">{exportEyebrow(fee, exportedBefore)}</div>
          {fee.estimateUnavailable ? (
            <Alert tone="y" title="Estimate unavailable">
              {fee.estimateMessage ?? 'No verified STC rule applies to this version.'} Charging is blocked until a verified estimate exists.
            </Alert>
          ) : (
            <KeyValueList>
              <KeyValue label="Fee quote" value={formula ?? 'Rate not configured'} />
              <KeyValue label="Amount due" value={amountText(fee.amountCents)} />
            </KeyValueList>
          )}
          {!fee.estimateUnavailable && fee.prepaidUnitsToUse > 0 ? (
            <small>
              {formatNumber(fee.prepaidUnitsToUse)} prepaid {fee.prepaidUnitsToUse === 1 ? 'unit' : 'units'} will be used ({formatNumber(fee.creditsAvailable)} available).
            </small>
          ) : null}
          {fee.failedPaymentId && fee.state === 'payment_required' ? (
            <Alert tone="r" title="Payment unsuccessful">
              The last payment attempt didn’t go through and nothing was charged.{' '}
              <ButtonLink to={`/billing/payments/${fee.failedPaymentId}`} variant="link">
                View details
              </ButtonLink>
            </Alert>
          ) : null}
          {fee.blockers
            .filter((b) => b.code !== 'estimate_unavailable')
            .map((b) => (
              <Alert key={b.code} tone="y">
                {b.message}
              </Alert>
            ))}
          {fee.state === 'pending_payment' && fee.pendingPaymentId ? (
            <ButtonLink to={`/billing/payments/${fee.pendingPaymentId}`} icon={CreditCard} variant="sun">
              View pending payment
            </ButtonLink>
          ) : canCheckout ? (
            <Button variant="sun" icon={CreditCard} onClick={reviewPayment} pending={ensure.isPending} pendingLabel="Preparing…" disabled={fee.state === 'blocked' || fee.estimateUnavailable}>
              {fee.failedPaymentId && fee.state === 'payment_required' ? 'Try again' : 'Review payment'}
            </Button>
          ) : (
            <small>Ask a team member with checkout access to pay the export fee.</small>
          )}
        </div>
      </Panel>
    );
  }

  // A restricted company keeps downloads of finished packs but cannot generate or retry one (BRD p5).
  const restricted = fee.blockers.some((b) => b.code === 'company_restricted');
  const restrictedNote = (
    <Alert tone="y" title="New packs are paused">
      Your subscription is restricted, so this pack can be generated after it is renewed. Your payment is recorded.
    </Alert>
  );

  const paymentLine = fee.payment ? (
    <KeyValue label={fee.state === 'covered' ? 'Covered by' : 'Paid'} value={`${fee.payment.reference} • ${formatAud(fee.payment.amountCents)}`} />
  ) : null;

  return (
    <Panel dark>
      <div className="stack">
        <div className="eyebrow">{fee.state === 'covered' ? 'Covered export' : fee.state === 'not_required' ? 'No charge for this version' : 'Paid export'}</div>
        <KeyValueList>
          {paymentLine}
          {current ? <KeyValue label="Pack" value={<PackStatusPill status={current.status} />} /> : null}
          {current?.generatedAt ? <KeyValue label="Generated" value={formatDateTime(current.generatedAt, job.timezone, { zone: true })} /> : null}
        </KeyValueList>
        {!current ? (
          restricted ? (
            restrictedNote
          ) : canGenerate ? (
            <Button
              variant="sun"
              icon={FileText}
              pending={generate.isPending}
              pendingLabel="Starting…"
              onClick={() => generate.mutate(fee.billingEventId, { onError: (err) => toast.error(errorMessage(err, 'Generation could not start.')) })}
            >
              Generate pack
            </Button>
          ) : (
            <small>The pack starts generating automatically after payment.</small>
          )
        ) : current.status === 'queued' || current.status === 'generating' ? (
          <p role="status">
            Generating pack v{current.version}. This page refreshes automatically.
            {Date.now() - new Date(current.requestedAt).getTime() > SLOW_GENERATION_MS ? ' This is taking longer than usual; you will be notified when it is ready.' : ''}
          </p>
        ) : current.status === 'failed' ? (
          <>
            <Alert tone="r" title="Generation failed">
              {current.error ?? 'The pack could not be generated.'} Your payment is recorded; retrying uses the same payment.
            </Alert>
            {restricted ? (
              restrictedNote
            ) : canGenerate || canDownload ? (
              <Button
                variant="sun"
                icon={RotateCcw}
                pending={retry.isPending}
                pendingLabel="Retrying…"
                onClick={() => retry.mutate(current.version, { onError: (err) => toast.error(errorMessage(err, 'Retry could not start.')) })}
              >
                Retry generation
              </Button>
            ) : null}
          </>
        ) : (
          <div className="row gap-2">
            {canDownload ? (
              <Button
                variant="sun"
                icon={Download}
                pending={download.isPending}
                pendingLabel="Preparing download…"
                onClick={() =>
                  download.mutate(current.version, {
                    onSuccess: (link) => window.location.assign(link.url),
                    onError: (err) => toast.error(errorMessage(err, 'The download link could not be created.')),
                  })
                }
              >
                Download pack
              </Button>
            ) : null}
            {canDownload ? (
              <ButtonLink to={`/jobs/${jobId}/report/${current.version}`} icon={CircleCheck}>
                Open final pack
              </ButtonLink>
            ) : null}
          </div>
        )}
        {fee.invoiceId && canBilling ? (
          <ButtonLink to={`/billing/invoices/${fee.invoiceId}`} variant="link" iconAfter={ArrowRight}>
            View receipt
          </ButtonLink>
        ) : null}
      </div>
    </Panel>
  );
}

function PreviousExports({ jobId, data }: { jobId: string; data: JobReport }) {
  const previous: PackSummary[] = data.exports.filter((p) => p.id !== data.current?.id);
  const superseded = data.exports.find((p) => p.status === 'superseded' && p.isLatest === false);
  if (!previous.length && !superseded) return null;
  return (
    <div className="stack gap-3">
      {superseded && !data.current ? (
        <Alert tone="y" title="Earlier pack superseded">
          Pack v{superseded.version} was generated before the job changed. It stays available for download; export version v{data.job.revision} to create a current pack.
        </Alert>
      ) : null}
      {previous.length ? (
        <Panel title="Previous exports">
          {previous.map((p) => (
            <Item
              key={p.id}
              to={`/jobs/${jobId}/report/${p.version}`}
              leading={<Mark icon={FileText} tone={p.status === 'ready' ? 'g' : 'n'} />}
              title={`Evidence pack v${p.version}`}
              description={p.generatedAt ? `Generated ${formatDateTime(p.generatedAt, data.job.timezone, { zone: true })}` : `Requested ${formatDateTime(p.requestedAt, data.job.timezone, { zone: true })}`}
              trailing={<PackStatusPill status={p.status} />}
            />
          ))}
        </Panel>
      ) : null}
    </div>
  );
}
