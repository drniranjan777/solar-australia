# Solara STC platform — architecture

Solara is a multi-tenant SaaS for Australian solar installers: it captures STC (small-scale technology certificate)
evidence in the field, reviews it, collects signatures, generates versioned evidence packs and bills a platform fee per
STC unit. It does **not** create or submit certificates to the regulator (BRD p.2).

```
                ┌──────────────────────┐    ┌──────────────────────┐    ┌──────────────────────┐
                │ Super Admin (React)  │    │ Company Admin (React)│    │ Field app (Flutter)  │
                │ super-admin/ :5174   │    │ company-admin/ :5173 │    │ mobile-app/          │
                │                      │    │ + /sign/:token page  │    │ offline queue        │
                └──────────┬───────────┘    └──────────┬───────────┘    └──────────┬───────────┘
                           │ HTTPS REST /api/v1 (OpenAPI typed client)             │
                           └──────────────┬────────────┴──────────────┬────────────┘
                                          ▼                           ▼
                          ┌─────────────────────────────┐   ┌───────────────────────┐
                          │ NestJS API (backend/)       │   │ Worker (dist/worker)  │
                          │ guard → controller → service│   │ outbox + schedules    │
                          └──────┬───────────────┬──────┘   └─────┬─────────┬───────┘
                                 ▼               ▼                ▼         ▼
                         PostgreSQL 17     S3 (private)     SMTP / SMS    Stripe / sandbox
                         (RLS, triggers)   signed links     push (FCM)    webhooks
```

## 1. Tenancy and isolation

- Every tenant row carries `company_id`. The API resolves the tenant **only** from the authenticated session
  (`RequestContext`), never from request parameters (BRD p.15).
- Layer 1 — services filter by `company_id` and map foreign ids to 404.
- Layer 2 — PostgreSQL row-level security on every tenant table (`database/migrations/0001_security_policies.sql`).
  `DbService` opens each transaction with `set_config('role','solara_app')` plus GUCs `app.company_id`,
  `app.user_id`, `app.is_platform`, `app.request_id`. Unset GUCs fail closed. `solara_app` (migration
  `0002_app_role.sql`) cannot bypass RLS, so the policies apply even when the connection user owns the tables.
- Platform scope (`app.is_platform = on`) is used by platform sessions and workers. Platform users reach tenant
  evidence only through an approved, time-boxed support grant (BRD p.4, p.13); those reads go through
  `tenantTx(companyId)` and are audited as `actorType = support`.
- Integrity triggers: append-only audit log, ledger, review decisions, state histories; immutable evidence capture
  metadata and signatures; no overlapping published plan/rule versions; published checklist versions immutable;
  platform permissions cannot be granted to company roles. Tests: `backend/test/database-security.e2e-spec.ts`.

## 2. Identity, sessions and permissions

- `users` are global identities; `memberships` link a user to a company with status, web/app access and roles;
  `platform_memberships` link platform staff to one platform role.
- Sessions per surface (`platform`, `company`, `field`). Access token: 15-minute HS256 JWT carrying ids only
  (`sub`, `sid`, `srf`, `cid`, `mid`, `did`). Refresh token: opaque, stored hashed, rotated on every use with family
  reuse detection; httpOnly `SameSite=Strict` cookie for the web portals, response body for the field app.
- `ActorResolverService` re-reads session, user, membership, company status, device and role grants on every request,
  so suspensions, removals, device revocations and role edits apply immediately.
- Permissions: a catalogue in code (`permissions.ts`) with surface (`platform`/`web`/`app`/`both`) and scope
  (`company`/`assigned`). System roles are seeded from the catalogue; companies create custom roles from the company
  permissions only (enforced in the service and by a database trigger).
- MFA: TOTP (RFC 6238, hand-rolled, ±1 step) required for platform administrators (`PLATFORM_MFA_REQUIRED`), optional
  for company users; recovery codes stored hashed.
- Customer signing: a separate restricted session from a hashed single-purpose token (`signing_tokens`); it can only
  read and sign its own declaration (BRD p.10, p.13).

## 3. Backend structure

```
backend/src
├─ main.ts / worker.ts / openapi-export.ts / app.module.ts / app.setup.ts / openapi.ts
├─ config/env.ts            validated environment (zod); refuses dev secrets outside development
├─ common/                  auth guard + decorators + permission catalogue, errors + filter, validation, utils
├─ core/                    @Global CoreModule: DbService, AuditService, OutboxService/Processor, NotifierService,
│                           StorageService (+ /files signed links), ReferenceService, JobRunnerService,
│                           AccessTokenService, ActorResolverService, SigningTokenResolverService
├─ database/                schema (Drizzle, 119 tables), migrate runner, seeds, rows helpers
├─ health/                  GET /api/v1/health
└─ modules/<module>/        feature slices registered in modules/index.ts
```

- Transactions: `db.tx()` (session scope), `tenantTx`, `platformTx`, `systemTx`; nested calls reuse the ambient
  transaction (AsyncLocalStorage), so audit entries and outbox events commit atomically with the change.
