import { useMemo, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '../../cn';
import { followHref, useOptionalNavigate } from '../../internal/useOptionalNavigate';
import { Checkbox } from '../forms/Checkbox';
import { Icon } from './Icon';
import { EmptyState, Skeleton } from './States';

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  key: string;
  direction: SortDirection;
}

/** Parses the URL/API form "createdAt:desc" (or "-createdAt") into a sort state. */
export function parseSort(value: string | null | undefined): SortState | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('-')) return { key: trimmed.slice(1), direction: 'desc' };
  const [key, direction] = trimmed.split(':');
  if (!key) return null;
  return { key, direction: direction === 'desc' ? 'desc' : 'asc' };
}

/** Serialises a sort state for the query string: { key: 'createdAt', direction: 'desc' } → "createdAt:desc". */
export function serializeSort(sort: SortState | null | undefined): string {
  return sort ? `${sort.key}:${sort.direction}` : '';
}

/** Next state when a header is activated: a new column starts at its default direction, the same column flips. */
export function nextSort(current: SortState | null | undefined, key: string, firstDirection: SortDirection = 'asc'): SortState {
  if (current && current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' };
  return { key, direction: firstDirection };
}

type SortValue = string | number | boolean | Date | null | undefined;

/**
 * Client-side sort for small, fully loaded lists. Server lists should pass `sort` to the API
 * instead. Nulls sort last; strings use en-AU collation with numeric awareness.
 */
export function sortRows<T>(rows: readonly T[], sort: SortState | null | undefined, accessors: Record<string, (row: T) => SortValue>): T[] {
  const copy = [...rows];
  if (!sort) return copy;
  const accessor = accessors[sort.key];
  if (!accessor) return copy;
  const collator = new Intl.Collator('en-AU', { numeric: true, sensitivity: 'base' });
  const factor = sort.direction === 'asc' ? 1 : -1;
  return copy.sort((a, b) => {
    const left = accessor(a);
    const right = accessor(b);
    if (left === right) return 0;
    if (left === null || left === undefined) return 1;
    if (right === null || right === undefined) return -1;
    if (left instanceof Date && right instanceof Date) return (left.getTime() - right.getTime()) * factor;
    if (typeof left === 'number' && typeof right === 'number') return (left - right) * factor;
    if (typeof left === 'boolean' && typeof right === 'boolean') return (Number(left) - Number(right)) * factor;
    return collator.compare(String(left), String(right)) * factor;
  });
}

export interface TableColumn<T> {
  /** Column id; also the sort key unless `sortKey` is given. */
  id: string;
  header: ReactNode;
  /** Cell renderer. */
  cell: (row: T, index: number) => ReactNode;
  sortable?: boolean;
  sortKey?: string;
  /** First direction when this column becomes the sort column (dates usually start with desc). */
  firstSortDirection?: SortDirection;
  align?: 'left' | 'right' | 'center';
  width?: number | string;
  className?: string;
  /** Hide the header text visually (e.g. an actions column) while keeping it for screen readers. */
  hideHeader?: boolean;
}

export interface TableSelection {
  selectedIds: ReadonlySet<string> | readonly string[];
  onChange: (ids: string[]) => void;
  /** Accessible label for a row checkbox ("Select SL-1048"). */
  rowLabel?: (rowId: string, index: number) => string;
  isSelectable?: (rowId: string, index: number) => boolean;
  /** Header text. Default "Select" (as in the prototype). */
  header?: string;
}

export interface TableProps<T> {
  /** Visually hidden caption naming the table (spec: the panel title). */
  caption: string;
  columns: readonly TableColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T, index: number) => string;
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  /** Makes rows focusable and clickable (Enter activates). */
  onRowClick?: (row: T, event: MouseEvent<HTMLTableRowElement> | KeyboardEvent<HTMLTableRowElement>) => void;
  /** In-app link for a row; Ctrl/⌘-click or middle-click opens it in a new tab. */
  getRowHref?: (row: T, index: number) => string | null | undefined;
  rowClassName?: (row: T, index: number) => string | undefined;
  loading?: boolean;
  /** Skeleton rows while loading. Default 6 (spec §0.6). */
  skeletonRows?: number;
  /** Shown when there are no rows. */
  empty?: ReactNode;
  /** Replaces the body with an error state (e.g. <ErrorState/>). */
  error?: ReactNode;
  /** `small` is the prototype `.smalltable` (11/9 px cell padding). */
  size?: 'default' | 'small';
  /** Keep the header visible while the body scrolls. */
  stickyHeader?: boolean;
  /** Max height for the scroll area when `stickyHeader` is set. */
  maxHeight?: number | string;
  selection?: TableSelection;
  className?: string;
}

const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, label, summary, [role="button"], [role="menuitem"], [role="checkbox"], [role="switch"]';

function isFromInteractiveChild(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>): boolean {
  const target = event.target as HTMLElement | null;
  if (!target || target === event.currentTarget) return false;
  const interactive = target.closest(INTERACTIVE_SELECTOR);
  return Boolean(interactive && event.currentTarget.contains(interactive));
}

/**
 * Data table with the prototype styles: typed columns, sortable headers bound to a sort state
 * (aria-sort), focusable clickable rows (Enter opens), skeleton rows, empty and error states,
 * a visually hidden caption, an optional sticky header and an optional selection column.
 */
