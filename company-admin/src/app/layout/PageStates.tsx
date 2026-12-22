import { isRouteErrorResponse, useRouteError } from 'react-router';
import { isApiError } from '@solara/api-client';
import { AccessDeniedState, ErrorState, NotFoundState, Page } from '@solara/ui';
import { DASHBOARD_PATH } from './AppSidebar';

/** 403 state of a page (company-admin-1 §0.6): `lock` mark + "Back to dashboard". */
export function ForbiddenPage() {
  return (
    <Page>
      <AccessDeniedState backTo={DASHBOARD_PATH} backLabel="Back to dashboard" />
    </Page>
  );
}

/** 404 state for unknown URLs and missing records (company-admin-1 §0.6). */
export function NotFoundPage({ backTo = DASHBOARD_PATH, backLabel = 'Back to dashboard' }: { backTo?: string; backLabel?: string }) {
  return (
    <Page>
      <NotFoundState backTo={backTo} backLabel={backLabel} />
    </Page>
  );
}

function statusOf(error: unknown): number | undefined {
  if (isRouteErrorResponse(error)) return error.status;
  if (isApiError(error)) return error.status;
  return undefined;
}

/**
 * `errorElement` of every route: 403 and 404 (route responses or ApiError thrown by loaders and pages)
 * render their page states; anything else shows the panel Alert with the request id and "Try again".
 */
export function RouteErrorElement() {
  const error = useRouteError();
  const status = statusOf(error);
  if (status === 403) return <ForbiddenPage />;
  if (status === 404) return <NotFoundPage />;
  const apiError = isApiError(error) ? error : null;
  return (
    <Page>
      <ErrorState error={apiError} thing="this page" onRetry={() => window.location.reload()} />
    </Page>
  );
}
