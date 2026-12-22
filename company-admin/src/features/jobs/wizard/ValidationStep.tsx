import { Link } from 'react-router';
import { ArrowRight, CircleCheck, RefreshCcw } from 'lucide-react';
import { Alert, Button, ButtonLink, Panel, Pill, SkeletonText, type Tone } from '@solara/ui';
import { useJobValidation, type ValidationIssue } from '../api';
import { SEVERITY_LABELS, STEP_LABELS } from '../labels';
import { useWizard } from './context';
import { DiscardDraftButton } from './DiscardDraft';
import { stepperSteps } from './steps';

const SEVERITY_TONE: Record<string, Tone> = { required: 'r', format: 'r', conflict: 'r', warning: 'y', before_approval: 'b' };
const CHECK_TONE: Record<string, Tone> = { pass: 'g', fail: 'r', warning: 'y', not_checked: 'n' };
const CHECK_LABEL: Record<string, string> = { pass: 'Passed', fail: 'Failed', warning: 'Check', not_checked: 'Not checked yet' };

function IssueList({ issues, jobId, stepPathFor }: { issues: ValidationIssue[]; jobId: string; stepPathFor: (step: string) => string | null }) {
  return (
    <ul className="stack gap-2">
      {issues.map((i) => {
        const base = stepPathFor(i.step);
        const anchor = i.field ? FIELD_ANCHORS[i.field] : undefined;
        const to = base && anchor ? `${base}#${anchor}` : base;
        return (
          <li key={`${i.code}-${i.field ?? ''}-${i.message}`} className="between flex-wrap gap-2 border-b border-border pb-2">
            <span className="row gap-2">
              <Pill tone={SEVERITY_TONE[i.severity] ?? 'n'}>{SEVERITY_LABELS[i.severity] ?? i.severity}</Pill>
              <span>{i.message}</span>
            </span>
            {to ? (
              <Link to={to} className="link" aria-label={`Fix on the ${STEP_LABELS[i.step] ?? i.step} step: ${i.message}`}>
                Fix on {STEP_LABELS[i.step] ?? i.step}
              </Link>
            ) : null}
          </li>
        );
      })}
      {issues.length === 0 ? <li className="text-muted">Nothing outstanding{jobId ? '.' : ''}</li> : null}
    </ul>
  );
}

/** Issue field → id of its input on the step, so "Fix on …" lands on the field. */
const FIELD_ANCHORS: Record<string, string> = {
  name: 'job-name',
  reference: 'job-reference',
  partnerId: 'job-partner',
  retailerId: 'job-retailer',
  installationDate: 'job-date',
  gridConnection: 'd-grid',
  nmi: 'd-nmi',
};

/** Validation issue step → wizard step id ("review" issues are fixed on C08 Review and assign). */
const issueStepId = (step: string) => (step === 'review' ? 'dispatch' : step);

/**
 * C38 Validation (`/jobs/:jobId/edit/validation`, drafts only; no step bar): every §0.9 check, what blocks
 * assignment and what is needed before approval. The primary action goes to the first step with blocking
 * issues, or to Review and assign when nothing blocks.
 */
export default function ValidationStep() {
  const wizard = useWizard();
  const job = wizard.job!;
  const validation = useJobValidation(job.id);

  const stepPathFor = (step: string) => {
    const s = wizard.steps.find((x) => x.id === issueStepId(step));
    return s && s.id !== 'validation' ? `/jobs/${job.id}/edit/${s.path}` : null;
  };

  if (validation.isPending) return <SkeletonText lines={10} />;
  if (validation.isError) return <Alert tone="r">The checks couldn’t be loaded. Try again.</Alert>;
  const v = validation.data;
  const blocking = v.issues.filter((i) => i.severity !== 'warning');
  const warnings = v.issues.filter((i) => i.severity === 'warning');
  const ordered = stepperSteps(wizard.steps);
  const blockingSteps = new Set(blocking.map((i) => issueStepId(i.step)));
  const target = v.canAssign ? ordered.find((s) => s.id === 'dispatch') : ordered.find((s) => blockingSteps.has(s.id));

  return (
    <div className="stack">
      {v.canAssign ? (
        <Alert tone="g" icon={CircleCheck} title="Ready to assign">
          Everything needed to assign this job is in place.{warnings.length ? ' Review the warnings below before you continue.' : ''}
        </Alert>
      ) : (
        <Alert tone="r" title={`${blocking.length} ${blocking.length === 1 ? 'item blocks' : 'items block'} assignment`}>
          Fix these before the job can be assigned. Each item links to the step where you can fix it.
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Needed before assignment">
          <IssueList issues={blocking} jobId={job.id} stepPathFor={stepPathFor} />
        </Panel>
        <Panel title="Warnings">
          <IssueList issues={warnings} jobId={job.id} stepPathFor={stepPathFor} />
        </Panel>
        <Panel title="Needed before approval" description="These don’t block assignment but must be done before the job is approved.">
          <IssueList issues={v.beforeApproval} jobId={job.id} stepPathFor={stepPathFor} />
        </Panel>
        <Panel title="Checks" actions={<Button icon={RefreshCcw} onClick={() => void validation.refetch()} pending={validation.isFetching}>Check again</Button>}>
          <ul className="stack gap-2">
            {v.checks.map((c) => (
              <li key={c.code} className="between flex-wrap gap-2">
                <span>
                  {c.label}
                  {c.detail ? <span className="block text-caption text-muted">{c.detail}</span> : null}
                </span>
                <Pill tone={CHECK_TONE[c.result] ?? 'n'}>{CHECK_LABEL[c.result] ?? c.result}</Pill>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      {v.duplicates.length ? (
        <Panel title="Possible duplicates">
          <ul className="stack gap-2">
            {v.duplicates.map((d) => (
              <li key={`${d.jobId}-${d.kind}`} className="between flex-wrap gap-2">
                <span>{d.message}</span>
                <ButtonLink to={`/jobs/${d.jobId}`}>Open {d.jobNumber}</ButtonLink>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <div className="between mt-2 flex-wrap gap-2">
        <div className="row gap-2">{wizard.readOnly ? null : <DiscardDraftButton job={job} />}</div>
        <div className="row gap-2">
          <ButtonLink to="/jobs?tab=drafts">Finish later</ButtonLink>
          {target ? (
            <ButtonLink to={`/jobs/${job.id}/edit/${target.path}`} variant="primary" iconAfter={ArrowRight}>
              {v.canAssign ? `Go to ${target.label.toLowerCase()}` : `Fix on ${target.label}`}
            </ButtonLink>
          ) : null}
        </div>
      </div>
    </div>
  );
}
