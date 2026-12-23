# Development progress

Tracks every module, screen, API and pending requirement (CLAUDE.md instruction 10). Status legend:
**Done** (built, connected to the API, tested) · **In progress** · **Planned** · **Blocked** (needs a decision).

Last updated: 22 Dec 2026 (public website added; see "Status note (public website)").

## Phase overview

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture, database schema, security, authentication, design system, app shells | Done (web and backend); Flutter foundation done, Flutter screens in Phase 4 |
| 2 | Super Admin portal (S01–S25 + UI-folder Super Admin pages) | Done (integrated 19 Dec 2026; see "Status note (Phase 2 integrated)") |
| 3 | Company Admin portal (C01–C51 + UI-folder Company Admin and Job Workflow pages) | Done with exceptions (integrated 20 Dec 2026; open items in "Status note (wave 3c review fixes)": BRD-p14-46 personal-data requests, automated axe and 200% zoom checks, C27 drill-down, and the screens marked "Done with exceptions"): wave 3a (jobs, customers, wizard, assignments, schedule, team, roles, settings, notifications, support, activity, catalogue), wave 3b (evidence, review and approval, field API, signatures and public signing, documents, STC estimates), wave 3c (dashboard and search, report and evidence pack export, billing, payments and receipts, credit purchases, operations and installation reports). Open decisions (tax policy, billing alternatives, final declaration wording) block the dependent actions in configured "not configured" states; see "Status note (wave 3c integrated; Phase 3 complete)" |
| 4 | Flutter field app (M01–M56) | Built, with exceptions (21 Dec 2026): all screens are built and checked on the host only, never on a phone; see "Status note (wave 4b independent re-check, 21 Dec 2026)" and the screens marked "Done with exceptions". Android and iOS builds and device tests are open |
| 5 | Payments, integrations, PDF reports, notifications | In progress (paused 22 Dec 2026 until 26 Dec, see "Status note (Phase 5 paused)"): sandbox payment provider, hosted checkout, webhook/refresh settlement, receipts (PDF), credit purchases, evidence pack PDFs and CSV reports are built and tested (waves 2 and 3c); live Stripe keys, SMS/email providers and S3 still need production configuration and testing |
| 6 | Acceptance tests T01–T12, optimisation, deployment documentation | Planned |

## Phase 1 — foundation

| Item | Status | Notes |
|---|---|---|
| BRD v3 + 132 v3 screens + 37 UI-folder screens analysed | Done | Prototype HTML split per screen in `docs/design/screens/`; build specs in `docs/specs/` |
| Monorepo + toolchain (npm workspaces, NestJS 11, Vite 8, Tailwind 4, Flutter 3.47) | Done | `package.json` workspaces |
| PostgreSQL schema (127 tables since wave 3a, Drizzle) + migrations | Done | `database/migrations/0000–0002` (wave 3a added `job_external_status_events`, the job status transition trigger, `jobs.external_*` and `jobs.pv_system_class`) |
| Row-level security, append-only/immutability triggers, `solara_app` role | Done | `test/database-security.e2e-spec.ts` (10 tests) |
| Backend core (config, request context, guard, errors, audit, outbox, storage, notifier, references, health, Swagger) | Done | `backend/src/core`, `test/app.e2e-spec.ts` |
| Authentication (sign-in, MFA, refresh rotation, sessions, invitations, password reset, devices) | Done | `backend/src/modules/auth` (README). Every endpoint of `docs/contracts/auth.md`, step-up (`@RequireStepUp`), lockout/throttling, `InvitationsService`, `AccountService.resetMfa()`. E2E: `auth` 37, `auth-account` 22, `auth-invitations` 21. `GET /auth/security` also returns `mfa.smsAvailable` |
| Reference + demo seed | Done | `src/database/seed` + `src/cli`: `db:seed`, `db:seed:demo`, `db:reset`, `dev:otp`. Reference: roles, settings, job types, 25 message templates and 18 notification rules (30 and 23 since Phase 2), sample declarations (pending client wording), Task_matrix library + PV/PVB checklists. Demo: 3 platform users, 7 companies, 15 members, plans in cents, catalogue, illustrative STC rules, ledger, notifications. E2E `seed` 14; unit 120 |
| `@solara/ui` design system | Done | `packages/ui`; vitest 13 files / 120 tests |
| `@solara/api-client` typed client | Done | Types generated from `backend/openapi.json` (`npm run api:generate`); auth types alias the generated schemas; `PermissionCode` is the generated union (81 codes). Session refresh/replay, `ApiError`, helpers, React bindings. vitest 4 files / 71 tests |
| `@solara/web-auth` shared auth pages | Done | S01, S01-R, reset password, invitation acceptance (with MFA enrolment), verify email, handoff, C37, `StepUpProvider`, `IdleTimeout`. vitest 9 files / 90 tests |
| Super Admin + Company Admin app shells (sign-in, layout, routing, permissions) | Done | Feature registry, nav filtering, 403/404/error states, breadcrumb/title, quick-find (super-admin) and command palette (company-admin), notification bell, company switcher, restricted banner. super-admin vitest 15, company-admin vitest 34; both `vite build` OK (main chunk ~640 kB: lazy-load features as they land) |
| Core services: idempotency, CSV export, message delivery, notifications inbox | Done | `src/core/idempotency` (`@Idempotent()`, `idempotency_keys` + hourly purge), `src/common/http/csv.ts` (`exportCsv`), `communications` (`message.send` delivery: console/file/SMTP mail, console/Twilio SMS, log/FCM push), `notifications` (`/platform`, `/`, `/field` inbox + unread-count + read/read-all). E2E: idempotency 12, notifications 10, communications 9, csv 3 |
| Phase 1 integration check | Done | 19 Dec 2026: backend tsc clean, unit 19 suites / 640 tests, e2e 11 suites / 266 tests; all web typechecks and tests pass; live smoke test (db:reset on PGlite, platform + company sign-in with TOTP, `/auth/me`, cookie refresh + CSRF check, handoff + replay refusal, unread-count, invitation 404, logout) and both Vite dev servers served `index.html` and `/src/main.tsx` |
| Flutter app skeleton (theme, routing, auth, secure storage, offline store) | Done | `mobile-app`: M01/M32/MFA/reset, M02, M03 shell, M24, sync engine, encrypted drift store; `flutter analyze` clean, 109 tests |

## Screens


### Super Admin

| ID | Screen | Status | API | Notes |
|---|---|---|---|---|
| S01 | Admin sign in | Done | `/auth/login`, `/auth/mfa/verify`, `/auth/select-company`, `/auth/handoff` | `@solara/web-auth` SignInPage; S01-R RecoverAccessPage |
| S02 | Platform overview | Done | `/platform/dashboard/{summary,paid-units-series,companies-by-plan,jobs-by-status,company-activity}` | `/dashboard` (landing page for `/`). Cash basis; estimates shown apart from paid units; up to 24 months |
| S03 | Companies | Done | `GET /platform/companies` (+ `/export`, quick-find `?q=&pageSize=8`) | `/companies`. "Expiring" from `expiring_status_days`; archived hidden unless filtered; ABN masked |
| S04 | Bayline Solar | Done | `/platform/companies/:id` (+ `usage`, `status-history`, `admins`, `invitations/resend`, `renew`, `reactivate`, `archive`), PATCH with `rowVersion` + reason | `/companies/:companyId` with Reactivate/Renew modals, Archive confirm; "Estimated (not billed)" usage (BRD-p05-25) |
| S05 | Plans & pricing | Done | `/platform/plans` (+ versions, impact, feature-flags) | `/plans`. Plan reads accept `platform.plans.manage` or `platform.companies.read` |
| S06 | Set the STC fee | Done | `/platform/plans/:id/versions/:vid` PATCH/DELETE, `fee-preview`, `schedule` (step-up), `cancel` (step-up) | `/plans/:planId/fee`, `/plans/new`. Autosave on blur; price-change notice to company admins (in-app + email `plan_price_change`) |
| S07 | STC calculation rules | Done | `/platform/stc-rules/{versions,reference-sources,controls}` (+ fixtures, test-runs, submit, approvals, retire) | `/stc-rules[/:ruleVersionId]`. Data-driven engine (`StcEngineService`); second-person approval with step-up; publication gated on a passing run on the exact parameter hash |
| S08 | Equipment catalogue | Done | `/platform/catalogue/products` (+ export, manufacturers), `/platform/catalogue/model-requests` | `/catalogue` incl. model requests modal |
| S09 | Product details | Done | `/platform/catalogue/products/:id` (+ revisions, verifications, retire (step-up), verify (second person), image) | `/catalogue/:productId`, `/catalogue/new` |
| S10 | Import equipment | Done | `/platform/catalogue/imports` (+ template, issues, errors/export, changes, mapping, revalidate) | `/catalogue/import[/:importId]`. CSV only (no XLSX parser installed) |
| S11 | Task library | Done | `/platform/task-definitions`, `/platform/checklist-templates/versions` | `/tasks` |
| S12 | Task definition | Done | `/platform/checklist-templates/versions/:vid/definitions[/:id]` | `/tasks/:templateId/definitions/:definitionId` and `/new` |
| S13 | Preview checklist | Done | `POST …/versions/:vid/preview`, `…/publish` (step-up, second person) | `/tasks/:templateId/preview`. PV + battery publication needs an approved battery-evidence readiness item (BRD-p08-29) |
| S14 | STC usage ledger | Done | `/platform/ledger/{summary,entries,entries/export,companies}` | `/ledger`. Billing/payment rows appear once billing writes them |
| S15 | Payment settings | Done | `/platform/payments/{providers,health,gateway/:env,gateway/:env/test,live-mode}` | `/payments/settings`. Live mode needs step-up, a tested live config and the Finance gate |
| S16 | Transaction review | Done | `/platform/transactions/:id` (+ verify, refund-requests, refund approve/reject/withdraw), `/platform/reconciliation-items/:id/resolve` | `/transactions/:transactionId`. Matched events/items now record their company once (`company_id_set_once`) |
| S17 | Email & SMS | Done | `/platform/communications/{settings,test,rules,templates/:key}` | `/communications`; readable by `platform.audit.read` |
| S18 | Activity log | Done | `/platform/audit-events` (+ export, integrity, `:id`), `/platform/location-access` (+ export) | `/activity` (+ `?view=location`), `/activity/:eventId` (S18-A). UI-10 folded in. Accepts `entityType`/`entityId` deep links |
| S19 | Platform reports | Done | `/platform/reports/{summary,paid-units/daily,companies,rate-versions,export,pilot-measures,pilot-baselines}` | `/reports` incl. pilot baselines (record, second-person approve with step-up) |
| S20 | Support access | Done | `/platform/support-access/{options,requests,…/withdraw,…/end,…/resource}`; company side `/support-requests` | `/support-access`, `/support-access/:requestId` (S20-A). Company UI for `/support-requests` is Phase 3 |
| S21 | Platform settings | Done | `/platform/settings`, `/platform/job-types`, `/platform/readiness/*`, `/platform/terms/*`, `/platform/declarations/*` | `/settings` (+ readiness, terms, declarations sub-pages). UI-13 folded in |
| S22 | Add a company | Done | `POST /platform/companies` (Idempotency-Key), `/platform/companies/plan-options` | `/companies/new`. Creation reason required (BRD-p15-23); Valid from (BRD-p18-45) |
| S23 | Suspend company | Done | `GET …/suspension-impact`, `POST …/suspend` (step-up) | `/companies/:companyId/suspend`. Restricted companies keep sign-in; "Review on" reminder via outbox |
| S24 | Confirm import | Done | `POST /platform/catalogue/imports/:id/commit` (step-up, Idempotency-Key) | `/catalogue/import/:importId/confirm`. Product data licence gate (BRD-p17-12) |
| S25 | Adjust company credits | Done | `POST /platform/companies/:id/credit-adjustments`, `/platform/credit-adjustments/*` (approve with step-up, second person) | `/companies/:companyId/credits/adjust`, `/ledger/adjust`; S14-A `/ledger/adjustments/:adjustmentId`. Reviewer email `credit_adjustment_review` |

### Company Admin

