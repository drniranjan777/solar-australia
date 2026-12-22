import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ApiClient } from '../client';
import { isApiError } from '../errors';

/** Queries: 30 s stale time, up to 2 retries for network/5xx failures only. Mutations never retry. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) => failureCount < 2 && isApiError(error) && error.isRetryable,
      },
      mutations: { retry: false },
    },
  });
}

const ApiClientContext = createContext<ApiClient | null>(null);

export interface ApiProviderProps {
  client: ApiClient;
  /** Defaults to `createQueryClient()`, created once per provider. */
  queryClient?: QueryClient;
  children?: ReactNode;
}

export function ApiProvider({ client, queryClient, children }: ApiProviderProps) {
  const [ownQueryClient] = useState(() => queryClient ?? createQueryClient());
  return (
    <ApiClientContext.Provider value={client}>
      <QueryClientProvider client={queryClient ?? ownQueryClient}>{children}</QueryClientProvider>
    </ApiClientContext.Provider>
  );
}

export function useApiClient(): ApiClient {
  const client = useContext(ApiClientContext);
  if (!client) throw new Error('useApiClient must be used inside <ApiProvider>.');
  return client;
}
