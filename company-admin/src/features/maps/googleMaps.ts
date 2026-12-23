/**
 * Loads the Google Maps JavaScript API with the browser key VITE_GOOGLE_MAPS_API_KEY. The key is public by
 * nature (it is part of the built page) and must be limited to our websites in Google Cloud. Without a key the
 * portal uses Leaflet and the server's address lookup.
 */
export const googleMapsKey = (): string | null => import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || null;

const CALLBACK = '__solaraGoogleMapsReady';
const LOAD_TIMEOUT_MS = 20_000;

type MapsWindow = Window & { [CALLBACK]?: () => void; gm_authFailure?: () => void };

let loading: Promise<void> | null = null;
let refused = false;
const refusalListeners = new Set<() => void>();

/** Calls `listener` when Google refuses the key (wrong website, API switched off, billing). */
export function onGoogleMapsRefused(listener: () => void): () => void {
  refusalListeners.add(listener);
  if (refused) listener();
  return () => refusalListeners.delete(listener);
}

/** Resolves once `google.maps` is ready. A failed load is forgotten, so calling again retries. */
export function loadGoogleMaps(): Promise<void> {
  if (loading) return loading;
  const key = googleMapsKey();
  if (!key) return Promise.reject(new Error('VITE_GOOGLE_MAPS_API_KEY is not set.'));
  const w = window as MapsWindow;
  // Google calls this global when it refuses the key; the script itself still loads.
  w.gm_authFailure = () => {
    refused = true;
    refusalListeners.forEach((l) => l());
  };
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = (message: string) => {
      clearTimeout(timer);
      script.remove();
      loading = null;
      reject(new Error(message));
    };
    const timer = setTimeout(() => fail('Google Maps took too long to load.'), LOAD_TIMEOUT_MS);
    w[CALLBACK] = () => {
      clearTimeout(timer);
      resolve();
    };
    const params = new URLSearchParams({ key, v: 'weekly', loading: 'async', libraries: 'places', language: 'en-AU', region: 'AU', callback: CALLBACK });
    script.src = `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
    script.async = true;
    script.onerror = () => fail('Google Maps could not be loaded.');
    document.head.append(script);
  });
  return loading;
}
