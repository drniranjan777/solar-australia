import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AlertTriangle, ArrowRight, BadgeCheck } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import { Alert, Button, ButtonLink, ErrorState, Panel, SkeletonText, useToast } from '@solara/ui';
import { useApproveJob, useReadiness } from './api';
import { Gates, OpenItems } from './Gates';

const APPROVABLE = new Set(['field_submitted', 'in_review', 'correction']);

/**
 * Final approval of the current revision from the Audit tab (BRD p10 Review → Approved), for jobs that
 * reach approval without an open correction (C45 covers approval through a resubmission). Shows the
 * readiness gates and open items; Approve needs jobs.approve and step-up, and the server re-checks
 * every gate and independent review in the same transaction.
 */
export function ApprovalPanel({ jobId }: { jobId: string }) {
  const canApprove = useCan('jobs.approve');
  const readiness = useReadiness(jobId);
  const approve = useApproveJob(jobId);
  const toast = useToast();
  const navigate = useNavigate();
  const [blocked, setBlocked] = useState<Array<{ code: string; label: string; count: number }> | null>(null);
  if (!canApprove) return null;
  const r = readiness.data;

  const run = async () => {
    if (!r) return;
    setBlocked(null);
    try {
      const res = await approve.mutateAsync({ decision: 'approve', expectedVersion: r.rowVersion });
      toast.success(`${res.jobNumber} version v${res.approvedRevision} approved and locked.`);
      void readiness.refetch();
      // Approval leads to C19, where the fee is reviewed and the pack exported.
      void navigate(`/jobs/${jobId}/report`);
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      if (isApiError(e, 'GATES_NOT_MET')) setBlocked((e.details?.openItems as typeof blocked) ?? []);
      else {
        toast.error(isApiError(e) ? e.message : 'The job could not be approved.');
        if (isApiError(e, 'STALE_VERSION')) void readiness.refetch();
      }
    }
  };

  return (
    <Panel title="Final approval" description={r ? `Version v${r.revision}` : undefined}>
      {readiness.isError ? (
        <ErrorState error={readiness.error} thing="approval checks" onRetry={() => void readiness.refetch()} retrying={readiness.isFetching} />
      ) : !r ? (
        <SkeletonText lines={6} />
      ) : r.jobStatus === 'approved' || r.jobStatus === 'exported' ? (
        <Alert tone="g" icon={BadgeCheck} title={`Version v${r.approvedRevision ?? r.revision} approved`}>
          <div className="stack gap-3">
            <p>The approved revision is locked.</p>
            <div>
              <ButtonLink to={`/jobs/${jobId}/report`} iconAfter={ArrowRight}>
                Open report
              </ButtonLink>
            </div>
          </div>
        </Alert>
      ) : (
        <div className="stack gap-4">
          <Gates r={r} />
          {blocked ?? (r.openItems.length ? r.openItems : null) ? (
            <Alert tone={blocked ? 'r' : 'y'} icon={AlertTriangle} title={blocked ? 'Approval is blocked' : 'Open items'}>
              <OpenItems items={blocked ?? r.openItems} />
            </Alert>
          ) : null}
          {APPROVABLE.has(r.jobStatus) ? (
            <div className="row justify-end">
              <Button variant="primary" icon={BadgeCheck} onClick={() => void run()} pending={approve.isPending} pendingLabel="Approving…" disabled={r.overall !== 'ready'}>
                Approve
              </Button>
            </div>
          ) : (
            <p className="text-caption text-muted">Approval opens once the field team submits the job.</p>
          )}
        </div>
      )}
    </Panel>
  );
}
