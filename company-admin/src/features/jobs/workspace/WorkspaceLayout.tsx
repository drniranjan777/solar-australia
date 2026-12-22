import { useState } from 'react';
import { Outlet, useLocation, useParams } from 'react-router';
import { Ban, Pencil } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { hasPermissions, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  formatDate,
  LinkTabs,
  Modal,
  NotFoundState,
  Page,
  PageHeading,
  Pill,
  Select,
  SkeletonText,
  StatusPill,
  Textarea,
  useToast,
} from '@solara/ui';
import { useCancelJob, useJob, type JobView } from '../api';
import { CANCEL_REASON_LABELS, JOB_TYPE_LABELS, stepPath } from '../labels';
import { saveProblem } from '../wizard/saveErrors';
import { tabActive, tabPath, WORKSPACE_TABS } from './tabs';
import { useRouteExists } from './useRouteExists';

/**
 * Job workspace layout (company-admin-2 §1.2): header with job number, status, customer and site,
 * Edit / Cancel actions, and the tab bar. Tabs come from ./tabs.ts and show only when their route
 * is registered and the user may see them.
 */
export default function WorkspaceLayout() {
  const { jobId = '' } = useParams();
  const job = useJob(jobId);
  const me = useMe();
  const exists = useRouteExists();
  const location = useLocation();
  const [cancelling, setCancelling] = useState(false);

  if (job.isError) {
    if (isApiError(job.error, 'NOT_FOUND')) return <NotFoundState backTo="/jobs" backLabel="Back to jobs" />;
    return (
      <Page>
        <ErrorState error={job.error} thing="job" onRetry={() => void job.refetch()} retrying={job.isFetching} />
      </Page>
    );
  }
  if (job.isPending) {
    return (
      <Page>
        <SkeletonText lines={12} />
      </Page>
    );
  }
  const data = job.data;
  const tabs = WORKSPACE_TABS.filter((t) => hasPermissions(me, t.permission, 'any') && exists(tabPath(data.id, t)));
  const editable = data.allowedActions.edit?.allowed && data.status !== 'cancelled';

  return (
    <Page>
      <PageHeading
        title={`${data.jobNumber}${data.name ? ` • ${data.name}` : ''}`}
        eyebrow={JOB_TYPE_LABELS[data.jobType] ?? data.jobType}
        back={{ to: '/jobs', label: 'STC jobs' }}
        meta={
          <span className="row flex-wrap gap-2">
            <StatusPill domain="jobHeader" value={data.status} />
            {data.externalStatus ? <Pill tone="n">{data.externalStatus.label}</Pill> : null}
            <span className="text-muted">
              {[data.customer?.displayName, data.site?.suburb, data.installationDate ? `Installation ${formatDate(data.installationDate)}` : null].filter(Boolean).join(' • ')}
            </span>
          </span>
        }
        actions={
          <>
            {data.allowedActions.cancel?.allowed ? (
              <Button variant="danger" icon={Ban} onClick={() => setCancelling(true)}>
                Cancel job
              </Button>
            ) : null}
            {editable ? (
              <ButtonLink to={stepPath(data.id, data.status === 'draft' ? data.wizard.step : 'customer')} variant="primary" icon={Pencil}>
                {data.status === 'draft' ? 'Continue setup' : 'Edit job'}
              </ButtonLink>
            ) : null}
          </>
        }
      />
      {data.status === 'cancelled' && data.cancellation ? (
        <Alert tone="n" title="This job was cancelled" className="mb-4">
          {CANCEL_REASON_LABELS[data.cancellation.reasonCode] ?? data.cancellation.reasonCode} on {formatDate(data.cancellation.at, { timeZone: me.timezone })}
          {data.cancellation.reason ? `: ${data.cancellation.reason}` : '.'}
        </Alert>
      ) : null}
      {tabs.length > 1 ? <LinkTabs label="Job sections" className="mb-4" items={tabs.map((t) => ({ to: tabPath(data.id, t), label: t.label, active: tabActive(data.id, t, location.pathname) }))} /> : null}
      <Outlet />
      {cancelling ? <CancelJobModal job={data} onClose={() => setCancelling(false)} /> : null}
    </Page>
  );
}

function CancelJobModal({ job, onClose }: { job: JobView; onClose: () => void }) {
  const cancel = useCancelJob(job.id);
  const toast = useToast();
  const [reason, setReason] = useState<'customer_cancelled' | 'duplicate' | 'other' | 'draft_discarded' | ''>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reasons = job.status === 'draft' ? (['draft_discarded', 'customer_cancelled', 'duplicate', 'other'] as const) : (['customer_cancelled', 'duplicate', 'other'] as const);

  const submit = async () => {
    if (!reason) return setError('Choose a reason.');
    if (reason === 'other' && !note.trim()) return setError('Add a note for “Other”.');
    try {
      await cancel.mutateAsync({ reason, ...(note.trim() ? { note: note.trim() } : {}), expectedVersion: job.version });
      toast.success(`${job.jobNumber} cancelled.`);
      onClose();
    } catch (e) {
      setError(saveProblem(e).message);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Cancel ${job.jobNumber}?`}
      description="The job stops and the field team is told. It stays in your records and its number isn’t reused."
      busy={cancel.isPending}
      role="alertdialog"
      formProps={{
        onSubmit: (e) => {
          e.preventDefault();
          void submit();
        },
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={cancel.isPending}>
            Keep the job
          </Button>
          <Button type="submit" variant="danger-solid" icon={Ban} pending={cancel.isPending} pendingLabel="Cancelling…">
            Cancel job
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="r">{error}</Alert> : null}
        <Field label="Reason" htmlFor="cancel-reason" required>
          <Select id="cancel-reason" value={reason} placeholder="Choose a reason" options={reasons.map((r) => ({ value: r, label: CANCEL_REASON_LABELS[r]! }))} onChange={(e) => setReason(e.target.value as typeof reason)} />
        </Field>
        <Field label="Note" htmlFor="cancel-note" optional={reason !== 'other'} required={reason === 'other'}>
          <Textarea id="cancel-note" value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
