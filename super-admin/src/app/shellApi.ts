import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrap, type ApiClient } from '@solara/api-client';
import { useApiClient } from '@solara/api-client/react';

/**
 * Shell-level API calls (company quick-find and the notification bell). The OpenAPI document does not
 * describe these endpoints yet, so they use `client.request` (the untyped call on the same authenticated
 * transport: bearer token, refresh, `ApiError` on failure) until `npm run api:generate` types them.
 */

/** One row of `GET /platform/companies` as used by the quick-find (S03 row subset). */
export interface CompanyQuickFindItem {
  id: string;
  tradingName: string;
  code: string | null;
  state: string | null;
  status: string | null;
}

interface CompanyRow {
  id?: string;
  companyId?: string;
  tradingName?: string;
  legalName?: string;
  code?: string | null;
  state?: string | null;
  displayStatus?: string | null;
  status?: string | null;
}

export const QUICK_FIND_PAGE_SIZE = 8;

export const shellKeys = {
  quickFind: (q: string) => ['platform-companies', 'quick-find', q] as const,
  unreadCount: ['notifications', 'platform', 'unread-count'] as const,
};

/** `GET /platform/companies?q=&pageSize=8` mapped to quick-find rows. */
export async function findCompanies(client: ApiClient, q: string, signal?: AbortSignal): Promise<CompanyQuickFindItem[]> {
  const page = await client.request<{ items?: CompanyRow[] } | undefined>('/platform/companies', {
    query: { q, pageSize: QUICK_FIND_PAGE_SIZE },
    signal,
  });
  return (page?.items ?? [])
    .map((row) => ({
      id: row.companyId ?? row.id ?? '',
      tradingName: row.tradingName ?? row.legalName ?? '',
      code: row.code ?? null,
      state: row.state ?? null,
      status: row.displayStatus ?? row.status ?? null,
    }))
    .filter((row) => row.id !== '')
    .slice(0, QUICK_FIND_PAGE_SIZE);
}

export function useCompanyQuickFind(q: string) {
  const client = useApiClient();
  const query = q.trim();
  return useQuery({
    queryKey: shellKeys.quickFind(query),
    queryFn: ({ signal }) => findCompanies(client, query, signal),
    enabled: query.length > 0,
    staleTime: 30_000,
  });
}

export const UNREAD_REFRESH_MS = 60_000;

/** `GET /platform/notifications/unread-count` → `{ count }`. */
export async function fetchUnreadCount(client: ApiClient, signal?: AbortSignal): Promise<number> {
  const body = await unwrap(client.http.GET('/api/v1/platform/notifications/unread-count', { signal }));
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
