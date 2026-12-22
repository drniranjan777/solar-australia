import { useEffect } from 'react';

const HOME_TITLE = 'SolaraBridge: compliance cloud for solar and battery installs';

/** Page title and search setting. Pages that open from an emailed link are kept out of search results. */
export function usePage(title?: string, options: { noindex?: boolean } = {}): void {
  const { noindex = false } = options;
  useEffect(() => {
    document.title = title ? `${title} | SolaraBridge` : HOME_TITLE;
  }, [title]);
  useEffect(() => {
    if (!noindex) return;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.append(meta);
    return () => meta.remove();
  }, [noindex]);
}