| ID | Screen | Status | API | Notes |
|---|---|---|---|---|
| C01 | Installation dashboard | Done | `GET /dashboard/summary`, `/dashboard/jobs-created`, `/dashboard/attention`, `GET /search` | `/dashboard` (also UI-CA-01): KPI cards count exactly what C02 shows (shared `JobListService.filterSql`), date range in the URL (max `dashboard.maxRangeDays`), jobs-created chart, attention list (missing units, location flags, documents, expired signatures, overdue tasks) linking to the target page; header search (jobs and customers, tenant scoped, contact details only with customers.contact_details); filters open C33 with `?returnTo=dashboard` |
| C02 | STC jobs | Done with exceptions | `GET /jobs`, `/jobs/counts`, `/jobs/filter-options`, `POST /jobs/selection-summary`, `GET /jobs/export` | `/jobs`; tabs, filters, sort and page in the URL; selection summary (fees need billing.read); CSV export needs jobs.read + reports.download (audited `jobs.exported`, direct up to 50,000 rows, no 202 background export). Also UI-CA-02 |
| C03 | Job and customer | Done | `POST /jobs` (Idempotency-Key), `PATCH /jobs/:id`, `PUT /jobs/:id/customer`, `POST /customers/match` | `/jobs/new`, `/jobs/:id/edit/customer`; job number from the company sequence (never reused); masked customer match. Switching to a brand-new customer once one is linked is not supported (pick another existing customer) |
| C04 | Installation site | Done with exceptions | `PUT /jobs/:id/site`, `POST /sites/:id/pin`, `GET /sites/:id/pin-history`, `/geo/address-suggestions`, `/geo/address-details/:placeId` | Address lookup via GEOCODER (nominatim or a JSON dataset at GEOCODER_DATASET; otherwise "not configured" and manual address + pin). Lazy Leaflet map with typed lat/long (WCAG 2.5.7); tiles from VITE_MAP_TILE_URL (OSM default is dev only). With `VITE_GOOGLE_MAPS_API_KEY`: Google Maps and Places instead (23 Dec 2026). Pin reads/writes recorded in the location access log. Maps not yet checked in a real browser |
| C05 | System equipment | Done | `GET/POST/PATCH/DELETE /jobs/:id/equipment`, `GET /jobs/:id/rule-options`, `/catalogue/products` | Catalogue snapshot per line, listing checked on the installation date; pending-verification models allowed with a warning. Real products need an active product-data licence (UI-12-A); the demo seed records a clearly labelled development-only licence (DEMO-LICENCE-0001, usage rights only) so demo products are selectable |
| C06 | Installation details | Done | `PATCH /jobs/:id`, `GET /jobs/:id/rule-options` | Autosaves drafts 1.5 s after the last change; deeming periods and PV system class (BRD-p11-06, new `jobs.pv_system_class`) come from the rule version in force; the class field shows only when the rule lists classes |
| C07 | Team and assignments | Done | `GET /jobs/:id/team-candidates`, `GET/PUT /jobs/:id/assignment-plan` | `/jobs/:id/edit/team` (reassignment editor once assigned). Credential, availability and role checks; full team checks now also feed `GET /jobs/:id/validation` and the stored validation status |
| C08 | Review and assign | Done | `POST /jobs/:id/assignments` (Idempotency-Key) | `/jobs/:id/edit/review`; pins the checklist version (409 TEMPLATE_CHANGED), creates tasks and slots, books the visit, notifies the crew (job_assignment), audits `job.assigned`; duplicate acknowledgement; COMPANY_RESTRICTED in restricted mode |
| C09 | Linden Road solar | Done | `GET /jobs/:id/overview`, `PUT /jobs/:id/external-status`, `GET /jobs/:id/status-history` | Workspace layout (status pill, Edit, Cancel, tab bar; a tab shows only when its route exists); external registry status separate from job status |
| C10 | Installation team | Done | `GET /jobs/:id/team`, `POST /jobs/:id/reassignments` | `/jobs/:id/team`; history from audit (job.assigned, job.reassigned); links to `/jobs/:id/activity?eventType=assignments`. 'Correction assigned' and 'Notification failed' items wait for evidence and notifications data (3b) |
| C11 | Equipment and serials | Done | `GET /jobs/:id/equipment`, `GET /jobs/:id/evidence/serial-register`, `POST /jobs/:id/evidence/serials/:serialId/decisions` | `/jobs/:id/equipment`; the serial register and serial decisions are on the C13 Photos & serials tab; Totals panel links to C20 (estimates.read). Battery module viewers are C14 |
| C12 | Evidence requirements | Done with exceptions | `GET /jobs/:id/requirements`, `/jobs/:id/tasks/:taskId`, `/jobs/:id/field-preview` | `/jobs/:id/requirements?focus=`; field-view drawer; distances recorded in the location access log (no e2e fixture with GPS evidence yet). Links to C13/C15 routes that arrive in 3b |
| C13 | Photos and serials | Done | `GET /jobs/:id/evidence` (cursor, `limit` ≤ 60), `/evidence/serial-register`, `POST /evidence/bulk-decisions`, `/evidence/exports` | `/jobs/:id/photos`; gallery with counts, filters, missing slots, serial register, "Installer attendance" section (`section=attendance`: ARR-01/MID-01/END-02 selfies with the installer name when more than one installer; missing attendance held for compliance review → `/audit?taskId=&mode=escalate`), bulk accept (location exceptions and restricted items excluded), ZIP export (file access log) |
| C14 | Battery module 05 | Done | `GET /jobs/:id/evidence/:assetId` (+`/file`), `POST /evidence/:assetId/decisions` | `/jobs/:id/photos/:assetId`: one viewer for C14/C39/C41/C42 (capture map with pin, radius and camera point; integrity; attempts; decisions accept/flag/release with expectedVersion); "Request correction" opens C15 with the task, slot and attempt prefilled |
| C15 | Request a correction | Done | `GET /jobs/:id/issues/form-options`, `POST /jobs/:id/issues` (Idempotency-Key), `GET /jobs/:id/issues` | `/jobs/:id/audit?taskId=&slots=&assetId=&mode=escalate` (UI-JW-09 Audit tab): correction or compliance escalation, assignee, due time in the company time zone, channels; job issue list with mobile preview; Final approval panel (readiness gates, step-up approve) on the same tab |
| C16 | Signatures | Done with exceptions | `GET /jobs/:id/signatures`, `/jobs/:id/declarations/:id` (+`/file`), `POST /jobs/:id/signature-requests/:id/revoke`, `/signing-sessions`, order exceptions | `/jobs/:id/signatures`: role cards, declaration viewer, revoke, in-person session; signature summary also on C09 overview. Order exceptions need `signing.orderExceptionReasonCodes` (unset, see open items) |
| C17 | Job documents | Done | `GET /jobs/:id/documents`, uploads (`/documents/uploads`, resume), `POST /jobs/:id/documents`, `GET /documents/:id`, `/file` | `/jobs/:id/documents`: groups, requirement rows, versions, scan state (file safety check via the outbox), signed file links (file access log). Documents lock when the job is approved |
| C18 | Review queue | Done | `GET /review-queue`, `GET /jobs/:id/readiness` | `/review-queue`: two panels ("Awaiting decision" list + "{job} • Final checks" from readiness, type-driven alert and CTA), selection in `?item=` (default the `?jobId=` match), Enter / double-click opens, "Activity log" header button, `installedFrom`/`installedTo` URL keys; item types (field_submitted, resubmission, location_flag, duplicate_serial, document_review, signature_expired/declined, ready_for_approval, field_request, …), state in the URL, links to the target page (ready_for_approval → `/jobs/:id/report`) |
| C19 | Report and export | Done | `GET /jobs/:id/report`, `/report/preview`, `POST /jobs/:id/billing-events`, `GET/POST /jobs/:id/reports`, `GET /jobs/:id/reports/:version`, `POST …/download-url`, `POST …/generate` | `/jobs/:id/report` (UI-JW-10 Report tab): pack contents and readiness, export fee quote, export gate (paid / covered / not required / payment required / pending), pack generation (outbox, retries `reports.generationMaxAttempts`), signed download links (`reports.downloadUrlMinutes`, file access log), SHA-256 of the PDF recorded and the job moved to Exported. Approving on C15/C45 now opens this page; the C18 ready_for_approval item links here. API uses the pack version (`/reports/:version`) where the spec says `:reportId` |
| C20 | Indicative STC estimate | Done | `GET /jobs/:id/estimate`, `POST /jobs/:id/estimates` (Idempotency-Key), `PATCH /estimate/external-values`, comparison, reconciliations, review | `/jobs/:id/estimate` (Equipment tab highlighted); "Estimate unavailable" until a calculation runs; rule version in force on the installation date, never a constant fallback; a material change invalidates the current estimate (`stc_estimates.status = 'invalidated'`) |
| C21 | Billing and usage | Done | `GET /billing/summary`, `POST /billing/fee-estimate`, `GET /billing/invoices` (+`/export`) | `/billing` (also UI-CA-11): plan and rates from the active plan version, seats, month usage, credits, receipts list and CSV; "not configured" states when tax policy or issuer are unset (charging blocked with TAX_NOT_CONFIGURED) |
| C22 | Review payment | Done | `GET /billing/events/:id`, `POST /billing/events/:id/quotes`, `POST /billing/events/:id/checkout` (step-up, Idempotency-Key), `POST /billing/events/:id/agreement` | `/billing/checkout/:billingEventId`: quote (units × rate from the plan version, tax from settings), hosted checkout or credits; agreement alternative only when configured |
| C23 | Payment confirmed | Done | `GET /billing/payments/:id`, `POST /billing/payments/:id/refresh` | `/billing/payments/:paymentId`: status only from the verified provider event (webhook) or provider lookup (refresh, cooldown); the return URL never marks a payment paid; polls while the receipt or pack is pending |
| C24 | Team members | Done | `GET /team/members`, `/team/members/:id`, `/team/members/:id/open-assignments` | `/team`; seats pill (active + invited), credential alerts, URL list state. Also UI-CA-04 |
| C25 | Invite a team member | Done with exceptions | `POST /team/invitations` (+resend, withdraw), `PATCH /team/members/:id` (+suspend, reactivate, remove, mfa/reset), credentials, `/files/uploads` | `/team/invite` (honours `?returnTo=` from C07/C31), `/team/:memberId`; step-up for access changes; removal blocked with OPEN_ASSIGNMENTS. Invitations allowed in a restricted (expired) company, refused while suspended |
| C26 | Roles & permissions | Done | `GET /roles`, `/roles/:id`, `/permissions`, `PUT/DELETE /roles/:id` | `/roles`, `/roles/:roleId`; nav visible with roles.read or roles.manage; impact confirmation; separation of duties and permitted combinations from platform settings (proposed defaults) |
| C27 | Operations reports | Done with exceptions | `GET /reports/operations` (+`/export`), `GET /reports/installations` (+`/export`) | `/reports` (also UI-CA-12): KPIs, jobs created, return reasons, crew table, pilot measures against configured baselines; installations register; CSV exports (operations.export, audited; installations list also open to reports.download, customer names only with customers.read), range limited by `reports.operationsMaxRangeDays` |
| C28 | Company settings | Done with exceptions | `GET /company/settings`, `PATCH /company/profile`, `PATCH /company/defaults`, logo, notification policies, integration status, partners | `/settings` (also UI-14); read-only without settings.manage; business hours (C07 arrival defaults, C31 columns) added to Job defaults |
| C29 | Notifications | Done with exceptions | `/notifications` (list, unread-count, read, read-all), `GET /company/platform-contact` | `/notifications` (also UI-13). The "This item is no longer available" toast is not shown; the target page shows its own 404/403 |
| C30 | Job activity | Done with exceptions | `GET /activity` (+export), `/activity/location-access` (+export) | Company `/activity` with location-access tab; job tab `/jobs/:id/activity` (honours `?eventType=`). Event rows link without a permission check |
| C31 | Crew schedule | Done | `GET /schedule` | `/schedule`; day/week views; columns from company business hours (now editable on C28) |
| C32 | Customer directory | Done with exceptions | `GET /customers`, `/customers/suburbs` | `/customers` browse and wizard picker mode (`?select=job&jobId=`); contact details only with customers.contact_details. No archive endpoint yet |
| C33 | Job filters | Done | `GET /jobs/filter-options` | `/jobs/filters`; filters kept in the URL only (no saved filters) |
| C34 | Safety certificate | Done | `POST /jobs/:id/documents/uploads`, `POST /jobs/:id/documents`, `PATCH /jobs/:id/documents/:id/review` | `/jobs/:id/documents/new` and `/jobs/:id/documents/:documentId` (upload and review mode): COES reference and issue date, default version, accept/return with reason; read only once locked |
| C35 | Invoice INV-881 | Done | `GET /billing/invoices/:id`, `POST …/download-url`, `POST …/resend` | `/billing/invoices/:invoiceId`: receipt with lines, tax, payment reference, delivery; PDF (pdfkit, bundled Inter fonts) via signed link; resend limited by `billing.receiptResendPerHour` |
| C36 | Payment unsuccessful | Done | as C23 | Failed, cancelled or expired payment state on `/billing/payments/:paymentId` with retry back to checkout |
| C37 | Account security | Done | `/auth/security*`, `/auth/sessions*`, `/auth/mfa/*` | `@solara/web-auth` AccountSecurityPage at `/settings/security` (also `/account/security` in super-admin) |
| C38 | PV job validation | Done with exceptions | `GET /jobs/:id/validation`, `/jobs/:id/duplicates` | `/jobs/:id/edit/validation`; includes the assignments module's team checks |
| C39 | Site overview | Done | as C14 | Evidence viewer (site overview task) |
| C40 | Correction sent | Done | `GET /jobs/:id/issues/:issueId`, `PATCH`, `POST /decisions`, `/notifications/retry`, `GET /field-preview` | `/jobs/:id/audit/:issueId`: status, delivery and retry, cancel with reason, mobile preview; site review requests from the field show "Resolve site review" (`resolve_site_review`, evidence.review) |
| C41 | Installed array | Done | as C14 | Evidence viewer (array task) |
| C42 | Inverter and battery | Done | as C14 | Evidence viewer (inverter and battery tasks) |
| C43 | Send a signing link | Done | `GET /jobs/:id/signature-requests/customer/link-options`, `POST /signature-requests/preview`, `POST /jobs/:id/signature-requests` (Idempotency-Key) | `/jobs/:id/signatures/customer/send`: channel, recipient, validity from the offered options, message preview; resend revokes the previous link (401 SIGNING_LINK_REVOKED). Available after the professional declarations are signed (409 PROFESSIONAL_SIGNATURES_OUTSTANDING) |
| C44 | Review resubmission | Done | `GET /jobs/:id/issues/:issueId`, `POST /decisions` (accept_resubmission, return, report_mismatch) | `/jobs/:id/audit/:issueId/review`: own-work warning hides Accept |
| C45 | Verify module 06 | Done | `GET /jobs/:id/serials/:serialId/verification`, `GET /jobs/:id/readiness`, `POST /jobs/:id/reviews` (step-up) | `/jobs/:id/audit/:issueId/verify`: match confirmation then approve; 409 GATES_NOT_MET lists open items. Approval locks current job documents |
| C46 | Buy STC credits | Done | `POST /billing/credit-purchases/preview`, `POST /billing/credit-purchases` (step-up, Idempotency-Key) | `/billing/credits/buy`: unit price from the plan version, tax from settings; one open purchase at a time (409) |
| C47 | Payment pending | Done | as C23 | Pending state with provider steps and "Check again" (refresh cooldown) |
| C48 | Final pack preview | Done | `GET /jobs/:id/reports/:version`, `POST …/download-url` | `/jobs/:id/report/:packVersion`: cover, contents, hash and generator version, download |
| C49 | Credit purchase receipt | Done | as C23 / C35 | Settled purchase: ledger `purchase` entry, opening and closing balance, receipt INV-### issued by the billing worker |
| C50 | Create a custom role | Done | `POST /roles` (step-up, Idempotency-Key) | `/roles/new`; every action starts Denied; 422 grant problems listed |
| C51 | Support request | Done | `/support-requests` (+grant, decline, revoke) | `/support` list and `/support/:requestId` with countdown and access log |

### Field app & signing

Field API (wave 3b): ready for Phase 4. The Flutter screens below are still Planned, but every M-screen has its REST
endpoints built and covered by e2e tests (`backend/test/field.e2e-spec.ts`, `evidence.e2e-spec.ts`,
`review.e2e-spec.ts`, `signatures.e2e-spec.ts`, `documents.e2e-spec.ts`): `GET /field/home`, `/field/jobs`,
`/field/jobs/:id` (+`/package` with ETag, `/checklist`, `/contacts`, `/equipment/:lineId`), `/field/tasks/:id`
(+`/history`), check-ins and site review requests (M06/M09), uploads (`/field/uploads` start/complete/abort/status,
signed PUT), `POST /field/tasks/:id/assets`, attempts (+submit), capture events, serials and duplicate check
(M10–M12, M14, M49), recovery grants, issues and resubmissions (`/field/issues`, M15/M16/M35), hand-off
(`GET /field/jobs/:id/handoff`, `POST /field-submissions`, M51/M56), field signatures and customer signing links or
hand-over (M17–M21, M25, M37, M38, M40, M44, M53), COES upload from the field (M52, `/field/jobs/:id/documents*`).
Contract: `docs/contracts/field-api.md`.

| ID | Screen | Status | API | Notes |
|---|---|---|---|---|
| SIGN-VERIFY | Customer signing (public web) | Done | `GET /signing/:token`, `POST /verification-code`, `/verify`, `GET /document`, `POST /signature`, `/decline`, `/close`, `/renewal-requests` | company-admin `/sign/:token` and `/sign/closed` (no sign-in; page manages its own title): code by email or SMS (template `signing.verification_code`), HttpOnly session cookie, review PDF, sign once (410 LINK_USED), revoked link 401 SIGNING_LINK_REVOKED. Web equivalent of M19–M21, M41, M54 |
| M01 | Field sign in | Done | `POST /auth/login`, `/auth/mfa/verify`, `/auth/select-company` | `/sign-in`. No biometric unlock |
| M02 | Device permissions | Done | `POST /auth/consents`, `PUT /auth/device` | `/permissions`. The system permission prompts were not run on a device |
| M03 | My day | Done | `GET /field/home`, `GET /field/me` | `/home`. An expired credential shows a red alert. No cover photo (the API has none) |
| M04 | Job details | Done with exceptions | `GET /field/jobs/:jobId/package` | `/job/:jobId`. No cover photo. The visit row is added to the design. A person who is only the designer goes on to M25; the main button follows the next step of the job |
| M05 | Job checklist | Done | `GET /field/jobs/:jobId/package` | `/job/:jobId/checklist`. A returned item opens M15 for its assignee, a held one M48. Buttons to "Before you leave" (M51) and the signatures (M17) |
| M06 | Site check-in | Done with exceptions | `POST /field/jobs/:jobId/check-ins`, `/site-review-requests` | `/job/:jobId/check-in`. The map is a labelled diagram: no tile provider is chosen |
| M07 | Property photo | Done with exceptions | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | `/job/:jobId/task/:taskId/camera`. Torch on or off; no automatic flash |
| M08 | Review photo | Done with exceptions | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | `/job/:jobId/capture/:captureId`. Diagram instead of a map |
| M09 | Location alert | Done with exceptions | `POST /field/jobs/:jobId/site-review-requests` | `/job/:jobId/check-in/:arrivalId/alert`. Diagram instead of a map |
| M10 | Battery serials | Done | `GET /field/jobs/:jobId/package` | `/job/:jobId/equipment/:lineId` |
| M11 | Scan serial | Done with exceptions | `POST /field/tasks/:taskId/serials` | `/job/:jobId/task/:taskId/scan`. Barcode decoding was not run on a device; accepted code types are not configurable |
| M12 | Duplicate serial | Done with exceptions | `POST /field/tasks/:taskId/capture-events` | `/job/:jobId/task/:taskId/scan/:captureId/duplicate`. The frame of a blocked duplicate stays on the device (no upload endpoint) |
| M13 | Sync centre | Done with exceptions | all queued writes | `/sync`, and `/job/:jobId/sync` from inside a job. Refused items ("Not received") are kept apart from items the office has ("Held for review"), with the reason, "Send again", "Capture again" and contacts. Corrections that are ready show a way to M16. Storage warning levels are fixed in the app, not a setting |
| M14 | Scan result | Done with exceptions | `POST /field/tasks/:taskId/serials` | `/job/:jobId/task/:taskId/scan/:captureId`. Diagram instead of a map |
| M15 | Correction request | Done | `GET /field/issues/:issueId` | `/job/:jobId/issue/:issueId`. Saved scan, new capture or report, depending on what the policy and the stage allow. A closed correction names who closed it and when |
| M16 | Resubmit task | Done | `POST /field/issues/:issueId/resubmissions` | `/job/:jobId/issue/:issueId/resubmit`. Needs a connection; captures made offline wait on the phone. A refused photo can be set aside and replaced |
| M17 | Signatures | Done | `GET /field/jobs/:jobId/signatures` | `/job/:jobId/signatures`. Shows an exception to the signing order approved by the office |
| M18 | Installer declaration | Done with exceptions | `GET /field/signature-requests/:requestId`, `POST …/signatures` | `/job/:jobId/signatures/:requestId/sign`. Published text, version and content hash; needs a connection. No alternative yet for people who cannot draw a signature (Q18) |
| M19 | Customer review | Done with exceptions | `POST /field/jobs/:jobId/customer-signing/handover`, `GET /signing/:token`, `/document` | `/customer/:requestId` in Customer mode (locks the app, not the phone) |
| M20 | Customer signature | Done with exceptions | `POST /signing/:token/signature` | `/customer/:requestId` in Customer mode (locks the app, not the phone). Q18 applies |
| M21 | Signing complete | Done with exceptions | `POST /signing/:token/close` | `/customer/:requestId` in Customer mode (locks the app, not the phone) |
| M22 | Assigned jobs | Done | `GET /field/jobs` | `/jobs` |
| M23 | Alerts | Done with exceptions | `GET /field/notifications`, `/read`, `/read-all` | `/alerts`. Alerts open the correction, hold, signature or document they are about; a returned document alert carries no task, so with several document tasks it opens the checklist. Push through Firebase when the build has its file, otherwise polling |
| M24 | My profile | Done | `GET /field/me` | `/profile` |
| M25 | Designer review | Done | `GET /field/jobs/:jobId/design-review`, `POST /field/signature-requests/:requestId/issues` | `/job/:jobId/design-review`. "Report mismatch" is queued offline. Totals with an unrated product read "Not entered" |
| M26 | Field help | Done | — | `/help`. "Missing stage evidence" opens the report form (M30), with a job chooser when no job is open |
| M27 | Start selfie | Done | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | Camera route, task ARR-01 |
| M28 | Mid-stage selfie | Done | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | Camera route, task MID-01 |
| M29 | Completion selfie | Done | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | Camera route, task END-02 |
| M30 | Compliance review | Done | `POST /field/tasks/:taskId/compliance-holds`, `/field/issues/:issueId/escalations` | `/job/:jobId/report`. Queued offline; states what was found on this phone |
| M31 | Offline mode | Done | — | `/offline`. Also opens with a connection and then says "Online" |
| M32 | Activate account | Done with exceptions | `GET /auth/invitations/:token`, `/auth/invitations/accept`, terms | `/activate`, with a step for the published terms. The API does not require the terms from field users who are already active |
| M33 | Site contacts | Done | `GET /field/jobs/:jobId/contacts` | `/job/:jobId/contacts`. Call and Message, only when the server shares a number. Closed jobs share no contacts |
| M34 | Technician tasks | Done | `GET /field/jobs/:jobId/package` | Checklist route, `view=technician` |
| M35 | Correction submitted | Done | `GET /field/issues/:issueId` | `/job/:jobId/issue/:issueId/sent` |
| M36 | Electrical checks | Done with exceptions | `GET /field/jobs/:jobId/package`, `GET /field/jobs/:jobId/documents` | Checklist route, `view=electrician`. Certificate with file, version, office state and return reason; opens in the app. "Add certificate" (M52) and "Electrical declaration" (M53). No photo in the header (the API has none) |
| M37 | Request signature | Done | `GET /field/jobs/:jobId/customer-signing/link-options`, `POST …/links` | `/job/:jobId/signatures/request`. Contacts are masked and read only; delivery depends on the configured e-mail and SMS providers. "Preview expired link" of the design is a prototype link and is left out |
| M38 | Installer signature cleared | Done | — | State of M18, M44 and M53 |
| M39 | Request a change | Done with exceptions | `POST /signing/:token/decline` | `/customer/:requestId` in Customer mode (locks the app, not the phone) |
| M40 | Customer signature cleared | Done with exceptions | — | `/customer/:requestId` in Customer mode (locks the app, not the phone). State of M20 |
| M41 | Session closed | Done with exceptions | — | `/customer/:requestId` in Customer mode (locks the app, not the phone). Staff unlock with the phone's own lock or their password |
| M42 | Upcoming visits | Done | `GET /field/jobs?scope=upcoming` | `/jobs?tab=upcoming`. Prepares up to the number of jobs set by the office |
| M43 | Completed visits | Done | `GET /field/jobs?scope=completed` | `/jobs?tab=completed`. A locked record shows type, capacity, installation date and read-only checklist counts; no customer details, contacts or directions |
| M44 | Designer sign-off | Done with exceptions | as M18 | Declaration route for the designer. Q18 applies |
| M45 | Start evidence | Done with exceptions | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | Review route (M08) for ARR-01 |
| M46 | Mid-stage evidence | Done with exceptions | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | Review route (M08) for MID-01 |
| M47 | Completion evidence | Done with exceptions | `POST /field/tasks/:taskId/attempts`, uploads, `/assets`, `/submit` | Review route (M08) for END-02 |
| M48 | Evidence on hold | Done | `GET /field/issues/:issueId` | `/job/:jobId/hold/:issueId`. Also shows the outcome |
| M49 | Scan PV label | Done with exceptions | `POST /field/tasks/:taskId/serials` | Scan route for PV-04. See M11 |
| M50 | Inverter evidence | Done | `GET /field/jobs/:jobId/package` | Equipment route for inverters |
| M51 | Before you leave | Done | `GET /field/jobs/:jobId/handoff`, `POST /field/jobs/:jobId/field-submissions` | `/job/:jobId/before-you-leave`. Names each blocker with a way to it. Held items are listed and do not block. Records the office refused do not block either; the lead confirms them by name |
| M52 | Upload COES | Done with exceptions | `POST /field/jobs/:jobId/documents`, uploads | `/job/:jobId/task/:taskId/document`. Encrypted and queued offline. Memory use with large PDFs was not measured |
| M53 | Electrician sign-off | Done with exceptions | as M18 | Declaration route for the electrician. Q18 applies |
| M54 | Expired link | Done with exceptions | `GET /signing/:token` | `/customer/:requestId` in Customer mode (locks the app, not the phone). The link page itself is on the web (SIGN-VERIFY). Not tested at 320 x 568 with 200 % text |
| M55 | Panel captured | Done | `POST /field/tasks/:taskId/serials` | `/job/:jobId/serial/:serialId` |
| M56 | Sent to the office | Done | `GET /field/jobs/:jobId/field-submissions/latest` | `/job/:jobId/submission/:submissionId` |

