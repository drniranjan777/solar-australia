import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Field } from './Field';
import { FormErrorSummary, flattenFieldErrors } from './FormErrorSummary';
import { TextInput } from './TextInput';

describe('flattenFieldErrors', () => {
  it('reads react-hook-form errors including nested and array fields', () => {
    const errors = {
      email: { type: 'required', message: 'Enter an email address.' },
      site: { postcode: { type: 'pattern', message: 'Enter a 4-digit postcode.' } },
      items: [undefined, { quantity: { type: 'min', message: 'Enter 1 or more.' } }],
      tasks: { root: { type: 'min', message: 'Add at least one task.' } },
      root: { serverError: { type: '500', message: 'Server error' } },
    };
    expect(flattenFieldErrors(errors)).toEqual([
      { name: 'email', message: 'Enter an email address.' },
      { name: 'site.postcode', message: 'Enter a 4-digit postcode.' },
      { name: 'items.1.quantity', message: 'Enter 1 or more.' },
      { name: 'tasks', message: 'Add at least one task.' },
    ]);
  });

  it('reads API fieldErrors maps', () => {
    expect(flattenFieldErrors({ abn: ['ABN is not valid.', 'Second message'], name: [] })).toEqual([{ name: 'abn', message: 'ABN is not valid.' }]);
    expect(flattenFieldErrors(null)).toEqual([]);
  });
});

describe('FormErrorSummary', () => {
  it('summarises errors and links each one to its field', async () => {
    const user = userEvent.setup();
    const errors = { email: { message: 'Enter an email address.' }, postcode: { message: 'Enter a 4-digit postcode.' } };
    render(
      <form>
        <FormErrorSummary errors={errors} />
        <Field label="Email" name="email" error={errors.email.message}>
          <TextInput />
        </Field>
        <Field label="Postcode" name="postcode" error={errors.postcode.message}>
          <TextInput />
        </Field>
      </form>,
    );
    const summary = screen.getByRole('alert');
    expect(summary).toHaveTextContent('Fix 2 fields before continuing');
    const link = screen.getByRole('link', { name: 'Enter a 4-digit postcode.' });
    expect(link).toHaveAttribute('href', '#field-postcode');
    await user.click(link);
    expect(screen.getByRole('textbox', { name: 'Postcode' })).toHaveFocus();
  });

  it('uses the singular for one field and renders nothing without errors', () => {
    const { rerender, container } = render(<FormErrorSummary errors={{ email: 'Enter an email address.' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Fix 1 field before continuing');
    rerender(<FormErrorSummary errors={{}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('takes focus after each submit', () => {
    const errors = { email: 'Enter an email address.' };
    const { rerender } = render(<FormErrorSummary errors={errors} submitCount={0} />);
    expect(screen.getByRole('alert')).not.toHaveFocus();
    rerender(<FormErrorSummary errors={errors} submitCount={1} />);
    expect(screen.getByRole('alert')).toHaveFocus();
  });
});
