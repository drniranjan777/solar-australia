import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShieldCheck } from 'lucide-react';
import { Alert, Button, Field, Modal, OtpInput, PasswordInput } from '@solara/ui';
import { useAuth } from '@solara/api-client/react';
import { useAuthEndpoints } from '../api/authEndpoints';
import { readError, type AuthError } from '../api/errors';
import { MESSAGES, otpSchema } from '../lib/validation';
import { TermsGate } from '../terms/TermsGate';

/** Thrown by useStepUp() when the person closes "Confirm it's you" without confirming. */
export class StepUpCancelledError extends Error {
  readonly code = 'STEP_UP_CANCELLED';
  constructor() {
    super('Confirmation was cancelled.');
    this.name = 'StepUpCancelledError';
  }
}

export function isStepUpCancelled(error: unknown): error is StepUpCancelledError {
  return error instanceof StepUpCancelledError;
}

export type StepUpRunner = <T>(action: () => Promise<T>) => Promise<T>;

const StepUpContext = createContext<StepUpRunner | null>(null);

/**
 * `useStepUp()(action)`: runs the action; when the API answers 403 `STEP_UP_REQUIRED` it asks for the current
 * password, or the authenticator code while the server uses one ("Confirm it's you"), calls `POST /auth/step-up`, then retries the action once.
 */
export function useStepUp(): StepUpRunner {
  const runner = useContext(StepUpContext);
  if (!runner) throw new Error('useStepUp must be used inside <StepUpProvider>.');
  return runner;
}

interface Waiter {
  resolve: () => void;
  reject: (error: unknown) => void;
}

const codeSchema = z.object({ value: otpSchema(MESSAGES.otp) });
const passwordSchema = z.object({ value: z.string().min(1, MESSAGES.password).max(128, MESSAGES.passwordMax) });

export function StepUpProvider({ children }: { children: ReactNode }) {
  const endpoints = useAuthEndpoints();
  const byPassword = !useAuth().me?.session.webMfaEnabled;
  const [open, setOpen] = useState(false);
  const waiters = useRef<Waiter[]>([]);
  const prompt = useRef<Promise<void> | null>(null);

  const requestConfirmation = useCallback((): Promise<void> => {
    // Concurrent actions share one prompt.
    if (prompt.current) return prompt.current;
    const promise = new Promise<void>((resolve, reject) => {
      waiters.current.push({ resolve, reject });
    });
    prompt.current = promise;
    setOpen(true);
    return promise;
  }, []);

  const settle = useCallback((outcome: { ok: true } | { ok: false; error: unknown }) => {
    const pending = waiters.current;
    waiters.current = [];
    prompt.current = null;
    setOpen(false);
    for (const waiter of pending) {
      if (outcome.ok) waiter.resolve();
      else waiter.reject(outcome.error);
    }
  }, []);

  const runner = useCallback<StepUpRunner>(
    async <T,>(action: () => Promise<T>): Promise<T> => {
      try {
        return await action();
      } catch (error) {
        if (readError(error).code !== 'STEP_UP_REQUIRED') throw error;
        await requestConfirmation();
        return action();
      }
    },
    [requestConfirmation],
  );

  const value = useMemo(() => runner, [runner]);

  return (
    <StepUpContext.Provider value={value}>
      {/* BRD p2-52: the terms step replaces the portal while the session still has to accept the current terms. */}
      <TermsGate>{children}</TermsGate>
      <StepUpDialog
        key={byPassword ? 'password' : 'code'}
        open={open}
        byPassword={byPassword}
        onConfirm={async (value) => {
          await endpoints.stepUp(byPassword ? { password: value } : { otp: value });
          settle({ ok: true });
        }}
        onCancel={() => settle({ ok: false, error: new StepUpCancelledError() })}
      />
    </StepUpContext.Provider>
  );
}

interface StepUpDialogProps {
  open: boolean;
  /** Asks for the account password instead of an authenticator code. */
  byPassword: boolean;
  onConfirm: (value: string) => Promise<void>;
  onCancel: () => void;
}

function StepUpDialog({ open, byPassword, onConfirm, onCancel }: StepUpDialogProps) {
  const [formError, setFormError] = useState<AuthError | null>(null);
  const { control, register, handleSubmit, setError, reset, formState } = useForm<{ value: string }, unknown, { value: string }>({
    resolver: zodResolver(byPassword ? passwordSchema : codeSchema),
    defaultValues: { value: '' },
  });

  const close = () => {
    reset();
    setFormError(null);
    onCancel();
  };

  const submit = handleSubmit(async ({ value }) => {
    setFormError(null);
    try {
      await onConfirm(value);
      reset();
    } catch (error) {
      const info = readError(error);
      if (info.code === 'MFA_CODE_INVALID' || info.code === 'INVALID_CREDENTIALS') {
        setError('value', { type: 'server', message: byPassword ? 'That password is incorrect.' : MESSAGES.codeMismatch }, { shouldFocus: true });
      } else {
        setFormError(info);
      }
    }
  });

  const locked = formError?.code === 'ACCOUNT_LOCKED';

  return (
    <Modal
      open={open}
      onClose={close}
      title="Confirm it’s you"
      description={byPassword ? 'Enter your password to continue.' : 'Enter the 6-digit code from your authenticator app to continue.'}
      size="sm"
      busy={formState.isSubmitting}
      formProps={{ onSubmit: submit }}
      footer={
        <>
          <Button onClick={close} disabled={formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={ShieldCheck} pending={formState.isSubmitting} pendingLabel="Confirming…" disabled={locked}>
            Confirm
          </Button>
        </>
      }
    >
      <div className="stack">
        {formError ? (
          <Alert tone="r" title={locked ? 'Too many attempts' : "We couldn’t confirm it’s you"}>
            {locked ? 'Try again in 15 minutes.' : formError.message}
          </Alert>
        ) : null}
        {byPassword ? (
          <Field label="Password" name="stepUpPassword" error={formState.errors.value?.message} required>
            <PasswordInput {...register('value')} autoComplete="current-password" maxLength={128} disabled={formState.isSubmitting} autoFocus />
          </Field>
        ) : (
          <Field label="Authenticator code" name="stepUpOtp" error={formState.errors.value?.message} required>
            <Controller
              control={control}
              name="value"
              render={({ field }) => <OtpInput ref={field.ref} name={field.name} value={field.value} onChange={field.onChange} onBlur={field.onBlur} autoFocus />}
            />
          </Field>
        )}
      </div>
    </Modal>
  );
}