### UI-folder pages without a v3 equivalent (built in v3 style)

| Source | Page | Portal | Status |
|---|---|---|---|
| 02-Super-Admin/03 | Users & access | Super Admin | Done: UI-03 `/users` (`/platform/users`, `/platform/roles`, invitations, MFA reset, sessions, suspend/reactivate; step-up) |
| 02-Super-Admin/05 | Transactions | Super Admin | Done: UI-05 `/transactions` (`/platform/transactions`, attention queue, CSV export) |
| 02-Super-Admin/08 | Checklist templates (→ Task library) | Super Admin | Done: UI-08 `/checklist-templates`, UI-08-A `/checklist-templates/:templateId` |
| 02-Super-Admin/11 | Notifications | Super Admin | Done: UI-11 `/notifications` (inbox) and `?tab=messages` (message log, retry) |
| 02-Super-Admin/09 | Reports (UI-09) | Super Admin | Done: folded into S19 `/reports` |
| 02-Super-Admin/10 | Activity (UI-10) | Super Admin | Done: folded into S18 `/activity` |
| 02-Super-Admin/13 | Settings (UI-13) | Super Admin | Done: folded into S21 `/settings` |
| 02-Super-Admin/12 | Integrations | Super Admin | Done: UI-12 `/integrations`, UI-12-A `/integrations/:integrationKey` (product data licences) |
| 01-Company-Admin/01 | Dashboard (UI-CA-01) | Company Admin | Done: folded into C01 `/dashboard` |
| 01-Company-Admin/11 | Billing & credits (UI-CA-11) | Company Admin | Done: folded into C21 `/billing` (C46 `/billing/credits/buy`) |
| 01-Company-Admin/12 | Reports (UI-CA-12) | Company Admin | Done: folded into C27 `/reports` |
| 01-Company-Admin/02 | STC jobs (UI-CA-02) | Company Admin | Done: folded into C02 `/jobs` |
| 01-Company-Admin/03 | Customers (UI-CA-03) | Company Admin | Done: C32 `/customers` and customer detail `/customers/:customerId` with edit dialog (`PATCH /customers/:id`, rowVersion) |
| 01-Company-Admin/04 | Installation team (UI-CA-04) | Company Admin | Done: folded into C24 `/team` |
| 01-Company-Admin/05 | Equipment catalogue (UI-CA-05) | Company Admin | Done: `/catalogue`, `/catalogue/:productId` (read only; model/correction request modal). Manufacturer and listing-status filters are single-select |
| 01-Company-Admin/14 | Settings (UI-14) | Company Admin | Done: folded into C28 `/settings` |
| 01-Company-Admin/06 | Evidence review (company-wide queue) | Company Admin | Done: UI-CA-06 `/evidence` (`GET /evidence-review`, tabs and counts) |
| 01-Company-Admin/07 | Signatures (company-wide) | Company Admin | Done: UI-CA-07 `/signatures` (`GET /signatures`, CSV export, resend) |
| 01-Company-Admin/08 | Documents (company-wide) | Company Admin | Done: UI-CA-08 `/documents` (`GET /documents`, `/documents/missing`) |
| 01-Company-Admin/09 | Audit issues | Company Admin | Done: UI-CA-09 `/audit-issues` (`GET /issues`; readers include compliance.assess) |
| 01-Company-Admin/10 | STC calculator | Company Admin | Done: UI-CA-10 `/calculator` (`GET /calculator/context`, `POST /calculator/estimates`; not saved to a job) |
| 01-Company-Admin/13 | Notifications | Company Admin | Done: UI-13 folded into C29 `/notifications` |
| 03-Job-Workflow/01–10 | Job workflow tabs (mapped onto C08–C20 workspace) | Company Admin | Done: UI-JW-01 wizard frame (C03–C08, C38), UI-JW-02 C09, UI-JW-03 C10, UI-JW-04 C11, UI-JW-05 C12 (wave 3a); UI-JW-06 Photos C13, UI-JW-07 Signatures C16, UI-JW-08 Documents C17, UI-JW-09 Audit C15 (wave 3b); UI-JW-10 Report C19 `/jobs/:id/report` (wave 3c) |

## Acceptance tests (docs/reference/Acceptance_tests.csv)

| Test | Scenario | Status |
|---|---|---|
| T01 | Publish a new checklist while two companies have jobs in progress. | Not run |
| T02 | Import two identical models, an expired model and one valid revision. | Not run |
| T03 | Create a PV job and a PVB job. Leave the date blank and switch to stand-alone. | Not run |
| T04 | Assign an expired installer and try another company’s photo URL. | Not run |
| T05 | Capture offline, restart, move away, then retry twice. | Not run on a device; the same path passes on the host against a live API (waves 4a and 4b) |
| T06 | Test 22 panel serials with one duplicate, then five of six batteries. | Not run |
| T07 | Return one invalid serial and a missed historic stage selfie. | Not run as written; a returned photo, corrected offline and accepted, passes on the host against a live API (wave 4b) |
| T08 | Change signed data and try an expired or reused signing link. | Not run as written; signing a changed declaration is refused on the host against a live API (wave 4b) |
| T09 | Compare CER fixtures at date and capacity boundaries. Remove the matching rule. | Not run |
| T10 | Use 219 units at 40¢. Fail, retry and send a duplicate success. | Not run |
| T11 | Export, download again, change material data and reopen. | Not run |
| T12 | Reverse a payment, suspend access and restore a backup. | Not run |

## Pending decisions and open questions

Development continues on the default stated in each question (the specs record their assumptions). The client should
confirm or correct these; answers are applied as configuration where possible (platform settings, templates, rates).

### Commercial and regulatory (BRD decisions)

| # | Question | Default used |
|---|---|---|
| D1 | Payment gateway (BRD p.12) | Provider adapter with a sandbox simulator and Stripe hosted checkout |
| D2 | GST on platform service fees | Tax lines hidden until a tax policy is configured in platform settings |
| D3 | Minimum charge, tiers, prepaid expiry, refund entitlements, separate PV and battery rates | Configurable per plan version; separate PV/battery rates supported; no expiry unless configured |
| D4 | Verified STC parameters (zone ratings, deeming, battery factors, bands) | Entered and second-person verified by the platform; demo seed uses an illustrative version only (estimates flagged "Illustrative") |
| D5 | Declaration and consent wording | Versioned declaration templates managed by the Super Admin; seed wording marked "sample" until approved |

### From the screen specs

**super-admin-1** (`docs/specs/super-admin-1.md` → Open questions)

1. Sign-in: confirm the app domains for the cross-app handoff, and whether one person can hold both platform and company access (workspace switcher vs a static label).
2. Password recovery: confirm a public /recover-access page and the MFA-reset path for platform admins.
3. Thresholds (7 / 30 / 90 days) were inferred from the sample data; confirm them.
4. Should Paid STCs be gross or net of reversals? Is GST charged on service fees?
5. Included units: which period they cover, and the order they are used (assumed PV first). Overage options, feature-flag list, extra billing events, and whether PV and battery rates may differ.
6. Plan name is stored per version and applied on activation; no proration when a company changes plan (assumed).
7. CER method structure and factors must be confirmed by the scheme specialist with reference fixtures. Seed bands (100/60/15%, 14/28/50 kWh) are unverified. Does the author count toward 'Reviewers: 2 required'?
8. Template model: are task definitions global with copy-on-write versions? Is the version materialised at assignment? Does template publishing need a second person?
9. Which task labels are canonical: Task_matrix or S11 (ARR-01, END-02, PV-04 roles)? Also confirm the preview grouping (previewGroup).
10. Dashboard: the UI-folder recent jobs list with customer names was omitted because of the BRD p.4 PII boundary; client to confirm.
11. The S04 'Company access' admin item links to Support access; should it link to /users instead?
12. ABN: mandatory or optional? Is masking to the last 3 digits enough? Is an ABR lookup needed?
13. Catalogue series display ('AX series' vs stored 'AX'); source and licensing of product images; how model requests are handled on the platform side.
14. Import limits (5 MB / 5,000 rows, ISO dates); should an expired Active row be blocked or auto-retired?
15. Are more platform roles needed (finance, catalogue editor, support), and should roles be editable?
16. The Trial plan has no S05 card; it is assumed to show 'To be confirmed' pricing. Does the '52 companies' total exclude archived companies?
17. Which reconciliation resolutions on Transactions are allowed, and who approves them (Finance)?
18. 'Authorised' assignees in the Task matrix are modelled as role + requires_accreditation; which accreditation applies to each task?
19. Catalogue seed status: v3 shows Active / Product register, the CSV shows Draft / Demo only, the UI folder shows Unverified. Which applies before any production load?

**super-admin-2** (`docs/specs/super-admin-2.md` → Open questions)

20. Which payment gateway (procurement)? Built as an adapter plus sandbox simulator; 'Hosted gateway' is a placeholder.
21. GST/tax on service fees is undecided. Tax rows stay hidden until a tax policy is configured.
22. Refund approval: is the same permission (platform.payments.refund) with a different person enough, or is a separate approve permission needed?
23. The sender name shows 'Bayline via Solara' on a platform-wide screen. Assumed to be the pattern '{company} via Solara'. Can companies override it?
24. Can suspended or expired companies re-download export packs they already paid for? **Yes (confirmed by the product owner, 20 Dec 2026).** Does a lapsed subscription become 'expired' with the same restricted mode? Assumed yes.
25. The Expiring threshold is assumed to be 7 days (Coastal Grid at 4 days shows Expiring, Bayline at 14 days shows Active).
26. Does S13's 'Publish version 5' go through the UI-08-A submit/approve flow (approver ≠ author)? Coordinate with super-admin-1. Is :templateId in /tasks routes a template version ID?
27. Nav labels and order (Activity vs Audit Log), and moving the header bell from S18 to /notifications, need confirming with super-admin-1.
28. ABN: checksum only, or a live ABN Lookup integration (not in the BRD p13 list)?
29. Support access: 24 h lapse, 60 min maximum and no extensions are assumed. May platform staff see masked tenant delivery logs without a grant? Assumed yes.
30. Should catalogue import publication need a second approver, as STC rules and templates do? Assumed a single publisher.
31. Plan allowances and credit expiry are modelled as ledger kinds but have no BRD source. Do plans grant allowances, or do credits expire?
32. Can unused credit purchases be refunded? Assumed yes, for unused credits only.
33. Should enabling live payments be restricted to platform_owner?
34. Does the session timeout apply to the web portals only? Assumed yes; the field app follows its own device policy.
35. Are case references (CS-/SUP-) typed by staff from an external ticket system, or should a ticketing integration be built?
36. Daily reconciliation time (assumed 02:00) and report format depend on the gateway.
37. Sample data is inconsistent: the S19 chart sums to about 73.7k against the 82,640 KPI; UI-folder item counts 8/10 differ from the Task matrix 21/25; the S20 reason differs from C51. Everything is derived from data.
38. Is 'Across 5 regions' counting states and territories? Assumed yes.

**company-admin-1** (`docs/specs/company-admin-1.md` → Open questions)

39. Job number prefix SL (v3) vs STC (UI folder); editable per tenant?
40. Add a Drafts tab to C02, and does 'All' exclude drafts and cancelled jobs?
41. Discard draft = soft cancel; retention?
42. Arrival and expected-finish inputs (proposed in C07) required for assignment?
43. Customer success manager field (jobs.accountManagerMembershipId) — where captured?
44. Who maintains the partner and retailer lists?
45. Outside-VIC addresses: warn or block?
46. Assignment groups need a new platform table (task_assignment_groups) — confirm the groups, short labels and field/declaration split
47. Template pinned at assignment with 409 TEMPLATE_CHANGED — confirm against T01
48. field_lead job role vs isPrimary lead installer
49. Required credential per job role and scope (PV vs PVB; state electrical licence)
50. Missing-channel reasons storage and list; postal address on site vs customer
51. Selection fee GST display and label
52. 'Field teams' KPI definition; dashboard date semantics
53. CSV export permission (no jobs.export code) and columns
54. Pending-verification products: warn or block assignment?
55. Map and geocoder provider and licensing
56. Schedule slot derivation and availability/leave data format
57. Multi-company users and company switcher
58. CER enumerations (storeys, mounting, building status, deeming) need specialist confirmation
59. NMI checksum validation and unmasked visibility
60. Naming alignment across the sibling specs (statuses, permission codes, grid enum, search text in URL)
61. Duplicate detection thresholds
62. Meter box and COES questions added to C06 to drive ARR-04 and DOC-01

**company-admin-2** (`docs/specs/company-admin-2.md` → Open questions)

63. Which fields count as a material change when editing a job that is not a draft, and is the 'Edit job' flow with a required reason acceptable?
64. Confirm adding the job status pill to every job tab, which goes beyond the v3 markup.
65. Audit tab landing: v3 links the tab to a prefilled C15. Confirm C15 as the landing page with a target selector and an Issues list.
66. Review queue: confirm that clicking a row selects it and the CTA navigates, rather than every row linking straight to its target.
67. Approval entry point for jobs with no corrections ('Approve report' on C19). Should independent review be enforced by default?
68. Must every asset be explicitly accepted, or does job approval accept synced, unflagged items? Are gallery bulk accept and bulk download wanted?
69. Approval needed for the correction reason list, the default due time (+3 h) and SMS cost/consent for field staff.
70. Signing-link validity options and maximum, and the customer identity verification method (OTP?).
71. C43 shows only an email field while the channel is 'Email and SMS'. Confirm a mobile field appears when SMS is chosen.
72. Is in-person customer signing allowed on the admin web device, or only in the field app (M19)?
73. Cross-company duplicate serial checks, and how to show them without disclosing the other company's identifiers.
74. Who may enter the external reference rate and installation price on C20? Do they belong in the pack?
75. Document types and size limit (25 MB assumed). Do 'Other' files need review before approval?
76. Evidence review page granularity: job-level assumed (the UI folder lists jobs).
77. Calculator rule-input schema (postcode zone, deeming period, battery configuration) from S07, and whether panel-model selection is wanted.
78. Pack branding: the sheet shows the Solara logo. Should the company logo appear instead?
79. GST treatment of platform service fees (amounts are shown before any separate tax).
80. Template label variants (Front of property, Property overview, Site overview) are assumed to be separate template fields.
81. Activity export synchronous limit (10,000 rows assumed) and retention of exported CSV files.
82. Sample-data inconsistencies (Elwood on SL-1033 vs SL-1045; 39 vs 38 STCs on SL-1047) are treated as illustrative.
83. C10 rows link to C25 'Invite a team member' in v3. A member-record route /team/:userId reusing the C25 layout is assumed.

**company-admin-3** (`docs/specs/company-admin-3.md` → Open questions)

84. Which units do prepaid credits cover first when PV and battery rates differ? Assumed: higher-rate units first.
85. Credit price source, credit expiry, and any minimum purchase or charge (Finance decision, BRD p.12/18).
86. GST/tax display and the issuer details on quotes and invoices. Currently 'Tax treatment to be confirmed' with no tax line.
87. Do invited members count as seats? Default thresholds to confirm: credential expiring 30 days, renewal warning 30 days.
88. Timeout defaults to confirm: quote 30 min, provider session 30 min, invitation 72 h, undecided support request 24 h.
89. Are export payment and credit purchase blocked in restricted mode? Are invitations still allowed?
90. Definition of the 'Service fees' KPI, and should 'Unpaid exports' link to a filtered job list?
91. Does the cover's 'kWh storage' show usable or nominal battery capacity?
92. Multiple roles per member: the data model supports it but the C25 design has a single select. Which role combinations are permitted?
93. The design has no explicit licence-type field, although BRD p.4 asks to record licence type. Credential type is currently derived from regulated permissions.
94. Company-level versus per-user notification preferences; mandatory security alerts.
95. Allowed MFA methods (SMS?), and is MFA required for mobile-only users?
96. Post-save navigation: C26, C28 and C37 stay on the page, deviating from prototype hrefs C24, C01 and S01.
97. The estimator is assumed to be built once at /calculator; the other group should reuse POST /billing/fee-estimate.
98. Sample-data conflicts: invoices INV-880 and INV-879 for SL-1046 and SL-1045 versus their C02 statuses; UI-folder STC- numbers and names versus v3 SL- numbers; C27 chart scale versus 50 submissions.
99. Should 'incomplete serial sets per job' and 'upload retries' (BRD p.2 pilot measures) be added to C27?
100. Should credit-only settlements show A$0.00 invoices in the invoice list?
101. Are reference sequences (TX, INV, Q, CR, SUP) platform-wide? Who owns the retailer and partner lists, the company or the platform?

**field-app-1** (`docs/specs/field-app-1.md` → Open questions)

102. Q1: Sign-in is email/mobile + password (assumed). Should mobile users get SMS OTP instead?
103. Q2: Can one user belong to several companies? A company picker after sign-in is assumed.
104. Q3: Confirm the 'never block shutter on GPS' rule and that capture is provisionally allowed after a site review request (compliance lead).
105. Q4: Restricted or suspended tenant: are captures on in-progress jobs allowed while new assignments and exports are blocked?
106. Q5: Offline session limit (72 h) and what happens after expiry.
107. Q6: Is online-only signing acceptable for the pilot, given rural sites?
108. Q7: Must originals discarded before 'Use photo' be retained, or is the metadata-only discard event enough?
109. Q8: Confirm the stage-closure rule for time-sensitive tasks (ARR-01, MID-01, END-02).
110. Q9: Which task codes belong to which checklist group? (BAT-01/BAT-02 and CHK-01 have no M05 row; does 'Completion evidence 3/3' include END-02?) Should not-required rows like the meter box be shown?
111. Q10: Should catalogue products carry a serial format pattern? Is manual serial correction enabled in the pilot, and for which roles?
112. Q11: Confirm camera controls: zap = flash, rotate-cw = switch camera (the prototype hrefs are demos).
113. Q12: Duplicate scope across companies, and whether blocked scan frames are uploaded.
114. Q13: Who owns and versions declaration and consent wording (Super Admin per role assumed)? What replaces the 'sample wording' text?
115. Q14: Should the 'Secure link' pill read 'Private session' during in-person handover?
116. Q15: Must a design document exist before the designer can sign?
117. Q16: Is an on-device face-presence hint on selfies acceptable under the privacy policy?
118. Q17: Is OTP the right identity check for web signing? Is any check needed for in-person handover?
119. Q18: Is a typed-name alternative to finger signing legally acceptable for accessibility?
120. Q19: Which push/SMS/email providers? May notification text include customer details?
121. Q20: Canonical job type, visit and credential scope labels (samples mix PV / Solar PV / PV + battery / PV and battery; 'PV and storage' vs 'PV and battery').
122. Q21: Confirm threshold defaults: fix age 30 s, drift 120 s, distance mismatch 5 m, purge 14 days, handover 30 min, OTP 10 min, credential 'expires soon' 60 days.
123. Q22: The 'Site notes' queue item implies an optional extra-photo task not in the task matrix. Confirm.
124. Q23: On multi-installer jobs, which installers are 'required' for the start, mid and completion selfies?
125. Q24: Customer copy of the signed record: content, SMS fallback and retention.
126. Q25: Maps provider for the in-app maps and Map/Satellite toggle, and the directions deep links.
127. Q26: What is the authorised recovery flow for encrypted evidence on a revoked device?