- Side effects: transactional outbox → `OutboxProcessor` (in-process in development, `dist/worker.js` in production),
  exponential backoff, dedupe keys, failed events visible and retryable (BRD p.13).
- Storage: local driver (signed HMAC links served by `/api/v1/files/:token`) or S3 (SSE, pre-signed GET). Keys are
  tenant-prefixed `companies/{companyId}/...`.
- Errors: one JSON shape `{ statusCode, code, message, fieldErrors?, details?, requestId, retryReference? }`.
- OpenAPI: Swagger plugin + response DTO classes; exported to `backend/openapi.json`; the web portals use the
  generated types through `@solara/api-client`.

## 4. Data model (high level)

119 tables in seven schema modules (`backend/src/database/schema/`). Per-table purpose, statuses, uniqueness and RLS
category: [`DATA_MODEL.md`](DATA_MODEL.md).

| Area | Tables |
|---|---|
| Identity (19) | companies, company_status_history, company_partners, users, memberships, roles, role_permissions, membership_roles, platform_memberships, credentials, devices, sessions, auth_tokens, mfa_enrolments, mfa_recovery_codes, auth_throttles, consent_records, support_grants, support_access_events |
| Commercial (19) | feature_flags, plans, plan_versions, company_subscriptions, company_credit_balances, credit_ledger_entries, credit_adjustments, credit_purchases, billing_events, fee_quotes, credit_reservations, payments, refunds, invoices, invoice_lines, payment_webhook_events, reconciliation_runs, reconciliation_items, integration_settings |
| Master data (21) | products, product_versions, product_verifications, catalogue_state, catalogue_imports, catalogue_import_rows, catalogue_import_changes, model_requests, task_templates, template_versions, task_library_items, task_assignment_groups, task_definitions, task_dependencies, declaration_templates, stc_reference_sources, stc_rule_sets, stc_rule_versions, stc_rule_test_runs, stc_rule_test_cases, master_approvals |
| Work (22) | customers, sites, jobs, job_number_sequences, site_pin_history, job_equipment, job_team, job_assignment_groups, job_visits, job_visit_members, job_tasks, job_task_slots, job_state_history, job_material_changes, job_reassignments, job_reassignment_items, job_template_migrations, job_duplicate_warnings, field_check_ins, site_review_requests, field_submissions, job_package_downloads |
| Evidence (13) | task_attempts, upload_sessions, upload_session_parts, evidence_assets, capture_events, serial_records, task_attempt_items, review_issues, review_bulk_decisions, review_decisions, review_queue_items, evidence_exports, evidence_export_items |
| Outputs (9) | job_declarations, signature_requests, signing_tokens, signing_renewal_requests, signatures, job_documents, stc_estimates, stc_estimate_components, report_exports |
| Platform (14) | platform_settings, job_types, notifications, notification_rules, notification_policies, message_templates, message_template_versions, message_deliveries, audit_logs, outbox_events, file_access_log, data_exports, reference_counters, job_runs |

Row-level security covers every table, with no allowlist (tenant, tenant-private, tenant-read, nullable-tenant,
platform-only, master-read and special categories; helpers `apply_*_rls()` in `0001_security_policies.sql`). Customer
PII and customer evidence are tenant-private: platform users never read them, and support works through a grant in
company scope. Settlement records (refunds, adjustments, invoices) are tenant-read: only platform or system scope
writes them. Every foreign key between tenant tables has a `<table>_same_company` trigger that rejects a reference to
another tenant's row with the same foreign-key error as a missing row (23503). Guard triggers stop company scope
taking over shared identities (`users`, `memberships`, `auth_tokens`, MFA), minting credits or settling payments,
and changing a checklist after draft without an authorised change. `platformTx` requires a signed-in platform user;
workers and webhooks use `systemTx`. Reference numbers come from `next_reference()`. Status vocabularies are CHECK
constraints generated from the schema enums. Coverage and guard behaviour are enforced by
`backend/test/database-rls-coverage.e2e-spec.ts`.

## 5. Regulatory calculations

STC estimates are computed from versioned rule parameters (`stc_rule_versions.parameters`: zone ratings, deeming
period, battery factor and capacity bands, rounding) verified by a second person before publication. The engine never
embeds regulatory constants; when no verified active version applies it returns "Estimate unavailable" and charging is
blocked (BRD p.11-12). Demo data may include an illustrative version flagged `is_illustrative`.

## 6. Environments

| | Development | Test | Staging / Production |
|---|---|---|---|
| Database | PGlite (`pglite://./.data/pglite`) or docker Postgres | PGlite in memory | PostgreSQL 17 (RDS), TLS |
| Storage | local `.data/storage` | temp dir | S3 (ap-southeast-2) |
| Mail / SMS | console | console | SMTP (SES) / Twilio |
| Payments | sandbox provider | sandbox | Stripe (hosted checkout + webhooks) |
| Workers | in-process | drained explicitly in tests | separate worker service |

Configuration reference: `backend/.env.example`. Deployment guide: `docs/DEPLOYMENT.md`.
