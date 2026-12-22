# Solara engineering conventions

This is the contract every module follows. Where a screen spec in `docs/specs/` assumes something different
(error shape, permission names, route names), **this file wins**; the specs remain the source for screen content,
copy, layout, states and behaviour.

Sources of truth, in order:
1. `docs/reference/BRD_v3_text.txt` (requirements, "BRD p.N").
2. `docs/design/screens/<ID>.html` + `docs/design/prototype-style.css` (exact markup, copy and styling of the 132 v3 screens).
3. `docs/specs/*.md` (build specs per screen group, including the UI-folder pages that v3 lacks).
4. This file, `docs/contracts/*.md` (cross-app API contracts, e.g. `docs/contracts/auth.md`), `docs/MODULES.md`
   (module boundaries, route ownership, waves) and `docs/ARCHITECTURE.md` (technical decisions).

All names, figures, serials and counts in the designs are **illustrative data**: they come from the API and the seed,
never from constants in UI code.

---

## 1. Repository layout and ownership

| Path | What |
|---|---|
| `backend/` | NestJS 11 API + worker. `src/core` (shared infrastructure), `src/common` (guards, errors, utils), `src/database` (Drizzle schema, migrations runner, seeds), `src/modules/<module>` (feature slices) |
| `database/migrations/` | SQL migrations (Drizzle-generated schema + hand-written security SQL). Never edit an applied migration; add a new one |
| `packages/ui/` | `@solara/ui`: design tokens (Tailwind v4 `@theme`), CSS component classes ported from the prototype, React components, desk layout |
| `packages/api-client/` | `@solara/api-client`: types generated from `backend/openapi.json` + a typed `openapi-fetch` client with token refresh |
| `super-admin/` | React + Vite Super Admin portal (port 5174) |
| `company-admin/` | React + Vite Company Admin portal (port 5173), also hosts the public customer signing page `/sign/:token` (API `/api/v1/signing/:token/...`) |
| `website/` | React + Vite public website (port 5175): home, pricing, help, contact, legal, plus the company account pages (sign-in, password reset, sign-up) that Company Admin serves. Own navy and orange design (logo colours), no session; see `website/README.md` |
| `mobile-app/` | Flutter field app (Android + iOS) |
| `docs/` | BRD extract, design references, specs, architecture, this file, `DEVELOPMENT_PROGRESS.md` (repo root) |

A feature agent owns only the files of its module (`backend/src/modules/<module>/**`, `backend/test/<module>*.e2e-spec.ts`,
`<app>/src/features/<module>/**`). Shared files (`src/core`, `src/common`, `schema`, `packages/ui`, app shells) change only
through the coordinating architect; if a module needs a shared change, describe it in the module's README/hand-off.

---

## 2. API conventions

### 2.1 Routes
- Global prefix `/api/v1`. Swagger UI at `/api/docs`, JSON at `/api/docs-json`, exported to `backend/openapi.json` by `npm run openapi:export`.
- Route families:
  - `/auth/...` sign-in, MFA, refresh, sign-out, invitations, password reset, sessions, `/auth/me` — exactly as in
    `docs/contracts/auth.md` (specs that say `/me/security`, `/me/sessions` or `/field/auth/...` map onto it).
  - `/platform/...` Super Admin APIs (platform sessions only, `platform.*` permissions).
  - `/...` (no extra prefix) Company Admin APIs, e.g. `/jobs`, `/customers`, `/team` (company sessions).
  - `/field/...` field app APIs (field sessions with a registered device).
  - `/signing/:token/...` customer signing API (restricted signing session; the web page is `/sign/:token` in company-admin).
  - `/webhooks/...` payment and messaging provider callbacks (public, signature-verified).
- Plural nouns, kebab-case, ids are UUIDs: `GET /jobs/:jobId/tasks`. Actions that are not CRUD are sub-resources with
  verbs: `POST /jobs/:jobId/approve`, `POST /platform/stc-rules/versions/:id/publish`.
- Lists: `GET /things?page=1&pageSize=25&q=&sort=createdAt:desc&<filters>`; `pageSize` max 100. Response:
  `{ items: T[], page, pageSize, total }` (use `PageQueryDto` / `Paged<T>` helpers from `src/common/http`).
- CSV exports: `GET /things/export?<same filters>` streams `text/csv` (UTF-8 with BOM, `Content-Disposition`
  attachment, en-AU formatted values, capped at 50,000 rows) and is audited as `<entity>.exported`.
- Idempotency: create/commit/publish/schedule and every payment POST accept an `Idempotency-Key` header (UUID). A
  repeat with the same key and body returns the stored response; the same key with a different body is 409
  `IDEMPOTENCY_KEY_REUSED`. Clients generate one key per user intent and reuse it on retry.

### 2.2 Authentication and permissions
- The global `AuthGuard` authenticates every route. Each handler (or controller) MUST declare exactly one of:
  `@Public()`, `@AuthenticatedOnly()`, `@RequirePermissions(...codes)`, `@RequireAnyPermission(...codes)`,
  `@SigningRoute()`. Undecorated routes are rejected with 403 `ROUTE_NOT_AUTHORISED`.
