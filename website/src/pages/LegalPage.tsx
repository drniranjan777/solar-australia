import { useEffect, useState } from 'react';
import { api, type LegalDocument } from '../app/api';
import { ContentPage } from '../components/ContentPage';
import { Button, ButtonLink, Notice } from '../components/ui';
import { errorOf } from '../lib/errors';
import { Markdown } from '../lib/markdown';
import { usePage } from '../lib/usePage';

const TITLES = { terms_of_use: 'Terms', privacy_notice: 'Privacy' } as const;
type State = { status: 'loading' } | { status: 'ready'; doc: LegalDocument } | { status: 'unpublished' } | { status: 'failed'; message: string };

/** Shows the version published in Super Admin, the same text people accept when they first sign in. */
export default function LegalPage({ kind }: { kind: keyof typeof TITLES }) {
  usePage(TITLES[kind]);
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setState({ status: 'loading' });
    api.legal(kind, abort.signal).then(
      (doc) => setState({ status: 'ready', doc }),
      (e) => {
        if (abort.signal.aborted) return;
        const err = errorOf(e);
        setState(err.status === 404 ? { status: 'unpublished' } : { status: 'failed', message: err.message });
      },
    );
    return () => abort.abort();
  }, [kind, attempt]);

  const date = state.status === 'ready' && state.doc.effectiveFrom ? new Intl.DateTimeFormat('en-AU', { dateStyle: 'long', timeZone: 'Australia/Sydney' }).format(new Date(state.doc.effectiveFrom)) : null;
  return (
    <ContentPage eyebrow="Legal" title={state.status === 'ready' ? state.doc.title : TITLES[kind]} lead={date ? `In effect from ${date}` : undefined}>
      {state.status === 'ready' && <Markdown source={state.doc.body} />}
      {state.status === 'loading' && <p role="status">Loading…</p>}
      {state.status === 'unpublished' && (
        <>
          <p>We haven’t published this document yet. Contact us if you have a question about it.</p>
          <ButtonLink to="/contact" variant="secondary" className="mt-6">
            Contact us
          </ButtonLink>
        </>
      )}
      {state.status === 'failed' && (
        <div className="space-y-4">
          <Notice>{state.message}</Notice>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}
    </ContentPage>
  );
}
