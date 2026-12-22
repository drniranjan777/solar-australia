import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { AlertTriangle, ArrowLeft, ArrowRight, Boxes, CircleCheck, Clock3, Copy, FileText, Lock, MapPin, Pencil, Users, type LucideIcon } from 'lucide-react';
import { isApiError, newIdempotencyKey } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  ErrorState,
  formatLongDate,
  KeyValue,
  KeyValueList,
  Mark,
  Panel,
  SkeletonText,
  StatusPill,
  Table,
  useToast,
  type Tone,
} from '@solara/ui';
import { useJobEquipment } from '../jobs/api';
import { useWizard } from '../jobs';
import { JOB_TYPE_LABELS } from '../jobs/labels';
import { saveProblem } from '../jobs/wizard/saveErrors';
import { useAssignJob, useAssignmentPlan, type DispatchCheck, type DispatchCheckState } from './api';

const CHECK_ICONS: Record<DispatchCheck['key'], LucideIcon> = {
  site: MapPin,
  equipment: Boxes,
  team: Users,
  details: FileText,
  duplicates: Copy,
  subscription: Lock,
  template: FileText,
  before_approval: Clock3,
};
const STATE_TONES: Record<DispatchCheckState, Tone> = { ready: 'g', required: 'r', review: 'y', later: 'n' };

