import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Trash2 } from 'lucide-react';
import { Alert, Button, ConfirmDialog, useToast } from '@solara/ui';
import { useCancelJob, type JobView } from '../api';
import { saveProblem } from './saveErrors';

/**
 * "Discard draft" (C03 Job record panel, C38): cancels the draft with reason draft_discarded after a
 * confirmation. Shown only when the API allows it (allowedActions.discardDraft).
 */
export function DiscardDraftButton({ job, onBeforeLeave }: { job: JobView; onBeforeLeave?: () => void }) {
  const cancel = useCancelJob(job.id);
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!job.allowedActions.discardDraft?.allowed) return null;

  const discard = async () => {
    setError(null);
    try {
      await cancel.mutateAsync({ reason: 'draft_discarded', expectedVersion: job.version });
      onBeforeLeave?.();
      toast.success(`Draft ${job.jobNumber} discarded.`);
      void navigate('/jobs?tab=drafts');
    } catch (e) {
      setOpen(false);
      setError(saveProblem(e).message);
    }
  };

  return (
    <>
      {error ? (
        <Alert tone="r" className="mb-2">
          {error}
        </Alert>
      ) : null}
      <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>
        Discard draft
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={() => discard()}
        title={`Discard draft ${job.jobNumber}?`}
        description="The draft is cancelled and kept in the job history. Its job number isn’t reused."
        confirmLabel="Discard draft"
        confirmIcon={Trash2}
        tone="danger"
        pending={cancel.isPending}
      />
    </>
  );
}
