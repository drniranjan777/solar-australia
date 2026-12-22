import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../actions/Button';
import { Modal } from './Modal';

function ModalHarness({ busy = false, dismissible = true, onClose }: { busy?: boolean; dismissible?: boolean; onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Edit site</Button>
      <Modal
        open={open}
        busy={busy}
        dismissible={dismissible}
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
        title="Edit site details"
        description="Changes apply to this job only."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary">Save changes</Button>
          </>
        }
      >
        <label>
          Street address
          <input type="text" />
        </label>
      </Modal>
    </>
  );
}

describe('Modal', () => {
  it('is a labelled modal dialog that moves focus inside', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit site' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit site details' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Changes apply to this job only.');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('traps Tab and Shift+Tab inside the dialog', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit site' }));
    const close = screen.getByRole('button', { name: 'Close' });
    const input = screen.getByRole('textbox', { name: 'Street address' });
    const save = screen.getByRole('button', { name: 'Save changes' });
    expect(close).toHaveFocus();

    await user.tab();
    expect(input).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.tab();
    expect(save).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(save).toHaveFocus();
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ModalHarness onClose={onClose} />);
    const trigger = screen.getByRole('button', { name: 'Edit site' });
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on an overlay click but not on a click inside', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ModalHarness onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Edit site' }));
    await user.click(screen.getByRole('textbox', { name: 'Street address' }));
    expect(onClose).not.toHaveBeenCalled();
    const overlay = document.querySelector('.modal-overlay') as HTMLElement;
    await user.click(overlay);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores Escape, overlay clicks and the close button while busy', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ModalHarness busy onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Edit site' }));
    await user.keyboard('{Escape}');
    await user.click(document.querySelector('.modal-overlay') as HTMLElement);
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
  });

  it('locks background scrolling while open', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);
    await user.click(screen.getByRole('button', { name: 'Edit site' }));
    expect(document.body.style.overflow).toBe('hidden');
    await user.keyboard('{Escape}');
    expect(document.body.style.overflow).toBe('');
  });

  it('only closes the topmost of two stacked dialogs on Escape', async () => {
    const user = userEvent.setup();
    const onOuterClose = vi.fn();
    function Stacked() {
      const [inner, setInner] = useState(false);
      return (
        <Modal open onClose={onOuterClose} title="Outer">
          <Button onClick={() => setInner(true)}>Open inner</Button>
          <Modal open={inner} onClose={() => setInner(false)} title="Inner">
            <p>Inner content</p>
          </Modal>
        </Modal>
      );
    }
    render(<Stacked />);
    await user.click(screen.getByRole('button', { name: 'Open inner' }));
    expect(screen.getByRole('dialog', { name: 'Inner' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Inner' })).not.toBeInTheDocument();
    expect(onOuterClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Open inner' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onOuterClose).toHaveBeenCalledTimes(1);
  });
});
