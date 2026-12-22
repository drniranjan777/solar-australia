import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog, UnsavedChangesDialog } from './ConfirmDialog';

describe('ConfirmDialog', () => {
  it('requires a reason before confirming', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDialog
        open
        onClose={onClose}
        onConfirm={onConfirm}
        title="Request resubmission?"
        confirmLabel="Request resubmission"
        requireReason
        reasonMinLength={5}
      />,
    );
    const dialog = screen.getByRole('alertdialog', { name: 'Request resubmission?' });
    const reason = screen.getByRole('textbox', { name: /Reason/ });
    expect(reason).toHaveFocus();
    expect(reason).toHaveAttribute('aria-required', 'true');

    await user.click(screen.getByRole('button', { name: 'Request resubmission' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent('Enter a reason.');
    expect(reason).toHaveAttribute('aria-invalid', 'true');
    expect(reason).toHaveFocus();

    await user.type(reason, 'abc');
    await user.click(screen.getByRole('button', { name: 'Request resubmission' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent('Enter at least 5 characters.');

    await user.type(reason, ' blurred roof photo  ');
    await user.click(screen.getByRole('button', { name: 'Request resubmission' }));
    expect(onConfirm).toHaveBeenCalledWith('abc blurred roof photo');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays busy during an async confirm and shows the error when it fails', async () => {
    const user = userEvent.setup();
    let reject: (error: Error) => void = () => undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((_, rejectPromise) => {
          reject = rejectPromise;
        }),
    );
    const onClose = vi.fn();
    render(<ConfirmDialog open onClose={onClose} onConfirm={onConfirm} title="Delete job?" confirmLabel="Delete job" tone="danger" />);
    const confirm = screen.getByRole('button', { name: 'Delete job' });
    await user.click(confirm);
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    reject(new Error('The job is locked by an export.'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The job is locked by an export.'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('focuses Cancel first for destructive confirmations', () => {
    render(<ConfirmDialog open onClose={() => undefined} onConfirm={() => undefined} title="Delete job?" confirmLabel="Delete job" tone="danger" />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('clears the reason when reopened', async () => {
    const user = userEvent.setup();
    const props = { onClose: () => undefined, onConfirm: () => undefined, title: 'Suspend company?', requireReason: true };
    const { rerender } = render(<ConfirmDialog open {...props} />);
    await user.type(screen.getByRole('textbox', { name: /Reason/ }), 'Unpaid invoice');
    rerender(<ConfirmDialog open={false} {...props} />);
    rerender(<ConfirmDialog open {...props} />);
    expect(screen.getByRole('textbox', { name: /Reason/ })).toHaveValue('');
  });
});

describe('UnsavedChangesDialog', () => {
  it('uses the spec copy and actions', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onDiscard = vi.fn();
    render(<UnsavedChangesDialog open onCancel={onCancel} onDiscard={onDiscard} />);
    expect(screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toHaveAccessibleDescription('Your changes on this page haven’t been saved.');
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