- Permission codes come **only** from `backend/src/common/auth/permissions.ts` (`platform.*` for platform, unprefixed
  for companies). The permission names written in the specs are descriptive; map them to the catalogue. If a needed
  code is missing, ask the architect instead of inventing one.
- Scope: a grant is `company` (any record in the tenant) or `assigned` (only jobs/tasks the user is assigned to).
  Services enforce it with `scopeOf(actor, 'jobs.read') === 'assigned'` → filter to the actor's assignments.
- Tenant id always comes from the session (`RequestContext.requireCompanyId()` / `actor.companyId`), never from
  the URL or body. A record of another tenant is answered with **404**, never 403.
- Restricted mode (suspended/expired company) blocks `jobs.assign`, `billing.checkout`, `billing.credits`,
  `reports.generate` in the guard (`COMPANY_RESTRICTED`); field capture keeps working (BRD p.5). Invitations stay
  open in an expired company (C24); a suspended company is refused by the team service (403 `COMPANY_RESTRICTED`).
- Validation of a draft job is owned by `jobs`; other modules refine it through
  `JobsService.registerValidationExtension()` (registered in `onModuleInit`, no module import cycle).

### 2.3 Database access
- Inject `DbService`. Every request-path query runs inside `this.db.tx(async (tx) => ...)` (tenant scope from the
  session; platform scope for platform sessions). Use `tenantTx(companyId, fn)` only for workers, signing links and
  approved support grants; `systemTx` only for auth bootstrap and workers.
- Never use `db.raw()` in request code. Nested `db.tx()` calls reuse the ambient transaction, so services can call
  each other and commit atomically.
- Every scoped transaction runs as role `solara_app` with RLS enforced. Consequences:
  - Filter by `companyId` explicitly anyway (RLS is the second layer, not the first).
  - `INSERT ... RETURNING` fails when the inserted row is not readable in the current scope (e.g. `outbox_events`
    in tenant scope, a new `users` row before its membership exists). Generate ids with `randomUUID()` and skip
    `.returning()` in those cases. To find an existing identity by email use `select find_user_id_by_email($1)`.
  - PGlite (dev/tests) has one connection: never await a query on a different handle while a transaction is open.
- Drizzle query style: `tx.select().from(t).where(and(...))`, `tx.query.<table>.findMany(...)` for relational reads,
  `tx.insert/update/delete`. Raw SQL via `tx.execute(sql\`...\`)` + `rowsOf()` from `src/database/rows`.
- Optimistic concurrency: versioned tables have `rowVersion`. Updates take the client's `rowVersion` (body field) and
  run `update ... set row_version = row_version + 1 where id = $1 and row_version = $2`; zero rows → `ConflictError.stale()`
  (409 `STALE_VERSION`, BRD p.15). Detail responses include `rowVersion`.
- Money: integer cents, field names end in `Cents` (`feeCents`, `rateCents`). Never floats. Helpers in `src/common/utils/money.ts`.
- Dates: instants are `timestamptz` → ISO strings in JSON; date-only values are `YYYY-MM-DD`. Display/local logic uses the
  company timezone (`actor.companyTimezone`, default `Australia/Melbourne`) via `src/common/utils/dates.ts`.

### 2.4 Validation and DTOs
- Request DTOs: classes in `<module>/dto/*.dto.ts` with `class-validator` decorators; the global pipe whitelists,
  forbids unknown properties and transforms. Response shapes: classes in `*.response.ts` so the Swagger plugin documents
  them; controllers declare `@ApiOkResponse({ type: X })` / `@ApiCreatedResponse`.
- Australian formats: ABN 11 digits with checksum (`IsAbn`), postcode 4 digits, states `NSW VIC QLD SA WA TAS NT ACT`,
  mobile `04xx xxx xxx` / `+614...` normalised to E.164, emails lower-cased. Validators live in `src/common/validation`.
- Text limits on every string field (`MaxLength`). Enums validated with `IsIn([...])` from the schema enum arrays.

### 2.5 Errors
- Throw `AppError` subclasses from `src/common/errors/app-errors.ts`: `ValidationFailedError` (400, `fieldErrors`),
  `UnauthenticatedError` (401), `ForbiddenError` (403), `NotFoundError` (404), `ConflictError` (409),
  `BusinessRuleError` (422, a rule from the BRD was not met), `ServiceUnavailableError` (503 + `retryReference`).
- Error body (all responses): `{ statusCode, code, message, fieldErrors?, details?, requestId, retryReference? }`.
  `message` is plain Australian English the UI can show; `code` is UPPER_SNAKE and stable for the UI to branch on.
- Database integrity errors map automatically: unique → 409 `DUPLICATE`, FK → 409 `REFERENCE_CONFLICT`,
  append-only/immutable triggers → 409 `IMMUTABLE`, overlap → 409 `OVERLAP`.

