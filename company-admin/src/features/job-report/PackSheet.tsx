import { KeyValue, KeyValueList, Logo, Photo } from '@solara/ui';
import type { PackCover, PackState } from './api';
import { PackStatePill, SIGNATURE_DOCS_LABEL } from './labels';

export interface PackSheetProps {
  cover: PackCover;
  state: PackState;
  coverUrl: string | null;
  /** Diagonal DRAFT mark (UI-JW-10) for unapproved revisions. */
  watermark?: boolean;
}

/**
 * Cover page of the evidence pack (C19 / C48 `.sheet`): the same frozen fields the PDF cover prints.
 * Indicative STCs show only for a verified rule; otherwise "Not available" (never an invented figure).
 */
export function PackSheet({ cover, state, coverUrl, watermark = false }: PackSheetProps) {
  return (
    <div className="sheet" style={{ position: 'relative', overflow: 'hidden' }} data-testid="pack-sheet">
      {watermark ? (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            fontSize: 72,
            fontWeight: 700,
            letterSpacing: 8,
            color: 'var(--color-tone-y, #b7791f)',
            opacity: 0.12,
            transform: 'rotate(-24deg)',
            pointerEvents: 'none',
          }}
        >
          DRAFT
        </span>
      ) : null}
      <div className="between">
        <Logo />
        <PackStatePill state={state} />
      </div>
      <div className="gap" />
      <div className="eyebrow">Installation report / {cover.jobNumber}</div>
      <div className="big">{cover.jobName}</div>
      <p>{cover.siteAddress}</p>
      <div className="gap" />
      <Photo src={coverUrl} alt={`Site evidence cover photo for ${cover.jobNumber}`} height={154} unavailableText="No accepted site photo yet" />
      <KeyValueList>
        <KeyValue label="Installer" value={cover.leadInstallerName ?? 'Not assigned'} />
        <KeyValue label="System" value={cover.systemLabel} />
        <KeyValue label="Serials" value={`${cover.serialsAccepted} of ${cover.serialsRequired}`} />
        <KeyValue label="Signatures and COES" value={SIGNATURE_DOCS_LABEL[cover.signaturesDocsStatus] ?? cover.signaturesDocsStatus} />
        <KeyValue label="Indicative STCs" value={cover.indicativeStcs === null ? 'Not available' : cover.indicativeStcs} />
      </KeyValueList>
      {watermark ? <span className="visually-hidden">Draft preview: this revision is not approved.</span> : null}
    </div>
  );
}
