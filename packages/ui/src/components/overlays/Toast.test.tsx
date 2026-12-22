import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast, type ToastApi } from './Toast';

let api: ToastApi | null = null;

function Capture() {
  api = useToast();
  return null;
}

function renderWithProvider(props: { duration?: number; limit?: number } = {}) {
  render(
    <ToastProvider {...props}>
      <Capture />
    </ToastProvider>,
  );
  if (!api) throw new Error('Toast API not captured');
  return api;
}

describe('Toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    api = null;
  });

  it('announces toasts in a polite status region', () => {
    const toast = renderWithProvider();
    act(() => {
      toast.success('Draft SL-1048 saved.');
    });
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveTextContent('Draft SL-1048 saved.');
  });

  it('dismisses automatically after 5 seconds', () => {
    const toast = renderWithProvider();
    act(() => {
      toast.info('Sync resumed.');
    });
    act(() => {
      vi.advanceTimersByTime(4999);
    });
    expect(screen.getByText('Sync resumed.')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Sync resumed.')).not.toBeInTheDocument();
  });

  it('pauses while hovered and resumes with the remaining time', () => {
    const toast = renderWithProvider();
    act(() => {
      toast.warning('Two photos are outside the site radius.');
    });
    const item = screen.getByText('Two photos are outside the site radius.').closest('.toast') as HTMLElement;
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    fireEvent.mouseEnter(item);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByText('Two photos are outside the site radius.')).toBeInTheDocument();
    fireEvent.mouseLeave(item);
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(screen.getByText('Two photos are outside the site radius.')).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Two photos are outside the site radius.')).not.toBeInTheDocument();
  });

  it('supports custom durations, persistent toasts and manual dismissal', () => {
    const toast = renderWithProvider({ duration: 6000 });
    act(() => {
      toast.error('Payment failed.', { duration: null });
      toast.success('Saved.');
    });
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
    expect(screen.getByText('Payment failed.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('Payment failed.')).not.toBeInTheDocument();
  });

  it('runs the action (Undo) and closes the toast', () => {
    const toast = renderWithProvider();
    const onUndo = vi.fn();
    act(() => {
      toast.show({ message: 'Task removed.', duration: 10_000, action: { label: 'Undo', onAction: onUndo } });
    });
    act(() => {
      vi.advanceTimersByTime(9000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Task removed.')).not.toBeInTheDocument();
  });

  it('replaces a toast with the same id and caps the number shown', () => {
    const toast = renderWithProvider({ limit: 2 });
    act(() => {
      toast.info('Uploading 1 of 3', { id: 'upload' });
      toast.info('Uploading 2 of 3', { id: 'upload' });
    });
    expect(screen.queryByText('Uploading 1 of 3')).not.toBeInTheDocument();
    expect(screen.getByText('Uploading 2 of 3')).toBeInTheDocument();
    act(() => {
      toast.info('First');
      toast.info('Second');
    });
    expect(screen.queryByText('Uploading 2 of 3')).not.toBeInTheDocument();
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
  });

  it('throws a clear error without a provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Capture />)).toThrow('useToast must be used inside <ToastProvider>.');
    spy.mockRestore();
  });
});
