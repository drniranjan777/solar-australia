import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { Building2, Search } from 'lucide-react';
import {
  Button,
  ErrorState,
  Icon,
  Mark,
  Modal,
  StatusPill,
  modifierKeyLabel,
  useDebouncedValue,
  useHotkey,
} from '@solara/ui';
import { useCompanyQuickFind, type CompanyQuickFindItem } from '../shellApi';

const PLACEHOLDER = 'Find a company…';

/** Builds the "{State} • {code}" caption of a result. */
function caption(company: CompanyQuickFindItem): string {
  return [company.state, company.code].filter(Boolean).join(' • ');
}

/**
 * Header search slot (super-admin-1 §0.3): click or ⌘/Ctrl+K opens the Company quick-find modal.
 * Up to 8 results from `GET /platform/companies?q=&pageSize=8`; ↑/↓ move, Enter opens `/companies/:id`.
 */
export function CompanyQuickFind() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useHotkey('mod+k', () => setOpen(true));

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="slot search-slot row cursor-pointer text-left"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setOpen(true)}
      >
        <Icon icon={Search} />
        <span>{PLACEHOLDER}</span>
        <kbd aria-hidden="true">{`${modifierKeyLabel()} K`}</kbd>
      </button>
      {open ? <QuickFindDialog onClose={() => setOpen(false)} returnFocus={triggerRef} /> : null}
    </>
  );
}

interface QuickFindDialogProps {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}

function QuickFindDialog({ onClose, returnFocus }: QuickFindDialogProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listboxId = `${baseId}-results`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
  const [text, setText] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const query = useDebouncedValue(text.trim(), 250);
  const search = useCompanyQuickFind(query);
  const results = query ? (search.data ?? []) : [];
  const pending = text.trim() !== query || search.isFetching;

  useEffect(() => {
    setActiveIndex(0);
  }, [search.data, query]);

  const open = (company: CompanyQuickFindItem) => {
    onClose();
    void navigate(`/companies/${encodeURIComponent(company.id)}`);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => (current + delta + results.length) % results.length);
    } else if (event.key === 'Home' && results.length > 0) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End' && results.length > 0) {
      event.preventDefault();
      setActiveIndex(results.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const company = results[activeIndex];
      if (company && !pending) open(company);
    }
  };

  let status: string | null = null;
  if (!text.trim()) status = 'Search by trading name, legal name, ABN or company code.';
  else if (pending && results.length === 0) status = 'Searching…';
  else if (search.isSuccess && results.length === 0) status = `No companies match “${query}”.`;

  return (
    <Modal open onClose={onClose} title="Find a company" size="sm" initialFocus={inputRef} returnFocus={returnFocus}>
      <div className="slot row">
        <Icon icon={Search} />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Find a company"
          aria-autocomplete="list"
          aria-expanded={results.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={results.length > 0 ? optionId(activeIndex) : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={PLACEHOLDER}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <ul role="listbox" id={listboxId} className="listbox" aria-label="Companies" aria-busy={pending || undefined}>
        {results.map((company, index) => (
          <li
            key={company.id}
            id={optionId(index)}
            role="option"
            aria-selected={index === activeIndex}
            data-active={index === activeIndex || undefined}
            className="option"
            onMouseEnter={() => setActiveIndex(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => open(company)}
          >
            <span className="row" style={{ gap: 12, minWidth: 0 }}>
              <Mark icon={Building2} size="sm" />
              <span style={{ display: 'grid', minWidth: 0 }}>
                <b className="truncate">{company.tradingName}</b>
                {caption(company) ? <small className="truncate">{caption(company)}</small> : null}
              </span>
            </span>
            {company.status ? <StatusPill domain="company" value={company.status} /> : null}
          </li>
        ))}
      </ul>
      {search.isError && query ? (
        <ErrorState error={search.error} thing="companies" onRetry={() => void search.refetch()} retrying={search.isFetching} />
      ) : status ? (
        <p className="listbox-status" role="status" aria-live="polite">
          {status}
        </p>
      ) : null}
      {query ? (
        <div className="between" style={{ marginTop: 6 }}>
          <small className="mut">↑ ↓ to move • Enter to open</small>
          <Button
            variant="link"
            onClick={() => {
              onClose();
              void navigate(`/companies?q=${encodeURIComponent(query)}`);
            }}
          >
            View all results
          </Button>
        </div>
      ) : null}
    </Modal>
  );
}