**field-app-2** (`docs/specs/field-app-2.md` → Open questions)

128. F2-Q1 Does an open compliance hold block field hand-off or only approval (assumed: only the task and approval)?
129. F2-Q2 Who assesses holds, and is a second reviewer needed to mark eligibility unresolved?
130. F2-Q3 Separate issue reference sequences AUD-/HOLD-/REQ- versus company-admin-2 using AUD- for all.
131. F2-Q4 Approval of the M30 reason lists and the per-role declaration correction reasons.
132. F2-Q5 Field lead only submits field work; should technicians submit their own portion?
133. F2-Q6 Confirm the M51 handoff_group template field and the extra red rows.
134. F2-Q7 Confirm the time_sensitive flag per task code (drives red versus blue rows).
135. F2-Q8 PV scan saves immediately (M55) versus a confirm-before-save step like battery M14.
136. F2-Q9 Should a same-job, cross-model repeated serial raise a review flag?
137. F2-Q10 Confirm read-only recipient contacts on M37 (no redirecting links).
138. F2-Q11 Link TTL options and the resend limit; can the field resend after a decline?
139. F2-Q13 Reset consent after clearing a signature.
140. F2-Q14 Add Clear to M44/M53; date format long versus short.
141. F2-Q15 Electrician prerequisites exclude the COES upload.
142. F2-Q16/17 COES file types and size, camera document scanning, STC form roles, issue-date rule against ESV guidance.
143. F2-Q18 Team phone sharing default off; the customer phone needs contacts.assigned_job.read.
144. F2-Q19/20 Manual activation mode, cross-company accept, password policy, MFA for field users.
145. F2-Q23 New job.reviewer_user_id (Assigned to) needs a reviewer field in the company-admin job wizard.
146. F2-Q25 Permission keys issues.raise and contacts.assigned_job.read are missing from the company-admin-3 catalogue; map the other field keys.
147. F2-Q26 Canonical job status enum (checks/rework vs in_review/correction_needed) and issue vs review_issue naming.
148. F2-Q27 One set of stage labels (BRD p.8 vs task matrix).
149. F2-Q29 Confirm the installer-only 'Return to app' link on the customer-facing M41.

## Status note (17 Dec 2026)

- BRD traceability: `docs/TRACEABILITY.md` (543 requirements: 476 specified, 7 architecture-only, 67 gaps with owners;
  gap list in `docs/specs/_traceability_gaps.json`). Gaps are assigned to the waves in `docs/MODULES.md`.
- Wave 0 (schema reconciliation, `@solara/ui`, Flutter foundation, backend unit tests) was stopped at the usage limit,
  then resumed and completed on 19 Dec 2026 (verified: backend tsc/unit/e2e, ui vitest, flutter analyze/test).

## Status note (19 Dec 2026): Wave 1 integrated

Phase 1 foundation is complete and verified end to end (see "Phase 1 integration check" above). Open items:

- Contract additions to record in `docs/contracts/auth.md`: error codes `MFA_RESET_SELF`, `MFA_RESET_NOT_ALLOWED`,
  `INVITATION_NOT_FOUND` (404), `HANDOFF_INVALID`, `CSRF_CHECK_FAILED`, `RESEND_LIMIT_REACHED`; `GET /auth/security`
  `mfa.smsAvailable`; `StepUpResponse.codeSent/maskedMobile`; `AcceptInvitationDto.mfa.enrolmentId` optional for
  existing accounts; `Me.user.email` nullable for field-only users (web clients narrow it to string).
- Notifications use page/pageSize (CONVENTIONS) rather than the specs' cursor; item fields are `body`/`link`.
- Root `package.json` `typecheck` script does not include `@solara/web-auth`; `super-admin` and `company-admin`
  `package.json` do not list `@solara/web-auth` (resolved through the workspace link). Fix with the next lockfile update.
- `docs/DATA_MODEL.md` should list `idempotency_keys` (infra, nullable tenant RLS, purged hourly).
- Administrator MFA reset email has no direct enrolment link (no template or page yet).
- Feature routes should be lazy-loaded to bring the app bundles under 500 kB.

## Status note (19 Dec 2026): Wave 1 review fixes (lead engineer)

Applied after the auth-security, UI-fidelity and contracts reviews. Decisions are recorded in
`docs/contracts/auth.md` and `docs/contracts/web-client.md`.

- **Secrets at rest (critical).** Message variables that carry codes or token links are sealed with `ENCRYPTION_KEY`
  in `outbox_events.payload.sealedVariables` (`core/notifications/message-secrets.ts`), dropped on delivery, dropped
  from undelivered events after 72 h; delivered events are deleted after `OUTBOX_RETENTION_DAYS` (hourly
  `outbox.purge`). `MAIL_DRIVER=file` is refused in staging/production.
- **Refresh tokens.** Every rotated hash is kept in the new platform-only table `session_refresh_rotations`; replay of
  any of them revokes the family. Web-only 20 s grace for concurrent tabs (access token, no new cookie); the web client
  also serialises refreshes across tabs with `navigator.locks`. Rotation is a conditional update. Hourly
  `auth.housekeeping` purges old rotations and idle throttle rows.
- **Throttles.** Login lock per login on every surface (`sign_in_login`), invitation limits per IP and per
  installation id separately, SMS sends 5 per 15 min per user, current-password/code checks outside sign-in lock after
  5 wrong answers (429) and are audited `auth.credential_check_failed`.
- **Concurrency.** Single-use tokens and attempt counters use conditional/atomic updates (`modules/auth/token-ops.ts`),
  TOTP step replay is conditional.
- **SMS MFA** is offered to field-only users only (web portals verify authenticator codes).
- **Other.** Mobile entered at activation stays unverified; `TRUST_PROXY` setting (default false); demo seed and
  `dev:otp` on staging require their own `DEMO_PASSWORD` and `DEMO_TOTP_SEED`; notification read/read-all audited;
  password field `maxLength` 256 documented; `Me.timezone` and `Me.company.subscriptionEndedOn`; transport sends no
  credentials to non-API URLs.
- **UI.** S01 focuses Password after a failed sign-in once fields re-enable; ErrorState uses `alert-circle`; Super
  Admin OrgCard icon `layout` (PanelsTopLeft); header toggle "Collapse/Expand navigation"; environment badge under the
  nav ("•" in Company Admin); C37 has no extra environment alert and uses `me.timezone`; restricted banner shows the
  subscription end date; web-auth copy uses ’; narrow auth pages show a compact logo.
- **Migrations.** Still three: `0000` regenerated by folding the drizzle-kit delta (new table, new
  `auth_throttles_scope_enum` values) into it and rewriting the three snapshots; `drizzle-kit generate` reports no
  changes and `drizzle-kit check` passes. `0001` lists `session_refresh_rotations` as platform-only.
- **Verification.** Backend tsc clean; unit 20 suites / 643 tests; e2e 11 suites / 279 tests; OpenAPI exported and
  api-client regenerated; typecheck clean in ui, api-client, web-auth, super-admin, company-admin; vitest ui 120,
  api-client 72, web-auth 91, super-admin 15, company-admin 34 (the ui Gallery test timed out once under load and
  passed alone); both Vite builds succeed; curl smoke test on a temporary PGlite database passed and the API was stopped.

