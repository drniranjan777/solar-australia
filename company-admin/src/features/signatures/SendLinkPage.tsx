import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, ArrowRight, Clock3, Info } from 'lucide-react';
import { isApiError, newIdempotencyKey, openSignedUrl } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  formatAuMobile,
  FormErrorSummary,
  normaliseAuPhone,
  Panel,
  Select,
  SkeletonText,
  TextInput,
  useDebouncedValue,
  useToast,
  type FormErrorItem,
} from '@solara/ui';
import { useCreateSignatureRequest, useLinkOptions, useMessagePreview, usePreviewPage, type CustomerLinkChannel, type LinkOptions } from './api';
import { ttlLabel } from './labels';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FormState {
  name: string;
  email: string;
  mobile: string;
  channel: CustomerLinkChannel | '';
  ttl: number;
}

type Errors = Partial<Record<'name' | 'email' | 'mobile' | 'channel' | 'ttl', string>>;

const FIELD_FROM_API: Record<string, keyof Errors> = {
  'recipient.name': 'name',
  'recipient.email': 'email',
  'recipient.mobile': 'mobile',
  channel: 'channel',
  validForHours: 'ttl',
};

function validate(f: FormState): Errors {
  const e: Errors = {};
  const name = f.name.trim();
  if (name.length < 2 || name.length > 120) e.name = 'Enter the recipient’s name (2–120 characters).';
  if (!f.channel) e.channel = 'Choose how to send the link.';
  const wantsEmail = f.channel === 'email' || f.channel === 'email_and_sms';
  const wantsSms = f.channel === 'sms' || f.channel === 'email_and_sms';
  if (wantsEmail && !EMAIL_RE.test(f.email.trim())) e.email = 'Enter an email address like name@example.com.';
  if (wantsSms && !normaliseAuPhone(f.mobile, 'mobile')) e.mobile = 'Enter an Australian mobile number like 0412 345 678.';
  return e;
}

/** C43 Send a signing link (`/jobs/:jobId/signatures/customer/send`). */
export default function SendLinkPage() {
  const { jobId = '' } = useParams();
  const options = useLinkOptions(jobId);
  if (options.isPending) return <SkeletonText lines={10} />;
  if (options.isError) return <ErrorState error={options.error} thing="the signing link options" onRetry={() => void options.refetch()} />;
  return <SendLinkForm jobId={jobId} options={options.data} />;
}

