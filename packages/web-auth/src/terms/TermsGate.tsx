import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck, LogOut } from 'lucide-react';
import { useAuth } from '@solara/api-client/react';
import { Alert, Button, SkeletonText } from '@solara/ui';
import { authKeys, useAuthEndpoints } from '../api/authEndpoints';
import { readError, referenceText, type AuthError } from '../api/errors';
import { AuthPage } from '../components/AuthPage';
import { TermsDocuments } from '../components/TermsDocuments';
import type { MeTerms } from '../types';

/** Me.terms, read defensively (absent on APIs older than the terms change). */
export function meTerms(me: unknown): MeTerms | null {
  const terms = (me as { terms?: MeTerms } | null | undefined)?.terms;
  return terms && typeof terms.required === 'boolean' ? terms : null;
}

/** useAuth() without throwing outside <AuthProvider> (isolated component tests render without one). */
function useOptionalAuth(): ReturnType<typeof useAuth> | null {
  try {
    return useAuth();
  } catch {
    return null;
  }
}

/**
 * BRD p2-52: while the signed-in session still has to accept the current terms (`Me.terms.required`), the portal
 * shows this step instead of its pages. Each document needs its own tick; Accept posts the versions and reloads
 * `Me`. Sign out stays available. Rendered by StepUpProvider, so both shells get it without changes.
 */
export function TermsGate({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const terms = meTerms(auth?.me);
  if (!auth || auth.status !== 'authenticated' || !terms?.required) return <>{children}</>;
  return <TermsStep environment={(auth.me as { environment?: string } | null)?.environment ?? null} />;
}

function TermsStep({ environment }: { environment: string | null }) {
  const auth = useAuth();
  const endpoints = useAuthEndpoints();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: authKeys.terms, queryFn: () => endpoints.getTerms(), retry: false });
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<AuthError | null>(null);
  const [pending, setPending] = useState(false);

  const documents = (query.data?.documents ?? []).filter((d) => !d.accepted);

  const toggle = (id: string, checked: boolean) => {
    setTicked((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFailure(null);
    if (documents.some((d) => !ticked.has(d.id))) {
      setError(documents.length > 1 ? 'Tick each box to accept every document.' : 'Tick the box to accept the terms.');
      return;
    }
    setPending(true);
    try {
      await endpoints.acceptTerms(documents.map((d) => ({ documentId: d.id, bodySha256: d.bodySha256 })));
      await auth.reloadMe();
      await queryClient.invalidateQueries();
    } catch (err) {
      const info = readError(err);
      if (info.code === 'TERMS_CHANGED') {
        setTicked(new Set());
        await query.refetch();
        setFailure({ ...info, message: 'The terms were updated while you were reading. Read the current version and accept it.' });
      } else {
        setFailure(info);
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthPage
      eyebrow="Terms of use"
      title="Review the updated terms"
      description="Read and accept the current terms to continue using Solara. Your acceptance is recorded with the version and time."
      environment={environment}
    >
      {failure ? (
        <Alert tone="r" title="We couldn’t record your acceptance">
          {failure.message}
          {referenceText(failure) ? <small className="reference">{referenceText(failure)}</small> : null}
        </Alert>
      ) : null}
      {query.isPending ? (
        <div aria-busy="true">
          <span className="visually-hidden" role="status">
            Loading the terms…
          </span>
          <SkeletonText lines={6} />
        </div>
      ) : query.isError ? (
        <Alert tone="r" title="We couldn’t load the terms" actions={<Button onClick={() => query.refetch()}>Try again</Button>}>
          {readError(query.error).message}
        </Alert>
      ) : (
        <form className="stack" noValidate onSubmit={submit} aria-label="Accept the terms">
          <TermsDocuments documents={documents} accepted={ticked} onToggle={toggle} error={error} disabled={pending} />
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Button type="submit" variant="primary" icon={FileCheck} pending={pending} pendingLabel="Accepting…">
              Accept and continue
            </Button>
            <Button icon={LogOut} onClick={() => void auth.signOut()} disabled={pending}>
              Sign out
            </Button>
          </div>
        </form>
      )}
    </AuthPage>
  );
}
