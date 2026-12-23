import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps, onGoogleMapsRefused } from './googleMaps';
import { takeGoogleCall } from './googleUsage';

export type GoogleMapStatus = 'loading' | 'ready' | 'failed' | 'limited';

/** Creates one Google map inside `container`. `retry` loads the script again after a failure. */
export function useGoogleMap(options: () => google.maps.MapOptions) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [status, setStatus] = useState<GoogleMapStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const initial = useRef(options);

  useEffect(() => {
    let active = true;
    setStatus('loading');
    const stop = onGoogleMapsRefused(() => active && setStatus('failed'));
    loadGoogleMaps().then(
      () => {
        if (!active || !container.current) return;
        if (!takeGoogleCall('map')) return setStatus('limited');
        setMap(new google.maps.Map(container.current, initial.current()));
        setStatus((s) => (s === 'failed' ? s : 'ready'));
      },
      () => active && setStatus('failed'),
    );
    return () => {
      active = false;
      stop();
      setMap(null);
    };
  }, [attempt]);

  return { container, map, status, retry: () => setAttempt((n) => n + 1) };
}
