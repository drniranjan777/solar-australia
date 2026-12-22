# Data model

The PostgreSQL schema has **129 tables** in seven domains (plus the infrastructure table `idempotency_keys`, counted under Platform; the governance tables for release readiness, terms of use, pilot baselines and location access are counted under Platform too). The Drizzle definitions in
`backend/src/database/schema/*.ts` are the source of truth (column-level documentation lives there as doc comments);
`database/migrations/` holds the generated DDL (`0000_init_schema.sql`), the security layer
(`0001_security_policies.sql`) and the application role (`0002_app_role.sql`).

Conventions: uuid primary keys, `created_at` / `updated_at` timestamptz, `row_version` for optimistic locking,
money in integer cents (AUD), basis points for rates, snake_case columns. Statuses are text columns with check
constraints; the allowed values are the exported `*_STATUSES` constants in the schema files. Every Drizzle `text({ enum })`
column gets a generated `<table>_<column>_enum` CHECK (the `table()` wrapper in `schema/_common.ts`), so the
database enforces the same vocabulary as the TypeScript types. Images stored as keys carry a sha256 column
(`companies.logo_sha256`, `users.avatar_sha256`, `product_versions.image_sha256`).

## RLS categories

Every table is assigned one category in `0001_security_policies.sql`; `backend/test/database-rls-coverage.e2e-spec.ts`
fails when a table has no RLS, RLS is not forced, a tenant table's policy ignores `app_company_id()`, a private
table is readable in platform scope, a tenant foreign key lacks its same-company trigger, or a guard or append-only
trigger is missing. There is no RLS allowlist: every table has policies.

| Category | Rule | Helper |
|---|---|---|
| Tenant | `company_id NOT NULL`; the tenant reads/writes its rows, platform scope sees all | `apply_tenant_rls()` |
| Tenant private | customer PII and customer evidence; tenant and system workers only, no platform-user read (support goes through a grant in tenant scope). Tables: customers, sites, site_pin_history, field_check_ins, site_review_requests, task_attempts, task_attempt_items, upload_sessions, upload_session_parts, evidence_assets, capture_events, serial_records, review_issues, review_decisions, evidence_exports, evidence_export_items, job_declarations, signature_requests, signing_tokens, signatures, job_documents, report_exports, signature_order_exceptions | `apply_private_tenant_rls()` |
| Tenant read | settlement records and platform-recorded measures: the tenant reads its rows, only platform or system scope writes (credit_adjustments, refunds, invoices, invoice_lines, pilot_measure_baselines) | `apply_tenant_read_rls()` |
| Nullable tenant | `company_id NULL` = platform-wide row, platform scope only | `apply_nullable_tenant_rls()` |
| Platform only | platform scope only | `apply_platform_only_rls()` |
| Master | every session reads (drafts hidden where noted), platform scope writes | `apply_master_read_rls()` |
| Special | hand-written policies (described per table) | — |

Every table with a `company_id` also has a `<table>_company_immutable` trigger: rows never move between tenants.
"Append-only" below means a `reject_mutation()` trigger rejects UPDATE and DELETE (SQLSTATE P0001 → 409).

**Same-company references.** Every single-column foreign key from a table with `company_id` to a table with a
NOT NULL `company_id` has a `<table>_same_company` trigger (`same_company_guard()`, created by a catalogue loop at the
end of `0001`). It checks the referenced row in system scope and raises the foreign-key error (SQLSTATE 23503, same
message for "another tenant's row" and "no such row"), so a tenant cannot attach its rows to another tenant's job,
member or payment, nor probe for ids.

**Scopes the guards rely on.** Company scope (`tenantTx`) is a signed-in member; platform scope (`platformTx`) requires
a signed-in platform user and fails closed otherwise; system scope (`systemTx`, platform with no user) is reserved for
workers, webhooks and seeds. Settlement (payment success, refunds, invoice issue, credit purchases) runs in system or
platform scope. Services that change a job's checklist after draft (assignment, material edits, template migration)
set `set_config('app.checklist_change', <job id>, true)`; changing `jobs.template_version_id` after draft needs an
applied `job_template_migrations` row (deferred `jobs_template_version_guard`). Unscoped connections are treated as
company scope by the guards.

## Identity (20)

