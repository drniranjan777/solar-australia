import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../cn';
import { addDaysIso, formatLongDate, isIsoDate, monthNames, todayIso, toCalendarDate } from '../../format';
import { IconButton } from '../actions/Button';

const WEEKDAYS = [
  { short: 'Mo', long: 'Monday' },
  { short: 'Tu', long: 'Tuesday' },
  { short: 'We', long: 'Wednesday' },
  { short: 'Th', long: 'Thursday' },
  { short: 'Fr', long: 'Friday' },
  { short: 'Sa', long: 'Saturday' },
  { short: 'Su', long: 'Sunday' },
];

function isoOf(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function addMonthsIso(iso: string, months: number): string {
  const date = toCalendarDate(iso);
  if (!date) return iso;
  const target = new Date(Date.UTC(date.year, date.month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return isoOf(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(date.day, lastDay));
}

function clampIso(iso: string, min?: string, max?: string): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

export interface CalendarProps {
  /** Selected date (YYYY-MM-DD). */
  value?: string | null;
  /** Highlighted range (range pickers). */
  range?: { from?: string | null; to?: string | null } | null;
  onSelect: (isoDate: string) => void;
  min?: string;
  max?: string;
  isDateDisabled?: (isoDate: string) => boolean;
  /** Today's date; defaults to today in Australia/Melbourne. */
  today?: string;
  /** Focus the selected (or today's) day on mount. */
  autoFocus?: boolean;
  /** Accessible name for the grid. Default "Choose a date". */
  label?: string;
  className?: string;
}

/**
 * Month grid date picker (Monday first). Keyboard: arrows move by day/week, Home/End to the week's
 * start/end, Page Up/Down by month (Shift for year), Enter or Space selects.
 */
export function Calendar({ value, range, onSelect, min, max, isDateDisabled, today, autoFocus = false, label = 'Choose a date', className }: CalendarProps) {
  const todayValue = today ?? todayIso();
  const initial = clampIso((value && isIsoDate(value) ? value : null) ?? (range?.from && isIsoDate(range.from) ? range.from : null) ?? todayValue, min, max);
  const [focused, setFocused] = useState(initial);
  const gridRef = useRef<HTMLTableElement>(null);
  const shouldFocus = useRef(autoFocus);
  const headingId = useId();

  useEffect(() => {
    if (value && isIsoDate(value)) setFocused(value);
  }, [value]);

  useEffect(() => {
    if (!shouldFocus.current) return;
    shouldFocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`button[data-date="${focused}"]`)?.focus();
  });

  const focusedDate = toCalendarDate(focused) ?? toCalendarDate(todayValue);
  const year = focusedDate?.year ?? 2000;
  const month = focusedDate?.month ?? 1;

  const weeks = useMemo(() => {
    const first = new Date(Date.UTC(year, month - 1, 1));
    const offset = (first.getUTCDay() + 6) % 7;
    const start = isoOf(year, month, 1 - offset);
    return Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, day) => addDaysIso(start, week * 7 + day)));
  }, [year, month]);

  const disabled = (iso: string) => Boolean((min && iso < min) || (max && iso > max) || isDateDisabled?.(iso));
  const rangeFrom = range?.from && isIsoDate(range.from) ? range.from : null;
  const rangeTo = range?.to && isIsoDate(range.to) ? range.to : null;

  const moveTo = (iso: string) => {
    shouldFocus.current = true;
    setFocused(clampIso(iso, min, max));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, iso: string) => {
    const weekday = ((toCalendarDate(iso)?.weekday ?? 1) + 6) % 7;
    let next: string | null = null;
    switch (event.key) {
      case 'ArrowLeft':
        next = addDaysIso(iso, -1);
        break;
      case 'ArrowRight':
        next = addDaysIso(iso, 1);
        break;
      case 'ArrowUp':
        next = addDaysIso(iso, -7);
        break;
      case 'ArrowDown':
        next = addDaysIso(iso, 7);
        break;
      case 'Home':
        next = addDaysIso(iso, -weekday);
        break;
      case 'End':
        next = addDaysIso(iso, 6 - weekday);
        break;
      case 'PageUp':
        next = addMonthsIso(iso, event.shiftKey ? -12 : -1);
        break;
      case 'PageDown':
        next = addMonthsIso(iso, event.shiftKey ? 12 : 1);
        break;
      default:
        return;
    }
    event.preventDefault();
    moveTo(next);
  };

  const monthLabel = `${monthNames.long[month - 1]} ${year}`;

  return (
    <div className={cn('calendar', className)}>
      <div className="calendar-head">
        <IconButton label="Previous month" icon={ChevronLeft} size="sm" onClick={() => moveTo(addMonthsIso(focused, -1))} />
        <span id={headingId} aria-live="polite">
          {monthLabel}
        </span>
        <IconButton label="Next month" icon={ChevronRight} size="sm" onClick={() => moveTo(addMonthsIso(focused, 1))} />
      </div>
      <table ref={gridRef} role="grid" className="calendar-table" aria-labelledby={headingId} aria-label={label}>
        <thead>
          <tr>
            {WEEKDAYS.map((day) => (
              <th key={day.short} scope="col" abbr={day.long}>
                {day.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((iso) => {
                const date = toCalendarDate(iso);
                const outside = date?.month !== month;
                const selected = iso === value || iso === rangeFrom || iso === rangeTo;
                const inRange = Boolean(rangeFrom && rangeTo && iso > rangeFrom && iso < rangeTo);
                const isDisabled = disabled(iso);
                return (
                  <td key={iso} aria-selected={selected || undefined}>
                    <button
                      type="button"
                      className="calendar-day"
                      data-date={iso}
                      data-outside={outside || undefined}
                      data-today={iso === todayValue || undefined}
                      data-selected={selected || undefined}
                      data-in-range={inRange || undefined}
                      aria-current={iso === todayValue ? 'date' : undefined}
                      aria-label={formatLongDate(iso, { weekday: true })}
                      tabIndex={iso === focused ? 0 : -1}
                      disabled={isDisabled}
                      onClick={() => {
                        setFocused(iso);
                        onSelect(iso);
                      }}
                      onKeyDown={(event) => onKeyDown(event, iso)}
                    >
                      {date?.day}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
