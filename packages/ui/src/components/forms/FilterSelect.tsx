import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../cn';
import { Icon, type IconComponent } from '../display/Icon';
import { Menu } from '../overlays/Menu';

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterSelectProps {
  /** Filter name ("Status"). Shown as "Status: Active" when a value is chosen. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The first option is the reset choice ("All statuses"). */
  options: readonly FilterOption[];
  icon?: IconComponent;
  className?: string;
  /** Extra content after the label (a count). */
  children?: ReactNode;
}

/** Prototype `.filter` chip that opens a single-choice menu (menuitemradio). */
export function FilterSelect({ label, value, onChange, options, icon, className, children }: FilterSelectProps) {
  const current = options.find((option) => option.value === value);
  const isDefault = !current || current === options[0];
  const text = isDefault ? (current?.label ?? label) : `${label}: ${current.label}`;
  return (
    <Menu
      label={label}
      placement="bottom-start"
      items={options.map((option) => ({
        type: 'radio' as const,
        id: option.value || '__all',
        label: option.label,
        checked: option.value === value,
        onSelect: () => onChange(option.value),
      }))}
      trigger={(props) => (
        <button type="button" className={cn('filter', !isDefault && 'on', className)} aria-label={`${label}: ${current?.label ?? text}`} {...props}>
          {icon ? <Icon icon={icon} /> : null}
          <span>{text}</span>
          {children}
          <Icon icon={ChevronDown} />
        </button>
      )}
    />
  );
}