| Table | Purpose | Key columns / statuses | Uniqueness | RLS |
|---|---|---|---|---|
| companies | Tenant (installer company) | status invited/active/suspended/expired/archived; profile, branding, starts_on/ends_on (copy of current subscription) | code | Special: tenant reads/edits own row; `companies_tenant_guard` blocks status/identity changes outside platform scope |
| company_status_history | Status changes with reason and internal note (S23; the first row of a company carries reason_code `new_company` with the S22 creation reason, BRD p15) | from/to status, reason_code, reason, internal_note | — | Platform only, append-only |
| company_partners | Partner organisations of a company | | per company | Tenant |
| users | Global identity (one person, many companies) | status invited/active/disabled/locked; email, mobile | lower(email), mobile | Special: own row, members of the tenant, support requesters; lookups via `find_user_id_by_email/mobile()`; `users_tenant_guard`: a company creates invited identities without credentials, edits only profile columns of its members (credentials, email and mobile only while still invited and a member of that company alone), unlocks or resets lockout only for people who belong to it alone; nobody changes their own status |
| memberships | User ↔ company with web/app access | status invited/active/suspended/removed | (company, user) | Tenant; `memberships_tenant_guard`: insert as invited only, never platform staff, user fixed, invited → active only by accepting |
| roles | System (company_id NULL) and custom roles | scope company/platform, kind system/custom | code per scope/company | Special: system company roles readable by all; tenants manage own custom roles |
| role_permissions | Permission codes per role | permission | (role, permission) | Special via role; `role_permissions_scope_guard` (no platform codes on company roles) |
| membership_roles | Roles held by a membership | | (membership, role) | Tenant; `membership_roles_scope_guard` (only active roles of that company) |
| platform_memberships | Platform staff and their platform role | status | user | Platform only; role must be a platform role |
| credentials | Licences / accreditations (T04) | status pending/verified/expired/rejected/revoked; expiry | | Tenant; same-company references |
| devices | Registered field devices | revoked_at | | Tenant |
| sessions | Per-surface sessions with sliding idle expiry | surface, expires_at, idle_expires_at | refresh hash | Special: platform, own company, or own user |
| session_refresh_rotations | Every refresh token a session rotated away from; replay of any of them revokes the session family | token_hash, family_id, rotated_at | token hash | Platform only; system scope (auth module); purged by `auth.housekeeping` |
| auth_tokens | Invitation, reset, verification tokens (hashed) | purpose, status | token hash | Nullable tenant + owner user; `auth_tokens_tenant_guard`: company scope issues only invitations and MFA enrolments for its own invitees and the signed-in user's own tokens; never re-targeted |
| mfa_enrolments | TOTP / WebAuthn factors | status pending/active/retired | | Special: own user or platform only; a company resets factors with `reset_member_mfa()` for people who belong to it alone |
| mfa_recovery_codes | Hashed recovery codes | used_at | | as mfa_enrolments |
| auth_throttles | Login / OTP throttling buckets | key, window | key | Platform only |
| consent_records | Privacy / terms consent evidence | | | Tenant, append-only |
| support_grants | Time-boxed platform support access (BRD p4, p13) | status pending/active/declined/withdrawn/lapsed/revoked/ended/expired | | Special: platform requests; company decides (`support_grants_tenant_guard`) |
| support_access_events | What support staff accessed under a grant | | | Tenant, append-only |

## Commercial (19)

