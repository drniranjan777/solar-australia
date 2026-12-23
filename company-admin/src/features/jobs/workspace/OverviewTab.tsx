import { lazy, Suspense, useState } from 'react';
import { useParams } from 'react-router';
import { useRouteExists } from './useRouteExists';
import { CircleAlert, Save } from 'lucide-react';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  formatAuMobile,
  formatDateTime,
  formatNumber,
  KeyValue,
  KeyValueList,
  Panel,
  Progress,
  Select,
  Skeleton,
  SkeletonText,
  StatusPill,
  TextInput,
  useToast,
} from '@solara/ui';
import { useJob, useJobOverview, useSetExternalStatus, useStatusHistory, type JobOverview, type JobView } from '../api';
import { useJobSignatures } from '../../signatures/api';
import { CELL_LABELS } from '../../signatures/labels';
import { GRID_LABELS, capacity } from '../labels';
import { saveProblem } from '../wizard/saveErrors';

const PinMap = lazy(() => import('../../maps/PinMap'));

const ESTIMATE_TEXT: Record<string, string> = {
  none: 'Not calculated yet',
  current: 'Current',
  invalidated: 'Needs recalculating after a change',
  failed: 'Calculation failed',
  unavailable: 'Not available',
};

/** C09 Job overview (`/jobs/:jobId`): blockers, customer, site, requirements, system, estimate, external status and status history. */
export default function OverviewTab() {
  const { jobId = '' } = useParams();
  const job = useJob(jobId);
  const overview = useJobOverview(jobId);
  const history = useStatusHistory(jobId);
  const me = useMe();
  const exists = useRouteExists();
  const canEstimate = useCan('estimates.read');
  const canSignatures = useCan('signatures.read');

  if (overview.isError) return <ErrorState error={overview.error} thing="job overview" onRetry={() => void overview.refetch()} retrying={overview.isFetching} />;
  if (overview.isPending || !job.data) return <SkeletonText lines={12} />;
  const o = overview.data;
  const j = job.data;
  const pin = o.site?.latitude !== null && o.site?.latitude !== undefined && o.site.longitude !== null ? { latitude: o.site.latitude, longitude: o.site.longitude } : null;

  return (
    <div className="stack">
      {o.blockers.length ? (
        <Panel title="Needs attention">
          <ul className="stack gap-2">
            {o.blockers.map((b) => (
              <li key={`${b.type}-${b.title}`}>
                <Alert tone={b.severity === 'warning' ? 'y' : 'r'} icon={CircleAlert} title={b.title} actions={exists(b.targetRoute) ? <ButtonLink to={b.targetRoute}>Open</ButtonLink> : undefined}>
                  {b.message}
                </Alert>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Panel title="Customer" actions={j.allowedActions.viewCustomer?.allowed && j.customer ? <ButtonLink to={`/customers/${j.customer.id}`}>View customer</ButtonLink> : null}>
          {o.customer ? (
            <KeyValueList>
              <KeyValue label="Name" value={o.customer.displayName ?? 'Unnamed customer'} />
              {o.customer.contactDetailsVisible ? (
                <>
                  <KeyValue label="Mobile" value={o.customer.mobile ? formatAuMobile(o.customer.mobile) : (o.customer.mobileMissingReason ?? 'Not provided')} />
                  <KeyValue label="Email" value={o.customer.email ?? o.customer.emailMissingReason ?? 'Not provided'} />
                </>
              ) : (
                <KeyValue label="Contact" value="Hidden for your role" />
              )}
              <KeyValue label="Reference" value={o.reference ?? 'None'} />
            </KeyValueList>
          ) : (
            <p className="text-muted">No customer yet.</p>
          )}
        </Panel>
        <Panel title="Site" actions={o.site ? <StatusPill domain="pin" value={o.site.pinStatus} params={{ version: o.site.pinVersion }} /> : null}>
          {o.site ? (
            <div className="stack">
              <KeyValueList>
                <KeyValue label="Address" value={o.site.formattedAddress ?? 'Address incomplete'} />
                <KeyValue label="Grid" value={o.gridConnection ? (GRID_LABELS[o.gridConnection] ?? o.gridConnection) : 'Not set'} />
                <KeyValue label="NMI" value={o.nmi ?? 'Not provided'} />
              </KeyValueList>
              {pin ? (
                <Suspense fallback={<Skeleton height={180} />}>
                  <PinMap address={null} pin={pin} readOnly height={180} label={`Map showing the roof pin at ${o.site.formattedAddress ?? 'the site'}`} />
                </Suspense>
              ) : null}
            </div>
          ) : (
            <p className="text-muted">No site yet.</p>
          )}
        </Panel>
        <Panel title="Requirements">
          {o.requirements.totalGroups ? (
            <div className="stack">
              <Progress value={o.requirements.completedGroups} max={o.requirements.totalGroups} label={`${o.requirements.completedGroups} of ${o.requirements.totalGroups} groups complete`} />
              <p>
                {o.requirements.completedGroups} of {o.requirements.totalGroups} requirement groups complete
              </p>
            </div>
          ) : (
            <p className="text-muted">Requirements are created when the job is assigned.</p>
          )}
        </Panel>
        <Panel title="System">
          <KeyValueList>
            <KeyValue label="Solar" value={capacity(o.system.solarKwDc, o.system.panelCount, 'kW DC') ?? 'No panels'} />
            <KeyValue label="Inverter" value={capacity(o.system.inverterKwAc, o.system.inverterCount, 'kW AC') ?? 'No inverter'} />
            <KeyValue label="DC to AC ratio" value={o.system.dcAcRatio ?? 'Not available'} />
            {o.system.batteryModuleCount > 0 ? <KeyValue label="Battery (usable)" value={capacity(o.system.storageUsableKwh, o.system.batteryModuleCount, 'kWh')} /> : null}
          </KeyValueList>
        </Panel>
        <Panel
          title="STC estimate"
          actions={canEstimate && exists(`/jobs/${jobId}/estimate`) ? <ButtonLink to={`/jobs/${jobId}/estimate`}>Open estimate</ButtonLink> : null}
        >
          <KeyValueList>
            <KeyValue label="Status" value={ESTIMATE_TEXT[o.estimate.status] ?? o.estimate.status} />
            <KeyValue label="Certificates" value={o.estimate.totalQuantity !== null ? formatNumber(o.estimate.totalQuantity) : 'Not available'} />
            <KeyValue label="Components" value={o.estimate.componentsLabel} />
          </KeyValueList>
          {o.estimate.reason ? <p className="mt-2 text-caption text-muted">{o.estimate.reason}</p> : null}
        </Panel>
        {canSignatures && exists(`/jobs/${jobId}/signatures`) ? <SignaturesSummaryPanel jobId={jobId} /> : null}
        <ExternalStatusPanel job={j} overview={o} />
      </div>
      <Panel title="Status history">
        {history.isError ? (
          <ErrorState error={history.error} thing="status history" onRetry={() => void history.refetch()} />
        ) : history.isPending ? (
          <SkeletonText lines={4} />
        ) : (
          <ol className="stack gap-2">
            {history.data.items.map((h, i) => (
              <li key={`${h.createdAt}-${i}`} className="between flex-wrap gap-2 border-b border-border pb-2">
                <span className="row gap-2">
                  <StatusPill domain="job" value={h.toStatus} />
                  <span>
                    {h.fromStatus ? 'Changed' : 'Created'}
                    {h.actorName ? ` by ${h.actorName}` : ''}
                    {h.reason ? ` • ${h.reason}` : ''}
                  </span>
                </span>
                <span className="text-caption text-muted">
                  {formatDateTime(h.createdAt, me.timezone)} • revision {h.revision}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

function ExternalStatusPanel({ job, overview }: { job: JobView; overview: JobOverview }) {
  const me = useMe();
  const toast = useToast();
  const set = useSetExternalStatus(job.id);
  const [status, setStatus] = useState(overview.externalStatus?.code ?? '');
  const [reference, setReference] = useState(overview.externalStatus?.reference ?? '');
  const [error, setError] = useState<string | null>(null);
  const allowed = job.allowedActions.setExternalStatus;
  const changed = status !== (overview.externalStatus?.code ?? '') || reference !== (overview.externalStatus?.reference ?? '');

  const save = async () => {
    setError(null);
    try {
      await set.mutateAsync({ expectedVersion: job.version, status: status || null, externalReference: reference.trim() || null });
      toast.success('External status updated.');
    } catch (e) {
      const p = saveProblem(e);
      setError(Object.values(p.fieldErrors)[0]?.[0] ?? p.message);
    }
  };

  return (
    <Panel title="External status" description="The registry’s status, recorded apart from the job status.">
      {allowed?.allowed ? (
        <div className="stack">
          {error ? <Alert tone="r">{error}</Alert> : null}
          <Field label="Status" htmlFor="ext-status">
            <Select id="ext-status" value={status} placeholder="Not recorded" options={overview.externalStatusOptions.map((o) => ({ value: o.code, label: o.label }))} onChange={(e) => setStatus(e.target.value)} />
          </Field>
          <Field label="Registry reference" htmlFor="ext-ref" optional>
            <TextInput id="ext-ref" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <div>
            <Button icon={Save} onClick={() => void save()} pending={set.isPending} pendingLabel="Saving…" disabled={!changed}>
              Save status
            </Button>
          </div>
        </div>
      ) : (
        <KeyValueList>
          <KeyValue label="Status" value={overview.externalStatus?.label ?? 'Not recorded'} />
          {overview.externalStatus?.reference ? <KeyValue label="Reference" value={overview.externalStatus.reference} /> : null}
        </KeyValueList>
      )}
      {overview.externalStatus?.updatedAt ? <p className="mt-2 text-caption text-muted">Updated {formatDateTime(overview.externalStatus.updatedAt, me.timezone)}</p> : null}
      {!allowed?.allowed && allowed?.reason && job.status === 'draft' ? <p className="mt-2 text-caption text-muted">{allowed.reason}</p> : null}
    </Panel>
  );
}

/** C09 signatures summary (BRD p03-28): who has signed the current declarations, from GET /jobs/:jobId/signatures. */
function SignaturesSummaryPanel({ jobId }: { jobId: string }) {
  const sigs = useJobSignatures(jobId);
  const d = sigs.data;
  return (
    <Panel title="Signatures" actions={<ButtonLink to={`/jobs/${jobId}/signatures`}>Open signatures</ButtonLink>}>
      {sigs.isError ? (
        <ErrorState error={sigs.error} thing="signatures" onRetry={() => void sigs.refetch()} retrying={sigs.isFetching} />
      ) : !d ? (
        <SkeletonText lines={3} />
      ) : !d.active ? (
        <p className="text-muted">{d.inactiveReason ?? 'Signatures are collected once the job is assigned.'}</p>
      ) : (
        <div className="stack gap-2">
          <KeyValueList>
            {d.cards.map((c) => (
              <KeyValue key={`${c.role}:${c.requestId ?? ''}`} label={c.signerName ? `${c.roleLabel} • ${c.signerName}` : c.roleLabel} value={!c.wordingConfigured ? 'Wording not configured' : (CELL_LABELS[c.displayStatus] ?? c.displayStatus)} />
            ))}
          </KeyValueList>
          <p className="text-caption text-muted">{d.allSigned ? 'All declarations are signed for this revision.' : d.waitingFor.length ? `Waiting for: ${d.waitingFor.join(', ')}.` : 'Waiting for the customer.'}</p>
        </div>
      )}
    </Panel>
  );
}