function SendLinkForm({ jobId, options }: { jobId: string; options: LinkOptions }) {
  const navigate = useNavigate();
  const toast = useToast();
  const canRequest = useCan('signatures.request');
  const send = useCreateSignatureRequest(jobId);
  const previewPage = usePreviewPage(jobId);
  const [form, setForm] = useState<FormState>({
    name: options.recipient.name,
    email: options.recipient.email ?? '',
    mobile: options.recipient.mobileDisplay ?? (options.recipient.mobile ? formatAuMobile(options.recipient.mobile) : ''),
    channel: options.defaultChannel ?? '',
    ttl: options.defaultTtlHours,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());
  const [submitCount, setSubmitCount] = useState(0);

  // A changed form is a different request: never replay the previous key.
  useEffect(() => {
    idempotencyKey.current = newIdempotencyKey();
  }, [form]);

  const previewInput = useDebouncedValue(
    useMemo(() => ({ channel: form.channel || undefined, recipientName: form.name.trim() || undefined, validForHours: form.ttl }), [form.channel, form.name, form.ttl]),
    500,
  );
  const preview = useMessagePreview(jobId, previewInput, true);

  const wantsEmail = form.channel === 'email' || form.channel === 'email_and_sms';
  const wantsSms = form.channel === 'sms' || form.channel === 'email_and_sms';
  const hasActive = !!options.activeLink;
  const blocked = !options.unlocked || !canRequest;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async () => {
    const next = validate(form);
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length) {
      setSubmitCount((n) => n + 1);
      return;
    }
    const name = form.name.trim();
    try {
      const res = await send.mutateAsync({
        input: {
          role: 'customer',
          requestId: options.signatureRequestId,
          channel: form.channel,
          validForHours: form.ttl,
          recipient: { name, email: wantsEmail ? form.email.trim() : null, mobile: wantsSms ? form.mobile.trim() : null },
        },
        idempotencyKey: idempotencyKey.current,
      });
      toast.success(res.replacedPrevious ? `Secure link sent to ${name}. The previous link no longer works.` : `Secure link sent to ${name}.`);
      void navigate(`/jobs/${jobId}/signatures`);
    } catch (e) {
      if (isApiError(e) && Object.keys(e.fieldErrors).length) {
        const mapped: Errors = {};
        for (const [k, v] of Object.entries(e.fieldErrors)) {
          const field = FIELD_FROM_API[k];
          if (field && v[0]) mapped[field] = v[0];
        }
        setErrors(mapped);
        if (!Object.keys(mapped).length) setFormError(e.message);
      } else {
        setFormError(isApiError(e) ? e.message : 'The link couldn’t be sent. Try again.');
      }
    }
  };

  const openPreview = async () => {
    try {
      const res = await previewPage.mutateAsync(previewInput);
      if (res.previewUrl) openSignedUrl(res.previewUrl);
    } catch (e) {
      toast.error(isApiError(e) ? e.message : 'The preview couldn’t be opened. Try again.');
    }
  };

  const summaryItems: FormErrorItem[] = Object.entries(errors).map(([name, message]) => ({ name, message: message! }));
  const p = preview.data;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Customer invitation">
        <div className="stack gap-4">
          {summaryItems.length ? <FormErrorSummary errors={summaryItems} submitCount={submitCount} /> : null}
          {!options.unlocked ? (
            <Alert tone="y" icon={Clock3} title="Professional signatures outstanding">
              {options.lockReason ?? 'Collect the professional declarations before the customer signs.'}
            </Alert>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Recipient" name="name" required error={errors.name} hint="The customer or an approved representative.">
              <TextInput value={form.name} maxLength={120} autoComplete="off" onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label="Channel" name="channel" required error={errors.channel}>
              <Select
                placeholder="Choose a channel"
                value={form.channel}
                onChange={(e) => set('channel', e.target.value as CustomerLinkChannel)}
                options={options.channels.map((c) => ({ value: c.value, label: c.available ? c.label : `${c.label} (${c.unavailableReason ?? 'unavailable'})`, disabled: !c.available }))}
              />
            </Field>
            {wantsEmail ? (
              <Field label="Contact email" name="email" required error={errors.email}>
                <TextInput type="email" value={form.email} maxLength={254} autoComplete="off" onChange={(e) => set('email', e.target.value)} />
              </Field>
            ) : null}
            {wantsSms ? (
              <Field label="Contact mobile" name="mobile" required error={errors.mobile}>
                <TextInput type="tel" inputMode="tel" value={form.mobile} maxLength={16} autoComplete="off" onChange={(e) => set('mobile', e.target.value)} />
              </Field>
            ) : null}
            <Field label="Valid for" name="ttl" required error={errors.ttl}>
              <Select value={String(form.ttl)} onChange={(e) => set('ttl', Number(e.target.value))} options={options.ttlOptionsHours.map((h) => ({ value: String(h), label: ttlLabel(h) }))} />
            </Field>
          </div>
          {hasActive ? (
            <Alert tone="y" icon={Clock3} title="Cancel the previous link">
              This action creates a new single-use link for declaration v{options.declarationVersion}. The link sent earlier stops working.
            </Alert>
          ) : (
            <Alert tone="b" icon={Info} title="Single-use link">
              The link works once for declaration v{options.declarationVersion} and expires after {ttlLabel(form.ttl)}.
            </Alert>
          )}
          {formError ? <Alert tone="r">{formError}</Alert> : null}
          <div className="between">
            <ButtonLink icon={ArrowLeft} to={`/jobs/${jobId}/signatures`}>
              Cancel
            </ButtonLink>
            <Button variant="primary" iconAfter={ArrowRight} onClick={() => void submit()} pending={send.isPending} pendingLabel="Sending…" disabled={blocked}>
              {hasActive ? 'Resend now' : 'Send now'}
            </Button>
          </div>
        </div>
      </Panel>

      <Panel title="Message preview" aria-busy={preview.isFetching || undefined}>
        {preview.isError ? (
          <ErrorState error={preview.error} thing="the message preview" onRetry={() => void preview.refetch()} />
        ) : !p ? (
          <SkeletonText lines={5} />
        ) : !p.templateConfigured ? (
          <Alert tone="r" title="Message template not configured">
            Solara hasn’t published the customer signing message yet, so the preview can’t be shown.
          </Alert>
        ) : (
          <div className="stack gap-3" aria-live="polite">
            <span className="eyebrow">{p.companyName}</span>
            {p.title ? <h2 className="m-0">{p.title}</h2> : null}
            {p.body && wantsEmail ? <p className="m-0 whitespace-pre-line">{p.body}</p> : null}
            {p.smsText && wantsSms ? (
              <div className="stack gap-1">
                <b>SMS</b>
                <p className="m-0 whitespace-pre-line">{p.smsText}</p>
              </div>
            ) : null}
            <div>
              <Button variant="primary" iconAfter={ArrowRight} onClick={() => void openPreview()} pending={previewPage.isPending} pendingLabel="Opening…">
                Preview signing page
              </Button>
            </div>
            <small className="text-caption text-muted">The recipient will verify their identity before signing.</small>
          </div>
        )}
      </Panel>
    </div>
  );
}
