import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useMatches } from 'react-router';
import { Bell, BellDot, ChevronRight, PanelLeft, Search, X } from 'lucide-react';
import { cn } from '../../cn';
import { formatNumber } from '../../format';
import { useAsyncOptions, type OptionsLoader } from '../../hooks/useAsyncOptions';
import { modifierKeyLabel, useHotkey } from '../../hooks/useHotkey';
import { followHref, useOptionalNavigate } from '../../internal/useOptionalNavigate';
import { IconButton } from '../actions/Button';
import { Divider } from '../display/Divider';
import { Icon, type IconComponent } from '../display/Icon';
import { Popover } from '../overlays/Popover';
import { useDeskLayout } from './DeskLayout';

export interface HeaderProps {
  /** <Breadcrumb> or <RouteBreadcrumb>. */
  breadcrumb?: ReactNode;
  /** <SearchSlot>. */
  search?: ReactNode;
  /** Right-hand controls (notification button, help). */
  actions?: ReactNode;
  className?: string;
}

/** Sticky 72 px header: sidebar toggle, breadcrumb, search slot and actions. */
export function Header({ breadcrumb, search, actions, className }: HeaderProps) {
  const { toggleSidebar, isDesktop, collapsed, drawerOpen, sidebarId } = useDeskLayout();
  // Spec copy (super-admin-1 §0.3, company-admin-1 §0.1) with the state the button acts on.
  const label = isDesktop ? (collapsed ? 'Expand navigation' : 'Collapse navigation') : drawerOpen ? 'Close navigation' : 'Open navigation';
  return (
    <header className={cn('desk-header', className)}>
      <div className="row">
        <IconButton label={label} icon={PanelLeft} onClick={toggleSidebar} aria-controls={sidebarId} aria-expanded={isDesktop ? !collapsed : drawerOpen} />
        <Divider orientation="vertical" />
        {breadcrumb}
      </div>
      {search || actions ? (
        <div className="action">
          {search}
          {actions}
        </div>
      ) : null}
    </header>
  );
}

export interface BreadcrumbItem {
  label: ReactNode;
  /** Link target; the last item is the current page and is never a link. */
  to?: string;
}

