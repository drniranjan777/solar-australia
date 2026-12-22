import { FileText } from 'lucide-react';
import { isApiError, openSignedUrl } from '@solara/api-client';
import { Alert, Button, ErrorState, KeyValue, KeyValueList, Modal, SkeletonText, StatusPill, useToast } from '@solara/ui';
import { useDeclaration, useDeclarationFile } from './api';
import { signedAtText } from './labels';

interface Props {
  jobId: string;
  declarationId: string | null;
  timeZone: string;
  onClose: () => void;
}

/** C16 "View declaration": the frozen wording, versions, hash and signatures, with the PDF behind a signed URL. */
export function DeclarationModal({ jobId, declarationId, timeZone, onClose }: Props) {
  const toast = useToast();
  const query = useDeclaration(jobId, declarationId);
  const file = useDeclarationFile(jobId);
  const d = query.data;

  const openPdf = async () => {
    if (!declarationId) return;
    try {
      const res = await file.mutateAsync(declarationId);
      openSignedUrl(res.url);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The declaration couldn’t be opened. Try again.');
    }
  };

  const signature = d?.signatures[0] ?? null;
  return (
    <Modal
      open={!!declarationId}
      onClose={onClose}
      size="lg"
      title={d ? `Declaration v${d.versionNo}` : 'Declaration'}
      description={d ? `${d.roleLabel} • ${d.jobNumber}` : undefined}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" icon={FileText} onClick={() => void openPdf()} pending={file.isPending} pendingLabel="Opening…" disabled={!d}>
            Open PDF
          </Button>
        </>
      }
    >
      {query.isPending ? <SkeletonText lines={8} /> : null}
      {query.isError ? <ErrorState error={query.error} thing="the declaration" onRetry={() => void query.refetch()} /> : null}
      {d ? (
        <div className="stack gap-3">
          {d.status === 'superseded' ? (
            <Alert tone="r" title="Superseded">
              {d.supersededReason ?? 'Job details changed after this declaration was issued.'}
            </Alert>
          ) : null}
          <KeyValueList>
            <KeyValue label="Wording version" value={`${d.wordingCode} v${d.wordingVersion}`} />
            <KeyValue label="Consent version" value={`v${d.consentVersion}`} />
            <KeyValue label="Signed at" value={signature ? signedAtText(signature.signedAt, timeZone) : 'Not signed'} />
            <KeyValue label="Channel" value={signature?.channelLabel ?? '—'} />
            {signature?.witnessName ? <KeyValue label="Witness" value={signature.witnessName} /> : null}
            {signature ? <KeyValue label="Signature" value={<StatusPill domain="signature" value={signature.status === 'valid' ? 'signed' : 'invalidated'} />} /> : null}
            <KeyValue label="Document hash" value={<code title={d.documentHash}>{d.documentHash.slice(0, 12)}</code>} />
          </KeyValueList>
          <section aria-label="Declaration wording" className="stack gap-2">
            <p className="m-0 whitespace-pre-line">{d.declarationText}</p>
            <p className="m-0 text-caption text-muted">{d.consentText}</p>
          </section>
        </div>
      ) : null}
    </Modal>
  );
}
