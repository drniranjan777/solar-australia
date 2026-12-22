# Module map

Every backend feature lives in `backend/src/modules/<module>/` (registered in `backend/src/modules/index.ts`) and owns
its controllers, services, DTOs, outbox handlers, demo-seed contribution and e2e tests (`backend/test/<module>*.e2e-spec.ts`).
Web pages live in `<app>/src/features/<feature>/` and are discovered by the app shell (each feature's `index.ts`
exports its routes and navigation entries). Field screens live in `mobile-app/lib/features/<feature>/`.

Paths below are under `/api/v1`. Where a spec used another path for the same thing, the path here wins
(see `docs/CONVENTIONS.md` §2.1 and `docs/contracts/auth.md`).

| # | Module | Wave | Endpoints (summary) | Screens | Depends on |
|---|---|---|---|---|---|
| 1 | `auth` | 1 | `/auth/*` per `docs/contracts/auth.md` | S01, S01-R, invitation/reset pages, C37, M01, M02 (consent/device), M24 (sessions), M32 | core |
| 2 | `platform-companies` | 2a | `/platform/companies` list/export/create+invite (S22)/detail/patch/usage/suspend (+impact)/reactivate/renew/archive/resend invitation; company quick-find | S03, S04, S22, S23 | auth |
| 3 | `platform-users` | 2a | `/platform/users` list/invite/patch/resend (also a company administrator's invitation: `POST /platform/users/:userId/invitations/resend {membershipId}`)/mfa-reset/revoke-sessions/suspend/reactivate; `/platform/roles`; `/platform/users/approvers` | UI-03 | auth |
| 4 | `plans` | 2a | `/platform/plans` (+`/options`), versions CRUD (draft; `rowVersion` in bodies and as the DELETE query parameter), impact, fee-preview, schedule/cancel, `/platform/feature-flags` | S05, S06 | — |
| 5 | `stc-rules` | 2a | `/platform/stc-rules/versions` (+fixtures, test-runs, submit, approvals), reference sources, controls; exports **StcEngineService** | S07 | — |
| 6 | `catalogue` | 2a | platform products/revisions/verify/retire/export, manufacturers, imports (template, upload, mapping, issues, changes, commit, revalidate), model requests; company read-only `/catalogue/products`, `/catalogue/counts`, `/catalogue/model-requests` | S08, S09, S10, S24, C05 picker, UI-CA-05 | — |
| 7 | `checklists` | 2a | `/platform/checklist-templates` (+versions, definitions, dependencies, preview, submit/return/publish/archive, diff), `/platform/task-definitions`; exports **TemplateService.materialise()** | S11, S12, S13, UI-08, UI-08-A | — |
| 8 | `ledger` | 2a | `/platform/ledger` summary/entries/`entries/export`/companies, `/platform/companies/:id/credits`, `POST /platform/companies/:id/credit-adjustments`, `/platform/credit-adjustments` (+reviewers, detail, approve/reject/withdraw); company `/billing/credits/ledger` (+export); exports **LedgerService** | S14, S14-A, S25 | plans |
| 9 | `communications` | 2a | `/platform/communications` settings/test/rules/templates (draft, preview, publish), `/platform/notification-messages` log/export/retry; outbox handler `message.send` (email/SMS/push drivers) | S17, S17-A, UI-11 (log) | — |
| 10 | `notifications` | 2a | `/platform/notifications`, `/notifications`, `/field/notifications` list/unread-count/read/read-all | UI-11 (inbox), C29, UI-13 (CA), M23, header bells | — |
| 11 | `audit` | 2a | `/platform/audit-events` list/detail/export/integrity, `/platform/location-access` (+export); `/activity` list/export and `/activity/location-access` (+export) (company, incl. job activity); exports **AccessLogService** (BRD-p14-39) | S18, S18-A, UI-10, C30 | — |
| 12 | `platform-settings` | 2a | `/platform/settings`, `/platform/job-types`, `/platform/integrations` (+detail, update, test, events, equipment-data licences), `/platform/readiness/*`, `/platform/terms/*`, `/platform/declarations/*` | S21, UI-12, UI-12-A, UI-13 | — |
| 13 | `support-access` | 2a | `/platform/support-access/options`, `/platform/support-access/requests` (+withdraw, end, `resource` scoped reads), company `/support-requests` (+grant, decline, revoke) | S20, S20-A, C51 | auth |
| 14 | `payments` | 2b | provider abstraction (sandbox, Stripe), `/platform/payments/*` gateway/health/live-mode, `/webhooks/payment`, `/platform/transactions` (+attention, `export`, detail, verify, refund-approvers, refund-requests), `/platform/refund-requests/:id/{approve,reject,withdraw}`, unmatched event resolution at `/platform/reconciliation-items/:itemId` (+billing-events, `resolve`), daily reconciliation; exports **CheckoutService** | S15, S16, UI-05 | ledger |
| 15 | `platform-reports` | 2b | `/platform/dashboard/*`, `/platform/reports/*` (summary, paid units daily, companies, rate versions, export, pilot-measures, pilot-baselines) | S02, S19, UI-09 | ledger, payments |
| 16 | `customers` | 3a | `/customers` list/suburbs/get/patch/match, `/sites/:id/pin` (+history), `/geo/address-suggestions`, `/geo/address-details/:placeId` (GEOCODER nominatim or GEOCODER_DATASET) | C32, UI-CA-03, wizard C03/C04 | — |
| 17 | `jobs` | 3a | `/jobs` list/counts/filter-options/selection-summary/export/create/get/patch/validation/duplicates/cancel, customer/site/equipment lines, rule-options, overview, status-history, external-status (PUT), material change + reopen; exports `JobsService.registerValidationExtension()` | C02, C33, C03–C06, C38, C09, C11 (read), UI-CA-02, UI-JW-01 | customers, catalogue, checklists |
| 18 | `assignments` | 3a | `/jobs/:id/team-candidates`, assignment-plan, assignments (dispatch, generates tasks from the pinned template), reassignments, requirements, tasks/:taskId, field-preview, `/jobs/:id/team` | C07, C08, C10, C12 | jobs, checklists, team |
| 19 | `schedule` | 3a | `/schedule` | C31 | assignments |
| 20 | `team` | 3a | `/team/members` (+invite-options, detail, patch, suspend, reactivate, mfa/reset, open-assignments, remove), invitations (+resend, withdraw), credentials (+document link), `/files/uploads` (+content, complete); cron `team.credential_expiry` | C24, C25, UI-CA-04 | auth |
| 21 | `roles` | 3a | `/roles` CRUD, effective-permissions, `/permissions` | C26, C50 | — |
| 22 | `company-settings` | 3a | `/company/settings`, `/company/platform-contact` (any member), `/company/profile`, `/company/defaults` (incl. business hours), `/company/branding/logo`, `/company/notification-policies`, `/company/integration-status`, `/company/partners` (BRD-p18-06); terms gate lives in `auth` (`/auth/terms`, `/auth/terms/accept`, BRD-p02-52) | C28, UI-14 | — |
| 23 | `evidence` | 3b | `/jobs/:id/evidence` list/get/file/decisions/bulk-decisions/exports, serial register and serial decisions, `/evidence-review` (UI-CA-06), recovery grants; field attempts, resumable uploads, assets, capture events, serial duplicate-check/register | C11 (serials), C13, C14, C39–C42, UI-CA-06, M07–M14, M27–M29, M45–M47, M49, M50, M55 | assignments |
| 24 | `review` | 3b | `/jobs/:id/readiness`, `/jobs/:id/reviews` (approve), issues CRUD/decisions/notification retry/field preview, serial verification (C45), `/review-queue`, `/issues`; field issues, resubmissions, escalations, compliance holds | C15, C18, C40, C44, C45, UI-CA-09, M15, M16, M30, M35, M48 (issue action `resolve_site_review` closes M09/M30 site review requests) | evidence, jobs |
| 25 | `signatures` | 3b | job signatures, declarations, signature requests (+preview, revoke), in-person signing sessions, `/signatures`; field professional signing + customer handover/links; public `/signing/:token/*` (OTP verify, document, sign, decline, close, renewal) | C16, C43, UI-CA-07, M17–M21, M25, M37–M41, M44, M53, M54, SIGN-VERIFY | jobs, review (readiness gate) |
| 26 | `documents` | 3b | `/jobs/:id/documents` (+uploads, register, file, review), `/documents`; field documents (list, uploads, COES, download-url) | C17, C34, UI-CA-08, M36 sheet, M52 | jobs, review (readiness gate) |
| 27 | `estimates` | 3b | `/jobs/:id/estimate(s)` (+external values, comparison), `/calculator/context`, `/calculator/estimates` | C20, UI-CA-10 | stc-rules, jobs |
| 28 | `field` | 3b | `/field/home`, `/field/jobs` (list, detail, package, checklist, contacts, equipment line, handoff, field-submissions), `/field/time`, check-ins, site-review-requests | M03–M06, M09, M22, M31, M33, M34, M36, M42, M43, M51, M56 | assignments, evidence, review |
| 29 | `billing` | 3c | `/billing/summary`, invoices (+export, detail, download-url, resend), fee-estimate, events/:id (+quotes, checkout), payments/:id (+refresh), credit purchases (+preview) | C21, C22, C23, C35, C36, C46, C47, C49, UI-11 (CA) | ledger, payments, plans |
| 30 | `reports` | 3c | `/jobs/:id/report` (+preview), billing-events (export gate), generate, `/jobs/:id/reports/:version` (download-url, generate); PDF worker | C19, C48 | review, signatures, documents, estimates, billing |
| 31 | `company-reports` | 3c | `/reports/operations` (+export), `/reports/installations` (+export) | C27, UI-12 (CA) | jobs, evidence |
| 32 | `dashboard` | 3c | `/dashboard/summary`, `/dashboard/jobs-created`, `/dashboard/attention`, `/search` | C01, UI-CA-01 | jobs, review |
| 33 | `website` | — | public `/website/{config,legal/:kind,abn/:abn,signups,signups/confirm,enquiries}`, `/platform/website/{enquiries,signups}` | public website (`website/`), Super Admin `/website` | auth, platform-companies |

Waves: **1** foundation (auth, seeds, api-client, app shells) · **2a/2b** Super Admin backend then pages ·
**3a/3b/3c** Company Admin backend then pages · Phase 4 builds the Flutter screens on the `field`, `evidence`,
`review`, `signatures`, `documents` and `auth` APIs · Phase 5 hardens payments (Stripe), PDFs, integrations ·
Phase 6 runs the acceptance tests T01–T12 end to end.

## Cross-module services

| Service | Owner | Used by |
|---|---|---|
| `StcEngineService.calculate(inputs, at)` → result or `unavailable` | stc-rules | estimates, reports, billing, platform fee preview |
| `TemplateService.materialise(jobType, conditions)` → pinned template version + task definitions | checklists | assignments |
| `LedgerService` (balances, reserve, consume, release, post adjustments) | ledger | payments, billing, reports |
| `PaymentProvider` (createCheckout, lookup, refund, verifyWebhook) | payments | billing |
| `CatalogueService.getRevision(id)` / snapshot | catalogue | jobs |
| `AuthInvitationsService.issue(...)` | auth | team, platform-users, platform-companies |
| `NotifierService`, `AuditService`, `OutboxService`, `StorageService`, `ReferenceService` | core | all |
| `ReadinessService.registerCheck(name, (tx, job) => openItems[])` — approval gates beyond evidence (a failing check keeps approval closed) | review | signatures (`signatures.declarations`), documents (`documents.requirements`) |
| `IssueWorkflowService.syncReadyItem(tx, jobId, actor)` — opens or resolves the ready-for-approval queue item | review | field (after a hand-off), review |
| `JobsService.registerValidationExtension()` | jobs | assignments |