export function Table<T>({
  caption,
  columns,
  rows,
  getRowId,
  sort,
  onSortChange,
  onRowClick,
  getRowHref,
  rowClassName,
  loading = false,
  skeletonRows = 6,
  empty,
  error,
  size = 'default',
  stickyHeader = false,
  maxHeight,
  selection,
  className,
}: TableProps<T>) {
  const navigate = useOptionalNavigate();
  const selectedSet = useMemo(() => new Set(selection?.selectedIds ?? []), [selection?.selectedIds]);
  const columnCount = columns.length + (selection ? 1 : 0);
  const interactive = Boolean(onRowClick || getRowHref);

  const ids = rows.map((row, index) => getRowId(row, index));
  const selectableIds = selection ? ids.filter((id, index) => selection.isSelectable?.(id, index) ?? true) : [];
  const selectedCount = selectableIds.filter((id) => selectedSet.has(id)).length;
  const allSelected = selectableIds.length > 0 && selectedCount === selectableIds.length;
  const someSelected = selectedCount > 0 && !allSelected;

  const toggleAll = () => {
    if (!selection) return;
    const others = [...selectedSet].filter((id) => !selectableIds.includes(id));
    selection.onChange(allSelected ? others : [...others, ...selectableIds]);
  };

  const toggleRow = (id: string) => {
    if (!selection) return;
    const next = new Set(selectedSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selection.onChange([...next]);
  };

  const activate = (row: T, index: number, event: MouseEvent<HTMLTableRowElement> | KeyboardEvent<HTMLTableRowElement>, newTab: boolean) => {
    if (onRowClick) {
      onRowClick(row, event);
      return;
    }
    const href = getRowHref?.(row, index);
    if (href) followHref(navigate, href, newTab);
  };

  const wrapStyle: CSSProperties | undefined = stickyHeader && maxHeight !== undefined ? ({ '--table-max-height': typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight } as CSSProperties) : undefined;

  let body: ReactNode;
  if (error) {
    body = (
      <tr>
        <td colSpan={columnCount} className="cell-empty">
          <div style={{ padding: 12 }}>{error}</div>
        </td>
      </tr>
    );
  } else if (loading) {
    body = Array.from({ length: skeletonRows }, (_, rowIndex) => (
      <tr key={`skeleton-${rowIndex}`} aria-hidden="true">
        {selection ? (
          <td className="cell-select skeleton-cell">
            <Skeleton width={18} height={18} />
          </td>
        ) : null}
        {columns.map((column, columnIndex) => (
          <td key={column.id} className="skeleton-cell">
            <Skeleton style={{ width: `${columnIndex === 0 ? 70 : 45 + ((rowIndex + columnIndex) % 4) * 12}%` }} />
          </td>
        ))}
      </tr>
    ));
  } else if (rows.length === 0) {
    body = (
      <tr>
        <td colSpan={columnCount} className="cell-empty">
          {empty ?? <EmptyState title="No records yet" description="Records appear here once they are added." compact />}
        </td>
      </tr>
    );
  } else {
    body = rows.map((row, index) => {
      const id = ids[index] as string;
      const picked = selection ? selectedSet.has(id) : false;
      const href = getRowHref?.(row, index) ?? undefined;
      const clickable = interactive && (Boolean(onRowClick) || Boolean(href));
      return (
        <tr
          key={id}
          className={cn(picked && 'picked', rowClassName?.(row, index))}
          data-go={clickable ? (href ?? '') : undefined}
          tabIndex={clickable ? 0 : undefined}
          onClick={
            clickable
              ? (event) => {
                  if (isFromInteractiveChild(event)) return;
                  activate(row, index, event, event.metaKey || event.ctrlKey);
                }
              : undefined
          }
          onAuxClick={
            clickable && href
              ? (event) => {
                  if (event.button === 1 && !isFromInteractiveChild(event)) followHref(navigate, href, true);
                }
              : undefined
          }
          onKeyDown={
            clickable
              ? (event) => {
                  if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
                  event.preventDefault();
                  activate(row, index, event, event.metaKey || event.ctrlKey);
                }
              : undefined
          }
        >
          {selection ? (
            <td className="cell-select">
              <Checkbox
                aria-label={selection.rowLabel?.(id, index) ?? `Select row ${index + 1}`}
                checked={picked}
                disabled={!(selection.isSelectable?.(id, index) ?? true)}
                onChange={() => toggleRow(id)}
              />
            </td>
          ) : null}
          {columns.map((column) => (
            <td key={column.id} className={cn(column.align && column.align !== 'left' && `align-${column.align}`, column.className)}>
              {column.cell(row, index)}
            </td>
          ))}
        </tr>
      );
    });
  }

  return (
    <div className={cn('table-wrap', stickyHeader && 'sticky-head', className)} style={wrapStyle}>
      <table className={cn(size === 'small' && 'smalltable')} aria-busy={loading || undefined}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {selection ? (
              <th scope="col" className="cell-select">
                <Checkbox aria-label="Select all rows" checked={allSelected} indeterminate={someSelected} disabled={selectableIds.length === 0 || loading} onChange={toggleAll} />
                <span className="visually-hidden">{selection.header ?? 'Select'}</span>
              </th>
            ) : null}
            {columns.map((column) => {
              const key = column.sortKey ?? column.id;
              const sortable = Boolean(column.sortable && onSortChange);
              const active = sortable && sort?.key === key;
              const ariaSort = active ? (sort?.direction === 'asc' ? 'ascending' : 'descending') : undefined;
              const alignClass = column.align && column.align !== 'left' ? `align-${column.align}` : undefined;
              const headerContent = column.hideHeader ? <span className="visually-hidden">{column.header}</span> : column.header;
              return (
                <th key={column.id} scope="col" aria-sort={ariaSort} className={cn(sortable && 'sortable', alignClass)} style={column.width !== undefined ? { width: column.width } : undefined}>
                  {sortable ? (
                    <button type="button" className="sort-btn" onClick={() => onSortChange?.(nextSort(sort, key, column.firstSortDirection))}>
                      {headerContent}
                      <Icon icon={active ? (sort?.direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown} />
                    </button>
                  ) : (
                    headerContent
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>
    </div>
  );
}
