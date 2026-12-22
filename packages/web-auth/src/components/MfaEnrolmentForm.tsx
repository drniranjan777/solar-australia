import { useId, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Copy, ShieldCheck } from 'lucide-react';
import { Button, Field, FormErrorSummary, KeyValue, OtpInput, SkeletonText, type IconComponent } from '@solara/ui';
import type { MfaEnrolment } from '../types';
import { MESSAGES, otpSchema } from '../lib/validation';
import { QrCode } from './QrCode';

/** "JBSWY3DPEHPK3PXP" → "JBSW Y3DP EHPK 3PXP" (easier to type into an authenticator app). */
export function formatSecret(secret: string): string {
  return secret.replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');
}

export interface MfaEnrolmentFormProps {
  /** The pending enrolment (QR + key for an authenticator app, masked mobile for SMS). */
  enrolment: MfaEnrolment | null;
  /** True while the enrolment is being created. */
  loading?: boolean;
  /** Shown instead of the form when creating the enrolment failed. */
  loadError?: ReactNode;
  /**
   * Receives the 6-digit code (digits only). Return (or resolve to) a message to show it as the code field's error,
   * e.g. "That code didn't match. Try again.".
   */
  onSubmit: (code: string) => void | string | null | Promise<void | string | null>;
  submitLabel?: string;
  submitIcon?: IconComponent;
  pending?: boolean;
  /** Form-level error (lockout, network). */
  formError?: ReactNode;
  /** Secondary button(s) shown left of the submit button ("Back", "Cancel"). */
  secondaryAction?: ReactNode;
  /** Field name prefix so two forms on a page keep unique ids. */
  idPrefix?: string;
}

/**
 * Multi-factor enrolment step (invitation acceptance, C37 "Set up {method}"): QR code from `otpauthUri`, the manual
 * key, and the 6-digit verification code. SMS enrolments show the masked mobile instead.
 */
export function MfaEnrolmentForm({
  enrolment,
  loading = false,
  loadError,
  onSubmit,
  submitLabel = 'Verify',
  submitIcon = ShieldCheck,
  pending = false,
  formError,
  secondaryAction,
  idPrefix = 'mfa',
}: MfaEnrolmentFormProps) {
  const isSms = enrolment?.method === 'sms';
  const codeMessage = isSms ? 'Enter the 6-digit code from your text message.' : MESSAGES.otp;
  const schema = z.object({ code: otpSchema(codeMessage) });
  const codeName = `${idPrefix}Code`;
  const { control, handleSubmit, setError, formState } = useForm<{ code: string }, unknown, { code: string }>({
    resolver: zodResolver(schema),
    defaultValues: { code: '' },
  });
  const [copied, setCopied] = useState(false);
  const instructionsId = `${idPrefix}-instructions-${useId().replace(/[^A-Za-z0-9]/g, '')}`;

  if (loadError) return <>{loadError}</>;
  if (loading || !enrolment) {
    return (
      <div aria-busy="true" aria-live="polite">
        <span className="visually-hidden">Preparing multi-factor verification…</span>
        <SkeletonText lines={4} />
      </div>
    );
  }

  const copySecret = async () => {
    if (!enrolment.secret || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(enrolment.secret.replace(/\s+/g, ''));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const summaryErrors = formState.errors.code?.message ? [{ name: codeName, message: formState.errors.code.message }] : [];

  return (
    <form className="stack" noValidate onSubmit={handleSubmit(async (values) => {
        const message = await onSubmit(values.code);
        if (typeof message === 'string' && message) setError('code', { type: 'server', message }, { shouldFocus: true });
      })} aria-describedby={instructionsId}>
      <FormErrorSummary errors={summaryErrors} submitCount={formState.submitCount} />
      {formError}
      {isSms ? (
        <p id={instructionsId} style={{ margin: 0 }}>
          We’ve sent a 6-digit code to <b>{enrolment.maskedMobile ?? 'your mobile'}</b>. Enter it below to finish setting up SMS codes.
        </p>
      ) : (
        <>
          <p id={instructionsId} style={{ margin: 0 }}>
            Scan the QR code with your authenticator app, or enter the key manually. Then enter the 6-digit code the app shows.
          </p>
          <div className="row" style={{ alignItems: 'flex-start', gap: 20, flexWrap: 'wrap' }}>
            {enrolment.otpauthUri ? <QrCode value={enrolment.otpauthUri} alt="QR code to add Solara to your authenticator app" /> : null}
            {enrolment.secret ? (
              <div className="stack" style={{ gap: 8, flex: 1, minWidth: 200 }}>
                <KeyValue label="Manual key" value={<code data-testid="mfa-secret">{formatSecret(enrolment.secret)}</code>} />
                <div className="row" style={{ gap: 8 }}>
                  <Button icon={Copy} onClick={copySecret}>
                    Copy key
                  </Button>
                  <span role="status" className="mut" style={{ fontSize: 12 }}>
                    {copied ? 'Key copied.' : ''}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        </>
      )}
      <Field label={isSms ? 'Code from your text message' : 'Verification code'} name={codeName} error={formState.errors.code?.message} required>
        <Controller
          control={control}
          name="code"
          render={({ field }) => (
            <OtpInput ref={field.ref} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} disabled={pending} />
          )}
        />
      </Field>
      <div className="between">
        <div className="row">{secondaryAction}</div>
        <Button type="submit" variant="primary" icon={submitIcon} pending={pending} pendingLabel="Checking…">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
