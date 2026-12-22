import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { DateRangePicker, FilterSelect } from '@solara/ui';
import { presetOf, presetRange, rangeError, rangeLabel, type IsoRange, type RangePreset } from './range';

export interface RangeControlProps {
  range: IsoRange;
  today: string;
  presets: ReadonlyArray<{ value: RangePreset; label: string }>;
  onChange: (range: IsoRange) => void;
  maxDays?: number;
}

/**
 * C01/C27 date range: a preset select ("Month to date", "Last month", ...) and, for Custom, a range
 * picker. Invalid custom ranges show the inline error and are not applied.
 */
export function RangeControl({ range, today, presets, onChange, maxDays = 366 }: RangeControlProps) {
  const current = presetOf(range, today, presets);
  const [custom, setCustom] = useState(current === 'custom');
  const [error, setError] = useState<string | null>(null);
  const preset: RangePreset = custom ? 'custom' : current;

  return (
    <div className="stack gap-1">
      <div className="row flex-wrap gap-2">
        <FilterSelect
          label="Period"
          icon={CalendarDays}
          value={preset}
          onChange={(v) => {
            const next = v as RangePreset;
            setError(null);
            if (next === 'custom') {
              setCustom(true);
              return;
            }
            setCustom(false);
            onChange(presetRange(next, today));
          }}
          options={presets.map((p) => ({ value: p.value, label: p.label }))}
        />
        {preset === 'custom' ? (
          <DateRangePicker
            label="Dates"
            variant="button"
            clearable={false}
            max={today}
            value={{ from: range.from, to: range.to }}
            onChange={(r) => {
              if (!r.from || !r.to) return;
              const problem = rangeError({ from: r.from, to: r.to }, maxDays);
              setError(problem);
              if (!problem) onChange({ from: r.from, to: r.to });
            }}
          />
        ) : (
          <span className="text-caption text-muted self-center" aria-live="polite">
            {rangeLabel(range)}
          </span>
        )}
      </div>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
