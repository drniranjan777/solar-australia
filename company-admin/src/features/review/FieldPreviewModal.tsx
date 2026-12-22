import { Smartphone } from 'lucide-react';
import { Button, ErrorState, KeyValue, KeyValueList, Modal, Pill, SkeletonText } from '@solara/ui';
import { useFieldPreview } from './api';

/** "View mobile request": the M15 card exactly as the assignee sees it in the field app. */
export function FieldPreviewModal({ jobId, issueId, onClose }: { jobId: string; issueId: string | null; onClose: () => void }) {
  const preview = useFieldPreview(jobId, issueId);
  const p = preview.data;
  return (
    <Modal open={Boolean(issueId)} onClose={onClose} title="Mobile request preview" description="What the assignee sees in the field app." size="sm" footer={<Button onClick={onClose}>Close</Button>}>
      {preview.isError ? (
        <ErrorState error={preview.error} thing="the mobile request" onRetry={() => void preview.refetch()} retrying={preview.isFetching} />
      ) : !p ? (
        <SkeletonText lines={6} />
      ) : (
        <div className="panel stack gap-3 p-4" aria-label="Field app card">
          <div className="row items-center justify-between gap-2">
            <strong>{p.title}</strong>
            <Pill tone="y" icon={Smartphone}>
              {p.statusLabel}
            </Pill>
          </div>
          <KeyValueList>
            <KeyValue label="Job" value={<span className="num">{p.jobNumber}</span>} />
            <KeyValue label="Item" value={p.targetLabel} />
            <KeyValue label="Requested" value={p.requestedLine} />
            <KeyValue label="Assigned to" value={p.assigneeName ?? 'Unassigned'} />
            <KeyValue label="Due" value={p.dueTime ? `${p.dueLabel} • ${p.dueTime}` : p.dueLabel} />
            <KeyValue label={p.countLabel} value={`${p.acceptedCount} / ${p.requiredCount}`} />
            {p.attemptLabel ? <KeyValue label="Returned attempt" value={p.attemptLabel} /> : null}
          </KeyValueList>
          {p.instructions ? <p className="text-body">{p.instructions}</p> : null}
        </div>
      )}
    </Modal>
  );
}
