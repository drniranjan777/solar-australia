import { useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button, Checkbox, Icon, Popover, StatusPill, cn } from '@solara/ui';
import type { ImportStatus } from './api';

/**
 * Multi-select filter chip (S08 "Manufacturer", "Listing status"): a checkbox list in a popover. Matches
 * the FilterSelect chip style; the label shows the choice count once something is selected.
 */
export function MultiFilter({
  label,
  options,
  value,
  onChange,
  emptyText = 'No options',
}: {
  label: string;
  options: ReadonlyArray<{ value: string; label: string; hint?: string }>;
  value: readonly string[];
  onChange: (next: string[]) => void;
  emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const selected = new Set(value);
  const text = value.length === 0 ? label : value.length === 1 ? `${label}: ${options.find((o) => o.value === value[0])?.label ?? value[0]}` : `${label}: ${value.length} selected`;
  const toggle = (v: string) => {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(options.map((o) => o.value).filter((o) => next.has(o)));
  };
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={cn('filter', value.length > 0 && 'on')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{text}</span>
        <Icon icon={ChevronDown} />
      </button>
      <Popover id={id} open={open} onOpenChange={setOpen} anchorRef={anchorRef} placement="bottom-start" aria-label={label} padded>
        <div className="stack" style={{ gap: 8, minWidth: 220, maxHeight: 320, overflowY: 'auto' }}>
          {options.length === 0 ? <small className="mut">{emptyText}</small> : null}
          {options.map((o) => (
            <Checkbox key={o.value} label={o.hint ? `${o.label} (${o.hint})` : o.label} checked={selected.has(o.value)} onChange={() => toggle(o.value)} />
          ))}
          {value.length > 0 ? (
            <div>
              <Button variant="link" onClick={() => onChange([])}>
                Clear
              </Button>
            </div>
          ) : null}
        </div>
      </Popover>
    </>
  );
}

/** Import batch status (icon + text). */
export function ImportStatusPill({ status }: { status: ImportStatus }) {
  return <StatusPill domain="catalogueImport" value={status} />;
}