| Table | Purpose | Key columns / statuses | Uniqueness | RLS |
|---|---|---|---|---|
| feature_flags | Platform feature switches | | key | Master |
| plans | Subscription plans | status draft/active/archived | code | Master |
| plan_versions | Priced, effective-dated plan terms (S05, S06) | status draft/scheduled/active/archived/cancelled; effective_from/to; rates | (plan, version_no) | Master (drafts hidden); no overlapping periods (23P01); read-only once scheduled |
| company_subscriptions | Company ↔ plan version periods | status scheduled/active/superseded/expired/cancelled | — | Tenant; no overlapping periods per company; company scope may only increase `included_units_used` |
| company_credit_balances | Current credit balance per company | units | company | Tenant; company scope only moves units between available and reserved, consumed never decreases (no minting) |
| credit_ledger_entries | Credit movements | kind, units, balance_after | idempotency | Tenant, append-only; company scope posts holds, releases and consumption only |
| credit_adjustments | Manual adjustments with approval | status pending/approved/rejected/withdrawn | | Tenant read, no delete; final once decided |
| credit_purchases | Credit pack purchases | status pending/paid/failed/cancelled/expired | | Tenant, no delete; terms immutable; marked paid only outside company scope |
| billing_events | Chargeable events (job approval, export, delta) | kind; units by type; `credit_units`/`credit_value_cents` and `agreed_at`/`agreed_by` for a delta credit | per job/event | Tenant, no delete; settlement only outside company scope; frozen once settled except refunds; agreed delta credit frozen |
| fee_quotes | Quoted fee snapshot before charging | status active/expired/accepted/superseded | | Tenant; immutable except status/acceptance |
| credit_reservations | Credits held for a job | status held/consumed/released | | Tenant, no delete; units fixed; final once consumed or released |
| payments | Gateway payments | status created/pending/succeeded/failed/cancelled/expired/refunded/partially_refunded | reference, idempotency | Tenant; original amounts/purpose immutable; success and refund status only outside company scope |
| refunds | Refunds with approval | status pending_approval/approved/processing/succeeded/failed/rejected/withdrawn | | Tenant read, no delete; amounts frozen; open and succeeded refunds never exceed the captured amount (payment row locked) |
| invoices | Tax invoices and credit notes | status issued/partially_refunded/refunded/void; pdf_status; issuer snapshot (name, ABN, address, phone, footer); tax policy and rate snapshot | invoice number | Tenant read; content immutable; issued only with issuer ABN and address |
| invoice_lines | Invoice lines | | | Tenant read, append-only |
| payment_webhook_events | Received provider events | status received/processed/ignored/duplicate/out_of_order/unmatched/rejected/failed | (provider, event id) | Platform only; payload immutable |
| reconciliation_runs | Provider reconciliation runs | status running/matched/differences_found/failed | | Platform only |
| reconciliation_items | Differences found | status open/resolved/dismissed | | Platform only, no delete |
| integration_settings | Payment/email/SMS/storage configuration (secrets encrypted) | status, health_status, mode | (kind, is_active) | Platform only; tenants see health via `company_integration_status()` |

## Master data (22)

| Table | Purpose | Key columns / statuses | Uniqueness | RLS |
|---|---|---|---|---|
| products | Equipment catalogue (panels, inverters, batteries) | status draft/active/retired | (category, brand, model) | Master (drafts hidden) |
| product_versions | Immutable product revisions | status draft/active/superseded/retired | (product, version_no) | Master (drafts hidden); immutable |
| product_verifications | Verification history | status verified/pending_verification/unverified | | Platform only, append-only |
| catalogue_state | Single-row catalogue revision counter (IMPORT_STALE) | revision | id = 1 | Platform only; bumped by statement triggers |
| catalogue_imports | Bulk import batches | status | | Platform only |
| catalogue_import_rows / catalogue_import_changes | Parsed rows and resulting changes | | | Platform only; frozen once committed |
| model_requests | Company requests to add a model (UI-CA-05) | status open/in_review/added/rejected | | Special: tenant reads/creates, platform decides |
| task_templates | Checklist templates | status active/archived | code | Master |
| template_versions | Versioned checklists | status draft/in_review/scheduled/published/superseded/archived | (template, version_no) | Master (drafts hidden); lifecycle guard |
| task_library_items | Reusable task definitions | code | code | Master; code fixed after first publication |
| task_assignment_groups / task_definitions / task_dependencies | Checklist content | display_order (deferrable unique) | per version | Master (visible when the version is); immutable once submitted; dependencies acyclic |
| declaration_templates | Declaration wording (BRD p10) | status draft/in_review/published/superseded/retired | (code, version_no) | Master (published only); wording frozen |
| stc_reference_sources | Regulatory source references | | | Master |
| stc_rule_sets / stc_rule_versions | Configurable STC calculation rules (BRD p11) | status draft/in_review/scheduled/published/superseded/retired; regions; effective dates | (rule set, version_no) | Master (published only); no overlaps per region; content frozen after draft; `effective_to` inclusive (a successor closes the previous version at D-1 and records `closed_by_version_id`; retiring that successor reopens it) |
| stc_rule_test_cases / stc_rule_test_runs | Verification fixtures and runs | status passed/failed/error | | Platform only; runs update-only (deleted only with their test case) |
| master_approvals | Second-person approvals | decision, submission_no | | Platform only, append-only; author cannot approve |
| product_data_licences | Product data source licence (BRD p17; UI-12-A): licensor, holder, reference, scope, usage/update rights, start/expiry, evidence | status pending/active/revoked; usage_rights, update_rights | lower(licence_reference) | Master (active only outside platform scope); `product_data_licences_guard`: terms fixed once active, active rows only revoked, only pending rows deleted |

## Work (23)

