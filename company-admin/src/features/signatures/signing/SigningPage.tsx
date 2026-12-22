import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, CircleCheck, Clock4, FileText, Flag, Info, LockKeyhole, Mail, Send } from 'lucide-react';
import { isApiError, type ApiError } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';
import { Alert, Button, Checkbox, Field, formatLongDate, formatTime, KeyValue, KeyValueList, Logo, Mark, OtpInput, Panel, Pill, Select, SkeletonText, Textarea } from '@solara/ui';
import type { SigningComplete, SigningSummary } from '../api';
import { meetsMinimumInk, SignaturePad, type SignaturePadHandle, type Stroke } from './SignaturePad';

type Step = 'review' | 'sign' | 'cleared' | 'change' | 'complete' | 'closed' | 'unavailable';
type Unavailable = 'generic' | 'locked' | 'changed';
type ClosedVariant = 'plain' | 'change' | 'renewal';

const UNUSABLE_CODES = new Set(['SIGNING_TOKEN_INVALID', 'SIGNING_LINK_EXPIRED', 'SIGNING_LINK_REVOKED', 'LINK_USED', 'LINK_EXPIRED', 'LINK_CLOSED', 'LINK_LOCKED', 'NOT_FOUND']);

/** M54 variant for an API error, or null when the error is not about the link itself. */
function unusableVariant(e: unknown): Unavailable | null {
  if (!isApiError(e)) return null;
  if (e.code === 'LINK_LOCKED') return 'locked';
  if (e.code === 'DOCUMENT_CHANGED') return 'changed';
  if (e.status === 410 || e.status === 404 || UNUSABLE_CODES.has(e.code)) return 'generic';
  if (e.status === 401 && e.code !== 'SIGNING_SESSION_REQUIRED') return 'generic';
  return null;
}

const TITLES: Record<Step | 'verify', string> = {
  verify: 'Verify it’s you',
  review: 'Review your installation',
  sign: 'Sign your declaration',
  cleared: 'Sign again',
  change: 'Tell us what looks wrong',
  complete: 'Signing complete',
  closed: 'Session closed',
  unavailable: 'Signing link unavailable',
};

function BrandHeader() {
  return (
    <header className="between py-3">
      <Logo />
      <Pill tone="g" icon={LockKeyhole}>
        Secure link
      </Pill>
    </header>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--bg,#f4f7f8)]">
      <main className="mx-auto flex max-w-[560px] flex-col gap-4 px-4 pb-10" id="main">
        <BrandHeader />
        {children}
      </main>
    </div>
  );
}

function Heading({ title, sub }: { title: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stack gap-1">
      <h1 className="big m-0" tabIndex={-1} data-step-heading>
        {title}
      </h1>
      {sub ? <p className="m-0 text-muted">{sub}</p> : null}
    </div>
  );
}

/**
 * Public customer signing page `/sign/:token` (M19–M21, M39–M41, M54 on the web): verify by one-time
 * code, review, sign or ask for a change, then a private exit. No portal shell, no staff session;
 * every call goes to `/signing/{token}/*` with the restricted HttpOnly session cookie.
 */
