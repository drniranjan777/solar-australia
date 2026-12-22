import { useMemo, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import type { Me } from '../auth/types';
import type { PermissionCode, Surface } from '../types';
import { useAuth } from './AuthProvider';

export type PermissionMode = 'all' | 'any';

/**
 * True when `me` holds the codes: `all` (default) needs every code, `any` needs one. An empty list is no
 * requirement. Any scope (`company` or `assigned`) counts; the API applies the scope to the data.
 */
export function hasPermissions(
  me: Pick<Me, 'permissions'> | null | undefined,
  codes: PermissionCode | readonly PermissionCode[],
  mode: PermissionMode = 'all',
): boolean {
  const list: readonly PermissionCode[] = typeof codes === 'string' ? [codes] : codes;
  if (list.length === 0) return true;
  if (!me) return false;
  const held = new Set<string>(me.permissions.map((p) => p.code));
  return mode === 'any' ? list.some((c) => held.has(c)) : list.every((c) => held.has(c));
}

export function useCan(
  codes: PermissionCode | readonly PermissionCode[],
  opts?: { mode?: PermissionMode },
): boolean {
  const { me } = useAuth();
  const mode = opts?.mode ?? 'all';
  // Inline arrays are new on every render; memoise on their contents instead.
  const key = typeof codes === 'string' ? codes : codes.join('|');
  return useMemo(() => hasPermissions(me, codes, mode), [me, key, mode]);
}

export interface CanProps {
  permission: PermissionCode | readonly PermissionCode[];
  mode?: PermissionMode;
  fallback?: ReactNode;
  children?: ReactNode;
}

/** Renders `children` only when the user holds the permission(s); otherwise `fallback` (default nothing). */
export function Can({ permission, mode, fallback = null, children }: CanProps) {
  const allowed = useCan(permission, mode ? { mode } : undefined);
  return <>{allowed ? children : fallback}</>;
}

/** Default full-page loader shown while the session is restored. Uses the Solara design tokens when loaded. */
export function FullPageLoader({ label = 'Loading Solara…' }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="full-page-loader"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        background: 'var(--bg, #f2f6f7)',
        color: 'var(--mut, #4c5a72)',
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 14,
      }}
    >
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" fill="none" stroke="var(--line, #dfe7e9)" strokeWidth="4" />
        <path d="M18 3 a15 15 0 0 1 15 15" fill="none" stroke="var(--yellow, #ffdb70)" strokeWidth="4" strokeLinecap="round">
          <animateTransform attributeName="transform" type="rotate" from="0 18 18" to="360 18 18" dur="0.9s" repeatCount="indefinite" />
        </path>
      </svg>
      <span>{label}</span>
    </div>
  );
}

export interface RequireAuthProps {
  surface: Surface;
  /** Replaces the default full-page loader. */
  loader?: ReactNode;
  /** Sign-in route of the app; default `/sign-in`. */
  signInPath?: string;
  children?: ReactNode;
}

/**
 * loading → full-page loader; anonymous → `/sign-in?next=<path>&reason=<endReason>`;
 * a session of the other surface → `/sign-in`; otherwise renders `children`.
 */
export function RequireAuth({ surface, loader, signInPath = '/sign-in', children }: RequireAuthProps) {
  const { status, me, endReason } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <>{loader ?? <FullPageLoader />}</>;

  if (status === 'anonymous' || !me) {
    const params = new URLSearchParams();
    const next = `${location.pathname}${location.search}${location.hash}`;
    if (next && next !== '/') params.set('next', next);
    if (endReason) params.set('reason', endReason);
    const qs = params.toString();
    return <Navigate to={qs ? `${signInPath}?${qs}` : signInPath} replace />;
  }

  if (me.surface !== surface) return <Navigate to={signInPath} replace />;

  return <>{children}</>;
}