/** Breadcrumb trail: "Super Admin › Platform overview". */
export function Breadcrumb({ items }: { items: readonly BreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="breadcrumb">
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={index}>
              {last ? (
                <b aria-current="page">{item.label}</b>
              ) : item.to ? (
                <Link to={item.to}>{item.label}</Link>
              ) : (
                <span className="mut">{item.label}</span>
              )}
              {last ? null : <Icon icon={ChevronRight} />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

interface TitleHandle {
  title?: string | ((data: unknown) => string | undefined);
}

/**
 * Breadcrumb from the matched routes' `handle.title` (data routers only). The root item is the
 * portal or company name.
 */
export function RouteBreadcrumb({ root, current }: { root: BreadcrumbItem; current?: ReactNode }) {
  const matches = useMatches();
  const items: BreadcrumbItem[] = [root];
  const seen = new Set<string>();
  for (const match of matches) {
    const handle = match.handle as TitleHandle | undefined;
    const title = typeof handle?.title === 'function' ? handle.title(match.data) : handle?.title;
    if (!title || seen.has(match.pathname)) continue;
    seen.add(match.pathname);
    items.push({ label: title, to: match.pathname });
  }
  // A page that serves several screens names the current one once loaded (for example "Payment confirmed").
  if (current && items.length > 1) items[items.length - 1] = { ...items[items.length - 1]!, label: current };
  return <Breadcrumb items={items} />;
}

export interface SearchSlotResult {
  id: string;
  label: string;
  description?: string;
  /** In-app link followed on selection. */
  to?: string;
  icon?: IconComponent;
  /** Group heading ("Jobs", "Customers"). Results with the same group should be adjacent. */
  group?: string;
}

export interface SearchSlotProps {
  /** "Find a company…" / "Search jobs or customers…". */
  placeholder: string;
  /** Accessible name (defaults to the placeholder without the ellipsis). */
  label?: string;
  loadResults: OptionsLoader<SearchSlotResult>;
  /** Called on selection; defaults to navigating to `result.to`. */
  onSelect?: (result: SearchSlotResult) => void;
  /** Enter with no highlighted result (e.g. open the full list filtered by the query). */
  onSubmit?: (query: string) => void;
  /** Minimum characters before searching. Default 2. */
  minChars?: number;
  /** Keyboard shortcut that focuses the field. Default "mod+k" (⌘K / Ctrl+K). */
  hotkey?: string | null;
  emptyMessage?: string;
  className?: string;
}

/** Header search with async results (company quick-find, command palette) and a ⌘K / Ctrl+K shortcut. */
export function SearchSlot({
  placeholder,
  label,
  loadResults,
  onSelect,
  onSubmit,
  minChars = 2,
  hotkey = 'mod+k',
  emptyMessage = 'No matches found',
  className,
}: SearchSlotProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [focused, setFocused] = useState(false);
  const slotRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useOptionalNavigate();
  const baseId = useId();
  const listboxId = `${baseId}-results`;
  const optionId = (index: number) => `${baseId}-result-${index}`;
  const { options: results, status, retry } = useAsyncOptions(loadResults, query, { enabled: open, minChars });
  const trimmed = query.trim();

  useHotkey(hotkey ?? 'mod+k', () => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, { enabled: Boolean(hotkey), allowInInputs: true });

  const reset = () => {
    setQuery('');
    setOpen(false);
    setActiveIndex(-1);
  };

  const select = (result: SearchSlotResult) => {
    reset();
    inputRef.current?.blur();
    if (onSelect) onSelect(result);
    else if (result.to) followHref(navigate, result.to);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (results.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => (current < 0 ? (delta > 0 ? 0 : results.length - 1) : (current + delta + results.length) % results.length));
    } else if (event.key === 'Enter') {
      const result = activeIndex >= 0 ? results[activeIndex] : undefined;
      if (result) {
        event.preventDefault();
        select(result);
      } else if (onSubmit && trimmed) {
        event.preventDefault();
        onSubmit(trimmed);
        reset();
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (open && trimmed) setOpen(false);
      else {
        reset();
        inputRef.current?.blur();
      }
    }
  };

  const accessibleName = label ?? placeholder.replace(/(…|\.\.\.)$/, '');
  const showPopup = open && trimmed.length > 0;
  let statusText: string | null = null;
  if (trimmed.length < minChars) statusText = `Type at least ${minChars} characters to search`;
  else if (status === 'loading') statusText = 'Searching…';
  else if (status === 'success' && results.length === 0) statusText = emptyMessage;

  return (
    <div ref={slotRef} className={cn('slot search-slot', className)} role="search">
      <Icon icon={Search} />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={accessibleName}
        aria-autocomplete="list"
        aria-expanded={showPopup}
        aria-controls={showPopup ? listboxId : undefined}
        aria-activedescendant={showPopup && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-keyshortcuts={hotkey ? 'Control+K Meta+K' : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          setFocused(false);
          if (!slotRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
        }}
        onKeyDown={onKeyDown}
      />
      {query ? (
        <button
          type="button"
          className="iconbtn sm"
          aria-label="Clear search"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            reset();
            inputRef.current?.focus();
          }}
        >
          <Icon icon={X} />
        </button>
      ) : hotkey && !focused ? (
        <kbd aria-hidden="true">{`${modifierKeyLabel()} K`}</kbd>
      ) : null}
      <Popover
        open={showPopup}
        onOpenChange={setOpen}
        anchorRef={slotRef}
        placement="bottom-end"
        role="region"
        aria-label="Search results"
        initialFocus="none"
        closeOnEscape={false}
        returnFocusOnEscape={false}
        onMouseDown={(event) => event.preventDefault()}
        style={{ width: 'min(420px, calc(100vw - 16px))' }}
      >
        <ul role="listbox" id={listboxId} className="listbox" aria-label="Search results">
          {results.map((result, index) => {
            const previous = results[index - 1];
            const heading = result.group && result.group !== previous?.group ? result.group : null;
            return (
              <li key={result.id} role="presentation">
                {heading ? (
                  <div className="listbox-group" aria-hidden="true">
                    {heading}
                  </div>
                ) : null}
                <div
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  className="option"
                  data-active={index === activeIndex || undefined}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => select(result)}
                >
                  {result.icon ? <Icon icon={result.icon} /> : null}
                  <span className="option-text">
                    <b>{result.label}</b>
                    {result.description ? <small>{result.description}</small> : null}
                  </span>
                  {result.group ? <span className="visually-hidden">{`, ${result.group}`}</span> : null}
                </div>
              </li>
            );
          })}
        </ul>
        {statusText ? (
          <p className="listbox-status" role="status">
            {statusText}
          </p>
        ) : null}
        {status === 'error' ? (
          <div className="listbox-status between" role="alert">
            <span>{'We couldn’t load results.'}</span>
            <button type="button" className="btn link" onClick={retry}>
              Try again
            </button>
          </div>
        ) : null}
      </Popover>
    </div>
  );
}

export interface NotificationButtonProps {
  /** Unread notifications. */
  count: number;
  /** Notifications page. */
  to?: string;
  onClick?: () => void;
}

/** Header bell: bell-dot with a count badge when there are unread notifications. */
export function NotificationButton({ count, to, onClick }: NotificationButtonProps) {
  const label = count > 0 ? `Notifications, ${formatNumber(count)} unread` : 'Notifications';
  const content = (
    <>
      <Icon icon={count > 0 ? BellDot : Bell} />
      {count > 0 ? (
        <span className="notif-count" aria-hidden="true">
          {count > 99 ? '99+' : formatNumber(count)}
        </span>
      ) : null}
    </>
  );
  if (to) {
    return (
      <Link to={to} className="btn icon-only" aria-label={label} onClick={onClick}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" className="btn icon-only" aria-label={label} onClick={onClick}>
      {content}
    </button>
  );
}
