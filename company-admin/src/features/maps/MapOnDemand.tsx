import { useState, type ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import { Button } from '@solara/ui';
import { googleMapsKey } from './googleMaps';

/** Each Google map shown is billed, so one that is only for looking at waits until somebody asks for it. */
export function MapOnDemand({ autoLoad, label, height, children }: { autoLoad: boolean; label: string; height: number; children: ReactNode }) {
  const [shown, setShown] = useState(autoLoad);
  if (shown || !googleMapsKey()) return children;
  return (
    <div role="group" aria-label={label} style={{ height }} className="stack items-center justify-center rounded-lg border border-border bg-[var(--color-slot)] p-4 text-center">
      <Button icon={MapPin} onClick={() => setShown(true)}>
        Show map
      </Button>
    </div>
  );
}
