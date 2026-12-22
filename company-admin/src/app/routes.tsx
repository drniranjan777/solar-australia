import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router';
import { authRoutes } from '@solara/web-auth';
import { SkeletonText } from '@solara/ui';
import { collectNav } from './navigation';
import type { FeatureModule, RouteHandle } from './types';
import { DocumentTitleRoot } from './layout/DocumentTitle';
import { HomeRedirect } from './layout/HomeRedirect';
import { OpenAccountPage } from './layout/OpenAccountPage';
import { NotFoundPage, RouteErrorElement } from './layout/PageStates';
import { ProtectedLayout } from './layout/ProtectedLayout';

// Development builds only: production bundles drop the gallery chunk entirely.
const Gallery = import.meta.env.DEV
  ? lazy(() => import('@solara/ui/gallery').then((module) => ({ default: module.Gallery })))
  : null;

/** Gives every route without one the shell's 403/404/error element. */
function withErrorElements(routes: readonly RouteObject[]): RouteObject[] {
  return routes.map((route) => {
    const children = route.children ? withErrorElements(route.children) : undefined;
    const next = { ...route, ...(children ? { children } : {}) } as RouteObject;
    if (!route.errorElement && !route.ErrorBoundary) next.errorElement = <RouteErrorElement />;
    return next;
  });
}

export interface AppRouteOptions {
  /** Include the developer gallery at /__gallery (development builds only). */
  includeGallery?: boolean;
}

/**
 * Route tree of the Company Admin portal (docs/contracts/web-client.md §3):
 * public auth pages (sign-in, sign-up and password reset are the separate account pages, see main.tsx), feature public routes (the customer signing page `/sign/:token`), the dev
 * gallery, and the protected shell with `/` → first visible nav entry, every feature's routes and the
 * 404 page.
 */
export function createAppRoutes(features: readonly FeatureModule[], options: AppRouteOptions = {}): RouteObject[] {
  const navEntries = collectNav(features);
  const publicRoutes: RouteObject[] = [
    ...authRoutes({ app: 'company-admin', accountPage: <OpenAccountPage /> }),
    ...features.flatMap((feature) => feature.publicRoutes ?? []),
  ];
  if (options.includeGallery && Gallery) {
    publicRoutes.push({
      path: '/__gallery',
      handle: { title: 'Component gallery' } satisfies RouteHandle,
      element: (
        <Suspense fallback={<SkeletonText lines={6} />}>
          <Gallery />
        </Suspense>
      ),
    });
  }

  return [
    {
      element: <DocumentTitleRoot />,
      errorElement: <RouteErrorElement />,
      children: [
        ...withErrorElements(publicRoutes),
        {
          element: <ProtectedLayout navEntries={navEntries} />,
          errorElement: <RouteErrorElement />,
          children: [
            {
              errorElement: <RouteErrorElement />,
              children: [
                { index: true, element: <HomeRedirect /> },
                ...withErrorElements(features.flatMap((feature) => feature.routes)),
                { path: '*', element: <NotFoundPage />, handle: { title: 'Page not found' } satisfies RouteHandle },
              ],
            },
          ],
        },
      ],
    },
  ];
}
