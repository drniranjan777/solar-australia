import type { ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { ApiClient } from '@solara/api-client';
import { ApiProvider, AuthProvider, createQueryClient } from '@solara/api-client/react';
import { ToastProvider } from '@solara/ui';

const defaultQueryClient = createQueryClient();

/** ApiProvider (+ TanStack Query) → AuthProvider → ToastProvider (docs/contracts/web-client.md §3). */
export function AppProviders({
  client,
  queryClient = defaultQueryClient,
  children,
}: {
  client: ApiClient;
  queryClient?: QueryClient;
  children: ReactNode;
}) {
  return (
    <ApiProvider client={client} queryClient={queryClient}>
      <AuthProvider>
        <ToastProvider>{children}</ToastProvider>
      </AuthProvider>
    </ApiProvider>
  );
}