/** C08 Review and assign (`/jobs/:jobId/edit/review`): summary, dispatch checks and "Assign job". */
export default function DispatchStep() {
  const wizard = useWizard();
  const job = wizard.job!;
  const plan = useAssignmentPlan(job.id);
  const equipment = useJobEquipment(job.id);
  const assign = useAssignJob(job.id);
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const canAssign = useCan('jobs.assign');
  const restricted = Boolean((me.company as { restricted?: boolean } | null)?.restricted);
  const [acknowledged, setAcknowledged] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<{ message: string; templateChanged?: boolean } | null>(null);
  // One key per attempt: a retry after a network failure replays the same request.
  const key = useRef(newIdempotencyKey());
  useEffect(() => setProblem(null), [plan.data?.version]);

  if (job.status !== 'draft') return <Navigate to={`/jobs/${job.id}`} replace />;
  if (plan.isPending) return <SkeletonText lines={12} />;
  if (plan.isError) return <ErrorState error={plan.error} thing="dispatch checks" onRetry={() => void plan.refetch()} />;
  const p = plan.data;
  const duplicates = p.validation.duplicates.filter((d) => d.kind !== 'reference' && d.warningStatus === 'open');
  const blockingChecks = p.checks.filter((c) => c.state === 'required');
  const blockingIssues = blockingChecks.flatMap((c) => (c.issues.length ? c.issues : [{ code: c.key, field: null, step: c.targetStep ?? '', message: c.detail }]));
  const allAcknowledged = duplicates.every((d) => acknowledged.has(d.jobId));
  const ready = p.validation.canAssign && allAcknowledged && !restricted;
  const lead = p.team.find((m) => m.isPrimary) ?? p.team[0];
  const people = new Set(p.team.map((m) => m.memberId)).size;
  const crewTitle = !lead ? 'No team yet' : people <= 1 ? lead.name : `${lead.name} and ${people - 1} ${people - 1 === 1 ? 'other' : 'others'}`;
  const stepPath = (step: string | null) => {
    if (!step) return null;
    const s = wizard.steps.find((x) => x.id === step || x.path === step);
    return s ? `/jobs/${job.id}/edit/${s.path}` : null;
  };
  const validationStep = wizard.steps.find((s) => s.id === 'validation');

  const submit = async () => {
    setProblem(null);
    try {
      const res = await assign.mutateAsync({ expectedVersion: p.version, acknowledgedDuplicateJobIds: duplicates.map((d) => d.jobId), idempotencyKey: key.current });
      toast.success(`${res.job.jobNumber} assigned. ${res.notified} ${res.notified === 1 ? 'person' : 'people'} notified.`);
      void navigate(`/jobs/${job.id}`);
    } catch (e) {
      key.current = newIdempotencyKey();
      if (isApiError(e, 'TEMPLATE_CHANGED')) {
        setProblem({ message: e.message, templateChanged: true });
      } else if (isApiError(e) && e.status === 409) {
        setProblem({ message: saveProblem(e).message ?? e.message });
        void wizard.reload();
      } else {
        setProblem({ message: saveProblem(e, 'assignment').message ?? 'The job couldn’t be assigned.' });
      }
      void plan.refetch();
    }
  };

  const estimate =
    p.estimate.status === 'unavailable' || p.estimate.totalStcs === null ? (
      <span className="stack items-end gap-0.5">
        <span className="red">Estimate unavailable</span>
        {p.estimate.reason ? <span className="text-caption text-muted">{p.estimate.reason}</span> : null}
      </span>
    ) : (
      `${p.estimate.totalStcs} STCs (indicative)`
    );

  return (
    <div className="stack">
      {problem ? (
        <Alert tone={problem.templateChanged ? 'y' : 'r'} actions={problem.templateChanged ? <Link to={`/jobs/${job.id}/edit/team`}>Review the task assignments</Link> : undefined}>
          {problem.message}
        </Alert>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="stack">
          <Panel
            title={job.name ?? job.jobNumber}
            actions={
              <ButtonLink variant="link" icon={Pencil} to={`/jobs/${job.id}/edit/customer`}>
                Edit
              </ButtonLink>
            }
          >
            <KeyValueList>
              <KeyValue label="Customer" value={job.customer?.displayName ?? '—'} />
              <KeyValue label="Site" value={job.site?.formattedAddress ?? '—'} />
              <KeyValue label="Date" value={job.installationDate ? formatLongDate(job.installationDate) : '—'} />
              <KeyValue label="Type" value={JOB_TYPE_LABELS[job.jobType] ?? job.jobType} />
              <KeyValue label="Partner" value={job.partner?.name ?? '—'} />
              <KeyValue label="Retailer" value={job.retailer?.name ?? '—'} />
              <KeyValue label="Estimate" value={estimate} />
            </KeyValueList>
          </Panel>
          <Panel title="Equipment and crew" flush>
            <Table
              caption="Equipment"
              rows={equipment.data?.lines ?? []}
              getRowId={(l) => l.id}
              loading={equipment.isPending}
              getRowHref={() => `/jobs/${job.id}/edit/equipment`}
              empty={<p className="p-4 text-muted">No equipment selected yet.</p>}
              columns={[
                { id: 'model', header: 'Model', cell: (l) => <b>{`${l.snapshot.brand} ${l.snapshot.model}`}</b> },
                { id: 'rating', header: 'Unit rating', cell: (l) => l.unitRatingLabel },
                { id: 'qty', header: 'Qty', align: 'right', cell: (l) => <span className="num">{l.quantity}</span> },
                { id: 'total', header: 'Total', cell: (l) => l.totalLabel },
              ]}
            />
            <div className="between gap-3 p-4">
              <span className="row gap-3">
                <Mark icon={Users} tone={p.team.length ? 'g' : 'n'} />
                <span className="stack gap-0.5">
                  <b>{crewTitle}</b>
                  <span className="text-caption text-muted">{p.templateVersion ? `${p.templateVersion.label} • standard checklist` : 'No published checklist'}</span>
                </span>
              </span>
              <Link className="link" to={`/jobs/${job.id}/edit/team`}>
                Edit
              </Link>
            </div>
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Dispatch checks">
            <ul className="stack gap-0">
              {p.checks.map((c) => {
                const to = c.key === 'subscription' ? '/billing' : stepPath(c.targetStep);
                const tone = STATE_TONES[c.state];
                const body = (
                  <span className="between w-full gap-3 border-b border-border py-2">
                    <span className="row gap-3">
                      <Mark icon={c.state === 'required' && c.key === 'site' ? AlertTriangle : CHECK_ICONS[c.key]} tone={tone} />
                      <span className="stack gap-0.5">
                        <b>{c.title}</b>
                        <span className="text-caption text-muted">{c.detail}</span>
                      </span>
                    </span>
                    <StatusPill domain="dispatch" value={c.state} />
                  </span>
                );
                return (
                  <li key={c.key}>
                    {to ? (
                      <Link to={to} className="block" aria-label={`${c.title}: ${c.detail}`}>
                        {body}
                      </Link>
                    ) : (
                      body
                    )}
                    {c.key === 'duplicates'
                      ? duplicates.map((d) => (
                          <div key={d.jobId} className="py-2">
                            <Checkbox
                              checked={acknowledged.has(d.jobId)}
                              onChange={(e) => {
                                const next = new Set(acknowledged);
                                if (e.target.checked) next.add(d.jobId);
                                else next.delete(d.jobId);
                                setAcknowledged(next);
                              }}
                              label={`I’ve checked ${d.jobNumber} isn’t a duplicate`}
                            />
                          </div>
                        ))
                      : null}
                  </li>
                );
              })}
            </ul>
          </Panel>
          {p.validation.canAssign ? (
            <Alert tone="g" icon={CircleCheck} title="Send assignment now">
              The assigned team will receive a notification and an offline job package.
            </Alert>
          ) : (
            <Alert tone="r" icon={AlertTriangle} title={`Fix ${blockingIssues.length} ${blockingIssues.length === 1 ? 'item' : 'items'} before assigning`}>
              <ul className="stack gap-1">
                {blockingIssues.map((i) => {
                  const to = stepPath(i.step);
                  return <li key={`${i.code}-${i.field ?? ''}-${i.message}`}>{to ? <Link to={to}>{i.message}</Link> : i.message}</li>;
                })}
              </ul>
              {validationStep ? (
                <ButtonLink variant="link" to={`/jobs/${job.id}/edit/${validationStep.path}`}>
                  Show all required items
                </ButtonLink>
              ) : null}
            </Alert>
          )}
        </div>
      </div>

      <div className="between mt-2 flex-wrap gap-2">
        <div>
          {wizard.previousPath ? (
            <ButtonLink to={wizard.previousPath} icon={ArrowLeft}>
              Back
            </ButtonLink>
          ) : null}
        </div>
        {canAssign ? (
          <div className="stack items-end gap-1">
            <Button variant="primary" iconAfter={ArrowRight} disabled={!ready} aria-describedby={!ready ? 'assign-reason' : undefined} pending={assign.isPending} pendingLabel="Assigning…" onClick={() => void submit()}>
              Assign job
            </Button>
            {!ready ? (
              <span id="assign-reason" className="text-caption text-muted">
                {restricted
                  ? 'Your company account is restricted. New assignments are paused until it is renewed.'
                  : !p.validation.canAssign
                    ? 'Fix the required items first.'
                    : 'Confirm the possible duplicates first.'}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="text-caption text-muted">Ask an administrator to assign this job.</span>
        )}
      </div>
    </div>
  );
}
