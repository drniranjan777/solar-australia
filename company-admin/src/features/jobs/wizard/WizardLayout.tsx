import { useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, useLocation, useParams } from 'react-router';
import { Eye } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import { Alert, ButtonLink, ErrorState, Field, NotFoundState, Page, PageHeading, SkeletonText, StatusPill, Stepper, Textarea, type StepItem } from '@solara/ui';
import { useJob, useJobValidation } from '../api';
import { WizardContext } from './context';
import { CORE_EDIT_STEP_IDS, stepSegmentFor, stepperSteps, wizardSteps } from './steps';
import type { SaveState, WizardContextValue } from './types';

/**
 * Job wizard frame (company-admin-1 §0.8, UI-JW-01): header with the step title, job number, status and
 * autosave state, the step list (core steps plus job-team's registered steps) and the step outlet.
 * `/jobs/new` renders the customer step before the job exists. C38 Validation is a route without the
 * step bar. Users with jobs.read only see C03–C06 read-only; C07/C08 decide their actions from jobs.assign.
 */
export default function WizardLayout() {
  const { jobId } = useParams();
  const location = useLocation();
  const job = useJob(jobId);
  const validation = useJobValidation(jobId);
  const canEditAny = useCan(['jobs.create', 'jobs.edit'], { mode: 'any' });
  const [reason, setReason] = useState('');
  // An existing draft was saved when it was loaded; "Not yet saved" is only true on /jobs/new.
  const [saveState, setSaveState] = useState<SaveState>(jobId ? 'saved' : 'idle');
  const steps = useMemo(() => wizardSteps(), []);
  const stepper = useMemo(() => stepperSteps(steps), [steps]);
  const segment = jobId ? (location.pathname.split('/edit/')[1]?.split('/')[0] ?? '') : 'customer';
  const current = steps.find((s) => s.path === segment) ?? steps[0]!;
  const isValidation = current.id === 'validation';
  const index = stepper.findIndex((s) => s.id === current.id);
  const readOnly = CORE_EDIT_STEP_IDS.has(current.id) && !canEditAny;

  const value = useMemo<WizardContextValue>(
    () => ({
      job: job.data ?? null,
      validation: validation.data ?? null,
      steps,
      currentStepId: current.id,
      nextPath: jobId && index >= 0 && stepper[index + 1] ? `/jobs/${jobId}/edit/${stepper[index + 1]!.path}` : null,
      previousPath: jobId && index > 0 ? `/jobs/${jobId}/edit/${stepper[index - 1]!.path}` : null,
      reasonRequired: Boolean(job.data && job.data.status !== 'draft'),
      reason,
      setReason,
      saveState,
      setSaveState,
      reload: async () => {
        await Promise.all([job.refetch(), validation.refetch()]);
        setSaveState('saved');
      },
      readOnly,
    }),
    [job, validation, steps, stepper, current.id, index, jobId, reason, saveState, readOnly],
  );

  // C38/C08 "Fix" links carry the field's id as the hash (#d-nmi): focus it once the step has rendered.
  const hasJob = Boolean(job.data);
  useEffect(() => {
    if (!location.hash || !hasJob) return undefined;
    const id = decodeURIComponent(location.hash.slice(1));
    const timer = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView?.({ block: 'center' });
        el.focus();
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [location.hash, location.pathname, hasJob]);

  if (jobId && job.isError) {
    if (isApiError(job.error, 'NOT_FOUND')) return <NotFoundState backTo="/jobs" backLabel="Back to jobs" />;
    return (
      <Page>
        <ErrorState error={job.error} thing="job" onRetry={() => void job.refetch()} retrying={job.isFetching} />
      </Page>
    );
  }
  if (jobId && (job.isPending || !job.data)) {
    return (
      <Page>
        <SkeletonText lines={12} />
      </Page>
    );
  }
  if (jobId && !segment) return <Navigate to={`/jobs/${jobId}/edit/${stepSegmentFor(job.data!.wizard.step, steps)}`} replace />;
  // C38 is for drafts only: an assigned job shows its checks on the job workspace.
  if (jobId && isValidation && job.data!.status !== 'draft') return <Navigate to={`/jobs/${jobId}`} replace />;

  const data = job.data;
  const stepItems: StepItem[] = stepper.map((s, i) => {
    const status = s.statusKey && validation.data ? validation.data.steps[s.statusKey] : null;
    const visited = data?.wizard.visitedSteps.includes(s.id) || data?.wizard.completedSteps.includes(s.id);
    return {
      id: s.id,
      label: s.label,
      state: i === index ? 'current' : status?.complete ? 'complete' : visited && status && status.issueCount > 0 ? 'error' : 'upcoming',
      to: jobId ? `/jobs/${jobId}/edit/${s.path}` : undefined,
      disabled: !jobId,
    };
  });

  const isDraft = !data || data.status === 'draft';
  const backTo = data ? (data.status === 'draft' ? '/jobs?tab=drafts' : `/jobs/${data.id}`) : '/jobs';
  const editBlocked = data && !readOnly && CORE_EDIT_STEP_IDS.has(current.id) && !data.allowedActions.edit?.allowed;
  const title = isValidation ? 'Job validation' : current.label;
  const eyebrow = [isDraft ? 'New STC job' : 'Edit job', data?.jobNumber, !isValidation && index >= 0 ? `Step ${index + 1} of ${stepper.length}` : null].filter(Boolean).join(' / ');

  return (
    <Page>
      <PageHeading
        title={title}
        eyebrow={eyebrow}
        description={data?.name ?? undefined}
        back={{ to: backTo, label: isDraft ? 'STC jobs' : 'Back to the job' }}
        meta={
          <span className="row flex-wrap gap-2">
            {data ? <StatusPill domain="jobHeader" value={data.status} /> : null}
            {/* Edit mode of an assigned job shows the job status only (§0.8); drafts show the autosave state. */}
            {isDraft && !readOnly ? <StatusPill domain="autosave" value={saveState} /> : null}
          </span>
        }
      />
      {isValidation ? null : <Stepper steps={stepItems} current={current.id} label="Job wizard steps" className="mb-4" />}
      {editBlocked ? (
        <Alert tone="r" title="This job can’t be edited" actions={<ButtonLink to={`/jobs/${data!.id}`}>Open the job</ButtonLink>}>
          {data!.allowedActions.edit?.reason}
        </Alert>
      ) : (
        <WizardContext.Provider value={value}>
          {readOnly ? (
            <Alert tone="b" icon={Eye} className="mb-4" title="View only">
              You can view this job but not change it. Ask your administrator for the “Create jobs” or “Edit jobs” permission.
            </Alert>
          ) : null}
          {data && data.status !== 'draft' && !readOnly && CORE_EDIT_STEP_IDS.has(current.id) ? (
            <div className="mb-4">
              <Alert tone="y" title="This job is already assigned" className="mb-3">
                {data.allowedActions.editReopensReview?.allowed
                  ? 'Material changes reopen review and invalidate approvals and the STC estimate.'
                  : 'Changes are recorded in the job’s history and the field team is told about material changes.'}
              </Alert>
              <Field label="Reason for the change" htmlFor="wizard-reason" required hint="Shown in the job’s history with every change you save here.">
                <Textarea id="wizard-reason" value={reason} maxLength={500} rows={2} onChange={(e) => setReason(e.target.value)} />
              </Field>
            </div>
          ) : null}
          {readOnly ? (
            <fieldset disabled className="m-0 min-w-0 border-0 p-0">
              <legend className="sr-only">{title} (view only)</legend>
              <Outlet />
            </fieldset>
          ) : (
            <Outlet />
          )}
        </WizardContext.Provider>
      )}
    </Page>
  );
}
