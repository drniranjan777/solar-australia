import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { BriefcaseBusiness, ContactRound, RefreshCcw, Search } from 'lucide-react';
import {
  Alert,
  Button,
  Icon,
  Mark,
  Modal,
  StatusPill,
  modifierKeyLabel,
  useDebouncedValue,
  useHotkey,
} from '@solara/ui';
import { formatDate } from '@solara/ui/format';
import {
  SEARCH_DEBOUNCE_MS,
  SEARCH_MIN_CHARS,
  useGlobalSearch,
  type SearchCustomerHit,
  type SearchJobHit,
} from '../shellApi';

export const PALETTE_PLACEHOLDER = 'Search jobs or customers…';
export const PALETTE_TITLE = 'Search jobs and customers';
export const DEFAULT_WIZARD_STEP = 'customer';

/** Where a job hit opens: the workspace, or the wizard step of a draft (company-admin-1 §0.1). */
export function jobHref(job: Pick<SearchJobHit, 'id' | 'status' | 'wizardStep'>): string {
  const id = encodeURIComponent(job.id);
  if (job.status === 'draft') return `/jobs/${id}/edit/${encodeURIComponent(job.wizardStep ?? DEFAULT_WIZARD_STEP)}`;
  return `/jobs/${id}`;
}

export function customerHref(customer: Pick<SearchCustomerHit, 'id'>): string {
  return `/customers/${encodeURIComponent(customer.id)}`;
}

/** "{suburb} • {installationDate}" for a job hit. */
function jobCaption(job: SearchJobHit): string {
  return [job.suburb, job.installationDate ? formatDate(job.installationDate) : null].filter(Boolean).join(' • ');
}

/** "{suburb} • latest {jobNumber}" for a customer hit. */
function customerCaption(customer: SearchCustomerHit): string {
  return [customer.suburb, customer.latestJobNumber ? `latest ${customer.latestJobNumber}` : null].filter(Boolean).join(' • ');
}

type PaletteOption = { kind: 'job'; hit: SearchJobHit; href: string } | { kind: 'customer'; hit: SearchCustomerHit; href: string };

export interface CommandPaletteProps {
  /** The user may search jobs (`jobs.read`; the API applies the scope). */
  canSearchJobs: boolean;
  /** The user may search customers (`customers.read`). */
  canSearchCustomers: boolean;
}

/**
 * Header search slot and global command palette (company-admin-1 §0.1). Opens on a click, ⌘K / Ctrl K,
 * or `/` when focus is not in a field. Searches from two characters, debounced 300 ms, via
 * `GET /search?q=&limit=5`, showing "Jobs" and "Customers" groups; ↑/↓ move, Enter opens, Esc closes.
 */
export function CommandPalette({ canSearchJobs, canSearchCustomers }: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useHotkey('mod+k', () => setOpen(true));
  useHotkey('/', () => setOpen(true), { allowInInputs: false });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="slot search-slot row cursor-pointer text-left"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K /"
        onClick={() => setOpen(true)}
      >
        <Icon icon={Search} />
        <span className="truncate">{PALETTE_PLACEHOLDER}</span>
        <kbd aria-hidden="true">{`${modifierKeyLabel()} K`}</kbd>
      </button>
      {open ? (
        <PaletteDialog
          onClose={() => setOpen(false)}
          returnFocus={triggerRef}
          canSearchJobs={canSearchJobs}
          canSearchCustomers={canSearchCustomers}
        />
      ) : null}
    </>
  );
}

interface PaletteDialogProps extends CommandPaletteProps {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}

