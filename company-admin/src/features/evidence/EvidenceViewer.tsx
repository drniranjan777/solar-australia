import { lazy, Suspense, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, Check, Clock3, ExternalLink, Flag, History, Maximize2, ShieldCheck, Unlock } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Modal,
  NotFoundState,
  Panel,
  Photo,
  Pill,
  Select,
  Skeleton,
  StatusPill,
  Textarea,
  locationPillValue,
  useToast,
} from '@solara/ui';
import { useRouteExists } from '../jobs/workspace/useRouteExists';
import { useAssetDecision, useEvidenceViewer, useOpenOriginal, useSerialDecision, type EvidenceViewerResponse, type ViewerSerial } from './api';
import { CAMERA_COLOUR, SITE_COLOUR } from '../maps/types';
import { CAPTURE_FLAG_LABELS, coordinates, datePart, DECISION_LABELS, FLAG_LABEL, FLAG_REASONS, metres, SERIAL_FORMAT_LABELS, timePart } from './labels';

const CaptureMap = lazy(() => import('../maps/CaptureMap'));

type DialogKind = 'accept' | 'flag' | 'release' | 'serial_accept' | 'serial_reject' | 'serial_release' | null;

const NOTE_MIN = 10;
const NOTE_MAX = 500;

/**
 * One evidence viewer for C14 (battery module), C39 (site overview), C41 and C42: the original capture
 * beside its map, server distance, GPS accuracy and timestamps, serial, attempts and decisions, with
 * Accept / Flag / Release for reviewers (company-admin-2; BRD p2, p9, p13, p14).
 */
export default function EvidenceViewer() {
  const { jobId = '', assetId = '' } = useParams();
  const viewer = useEvidenceViewer(jobId, assetId);
  if (viewer.isPending) {
    return (
      <div className="grid items-start gap-4 lg:grid-cols-[1.43fr_1fr]" aria-busy="true" aria-label="Loading evidence">
        <Skeleton style={{ height: 460 }} />
        <Skeleton style={{ height: 460 }} />
      </div>
    );
  }
  if (viewer.isError) {
    if (isApiError(viewer.error, 'NOT_FOUND')) return <NotFoundState backTo={`/jobs/${jobId}/photos`} backLabel="Back to gallery" />;
    return <ErrorState error={viewer.error} thing="evidence" onRetry={() => void viewer.refetch()} retrying={viewer.isFetching} />;
  }
  return <ViewerBody key={viewer.data.assetId} data={viewer.data} jobId={jobId} />;
}

