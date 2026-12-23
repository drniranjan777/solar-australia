import { Button } from '@solara/ui';

/** Covers the map area when the map can't be shown. */
export function MapNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="status" className="absolute inset-0 z-[1000] stack items-center justify-center gap-2 bg-[var(--color-slot)] p-4 text-center">
      <b>Map unavailable</b>
      <small className="text-muted">{message}</small>
      {onRetry ? <Button onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}