function PaletteDialog({ onClose, returnFocus, canSearchJobs, canSearchCustomers }: PaletteDialogProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listboxId = `${baseId}-results`;
  const optionId = (index: number) => `${baseId}-option-${index}`;
  const [text, setText] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const trimmed = text.trim();
  const query = useDebouncedValue(trimmed, SEARCH_DEBOUNCE_MS);
  const searchable = query.length >= SEARCH_MIN_CHARS;
  const search = useGlobalSearch(searchable ? query : '');
  const settled = trimmed === query;

  const { jobs, customers, options } = useMemo(() => {
    const data = searchable && search.data ? search.data : { jobs: [], customers: [] };
    const jobHits = canSearchJobs ? data.jobs : [];
    const customerHits = canSearchCustomers ? data.customers : [];
    const all: PaletteOption[] = [
      ...jobHits.map((hit) => ({ kind: 'job' as const, hit, href: jobHref(hit) })),
      ...customerHits.map((hit) => ({ kind: 'customer' as const, hit, href: customerHref(hit) })),
    ];
    return { jobs: jobHits, customers: customerHits, options: all };
  }, [searchable, search.data, canSearchJobs, canSearchCustomers]);

  useEffect(() => {
    setActiveIndex(0);
  }, [options]);

  const pending = trimmed.length >= SEARCH_MIN_CHARS && (!settled || search.isFetching);

  const go = (href: string) => {
    onClose();
    void navigate(href);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => (current + delta + options.length) % options.length);
    } else if (event.key === 'Home' && options.length > 0) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End' && options.length > 0) {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = options[activeIndex];
      if (option && settled) go(option.href);
    }
  };

  let status: string | null = null;
  if (trimmed.length < SEARCH_MIN_CHARS) status = 'Type at least two characters to search.';
  else if (pending && options.length === 0) status = 'Searching…';
  else if (searchable && search.isSuccess && options.length === 0) status = `No jobs or customers match ‘${query}’.`;

  const renderOption = (option: PaletteOption, index: number) => {
    const active = index === activeIndex;
    const common = {
      id: optionId(index),
      role: 'option' as const,
      'aria-selected': active,
      'data-active': active || undefined,
      className: 'option',
      onMouseEnter: () => setActiveIndex(index),
      onMouseDown: (event: MouseEvent) => event.preventDefault(),
      onClick: () => go(option.href),
    };
    if (option.kind === 'job') {
      const job = option.hit;
      const caption = jobCaption(job);
      return (
        <div key={`job-${job.id}`} {...common}>
          <span className="row" style={{ gap: 12, minWidth: 0 }}>
            <Mark icon={BriefcaseBusiness} size="sm" />
            <span className="option-text">
              <b>{[job.jobNumber, job.name].filter(Boolean).join(' ')}</b>
              {caption ? <small>{caption}</small> : null}
            </span>
          </span>
          {job.status ? <StatusPill domain="job" value={job.status} /> : null}
        </div>
      );
    }
    const customer = option.hit;
    const caption = customerCaption(customer);
    return (
      <div key={`customer-${customer.id}`} {...common}>
        <span className="row" style={{ gap: 12, minWidth: 0 }}>
          <Mark icon={ContactRound} size="sm" />
          <span className="option-text">
            <b>{customer.displayName}</b>
            {caption ? <small>{caption}</small> : null}
          </span>
        </span>
      </div>
    );
  };

  return (
    <Modal open onClose={onClose} title={PALETTE_TITLE} size="md" initialFocus={inputRef} returnFocus={returnFocus}>
      <div className="slot row">
        <Icon icon={Search} />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={PALETTE_TITLE}
          aria-autocomplete="list"
          aria-expanded={options.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={options.length > 0 ? optionId(activeIndex) : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={100}
          placeholder={PALETTE_PLACEHOLDER}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <div role="listbox" id={listboxId} className="listbox" aria-label="Search results" aria-busy={pending || undefined}>
        {jobs.length > 0 ? (
          <div role="group" aria-labelledby={`${baseId}-jobs`}>
            <div className="listbox-group" id={`${baseId}-jobs`} role="presentation">
              Jobs
            </div>
            {options.map((option, index) => (option.kind === 'job' ? renderOption(option, index) : null))}
          </div>
        ) : null}
        {customers.length > 0 ? (
          <div role="group" aria-labelledby={`${baseId}-customers`}>
            <div className="listbox-group" id={`${baseId}-customers`} role="presentation">
              Customers
            </div>
            {options.map((option, index) => (option.kind === 'customer' ? renderOption(option, index) : null))}
          </div>
        ) : null}
      </div>
      {searchable && search.isError && settled ? (
        <Alert
          tone="r"
          title="Search is unavailable. Try again."
          actions={
            <Button icon={RefreshCcw} onClick={() => void search.refetch()} pending={search.isFetching} pendingLabel="Trying again…">
              Try again
            </Button>
          }
        />
      ) : status ? (
        <p className="listbox-status" role="status" aria-live="polite">
          {status}
        </p>
      ) : null}
      <div className="between" style={{ marginTop: 6 }}>
        <small className="mut">↑ ↓ to move • Enter to open • Esc to close</small>
        {canSearchJobs && trimmed.length >= SEARCH_MIN_CHARS ? (
          <Button variant="link" onClick={() => go(`/jobs?q=${encodeURIComponent(trimmed)}`)}>
            See all job results
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}