### 2.6 Audit, side effects, files
- Every mutation records an audit entry **in the same transaction**: `await this.audit.record({ action: 'job.created',
  entityType: 'job', entityId, jobId, summary, after })` or `recordChange(entry, before, after)`. Action names:
  `<entity>.<past-tense-verb>`. Sensitive actions (suspend, refund, adjust credits, publish, reopen, delete) require a
  `reason` field in the request and pass it to the audit entry (BRD p.5, p.13).
- Side effects (email, SMS, push, PDF generation, provider calls, imports) go through the outbox:
  `this.outbox.enqueue(topic, payload, { dedupeKey })` inside the transaction; register handlers in `onModuleInit`
  with `this.outbox.register(topic, handler)`. User-facing alerts use `NotifierService.notify()` / `.message()`.
- Files: keys from `StorageService.companyKey(companyId, ...)`; never public URLs. Downloads go through an endpoint that
  checks access, writes `file_access_log`, then returns `{ url, expiresAt }` from `storage.signedDownloadUrl()`.
- Human references (TX-10482, SUP-081, INV-2026-0042) come from `ReferenceService.next()`; job numbers from
  `job_number_sequences` (SL-1001...).

### 2.7 Regulatory and commercial rules
- **Never hardcode STC formulas, zone ratings, battery factors, deeming years or prices.** They are versioned
  parameters in `stc_rule_versions` / `rate_versions`. If no verified, active version covers the inputs, return the
  explicit state "Estimate unavailable" and block charging (BRD p.11-12). Demo seeds may include an illustrative rule
  version flagged `isIllustrative = true`, shown with an "Illustrative" badge.
- Paid events are idempotent per job version (`billing_events` unique export per job); repeat downloads never charge again.

### 2.8 Testing
- Unit tests next to code: `src/**/*.spec.ts`. E2E tests: `backend/test/<module>.e2e-spec.ts` using
  `createTestApp()` from `test/support/test-app.ts` (in-memory PGlite, real migrations and reference seed) and the
  auth helpers in `test/support/auth.ts`.
- Each module's e2e suite covers at least: happy path of every endpoint, validation failure, permission denial
  (403), tenant isolation (another company's id → 404), and the BRD rules the module owns (acceptance tests T01–T12
  in `docs/reference/Acceptance_tests.csv` where relevant).
- Commands: `npm run typecheck`, `npm test`, `npm run test:e2e` (from `backend/`). All must pass before hand-off.

---

## 3. Web conventions (super-admin, company-admin)

- Stack: React 19, Vite 8, TypeScript strict, Tailwind v4 (`@solara/ui/styles.css`), react-router 7 (data routers),
  TanStack Query 5, react-hook-form + zod 4, lucide-react icons, recharts for charts, leaflet for maps (company-admin).
- Use `@solara/ui` components (Panel, Kpi, Pill, Mark, Table, Tabs, Alert, Field, Btn, Modal, Drawer, Toast...) and its
  layout (`DeskLayout`, sidebar, header). Match the prototype exactly: colours, 233 px sidebar, 72 px header,
  `.page` padding 29/34, panel radius 15, Inter 400/700, pill = icon + text, 48 px touch targets.
- Data: one `api.ts` per feature exporting TanStack Query hooks built on `@solara/api-client` (typed from OpenAPI).
  Query keys `['<module>', ...]`; invalidate on mutation success. No business data in components or constants.
- Every page handles loading (skeletons), empty, error (panel Alert with "Try again" and the request id) and 403/404
  states. Forms show field errors from `fieldErrors`, a top summary linking to fields, preserve input on failure, and
  disable submit while pending. 409 `STALE_VERSION` shows "Updated by someone else" with a Reload action.
- Permission-aware UI: hide nav items and actions the user lacks (`useCan('jobs.create')`), but the API remains the
  authority. URL holds list state (search, filters, tab, sort, page).
- Formatting helpers from `@solara/ui/format`: AUD (`A$1,296.00`), dates `03 Jun 2025` / `1 January 2026`, inputs
  `DD/MM/YYYY`, times with zone `14:12 AEDT`, units (`6.6 kW`, `13.5 kWh usable`).
- Tests: vitest + Testing Library for components and hooks with mocked API (msw-style handlers or fetch mocks).

## 4. Field app conventions (mobile-app)

- Flutter 3.47 / Dart 3.13, feature-first folders `lib/features/<feature>/{data,domain,presentation}`, Riverpod for
  state, go_router for navigation, dio for HTTP (+ refresh interceptor), drift (SQLite, encrypted with SQLCipher) for
  the offline job/task/evidence store, flutter_secure_storage for tokens and the database key.
- Evidence is captured only through the in-app camera/scanner/signature pad (no gallery import, BRD p.9), stamped with
  device time, server-receipt time, GPS fix (accuracy, age) and the job's site-pin version, queued locally, uploaded
  with resumable parts, and never lost when offline. Retries never change capture time or location.
- Design follows the M01–M56 handset screens: 390 px width, 48 px targets, same colour tokens as the web.

## 5. Progress tracking

Update `DEVELOPMENT_PROGRESS.md` (repo root) when a module, screen or API lands: status, endpoints, screens, tests,
and any pending requirement or open question.
