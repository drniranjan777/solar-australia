import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Field, fieldId } from './Field';
import { Select } from './Select';
import { TextInput, Textarea } from './TextInput';

describe('fieldId', () => {
  it('derives a stable DOM id from the field name', () => {
    expect(fieldId('email')).toBe('field-email');
    expect(fieldId('site.postcode')).toBe('field-site-postcode');
    expect(fieldId('items.0.quantity')).toBe('field-items-0-quantity');
  });
});

describe('Field', () => {
  it('labels the control and uses the name-based id', () => {
    render(
      <Field label="Work email" name="email">
        <TextInput />
      </Field>,
    );
    const input = screen.getByLabelText('Work email');
    expect(input).toHaveAttribute('id', 'field-email');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-required');
  });

  it('wires hint, error and required state into the control', () => {
    render(
      <Field label="Postcode" name="site.postcode" hint="Four digits" error="Enter a 4-digit postcode." required>
        <TextInput />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: /Postcode/ });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'field-site-postcode-hint field-site-postcode-error');
    expect(input).toHaveAccessibleDescription('Four digits Enter a 4-digit postcode.');
    expect(document.getElementById('field-site-postcode-error')).toHaveTextContent('Enter a 4-digit postcode.');
    // The visual marker is hidden from assistive technology (aria-required carries the meaning).
    const marker = screen.getByText('*');
    expect(marker).toHaveAttribute('aria-hidden', 'true');
  });

  it('omits the error element when there is no error', () => {
    const { container } = render(
      <Field label="Notes" name="notes" error="">
        <Textarea />
      </Field>,
    );
    expect(container.querySelector('.field-error')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Notes' })).not.toHaveAttribute('aria-invalid');
  });

  it('keeps an explicit aria-describedby alongside the field ids', () => {
    render(
      <>
        <p id="extra">Extra help</p>
        <Field label="State" name="state" hint="Where the system is installed">
          <Select aria-describedby="extra" options={[{ value: 'VIC', label: 'VIC' }]} placeholder="Choose a state" />
        </Field>
      </>,
    );
    const select = screen.getByRole('combobox', { name: 'State' });
    expect(select).toHaveAttribute('aria-describedby', 'field-state-hint extra');
  });

  it('passes disabled to the control', () => {
    render(
      <Field label="ABN" name="abn" disabled>
        <TextInput />
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: 'ABN' })).toBeDisabled();
  });
});
