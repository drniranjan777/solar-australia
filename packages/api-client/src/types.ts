import type { components, paths } from './generated/schema';

export type { components, paths };

/** Every schema of the OpenAPI document, e.g. `Schemas['JobResponse']`. */
export type Schemas = components['schemas'];

/** Which web portal (and therefore which refresh cookie) a client belongs to. */
export type Surface = 'platform' | 'company';

/** The web application making the request; lets the API answer `handoff` for the other portal (always, for the public website). */
export type ClientApp = 'super-admin' | 'company-admin' | 'website';

/** Every surface the API knows about (the field app uses `field`). */
export type AnySurface = Surface | 'field';

/**
 * Permission codes from `backend/src/common/auth/permissions.ts`: the enum the API documents on
 * `Me.permissions[].code` (generated schema `PermissionCode`).
 */
export type PermissionCode = Schemas['PermissionCode'];