function ViewerBody({ data, jobId }: { data: EvidenceViewerResponse; jobId: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const routeExists = useRouteExists();
  const openOriginal = useOpenOriginal(jobId);
  const canReview = useCan('evidence.review');
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [lightbox, setLightbox] = useState(false);
  const acceptedAt = [...data.decisions].reverse().find((d) => d.decision === 'accept')?.decidedAtLocal ?? null;
  const loc = data.location;
  const cap = data.capture;
  const from = (location.state as { from?: string } | null)?.from ?? `/jobs/${jobId}/photos`;
  const historyHref = `/jobs/${jobId}/activity?assetId=${data.assetId}`;
  const canReturn = useCan('evidence.return');
  const currentAttempt = data.attempts.find((a) => a.current) ?? null;
  const correctionParams = new URLSearchParams({ taskId: data.task.id, assetId: data.assetId, slots: String(data.slot.slotNo).padStart(2, '0') });
  if (currentAttempt) correctionParams.set('attemptId', currentAttempt.attemptId);
  const correctionHref = `/jobs/${jobId}/audit?${correctionParams.toString()}`;
  // Accepted work is never returned (review module: ACCEPTED_WORK_PROTECTED), so the link is offered only before acceptance.
  const showCorrection = canReturn && !data.job.locked && data.reviewStatus !== 'accepted' && routeExists(`/jobs/${jobId}/audit`);
  const restricted = data.overlayState === 'restricted_review';
  const radiusParams = loc.radiusM !== null ? { radius: loc.radiusM } : undefined;
  const lowAccuracy = loc.accuracyM !== null && loc.accuracyLimitM !== null && loc.accuracyM > loc.accuracyLimitM;
  const captureDate = datePart(cap.capturedAtLocal);
  const receiptSameDay = datePart(cap.serverReceivedAtLocal) === captureDate;
  const showActions = !data.job.locked && (data.allowed.accept.allowed || data.allowed.flag.allowed || data.allowed.release.allowed);

  return (
    <div className="stack gap-4">
      <div className="between flex-wrap gap-2">
        <h2 className="text-h2">{data.title}</h2>
        <span className="row gap-2">
          {data.previousAssetId ? (
            <ButtonLink to={`/jobs/${jobId}/photos/${data.previousAssetId}`} state={{ from }} variant="link" icon={ArrowLeft}>
              Previous
            </ButtonLink>
          ) : null}
          {data.nextAssetId ? (
            <ButtonLink to={`/jobs/${jobId}/photos/${data.nextAssetId}`} state={{ from }} variant="link" iconAfter={ArrowRight}>
              Next
            </ButtonLink>
          ) : null}
          {showCorrection ? (
            <ButtonLink to={correctionHref} icon={Flag}>
              Request correction
            </ButtonLink>
          ) : null}
          {routeExists(historyHref) ? (
            <ButtonLink to={historyHref} icon={History}>
              Evidence history
            </ButtonLink>
          ) : null}
        </span>
      </div>

      {restricted ? (
        <Alert tone="r" icon={AlertTriangle} title="Restricted review">
          {`${data.restrictedReasonLabel ?? 'This item'}. It is held for review and was not merged automatically.`}
        </Alert>
      ) : null}
      {cap.clockDriftS !== null && Math.abs(cap.clockDriftS) >= 60 ? (
        <Alert tone="y" icon={Clock3}>
          {`Device clock differed from server receipt by ${Math.round(Math.abs(cap.clockDriftS) / 60)} min.`}
        </Alert>
      ) : null}
      {!data.integrity.matches ? (
        <Alert tone="r" title="Integrity check failed">
          The checksum the device reported doesn’t match the stored file. This item can’t be accepted.
        </Alert>
      ) : null}
      {data.job.locked ? <Alert tone="n">{`Job ${data.job.jobNumber} is approved and locked. Decisions are closed.`}</Alert> : null}

      <div className="grid items-start gap-4 lg:grid-cols-[1.43fr_1fr]">
        <Panel
          title="Original capture"
          actions={
            <ButtonLink to={from} variant="link" icon={ArrowLeft}>
              Back to gallery
            </ButtonLink>
          }
        >
          <div className="stack gap-3">
            <Photo
              src={data.previewUrl}
              alt={data.caption}
              height={352}
              loading="eager"
              unavailableText={data.previewUrl ? 'Photo unavailable' : 'Preview being prepared'}
              overlay={
                data.integrity.matches ? (
                  <Pill tone="g" icon={ShieldCheck}>
                    Original file
                  </Pill>
                ) : (
                  <Pill tone="r" icon={AlertCircle}>
                    Integrity check failed
                  </Pill>
                )
              }
            />
            {data.previewUrl ? (
              <div className="row justify-end">
                <Button variant="link" icon={Maximize2} onClick={() => setLightbox(true)}>
                  View larger
                </Button>
              </div>
            ) : null}
            <div className="between flex-wrap gap-2">
              <span className="stack gap-0">
                <b>{data.title}</b>
                <small className="text-muted">{[cap.capturedByName, timePart(cap.capturedAtLocal), captureDate].filter(Boolean).join(' • ')}</small>
              </span>
              <span className="row gap-2">
                <StatusPill domain="location" value={restricted ? 'restricted_review' : 'synced'} />
                <ReviewPill data={data} />
              </span>
            </div>
            {data.reviewStatus === 'accepted' && data.reviewedByName ? (
              <p className="text-caption">
                <Check aria-hidden className="mr-1 inline size-4 text-brand" />
                {`Accepted by ${data.reviewedByName}${acceptedAt ? ` • ${acceptedAt}` : ''}`}
              </p>
            ) : null}
            <KeyValueList>
              <KeyValue label="Capture method" value={cap.methodLabel} />
              <KeyValue label="Server receipt" value={receiptSameDay ? timePart(cap.serverReceivedAtLocal) : cap.serverReceivedAtLocal} />
              <KeyValue label="Device time (as captured)" value={cap.deviceLocalTime} />
              <KeyValue label="Attempt" value={data.attempts.find((a) => a.current)?.label ?? data.attempts.at(-1)?.label ?? '—'} />
              <KeyValue label="Task" value={`${data.task.label} • slot ${String(data.slot.slotNo).padStart(2, '0')}`} />
              {data.serial ? <KeyValue label="Serial" value={<span className="num">{data.serial.serial}</span>} /> : null}
              {cap.deviceLabel ? <KeyValue label="Device" value={cap.deviceLabel} /> : null}
              <KeyValue label="Connectivity" value={cap.connectivity === 'offline' ? 'Captured offline' : 'Captured online'} />
              <KeyValue label="Reference" value={<span className="num">{data.reference}</span>} />
            </KeyValueList>
            {data.allowed.viewOriginal.allowed ? (
              <Button
                variant="link"
                icon={ExternalLink}
                onClick={() => openOriginal.mutate(data.assetId, { onError: (e) => toast.error(isApiError(e) ? e.message : 'The original couldn’t be opened.') })}
                pending={openOriginal.isPending}
              >
                Open original (logged)
              </Button>
            ) : null}
          </div>
        </Panel>

        <Panel title="Capture location">
          <div className="stack gap-3">
            {loc.latitude !== null && loc.longitude !== null ? (
              <Suspense fallback={<Skeleton style={{ height: 232 }} />}>
                <CaptureMap
                  site={loc.siteLatitude !== null && loc.siteLongitude !== null ? { latitude: loc.siteLatitude, longitude: loc.siteLongitude } : null}
                  camera={{ latitude: loc.latitude, longitude: loc.longitude }}
                  radiusM={loc.radiusM}
                  label={`Map: camera ${metres(loc.distanceM)} from the site pin`}
                />
              </Suspense>
            ) : (
              <div className="drop stack items-center gap-1 p-6 text-center">
                <AlertCircle aria-hidden className="size-5" />
                <b>No GPS fix</b>
                <small className="text-muted">{loc.reason ?? 'No location was recorded with this capture.'}</small>
              </div>
            )}
            <div className="between flex-wrap gap-2">
              <span className="row gap-3 text-caption">
                <span className="row items-center gap-1">
                  <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: SITE_COLOUR }} />
                  Site pin
                </span>
                <span className="row items-center gap-1">
                  <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: CAMERA_COLOUR }} />
                  Camera
                </span>
              </span>
              <StatusPill domain="location" value={locationPillValue(loc.status, { hasPosition: loc.latitude !== null, accuracyM: loc.accuracyM })} params={radiusParams} />
            </div>
            <KeyValueList>
              <KeyValue label="Distance to site" value={loc.distanceM === null ? 'Not recorded' : metres(loc.distanceM)} />
              <KeyValue
                label="GPS accuracy"
                value={loc.accuracyM === null ? 'Not recorded' : <span className={lowAccuracy ? 'red' : undefined}>{`±${Math.round(loc.accuracyM)} m`}</span>}
              />
              <KeyValue label="Captured at" value={timePart(cap.capturedAtLocal)} />
              <KeyValue label="Coordinates" value={<span className="num">{coordinates(loc.latitude, loc.longitude)}</span>} />
              {loc.radiusM !== null ? <KeyValue label="Site radius (configured)" value={metres(loc.radiusM)} /> : null}
              {loc.reason && loc.status !== 'ok' ? <KeyValue label="Location note" value={loc.reason} /> : null}
              {loc.exceptionAccepted ? <KeyValue label="Location exception" value="Accepted with a reviewer note" /> : null}
            </KeyValueList>
            {data.flags.length ? (
              <ul className="stack gap-1" aria-label="Capture checks">
                {data.flags.map((f) => (
                  <li key={f}>
                    <Pill tone="y">{CAPTURE_FLAG_LABELS[f] ?? f}</Pill>
                  </li>
                ))}
              </ul>
            ) : null}
            {showActions ? (
              <div className="row flex-wrap justify-end gap-2 border-t border-border pt-3">
                {data.allowed.release.allowed ? (
                  <Button icon={Unlock} onClick={() => setDialog('release')}>
                    Release for review
                  </Button>
                ) : null}
                {data.allowed.flag.allowed ? (
                  <Button icon={Flag} onClick={() => setDialog('flag')}>
                    Flag issue
                  </Button>
                ) : null}
                <Button
                  variant="primary"
                  icon={Check}
                  disabled={!data.allowed.accept.allowed}
                  aria-describedby={!data.allowed.accept.allowed && data.allowed.accept.reason ? 'accept-blocked' : undefined}
                  onClick={() => setDialog('accept')}
                >
                  Accept photo
                </Button>
                {!data.allowed.accept.allowed && data.allowed.accept.reason ? (
                  <small id="accept-blocked" className="basis-full text-right text-muted">
                    {data.allowed.accept.reason}
                  </small>
                ) : null}
              </div>
            ) : null}
          </div>
        </Panel>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {data.serial ? <SerialPanel serial={data.serial} locked={data.job.locked} canDecide={canReview} onDialog={setDialog} /> : null}
        <Panel title="Attempts">
          <ol className="stack gap-2">
            {data.attempts.map((a) => (
              <li key={a.attemptId} className="between gap-2">
                <span className="stack gap-0">
                  <b className="num">{a.label}</b>
                  <small className="text-muted">{[a.assetReference, a.capturedAtLocal].filter(Boolean).join(' • ') || 'No capture'}</small>
                </span>
                {a.assetId && a.assetId !== data.assetId ? (
                  <Link to={`/jobs/${jobId}/photos/${a.assetId}`} state={{ from }} className="link">
                    Open
                  </Link>
                ) : a.current ? (
                  <Pill tone="b">Shown</Pill>
                ) : null}
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title="Decisions">
          {data.decisions.length ? (
            <ol className="stack gap-2">
              {data.decisions.map((d, i) => (
                <li key={`${d.decidedAt}-${i}`} className="stack gap-0">
                  <b>{`${DECISION_LABELS[d.decision] ?? d.decision}${d.bulk ? ' (bulk)' : ''}`}</b>
                  <small className="text-muted">{[d.reviewerName, d.decidedAtLocal].filter(Boolean).join(' • ')}</small>
                  {d.reasonCode ? <small>{FLAG_LABEL[d.reasonCode] ?? d.reasonCode}</small> : null}
                  {d.note ? <small>{d.note}</small> : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted">No decisions yet.</p>
          )}
        </Panel>
      </div>

      <Modal open={lightbox} onClose={() => setLightbox(false)} title={data.title} description={data.caption} size="lg">
        {data.previewUrl ? <img src={data.previewUrl} alt={data.caption} className="max-h-[75vh] w-full rounded-lg object-contain" /> : null}
      </Modal>

      <DecisionDialog
        kind={dialog}
        data={data}
        jobId={jobId}
        onClose={() => setDialog(null)}
        onDone={(kind) => {
          setDialog(null);
          if (kind === 'accept') {
            toast.success('Photo accepted');
            const req = `/jobs/${jobId}/requirements`;
            if (routeExists(req)) navigate(req);
          } else if (kind === 'flag') toast.success('Photo flagged');
          else if (kind === 'release') toast.success('Released for review');
          else toast.success('Serial decision saved');
        }}
      />
    </div>
  );
}

function ReviewPill({ data }: { data: EvidenceViewerResponse }) {
  if (data.reviewStatus === 'accepted') {
    return <StatusPill domain="evidenceReview" value="accepted" title={[data.reviewedByName, data.reviewedAt ? 'accepted' : null].filter(Boolean).join(' ') || undefined} />;
  }
  if (data.reviewStatus === 'superseded') return <Pill tone="n">Superseded</Pill>;
  return <StatusPill domain="evidenceReview" value={data.reviewStatus} />;
}

function SerialPanel({ serial, locked, canDecide, onDialog }: { serial: ViewerSerial; locked: boolean; canDecide: boolean; onDialog: (k: DialogKind) => void }) {
  const pending = serial.status === 'pending_review' || serial.status === 'duplicate';
  return (
    <Panel title="Serial" actions={<StatusPill domain="serial" value={serial.status} />}>
      <div className="stack gap-3">
        <KeyValueList>
          <KeyValue label="Serial" value={<span className="num">{serial.serial}</span>} />
          {serial.decodedValue && serial.decodedValue !== serial.serial ? <KeyValue label="Decoded value" value={<span className="num">{serial.decodedValue}</span>} /> : null}
          <KeyValue label="Captured by" value={serial.captureMethod === 'manual_correction' ? 'Typed by the installer' : `Barcode scan${serial.symbology ? ` (${serial.symbology.toUpperCase()})` : ''}`} />
          {serial.productLabel ? <KeyValue label="Product" value={serial.productLabel} /> : null}
          <KeyValue label="Format check" value={SERIAL_FORMAT_LABELS[serial.formatCheck] ?? serial.formatCheck} />
          {serial.duplicateScope ? (
            <KeyValue label="Duplicate" value={serial.duplicateJobNumber ? `Also on ${serial.duplicateJobNumber}` : serial.duplicateScope === 'platform' ? 'Registered with another company' : 'Already registered'} />
          ) : null}
          {serial.correctionNote ? <KeyValue label="Correction note" value={serial.correctionNote} /> : null}
        </KeyValueList>
        {!locked && canDecide && pending ? (
          <div className="row flex-wrap justify-end gap-2">
            <Button variant="danger" onClick={() => onDialog('serial_reject')}>
              Reject serial
            </Button>
            <Button variant="primary" icon={Check} onClick={() => onDialog('serial_accept')}>
              Accept serial
            </Button>
          </div>
        ) : null}
        {!locked && canDecide && serial.status === 'on_hold' ? (
          <div className="row justify-end">
            <Button icon={Unlock} onClick={() => onDialog('serial_release')}>
              Release serial
            </Button>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

function DecisionDialog({ kind, data, jobId, onClose, onDone }: { kind: DialogKind; data: EvidenceViewerResponse; jobId: string; onClose: () => void; onDone: (k: Exclude<DialogKind, null>) => void }) {
  const asset = useAssetDecision(jobId, data.assetId);
  const serialDecision = useSerialDecision(jobId);
  const [note, setNote] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!kind) return null;
  const noteRequired =
    kind === 'release' || kind === 'serial_reject' || kind === 'serial_release' || (kind === 'accept' && Boolean(data.allowed.accept.noteRequired)) || (kind === 'flag' && !reasonCode);
  const busy = asset.isPending || serialDecision.isPending;
  const titles: Record<Exclude<DialogKind, null>, string> = {
    accept: 'Accept photo',
    flag: 'Flag issue',
    release: 'Release for review',
    serial_accept: 'Accept serial',
    serial_reject: 'Reject serial',
    serial_release: 'Release serial',
  };
  const descriptions: Partial<Record<Exclude<DialogKind, null>, string>> = {
    accept: data.allowed.accept.noteRequired ? 'The location check is not green. Record why this capture is still acceptable.' : 'The photo counts towards the task once accepted.',
    release: 'The capture returns to normal review. Record why the offline change does not affect it.',
    flag: 'The photo stays on file and is marked for correction.',
    serial_reject: 'The serial no longer counts. Record why.',
    serial_release: 'The serial returns to normal review. Record why.',
  };
  const submit = async () => {
    const trimmed = note.trim();
    if (noteRequired && (trimmed.length < NOTE_MIN || trimmed.length > NOTE_MAX)) {
      setError(`Enter a note of ${NOTE_MIN}–${NOTE_MAX} characters.`);
      return;
    }
    setError(null);
    setProblem(null);
    try {
      if (kind === 'accept' || kind === 'flag' || kind === 'release') {
        await asset.mutateAsync({
          decision: kind,
          note: trimmed || undefined,
          reasonCode: kind === 'flag' && reasonCode ? reasonCode : undefined,
          confirmations: kind === 'accept' && data.allowed.accept.noteRequired ? ['location_exception_reviewed'] : undefined,
          expectedVersion: data.rowVersion,
        });
      } else if (data.serial) {
        await serialDecision.mutateAsync({
          serialId: data.serial.serialId,
          decision: kind === 'serial_accept' ? 'accept' : kind === 'serial_reject' ? 'reject' : 'release',
          note: trimmed || undefined,
          expectedVersion: data.serial.rowVersion,
        });
      }
      setNote('');
      setReasonCode('');
      onDone(kind);
    } catch (e) {
      if (isApiError(e) && e.status === 409) setProblem('Someone else decided this item while you were reviewing it. Close and reload to see the latest state.');
      else if (isApiError(e) && e.fieldErrors.note) setError(e.fieldErrors.note.join(' '));
      else setProblem(isApiError(e) ? e.message : 'The decision couldn’t be saved. Check your connection and try again.');
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      busy={busy}
      title={titles[kind]}
      description={descriptions[kind]}
      size="sm"
      formProps={{
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          void submit();
        },
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant={kind === 'serial_reject' ? 'danger-solid' : 'primary'} pending={busy} pendingLabel="Saving…">
            {titles[kind]}
          </Button>
        </>
      }
    >
      <div className="stack gap-3">
        {kind === 'flag' ? (
          <Field label="Reason" name="reasonCode" hint="Choose a reason, or describe the problem in the note.">
            <Select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} options={FLAG_REASONS} placeholder="Choose a reason" />
          </Field>
        ) : null}
        {kind !== 'serial_accept' && (kind !== 'accept' || noteRequired) ? (
          <Field label={kind === 'accept' ? 'Reviewer note' : 'Note'} name="note" error={error} required={noteRequired} optional={!noteRequired}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} showCount />
          </Field>
        ) : null}
        {problem ? <Alert tone="r">{problem}</Alert> : null}
      </div>
    </Modal>
  );
}
