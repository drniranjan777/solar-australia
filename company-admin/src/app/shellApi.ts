import { useEffect } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap, type ApiClient } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

/**
 * Shell-level API calls (command palette and notification bell). The OpenAPI document does not yet
 * describe `GET /search`, so these use `client.request` (the untyped call on the same authenticated
 * transport: bearer token, refresh, `ApiError` on failure) until `npm run api:generate` types them.
 */

/** A job hit of `GET /search` (company-admin-1 "API endpoints"). */
export interface SearchJobHit {
  id: string;
  jobNumber: string;
  name: string;
  suburb: string | null;
  /** `YYYY-MM-DD`. */
  installationDate: string | null;
  status: string;
  /** Draft jobs open the wizard at this step (`customer`, `site`, `equipment`, …). */
  wizardStep: string | null;
}

/** A customer hit of `GET /search`. */
export interface SearchCustomerHit {
  id: string;
  displayName: string;
  suburb: string | null;
  latestJobNumber: string | null;
}

export interface SearchResults {
  jobs: SearchJobHit[];
  customers: SearchCustomerHit[];
}

export const SEARCH_LIMIT = 5;
export const SEARCH_MIN_CHARS = 2;
export const SEARCH_DEBOUNCE_MS = 300;
export const UNREAD_REFRESH_MS = 60_000;

export const shellKeys = {
  search: (q: string) => ['search', 'global', q] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
};

type Loose<T> = { [K in keyof T]?: T[K] | null };

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** `GET /search?q=&limit=5` → jobs and customers (each group already filtered by the API's permission checks). */
export async function searchJobsAndCustomers(client: ApiClient, q: string, signal?: AbortSignal): Promise<SearchResults> {
  const body = await client.request<{ jobs?: Loose<SearchJobHit>[] | null; customers?: Loose<SearchCustomerHit>[] | null } | undefined>(
    '/search',
    { query: { q, limit: SEARCH_LIMIT }, signal },
  );
  const jobs = (body?.jobs ?? [])
    .filter((job): job is Loose<SearchJobHit> & { id: string } => typeof job?.id === 'string')
    .map((job) => ({
      id: job.id,
      jobNumber: text(job.jobNumber) ?? '',
      name: text(job.name) ?? '',
      suburb: text(job.suburb),
      installationDate: text(job.installationDate),
      status: text(job.status) ?? '',
      wizardStep: text(job.wizardStep),
    }))
    .slice(0, SEARCH_LIMIT);
  const customers = (body?.customers ?? [])
    .filter((customer): customer is Loose<SearchCustomerHit> & { id: string } => typeof customer?.id === 'string')
    .map((customer) => ({
      id: customer.id,
      displayName: text(customer.displayName) ?? '',
      suburb: text(customer.suburb),
      latestJobNumber: text(customer.latestJobNumber),
    }))
    .slice(0, SEARCH_LIMIT);
  return { jobs, customers };
}

/** Global search for the palette; runs only from `SEARCH_MIN_CHARS` characters. Never persisted as history. */
export function useGlobalSearch(q: string) {
  const client = useApiClient();
  const query = q.trim();
  return useQuery({
    queryKey: shellKeys.search(query),
    queryFn: ({ signal }) => searchJobsAndCustomers(client, query, signal),
    enabled: query.length >= SEARCH_MIN_CHARS,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
  });
}

/** `GET /notifications/unread-count` → `{ count, total, byCategory }`; the bell uses `count`. */
export async function fetchUnreadCount(client: ApiClient, signal?: AbortSignal): Promise<number> {
  const body = await unwrap(client.http.GET('/api/v1/notifications/unread-count', { signal }));
  const count = Number(body?.count ?? 0);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

/** Unread count for the header bell: refreshed every 60 s and whenever the window regains focus. */
export function useUnreadCount() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  useEffect(() => {
    const onFocus = () => {
      void queryClient.invalidateQueries({ queryKey: shellKeys.unreadCount, exact: true });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [queryClient]);
  return useQuery({
    queryKey: shellKeys.unreadCount,
    queryFn: ({ signal }) => fetchUnreadCount(client, signal),
    refetchInterval: UNREAD_REFRESH_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    staleTime: 0,
  });
}
