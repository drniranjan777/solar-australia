import { cn } from '../../cn';
import { formatNumber } from '../../format';
import { Button } from '../actions/Button';

export interface PaginationProps {
  /** 1-based page number. */
  page: number;
  pageSize: number;
  /** Total records when known (offset pagination). */
  total?: number;
  /** Rows on the current page when `total` is unknown (cursor pagination). */
  pageCount?: number;
  onPageChange: (page: number) => void;
  /** Plural noun for the summary ("Showing 1–6 of 52 companies"). */
  noun?: string;
  /** Overrides for cursor pagination. */
  hasPrevious?: boolean;
  hasNext?: boolean;
  /** Render nothing when everything fits on one page. */
  hideWhenSinglePage?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Footer pagination as in C02/S03: "Showing 1–6 of 84 jobs" + Previous / Next. */
export function Pagination({
  page,
  pageSize,
  total,
  pageCount,
  onPageChange,
  noun = 'records',
  hasPrevious,
  hasNext,
  hideWhenSinglePage = false,
  disabled = false,
  className,
}: PaginationProps) {
  const safeSize = Math.max(1, pageSize);
  const lastPage = total !== undefined ? Math.max(1, Math.ceil(total / safeSize)) : undefined;
  const canPrevious = hasPrevious ?? page > 1;
  const canNext = hasNext ?? (lastPage !== undefined ? page < lastPage : false);
  if (hideWhenSinglePage && !canPrevious && !canNext) return null;

  const from = (page - 1) * safeSize + 1;
  const rowsOnPage = total !== undefined ? Math.max(0, Math.min(safeSize, total - (from - 1))) : (pageCount ?? safeSize);
  const to = from + rowsOnPage - 1;
  let summary: string;
  if (total === 0 || rowsOnPage === 0) summary = `No ${noun}`;
  else if (total !== undefined) summary = `Showing ${formatNumber(from)}–${formatNumber(to)} of ${formatNumber(total)} ${noun}`;
  else summary = `Showing ${formatNumber(from)}–${formatNumber(to)} ${noun}`;

  return (
    <nav className={cn('between pagination', className)} aria-label="Pagination">
      <small aria-live="polite">{summary}</small>
      <div className="action">
        <Button disabled={disabled || !canPrevious} onClick={() => onPageChange(page - 1)}>
          Previous
        </Button>
        <Button disabled={disabled || !canNext} onClick={() => onPageChange(page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}