export default function SigningPage() {
  const { token = '' } = useParams();
  // The hand-over URL carries ?mode=handover (signatures.service handoverUrl), so the copy is right even
  // when the summary could not be loaded.
  const [search] = useSearchParams();
  const client = useApiClient();
  const qc = useQueryClient();
  const [step, setStep] = useState<Step>('review');
  const [unavailable, setUnavailable] = useState<Unavailable>('generic');
  const [closedVariant, setClosedVariant] = useState<ClosedVariant>('plain');
  const [complete, setComplete] = useState<SigningComplete | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [consent, setConsent] = useState(false);
  const closedSent = useRef(false);

  const summary = useQuery({
    queryKey: ['signing', token],
    queryFn: () => client.request<SigningSummary>(`/signing/${encodeURIComponent(token)}`),
    retry: false,
    refetchOnWindowFocus: false,
    enabled: step !== 'closed' && step !== 'unavailable' && step !== 'complete',
  });

  const fail = useCallback((variant: Unavailable) => {
    qc.removeQueries({ queryKey: ['signing', token] });
    setStrokes([]);
    setUnavailable(variant);
    setStep('unavailable');
  }, [qc, token]);

  useEffect(() => {
    if (summary.isError) {
      const v = unusableVariant(summary.error);
      if (v) fail(v);
    }
  }, [summary.isError, summary.error, fail]);

  const data = summary.data;
  const verifying = !!data && data.state === 'verify';
  const visibleStep: Step | 'verify' = step === 'review' && verifying ? 'verify' : step;

  useEffect(() => {
    document.title = `${TITLES[visibleStep]} • Solara`;
    document.querySelector<HTMLElement>('[data-step-heading]')?.focus();
  }, [visibleStep]);

  const close = useCallback(
    async (variant: ClosedVariant, skipCall = false) => {
      qc.removeQueries({ queryKey: ['signing', token] });
      setStrokes([]);
      setConsent(false);
      setComplete(null);
      setClosedVariant(variant);
      setStep('closed');
      window.history.replaceState(null, '', '/sign/closed');
      if (skipCall || closedSent.current) return;
      closedSent.current = true;
      // Offline: the session is closed locally and the server session expires by TTL.
      await client.request<void>(`/signing/${encodeURIComponent(token)}/close`, { method: 'POST' }).catch(() => undefined);
    },
    [client, qc, token],
  );

  // Idle timeout (15 min on the web, the shorter customer-mode limit in handover; 2 min on completion) → M41.
  const idleMinutes = step === 'complete' ? 2 : (data?.idleMinutes ?? 15);
  const idleActive = step !== 'closed' && step !== 'unavailable' && (!!data || step === 'complete');
  useEffect(() => {
    if (!idleActive) return;
    let timer = window.setTimeout(() => void close('plain'), idleMinutes * 60_000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void close('plain'), idleMinutes * 60_000);
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [idleActive, idleMinutes, close]);

  if (step === 'unavailable') return <UnavailableScreen token={token} variant={unavailable} onSent={() => void close('renewal', true)} />;
  if (step === 'closed') return <ClosedScreen variant={closedVariant} />;
  if (step === 'complete' && complete) return <CompleteScreen result={complete} onClose={() => void close('plain')} />;

  if (summary.isPending) {
    return (
      <Shell>
        <SkeletonText lines={8} />
      </Shell>
    );
  }
  if (summary.isError || !data) {
    if (unusableVariant(summary.error)) return null;
    return (
      <Shell>
        <Alert tone="r" title="We couldn’t load your installation" actions={<Button onClick={() => void summary.refetch()}>Try again</Button>}>
          {search.get('mode') === 'handover' || data?.mode === 'handover' ? 'No connection. Hand the device back to your installer.' : 'Refresh to try again.'}
        </Alert>
      </Shell>
    );
  }
  if (data.state === 'signed' || data.state === 'declined' || data.state === 'closed') return <ClosedScreen variant="plain" />;

  if (verifying) return <VerifyScreen token={token} summary={data} onVerified={() => void summary.refetch()} onUnusable={fail} />;

  if (step === 'change') return <ChangeScreen token={token} summary={data} onBack={() => setStep('review')} onSent={() => void close('change', true)} onUnusable={fail} onSessionLost={() => void summary.refetch()} />;

  if (step === 'cleared') {
    return (
      <Shell>
        <Heading title="Sign again" sub={`${data.jobNumber ?? ''} / Declaration v${data.declaration?.version ?? ''}`} />
        <p className="m-0">You have cleared the signature. Review the declaration before signing again.</p>
        <div className="grid h-[200px] place-items-center rounded-lg border border-dashed bg-white text-muted" aria-hidden="true">
          Sign here
        </div>
        <Alert tone="y" title="A signature is required">
          The previous drawing has been removed from this draft.
        </Alert>
        <Button
          variant="primary"
          block
          onClick={() => {
            setConsent(false);
            setStep('sign');
          }}
        >
          Return to declaration
        </Button>
      </Shell>
    );
  }

  if (step === 'sign') {
    return (
      <SignScreen
        token={token}
        summary={data}
        strokes={strokes}
        setStrokes={setStrokes}
        consent={consent}
        setConsent={setConsent}
        onReview={() => setStep('review')}
        onCleared={() => {
          setStrokes([]);
          setStep('cleared');
        }}
        onDone={(res) => {
          setStrokes([]);
          setComplete(res);
          setStep('complete');
          qc.removeQueries({ queryKey: ['signing', token] });
        }}
        onUnusable={fail}
        onSessionLost={() => void summary.refetch()}
      />
    );
  }

  return <ReviewScreen token={token} summary={data} onSign={() => setStep('sign')} onChange={() => setStep('change')} />;
}

// ------------------------------------------------------------------ verify
function VerifyScreen({ token, summary, onVerified, onUnusable }: { token: string; summary: SigningSummary; onVerified: () => void; onUnusable: (v: Unavailable) => void }) {
  const client = useApiClient();
  const [channel, setChannel] = useState<'email' | 'sms'>((summary.codeSentTo ?? summary.verificationChannels[0]?.type ?? 'email') as 'email' | 'sms');
  const [sentTo, setSentTo] = useState<string | null>(summary.codeSentTo ? (summary.verificationChannels.find((c) => c.type === summary.codeSentTo)?.masked ?? null) : null);
  const [resendAt, setResendAt] = useState<number>(summary.resendAvailableAt ? new Date(summary.resendAvailableAt).getTime() : 0);
  const [now, setNow] = useState(Date.now());
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null);

  useEffect(() => {
    if (resendAt <= now) return;
    const t = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(t);
  }, [resendAt, now]);

  if (!summary.verificationChannels.length) {
    return (
      <Shell>
        <Heading title="Verify it’s you" sub={`Prepared by ${summary.tenantTradingName}`} />
        <Alert tone="r" title="We can’t send you a code">
          This link has no email address or mobile number to verify. Ask your installer to check your contact details and send a new link.
        </Alert>
      </Shell>
    );
  }

  const handle = (e: unknown, fallback: string) => {
    const v = unusableVariant(e);
    if (v) return onUnusable(v);
    if (isApiError(e) && e.code === 'INVALID_CODE') {
      const left = Number((e.details as { attemptsLeft?: number } | undefined)?.attemptsLeft);
      setError(Number.isFinite(left) ? `That code is incorrect. ${left} ${left === 1 ? 'attempt' : 'attempts'} left.` : 'That code is incorrect.');
      return;
    }
    setError(isApiError(e) && e.status !== 0 ? e.message : fallback);
  };

  const send = async () => {
    setBusy('send');
    setError(null);
    try {
      await client.request<void>(`/signing/${encodeURIComponent(token)}/verification-code`, { method: 'POST', body: { channel } });
      setSentTo(summary.verificationChannels.find((c) => c.type === channel)?.masked ?? null);
      setResendAt(Date.now() + 60_000);
      setNow(Date.now());
    } catch (e) {
      handle(e, 'The code wasn’t sent. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const verify = async (digits = code) => {
    if (digits.length !== 6) {
      setError('Enter the 6-digit code.');
      return;
    }
    setBusy('verify');
    setError(null);
    try {
      await client.request<void>(`/signing/${encodeURIComponent(token)}/verify`, { method: 'POST', body: { code: digits } });
      onVerified();
    } catch (e) {
      setCode('');
      handle(e, 'The code wasn’t checked. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  return (
    <Shell>
      <Heading title="Verify it’s you" sub={`Prepared by ${summary.tenantTradingName}`} />
      <p className="m-0">For your privacy, we’ll send a one-time code before showing your installation record.</p>
      <Panel title="Send a code">
        <div className="stack gap-3">
          <fieldset className="stack gap-2">
            <legend className="font-bold">Send the code to</legend>
            {summary.verificationChannels.map((c) => (
              <label key={c.type} className="row gap-2">
                <input type="radio" name="otp-channel" value={c.type} checked={channel === c.type} onChange={() => setChannel(c.type as 'email' | 'sms')} />
                {c.type === 'email' ? `Email ${c.masked}` : `SMS ${c.masked}`}
              </label>
            ))}
          </fieldset>
          <Button icon={Send} onClick={() => void send()} pending={busy === 'send'} pendingLabel="Sending…" disabled={wait > 0 || summary.codeSendsLeft === 0}>
            {sentTo ? (wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code') : 'Send code'}
          </Button>
          {summary.codeSendsLeft === 0 ? <small className="text-muted">No more codes can be sent for this link. Ask your installer for a new link.</small> : null}
        </div>
      </Panel>
      {sentTo ? (
        <Panel title="Enter your code">
          <form
            className="stack gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <p className="m-0" aria-live="polite">
              We sent a 6-digit code to {sentTo}. It expires in a few minutes.
            </p>
            <Field label="One-time code" name="code" error={error ?? undefined} required>
              <OtpInput value={code} onChange={setCode} onComplete={(d) => void verify(d)} autoFocus />
            </Field>
            <Button type="submit" variant="primary" icon={Check} pending={busy === 'verify'} pendingLabel="Checking…" block>
              Verify
            </Button>
          </form>
        </Panel>
      ) : error ? (
        <Alert tone="r">{error}</Alert>
      ) : null}
    </Shell>
  );
}

// ------------------------------------------------------------------ review (M19)
function ReviewScreen({ token, summary, onSign, onChange }: { token: string; summary: SigningSummary; onSign: () => void; onChange: () => void }) {
  const client = useApiClient();
  const [docError, setDocError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const d = summary.declaration;
  const preview = summary.mode === 'preview';

  const openDocument = async () => {
    const win = window.open('', '_blank');
    setOpening(true);
    setDocError(null);
    try {
      const res = await client.raw(`/signing/${encodeURIComponent(token)}/document`, { method: 'GET', headers: { Accept: 'application/pdf' } });
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      if (win) {
        win.opener = null;
        win.location.href = url;
      } else {
        window.location.assign(url);
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      win?.close();
      setDocError('The full declaration couldn’t be opened. Try again.');
    } finally {
      setOpening(false);
    }
  };

  return (
    <Shell>
      {preview ? (
        <Alert tone="b" icon={Info} title="Preview">
          This is how the customer will see the signing page. Signing is turned off in the preview.
        </Alert>
      ) : null}
      <Heading title="Review your installation" sub={`Prepared by ${summary.tenantTradingName}`} />
      <Panel title={summary.jobName ?? summary.jobNumber ?? 'Your installation'}>
        <KeyValueList>
          <KeyValue label="Customer" value={summary.customerName ?? '—'} />
          <KeyValue label="Address" value={summary.addressShort ?? '—'} />
          {summary.hasSolar ? <KeyValue label="Solar" value={summary.solarKw ? `${summary.solarKw} kW` : 'Capacity not entered'} /> : null}
          {summary.hasStorage ? <KeyValue label="Storage" value={summary.storageKwh ? `${summary.storageKwh} kWh` : 'Capacity not entered'} /> : null}
          <KeyValue label="Installed" value={summary.installationDate ? formatLongDate(summary.installationDate, { timeZone: summary.timezone ?? undefined }) : '—'} />
        </KeyValueList>
        {summary.equipment.length ? (
          <ul className="mt-3 mb-0 pl-5">
            {summary.equipment.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        ) : null}
      </Panel>
      {d ? (
        <Panel title={`Declaration • v${d.version}`}>
          <div className="stack gap-2">
            <p className="m-0 whitespace-pre-line">{d.summaryText}</p>
            {d.hasFullDocument ? (
              <div>
                <Button variant="link" icon={FileText} onClick={() => void openDocument()} pending={opening} pendingLabel="Opening…">
                  Read the full declaration
                </Button>
              </div>
            ) : null}
            {docError ? <Alert tone="r">{docError}</Alert> : null}
          </div>
        </Panel>
      ) : (
        <Alert tone="r" title="Declaration wording not configured">
          This declaration can’t be signed yet. Your installer has been told; they will send a new link.
        </Alert>
      )}
      {summary.privacyNotice ? (
        <details className="panel p-4">
          <summary className="font-bold">{summary.privacyNotice.title}</summary>
          <p className="mb-0 whitespace-pre-line">{summary.privacyNotice.body}</p>
        </details>
      ) : null}
      {summary.locked ? (
        <Alert tone="y" title="Not ready to sign">
          Your installer’s team still needs to sign their declarations. You can review the details now and sign once they’re done.
        </Alert>
      ) : null}
      <div className="stack gap-2">
        <Button variant="primary" iconAfter={ArrowRight} block onClick={onSign} disabled={!d || preview || summary.locked}>
          Continue to sign
        </Button>
        <Button icon={Flag} block onClick={onChange} disabled={preview}>
          Details are incorrect
        </Button>
      </div>
    </Shell>
  );
}

// ------------------------------------------------------------------ sign (M20)
interface SignProps {
  token: string;
  summary: SigningSummary;
  strokes: Stroke[];
  setStrokes: (s: Stroke[]) => void;
  consent: boolean;
  setConsent: (v: boolean) => void;
  onReview: () => void;
  onCleared: () => void;
  onDone: (res: SigningComplete) => void;
  onUnusable: (v: Unavailable) => void;
  onSessionLost: () => void;
}

function SignScreen({ token, summary, strokes, setStrokes, consent, setConsent, onReview, onCleared, onDone, onUnusable, onSessionLost }: SignProps) {
  const client = useApiClient();
  const pad = useRef<SignaturePadHandle>(null);
  const hintId = useId();
  const [now, setNow] = useState(() => new Date());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = summary.declaration!;
  const tz = summary.timezone ?? 'Australia/Melbourne';
  const enoughInk = meetsMinimumInk(strokes, summary.minInk);

  useEffect(() => {
    if (submitting) return;
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, [submitting]);

  const submit = async () => {
    if (!consent) return setError('Tick the consent box to sign.');
    if (!enoughInk) return setError('Your signature is too short. Sign again using more of the box.');
    const png = pad.current?.toPng();
    if (!png) return setError('Your browser couldn’t save the signature. Try another browser.');
    setSubmitting(true);
    setError(null);
    const signedAt = new Date();
    setNow(signedAt);
    try {
      const res = await client.request<SigningComplete>(`/signing/${encodeURIComponent(token)}/signature`, {
        method: 'POST',
        body: {
          consent: true,
          consentTextVersion: d.consentTextVersion,
          documentHash: d.documentHash,
          strokes,
          imagePng: png,
          signedAtClient: signedAt.toISOString(),
          clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      });
      onDone(res);
    } catch (e) {
      const v = unusableVariant(e);
      if (v) return onUnusable(v);
      if (isApiError(e) && e.code === 'SIGNING_SESSION_REQUIRED') return onSessionLost();
      const apiError = e as ApiError;
      const fieldMessage = isApiError(e) ? (e.fieldErrors.strokes?.[0] ?? e.fieldErrors.imagePng?.[0] ?? e.fieldErrors.consent?.[0]) : undefined;
      setError(fieldMessage ?? (isApiError(e) && apiError.status !== 0 ? apiError.message : 'Your signature wasn’t sent. Check your connection and try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Shell>
      <Heading title={summary.signerName ?? summary.customerName ?? 'Your signature'} sub={`${summary.jobName ?? summary.jobNumber ?? ''} / Declaration v${d.version}`} />
      <Alert tone="g" icon={CircleCheck} title="Private signing session">
        Your signature applies only to the installation record you just reviewed.
      </Alert>
      <p className="m-0 text-muted whitespace-pre-line">{d.consentText}</p>
      <Checkbox label="I consent to electronic signing." checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={submitting} />
      <div className="between">
        <b id={hintId}>Sign with your finger</b>
        <Button variant="link" onClick={onCleared} disabled={submitting || !strokes.length}>
          Clear
        </Button>
      </div>
      <SignaturePad ref={pad} strokes={strokes} onChange={setStrokes} disabled={submitting} label="Signature pad: draw your signature with a finger, pen or mouse" describedBy={hintId} />
      <small className="text-muted">
        {formatLongDate(now, { timeZone: tz })} • {formatTime(now, tz, { zone: true })}
      </small>
      {error ? (
        <Alert tone="r" title="Your signature wasn’t sent">
          {error}
        </Alert>
      ) : null}
      <div className="stack gap-2">
        <Button variant="primary" icon={Check} block onClick={() => void submit()} pending={submitting} pendingLabel="Saving…" disabled={!consent || !enoughInk}>
          Confirm and finish
        </Button>
        <Button variant="link" block onClick={onReview} disabled={submitting}>
          Review details
        </Button>
      </div>
    </Shell>
  );
}

// ------------------------------------------------------------------ change request (M39)
function ChangeScreen({ token, summary, onBack, onSent, onUnusable, onSessionLost }: { token: string; summary: SigningSummary; onBack: () => void; onSent: () => void; onUnusable: (v: Unavailable) => void; onSessionLost: () => void }) {
  const client = useApiClient();
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [errors, setErrors] = useState<{ reason?: string; comment?: string }>({});
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const send = async () => {
    const next: typeof errors = {};
    if (!reason) next.reason = 'Choose what looks wrong.';
    if (reason === 'other' && comment.trim().length < 5) next.comment = 'Tell us what needs to change.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSending(true);
    setFailed(null);
    try {
      await client.request<void>(`/signing/${encodeURIComponent(token)}/decline`, { method: 'POST', body: { reasonCode: reason, ...(comment.trim() ? { comment: comment.trim() } : {}) } });
      onSent();
    } catch (e) {
      const v = unusableVariant(e);
      if (v) return onUnusable(v);
      if (isApiError(e) && e.code === 'SIGNING_SESSION_REQUIRED') return onSessionLost();
      if (isApiError(e) && e.fieldErrors.comment) setErrors({ comment: e.fieldErrors.comment[0] });
      else setFailed(isApiError(e) && e.status !== 0 ? e.message : 'Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Shell>
      <Heading title="Tell us what looks wrong" sub="No signature will be recorded." />
      <Field label="Reason" name="reason" required error={errors.reason}>
        <Select placeholder="Choose a reason" value={reason} onChange={(e) => setReason(e.target.value)} options={summary.declineReasons.map((r) => ({ value: r.code, label: r.label }))} disabled={sending} />
      </Field>
      <Field label="Comment" name="comment" optional={reason !== 'other'} required={reason === 'other'} error={errors.comment}>
        <Textarea rows={4} maxLength={500} showCount value={comment} onChange={(e) => setComment(e.target.value)} disabled={sending} />
      </Field>
      <Alert tone="b" icon={Info} title="Your installer will review">
        You will need a new signing request if your installation record changes.
      </Alert>
      {failed ? (
        <Alert tone="r" title="Your request wasn’t sent">
          {failed}
        </Alert>
      ) : null}
      <div className="stack gap-2">
        <Button variant="primary" icon={Send} block onClick={() => void send()} pending={sending} pendingLabel="Sending…">
          Send and close
        </Button>
        <Button variant="link" block onClick={onBack} disabled={sending}>
          Back to summary
        </Button>
      </div>
    </Shell>
  );
}

// ------------------------------------------------------------------ complete (M21)
function CompleteScreen({ result, onClose }: { result: SigningComplete; onClose: () => void }) {
  return (
    <Shell>
      <div className="stack items-center gap-3 pt-6 text-center">
        <Mark icon={CircleCheck} size="lg" />
        <Heading title={`Thank you, ${result.signerFirstName}`} sub="Your signed installation record has been saved." />
      </div>
      <Panel title="Confirmation">
        <KeyValueList>
          <KeyValue label="Reference" value={result.reference} />
          <KeyValue label="Signed at" value={result.signedAtLocal} />
          <KeyValue label="Declaration" value={`v${result.declarationVersion}`} />
          <KeyValue label="Copy sent to" value={result.copySentToMasked ?? 'Ask your installer for a copy'} />
        </KeyValueList>
      </Panel>
      <Alert tone="g" icon={CircleCheck} title="This session has ended">
        The signing link can no longer be used. If you are on the installer’s device, please return it now.
      </Alert>
      <Button icon={LockKeyhole} block onClick={onClose}>
        Close session
      </Button>
    </Shell>
  );
}

// ------------------------------------------------------------------ closed (M41)
export function ClosedScreen({ variant = 'plain' }: { variant?: ClosedVariant }) {
  useEffect(() => {
    document.title = 'Session closed • Solara';
  }, []);
  return (
    <Shell>
      <div className="stack items-center gap-3 pt-6 text-center">
        <Mark icon={LockKeyhole} size="lg" />
        <Heading title="Session closed" sub="Your information is no longer displayed." />
        <p className="m-0">You may close this page. If you are using the installer’s device, return it to them.</p>
      </div>
      {variant === 'change' ? (
        <Alert tone="g" icon={CircleCheck} title="Request sent">
          Your installer will review the details and send a new link if needed.
        </Alert>
      ) : null}
      {variant === 'renewal' ? (
        <Alert tone="g" icon={CircleCheck} title="Request sent">
          If this link was issued to you, your installer has been asked to send a new one.
        </Alert>
      ) : null}
    </Shell>
  );
}

// ------------------------------------------------------------------ unavailable (M54)
const UNAVAILABLE_TEXT: Record<Unavailable, { title: string; sub: string }> = {
  generic: { title: 'This link has expired', sub: 'Ask the installer for a new signing link. For your privacy, the old link no longer opens any records.' },
  locked: { title: 'This link is locked', sub: 'Ask the installer for a new signing link.' },
  changed: { title: 'This record has changed', sub: 'Your installer will send a new link.' },
};

function UnavailableScreen({ token, variant, onSent }: { token: string; variant: Unavailable; onSent: () => void }) {
  const client = useApiClient();
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = UNAVAILABLE_TEXT[variant];

  const request = async () => {
    if (sending) return;
    setSending(true);
    setFailed(false);
    try {
      await client.request<void>(`/signing/${encodeURIComponent(token)}/renewal-requests`, { method: 'POST' });
      onSent();
    } catch {
      setFailed(true);
      setSending(false);
    }
  };

  return (
    <Shell>
      <div className="stack items-center gap-3 pt-6 text-center">
        <Mark icon={Clock4} tone="y" size="lg" />
        <Heading title={text.title} sub={text.sub} />
      </div>
      {failed ? (
        <Alert tone="r" title="Request not sent">
          Check your connection and try again.
        </Alert>
      ) : null}
      <Button variant="primary" icon={Mail} block onClick={() => void request()} pending={sending} pendingLabel="Sending…">
        Request a new link
      </Button>
    </Shell>
  );
}
