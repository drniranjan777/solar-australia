import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { cn } from '../../cn';
import { formatNumber } from '../../format';

export interface TabItem {
  id: string;
  label: ReactNode;
  /** Count shown after the label ("All jobs 84"). */
  count?: number;
  disabled?: boolean;
}

export interface TabsProps {
  items: readonly TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** Accessible name for the tab list. */
  label: string;
  /** `automatic` selects on arrow keys; `manual` waits for Enter/Space (use for slow panels). */
  activation?: 'automatic' | 'manual';
  /** Content of the selected tab; rendered inside role="tabpanel". */
  children?: ReactNode;
  className?: string;
  panelClassName?: string;
}

/** ARIA tabs with the prototype underline style (`.tabs`, `.on`). Arrow keys, Home and End move between tabs. */
export function Tabs({ items, value, onChange, label, activation = 'automatic', children, className, panelClassName }: TabsProps) {
  const baseId = useId();
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const enabled = items.filter((item) => !item.disabled);
  const selected = items.find((item) => item.id === value) ?? enabled[0];

  const focusTab = (id: string) => {
    refs.current.get(id)?.focus();
    if (activation === 'automatic') onChange(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const index = enabled.findIndex((item) => item.id === id);
    if (index < 0) return;
    let target: TabItem | undefined;
    if (event.key === 'ArrowRight') target = enabled[(index + 1) % enabled.length];
    else if (event.key === 'ArrowLeft') target = enabled[(index - 1 + enabled.length) % enabled.length];
    else if (event.key === 'Home') target = enabled[0];
    else if (event.key === 'End') target = enabled[enabled.length - 1];
    if (target) {
      event.preventDefault();
      focusTab(target.id);
    }
  };

  const tabId = (id: string) => `${baseId}-tab-${id}`;
  const panelId = (id: string) => `${baseId}-panel-${id}`;

  return (
    <>
      <div role="tablist" aria-label={label} className={cn('tabs', className)}>
        {items.map((item) => {
          const isSelected = item.id === selected?.id;
          return (
            <button
              key={item.id}
              ref={(node) => {
                if (node) refs.current.set(item.id, node);
                else refs.current.delete(item.id);
              }}
              type="button"
              role="tab"
              id={tabId(item.id)}
              aria-selected={isSelected}
              aria-controls={children !== undefined ? panelId(item.id) : undefined}
              tabIndex={isSelected ? 0 : -1}
              disabled={item.disabled}
              className={cn(isSelected && 'on')}
              onClick={() => onChange(item.id)}
              onKeyDown={(event) => onKeyDown(event, item.id)}
            >
              {item.label}
              {item.count !== undefined ? <span className="tab-count">{formatNumber(item.count)}</span> : null}
            </button>
          );
        })}
      </div>
      {children !== undefined && selected ? (
        <div role="tabpanel" id={panelId(selected.id)} aria-labelledby={tabId(selected.id)} tabIndex={0} className={cn('tab-panel', panelClassName)}>
          {children}
        </div>
      ) : null}
    </>
  );
}

export interface LinkTabItem {
  /** Target, may include a query string ("/jobs?tab=drafts"). */
  to: string;
  label: ReactNode;
  count?: number;
  /** Force the active state (otherwise derived from the location). */
  active?: boolean;
  /** Match the path exactly. Default true. */
  end?: boolean;
}

export interface LinkTabsProps {
  items: readonly LinkTabItem[];
  /** Accessible name for the navigation landmark. */
  label: string;
  className?: string;
}

/** True when `to` matches the location: same path (exact or as a prefix) and every query parameter in `to`. */
export function linkMatchesLocation(to: string, location: { pathname: string; search: string }, end = true): boolean {
  const [path = '', query = ''] = to.split('?');
  const normalise = (value: string) => (value.length > 1 ? value.replace(/\/+$/, '') : value);
  const current = normalise(location.pathname);
  const target = normalise(path);
  const pathMatches = end ? current === target : current === target || current.startsWith(`${target}/`);
  if (!pathMatches) return false;
  if (!query) return true;
  const wanted = new URLSearchParams(query);
  const actual = new URLSearchParams(location.search);
  for (const [key, value] of wanted) {
    if (actual.get(key) !== value) return false;
  }
  return true;
}

/**
 * Router tabs (`.tabs` of links with aria-current="page"), used when each tab is its own URL or
 * query-string state. Query strings in `to` are part of the match.
 */
export function LinkTabs({ items, label, className }: LinkTabsProps) {
  const location = useLocation();
  const flags = items.map((item) => item.active ?? linkMatchesLocation(item.to, location, item.end ?? true));
  // A bare path ("/jobs") must not stay active when a sibling with a query ("/jobs?tab=drafts") matches.
  const specific = items.map((item, index) => flags[index] && item.to.includes('?'));
  const anySpecific = specific.some(Boolean);
  return (
    <nav aria-label={label}>
      <div className={cn('tabs', className)}>
        {items.map((item, index) => {
          const isActive = Boolean(flags[index]) && (item.active !== undefined || !anySpecific || Boolean(specific[index]));
          return (
            <Link key={item.to} to={item.to} className={cn(isActive && 'on')} aria-current={isActive ? 'page' : undefined}>
              {item.label}
              {item.count !== undefined ? <span className="tab-count">{formatNumber(item.count)}</span> : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
