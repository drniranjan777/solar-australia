/**
 * "Back to jobs" (BRD p13: returning keeps the list's filters): the C02 list remembers its last address-bar
 * query (tab, filters, sort, page — never the search text, which lives in history state) for this browser
 * tab, and deep pages such as C48 link back to it.
 */
const KEY = 'solara.jobs.listSearch';

export function rememberJobsListSearch(search: string): void {
  try {
    window.sessionStorage.setItem(KEY, search.startsWith('?') || search === '' ? search : `?${search}`);
  } catch {
    // Storage unavailable (private mode): the link falls back to /jobs.
  }
}

/** "/jobs" with the last C02 query of this tab, if any. */
export function jobsListPath(): string {
  try {
    const saved = window.sessionStorage.getItem(KEY);
    return saved && saved.startsWith('?') ? `/jobs${saved}` : '/jobs';
  } catch {
    return '/jobs';
  }
}