Open (outside the lead's paths): root `package.json` `typecheck`/`test` scripts still skip `@solara/web-auth` and the
package vitest suites; `super-admin`/`company-admin` do not declare `@solara/web-auth` (needs a lockfile update);
`docs/DATA_MODEL.md` should say 119 tables and list `idempotency_keys` and `session_refresh_rotations`;
CONVENTIONS could note the auth tables' system-scope access.

## Status note (19 Dec 2026): independent re-check

Re-run by the coordinator after the review fixes: backend tsc clean, unit 20 suites / 643 tests, e2e 11 suites /
279 tests; ui 120, api-client 72, web-auth 91, super-admin 15, company-admin 34 vitest tests; both Vite builds pass.
Browser check against `npm run db:reset` data: `nina@example.test` signed in to Company Admin (Bayline Solar,
C37 page with session and authenticator) and `ava@example.test` signed in to Super Admin (shell, notification bell
with 1 unread). `.claude/launch.json` defines the `api`, `company-admin` and `super-admin` dev servers.
DATA_MODEL and ARCHITECTURE now say 119 tables. Next: Phase 2 (Super Admin feature modules, wave 2a in `docs/MODULES.md`).

## Status note (19 Dec 2026): Phase 2 integrated

The Super Admin portal is complete: S02–S25 and UI-03, UI-05, UI-08, UI-08-A, UI-09 (in S19), UI-10 (in S18),
UI-11, UI-12, UI-12-A and UI-13 (in S21) are built, connected to PostgreSQL through 15 backend modules, and tested.
Every module is registered in `backend/src/modules/index.ts`; `/` lands on `/dashboard` when the user can see it.

**Verification (integration lead).** Backend `tsc` (spec config) clean; unit 31 suites / 787 tests; e2e 26 suites / 548
tests (includes RLS coverage, database security and seed). `npm run api:generate` regenerated `backend/openapi.json`
(241 paths, no duplicate DTO names) and `packages/api-client`. Typecheck clean in `@solara/ui`, `@solara/api-client`,
`@solara/web-auth`, `super-admin`, `company-admin`; vitest: ui 120, api-client 72, web-auth 91, super-admin 21 files /
151, company-admin 34. Both Vite builds succeed (dist removed): every feature page is lazy-loaded (88 chunks);
main chunk super-admin 684.7 kB (215.2 kB gzip), company-admin 644.3 kB (203.2 kB gzip); the charts chunk (477 kB) is
loaded only by S02/S19. Smoke test on a scratch PGlite database (`db:reset` with demo data, API on a spare port,
sign-in as ava@example.test with TOTP): sign-in, MFA, `/auth/me`, one GET per module (companies, users, audit, plans,
ledger, stc-rules, catalogue, checklists, communications, notifications, payments, dashboard, reports, settings,
readiness, integrations, support access) and one write per module (create and invite a company, credit adjustment
request, rule version draft + test run, plan draft version, model request review, checklist draft version, test
message, sandbox gateway test, pilot baseline, readiness item, mark all read, chain integrity, support request,
step-up + platform invitation) all returned 2xx; repeating the create calls returned the expected 409 duplicate
errors; reviewer email `credit_adjustment_review` was written to the mail folder. The API was stopped afterwards.

**Shared changes applied during integration.**
- `AuditService`/`AuditEntry`: optional `module`, `result`, `source`, `referenceDisplay`; `requestId` stored; `source`
  derived from the session surface (super_admin_web / company_admin_web / field_app), signer, worker or provider.
- Message templates and delivery rules (reference seed now 30 templates, 23 rules): `company_reactivated`,
  `company_renewed`, `company_archived` (company lifecycle emails; archive now also notifies administrators),
  `plan_price_change` (S06 scheduling) and `credit_adjustment_review` (S25 second reviewer).
- Migration `0001` (still three migrations): `company_id_set_once()` replaces the strict company immutability
  trigger on `payment_webhook_events` and `reconciliation_items`, so a matched provider event/item records its
  company once (payments now sets it; e2e proves it cannot change afterwards).
- `@solara/ui`: status pill domains `catalogueImport`, `templateVersion.superseded` (+ Scheduled calendar icon),
  `supportAccess.lapsed/ended`; `navPathMatchScore()` and `:param` patterns in `activePaths`. The sidebar highlights
  the most specific entry (S25 `/companies/:id/credits/adjust` highlights Usage ledger).
- Nav: Settings visible to `platform.settings.manage` or readiness/declaration roles; Email & SMS also to
  `platform.audit.read`. Generated `PermissionCode` now includes `platform.readiness.*` (casts removed).
- Feature `api.ts` files: 110 response types now alias `Schemas[...]` where the generated schema is exactly
  compatible; the rest stay hand-written because the generated types mark always-present nullable fields as
  optional. A property-level comparison against the generated schemas found two real mismatches, fixed:
  `SuspensionImpact.recoveryContact.id` was missing from the Swagger DTO (`CompanyContactRef`), and
  `TemplateDetail.description` is nullable. Payments' `ApproverList`/`ApproverOption` DTOs were renamed
  `RefundApproverList`/`RefundApproverOption` (duplicate schema name with checklists).
- Activity (S18) accepts `entityType`/`entityId` deep links (S07 Review history); the S08 "Import history" link uses
  module `equipment`. super-admin tests: 20 s test timeout and 5 s async-query timeout (full parallel runs were flaky).

**Decisions taken (safest documented defaults; see each module README).**
- Companies: "Expiring" within `expiring_status_days` (7), renewal warning `renewal_warning_days` (30); ABN optional,
  mod-89 checked, unique, masked; suspended/expired companies keep sign-in (restricted mode); sessions revoked only
  for a security incident or archive; archive only from suspended/expired with no open work; company codes `AU-###`.
- Support access: pending requests lapse after 24 h, maximum 60 min, timer starts at grant, only the requester reads,
  every read logged; ticket references `^[A-Z]{2,5}-\d{1,8}$`.
- Users: invitation-only; no self-change; last `platform.users.manage` holder protected; UI-03 needs
  `platform.users.manage` (no read-only code exists).
- Plans/ledger: plan version `effectiveTo` inclusive; billing event only "First approved export" until Finance
  approves alternatives (BRD-p12-03); ledger append-only, whole units/cents, never negative, idempotent per key;
  adjustments need a different named reviewer with step-up.
- STC rules: every factor is versioned data with a parameter hash; illustrative versions never serve in production;
  author never approves; `stcRules.requiredReviewers` approvals publish; retiring a published version leaves a gap
  ("Estimate unavailable").
- Catalogue: CSV imports only; publishing non-demo rows needs an active product data licence (BRD-p17-12);
  verification by a second person; products are never deleted.
- Checklists: publisher differs from author and submitter; PV + battery needs an approved battery-evidence readiness
  item (BRD-p08-29); scheduled versions activate by cron.
- Communications: sender name "{company} via Solara" (not configurable by companies); provider keys write-only;
  saved SMTP settings apply only in the live environment; test sends go only to the signed-in administrator.
- Payments/reports: live payments need step-up, a tested live config and the Finance gate; refunds by a different
  named approver; credit-purchase refunds limited to unused credits; tax hidden while `billing.taxPolicy` is
  to_be_confirmed; cash-basis reporting with estimates separate.
- Schema defaults: gates enforced from the start `live_payments` and `terms_publication`; minimum app versions empty
  (not enforced); duplicate-job window and equipment tolerance 0.

**Open items.**
- `lawful_access_requests` (BRD-p14-46) has no table or screen; needs a migration and an audit-module view.
- Jobs, evidence, review, field, signing and support reads that return coordinates must call
  `AccessLogService.record()` (Phase 3/4 modules).
- `platform.users.read` does not exist; add it if roles other than the owner need a read-only UI-03.
- `feature_flags` has only illustrative demo rows; real flags need Product/Finance sign-off.
- Alternative billing events and volume pricing tiers need Finance decisions (schema enum/CHECK changes).
- `NotifyInput` has no category/audience-permission parameter; catalogue inserts its platform fan-out
  notifications directly.
- `StorageService` has no presigned upload (product images go through the API, 5 MB); XLSX import needs a parser
  package (e.g. exceljs).
- S16 cannot show "Export released" (report_exports is private to the company); S20 submit opens S20-A instead of
  `/activity?ref=`; S18-A "Retry delivery" links to the UI-11 message log, where retry is available.
- Terms-of-use acceptance is not yet enforced at sign-in/activation (auth change, Phase 3/4).
- Company Admin UI for `/support-requests`, `/catalogue/*` and `/billing/credits/ledger` is Phase 3 (APIs exist).
- Spec text names permissions that differ from the catalogue (`platform.stc_rules.*`, `platform.tasks.*`,
  `platform.users.view`); code uses `platform.rules.*`, `platform.templates.*`, `platform.users.manage`.
- Main bundles are above 500 kB because of shared vendor code (React, router, TanStack, zod, `@solara/ui`);
  vendor chunk splitting is a Phase 6 optimisation.

## Status note (Phase 2 review fixes)

Lead engineer pass over the Phase 2 (Super Admin) review. Every finding was checked against the code before it was fixed.

**Fixed (security and business rules).**
- Two-person rule, checklists: anybody who changed tasks in a template version (author, submitter or editor) cannot publish it. Approver lists exclude editors (`SELF_APPROVAL_NOT_ALLOWED`). Task edits now record `templateVersionId` in the audit entries.
- Two-person rule, STC rules: the creator, submitter and any editor (including fixture edits) get `AUTHOR_CANNOT_APPROVE`. `decide()` locks the version row (`for update`). The detail view explains why approval is blocked.
- Payment webhooks: a verified event must match the integration's environment (test or live) and merchant (`webhookBindingProblem`). Rejected deliveries are rate-limited per IP (20 per 10 minutes, then 429, nothing written). A repeated body is audited once. "Signature failing" needs at least 3 rejections in 15 minutes.
- Checkout verify: a provider mismatch (payment, currency, amount, or a succeeded result with no amount) opens a reconciliation item (`unmatched` / `amount_mismatch`) and is audited as `payments.provider_mismatch`. The 422 `PROVIDER_MISMATCH` response carries `reconciliationReference`.
- Stored secrets cannot be redirected to another destination:
  - Integrations: a provider change or a new feed origin requires every secret to be entered again, plus step-up.
  - Feed URLs must be public https; internal hosts are refused, including in the connection test.
  - Communications: a change of SMTP host, port or security, or of SMS provider, needs the key again plus step-up.
- Catalogue imports never mark products verified. A row stating `verified_on` imports as `pending_verification`, with the stated date kept in the change note. Independent verification is still required.
- Audit search: `referenceDisplay` is derived from the entry's reference or summary when the caller does not set one, so `?ref=CS-9001` finds ledger adjustments.
- S20: new `GET /platform/support-access/companies/:companyId/summary` returns approver roles that hold `support.approve`, approver count, the pending or active request and lapse hours.
  - It replaces the fixed "Company Admin" label on S20 and S20-A and the first-20 request scan.
  - e2e covers tenant isolation, 403 for `platform_viewer` and company users, and 404 for an unknown company.
- Plan options now carry `billingTriggerLabel` (S22 "Billing").

**Fixed (screens).**
- S21 Platform settings, rebuilt to the design:
  - Workspace defaults form: one PUT, step-up for session timeout and admin MFA, a confirm dialog for a time-zone change, error summary, stale-data alert, unsaved-changes guard.
  - Restricted-modules alert.
  - Side panels: Enabled job types, Security and Connections.
  - Sign out in the header.
  - The full registry and the job-type switches stay as "All settings".
- S15 Payment settings, rebuilt to the design: Sandbox/Live tabs, gateway panel, health alerts, recent payment events, live-mode panel and a read-only view for `platform.payments.read`. It asks before switching tab or leaving with unsaved changes. Testing needs saved settings.
- S02:
  - "Add company" button (`platform.companies.manage`).
  - Each KPI card links to its filtered list when the user has the permission.
  - "All companies" link, a Valid until column, "State • code" in company rows.
  - Net receipts in whole dollars, plus the month description.
- S22: "Subscription" label, billing from the plan, job types "PV and PV + battery" ("—" when there are none), design copy, error summary and unsaved-changes guard.
- Copy aligned with the designs: S03 ("Company directory"), S17 ("Template preview"), S19 (whole-dollar net receipts).
- S07 fixture inputs trim trailing zeros ("Usable 14 kWh").
- Responsive grids on the S11–S13 pages.
- `SearchInput` follows an external reset (clear filters).

**Deviations.**
- Editor tracking for both two-person rules comes from `audit_logs` (append-only, same transaction), so no schema change was needed.
- The S21 job-type rows link to `/checklist-templates`, because S11 has no job-type filter.
- The S20 summary sits under `/platform/support-access/companies/:companyId/summary` and not `/platform/companies/...`, to keep the support permission boundary in one controller.
- The STC `decide()` row lock is checked by reading the code only. PGlite cannot reproduce concurrent transactions.
- The webhook rejection limiter is in memory, per instance. A shared store (Redis) is a Phase 6 item.

**Remaining.**
- Unsaved-changes guard and error summary still to add on S04, S06, S17, S17-A, S23 and S25. Done so far: S15, S21, S22.
- Everything in "Open items" above.

**Verification.**
- Backend:
  - `tsc -p tsconfig.spec.json` is clean.
  - Unit tests: 31 suites, 790 tests passed.
  - e2e: 27 suites, 558 tests passed.
  - `api:generate` was re-run: 242 paths.
- Web:
  - super-admin: 156 tests passed.
  - company-admin: 34 passed.
  - ui: 122 passed.
  - api-client: 72 passed.
  - web-auth: 91 passed.
  - All five workspaces typecheck.
  - `vite build` succeeds for both apps; `dist` was deleted afterwards.

## Status note (19 Dec 2026): Phase 2 independent re-check

Re-run by the coordinator after the review fixes:
- Backend tsc clean; unit 31 suites / 790 tests; e2e 27 suites / 558 tests.
- Web typecheck clean in all five workspaces; vitest ui 123, api-client 72, web-auth 91, super-admin 156, company-admin 34; both Vite builds pass (main chunks 685 kB / 644 kB, vendor split still open).
- Fixed: `SearchInput` (`packages/ui`) emitted its initial value ~300 ms after mount. List pages write that to the URL with
  `replace`, so a row click in that window could be undone (the list stays mounted while the lazy detail route loads).
  The initial value is no longer emitted; regression test in `SearchInput.test.tsx`. This was the intermittent
  `payments.test.tsx` UI-05 failure.
- Browser check after `db:reset`: `ava@example.test` signs in and lands on S02; S03, S22, S05, S07, S08, S11, UI-08,
  S14, UI-05, S15, UI-12, S17, S19, S18, UI-11, S20, S21 and UI-03 load real data with no error states.

## Status note (19 Dec 2026): Phase 3 wave 3a integrated

Scope: MODULES rows 16–22 (customers, jobs, assignments, schedule, team, roles, company-settings), plus the terms-of-use
gate (BRD-p02-52, auth + web-auth) and the company pages for notifications (C29), support (C51), activity (C30) and the
read-only catalogue (UI-CA-05). Screen rows above list each page, route and API.

Integration changes (lead engineer):
- `RESTRICTED_MODE_BLOCKED` no longer contains `team.invite` (CONVENTIONS §2.2 and C24 "In a restricted company,
  invitations are still allowed"). A suspended company is refused in `TeamService.invite/resendInvitation`
  (403 COMPANY_RESTRICTED) and `invite-options` shows the blocker only while suspended. Answers open question 89 for
  invitations (payments and credits stay blocked). E2E in `team.e2e-spec.ts`.
- `NAV_ITEMS.roles` requires `roles.read` or `roles.manage`; the local `roles.read` casts in roles/team were removed
  after the client was regenerated (PermissionCode now has 84 codes).
- New column `jobs.pv_system_class` (BRD-p11-06): schema, 0000 migration and the three snapshots (drizzle-kit check:
  "Everything's fine"; db:generate: no changes). `PATCH /jobs/:id {pvSystemClass}`, returned on the job; C06 shows a
  select when the rule version lists `validInputs.systemClasses`; validation adds before-approval items
  `job.system_class_required` / `job.system_class_not_offered`. The illustrative demo rule lists no classes.
- `JobsService.registerValidationExtension()`: the assignments module registers its full team checks (lead, declaration
  roles, credentials, group owners, due times, arrival) so `GET /jobs/:id/validation` (C38), every wizard save and the
  stored `validationStatus` (C02 drafts) match C08. `baseValidationFor()` is the C03–C06 part; `readiness()` uses it.
- Company business hours are editable: `PATCH /company/defaults {businessHoursStart, businessHoursEnd}` (HH:MM, both or
  neither, close after open) and `defaults.businessHours` in `GET /company/settings`; C28 Job defaults has the fields.
- Env: `GEOCODER_DATASET` (backend env.ts, .env.example; customers.module reads it from config) and
  `VITE_MAP_TILE_URL` / `VITE_MAP_TILE_ATTRIBUTION` (company-admin vite-env.d.ts, .env.example).
- C25 honours `?returnTo=` (same-origin paths only) after an invitation and on Cancel; C10 links to
  `/jobs/:id/activity?eventType=assignments` and the job activity tab applies the filter.
- OpenAPI: `AllowedAction` registered with `@ApiExtraModels` (the generator failed on the dangling `$ref`); the team
  invitation DTO renamed `TeamInvitationSentResponse` (it clashed with platform-users); `FieldPreviewResponse.viewAs`
  and `ScheduleCellView.note` are required+nullable. Client regenerated (310 paths).
- Web types checked against the generated schemas: every hand-written type in `company-admin/src/features/*/api.ts`
  that shares a schema name was compared both ways. Types the server could send but the local type rejected (optional
  fields typed `string | null`, the `field_lead` job role) are now aliases of `Schemas[...]` (activity, catalogue,
  notifications, schedule, jobs) or widened (`JobRole` includes `field_lead`, never offered for selection). Remaining
  differences are local narrowings only (string where the schema has an enum). The web-auth `acceptInvitation` cast was
  removed.

Verification (19 Dec 2026):
- Backend: tsc clean; unit 40 suites / 865 tests; e2e 36 suites / 667 tests.
- Web: typecheck clean in ui, api-client, web-auth, super-admin and company-admin; vitest ui 123, api-client 72,
  web-auth 98, super-admin 156, company-admin 127 (13 files; one unidentified test failed once in six runs while the
  backend e2e suite was running in parallel, then passed five times in a row). Vite builds pass; main chunks super-admin 694 kB
  (gzip 218 kB), company-admin 682 kB (gzip 214 kB); features are lazy-loaded (vendor split still open).
- Live smoke test on a scratch PGlite database (db:reset with demo data, API on a spare port, stopped afterwards) as
  nina@example.test (Bayline Solar; `me.terms.required` was false, so no terms step): create job, customer, site, pin, two
  equipment lines, details, validation, list/counts/export, customer list and detail, invite, create a custom role
  (403 STEP_UP_REQUIRED, then step-up, then 201), team candidates, save plan twice, validation canAssign=true,
  dispatch 201 (job assigned, PV checklist with 17 requirement groups), requirements, team, schedule, settings and
  business hours, notifications, job and company activity: all 2xx. priya@example.test (Westhaven Energy) got 404 for
  Nina's job, its validation and plan, and the customer. Findings: the first dispatch attempt was correctly refused
  (CREDENTIAL_INVALID: a designer's accreditation was pending), and C05 cannot add demo products until a
  product-data licence is active (the smoke test activated a scratch licence as ava@example.test through UI-12-A's API).

Decisions recorded:
- Q53 CSV export permission stays `reports.download` (with jobs.read). Q61 duplicate thresholds are platform settings
  (`jobs.duplicateDateWindowDays`, `jobs.duplicateEquipmentTolerancePercent`, default 0). Q92 role combinations and
  separation of duties are platform settings with proposed defaults (`roles.maxRolesPerMember` 4,
  `roles.permittedCombinations`, `roles.separationOfDutiesPairs`); client to confirm.
- External registry status codes (`jobs.externalStatusOptions`: not_submitted, submitted, pending, accepted, failed,
  withdrawn) are proposed, not registry-verified.
- Discarding a draft is a soft cancel (`draft_discarded`); its number is not reused. Every edit to a non-draft job needs
  a reason; material changes after approval reopen review.
- Credential document limit 10 MB stays a module constant (returned to the client as `maxBytes`).

Open items (wave 3a):
- No outbox topic `job.material_changed` (signatures/declarations/packs consumers arrive in 3b) and no
  `job.package_ready` (dispatch bumps `jobs.packageVersion` for the field package to compare).
- Member removal with open work returns 409 OPEN_ASSIGNMENTS and links to each job; a one-step
  "reassign all of this member's work" service is not built.
- Not built: background (202) job export; switching a job to a brand-new customer; customer archive; C29
  "no longer available" toast; C28 address lookup; `/activity/actors`; a locked "Security changes" notification
  rule for company staff; notification types `evidence.review_required` and `serial.missing` (3b owners).
- `team.credentialDocumentMaxMb` platform setting not added (constant 10 MB).
- Document scanning is a built-in magic-byte/EICAR check; a real antivirus engine is Phase 5.
- No e2e fixture with GPS evidence, so the C12 distance access-log write is untested.
- The Leaflet map (C04) has only been exercised with a stub in component tests.
- Workspace tab visibility uses react-router's `UNSAFE_DataRouterContext`.
- a11y (BRD-p13-32/36/40): shared tokens and components only; no contrast tooling or 200% zoom check was run.
- C11 serial verification, C13–C20, C01, C21–C23, C27, C34–C36, C39–C49 are waves 3b/3c.


## Status note (wave 3a review fixes)

Lead engineer, 19 Dec 2026. Every finding was checked against the code before it was fixed.

Fixed (backend):
- Team, privilege escalation (critical). `PATCH /team/members/:id` now treats a name, email or mobile change as an
  identity edit. It is allowed only while the person is an invitee whose identity `tenant_may_manage_identity()`
  approves (otherwise 422 IDENTITY_LOCKED or 409 IDENTITY_SHARED). It needs step-up and the outranks rule
  (403 MEMBER_OUTRANKS). `POST /team/invitations/:id/resend` and `DELETE /team/invitations/:id` apply the outranks rule
  too. Names are now guarded like email and mobile, so one company can no longer rename a person who also belongs to
  another company (important). The audit entry records the name change.
- Credentials (important). `CredentialsService.create()` asks for step-up when the credential is created already
  verified. This covers both invitations and POST .../credentials.
- Jobs and sites, shared site (critical). `PUT /jobs/:id/site` never rewrites a site row that another live job uses
  (any job not draft or cancelled). When an edit would change it (`SitesService.wouldChange`: address, lookup, unconfirmed
  pin, access note, postal address), the job gets its own copy of the site (copy-on-write, recorded as a siteId material
  change). The other jobs keep their address, pin, status and revision. A save that changes nothing keeps the shared
  site. `POST /sites/:id/pin` keeps its existing rule (a reason after assignment, pin history).
- Validation: `job.grid_connection_required`, `job.nmi_required` and `job.grid_conflict` are reported on step
  `details`, where the fields are. Deviation recorded: the grid fields stay on C06; the spec puts them on C04
  "Site & grid". C38 links carry a field anchor (#d-grid, #d-nmi, #job-name …) and the wizard focuses that field.
- C09 overview always masks the NMI (last four characters), including for editors (§0.2). The full value is only
  in the C06 editor.
- New e2e tests: team (identity edits, resend and withdraw with outranks and step-up, shared identity rename,
  step-up for verified credentials on both routes); jobs (shared site copy-on-write against an approved job, no-op
  save, masked overview NMI).

Fixed (company-admin):
- C03 /jobs/new: the unsaved-changes guard is on as soon as anything is typed or a customer is picked, including the
  "Choose an existing customer" link (critical; we chose a guard rather than creating the draft on first change). After
  "Save draft", the form's initial values come from the saved job (keyed on version) and the guard re-arms whenever
  the location changes (`wizard/unsavedChanges.tsx`).
- Search text privacy (BRD p14). `lib/historyText.ts` keeps `q` in history state for C02, C33 and C32 (including select
  mode). A bookmarked `?q=` is moved out of the address bar. Tab links, sort, pages and the C33 round trip keep the
  search. `applyFilters` never writes `q`.
- C03 and C06 copy: "Job name", "Your reference" and "NMI" (unless stand-alone) are no longer marked optional and say
  "Needed before the job can be assigned." The reference hint is now the §0.9 wording, with a client check that matches
  the API pattern. Job type and grid labels follow §0.2/§0.10 ("PV + battery", "Grid connected (no battery)", "Grid with
  battery storage"), so they match the validation messages.
- C38 is a route without a step bar. The stepper has six steps. Non-drafts are redirected to /jobs/:id. The primary
  action goes to the first step with blocking issues, or to "Review and assign" when nothing blocks. "Discard draft" is
  also on C03, in a "Job record" panel (shared `wizard/DiscardDraft.tsx`).
- Wizard access: the /jobs/:id/edit routes accept jobs.read, jobs.create, jobs.edit or jobs.assign. Without jobs.create
  or jobs.edit, C03–C06 are view-only (disabled fieldset, "View only" alert, footer "Next step"). C07 and C08 keep their
  own jobs.assign rules, so a dispatcher role (jobs.read + jobs.assign) can now assign.
- Wizard header: the step title is the h1, with "New STC job / SL-1048 / Step n of 6" above it. The autosave pill
  starts at "Draft saved" for an existing draft and is hidden on non-drafts and in view-only mode.
- C05 "Request a missing model" (catalogue.request): a link next to the search, plus no-match text, opens the UI-CA-05
  modal prefilled with the search text, the category and the job.
- Dead links. `workspace/useRouteExists.ts` is now shared (exported from features/jobs). C12 hides "All photos", "View
  GPS", "Request correction" and "Escalate", and slot row links, until the photos and audit routes exist; in their place
  it shows a short explanation, and group links fall back to the requirement focus. The C09 "Needs attention" Open link
  is hidden while its route is missing. The logo, breadcrumb root, 403 and 404 "Back to dashboard" and the company switch
  go to `/` (HomeRedirect) until C01 ships.
- C02: "Job type", "Installer" and "Date range" chips (the presets are in the company's time zone; "Custom range…"
  opens C33). Idle hint "Select jobs to total their STCs and estimated fees." The drafts "{n} required items" text is
  now a link to C38. Column and copy follow the prototype ("Job / reference", "Customer & site", "Est. STCs",
  "Installer", "PV • 8.8 kW", "Estimated fee", "No jobs in this tab.", "No jobs yet", search placeholder).
- C33: "Job filters" heading. A "Current results" panel (aria-live, 300 ms debounce) shows the matching total and the
  count per tab. The primary button reads "Show {n} jobs" and is disabled as "No matching jobs" at zero. Added the
  "Selection resets" alert, a "Draft" status option and "Try again" with disabled lists when the options fail to load.
- Workspace tab renamed "Photos & serials".
- Tests: jobs (search text never in the URL, including tab switches and bookmarks; chips; C38 without a step bar and
  its primary; non-draft redirect; /jobs/new guard and picker; guard after a save; reference check; view-only wizard;
  missing-model modal); job-team (no photos or audit links while those routes are missing); team (name and contact
  locked for active members); shell (root links go to `/`).

Rejected or deviated (with reason):
- "Hide the Drafts tab for assigned-only scope": refused. Drafts that a member is on are visible to that member
  (jobs.e2e "limits assigned jobs readers", tab=drafts returns their draft), so the tab is kept.
- Activity stays in the workspace tab bar (spec §1.2 renders C30 without it). Without it, C30 has no entry point from
  the job; recorded as a deviation.
- Shared sites: copy-on-write was chosen instead of 422 SITE_SHARED, so the draft can still be completed. Its copy starts
  with an unconfirmed pin and an unchecked address lookup, so the pin is confirmed again (the usual C04 rule).

Remaining:
- C38 inline editors for simple fields, with autosave and a "Done" state, are not built. Every item links to its step
  and field instead.
- Wizard header "Save & exit" and the "Retry" link on the "Not saved" pill are not built.
- The C02 installer chip is single-select (multiple installers are chosen on C33). The date chip has presets only; a
  custom range is set on C33.
- The grid fields are still on C06, not C04 (validation and links point to C06).
- `users_tenant_guard` still allows first_name and last_name updates by any tenant the person belongs to. The service
  now refuses them; tightening the trigger to require `tenant_may_manage_identity()` needs a migration (shared change,
  not made here).
- `POST /sites/:id/pin` on a site shared with approved jobs still moves the shared pin (it needs a reason and is
  versioned). Copy-on-write for pin confirmation is not built.

Verification (19 Dec 2026):
- Backend: tsc clean. Unit: 40 suites, 865 tests. e2e: 36 suites, 671 tests (all passed). `npm run api:generate`: 310
  paths; only the overview NMI description changed.
- Web: typecheck clean in ui, api-client, web-auth, super-admin and company-admin. vitest (one workspace at a time):
  ui 123, api-client 72, web-auth 98, super-admin 156, company-admin 137. The shell company-switch test failed twice
  under full-suite load before its waits were made tolerant of the extra `/` redirect; it then passed in two
  consecutive full runs. Vite builds pass (super-admin 694 kB, company-admin 683 kB main chunk); dist removed.

## Status note (wave 3b integrated)

Scope (20 Dec 2026): evidence (C11 serial register, C13, C14/C39/C41/C42 viewer, UI-CA-06), review and approval (C15 /
UI-JW-09 Audit tab, C18, C40, C44, C45, UI-CA-09), the field REST API for Phase 4, signatures (C16, C43, UI-CA-07, public
SIGN-VERIFY page), documents (C17, C34, UI-CA-08) and STC estimates (C20, UI-CA-10). Screen rows above list routes and
APIs.

Cross-module wiring and shared changes (integration lead):
- Readiness gates registered with `ReadinessService.registerCheck`: `signatures.declarations` (runs the signature state
  sync and reports wording that is missing for a required declaration) and `documents.requirements` (STC form and COES
  required but not reviewed). `ReviewModule` exports `ReadinessService` and `IssueWorkflowService`; signatures,
  documents and field import it.
- Field hand-off feeds review: `FieldSubmissionsService` calls `IssueWorkflowService.syncReadyItem` after a submission so
  the ready-for-approval queue item appears without an office action. The `ready_for_approval` item targets
  `/jobs/:id/audit` (C19 is wave 3c).
- Readiness now treats SYNC-01 (hand-off checklist, required before field submission) as complete once the submission
  marked it `submitted`. Before this, `evidence_pending` never cleared and no real job could be approved (found by the
  smoke test; the e2e fixtures had set tasks accepted directly).
- Approval locks the current (non-superseded) job documents (`locked_at`, `locked_for_job_version`).
- A material change on the job (`JobsService.applyChanges`) invalidates the current STC estimate
  (`stc_estimates.status = 'invalidated'`, reason and the material change id).
- Site review requests: the check-in row is back-filled with `site_review_request_id`; migration 0001
  `field_check_in_immutable()` now ignores that column and the generated `accepted` column when comparing rows (the
  generated column made every update fail). New issue action `resolve_site_review` (evidence.review, reason 10–1000
  characters; resolution `corrected` when the pin version moved, else `no_change`), audited `site_review.resolved`,
  notifies the raiser, resolves the field_request queue items. C40 shows "Resolve site review".
- Upload recovery: a recovery grant matches the same device id or a re-registered installation of the same user
  (`sameDeviceInstallation`); issuing a grant marks a revoked device `recovery_authorised_at/by`.
- Messaging: new customer template `signing.verification_code` (transactional; variable `code`); signing OTPs use it.
  `isSecretVariable` also seals dotted names ending in url/link/token/code/otp. Reference templates: 31.
- Swagger DTO names made unique: review `IssueFieldPreviewResponse`, `IssuePersonRef`, `QueueReviewerOption`, jobs
  `JobPartnerOption`; the signatures list cell no longer advertises a `none` status it never sends. Client regenerated
  (416 paths, no duplicate-name warnings).
- Company admin: workspace tabs stay highlighted on sub-pages (`tabActive`; Equipment also on `/estimate`); Audit tab
  visible with `compliance.assess` (route and nav readers too); Final approval panel on the Audit tab (gates, open
  items, step-up approve); evidence viewer "Request correction" link to C15 with slot numbers; C09 overview has a
  signature summary and an "Open estimate" action; Equipment totals link to C20; `/sign/:token` manages its own
  document title (`RouteHandle.pageManagesTitle`). Super admin Terms: "Customers (signing page)" audience only for
  privacy notices.
- Web types: every hand-written type in the five wave 3b `api.ts` files that shares a schema name was compared both
  ways with the generated schemas; 52 identical types are now `Schemas[...]` aliases. The rest are local narrowings
  (string unions where the schema has `string`) or local-only shapes.
- e2e module lists: documents e2e loads `AuditModule` (SitesService needs AccessLogService through ReviewModule →
  JobsModule); signature test helper reads the new template key; seed counts updated.

Decisions:
- C20 has no tab; the Equipment tab is active on it. The ready-for-approval item opens the Audit tab until C19 exists.
- SYNC-01 has no office review: the server-verified hand-off completes it.
- No `job.material_changed` outbox event: signatures resync lazily and the readiness gate re-syncs before approval.

Open items:
- C19 Report and export (wave 3c); approval from the Audit tab and C45 meanwhile.
- No customer template for the signed copy (`copySentToMasked` stays null); `compliance_hold` notifications are in-app
  only (no message template); the due-reminder / overdue scheduler is not built.
- `signing.orderExceptionReasonCodes` is unset: order exceptions cannot be raised until the client approves the reason
  list (regulatory wording is not invented).
- Signing token resolver is module-local (no shared 410 / renewal mode in core).
- Permission naming in specs vs code (`signatures.view` vs `signatures.read`, `corrections.*`) is documented only.
- Review stale-version answers differ (issues 422 STALE_VERSION, approval 409); evidence `queue()` widening and the
  duplicated `markFirstFieldActivity` are left as they are.
- `DEPENDENCY_UNMET` covers only serial-before-frame; the capture map has no satellite toggle.
- No evidence, signature or document demo seed data (the smoke test creates its own).
- Deployment: S3 CORS for signed PUT and lifecycle rules for abandoned uploads need writing up (Phase 6).

Verification (20 Dec 2026):
- Backend: tsc clean. Unit 49 suites / 952 tests. Full e2e 43 suites / 790 tests: 789 passed, the seed volume test
  failed on the new template count; after the fix seed (15), and review, field, signatures, documents (71) re-run
  green. `npm run api:generate`: 416 paths.
- Web (one workspace at a time, never alongside backend e2e): typecheck clean in ui, api-client, web-auth, super-admin,
  company-admin. vitest ui 123, api-client 72, web-auth 98, super-admin 156, company-admin 205 (19 files; new tab
  highlighting and Final approval tests). Vite builds pass: super-admin main chunk 693.8 kB (217.7 kB gzip),
  company-admin 691.4 kB (217.0 kB gzip); dist removed.
- Smoke test (scratch PGlite, API on port 3472, file mail driver): job created and dispatched to Leo (installer, lead),
  Zoe (designer), Jack (electrician); field home and package; check-in 11 m from the pin (in range); 12 captures
  across the required photo, selfie, label and serial-frame slots (one 1,110 m from the pin: `out_of_range`, location
  flag in the queue); two serials registered; three professional declarations signed in the field; hand-off
  `canSubmit` true, job `field_submitted`. Office: queue showed `location_flag` and `field_submitted`; a photo returned
  with a correction to its assignee, resubmitted from the field and accepted; 10 captures bulk accepted, the far capture
  accepted with the location exception confirmation, serials accepted. Estimate "unavailable" before calculation,
  recalculation created snapshot 1 (5 STCs from the illustrative demo rule). COES uploaded, scanned clean, accepted.
  Customer link sent twice (first link 401 SIGNING_LINK_REVOKED), code from the dev outbox, verified, signed (201),
  reuse 410 LINK_USED; all signed. Readiness `ready`; approve 403 STEP_UP_REQUIRED, then 200 approved (v1); COES then
  read only ("Version v1 is approved and locked."). Isolation: priya@example.test got 404 on the job, evidence list,
  evidence asset, documents, document, signatures and readiness. API stopped.

## Status note (wave 3b review fixes)

Lead engineer, 20 Dec 2026. 20 review findings; each was checked against the code before it was changed.

Fixed (backend):
- Documents: the company document routes refuse field (app) sessions with 403 `COMPANY_SESSION_REQUIRED`
  (`assertCompanySession` in `loadDocumentJob` when `options.field` is false). The app keeps the COES/other
  `GROUP_NOT_ALLOWED` rule on `/field/jobs/:jobId/documents`.
- Documents: under independent review (`companyRequiresIndependentReview` or an SoD pair covering
  documents.upload/review), the uploader or submitter cannot accept their own version (403 `OWN_UPLOAD`). C34 actions
  return `canReview=false` with the reason.
- Field access: one shared predicate (`activeFieldMemberSql` / `isActiveFieldMember` in field/field-access.ts) is used
  by the field document routes, the signatures field loader and field signature requests, `FieldEvidenceService.getAsset`,
  evidence-support `assertOnTeam` and field issues. It requires the caller's own membership, `status='active'`,
  `removed_at is null` and a job that is not draft. Planned members and draft jobs get 404 (e2e in documents,
  signatures, evidence and review).
- Estimates: approving a reconciliation recorded for an older revision gives 409 `DOCUMENT_CHANGED` and marks it stale.
  A material change (`JobsService.applyChanges`) invalidates pending reconciliations. Readiness treats a current
  estimate whose `job_version` differs from `jobs.material_version` as invalidated.
- Readiness: a current estimate with basis `example_only` raises the open item `estimate` ("Estimate uses an example
  rule"), so approval is blocked. `JobReadinessResponse.estimateExampleOnly` is new. C45 and the Audit tab gates show
  "Example rule only". C20 states that approval stays blocked. C18 lists the open item.
- Field hand-off: the auto-submit and the readiness exemption apply only to the hand-off task (`HANDOFF_TASK_CODE =
  'SYNC-01'`). Any other checklist-type requirement stays pending (field e2e).
- Location access log: the originals export file link records `AccessLogService` (`evidence_export`,
  coordinates + distance, purpose `originals_export`) when the export includes metadata.
- `review_decisions.job_version` and `review_bulk_decisions.job_version` now store `jobs.material_version` for
  evidence and serial decisions, the same as approvals and document decisions.
- Query cost: `/evidence-review` uses grouped aggregates joined once instead of per-job correlated subqueries. The
  review queue batch-loads assets, serials, documents and tasks (`where id in (…)`).
- New field endpoints for Phase 4: `POST /field/signature-requests/:requestId/issues` (declaration_issue /
  design_mismatch, @Idempotent, REQ- issue, request stays pending, `signature.issue_reported`) and
  `GET /field/jobs/:jobId/design-review` (designer on the job only, 403 `NOT_JOB_DESIGNER`). Both are documented in
  docs/contracts/field-api.md and its screen map, with e2e tests for isolation, non-signers and users not on the job.
- C13 gallery API: `section=equipment|attendance` (task definition `evidence_section`) also narrows `missingSlots`.

Fixed (company-admin):
- C18 rebuilt as two panels: the "Awaiting decision" listbox and "{job} • Final checks" from readiness, with the
  type-driven alert and CTA. Selection is in `?item=` (default the `?jobId=` match); Enter or double-click opens the
  item; the "Activity log" header button needs activity.read; the URL keys are `installedFrom` and `installedTo`.
- Activity deep links: C20 links to `?eventType=estimates`. ActivityTab forwards `assetId`, `issueId`, `attemptId` and
  `taskId` to `GET /activity`, with a removable filter chip.
- C15: the "accepted of required" alert with preserve guidance, "Stage evidence is protected" (return) or "Do not
  recreate a past stage" (escalate), a draft autosave every 10 s while edited, Cancel, the context photo, the "No open
  gaps" state, and Due split into a DD/MM/YYYY date and an HH:mm time with the zone.
- C40: a status alert for waiting, resubmitted, closed, compliance hold and cancelled, and a "Next actions" panel (role
  notification preview, "Audit history" → `/jobs/:jobId/activity?issueId=`, "Review queue").
- C13: an "Installer attendance" section with the installer name when more than one installer, and missing attendance
  tiles "Held for compliance review" → `/audit?taskId=&mode=escalate`. The main grid shows equipment and site only.
- C45: the source label preview is shown inline (lightbox). "Report a mismatch" → `/audit?returnIssueId=&reason=invalid_serial`.
  When other gates are open, or the user lacks jobs.approve, the action is "Confirm match"
  (`accept_resubmission`) with the "Approval not yet available" alert.
- Viewer (C14/C39/C41/C42): the title is h2 (the workspace owns h1); "Accepted" shows "by {reviewer} • {time}" on
  screen; the photo opens a lightbox with "Open original"; a tile outage shows "Map unavailable" with Retry; the map
  is a labelled figure, no longer role=img.
- UI-CA-09: "All reasons" and "Assignee" filters (`reasonCode`, `assigneeId`), the spec description and a "Review
  queue" header button. UI-CA-06 also has the "Review queue" button.
- `/sign/:token`: the load-error copy uses `?mode=handover` from the hand-over URL, so in-person signers see "Hand the
  device back to your installer."

Not done:
- BRD-p13-32 automated axe checks: no axe package is installed in any web workspace, and this run may not install
  packages. Needed from the integrator: add `vitest-axe` (or `axe-core`) to company-admin devDependencies. Then add
  an axe assertion for each SigningPage step and for the main wave 3b pages. The gap stays open. Manual contrast check:
  muted text #59707a on #f2f6f7 is about 4.8:1 and passes.

Verification (20 Dec 2026): backend `tsc -p tsconfig.spec.json` clean; unit tests 49 suites / 954 passed. Full e2e: 43
suites / 796 tests with 1 failure, the new C13 section test. That test edited a published task definition, which the
immutability trigger refuses. It now flips the section with triggers off in a raw transaction and compares the two
sections' missing slots. On re-run, evidence e2e passed 27/27. `npm run api:generate`: 418 paths, client regenerated,
backend/dist removed. Typecheck and vitest, one workspace at a time: @solara/ui 123, @solara/api-client 72,
@solara/web-auth 98, super-admin 156, company-admin 221 (all passed). vite build of super-admin and company-admin
succeeded; dist deleted.

## Status note (wave 3c integrated; Phase 3 complete)

Integration lead, 20 Dec 2026. Wave 3c adds C01 dashboard and search, C19/C48 report and evidence pack export,
C21–C23, C35, C36, C46, C47, C49 billing, payments, receipts and credit purchases, and C27 operations and
installation reports (UI-CA-01, UI-CA-11, UI-CA-12, UI-JW-10). With it every Company Admin screen (C01–C51) and
UI-folder Company Admin / Job Workflow page is Done, so Phase 3 is complete.

Shared changes made at integration:
- Dashboard KPIs reuse `JobListService.filterSql` (now public) so counts match C02 exactly; `q` stays list-only.
- Current plan lookup (jobs list fees, estimates) uses the plan's active version
  (`plan_versions.status = 'active'`) instead of the version pinned on the subscription row.
- Review: the C18 `ready_for_approval` item links to `/jobs/:id/report`; approving on the Audit tab (C15) and on C45
  opens the C19 report; approved jobs show "Open report".
- C33 job filters honour `?returnTo=dashboard` (back link and apply return to the dashboard).
- C23/C47 polling continues while the pack is queued/generating and for up to 10 minutes after a settled export
  payment whose pack has not appeared yet.
- PDFs: Inter fonts are bundled in `backend/assets/fonts` (OFL); renderer version `solara-pdf/2`. Deployment images
  must copy `backend/assets/` next to `dist/`.
- Settings labels for the new keys (`billing.invoiceDownloadUrlMinutes`, `billing.receiptResendPerHour`,
  `reports.generationMaxAttempts`, `reports.downloadUrlMinutes`, `reports.operationsMaxRangeDays`,
  `dashboard.maxRangeDays`).
- OpenAPI: the company dashboard DTOs are `CompanyDashboardSummary`, `CompanyAttentionItem` and
  `CompanyAttentionList` (they collided with the platform dashboard and payments schemas of the same names, and
  Swagger silently kept only one). Billing invoice/payment refs that were untyped objects are now schemas
  (`InvoicePaymentRef`, `InvoiceRecordRef`, `PaymentCompanyRef`, `PaymentPlanRef`; the pack cover is a free-form
  object). company-admin billing, job-report, dashboard and reports types are `Schemas[...]` aliases.
- Vite: React, TanStack, lucide and form libraries are split into vendor chunks in both apps (no catch-all group,
  so lazy-only libraries such as maps and charts stay in their lazy chunks). Entry chunks: company-admin 155 kB,
  super-admin 158 kB; no large-chunk warning.

Demo data (fresh `npm run db:reset`, Bayline Solar, nina@example.test):
- `jobs.drafts` (existing): three drafts, a partner and a retailer.
- `jobs.lifecycle` (new, `modules/jobs/seed/demo-lifecycle.ts`): SL-1004 in progress with overdue tasks (Mia Chen),
  SL-1005 complete and ready for approval (Harper Tran), SL-1006 approved and waiting for its export fee (Mason
  Drew). Complete jobs have tasks/slots materialised like dispatch, accepted evidence (generated PNGs in storage,
  location "ok" against an illustrative site pin), 12 accepted panel serials, signed declarations for installer,
  designer, electrician and customer, a reviewed COES, and a current estimate with basis `manual_reconciliation`
  (illustrative external quantities, second person reviewed): the demo STC rules are example-only and never unlock
  approval or charging.
- `catalogue.demo_data_licence` (new): a clearly labelled development-only product data licence
  (DEMO-LICENCE-0001, usage rights only, no update rights) so demo products can be selected on C05 without the
  manual UI-12-A step. Production has no such record.
- `demo.billing.settings` (new): demo issuer (fictitious, synthetic ABN, footer "Demo environment: illustrative
  receipt, not a tax invoice") and tax policy GST exclusive at 1000 bp from 1 Jul 2026, set only where the settings
  still hold their defaults. This is demo configuration only; the tax policy decision stays open (production keeps
  "to be confirmed" and charging stays blocked until Finance configures S21).
- `demo.billing.credit-purchase` (new): paid CR-100 (100 credits at the Growth credit price), verified sandbox
  payment TX-1000, ledger `purchase` entry (Bayline 180 credits); the receipt INV-100 and its PDF are issued by the
  billing worker from the outbox when the API starts.
- e2e: `test/demo-lifecycle.e2e-spec.ts` runs the full demo seed with module seeders (statuses, evidence, serials,
  signatures, documents, estimate, ledger, queued receipt, licence, idempotency).

Verification (20 Dec 2026):
- Backend `tsc -p tsconfig.spec.json` clean. Unit: 54 suites / 1000 tests (`-w 2`; the default worker count runs out
  of memory on this machine for 3 suites, which pass with --runInBand). Full e2e (before the demo seeders): 48 suites,
  872/873; the one failure was `jobs-demo` caused mid-run by the seeder rewrite, fixed by restoring `jobs.drafts`.
  Re-run of dashboard, billing, reports, company-reports, payments, jobs-demo, demo-lifecycle and seed e2e after
  all changes: 8 suites / 116 tests passed.
- `npm run api:generate`: 450 paths, no duplicate-DTO warning; backend/dist removed.
- Typecheck + vitest one workspace at a time: @solara/ui 123, @solara/api-client 72, @solara/web-auth 98,
  super-admin 156, company-admin 274 (one run had the C28 settings page test fail under load; it passed alone and
  on the next full run). `vite build` of both apps without warnings; dist removed.
- Smoke test on a scratch PGlite directory (API on port 3917, stopped afterwards), as nina: dashboard summary 200,
  attention 200 (overdue tasks for SL-1004), search 200, readiness 200 (no open items), step-up 200, approve SL-1005
  200, report 200, export gate 200 (payment_required), export billing event 200, quote 201 (65 units × 40c,
  GST 10% demo), hosted checkout 201 (pending), payment 200 pending until the sandbox provider event, provider event
  200, payment succeeded (verified, INV-101, PDF ready), gate paid, pack v1 ready (14 pages), download URL 200, PDF
  downloaded with SHA-256 equal to the recorded hash, job exported; SL-1006 export paid with credits 201
  (succeeded); credit purchase preview 200, purchase 201, provider event 200, succeeded with INV-103; billing summary
  200 (168 available); invoices 200, invoice detail 200, invoice PDF 200, invoices CSV 200; operations 200 + CSV
  200; installations 200 + CSV 200. As priya (Westhaven): Nina's invoice, invoice link, payment, pack, pack link and
  report all 404; search for "solar", "SL-1005", "Harper" and "Bayline" returned no rows.

Open items:
- Tax policy, billing alternatives (agreement/invoice terms), pricing tiers and terms wording remain undecided; the
  app blocks with "not configured" states. Final declaration wording (S23) is still sample text.
- Report supersession on a material change after export is computed lazily when the report is read (no jobs-module
  hook); the C19 page shows the newer revision as a new pack.
- Attention list shows one row per overdue task (four rows for one job in the demo); grouping per job is a possible
  refinement.
- The demo approved job's evidence pack is generated only after its export is paid (by design).
- BRD-p13-32 automated axe checks still need an axe package (not installed; no npm install in this run).
- Live payment provider (Stripe), S3 and SMS/email providers need production keys and testing (Phase 5/6).

## Status note (wave 3c review fixes)

Lead engineer, 20 Dec 2026. I checked each review finding against the code, then fixed it, partly fixed it or
rejected it as listed below. Money stays in integer cents (AUD). Every charge still goes through PaymentProvider and
the ledger. A payment is still marked paid only by a webhook or a provider look-up.

Fixed (critical):
1. **Included units used twice by parallel checkouts.** Included units are now held from checkout start. An event in
   `pending_payment` with an open payment holds its `includedUnitsApplied` (`includedUnitsHeld`). Quotes subtract the
   held units. `startCheckout` locks the `company_subscriptions` row (`lockIncludedRemaining`) and refuses with 409
   `CREDITS_CHANGED` when too few units remain. A failure, expiry, cancellation or supersession frees the units.
   No migration was needed. `onPaymentSucceeded` no longer clamps with `least()`. A new settlement hook,
   `canApplySuccess`, sends a late success whose units are gone to reconciliation (`orphaned` → `late_success`).
   e2e: `test/billing-review-fixes.e2e-spec.ts`. It covers two pending checkouts, freeing units after a decline, a
   late success after the units were drawn, and two included-only checkouts (409, not 500).
2. **Decline followed by success did not use the credits.** `applySuccess` now holds the payment's credits again when
   an earlier failure released them, then consumes them. If the credits were spent, or another attempt holds the
   event's credits, the capture is left unapplied (`orphaned` → reconciliation). The event is never marked paid with
   credits it did not consume. The provider look-up (`CheckoutService.verify`) now also opens the reconciliation
   item for `duplicate` and `orphaned` outcomes. e2e covers both outcomes.

Fixed (important):
3. **Refunded exports.** A fully refunded event no longer counts in `lastSettled` or in the baseline. A re-approved
   job is charged in full. The job keeps its one `export` event (unique index), so this charge is a `delta` with
   `priorPaidUnits` 0 against the refunded export. For a partial refund, the baseline subtracts the refunded PV and
   battery units. e2e covers the full-refund case and a paid (not refunded) control.
6. **C23 cover sheet.** C23 now shows `PackSheet` from the frozen `report.cover`: logo, Approved pill, eyebrow, job
   name, photo, System, Serials, "Signatures and COES", and Indicative STCs taken from `cover.indicativeStcs`. The
   cover photo comes from the pack detail, with reports.download. A skeleton shows while the pack is generating.
   Fee units appear only under "Payment record".
7. **C23 pack failure.** C23 adds "Retry generation" (reports.generate or reports.download; uses `useRetryPack`) and
   an "Open report" link. A disabled "Open final pack preview" now has a reason (`aria-describedby`).
8. **C36/C47 polling.** The payment view now includes `closedAt` (when the attempt failed, expired or was cancelled)
   and `refundedCents`. The 10-minute late-success window is measured from `closedAt`. After 30 minutes, C47 shows
   "Still waiting for the provider: this page has stopped refreshing automatically", with Check status still
   available.

Fixed (minor):
4. Installations list and CSV: `customerName` is null, and the Customer cell blank, without customers.read. This
   matches global search. e2e: the Finance role and operations-only members see no customer names.
5. **Restricted companies and packs.** (Superseded on 20 Dec 2026: re-downloads are allowed, see the last status note.) Decision: BRD p5 "blocks exports" includes re-downloads of paid packs.
   Restricted companies get 403 `COMPANY_RESTRICTED` on pack generate, retry and download-url. `downloadable` is
   false. `gateFor` returns `blocked` (company_restricted) before paid or covered. A payment that settles while the
   company is restricted does not queue the pack, which can be generated after renewal. e2e added. This decision is
   reversible if product prefers to allow re-downloads.
9. Refunded and part-refunded payments show the heading "Payment refunded" or "Payment part refunded", a b-tone pill
   and an alert with the refunded amount, on C23 and C49.
10. C21 "Fee estimator" shows only with estimates.calculate.
11. **"Action needed".** A new `actionNeeded=true` job-list filter uses the same SQL as the KPI (`ACTION_NEEDED_SQL`).
    The card links to it, and C33 has an "Action needed" select. e2e: the KPI count equals the list total, with and
    without C33 filters.
12. **Credit statement.** It now returns `totals` (opening, purchases, grants, holds, releases, used, reversals,
    adjustments, expired, closing) for the from/to range. C21 renders the 4-column month grid, and its ledger page is
    in the URL (`?ledgerPage=`). e2e checks that opening plus movements equals closing.
13. Billing key and table dates use the short form (`31 Dec 2026`, `17 Dec 2026`). The upcoming rate reads
    "A$0.45 from 01 Jan 2027".
14. **Page titles.** `usePageTitle` (`app/layout/pageTitle.ts`) lets a page name the current screen.
    `RouteBreadcrumb` takes `current`, and the document title follows. C23/C36/C47/C49 and C35 ("Invoice INV-881")
    use it.
15. **C19/C48 states.**
    - C19: a "Payment unsuccessful" alert (new `fee.failedPaymentId`) with "View details", and "Try again" opening
      C22.
    - C19 not-ready state: "Fee quote: Available after approval", "Amount due —", and a disabled "Review payment"
      with the reason "Approve the job before export.".
    - C19: the caption "{n} prepaid units will be used".
    - C48: "Back to jobs" restores the last C02 query for this browser tab (`lib/listReturn.ts`; search text is never
      stored), next to "Back to report".
    - C48: the superseded alert now reads "A newer version exists" with "Open v{n}".
16. **KPI accessibility.** KPI links no longer override their accessible name, so the caption is announced. The
    "Indicative estimate only. Not a certificate entitlement." note is visible text on C01 (linked by
    aria-describedby) and on C27, not a hover-only title.
18. Screen rows with open spec items are now "Done with exceptions" (C02, C04, C12, C16, C25, C27, C28, C29, C30,
    C32, C38). The C27 permission text is corrected (operations.export), and Phase 3 is "Done with exceptions".

Not fixed (rejected or deferred, with reason):
- Finding 2: Stripe `payment_intent.payment_failed` still closes the attempt. With the fix, a later success is either
  applied correctly or sent to reconciliation, so no credits are lost. Changing the Stripe mapping would hide card
  declines on C36 until the session expires. That is a UX decision for Phase 5 live testing.
- Finding 15: the C48 heading stays an `h2` inside the job workspace, where the workspace header is the page `h1`.
  This follows the UI-JW tab convention.
- Finding 17 (C01/C27 range control as a header popover with Cancel/Apply, and "Change dates" opening it) is not
  built yet. The current FilterSelect + DateRangePicker under the heading works, but its layout differs from the
  design.

Phase 3 open items (finding 18):
- BRD-p14-46: personal-data export, deletion or de-identification and the lawful-access request log are not built.
  They need a migration, a table and an audit view.
- BRD-p13-32/36/40: no automated axe run and no 200% zoom or 320 px reflow check. They need an axe package, which
  was not installed.
- BRD-p02-43: C27 pilot measures have no drill-down from incomplete serial sets to C12.
- C02 background (202) export; C32 customer archive; C29 "no longer available" toast; C28 address lookup.
- C38 inline editors, wizard "Save & exit" and the "Not saved" Retry link.
- C25 one-step "reassign all" when a member is removed.
- C30 rows link without a permission check.
- C16 order exceptions are inert until `signing.orderExceptionReasonCodes` is configured.
- The C04 map has not been checked in a real browser, and the C12 location access-log write has no test.

API changes (regenerated with `npm run api:generate`):
- `PaymentStatusDetail.closedAt` and `refundedCents`.
- `ReportFeeView.failedPaymentId`.
- `CreditStatement.totals` (`CreditPeriodTotals`).
- Job list and filter query `actionNeeded`.

Verification (20 Dec 2026):
- Backend: `tsc -p tsconfig.spec.json` is clean. `npm test`: 54 suites, 1000 tests passed. `npm run test:e2e`: 50 suites,
  889 tests passed (965 s). This includes the new `billing-review-fixes` suite (9 tests) and the new tests in
  `company-reports`, `dashboard` and `ledger`.
- `npm run api:generate`: 450 paths. `backend/dist` was removed afterwards.
- Typecheck and tests, one workspace at a time:
  - @solara/ui: 123 tests passed.
  - @solara/api-client: 72 tests passed.
  - @solara/web-auth: 98 tests passed.
  - super-admin: 156 tests. One run under load failed the S07 `StcRulesPage` test. That suite (15 tests) passed when
    run alone, and none of its code changed in this work.
  - company-admin: 284 tests passed, including new tests for C23 (cover, retry, refunded), C47 (refresh stopped),
    polling, C21 (month grid, short dates, fee estimator permission), C19 (failed payment, prepaid caption,
    not-ready rows), C48 (Back to jobs) and C01 (KPI accessible names, `actionNeeded` link).
- `vite build` of both apps ran without warnings (entry chunks 155 kB and 158 kB). `dist` was removed afterwards.

### Status note (wave 3c independent re-check, 20 Dec 2026)

Re-run outside the workflow, one suite at a time:
- Backend: `tsc -p tsconfig.spec.json` clean; unit 54 suites / 1000 tests; e2e 50 suites / 889 tests (963 s). All passed.
- Web typecheck and vitest: @solara/ui 123, @solara/api-client 72, @solara/web-auth 98, super-admin 156 (the S07
  test that failed under load in the fixer's run passed here), company-admin 284. All passed.
- `vite build` of both apps: no warnings; entry chunks 157.7 kB (super-admin) and 155.2 kB (company-admin).
- The rebuilt jobs demo seeder (`backend/src/modules/jobs/seed/demo.ts`) was compared with the pre-3c file recovered
  from the wave 3b transcript: identical apart from the comment and the `lifecycleSeeder` registration.

Browser walk-through after `npm run db:reset`, signed in as nina (Bayline):
- C01 dashboard: KPIs, jobs-created chart, Needs attention (SL-1004 overdue tasks) and recent installations load.
- C19 on SL-1006 → C22 with prepaid units (A$24.80 + GST reduced to A$0.00) → step-up → C23. The pack generated in
  about 10 s, INV-101 was issued, and the job moved to Exported. C48 shows v1, 14 pages, 100 KB; the stored PDF's
  SHA-256 matches the one shown on the page.
- C21 shows the invoices, the credit ledger and the month grid (opening 60, purchases +100, closing 118). C27 shows
  the KPIs, crew breakdown, pilot measures ("Not configured" baselines) and the installation list. Header search
  finds jobs and customers.

Fixed during the re-check:
- C21 credit ledger: "Credits used" rows showed `+62`, which looks like an increase. Rows that do not change
  available credits now show the plain unit count (`BillingPage.tsx`). Billing web tests: 28 passed.

Still open (not fixed):
- Demo ledger order: the "Credit adjustment" dated 17 Dec appears after the 10 Dec purchase, because it was posted
  first. This comes from the demo seed's dates, not from the ledger code.
- The other items listed above (date-range control, personal-data export BRD-p14-46, axe and reflow checks, and the
  "Done with exceptions" screens) remain open.

### Status note (restricted companies can re-download paid packs, 20 Dec 2026)

Product owner decision: a suspended or expired company can still download evidence packs it has already paid for.
- `POST /jobs/:jobId/reports/:version/download-url` no longer refuses restricted companies, and `downloadable` ignores
  the restriction. Downloads are still logged and audited.
- The export gate keeps `paid`, `covered` or `not_required` for a settled revision, with a `company_restricted` blocker.
- Still blocked until renewal: checkout, credit purchases, and generating or retrying a pack. On C19, "New packs are
  paused" replaces the Generate and Retry buttons.
- Tests: new e2e cases for suspended and expired companies (`billing-review-fixes`) and a C19 web test.

## Status note (wave 4a integrated)

20 Dec 2026. Built: M01–M14, M22–M24, M26–M29, M31, M33, M34, M36, M42, M43, M45–M47, M49, M50 and M55, with the
encrypted store, capture pipeline and sync queue under them.

**Nothing in this wave has run on a phone.** This machine cannot build for Android or iOS. The checks below ran on the
host with a fake camera and fake GPS.

Changed during integration:
- `GET /field/me`: the signed-in user, credentials and the app limits set by the office (offline allowance, retention
  days, jobs per "Prepare offline", minimum app version, location notice version).
- A duplicate serial answer carries `duplicateOf`. A record of another company is never identified.
- Package tasks carry the template code and `requiredBefore`.
- Completion photos (END-01) are tied to their equipment line. Jobs dispatched before this change keep untied slots.

Defects the live run found (the test fakes had hidden the first):
- Every task submission was refused (`VALIDATION_FAILED`), because the app sent `clientAttemptId`, which the API does not
  accept. It is now removed before sending, and the fake server refuses unknown fields too.
- The encrypted database could not open in its background isolate from a real key store. Fixed in `database_opener.dart`.

Design fixes: GPS state, job number and unit above the scan preview (M11, M49), dividers in value lists, "Resolve ..."
on the checklist button, "View offline mode" always on M13.

Decisions:
- The site map is a labelled diagram until a map provider is chosen.
- A control that needs a 4b screen is left out, not shown disabled.
- A photo outside the radius or without GPS is accepted and marked; a missing position stays empty.
- Limits come from the office settings. The `OFFLINE_SESSION_MAX_HOURS` define is only the fallback before the first answer.

Verification:
- Backend: typecheck clean; unit 1001 passed; e2e 50 suites, 893 passed (1149 s). `api:generate`: 451 paths. All web
  workspaces typecheck.
- App: `flutter analyze` clean; `flutter test`: 476 passed. In one earlier run an `encrypted_database_test` case did not
  finish. It did not recur in 12 repeats of that file or in later full runs; the cause is unknown.
- Live run (`mobile-app/test_live`, real HTTP, PGlite after `db:reset`): sign-in, package download (then 304), offline
  consent, two arrivals, 7 photos and frames, 4 serials, restart from disk with 24 queued items, then sync (24 of 24
  acknowledged). Through the company API the hashes, times, coordinates and location flags matched the capture. Sending
  all 24 again, with the same and with new idempotency keys, added nothing. Another company's technician got 404.

Not verified on a device: camera, real GPS and permission prompts, barcode decoding, Keystore/Keychain, background sync
on Android and iOS, push, storage and battery behaviour, screen readers.

Open:
- `field.minAppVersion` is sent to the app but nothing enforces it.
- Arrivals are visible only to the field API; the company portal has no read of check-ins. The live run confirmed them
  from the field answer.
- A changed package is fetched on open, start, resume and after a sync, but there is no separate "package" queue item.
- Strict location policy, accepted barcode types and unconfirmed equipment lines are not in the package.
- Retries are counted on the device but not sent to the server (BRD-p02-46).
- Three `job_gate.dart` copies (jobs, capture, serials) should become one.
- Map provider, push provider, cover photo, biometric unlock, automatic flash, storage thresholds as settings.

For wave 4b: M15–M21, M25, M30, M35, M37–M41, M44, M48, M51–M54, M56 and closing M32. Their paths are in `routes.dart` but have
no screens. 4b also links them: M05 (signatures, before you leave, correction), M13 (resubmit), M23 (deep links),
M26 (report), M36 (certificate, declaration), and the departure record on hand-off.

### Status note (wave 4a review fixes)

20 Dec 2026. All 18 review findings were confirmed against the code and fixed, each with a test.

Sync and session:
- A bad certificate, a proxy page or a failed connection no longer makes an item "refused". Items that an earlier version
  held for that reason are sent again.
- A sync run belongs to the user and company it started with. Signing out or changing company stops it, also during a file
  transfer, and nothing is sent under the next session.
- The app and the background task no longer refresh one session at the same time, and each reads the newest token.
- Offline and timed-out items stay queued and are retried on a timer. The background task reports when work is left.
- Refused items read "Not received", do not count as recorded (an arrival neither) and show the reason with "Send again",
  "Capture again" and "Job contacts". "Held for review" now only means that the office has the item. A replacement joins the
  waiting submission, so the rest of the task is still submitted.

Capture:
- Clock drift is measured against a clock that counts while the phone sleeps.
- A fix without an accuracy is stored as unknown, not as 0 m. It does not pass a check-in. The API accepts
  `fix.accuracyM: null` and treats it as poor accuracy.
- Any failure of the shutter is told and can be tried again; a camera file that cannot be deleted does not hide a saved photo.

Screens: M03 always shows "Up next" and counts items that need attention apart from queued ones. M05 says "View returned
item". M12 shows the server's photo of a unit recorded by another phone. M31 opens with a connection. M33 has Message. M34
tells two lines of the same model apart. M43 hides customer details, contacts and directions, and
`GET /field/jobs/:jobId/contacts` answers 404 for closed jobs. All links choose the checklist by the same role rule.
Password rules are ticked only when met.

This replaces two statements of the wave 4a note above: the checklist button no longer reads "Resolve ...", and M31 now
opens online.

Verification:
- Backend: typecheck clean; unit 1001 passed; e2e 50 suites, 895 passed. `openapi.json` and the API client were
  regenerated; all web workspaces typecheck.
- App: `flutter analyze` clean; `flutter test`: 523 passed. Live run against a scratch API: passed (24 of 24 items
  acknowledged, two replays added nothing, another company got 404).

Not verified on a device: the sleep-aware clock, GPS accuracy flags, camera failures, background sync and its iOS
reschedule, and opening the messages app.

Open:
- A refused item stays in the Sync centre after it was captured again; there is no way to set it aside yet.
- The office instructions of returned work open in a sheet first; M15 (4b) replaces it.

### Status note (wave 4a independent re-check, 20 Dec 2026)

Reviewers who had not written the code checked the fixes above and found 13 more defects (1 critical, 3 important,
9 minor). All are fixed with regression tests, and a second review found them resolved.

- **Expired uploads (critical).** A photo whose upload session was older than `uploads.sessionTtlHours` was refused for good.
  `POST /field/uploads` now restarts an unfinished session (same person and file; the old multipart upload is aborted), the
  hourly job `uploads.expire_sessions` closes expired ones, and the app starts a new session on `UPLOAD_EXPIRED` /
  `UPLOAD_CLOSED` and releases photos already held for it.
- A submission no longer waits for a refused photo or serial whose slot was recorded again; blocked ones are repaired.
- A submission now waits for a serial that is still retrying after its photo was received (found in the final check).
- A late background token refresh cannot restore a signed-out session. A wrong phone date no longer blocks syncing. Blocked
  items no longer make the queue run every 5 seconds.
- C18: "outside" only when the distance exceeds the radius; an accuracy the phone did not report is stated as unknown.
- M05 / M34: a returned item opens the photo of the returned slot or the unit list of the tapped line; the user chooses when
  there are several. M13, M14, M31, M55: a position without accuracy or site pin is no longer called "No GPS".
- M10, M22, M26, M33, M50: dividers, search box and icon colours as designed.

Carried into wave 4b: location status in the review queue API, two GPS labels in `packages/ui`, the recorded arrival without a
site pin, the M31 wording for a serial behind a refused photo, and recovery when verification fails after the parts are joined.

Final run after all of these fixes: `flutter analyze` clean and 555 Flutter tests; backend typecheck, 1001 unit and 898 e2e
tests (50 suites); web tests ui 123, api-client 72, web-auth 98, super-admin 156, company-admin 292; both portal builds. All
passed. The live run in `mobile-app/test_live` was not repeated after these fixes; wave 4b repeats it. Nothing has run on a phone.

### Status note (wave 4b foundation, 21 Dec 2026)

Shared parts for the wave 4b screens. No wave 4b screen is done yet.

- App core: sync kinds for holds, escalations, declaration reports and documents; the typed offline rule `FieldAction`;
  repositories for issues, signatures, customer signing, documents and hand-off; signature pad and declaration screen base
  (M18, M38, M44, M53); Customer mode with a stored lock; PDF pages; database schema v3.
- The camera and the scanner accept returned slots of an open correction and lead to the resubmission (M15 → M16).
- Backend: `POST /auth/password/confirm`; `jobId`, `timezone` and `minInk` on signature requests; masked contacts in link
  options; document limits in `GET /field/me`; location status in the review queue.
- The five items carried over from wave 4a are fixed with regression tests.

Open decisions: the alternative for people who cannot draw a signature (spec Q18).

### Status note (wave 4b integrated)

21 Dec 2026. Corrections, holds, declarations, customer signing, documents and the hand-off are connected to the wave 4a
screens. Everything was verified on the host: no Android or iOS build exists yet and nothing has run on a phone.

What the integration added:

- Returned work opens M15 from My day, the checklist, the unit list, alerts, help and the sync centre; held work opens M48. M05
  leads to the signatures and "Before you leave"; M36 to the certificate and the declaration; a designer goes from M04 to M25.
- `/job/:jobId/sync` shows the queue from inside a job, so "Back" returns to that job. One job gate replaces the two copies.
- Every route of `routes.dart` has a screen and at least one way to it; no empty button was found.
- Design totals (M25): a product without a rating gives "Not entered" instead of 0 (`design-totals.ts`, `hasStorage`).

Fixed while integrating:

- A resubmission whose answer was lost was refused as `ISSUE_CLOSED` when the app repeated it. `POST
  /field/issues/:issueId/resubmissions` now returns the first result for the same person and items. Found by the live run.
- Leaving a customer screen could fail to lift the screenshot protection.

Live run (`mobile-app/test_live`, real API on a scratch database, removed afterwards; camera, GPS, barcode reader, file picker
and key store are fakes). Both files passed:

| Step | Result |
|---|---|
| Hand-off with missing work, before check-in, with an open correction | Refused: `NOT_CHECKED_IN`, `FIELD_WORK_INCOMPLETE`, `OPEN_CORRECTION`; possible once each was resolved |
| Office returns a photo; corrected offline, app restarted, synced, resubmitted | Accepted by the office; the returned photo is kept; a lost answer made no second attempt |
| Customer before the professionals | Refused with `CUSTOMER_LOCKED`, naming who is missing, until installer, designer and electrician had signed |
| Job changed after the installer opened the declaration | Refused with `DOCUMENT_CHANGED`; the new version was signed |
| Certificate chosen and sent offline, app restarted | Received once |
| Customer signs in Customer mode; app restarted | Signed once; still locked after the restart; a wrong password is refused |
| Hand-off with a lost answer, then every queued item sent again with the same and with new keys | One submission; the office's counts did not change |
| Installer of another company | 404 on all nine addresses of the job |

The server enforces "professionals before the customer", not an order among the professionals.

Final run: `flutter analyze` clean and 811 Flutter tests; backend typecheck, 1005 unit and 900 e2e tests (50 suites); API client
regenerated; both portal typechecks and the 13 company-admin signature tests. All passed. The other web tests were not repeated.
All wave 4b screens were rendered at 375 x 812 and compared with the design pictures.

Open:

- Decision: the alternative for people who cannot draw a signature (Q18).
- Decided by the user on 21 Dec 2026: field users are not blocked until they accept published terms; the API keeps
  `enforced: false` for the field app. BRD-p02-52 asks for terms accepted by users before live use, so the platform must
  collect missing acceptances another way before launch.
- Customer mode locks the app only; iOS cannot block screenshots. `field.minAppVersion` is not enforced.
- The API returns no signature image, so M17 shows who signed and when.
- Not tested: camera, GPS, barcode decoding, background sync, biometrics, screen protection and the file picker on a device;
  memory use with large PDFs.

### Status note (wave 4b review fixes)

21 Dec 2026. The review of wave 4b listed 13 findings (2 important, 11 minor). All were confirmed in the code and fixed.

- **Customer mode (important).** The lock was lifted when a stored session came back by itself. Now only a sign-in with
  credentials, or the installer's unlock, lifts it.
- **M36 (important).** Shows the certificate on record: file, version, upload time, office state and the reason for a return,
  and opens it in the app. A file that failed the safety check can be uploaded again.
- PDF copies the Android renderer leaves unencrypted in the cache are deleted when the last document closes, at sign-out and
  when Customer mode ends. Files being picked are not touched.
- Files in the object store are fetched without app or device headers; signed addresses are not logged.
- A correction whose attempt was closed meanwhile keeps its request when it moves to a new attempt. After a lost answer and
  another return, new photos go into a new attempt.
- Customer signing says "could not confirm" and offers "Check again", instead of "expired", while no answer was received.
- M51: records the office refused are listed by name and must be confirmed before submitting; the reviewer is told how many.
  They do not block (deviation from the spec, noted in `field-app-2.md`; confirmed by the user on 21 Dec 2026), because not every refused record can be replaced.
- M51 offers a compliance review only for work the user can report, otherwise the job contacts. M34 leads to returned work.
- M15 names who closed a correction and when; M35 shows the reviewer's full name; M17 has no double full stop.
- API: `GET /field/issues/:issueId` returns `reviewer.name`, `resolvedBy` and `resolvedAt`; client regenerated.

Each app fix was undone once to see its new test fail, except the clean-up of PDF copies at sign-out and at the end
of Customer mode, which has no test of its own. The backend tests were not checked that way.

Final run: `flutter analyze` clean and 830 Flutter tests; backend typecheck, 1005 unit and 900 e2e tests (50 suites); both
portal typechecks and 72 API client tests. Both live files passed on a scratch database, removed afterwards. The first live
run of `corrections_handoff` failed because the host has no cache folder plugin; the live harness now supplies the folder.

Not verified on a device: what the Android renderer really writes to the cache, and everything listed as untested above.
A crash while a PDF is open leaves its copy until the next start. The other open points of the wave 4b note remain.

### Status note (wave 4b independent re-check, 21 Dec 2026)

Reviewers who had not written the code found 9 more defects (2 important, 7 minor). All are fixed and reviewed again.

- **M25 designer review.** `GET /field/jobs/:jobId/design-review` brings the declarations up to date first and returns only the
  request on the current revision. `reSignRequired` tells the designer that a job change invalidated an earlier signature.
- **Compliance holds.** A hold no longer waits for a submission or serial that is itself stuck behind a refused original. Holds
  already stuck go out with the next sync.
- **Capacity totals.** One rule (`ratedTotal`): a total is null as soon as one line of the category has no positive rating, so
  a partial sum cannot reach a declaration, estimate or fee. Screens, PDFs and M19 say the capacity is not entered. Existing
  databases need `npm run db:seed` once (step `job-capacities`) to clear stored totals that left out an unrated line. A
  declaration with a missing capacity is still issued and says so.
- M36 follows the newest certificate. M56 shows records not received or still waiting. M51 offers "Request review" only for the
  user's own missing work. M35 names who accepted. M32 and M37 match the design.

Final run after all of these fixes: `flutter analyze` clean and 840 Flutter tests; backend typecheck, 1010 unit and 902 e2e
tests (50 suites); web tests ui 124, api-client 72, web-auth 98, super-admin 156, company-admin 298; both portal builds. All
passed. The live runs in `mobile-app/test_live` last passed before this re-check. Nothing has run on a phone.

## Status note (Phase 5 paused, 22 Dec 2026)

Phase 5 started on 21 Dec 2026 and stopped during its first step when the account's weekly usage limit was reached (it resets
on 26 Dec 2026). That step had changed the schema, permissions, settings and message templates and added skeleton modules:
privacy requests, background data exports, file safety (antivirus), checklist migrations, reminders and message delivery
webhooks. Their routes exist and answer `503 NOT_AVAILABLE_YET` (`src/common/errors/pending-slice.ts`) until the work behind
them is built. Customer archive and restore and the C27 drill-down are stubbed the same way. The portals and the field app do
not call these routes yet. The backend typechecks and its tests pass in this state. Phase 5 continues from these files.

## Status note (first Android build, 22 Dec 2026)

The first Android APK builds: `flutter build apk --debug --dart-define=APP_ENV=development
--dart-define=API_BASE_URL=http://localhost:3000/api/v1` gives `mobile-app/build/app/outputs/flutter-apk/app-debug.apk`
(package `au.com.solara.solara_field`, target SDK 36, compiled against API 37). It reaches the local backend through
`adb reverse tcp:3000 tcp:3000`. Two build fixes: `compileSdk` names API level 37.0 (the SDK installs it as `android-37.0`), and
`android/gradle.properties` turns off incremental Kotlin because the project and the pub cache are on different drives.
Still open: installing and testing it on a phone; a release build, which needs an HTTPS API and the upload key
(`android/key.properties`); the camera plugin adds `RECORD_AUDIO`, which the app does not use and should be removed before
store review; `workmanager_android` still uses the Kotlin Gradle plugin that future Flutter versions refuse.

## Status note (password-only portal sign-in, 22 Dec 2026)

User decision: the web portals sign in with email and password only. The authenticator code is gone from the login page (S01).
The new server setting `WEB_MFA_ENABLED` (default `false`) also removes it from web invitations, account security and the Admin
MFA field in platform settings, and sensitive actions ("Confirm it's you") ask for the password. This departs from the S01
design and the BRD's MFA for administrators. With `WEB_MFA_ENABLED=true` the old rules apply again and the code is asked on a
second step. The field app is unchanged. Test: `backend/test/auth-password-only.e2e-spec.ts`; the other suites run with it on.

## Status note (field app on the hosted server, 22 Dec 2026)

The field app used `https://solar.tallygen.com/api/v1` (since moved, see "new domains" below) unless a build passes `API_BASE_URL` (`AppConfig.defaultApiBaseUrl`).
First release APK: `flutter build apk --release --dart-define=APP_ENV=staging`, 96 MB, signed with the debug key because there is
no upload key yet. On an Android 17 emulator it installed, opened, and the hosted API rejected a made-up sign-in as expected.
Still open: a signed-in run against the hosted server and a test on a real phone (camera, GPS, barcode, biometrics, background
sync).

## Status note (Solara Bridge logo, 22 Dec 2026)

The client's logos replace the prototype sun mark. Originals and SVG exports are in `docs/brand`. Portals use the wide logo as
vector paths (`packages/ui` `Logo`), white lines on dark surfaces; the favicon is the hexagon. The field app uses the stacked logo
(`assets/images/logo.png`) in headers and on the splash screen, and as the Android (adaptive and legacy) and iOS icons. Product
names in text ("Solara", "Solara Field"), and the brand word on PDFs and messages (`platform.displayName`), are unchanged.

## Status note (public website, 22 Dec 2026)

`website/` (port 5175) is built from the client's seven designs: home, sign-in, three password-reset screens and company sign-up,
plus pricing, help, contact, security, privacy, terms, sign-in link and confirm pages that the designs link to. Colours are the
logo's navy `#01193D` and orange `#FE9110`.

| Page | API |
|---|---|
| `/` demo form, `/contact` | `POST /website/enquiries` |
| `/login`, `/login/link` | `POST /auth/login`, `/auth/select-company`, `/auth/mfa/verify`, `/auth/sign-in-link`, `/auth/sign-in-link/exchange`, then handoff to Company Admin |
| `/forgot-password`, `/reset-password` | `POST /auth/password/forgot`, `/auth/password/reset/check`, `/auth/password/reset` |
| `/sign-up`, `/sign-up/confirm` | `GET /website/abn/:abn`, `POST /website/signups`, `/website/signups/confirm` |
| `/pricing`, `/privacy`, `/terms` | `GET /website/config`, `GET /website/legal/:kind` |
| Super Admin `/website` | `GET /platform/website/{enquiries,signups}`, `PATCH /platform/website/enquiries/:id` |

Migration `0003_website.sql` adds `company_signups` and `website_enquiries`. A company is created only after the emailed link and
the password are confirmed; it starts active without a plan. Fixed on the way: a slow page-load refresh in the portals could end
a session that a handoff had just started (`packages/api-client`), and message links to the website were refused.

Pending: the website advertises features the product does not have (AI photo, serial and certificate checks, the assistant, rule
alerts, water heaters), so the wording or the features need a decision before it goes public; `ABR_GUID`; `platform.supportEmail`;
published terms and privacy notice.

## Status note (portals in the logo colours, 22 Dec 2026)

User decision: Company Admin and Super Admin use the logo colours instead of the green of the UI-folder designs. Sidebar, headings
and text are navy `#01193D`; main buttons are orange `#FE9110` with navy text; links, tabs and selected controls are `#174080`.
Green stays for success states only. Changed in the shared tokens (`packages/ui/src/styles/solara.css`), the chart palette (checked
for colour-blind separation), map pins, and generated PDFs, which follow the same tokens. The customer signing page is part of
Company Admin and changes with it.

Emails (`communications/rendering/template-renderer.ts`) and the field app followed on the same day by user decision. The app's
tokens are in `mobile-app/lib/core/theme/solara_tokens.dart` (`teal` is now `brand`, `yellow` is `action`, `softGreen` is `soft`);
keep them in step with the portals. Icon tiles without a status are pale blue-grey instead of green. Installed apps show the new
colours only after a new build.

## Status note (new domains, 22 Dec 2026)

User decision: the public website is `solarabridge.com`, Company Admin `company.solarabridge.com` and Super Admin
`superadmin.solarabridge.com`. The field app now defaults to `https://company.solarabridge.com/api/v1`
(`AppConfig.defaultApiBaseUrl`), and `docs/deployment/SERVER_SETUP_PROMPT.md` uses the new hosts. Older app builds still call
`solar.tallygen.com`, so that host must keep serving `/api/` until every phone has a new build.
The three hosts answer over HTTPS and the old host still serves `/api/` (checked 22 Dec 2026). Still open: the new APK.

## Status note (separate sign-ins and blank scroll space, 22 Dec 2026)

User decision: Super Admin and Company Admin sign in separately. Super Admin's S01 page has one Sign in button for its own
workspace; "Open Company Admin" and "Recover access" are gone (departs from S01). `/recover-access` still works by address.
Company sign-in, sign-up, password reset and the emailed links open on Company Admin's host (`COMPANY_ADMIN_URL`), in the
website's design: `website/src/account`, loaded by `company-admin/src/main.tsx` for the paths in `account/paths.ts`, apart from
the portal's styles. The website's Sign in opens Company Admin and its old account addresses forward there. The config endpoint
gained `websiteUrl`. No migration and no new setting.

The dashboard scrolled into blank space because each chart's hidden data table kept its full height (a `<table>` ignores a 1px
height). `ChartFrame` now hides a wrapper instead. Headings of `flush` panels have their side spacing back.

## Status note (email settings without SMS, 22 Dec 2026)

S17 saves the email settings with a blank SMS Sender ID while the SMS provider is Sandbox. If SMS was never set up, no SMS row is
created and it stays "Not configured". A real SMS provider still needs a Sender ID. No migration.

### Animated home page (23 December 2026)

The website home page follows the "Animated home page" design: `HeroScene` (the sun ticks each evidence check, playing
only while on screen; the design's pause button was removed at the user's request;
phones and tablets have their own arrangement of the scene in `heroLayout.ts` instead of the design's crop), the navy "How it works" band with its running track, and sections that fade up
once when reached (`website/src/lib/motion.ts`). With reduced motion set, everything shows in its finished state. No new
packages, APIs or settings.

## Status note (logo on the sign-in pages, 23 Dec 2026)

The logo on Super Admin's sign-in, recovery and invitation pages opens the public website, as it already did on the company
sign-in and sign-up pages. The address comes from `WEBSITE_URL` through `GET /website/config`. After sign-in the logo still
opens the portal's own home. No migration and no new setting.

## Status note (Google Maps and push notifications, 23 Dec 2026)

**Maps (Company Admin).** With `VITE_GOOGLE_MAPS_API_KEY` set at build time, the site map (C04 and the job overview) and the photo location map
(C14) use Google's satellite view, and C04's address search uses Places API (New) in the browser. Without it, Leaflet and the
server lookup stay. Code: `company-admin/src/features/maps`. The point Google finds only positions the pin; it is not stored,
and the user still confirms the pin. So "distance from address" stays empty for addresses found this way. The key is limited to
solarabridge.com, so this was tested with a stand-in for Google, not with the live service. The map inside the field app is
still a diagram: it needs its own key and the Maps SDKs.

**Push.** The field app registers its Firebase address (`PUT /auth/device`) after sign-in and when it changes, gives it up at
sign-out, refreshes alerts when a message arrives and opens Alerts when one is tapped. The server skips phones without a running
session, uses `FCM_API_BASE_URL` and `PROVIDER_TIMEOUT_MS`, and asks for immediate display. Setup: `mobile-app/README.md`.
Android shows them in the "Work alerts" category with sound and vibration (from build 6; it replaces the silent-prone "Work
updates"). The Firebase project is connected and a test message reached a phone. Open: the iPhone setup. No migration.

## Status note (image compression and S3, 23 Dec 2026)

The field camera saves full-resolution JPEGs at quality 80; that file is the hashed original. The worker makes a 2048 px preview and
a 1000 px thumbnail (`sharp`), where it used to store a second full-size copy. Company Admin (documents, credentials) and Super Admin
(product images) compress images before upload (`compressImage` in `@solara/ui`). No migration; earlier photos keep their old previews.
S3 upload already existed; it waits for the owner's AWS account: `docs/deployment/S3_SETUP.md`.

## Status note (device permissions screen, 23 Dec 2026)

Fixed: on first sign-in, "Allow and continue" (M02) saved the choices but the screen stayed open until the app was restarted.
`resolveRedirect` now sends a finished set-up to the home screen; `/permissions?from=profile` still stays open.

## Status note (Google Maps costs, 23 Dec 2026)

Google maps for viewing open on "Show map"; the Site step opens its map at once only while the pin is unconfirmed. Address search
waits for 5 characters and 0.6 s and reuses answers. Each browser has a daily limit. The binding limits are the daily quotas in
Google Cloud, which the owner sets: `docs/deployment/GOOGLE_MAPS_COSTS.md`.
