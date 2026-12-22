import { forwardRef, type ReactNode, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../cn';
import { Icon } from '../display/Icon';
import { useFieldControl } from './Field';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  options?: readonly SelectOption[];
  /** First empty option ("Choose a state"). Selecting it gives "" (fails a required check). */
  placeholder?: string;
  cellClassName?: string;
  children?: ReactNode;
}

/** Native select in a `.cell` with the chevron icon (register compatible). */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(props, ref) {
  const { options, placeholder, cellClassName, className, invalid, children, ...rest } = useFieldControl(props);
  return (
    <div className={cn('cell cell-select', cellClassName)} data-invalid={invalid || undefined} data-disabled={rest.disabled || undefined}>
      <select ref={ref} className={cn('cell-input', className)} {...rest}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options?.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
        {children}
      </select>
      <Icon icon={ChevronDown} />
    </div>
  );
});
