import { useId } from 'react';
import { Checkbox, formatLongDate } from '@solara/ui';
import type { TermsDocument } from '../types';

export interface TermsDocumentsProps {
  documents: readonly TermsDocument[];
  /** Ids of the versions ticked so far. */
  accepted: ReadonlySet<string>;
  onToggle: (documentId: string, checked: boolean) => void;
  /** Shown under the list when a version is not ticked yet. */
  error?: string | null;
  disabled?: boolean;
  /** Heading level of each document title (default 2). */
  headingLevel?: 2 | 3;
}

/** "I have read and accept the Terms of use (version 2)". */
export function acceptanceLabel(doc: Pick<TermsDocument, 'kindLabel' | 'versionNo'>): string {
  return `I have read and accept the ${doc.kindLabel} (version ${doc.versionNo})`;
}

/**
 * The published terms with one acceptance checkbox each (BRD p2-52). The text is shown as plain text (never
 * HTML) in a keyboard-scrollable region; the checkboxes are native inputs with visible focus.
 */
export function TermsDocuments({ documents, accepted, onToggle, error, disabled, headingLevel = 2 }: TermsDocumentsProps) {
  const errorId = useId();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className="stack" role="group" aria-label="Terms to accept" aria-describedby={error ? errorId : undefined}>
      {documents.map((doc) => {
        const textId = `terms-text-${doc.id}`;
        return (
          <section key={doc.id} className="stack" aria-labelledby={`${textId}-title`}>
            <div>
              <Heading id={`${textId}-title`} style={{ margin: 0, fontSize: '1rem' }}>
                {doc.title}
              </Heading>
              <small>
                {doc.kindLabel} · version {doc.versionNo} · effective {formatLongDate(doc.effectiveFrom)}
              </small>
            </div>
            <div
              id={textId}
              role="region"
              aria-label={`${doc.title}, full text`}
              tabIndex={0}
              className="panel"
              style={{ maxHeight: '16rem', overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '12px 14px', margin: 0 }}
            >
              {doc.body}
            </div>
            <Checkbox
              name={`accept-${doc.id}`}
              checked={accepted.has(doc.id)}
              onChange={(event) => onToggle(doc.id, event.currentTarget.checked)}
              disabled={disabled}
              label={acceptanceLabel(doc)}
              aria-describedby={error && !accepted.has(doc.id) ? errorId : undefined}
              aria-invalid={error && !accepted.has(doc.id) ? true : undefined}
            />
          </section>
        );
      })}
      {error ? (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