| Table | Purpose | Key columns / statuses | Uniqueness | RLS |
|---|---|---|---|---|
| customers | Property owners | type individual/organisation; contact channels | | Tenant private |
| sites | Installation addresses and GPS pin | pin_status unconfirmed/confirmed/address_changed | | Tenant private |
| site_pin_history | Pin changes | version | (site, version) | Tenant private, append-only |
| jobs | Installation jobs | status draft/assigned/in_progress/field_submitted/in_review/correction/approved/exported/on_hold/cancelled (transitions enforced, see below); required_board_count; current_estimate_id; external_status / external_reference / external_status_updated_at / external_status_updated_by (external registry status, BRD p10: lower_snake_case code from setting `jobs.externalStatusOptions`, never drives status); pv_system_class (BRD p11, one of the rule version's `validInputs.systemClasses`, free text by design) | job_number per company | Tenant; number immutable; `jobs_status_transition_guard` |
| job_number_sequences | Per-company gap-free numbering | | company | Tenant |
| job_equipment | Products on the job (snapshot) | snapshot_status valid/stale/expired | line | Tenant |
| job_team | Crew with credential check at notification | status planned/active/removed | | Tenant; credential check frozen once notified; `notified_at` requires a verified or not-required credential |
| job_assignment_groups / job_visits / job_visit_members | Assignment groups and site visits | visit status scheduled/in_progress/completed/cancelled | | Tenant |
| job_tasks / job_task_slots | Checklist instance per job | status not_started/in_progress/submitted/accepted/returned/on_hold/not_required/blocked | | Tenant; current attempt FK deferrable; `job_tasks_instance_guard`: tasks come only from the job's pinned version, and after draft rows are neither added, deleted nor changed structurally without an authorised checklist change |
| job_state_history | Job status transitions | | | Tenant, append-only |
| job_material_changes | Changes that invalidate signatures/estimates | | | Tenant, append-only |
| job_reassignments / job_reassignment_items | Bulk reassignment records | | | Tenant, append-only |
| job_template_migrations | Moving a job to a newer checklist | status proposed/approved/rejected/withdrawn/applied | | Tenant; final once decided |
| job_duplicate_warnings | Possible duplicate jobs (C08; acknowledgement required before assignment) | kind reference/site_date/similar_equipment; status open/acknowledged/cleared; match_details jsonb (date difference, matched on site/customer, shared products, quantity difference); thresholds from settings `jobs.duplicateDateWindowDays` and `jobs.duplicateEquipmentTolerancePercent` | (job, duplicate job, kind) | Tenant |
| job_external_status_events | History of the external registry status (BRD p10; manual entry, C09): from/to code, external reference, note, changed_by | | | Tenant, append-only |
| field_check_ins | Arrival GPS check (distance verification) | status in_range/out_of_range/low_accuracy/stale_fix/no_fix/mock_location/review_requested | | Tenant private, append-only (review link once) |
| site_review_requests | Requests to review the site pin | | | Tenant private, append-only |
| field_submissions | Field completion snapshots | status submitted/superseded | | Tenant; supersession only |
| job_package_downloads | Offline job package downloads | | | Tenant, append-only |

## Evidence (14)

| Table | Purpose | Key columns / statuses | Uniqueness | RLS |
|---|---|---|---|---|
| task_attempts | Submissions of a task (offline-safe) | status draft/submitted/conflict/accepted/returned/on_hold/superseded | idempotency key; (id, job_task_id) | Tenant private; capture data immutable |
| upload_sessions / upload_session_parts | Resumable direct uploads (evidence, documents, signatures, credentials); lifecycle in `UploadSessionsService` (`src/core/storage/README.md`) | status open/completed/verified/failed/aborted/expired; `client_attempt_count` / `client_last_error_code` (device-reported retries, BRD p2-46); `detected_content_type` (magic bytes at completion); `recovery_grant_id` (evidence only) | (company_id, idempotency_key); (session, part_no) | Tenant private |
| evidence_recovery_grants | Authorised recovery of genuine originals held on a revoked or removed device (BRD p8-39; permission `evidence.recover`) | status active/closed/expired/revoked; user, membership, device, optional job, reason (10–500), `expires_at` (setting `evidence.recoveryGrantHours`), `max_assets`, `uploaded_count`; `granted_by` ≠ grantee (CHECK) | one active grant per (company, user, device); idempotency key | Tenant; `evidence_recovery_grants_guard`: terms fixed, count only grows, closed/expired/revoked final, no delete |
| evidence_assets | Camera-only photos with GPS, time, hash | review_status pending/accepted/flagged/returned/on_hold/superseded/duplicate_blocked; location_status; `recovery_grant_id` required exactly when capture_source = recovery_upload (CHECK) | none on sha256 (non-unique index used for duplicate detection) | Tenant private; capture metadata immutable |
| capture_events | Capture telemetry | | | Tenant private, append-only |
| serial_records | Scanned / manual serials | status pending_review/accepted/returned/on_hold/duplicate/rejected/superseded | live serial per job and product; cross-job detection through `duplicate_scope` | Tenant private; capture immutable; cross-tenant check via `serial_registered_elsewhere()` |
| task_attempt_items | Answers of an attempt | | | Tenant private, append-only |
| review_issues | Resubmission requests | status draft/open/resubmitted/under_assessment/resolved/cancelled; job_version (material version the issue was raised against) | | Tenant private |
| review_decisions / review_bulk_decisions | Reviewer decisions | | | Tenant private (decisions) / Tenant (bulk), append-only |
| review_queue_items | Reviewer work queue | status open/resolved | | Tenant |
| evidence_exports / evidence_export_items | Evidence packs | status queued/building/ready/failed/expired | | Tenant private; content frozen once built; items append-only |

## Outputs (10)

| Table | Purpose | Key columns / statuses | Uniqueness | RLS |
|---|---|---|---|---|
| job_declarations | Frozen declaration per role and job | status current/superseded | | Tenant private; frozen except supersession and PDF (once) |
| signature_requests | Signature requests (installer, designer, owner) | status pending/requested/sent/viewed/signed/declined/expired/invalidated/cancelled/not_required; `order_exception_id` + approver/time/reason copied from the approved exception (customer only) | | Tenant private; `signature_requests_order_exception_guard`: only an approved exception of the same request |
| signature_order_exceptions | Request and second-person approval of customer-first signing (BRD p10-13, p18-14) | status pending/approved/rejected/withdrawn/revoked; `reason_code` from setting `signing.orderExceptionReasonCodes` (not configured = cannot be requested), note 10–1,000; `decided_by` ≠ `requested_by` (CHECK, approver holds `signatures.approve_exception`); rejection needs a note; `revoked_by_material_change_id` | one pending/approved per signature request; idempotency key | Tenant private; `signature_order_exceptions_guard`: customer request of the same job, starts pending, request fixed, decision once, decided rows final except approved → revoked, no delete |
| signing_tokens | Hashed single-purpose customer links | | token hash | Tenant private |
| signing_renewal_requests | Customer requests for a new link | | | Nullable tenant, append-only |
| signatures | Digital signatures | status valid/invalidated; `privacy_notice_id` (customer signatures: published `terms_documents` privacy notice for audience customers, BRD p14-45) | | Tenant private; invalidation only, signed record attached once; `signatures_privacy_notice_guard` |
| job_documents | Uploaded documents | scan_status, review_status | | Tenant private; file identity immutable |
| stc_estimates / stc_estimate_components | STC estimate snapshots with rule provenance | status current/invalidated/superseded/unavailable/pending_review/rejected. Manual reconciliation (basis manual_reconciliation, BRD p11-18, permission `estimates.reconcile`): job only, reason (10–1,000) and `reconciliation_source` (≤200) required; created pending_review; an independent second reviewer (≠ `calculated_by`) approves (→ current, `second_reviewed_at`) or rejects (→ rejected, `rejection_reason`) | snapshot_no per job; one live snapshot per job (pending_review/rejected/superseded excluded); one pending_review per job | Tenant; inputs/results and reconciliation reason/source immutable; `stc_estimates_review_guard`: pending_review only on insert, review recorded once, rejected final; components append-only |
| report_exports | Generated reports and versioned evidence packs (BRD p10, T11) | status queued/generating/ready/failed/superseded; `sha256` of the PDF, `manifest_sha256` of the frozen inputs | | Tenant private; `report_exports_guard`: ready packs frozen, only superseded, never deleted |

## Platform (23)

| Table | Purpose | Key columns / statuses | Uniqueness | RLS |
|---|---|---|---|---|
| platform_settings | Typed configuration registry (seeded from `seed/reference/platform-settings.ts`; JSON null = not configured) | value_type, category, locked, requires_step_up | key | Master |
| job_types | Job type labels, descriptions and enablement (S21; restricted types never enabled) | | code | Master |
| notifications | In-app notifications | category, severity, read_at | | Special: own user in own company; fan-out insert by tenant only to its members |
| notification_rules | Trigger definitions | audience, timing | trigger_key | Master |
| notification_policies | Company overrides of rules | | (company, trigger) | Tenant |
| message_templates / message_template_versions | Email/SMS/push wording | version status draft/published/archived | key; (template, version_no) | Master (drafts hidden); published wording frozen |
| message_deliveries | Outbound message attempts | status queued/sending/sent/delivered/retry/failed/bounced/cancelled | | Nullable tenant |
| audit_logs | Audit trail with hash chain (BRD p13) | seq, prev_hash, hash, support_grant_id | seq (unique) | Nullable tenant, append-only, chained by trigger: seq assigned under an advisory lock, hash over every column (`audit_log_hash()`, UTC), verified by `audit_logs_first_broken_seq()`; company scope records only the signed-in user, support entries name their grant |
| outbox_events | Transactional outbox | status pending/processing/done/failed | dedupe key | Special: a tenant enqueues only for its own company; platform-wide (null company) events are enqueued in platform or system scope; platform processes |
| file_access_log | Signed-link file access | | | Nullable tenant, append-only |
| data_exports | Personal/company data exports (kinds include `jobs_list`) | status queued/building/ready/failed/expired | | Nullable tenant |
| reference_counters | Gap-free reference numbers | name, value | name | Platform only; incremented through `next_reference()` (SECURITY DEFINER), which allows a per-tenant counter (`<name>:<company id>`) only for the caller's company |
| idempotency_keys | Stored responses for `Idempotency-Key` requests (24 h) | scope, key, request_hash, status in_progress/completed | (scope, key) | Nullable tenant; purged hourly by `idempotency.purge` |
| job_runs | Scheduled job executions | status running/succeeded/failed | | Platform only |
| location_access_log | Every read of location data (BRD p14; C30, S18): actor, subject, item count, data kinds (coordinates/map/distance), purpose, source, endpoint | actor_type user/support/signer/system; subject_type | | Tenant, append-only; support rows name their grant |
| release_readiness_items | Release readiness register (BRD p2 release gate, p8/p9/p12/p17/p18 decisions; S21): kind, title, linked record and version, named document version, required approver role, gate unlocked | reference RR-###; status draft/pending_approval/approved/returned/withdrawn/revoked; submission_no; gate | reference | Platform only, no delete; `release_readiness_items_guard`: content frozen once submitted, approved only by a recorded approval decision of the current round, returned only by "review again", approved items only revoked |
| release_readiness_decisions | Decision per submission round (BRD p18-46: decision, name and role, date, comments; evidence reference required to approve) | decision approved/approved_with_changes/review_again; approver_role | (item, submission_no) | Platform only, append-only; decider never the requester (CHECK plus `release_readiness_decisions_independent`) |
| terms_documents | Versioned terms of use and privacy notice (BRD p2) | kind terms_of_use/privacy_notice; audience all/platform_staff/company_users/field_users/customers (customers only for privacy_notice: shown on the signing page, recorded on the customer's signature, never accepted by users); status draft/published/superseded/retired; body_sha256 | (kind, audience, version_no); one draft and one published per (kind, audience) | Master (drafts hidden); `terms_documents_immutable`: text and hash frozen once published, only draft rows deleted |
| terms_acceptances | A user's acceptance of one terms version: hash accepted, surface, company/membership, device, time | surface platform/company/field | (user, terms document); (user, client_request_id) | Nullable tenant + owner user, append-only; `terms_acceptances_version_guard`: only the published version, with its hash |
| pilot_measure_baselines | Baseline values of the BRD p2 pilot measures, platform-wide or per company (S19, C27) | measure; unit; status proposed/approved/rejected/superseded; value numeric(14,4) | one approved per (measure, dimension, company) | Tenant read (company_id NULL = platform-wide, platform scope only), no delete; approver never the recorder; `pilot_measure_baselines_guard`: fixed once decided, approved rows only superseded |
| company_signups | Company sign-ups from the website, until the emailed link and the password confirm them | sha256 `token_hash`, `password_hash` (cleared once used), confirmed_at with created_company_id | token_hash | Platform only; abandoned rows are purged |
| website_enquiries | Demo requests and messages from the website | kind demo/contact; status new/handled; note; `row_version` | | Platform only |

## Job status transitions

`JOB_STATUS_TRANSITIONS` in `schema/work.ts` and the `jobs_status_transition_guard` trigger in `0001` hold the same
table; change both together. Every UPDATE that changes `jobs.status` is checked in every scope (inserts are not, so
imports and fixtures may start in any status). A refused change raises SQLSTATE 23514 (constraint
`jobs_status_transition_ck`, mapped to 422 CONSTRAINT_VIOLATION); services check first and return their own error.
The trigger also stamps `status_changed_at` when the statement does not set it.

| From | Allowed to |
|---|---|
| draft | assigned, cancelled |
| assigned | in_progress, on_hold, cancelled |
| in_progress | field_submitted, on_hold, cancelled |
| field_submitted | in_review, correction, on_hold, cancelled |
| in_review | correction, approved, on_hold, cancelled |
| correction | field_submitted, in_review, on_hold, cancelled |
| approved | exported, in_review (material edit reopens checks) |
| exported | in_review (material edit reopens checks) |
| on_hold | the status in `status_before_hold`, or cancelled |
| cancelled | — (final) |

## Settings used by wave 3a (platform_settings)

Role combinations (BRD p4-06, company-admin-3 Q10; proposed defaults): `roles.maxRolesPerMember` (default 4),
`roles.permittedCombinations` (`{ combinations: string[][] }` of system role codes; a member's system roles must all
appear in one listed set) and `roles.separationOfDutiesPairs` (`{ pairs: [{ first, second, reason }] }` of permission
codes; refused when the member's roles grant both but no single role grants both). The roles and team services check
them when roles are assigned or a role is edited and return 422 ROLE_COMBINATION_NOT_ALLOWED; `membership_roles` has no
database rule for this because the policy is configurable. Jobs: `jobs.minPanelCountWarning` (nullable; no warning
until the client agrees a minimum, BRD p3-04) and `jobs.externalStatusOptions` (external registry status codes).
Credential documents uploaded before the credential exists (C25 `/files/uploads`) use `upload_sessions` with purpose
`credential`; `result_id` points at the credential once it is created.

## Wave 3b data (evidence, review, signatures, documents, estimates, field)

Storage and uploads: `src/core/storage/README.md` (`StorageService` direct uploads, `UploadSessionsService`).

Settings added (values marked "proposed" until the client confirms them in the release readiness register):

| Key | Default | Use |
|---|---|---|
| `uploads.singlePartMaxBytes` | 16,777,216 (proposed) | Single signed PUT up to this size, multipart above |
| `uploads.urlTtlMinutes` | 15 (proposed) | Lifetime of a signed upload URL (single PUT or part) |
| `uploads.evidenceMaxBytes` | 26,214,400 (proposed) | Largest evidence original |
| `uploads.evidenceAllowedMimeTypes` | image/jpeg, image/heic, image/heif, image/png (proposed) | Evidence types; bytes must match (magic numbers) |
| `evidence.recoveryGrantHours` | 24 (proposed) | Recovery grant lifetime |
| `review.correctionReasonCodes` | missing_serial … other (proposed, awaiting compliance approval) | C15 correction reasons (`review_issues.reason_code`), versioned through the settings audit trail |
| `signing.orderExceptionReasonCodes` | null (not configured) | Approved customer-first signing reasons; until set, exceptions cannot be requested |

Existing settings that wave 3b reads: `field.siteRadiusM` (distance threshold), `field.accuracyLimitM` (GPS accuracy
limit), `field.maxFixAgeSeconds`, `field.clockDriftToleranceSeconds`, `field.distanceMismatchMetres`,
`uploads.partSizeBytes`, `uploads.sessionTtlHours`, `evidence.previewUrlTtlSeconds`, `evidence.exportTtlHours`,
`review.correctionDefaultDueHours`, `signing.linkTtlHours` / `linkTtlOptionsHours` / `linkTtlMaxHours`,
`signing.otpTtlMinutes`, `signing.otpMaxAttempts`, `signing.otpMaxSends`, `signing.handoverMinutes`,
`documents.maxSizeMb`, `documents.allowedMimeTypes`, `documents.downloadUrlMinutes`, `storage.signedUrlMinutes`.

Permissions added: `compliance.assess` (accept records / mark eligibility unresolved on a compliance hold, BRD p9-32)
and `evidence.recover` (issue recovery grants, BRD p8-39); both company scope, sensitive, granted to Company Admin
only by default. Location reads of professional signature fixes log subject type `signature` in
`location_access_log`. Field time entries are not a separate table: `/field/time` is a server-time probe and visits
use `field_check_ins`.

## Wave 3c data (billing, job report and export, company reports, dashboard)

PDF rendering: `backend/src/core/pdf/README.md` (`PdfService`, deterministic pdfkit output written through
`StorageService`).

Schema additions (folded into `0000_init_schema.sql`; guards in `0001_security_policies.sql`):

| Table | Addition | Rule |
|---|---|---|
| billing_events | `credit_units`, `credit_value_cents` (BRD p12-20 delta credit) | `billing_events_credit_ck`: non-negative, only on `kind = 'delta'`, never with a charge (`total_units` 0), value only with units |
| billing_events | `agreed_at`, `agreed_by` (company agreement to a delta credit) | `billing_events_agreed_ck`: set together; a delta credit settles (paid/covered/refunded) only after agreement. `billing_events_guard`: once agreed, agreement and credit amounts are frozen |
| invoices | `issuer_phone`, `issuer_footer` (BRD p18-30, from `billing.invoiceIssuer`) | `invoices_issuer_ck`: an invoice is issued only with issuer name, 11-digit ABN and address. Existing `invoices_immutable` freezes content; tax comes from `tax_policy` / `tax_rate_bp` snapshots |
| invoices | index `invoices_company_status_idx (company_id, status, issued_on)` | C35 invoice list and filters |
| report_exports | `manifest_sha256` (SHA-256 of the canonical manifest of frozen inputs) | `report_exports_hash_ck` checks both hashes; `report_exports_manifest_ck`: a ready evidence pack has one |
| report_exports | `report_exports_guard` trigger (BEFORE UPDATE OR DELETE) | Identity columns immutable; evidence packs never deleted (draft previews may be purged); once ready the file, hashes, cover and contents are frozen and status only moves ready → superseded; superseded is final except `superseded_by_report_id` set once; download counters only grow (T11: superseded packs stay downloadable) |
| jobs | index `jobs_company_status_installation_idx (company_id, status, installation_date)` | C01 dashboard and C46–C49 report ranges |

Not added (already present): `billing_events` fee basis (`plan_version_id`, units by type, `prior_paid_units`),
`fee_quotes` (rate version and tax snapshot), `credit_purchases`, `invoice_lines`, report download audit in
`file_access_log`, `data_exports` for CSV exports, `pilot_measure_baselines`. Saved report definitions are kept in the
browser (company-admin-3), so no table. Pricing tiers (BRD p12-30) are undecided and not modelled.

Settings added (proposed until confirmed in the release readiness register):

| Key | Default | Use |
|---|---|---|
| `reports.generationMaxAttempts` | 3 (proposed) | Automatic attempts before an evidence pack is marked failed |
| `dashboard.maxRangeDays` | 366 (proposed) | Longest custom range for dashboard and report KPIs |
| `billing.invoiceDownloadUrlMinutes` | 5 (proposed) | Lifetime of a signed invoice PDF link |

Existing settings that wave 3c reads: `billing.taxPolicy`, `billing.taxPolicyEffectiveFrom`, `billing.taxRateBp`
(null: not configured, so no tax line is invented), `billing.invoiceIssuer` (null: invoices cannot be issued until
the issuer name, ABN and address are set), `billing.quoteValidityMinutes`, `billing.providerSessionMinutes`,
`billing.pendingWarningMinutes`, `billing.paymentLookupCooldownSeconds`, `billing.feePreviewSample`,
`billing.includedUnitsAllocation`, `billing.creditsAllocation`, `billing.creditPurchaseLimits`,
`billing.minimumChargeCents`, `billing.creditPurchaseRefundPolicy`, `billing.receiptResendPerHour`,
`billing.ledgerExportMaxRows`, `reports.downloadUrlMinutes`, `reports.operationsMaxRangeDays`, `exports.csvMaxRows`,
`exports.ttlHours`.

Permissions: none added. Wave 3c uses the existing `dashboard.read`, `billing.read`, `billing.checkout`,
`billing.invoices`, `billing.credits`, `reports.generate`, `reports.download`, `operations.read` and
`operations.export` (checkout, credit purchase and report generation are blocked in restricted mode).

## Foreign keys declared in SQL

Six foreign keys cross schema-module import cycles and are declared in `0001_security_policies.sql` instead of
Drizzle: `support_grants.job_id → jobs`, `jobs.current_estimate_id → stc_estimates`, `model_requests.job_id → jobs`,
`reconciliation_runs.job_run_id → job_runs`, `signatures.privacy_notice_id → terms_documents`
(`signatures_privacy_notice_fk`), and `job_tasks (current_attempt_id, id) → task_attempts (id, job_task_id)`
(deferrable). The RLS coverage test asserts
they exist.
