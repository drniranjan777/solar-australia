# @solara/api-client

Typed client for the Solara REST API, used by `super-admin`, `company-admin` and `@solara/web-auth`. It implements
`docs/contracts/web-client.md` §1; API behaviour is in `docs/contracts/auth.md`.

Two entry points:

| Import | What |
|---|---|
| `@solara/api-client` | Framework-free: `createApiClient`, `ApiError`, `unwrap`, `downloadExport`, `openSignedUrl`, `newIdempotencyKey`, types |
| `@solara/api-client/react` | `ApiProvider`, `createQueryClient`, `useApiClient`, `AuthProvider`, `useAuth`, `useMe`, `useCan`, `Can`, `RequireAuth` |

## Generated types

```bash
npm run api:generate                      # repo root: export backend/openapi.json, then generate
npm run generate -w @solara/api-client    # only regenerate src/generated/schema.d.ts
```

`src/generated/schema.d.ts` is generated from `backend/openapi.json`; never edit it. Exports: `paths`,
`components`, `Schemas` (= `components['schemas']`) and `PermissionCode` (the permission union from the generated
`Me`/`MeResponse` schema, `string` until the auth module is exported).

`src/auth/types.ts` mirrors the auth contract by hand (`Me`, `AuthResult`, `SignInOutcome`, request bodies) so the
auth flow works before generation catches up. Reconcile it with the generated schemas when they land.

## Client

```ts
import { createApiClient, unwrap } from '@solara/api-client';

const client = createApiClient({ surface: 'company', clientApp: 'company-admin' });
// baseUrl defaults to import.meta.env.VITE_API_URL ?? '/api/v1' (Vite proxies /api to :3000).

const health = await unwrap(client.http.GET('/api/v1/health'));          // typed (openapi-fetch)
const jobs = await client.request<Paged<Job>>('/jobs', { query: { page: 1 } }); // untyped escape hatch
await client.auth.stepUp({ otp });                                         // auth contract methods
```

Generated paths include the global `/api/v1` prefix. The transport collapses a doubled prefix, so both
`'/api/v1/jobs'` (typed) and `'/jobs'` (`request`, `raw`, `downloadExport`) reach `{baseUrl}/jobs`.

### What every request gets

- `credentials: 'include'`, `X-Requested-With: solara`, `Authorization: Bearer <token>` when a token is held.
- A token expiring within 60 s is refreshed first (`POST /auth/refresh { surface }` with the refresh cookie).
- 401 `TOKEN_EXPIRED` → one single-flight refresh shared by all concurrent requests, then one replay of a clone of
  the request (bodies are preserved). A second `TOKEN_EXPIRED` is returned, never looped.
- 401 `SESSION_EXPIRED` / `UNAUTHENTICATED` → session ends with reason `expired`; `SESSION_REVOKED`,
  `REFRESH_INVALID`, `DEVICE_REVOKED` → `revoked`. A refresh the API rejects (4xx) also ends the session.
  Subscribers (`client.session.subscribe`) are told once per session.
- Other 401s inside an authenticated session (e.g. `MFA_CODE_INVALID` on step-up) are plain errors.
- Public endpoints (`/auth/login`, `/auth/mfa/verify`, `/auth/select-company`, `/auth/handoff`,
  `/auth/password/*`, `/auth/invitations/*`, `/auth/security/recovery-email/verify`, `/signing/*`) never send the
  bearer token, never refresh and never end the session.
- A failed fetch throws `ApiError` `{ status: 0, code: 'NETWORK_ERROR' }` with the message
  "We couldn't reach Solara. Check your connection and try again." A refresh that cannot reach the API (or gets
  429/5xx) keeps the session.

### Errors

`ApiError` carries `status`, `code`, `message` (safe to show), `fieldErrors` (always an object), `details`,
`requestId` (body, else the `x-request-id` header) and `retryReference`. Missing fields fall back to a status default.

```ts
try {
  await unwrap(client.http.PUT(...));
} catch (e) {
  if (isApiError(e, 'STALE_VERSION')) showReload();
  else if (isApiError(e)) setFieldErrors(e.fieldErrors);
}
```

### Helpers

- `newIdempotencyKey()`: a UUID; create one per user intent and reuse it on retry.
- `downloadExport(client, '/jobs/export', { status }, 'jobs.csv')`: authenticated GET, saved under the
  `Content-Disposition` filename (`filename*` first), else the fallback, else the last path segment.
- `openSignedUrl(url)`: opens a `{ url, expiresAt }` download in a new tab (`noopener noreferrer`); http(s) only.

## React

```tsx
const client = createApiClient({ surface: 'platform', clientApp: 'super-admin' });

<ApiProvider client={client}>          {/* also renders QueryClientProvider */}
  <AuthProvider>                       {/* refresh cookie → GET /auth/me */}
    <RouterProvider router={router} />
  </AuthProvider>
</ApiProvider>

// protected layout route
<RequireAuth surface="platform"><DeskLayout ... /></RequireAuth>
```

- `createQueryClient()`: queries stale after 30 s and retry at most twice, only for network/5xx `ApiError`s;
  mutations never retry.
- `useAuth()`: `status`, `me`, `endReason`, `signIn`, `verifyMfa`, `selectCompany`, `exchangeHandoff`,
  `acceptInvitation`, `switchCompany`, `signOut`, `reloadMe`. `signIn` resolves a `SignInOutcome`
  (`authenticated` | `select_company` | `mfa_required` | `handoff`); for `handoff` the page calls
  `window.location.assign(redirectUrl)`. Failures reject with `ApiError`.
- `signOut`, `switchCompany`, a new sign-in and any session end clear the TanStack Query cache.
- `useMe()`: the signed-in user, inside `<RequireAuth>` only.
- `useCan(codes, { mode })` and `<Can permission mode fallback>`: `mode` defaults to `all`; `any` needs one code.
  An empty list is no requirement. Hide UI only; the API remains the authority.
- `<RequireAuth surface>`: full-page loader while restoring (override with `loader`), anonymous →
  `/sign-in?next=<path>&reason=<endReason>`, a session of the other surface → `/sign-in`.

## Tests

```bash
npx vitest run                                  # in packages/api-client
npx tsc --noEmit -p packages/api-client/tsconfig.json
```

Tests use fetch mocks (`src/test/mock-fetch.ts`) under jsdom.
