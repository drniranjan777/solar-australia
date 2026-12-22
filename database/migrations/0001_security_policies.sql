-- Row-level security and integrity safeguards (BRD p4-p5, p9-p15).
--
-- The API sets app.company_id / app.user_id / app.is_platform per transaction and
-- runs as role solara_app (backend/src/database/db.service.ts). RLS is the second
-- isolation layer behind service-level tenant scoping; unset settings fail closed.
--
-- Every table in schema public is assigned one RLS category below (the e2e test
-- test/database-rls-coverage.e2e-spec.ts fails when a table is left out):
--   tenant          NOT NULL company_id; platform scope sees every tenant     apply_tenant_rls()
--   tenant private  customer PII and customer evidence: the tenant and system  apply_private_tenant_rls()
--                   scope (workers) only; platform users reach it through an
--                   approved support grant, which runs in tenant scope (BRD p4, p5; T04)
--   tenant read     settlement records the tenant reads but only platform or   apply_tenant_read_rls()
--                   system scope writes (refunds, adjustments, invoices)
--   nullable tenant company_id NULL = platform-wide row, platform scope only  apply_nullable_tenant_rls()
--   platform only   platform scope only                                       apply_platform_only_rls()
--   master data     readable by every session, written in platform scope      apply_master_read_rls()
--   special         hand-written policies (companies, users, roles, role_permissions, user-scoped
--                   MFA tables, sessions, notifications, outbox_events, support_grants, model_requests)
-- Every table has RLS; reference_counters is platform-only and tenants increment it through the
-- SECURITY DEFINER function next_reference().
--
-- Column-level tenant guards sit behind the policies where a tenant may write some columns of a row
-- but not others (users, memberships, auth_tokens, companies, support_grants, commercial tables).
-- Foreign keys bypass RLS, so same_company_guard() triggers (generated at the end of this file for
-- every single-column FK between two tenant tables) keep references inside one company.
--
-- Error codes: P0001 (append-only / immutable) -> 409 IMMUTABLE, 23P01 (overlap) -> 409 OVERLAP,
-- 42501 (scope guard) -> 403, 23514 (check) -> 422, 23503 (reference) -> 409 REFERENCE_CONFLICT.

-- ============================================================================ session helpers
CREATE OR REPLACE FUNCTION app_company_id() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.company_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_is_platform() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('app.is_platform', true), ''), 'off') = 'on' $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
-- System scope (workers, auth bootstrap, migrations, seeds): platform scope without a signed-in user.
CREATE OR REPLACE FUNCTION app_is_system() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT app_is_platform() AND app_user_id() IS NULL $$;
--> statement-breakpoint

-- ============================================================================ trigger functions
CREATE OR REPLACE FUNCTION reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % is not permitted', TG_TABLE_NAME, TG_OP USING ERRCODE = 'P0001';
END $$;
--> statement-breakpoint
-- Immutable row except the columns named in the trigger arguments; DELETE is rejected.
CREATE OR REPLACE FUNCTION reject_changes_except() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% records cannot be deleted', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - TG_ARGV) IS DISTINCT FROM (to_jsonb(OLD) - TG_ARGV) THEN
    RAISE EXCEPTION '% records are immutable; only % may change', TG_TABLE_NAME, array_to_string(TG_ARGV, ', ') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- The columns named in the trigger arguments never change; DELETE is rejected.
CREATE OR REPLACE FUNCTION reject_changes_to() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  n jsonb;
  o jsonb;
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% records cannot be deleted', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  n := to_jsonb(NEW);
  o := to_jsonb(OLD);
  FOREACH c IN ARRAY TG_ARGV LOOP
    IF NOT (n ? c) THEN
      RAISE EXCEPTION 'reject_changes_to: %.% does not exist', TG_TABLE_NAME, c;
    END IF;
    IF n -> c IS DISTINCT FROM o -> c THEN
      RAISE EXCEPTION '%.% cannot be changed', TG_TABLE_NAME, c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Rows never move between tenants.
CREATE OR REPLACE FUNCTION company_id_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION '% rows cannot move to another company', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Platform-only records that may start without a tenant (an unmatched provider event, a reconciliation item)
-- gain their company once, when staff match them; after that the company never changes.
CREATE OR REPLACE FUNCTION company_id_set_once() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.company_id IS NOT NULL AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION '% rows cannot move to another company', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- ============================================================================ RLS helpers (reusable by later migrations)
CREATE OR REPLACE FUNCTION enable_forced_rls(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', p_table);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION add_company_immutable_trigger(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_name text := (SELECT relname FROM pg_class WHERE oid = p_table);
BEGIN
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OF company_id ON %s FOR EACH ROW EXECUTE FUNCTION company_id_immutable()', v_name || '_company_immutable', p_table);
END $$;
--> statement-breakpoint
-- NOT NULL company_id: the tenant sees and writes its own rows; platform scope sees all.
CREATE OR REPLACE FUNCTION apply_tenant_rls(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM enable_forced_rls(p_table);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s USING (app_is_platform() OR company_id = app_company_id()) WITH CHECK (app_is_platform() OR company_id = app_company_id())',
    p_table);
  PERFORM add_company_immutable_trigger(p_table);
END $$;
--> statement-breakpoint
-- Customer PII: only the tenant and system scope (workers); platform users reach it through an
-- approved support grant, which runs in tenant scope (BRD p5, p14).
CREATE OR REPLACE FUNCTION apply_private_tenant_rls(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM enable_forced_rls(p_table);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s USING (app_is_system() OR company_id = app_company_id()) WITH CHECK (app_is_system() OR company_id = app_company_id())',
    p_table);
  PERFORM add_company_immutable_trigger(p_table);
END $$;
--> statement-breakpoint
-- Nullable company_id: NULL rows are platform-wide (platform scope only). With p_owner_column the
-- owning user also reads their own rows in any scope, and may create platform-wide rows for themselves.
CREATE OR REPLACE FUNCTION apply_nullable_tenant_rls(p_table regclass, p_owner_column text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM enable_forced_rls(p_table);
  IF p_owner_column IS NULL THEN
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %s USING (app_is_platform() OR company_id = app_company_id()) WITH CHECK (app_is_platform() OR company_id = app_company_id())',
      p_table);
  ELSE
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %1$s USING (app_is_platform() OR company_id = app_company_id() OR %2$I = app_user_id()) '
      'WITH CHECK (app_is_platform() OR company_id = app_company_id() OR (company_id IS NULL AND %2$I = app_user_id()))',
      p_table, p_owner_column);
  END IF;
  PERFORM add_company_immutable_trigger(p_table);
END $$;
--> statement-breakpoint
-- Settlement records: the tenant reads its rows; only platform or system scope writes them.
CREATE OR REPLACE FUNCTION apply_tenant_read_rls(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM enable_forced_rls(p_table);
  EXECUTE format('CREATE POLICY tenant_read ON %s FOR SELECT USING (app_is_platform() OR company_id = app_company_id())', p_table);
  EXECUTE format('CREATE POLICY platform_insert ON %s FOR INSERT WITH CHECK (app_is_platform())', p_table);
  EXECUTE format('CREATE POLICY platform_update ON %s FOR UPDATE USING (app_is_platform()) WITH CHECK (app_is_platform())', p_table);
  EXECUTE format('CREATE POLICY platform_delete ON %s FOR DELETE USING (app_is_platform())', p_table);
  PERFORM add_company_immutable_trigger(p_table);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION apply_platform_only_rls(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM enable_forced_rls(p_table);
  EXECUTE format('CREATE POLICY platform_only ON %s USING (app_is_platform()) WITH CHECK (app_is_platform())', p_table);
END $$;
--> statement-breakpoint
-- Platform master data: every session reads the rows p_read allows (default all), platform scope writes.
CREATE OR REPLACE FUNCTION apply_master_read_rls(p_table regclass, p_read text DEFAULT 'true') RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM enable_forced_rls(p_table);
  EXECUTE format('CREATE POLICY master_read ON %s FOR SELECT USING (%s)', p_table, p_read);
  EXECUTE format('CREATE POLICY master_insert ON %s FOR INSERT WITH CHECK (app_is_platform())', p_table);
  EXECUTE format('CREATE POLICY master_update ON %s FOR UPDATE USING (app_is_platform()) WITH CHECK (app_is_platform())', p_table);
  EXECUTE format('CREATE POLICY master_delete ON %s FOR DELETE USING (app_is_platform())', p_table);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION apply_append_only(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_name text := (SELECT relname FROM pg_class WHERE oid = p_table);
BEGIN
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION reject_mutation()', v_name || '_append_only', p_table);
END $$;
--> statement-breakpoint
-- Financial and audit history is retained: rows change state, never disappear (BRD p12, p15).
CREATE OR REPLACE FUNCTION apply_no_delete(p_table regclass) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_name text := (SELECT relname FROM pg_class WHERE oid = p_table);
BEGIN
  EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %s FOR EACH ROW EXECUTE FUNCTION reject_mutation()', v_name || '_no_delete', p_table);
END $$;
--> statement-breakpoint

-- ============================================================================ RLS by category
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    -- identity
    'company_partners', 'consent_records', 'credentials', 'devices', 'memberships', 'membership_roles', 'support_access_events',
    -- commercial (column-level tenant guards below)
    'billing_events', 'company_credit_balances', 'company_subscriptions', 'credit_ledger_entries', 'credit_purchases',
    'credit_reservations', 'fee_quotes', 'payments',
    -- work
    'field_submissions', 'job_assignment_groups', 'job_duplicate_warnings', 'job_equipment', 'job_external_status_events', 'job_material_changes',
    'job_number_sequences', 'job_package_downloads', 'job_reassignment_items', 'job_reassignments', 'job_state_history', 'job_task_slots',
    'job_tasks', 'job_team', 'job_template_migrations', 'job_visit_members', 'job_visits', 'jobs',
    -- evidence (review workflow state without customer content; recovery grants name a member and a device only)
    'review_bulk_decisions', 'review_queue_items', 'evidence_recovery_grants',
    -- outputs (figures and rule references only)
    'stc_estimate_components', 'stc_estimates',
    -- platform
    'notification_policies',
    -- Reminders already sent (subject ids and staff recipients only)
    'reminder_dispatches',
    -- BRD p14: every read of location data (append-only below); the tenant sees its own log (C30), platform scope all (S18).
    'location_access_log'
  ] LOOP
    PERFORM apply_tenant_rls(t::regclass);
  END LOOP;

  -- Customer PII and customer evidence (BRD p4 "No routine access to customer evidence. Use a separate,
  -- approved support grant"; S01-S25 tenant boundary: no customer names, addresses, photos, serials or
  -- signatures on platform pages; T04 unauthorised support access is denied).
  FOREACH t IN ARRAY ARRAY[
    'customers', 'sites', 'site_pin_history', 'field_check_ins', 'site_review_requests',
    'task_attempts', 'task_attempt_items', 'upload_sessions', 'upload_session_parts', 'evidence_assets', 'capture_events', 'serial_records',
    'review_issues', 'review_decisions', 'evidence_exports', 'evidence_export_items',
    'job_declarations', 'signature_requests', 'signing_tokens', 'signatures', 'job_documents', 'report_exports',
    -- BRD p10-13: customer-first signing exceptions belong with the customer's signature request.
    'signature_order_exceptions',
    -- BRD p14: personal-data requests, legal holds and disclosures name customers; scan records name their files.
    'privacy_requests', 'privacy_request_events', 'legal_holds', 'lawful_access_log', 'file_scans', 'quarantined_files'
  ] LOOP
    PERFORM apply_private_tenant_rls(t::regclass);
  END LOOP;

  -- Refunds, credit adjustments and invoices are decided and issued by the platform or by system
  -- workers (payment webhooks, the invoice.issue outbox handler); the company reads them (C21, C23, C35).
  -- Pilot measure baselines (BRD p2) are recorded and approved by platform staff; a company reads its own
  -- baselines (C27), platform-wide baselines (company_id NULL) stay in platform scope.
  FOREACH t IN ARRAY ARRAY['credit_adjustments', 'refunds', 'invoices', 'invoice_lines', 'pilot_measure_baselines'] LOOP
    PERFORM apply_tenant_read_rls(t::regclass);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['signing_renewal_requests', 'audit_logs', 'file_access_log', 'message_deliveries', 'data_exports'] LOOP
    PERFORM apply_nullable_tenant_rls(t::regclass);
  END LOOP;
  PERFORM apply_nullable_tenant_rls('auth_tokens'::regclass, 'user_id');
  -- Terms of use acceptances (BRD p2): a user records and reads their own acceptances in any scope (platform
  -- staff accept with company_id NULL); a company reads the acceptances recorded in its scope.
  PERFORM apply_nullable_tenant_rls('terms_acceptances'::regclass, 'user_id');

  FOREACH t IN ARRAY ARRAY[
    'auth_throttles', 'session_refresh_rotations', 'platform_memberships', 'integration_settings', 'reconciliation_runs', 'payment_webhook_events', 'reconciliation_items',
    'catalogue_imports', 'catalogue_import_rows', 'catalogue_import_changes', 'catalogue_state', 'product_verifications',
    'stc_rule_test_cases', 'stc_rule_test_runs', 'master_approvals', 'job_runs', 'integration_health_checks',
    -- Release readiness register (BRD p2, p18): platform governance records.
    'release_readiness_items', 'release_readiness_decisions',
    -- S23: the internal note on status changes never reaches tenant scope.
    'company_status_history',
    -- Tenants increment counters only through next_reference().
    'reference_counters'
  ] LOOP
    PERFORM apply_platform_only_rls(t::regclass);
  END LOOP;
  PERFORM add_company_immutable_trigger('company_status_history'::regclass);
  -- Unmatched provider events and reconciliation items record their company once matched (S16), then it is fixed.
  CREATE TRIGGER payment_webhook_events_company_immutable BEFORE UPDATE OF company_id ON payment_webhook_events
    FOR EACH ROW EXECUTE FUNCTION company_id_set_once();
  CREATE TRIGGER reconciliation_items_company_immutable BEFORE UPDATE OF company_id ON reconciliation_items
    FOR EACH ROW EXECUTE FUNCTION company_id_set_once();

  FOREACH t IN ARRAY ARRAY[
    'feature_flags', 'plans', 'task_templates', 'task_library_items', 'stc_rule_sets', 'stc_reference_sources', 'platform_settings',
    'job_types', 'notification_rules', 'message_templates'
  ] LOOP
    PERFORM apply_master_read_rls(t::regclass);
  END LOOP;
END $$;
--> statement-breakpoint
-- Master data whose drafts stay inside the platform team (tenants read only what is in force or history).
SELECT apply_master_read_rls('plan_versions', $$app_is_platform() OR status IN ('scheduled', 'active', 'archived')$$);
--> statement-breakpoint
SELECT apply_master_read_rls('products', $$app_is_platform() OR status <> 'draft'$$);
--> statement-breakpoint
SELECT apply_master_read_rls('product_versions', $$app_is_platform() OR status <> 'draft'$$);
--> statement-breakpoint
SELECT apply_master_read_rls('template_versions', $$app_is_platform() OR status IN ('scheduled', 'published', 'superseded', 'archived')$$);
--> statement-breakpoint
SELECT apply_master_read_rls('task_definitions',
  $$app_is_platform() OR EXISTS (SELECT 1 FROM template_versions tv WHERE tv.id = template_version_id AND tv.status IN ('scheduled', 'published', 'superseded', 'archived'))$$);
--> statement-breakpoint
SELECT apply_master_read_rls('task_dependencies',
  $$app_is_platform() OR EXISTS (SELECT 1 FROM template_versions tv WHERE tv.id = template_version_id AND tv.status IN ('scheduled', 'published', 'superseded', 'archived'))$$);
--> statement-breakpoint
SELECT apply_master_read_rls('task_assignment_groups',
  $$app_is_platform() OR EXISTS (SELECT 1 FROM template_versions tv WHERE tv.id = template_version_id AND tv.status IN ('scheduled', 'published', 'superseded', 'archived'))$$);
--> statement-breakpoint
SELECT apply_master_read_rls('declaration_templates', $$app_is_platform() OR status IN ('published', 'superseded', 'retired')$$);
--> statement-breakpoint
-- T09: estimates keep reading superseded and retired rule versions.
SELECT apply_master_read_rls('stc_rule_versions', $$app_is_platform() OR status IN ('published', 'superseded', 'retired')$$);
--> statement-breakpoint
-- Idempotency-Key records (CONVENTIONS section 2.1): nullable tenant. Company, field and signing requests
-- write their tenant's rows; platform sessions write platform-wide rows (company_id NULL); the hourly
-- purge runs in system scope. The service also scopes every lookup to the actor ("user:..:company:.."
-- or "signing:<token id>"), so one user's keys are never replayed to another.
SELECT apply_nullable_tenant_rls('idempotency_keys');
--> statement-breakpoint
SELECT apply_master_read_rls('message_template_versions', $$app_is_platform() OR status <> 'draft'$$);
--> statement-breakpoint
-- Terms of use (BRD p2): every session reads the versions users accept or accepted; drafts stay in platform scope.
SELECT apply_master_read_rls('terms_documents', $$app_is_platform() OR status IN ('published', 'superseded', 'retired')$$);
--> statement-breakpoint
-- Product data source licences (BRD p17): company-side checks see whether an active licence enables real
-- product selection; pending and revoked licences stay in platform scope.
SELECT apply_master_read_rls('product_data_licences', $$app_is_platform() OR status = 'active'$$);
--> statement-breakpoint

-- ============================================================================ special policies
-- companies: a tenant reads and edits only its own row (profile columns, see companies_tenant_guard);
-- companies are created and removed in platform scope.
SELECT enable_forced_rls('companies');
--> statement-breakpoint
CREATE POLICY tenant_read ON companies FOR SELECT USING (app_is_platform() OR id = app_company_id());
--> statement-breakpoint
CREATE POLICY tenant_update ON companies FOR UPDATE
  USING (app_is_platform() OR id = app_company_id())
  WITH CHECK (app_is_platform() OR id = app_company_id());
--> statement-breakpoint
CREATE POLICY platform_insert ON companies FOR INSERT WITH CHECK (app_is_platform());
--> statement-breakpoint
CREATE POLICY platform_delete ON companies FOR DELETE USING (app_is_platform());
--> statement-breakpoint

-- users: global identities (one person can belong to several companies), so tenant visibility follows
-- memberships: a tenant sees its own members, the signed-in user, and platform staff who requested
-- support access to it.
SELECT enable_forced_rls('users');
--> statement-breakpoint
CREATE POLICY users_read ON users FOR SELECT USING (
  app_is_platform()
  OR id = app_user_id()
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.company_id = app_company_id())
  OR EXISTS (SELECT 1 FROM support_grants g WHERE g.requested_by = users.id AND g.company_id = app_company_id())
);
--> statement-breakpoint
-- A tenant may create the identity for a new invitee (insert without RETURNING, then insert the
-- membership); existing identities are linked by id instead. users_tenant_guard limits what it may set.
CREATE POLICY users_insert ON users FOR INSERT WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY users_update ON users FOR UPDATE
  USING (
    app_is_platform()
    OR id = app_user_id()
    OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.company_id = app_company_id())
  )
  WITH CHECK (
    app_is_platform()
    OR id = app_user_id()
    OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.company_id = app_company_id())
  );
--> statement-breakpoint
CREATE POLICY users_delete ON users FOR DELETE USING (app_is_platform());
--> statement-breakpoint
-- Users are global identities: one person may belong to several companies and hold a platform
-- membership, so a company may manage the security of an identity only when it is the person's only
-- affiliation. Read in platform scope so other companies' memberships count (only a boolean leaves).
CREATE OR REPLACE FUNCTION tenant_may_manage_identity(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_platform = 'on'
AS $$
  SELECT app_company_id() IS NOT NULL
    AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = p_user_id AND m.company_id = app_company_id() AND m.status <> 'removed')
    AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = p_user_id AND m.company_id <> app_company_id() AND m.status <> 'removed')
    AND NOT EXISTS (SELECT 1 FROM platform_memberships p WHERE p.user_id = p_user_id)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION user_has_platform_membership(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_platform = 'on'
AS $$ SELECT EXISTS (SELECT 1 FROM platform_memberships p WHERE p.user_id = p_user_id) $$;
--> statement-breakpoint
-- Outside platform scope (users_update admits the tenants a person belongs to):
--  - a new identity is an invitee without credentials;
--  - the signed-in user edits their own identity but not its status;
--  - for other people a company edits only profile columns; for a person who belongs to it alone it may
--    also correct an invitee's email or mobile and unlock a locked identity. Passwords, status, recovery
--    and verification fields change only through the person's own flows or the platform.
CREATE OR REPLACE FUNCTION users_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['first_name', 'last_name', 'avatar_key', 'avatar_sha256', 'updated_at', 'row_version'];
BEGIN
  IF app_is_platform() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'invited' OR NEW.password_hash IS NOT NULL OR NEW.activated_at IS NOT NULL OR NEW.email_verified_at IS NOT NULL
       OR NEW.mobile_verified_at IS NOT NULL OR NEW.recovery_email IS NOT NULL THEN
      RAISE EXCEPTION 'A company can only create an invited identity without credentials' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id = app_user_id() THEN
    IF (NEW.status, NEW.disabled_at, NEW.disabled_by, NEW.disabled_reason) IS DISTINCT FROM (OLD.status, OLD.disabled_at, OLD.disabled_by, OLD.disabled_reason) THEN
      RAISE EXCEPTION 'A person cannot change the status of their own identity' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF tenant_may_manage_identity(OLD.id) THEN
    IF OLD.status = 'invited' THEN
      v_allowed := v_allowed || ARRAY['email', 'mobile'];
    END IF;
    IF OLD.status = 'locked' AND NEW.status = 'active' THEN
      v_allowed := v_allowed || ARRAY['status'];
    END IF;
    IF NEW.failed_login_count = 0 AND NEW.locked_until IS NULL THEN
      v_allowed := v_allowed || ARRAY['failed_login_count', 'locked_until'];
    END IF;
  END IF;
  IF (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) THEN
    RAISE EXCEPTION 'A company can only change the profile of this identity' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER users_tenant_guard BEFORE INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION users_tenant_guard();
--> statement-breakpoint
-- Invitations must know whether an email or mobile already has an identity without exposing other
-- tenants' user rows: only the id is returned. Knowing an id grants nothing: membership inserts are
-- invitations only (memberships_tenant_guard) and identity writes are column-guarded (users_tenant_guard).
CREATE OR REPLACE FUNCTION find_user_id_by_email(p_email text) RETURNS uuid
LANGUAGE sql STABLE
SET app.is_platform = 'on'
AS $$ SELECT id FROM users WHERE lower(email) = lower(trim(p_email)) LIMIT 1 $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION find_user_id_by_mobile(p_mobile text) RETURNS uuid
LANGUAGE sql STABLE
SET app.is_platform = 'on'
AS $$ SELECT id FROM users WHERE mobile = trim(p_mobile) LIMIT 1 $$;
--> statement-breakpoint

-- MFA factors and secrets: only the user and platform scope. A company administrator resets a lost
-- factor through reset_member_mfa(), never by reading or writing the rows.
SELECT enable_forced_rls('mfa_enrolments');
--> statement-breakpoint
CREATE POLICY user_scope ON mfa_enrolments
  USING (app_is_platform() OR user_id = app_user_id())
  WITH CHECK (app_is_platform() OR user_id = app_user_id());
--> statement-breakpoint
SELECT enable_forced_rls('mfa_recovery_codes');
--> statement-breakpoint
CREATE POLICY user_scope ON mfa_recovery_codes
  USING (app_is_platform() OR user_id = app_user_id())
  WITH CHECK (app_is_platform() OR user_id = app_user_id());
--> statement-breakpoint
-- C25/C37 "Reset authenticator": retires the member's factors and revokes unused recovery codes. Only
-- for a person who belongs to the calling company alone (tenant_may_manage_identity); returns the
-- number of factors retired. The enrolment link is then an auth_tokens row of purpose mfa_enrolment.
CREATE OR REPLACE FUNCTION reset_member_mfa(p_user_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET app.is_platform = 'on' AS $$
DECLARE
  v_count integer;
BEGIN
  IF NOT tenant_may_manage_identity(p_user_id) THEN
    RAISE EXCEPTION 'Two-step verification can be reset only for a person who belongs to this company alone' USING ERRCODE = '42501';
  END IF;
  UPDATE mfa_enrolments SET status = 'retired', retired_at = now(), retired_by = app_user_id(), retired_reason = 'admin_reset', updated_at = now()
  WHERE user_id = p_user_id AND status IN ('active', 'pending');
  GET DIAGNOSTICS v_count = ROW_COUNT;
  UPDATE mfa_recovery_codes SET revoked_at = now() WHERE user_id = p_user_id AND used_at IS NULL AND revoked_at IS NULL;
  RETURN v_count;
END $$;
--> statement-breakpoint

-- sessions: company admins see their company's sessions; every user lists and revokes their own
-- sessions on every surface and company (GET /auth/sessions).
SELECT enable_forced_rls('sessions');
--> statement-breakpoint
CREATE POLICY tenant_isolation ON sessions
  USING (app_is_platform() OR company_id = app_company_id() OR user_id = app_user_id())
  WITH CHECK (app_is_platform() OR company_id = app_company_id() OR user_id = app_user_id());
--> statement-breakpoint
SELECT add_company_immutable_trigger('sessions');
--> statement-breakpoint

-- roles: system roles (company_id NULL, scope company) are readable by every tenant; tenants manage
-- only their own custom company roles; platform roles stay in platform scope.
SELECT enable_forced_rls('roles');
--> statement-breakpoint
CREATE POLICY roles_read ON roles FOR SELECT
  USING (app_is_platform() OR company_id = app_company_id() OR (company_id IS NULL AND scope = 'company'));
--> statement-breakpoint
CREATE POLICY roles_insert ON roles FOR INSERT
  WITH CHECK (app_is_platform() OR (company_id = app_company_id() AND kind = 'custom' AND scope = 'company'));
--> statement-breakpoint
CREATE POLICY roles_update ON roles FOR UPDATE
  USING (app_is_platform() OR (company_id = app_company_id() AND kind = 'custom'))
  WITH CHECK (app_is_platform() OR (company_id = app_company_id() AND kind = 'custom' AND scope = 'company'));
--> statement-breakpoint
CREATE POLICY roles_delete ON roles FOR DELETE USING (app_is_platform() OR (company_id = app_company_id() AND kind = 'custom'));
--> statement-breakpoint
SELECT add_company_immutable_trigger('roles');
--> statement-breakpoint
SELECT enable_forced_rls('role_permissions');
--> statement-breakpoint
CREATE POLICY role_permissions_read ON role_permissions FOR SELECT
  USING (app_is_platform() OR EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND (r.company_id = app_company_id() OR (r.company_id IS NULL AND r.scope = 'company'))));
--> statement-breakpoint
CREATE POLICY role_permissions_write ON role_permissions FOR ALL
  USING (app_is_platform() OR EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND r.company_id = app_company_id() AND r.kind = 'custom'))
  WITH CHECK (app_is_platform() OR EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND r.company_id = app_company_id() AND r.kind = 'custom'));
--> statement-breakpoint

-- notifications are personal: a member reads and acknowledges only their own; fan-out to other
-- members of the tenant may insert; platform inbox rows (company_id NULL) stay in platform scope.
SELECT enable_forced_rls('notifications');
--> statement-breakpoint
CREATE POLICY notifications_read ON notifications FOR SELECT
  USING (app_is_platform() OR (company_id = app_company_id() AND user_id = app_user_id()));
--> statement-breakpoint
CREATE POLICY notifications_update ON notifications FOR UPDATE
  USING (app_is_platform() OR (company_id = app_company_id() AND user_id = app_user_id()))
  WITH CHECK (app_is_platform() OR (company_id = app_company_id() AND user_id = app_user_id()));
--> statement-breakpoint
CREATE POLICY notifications_insert ON notifications FOR INSERT WITH CHECK (
  app_is_platform()
  OR (company_id = app_company_id()
      AND EXISTS (SELECT 1 FROM memberships m WHERE m.company_id = notifications.company_id AND m.user_id = notifications.user_id AND m.status <> 'removed'))
);
--> statement-breakpoint
CREATE POLICY notifications_delete ON notifications FOR DELETE USING (app_is_platform());
--> statement-breakpoint
SELECT add_company_immutable_trigger('notifications');
--> statement-breakpoint

-- outbox_events: a tenant enqueues work for its own company only (platform-wide events, company_id
-- NULL, are enqueued in platform or system scope); only platform/system scope (the processor) reads,
-- claims and completes events.
SELECT enable_forced_rls('outbox_events');
--> statement-breakpoint
CREATE POLICY outbox_read ON outbox_events FOR SELECT USING (app_is_platform());
--> statement-breakpoint
CREATE POLICY outbox_write ON outbox_events FOR INSERT
  WITH CHECK (app_is_platform() OR company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY outbox_update ON outbox_events FOR UPDATE USING (app_is_platform()) WITH CHECK (app_is_platform());
--> statement-breakpoint
CREATE POLICY outbox_delete ON outbox_events FOR DELETE USING (app_is_platform());
--> statement-breakpoint
SELECT add_company_immutable_trigger('outbox_events');
--> statement-breakpoint

-- support_grants: requested and ended by the platform; the company reads its requests and grants,
-- declines or revokes them (support_grants_tenant_guard limits which columns it may change).
SELECT enable_forced_rls('support_grants');
--> statement-breakpoint
CREATE POLICY tenant_read ON support_grants FOR SELECT USING (app_is_platform() OR company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY tenant_update ON support_grants FOR UPDATE
  USING (app_is_platform() OR company_id = app_company_id())
  WITH CHECK (app_is_platform() OR company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY platform_insert ON support_grants FOR INSERT WITH CHECK (app_is_platform());
--> statement-breakpoint
CREATE POLICY platform_delete ON support_grants FOR DELETE USING (app_is_platform());
--> statement-breakpoint
SELECT add_company_immutable_trigger('support_grants');
--> statement-breakpoint

-- model_requests: a company sends and reads its own requests; only the platform reviews and resolves
-- them (UI-CA-05), so a tenant cannot mark its own request "added".
SELECT enable_forced_rls('model_requests');
--> statement-breakpoint
CREATE POLICY tenant_read ON model_requests FOR SELECT USING (app_is_platform() OR company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY tenant_insert ON model_requests FOR INSERT WITH CHECK (app_is_platform() OR company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY platform_update ON model_requests FOR UPDATE USING (app_is_platform()) WITH CHECK (app_is_platform());
--> statement-breakpoint
CREATE POLICY platform_delete ON model_requests FOR DELETE USING (app_is_platform());
--> statement-breakpoint
SELECT add_company_immutable_trigger('model_requests');
--> statement-breakpoint

-- ============================================================================ append-only and no-delete tables
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'credit_ledger_entries', 'audit_logs', 'review_decisions', 'job_state_history', 'site_pin_history', 'company_status_history',
    'consent_records', 'support_access_events', 'invoice_lines', 'product_verifications', 'master_approvals', 'job_material_changes',
    'job_reassignments', 'job_reassignment_items', 'site_review_requests', 'job_package_downloads', 'task_attempt_items', 'capture_events',
    'review_bulk_decisions', 'evidence_export_items', 'signing_renewal_requests', 'stc_estimate_components', 'file_access_log',
    'location_access_log', 'release_readiness_decisions', 'terms_acceptances', 'job_external_status_events',
    'privacy_request_events', 'lawful_access_log', 'reminder_dispatches', 'file_scans'
  ] LOOP
    PERFORM apply_append_only(t::regclass);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['billing_events', 'credit_reservations', 'credit_purchases', 'credit_adjustments', 'refunds', 'reconciliation_items',
    'release_readiness_items', 'pilot_measure_baselines', 'privacy_requests'] LOOP
    PERFORM apply_no_delete(t::regclass);
  END LOOP;
END $$;
--> statement-breakpoint
-- Test runs are recorded once complete; a deleted draft rule version may still cascade its runs.
CREATE TRIGGER stc_rule_test_runs_append_only BEFORE UPDATE ON stc_rule_test_runs FOR EACH ROW EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
-- Check-ins are append-only except linking the site review request raised from a rejected check-in
-- (the request references the check-in, so the link is written once afterwards). The stored generated
-- column "accepted" is not yet computed in a BEFORE trigger's NEW row, so it is left out of the comparison
-- (it derives from status, which is compared).
CREATE OR REPLACE FUNCTION field_check_in_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'field_check_ins is append-only; DELETE is not permitted' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - 'site_review_request_id' - 'accepted') IS DISTINCT FROM (to_jsonb(OLD) - 'site_review_request_id' - 'accepted')
     OR (OLD.site_review_request_id IS NOT NULL AND NEW.site_review_request_id IS DISTINCT FROM OLD.site_review_request_id) THEN
    RAISE EXCEPTION 'field_check_ins is append-only; only the site review request may be linked once' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER field_check_ins_append_only BEFORE UPDATE OR DELETE ON field_check_ins FOR EACH ROW EXECUTE FUNCTION field_check_in_immutable();
--> statement-breakpoint

-- ============================================================================ identity guards
CREATE OR REPLACE FUNCTION role_permission_scope_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  role_scope text;
BEGIN
  SELECT scope INTO role_scope FROM roles WHERE id = NEW.role_id;
  IF NEW.permission LIKE 'platform.%' AND role_scope IS DISTINCT FROM 'platform' THEN
    RAISE EXCEPTION 'Platform permissions cannot be granted to company roles' USING ERRCODE = '42501';
  END IF;
  IF NEW.permission NOT LIKE 'platform.%' AND role_scope = 'platform' THEN
    RAISE EXCEPTION 'Company permissions cannot be granted to platform roles' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER role_permissions_scope_guard BEFORE INSERT OR UPDATE ON role_permissions FOR EACH ROW EXECUTE FUNCTION role_permission_scope_guard();
--> statement-breakpoint
-- Foreign-key checks bypass RLS, so without this a tenant could attach another tenant's custom role
-- or a platform role to its member.
CREATE OR REPLACE FUNCTION membership_role_scope_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.company_id IS DISTINCT FROM (SELECT company_id FROM memberships WHERE id = NEW.membership_id) THEN
    RAISE EXCEPTION 'The role assignment must belong to the member''s company' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM roles r
    WHERE r.id = NEW.role_id AND r.scope = 'company' AND r.archived_at IS NULL AND (r.company_id IS NULL OR r.company_id = NEW.company_id)
  ) THEN
    RAISE EXCEPTION 'Only active roles of the member''s company can be assigned' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER membership_roles_scope_guard BEFORE INSERT OR UPDATE ON membership_roles FOR EACH ROW EXECUTE FUNCTION membership_role_scope_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION platform_membership_role_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT scope FROM roles WHERE id = NEW.role_id) IS DISTINCT FROM 'platform' THEN
    RAISE EXCEPTION 'Platform members can only hold platform roles' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER platform_memberships_role_guard BEFORE INSERT OR UPDATE OF role_id ON platform_memberships FOR EACH ROW EXECUTE FUNCTION platform_membership_role_guard();
--> statement-breakpoint
-- A tenant edits only its C28 profile columns and cannot lift its own suspension (S23).
CREATE OR REPLACE FUNCTION companies_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_platform() AND (
    NEW.status, NEW.status_changed_at, NEW.code, NEW.legal_name, NEW.abn, NEW.starts_on, NEW.ends_on, NEW.activated_at,
    NEW.suspended_at, NEW.suspended_by, NEW.suspended_reason, NEW.review_on, NEW.archived_at, NEW.archived_by, NEW.primary_admin_user_id
  ) IS DISTINCT FROM (
    OLD.status, OLD.status_changed_at, OLD.code, OLD.legal_name, OLD.abn, OLD.starts_on, OLD.ends_on, OLD.activated_at,
    OLD.suspended_at, OLD.suspended_by, OLD.suspended_reason, OLD.review_on, OLD.archived_at, OLD.archived_by, OLD.primary_admin_user_id
  ) THEN
    RAISE EXCEPTION 'Only the platform can change a company''s status, identity or subscription period' USING ERRCODE = '42501';
  END IF;
  IF NOT app_is_platform() AND NEW.recovery_contact_user_id IS DISTINCT FROM OLD.recovery_contact_user_id AND NEW.recovery_contact_user_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.company_id = NEW.id AND m.user_id = NEW.recovery_contact_user_id AND m.status = 'active') THEN
    RAISE EXCEPTION 'The recovery contact must be an active member of the company' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER companies_tenant_guard BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION companies_tenant_guard();
--> statement-breakpoint
-- The company grants, declines or revokes a support request; the request itself is immutable to it.
CREATE OR REPLACE FUNCTION support_grants_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['status', 'decided_by', 'decided_at', 'decision_note', 'starts_at', 'expires_at', 'revoked_by', 'revoked_at',
    'revoked_reason', 'updated_at', 'row_version'];
BEGIN
  IF NOT app_is_platform() AND (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) THEN
    RAISE EXCEPTION 'A company can only grant, decline or revoke support access' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER support_grants_tenant_guard BEFORE UPDATE ON support_grants FOR EACH ROW EXECUTE FUNCTION support_grants_tenant_guard();
--> statement-breakpoint
-- work.ts imports identity.ts, so this FK is declared here.
ALTER TABLE support_grants ADD CONSTRAINT support_grants_job_id_jobs_id_fk FOREIGN KEY (job_id) REFERENCES jobs(id);
--> statement-breakpoint
-- A company adds people by invitation only (the invitee activates the membership by accepting, in
-- system scope), never re-points a membership at another identity, never invites platform staff and
-- cannot lift a platform suspension (UI-03).
CREATE OR REPLACE FUNCTION memberships_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF app_is_platform() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'invited' OR NEW.activated_at IS NOT NULL THEN
      RAISE EXCEPTION 'A company adds members by invitation only' USING ERRCODE = '42501';
    END IF;
    IF user_has_platform_membership(NEW.user_id) THEN
      RAISE EXCEPTION 'Platform staff cannot be invited as company members' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'A membership cannot move to another person' USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'invited' AND NEW.status = 'active' THEN
    RAISE EXCEPTION 'Only the invitee activates a membership, by accepting the invitation' USING ERRCODE = '42501';
  END IF;
  IF (OLD.status = 'suspended' AND OLD.suspension_source = 'platform'
      AND (NEW.status, NEW.suspension_source) IS DISTINCT FROM (OLD.status, OLD.suspension_source))
     OR (NEW.suspension_source = 'platform' AND OLD.suspension_source IS DISTINCT FROM 'platform') THEN
    RAISE EXCEPTION 'Only the platform places or lifts a platform suspension' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER memberships_tenant_guard BEFORE INSERT OR UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION memberships_tenant_guard();
--> statement-breakpoint
-- Outside platform scope a token can be created only as a company invitation for one of the
-- company's invited members, an enrolment link after a reset of a member the company alone manages,
-- or one of the signed-in user's own step-up, handoff or address-verification tokens. Password resets,
-- platform invitations and sign-in steps are issued in system scope. A token is never re-targeted.
CREATE OR REPLACE FUNCTION auth_tokens_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF app_is_platform() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.purpose = 'invitation' AND NOT NEW.primary_admin AND NEW.company_id = app_company_id()
       AND EXISTS (SELECT 1 FROM memberships m WHERE m.id = NEW.membership_id AND m.company_id = app_company_id() AND m.user_id = NEW.user_id AND m.status = 'invited') THEN
      RETURN NEW;
    END IF;
    IF NEW.purpose = 'mfa_enrolment' AND NEW.company_id = app_company_id() AND tenant_may_manage_identity(NEW.user_id) THEN
      RETURN NEW;
    END IF;
    IF NEW.user_id = app_user_id() AND NEW.purpose IN ('mfa_challenge', 'handoff', 'recovery_email_verification', 'email_change') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'This sign-in token cannot be issued in company scope' USING ERRCODE = '42501';
  END IF;
  IF (NEW.purpose, NEW.user_id, NEW.company_id, NEW.membership_id, NEW.session_id, NEW.token_hash, NEW.code_hash, NEW.target_email, NEW.primary_admin, NEW.expires_at)
     IS DISTINCT FROM (OLD.purpose, OLD.user_id, OLD.company_id, OLD.membership_id, OLD.session_id, OLD.token_hash, OLD.code_hash, OLD.target_email, OLD.primary_admin, OLD.expires_at) THEN
    RAISE EXCEPTION 'A sign-in token cannot be re-targeted' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER auth_tokens_tenant_guard BEFORE INSERT OR UPDATE ON auth_tokens FOR EACH ROW EXECUTE FUNCTION auth_tokens_tenant_guard();
--> statement-breakpoint

-- ============================================================================ commercial guards
CREATE OR REPLACE FUNCTION plan_version_no_overlap() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('scheduled', 'active', 'archived') THEN
    PERFORM 1 FROM plans WHERE id = NEW.plan_id FOR UPDATE;
    IF EXISTS (
      SELECT 1 FROM plan_versions v
      WHERE v.plan_id = NEW.plan_id AND v.id <> NEW.id AND v.status IN ('scheduled', 'active', 'archived')
        AND daterange(v.effective_from, coalesce(v.effective_to, 'infinity'::date), '[]')
            && daterange(NEW.effective_from, coalesce(NEW.effective_to, 'infinity'::date), '[]')
    ) THEN
      RAISE EXCEPTION 'Plan versions cannot have overlapping effective periods' USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_versions_no_overlap BEFORE INSERT OR UPDATE ON plan_versions FOR EACH ROW EXECUTE FUNCTION plan_version_no_overlap();
--> statement-breakpoint
-- Published (scheduled or later) plan versions are read-only; drafts may be discarded (S05, S06).
CREATE OR REPLACE FUNCTION plan_version_lock() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['status', 'effective_to', 'activated_at', 'archived_at', 'cancelled_by', 'cancelled_at', 'cancel_reason',
    'updated_by', 'updated_at', 'row_version'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft plan versions can be discarded' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' AND (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) THEN
    RAISE EXCEPTION 'Published plan versions cannot be edited; create a new draft version' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER plan_versions_lock BEFORE UPDATE OR DELETE ON plan_versions FOR EACH ROW EXECUTE FUNCTION plan_version_lock();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION company_subscription_no_overlap() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('scheduled', 'active', 'superseded', 'expired') THEN
    PERFORM 1 FROM companies WHERE id = NEW.company_id FOR UPDATE;
    IF EXISTS (
      SELECT 1 FROM company_subscriptions s
      WHERE s.company_id = NEW.company_id AND s.id <> NEW.id AND s.status IN ('scheduled', 'active', 'superseded', 'expired')
        AND daterange(s.starts_on, s.ends_on, '[]') && daterange(NEW.starts_on, NEW.ends_on, '[]')
    ) THEN
      RAISE EXCEPTION 'Subscription periods of a company cannot overlap' USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER company_subscriptions_no_overlap BEFORE INSERT OR UPDATE ON company_subscriptions FOR EACH ROW EXECUTE FUNCTION company_subscription_no_overlap();
--> statement-breakpoint
-- Snapshots: a quote's figures and an invoice's content never change after creation (BRD p12).
CREATE TRIGGER fee_quotes_immutable BEFORE UPDATE OR DELETE ON fee_quotes FOR EACH ROW
  EXECUTE FUNCTION reject_changes_except('status', 'accepted_at', 'accepted_by', 'superseded_at');
--> statement-breakpoint
CREATE TRIGGER invoices_immutable BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW
  EXECUTE FUNCTION reject_changes_except('status', 'refunded_cents', 'pdf_status', 'pdf_key', 'pdf_sha256', 'pdf_generated_at', 'voided_at',
    'voided_by', 'void_reason', 'updated_at');
--> statement-breakpoint
-- The original payment record is retained; refunds only move refunded amounts and status (BRD p12).
CREATE TRIGGER payments_immutable BEFORE UPDATE OR DELETE ON payments FOR EACH ROW
  EXECUTE FUNCTION reject_changes_to('reference', 'company_id', 'purpose', 'billing_event_id', 'credit_purchase_id', 'quote_id', 'job_id',
    'plan_version_id', 'method', 'units', 'credits_applied_units', 'mode', 'amount_cents', 'currency', 'idempotency_key', 'created_by', 'created_at');
--> statement-breakpoint
-- Provider events keep their received content; only processing fields change.
CREATE TRIGGER payment_webhook_events_immutable BEFORE UPDATE OR DELETE ON payment_webhook_events FOR EACH ROW
  EXECUTE FUNCTION reject_changes_to('provider', 'mode', 'provider_event_id', 'event_type', 'signature_valid', 'provider_created_at', 'payload_sha256',
    'payload', 'provider_payment_id', 'provider_session_id', 'provider_refund_id', 'merchant_id', 'amount_cents', 'currency', 'received_at');
--> statement-breakpoint
-- Tenant scope may only draw included units of its subscription (settlement with included units, C22);
-- plans, periods and allowances are set by the platform (S03, S04).
CREATE OR REPLACE FUNCTION company_subscriptions_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['included_units_used', 'updated_at', 'updated_by', 'row_version'];
BEGIN
  IF app_is_platform() THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP <> 'UPDATE' OR (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) OR NEW.included_units_used < OLD.included_units_used THEN
    RAISE EXCEPTION 'Only the platform can change a company''s subscription' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER company_subscriptions_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON company_subscriptions FOR EACH ROW EXECUTE FUNCTION company_subscriptions_tenant_guard();
--> statement-breakpoint
-- Tenant scope moves units between available, reserved and used (hold, release, consume) but never
-- creates them: purchases, grants, allowances and adjustments post in platform or system scope.
CREATE OR REPLACE FUNCTION company_credit_balances_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF app_is_platform() THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Credit balances cannot be deleted' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF (NEW.available_units, NEW.reserved_units, NEW.used_units) IS DISTINCT FROM (0, 0, 0) THEN
      RAISE EXCEPTION 'A company cannot add credits to its own balance' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.available_units + NEW.reserved_units + NEW.used_units <> OLD.available_units + OLD.reserved_units + OLD.used_units
     OR NEW.used_units < OLD.used_units THEN
    RAISE EXCEPTION 'A company cannot add credits to its own balance' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER company_credit_balances_tenant_guard BEFORE INSERT OR UPDATE OR DELETE ON company_credit_balances FOR EACH ROW EXECUTE FUNCTION company_credit_balances_tenant_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION credit_ledger_entries_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_platform() AND (NEW.entry_type NOT IN ('hold', 'release', 'usage', 'paid_usage')
     OR NEW.available_delta + NEW.reserved_delta + NEW.used_delta <> 0 OR NEW.used_delta < 0) THEN
    RAISE EXCEPTION 'A company can only post holds, releases and usage of its existing credits' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER credit_ledger_entries_tenant_guard BEFORE INSERT ON credit_ledger_entries FOR EACH ROW EXECUTE FUNCTION credit_ledger_entries_tenant_guard();
--> statement-breakpoint
-- A purchase is priced once (C46); credits are posted only when the provider confirms payment, in
-- system scope (BRD p12). The company may start and cancel its own pending purchase.
CREATE TRIGGER credit_purchases_immutable BEFORE UPDATE ON credit_purchases FOR EACH ROW
  EXECUTE FUNCTION reject_changes_to('number', 'company_id', 'plan_version_id', 'subscription_id', 'units', 'unit_price_cents', 'amount_cents',
    'tax_policy', 'tax_rate_bp', 'tax_cents', 'total_cents', 'currency', 'created_by', 'created_at');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION credit_purchases_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['status', 'cancelled_at', 'updated_at', 'row_version'];
BEGIN
  IF app_is_platform() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.units_remaining <> 0 OR NEW.units_expired <> 0 OR NEW.paid_at IS NOT NULL
       OR NEW.opening_balance IS NOT NULL OR NEW.closing_balance IS NOT NULL THEN
      RAISE EXCEPTION 'A credit purchase starts as pending; credits are posted when the payment is verified' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed)
     OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'pending' AND NEW.status = 'cancelled')) THEN
    RAISE EXCEPTION 'A company can only cancel its pending credit purchase' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER credit_purchases_tenant_guard BEFORE INSERT OR UPDATE ON credit_purchases FOR EACH ROW EXECUTE FUNCTION credit_purchases_tenant_guard();
--> statement-breakpoint
-- Reservations hold a fixed number of units for one billing event; a consumed or released hold is final.
CREATE OR REPLACE FUNCTION credit_reservations_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'held' THEN
      RAISE EXCEPTION 'A credit reservation starts as held' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.reference, NEW.company_id, NEW.billing_event_id, NEW.quote_id, NEW.units, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.reference, OLD.company_id, OLD.billing_event_id, OLD.quote_id, OLD.units, OLD.created_by, OLD.created_at)
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id)
     OR (OLD.status <> 'held' AND (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at')) THEN
    RAISE EXCEPTION 'A credit reservation keeps its units and event; a consumed or released hold is final' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER credit_reservations_guard BEFORE INSERT OR UPDATE ON credit_reservations FOR EACH ROW EXECUTE FUNCTION credit_reservations_guard();
--> statement-breakpoint
-- Billing events: once settled, units, fees and settlement are fixed and only refunds move them
-- (BRD p12 "charge once"). In tenant scope an event is created open, can be covered only by consumed
-- credit reservations, included units or no charge, and is marked paid only by verified payment
-- settlement in system scope (webhook or provider lookup).
CREATE OR REPLACE FUNCTION billing_events_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_refund_cols text[] := ARRAY['status', 'reversed_units', 'refunded_cents', 'updated_at', 'row_version'];
BEGIN
  -- BRD-p12-20: the company's agreement to a delta charge or credit is recorded once, and the agreed
  -- credit no longer changes.
  IF TG_OP = 'UPDATE' AND OLD.agreed_at IS NOT NULL
     AND (NEW.agreed_at, NEW.agreed_by, NEW.credit_units, NEW.credit_value_cents, NEW.uncredited_reduction_units)
         IS DISTINCT FROM (OLD.agreed_at, OLD.agreed_by, OLD.credit_units, OLD.credit_value_cents, OLD.uncredited_reduction_units) THEN
    RAISE EXCEPTION 'An agreed delta keeps its agreement and credit' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('paid', 'covered', 'refunded', 'partially_refunded') THEN
    IF (to_jsonb(NEW) - v_refund_cols) IS DISTINCT FROM (to_jsonb(OLD) - v_refund_cols)
       OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('refunded', 'partially_refunded')) THEN
      RAISE EXCEPTION 'A settled billing event changes only through refunds' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF app_is_platform() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('open', 'quoted') OR NEW.settlement IS NOT NULL OR NEW.paid_at IS NOT NULL OR NEW.paid_payment_id IS NOT NULL
       OR NEW.paid_units <> 0 OR NEW.credits_applied_units <> 0 OR NEW.included_units_applied <> 0 OR NEW.reversed_units <> 0 OR NEW.refunded_cents <> 0 THEN
      RAISE EXCEPTION 'A billing event starts open and unsettled' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.reversed_units, NEW.refunded_cents, NEW.paid_payment_id) IS DISTINCT FROM (OLD.reversed_units, OLD.refunded_cents, OLD.paid_payment_id)
     OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('paid', 'refunded', 'partially_refunded')) THEN
    RAISE EXCEPTION 'Only verified payment settlement marks a billing event paid or refunded' USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'covered' AND OLD.status <> 'covered' AND (
       NEW.settlement NOT IN ('prepaid_credits', 'included_units', 'no_charge')
       OR NEW.credits_applied_units > coalesce((SELECT sum(r.units) FROM credit_reservations r WHERE r.billing_event_id = NEW.id AND r.status = 'consumed'), 0)
     ) THEN
    RAISE EXCEPTION 'A covered billing event must be settled by consumed credits, included units or no charge' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER billing_events_guard BEFORE INSERT OR UPDATE ON billing_events FOR EACH ROW EXECUTE FUNCTION billing_events_guard();
--> statement-breakpoint
-- Payments: tenant scope opens attempts and records cancellations or expiry; success (other than an
-- A$0.00 credits-only settlement) and refunded totals are applied only in system or platform scope
-- after a signed webhook or authenticated provider lookup (BRD p12 "Pending").
CREATE OR REPLACE FUNCTION payments_tenant_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_credits_only boolean := NEW.method = 'credits' AND NEW.status = 'succeeded' AND NEW.verified_via = 'credits_only';
BEGIN
  IF app_is_platform() THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.refunded_cents <> 0 OR NEW.refunded_units <> 0
       OR NOT ((NEW.status IN ('created', 'pending') AND NEW.verified_via IS NULL AND NEW.confirmed_at IS NULL) OR v_credits_only) THEN
      RAISE EXCEPTION 'A payment starts open; success is applied only after provider verification' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.refunded_cents, NEW.refunded_units) IS DISTINCT FROM (OLD.refunded_cents, OLD.refunded_units)
     OR (OLD.status NOT IN ('created', 'pending')
         AND (to_jsonb(NEW) - ARRAY['updated_at', 'row_version', 'last_provider_lookup_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['updated_at', 'row_version', 'last_provider_lookup_at']))
     OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('pending', 'failed', 'cancelled', 'expired') AND NOT v_credits_only)
     OR (NEW.verified_via IS DISTINCT FROM OLD.verified_via AND NOT v_credits_only) THEN
    RAISE EXCEPTION 'Payment success and refunds are applied only after provider verification' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payments_tenant_guard BEFORE INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION payments_tenant_guard();
--> statement-breakpoint
-- Refunds (S16): the request is fixed once approved; terminal requests never change; the sum of open
-- and confirmed refunds never exceeds the captured amount or units of the payment (BRD p12).
CREATE OR REPLACE FUNCTION refunds_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_amount integer;
  v_units integer;
  v_status text;
  v_cents bigint;
  v_refund_units bigint;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('succeeded', 'rejected', 'withdrawn') THEN
      RAISE EXCEPTION 'A % refund cannot change', OLD.status USING ERRCODE = 'P0001';
    END IF;
    IF (NEW.reference, NEW.payment_id, NEW.company_id, NEW.requested_by, NEW.approver_id, NEW.created_at)
       IS DISTINCT FROM (OLD.reference, OLD.payment_id, OLD.company_id, OLD.requested_by, OLD.approver_id, OLD.created_at)
       OR (OLD.status <> 'pending_approval' AND (NEW.amount_cents, NEW.units_concerned, NEW.pv_units, NEW.battery_units, NEW.reason_code, NEW.reason)
           IS DISTINCT FROM (OLD.amount_cents, OLD.units_concerned, OLD.pv_units, OLD.battery_units, OLD.reason_code, OLD.reason))
       OR (OLD.approved_by IS NOT NULL AND NEW.approved_by IS DISTINCT FROM OLD.approved_by)
       OR (OLD.transaction_reference IS NOT NULL AND NEW.transaction_reference IS DISTINCT FROM OLD.transaction_reference) THEN
      RAISE EXCEPTION 'An approved refund keeps its payment, amount, reason and approver' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.status IN ('pending_approval', 'approved', 'processing', 'succeeded') THEN
    SELECT amount_cents, units, status INTO v_amount, v_units, v_status FROM payments WHERE id = NEW.payment_id FOR UPDATE;
    IF TG_OP = 'INSERT' AND v_status NOT IN ('succeeded', 'partially_refunded') THEN
      RAISE EXCEPTION 'Only a successful payment can be refunded' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(sum(amount_cents), 0), coalesce(sum(units_concerned), 0) INTO v_cents, v_refund_units
    FROM refunds WHERE payment_id = NEW.payment_id AND id <> NEW.id AND status IN ('pending_approval', 'approved', 'processing', 'succeeded');
    IF v_cents + NEW.amount_cents > v_amount OR v_refund_units + NEW.units_concerned > v_units THEN
      RAISE EXCEPTION 'Refunds cannot exceed the amount or units captured by the payment' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER refunds_guard BEFORE INSERT OR UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION refunds_guard();
--> statement-breakpoint
-- Credit adjustments (S25, S14-A): the request is fixed when made; a decided adjustment is final.
CREATE OR REPLACE FUNCTION credit_adjustments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_decision text[] := ARRAY['status', 'decided_by', 'decided_at', 'decision_note', 'withdrawn_at', 'available_before', 'available_after',
    'ledger_entry_id', 'updated_at', 'row_version'];
BEGIN
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'A % credit adjustment cannot change', OLD.status USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - v_decision) IS DISTINCT FROM (to_jsonb(OLD) - v_decision) THEN
    RAISE EXCEPTION 'A credit adjustment request cannot be edited; withdraw it and request again' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER credit_adjustments_guard BEFORE UPDATE ON credit_adjustments FOR EACH ROW EXECUTE FUNCTION credit_adjustments_guard();
--> statement-breakpoint
-- Company settings show integration health read-only (company-admin-3); configuration and secrets
-- never leave platform scope.
CREATE OR REPLACE FUNCTION company_integration_status()
RETURNS TABLE (kind text, mode text, status text, health_status text, last_check_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_platform = 'on'
AS $$ SELECT s.kind, s.mode, s.status, s.health_status, s.last_check_at FROM integration_settings s WHERE s.is_active ORDER BY s.kind $$;
--> statement-breakpoint

-- ============================================================================ master data guards
CREATE OR REPLACE FUNCTION rule_version_no_overlap() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('scheduled', 'published', 'superseded') THEN
    PERFORM 1 FROM stc_rule_sets WHERE id = NEW.rule_set_id FOR UPDATE;
    IF EXISTS (
      SELECT 1 FROM stc_rule_versions v
      WHERE v.rule_set_id = NEW.rule_set_id AND v.id <> NEW.id AND v.status IN ('scheduled', 'published', 'superseded')
        -- Empty regions = national. A state version may coexist with a national one (it wins in resolution).
        AND (v.regions && NEW.regions OR (cardinality(v.regions) = 0 AND cardinality(NEW.regions) = 0))
        AND daterange(v.effective_from, coalesce(v.effective_to, 'infinity'::date), '[]')
            && daterange(NEW.effective_from, coalesce(NEW.effective_to, 'infinity'::date), '[]')
    ) THEN
      RAISE EXCEPTION 'Published STC rule versions cannot overlap for the same rule set and region' USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER stc_rule_versions_no_overlap BEFORE INSERT OR UPDATE ON stc_rule_versions FOR EACH ROW EXECUTE FUNCTION rule_version_no_overlap();
--> statement-breakpoint
-- Rule content is frozen once a version leaves draft (T09: old calculations stay verifiable).
CREATE OR REPLACE FUNCTION stc_rule_version_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_frozen text[] := ARRAY['rule_set_id', 'version_no', 'method_code', 'parameters', 'parameters_hash', 'valid_inputs', 'rounding_mode',
    'rounding_confirmed', 'regions', 'effective_from', 'reference_source_id', 'source_reference', 'is_illustrative', 'created_by'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft STC rule versions can be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' THEN
    FOREACH c IN ARRAY v_frozen LOOP
      IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
        RAISE EXCEPTION 'STC rule version content is immutable once submitted (%)', c USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
    -- effective_to (inclusive) closes an open period when a successor is scheduled, recording the successor
    -- in closed_by_version_id. The period reopens (or moves later) only when that successor was retired
    -- before it took effect, so no estimate ever used it (BRD p11 "Missing rule blocks billing").
    IF NEW.effective_to IS DISTINCT FROM OLD.effective_to THEN
      IF OLD.effective_to IS NULL THEN
        IF NEW.effective_to < NEW.effective_from THEN
          RAISE EXCEPTION 'An STC rule version period cannot end before it starts' USING ERRCODE = 'P0001';
        END IF;
      ELSIF NOT (NEW.effective_to IS NULL OR NEW.effective_to > OLD.effective_to)
         OR OLD.closed_by_version_id IS NULL
         OR NOT EXISTS (SELECT 1 FROM stc_rule_versions s WHERE s.id = OLD.closed_by_version_id AND s.status = 'retired' AND s.retired_at < s.effective_from) THEN
        RAISE EXCEPTION 'An STC rule version period reopens only when the successor that closed it was retired before taking effect' USING ERRCODE = 'P0001';
      END IF;
    ELSIF OLD.closed_by_version_id IS NOT NULL AND NEW.closed_by_version_id IS DISTINCT FROM OLD.closed_by_version_id THEN
      RAISE EXCEPTION 'The successor that closed an STC rule version period cannot change' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.effective_to IS NULL AND NEW.closed_by_version_id IS NOT NULL THEN
      RAISE EXCEPTION 'An open STC rule version period has no closing successor' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER stc_rule_versions_immutable BEFORE UPDATE OR DELETE ON stc_rule_versions FOR EACH ROW EXECUTE FUNCTION stc_rule_version_immutable();
--> statement-breakpoint
-- Fixtures of a submitted rule version are frozen; only their latest run result is recorded.
CREATE OR REPLACE FUNCTION stc_rule_test_case_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
  v_allowed text[] := ARRAY['last_result', 'last_status', 'last_error', 'last_run_id', 'last_run_at', 'updated_at'];
BEGIN
  SELECT status INTO v_status FROM stc_rule_versions WHERE id = coalesce(NEW.rule_version_id, OLD.rule_version_id);
  IF v_status IS NOT NULL AND v_status <> 'draft' THEN
    IF TG_OP <> 'UPDATE' OR (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) THEN
      RAISE EXCEPTION 'Test cases of a submitted STC rule version cannot change' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER stc_rule_test_cases_guard BEFORE INSERT OR UPDATE OR DELETE ON stc_rule_test_cases FOR EACH ROW EXECUTE FUNCTION stc_rule_test_case_guard();
--> statement-breakpoint
-- Checklist content is editable only while its version is a draft (T01: published checklists are
-- immutable; copy-on-write creates a new draft).
CREATE OR REPLACE FUNCTION published_template_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM template_versions WHERE id = coalesce(NEW.template_version_id, OLD.template_version_id);
  IF v_status IN ('in_review', 'scheduled', 'published', 'superseded', 'archived') THEN
    RAISE EXCEPTION 'Submitted checklist versions are immutable; create a new draft version' USING ERRCODE = 'P0001';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER task_definitions_published_immutable BEFORE INSERT OR UPDATE OR DELETE ON task_definitions FOR EACH ROW EXECUTE FUNCTION published_template_immutable();
--> statement-breakpoint
CREATE TRIGGER task_dependencies_published_immutable BEFORE INSERT OR UPDATE OR DELETE ON task_dependencies FOR EACH ROW EXECUTE FUNCTION published_template_immutable();
--> statement-breakpoint
CREATE TRIGGER task_assignment_groups_published_immutable BEFORE INSERT OR UPDATE OR DELETE ON task_assignment_groups FOR EACH ROW EXECUTE FUNCTION published_template_immutable();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION template_version_lifecycle_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_frozen text[] := ARRAY['template_id', 'version_no', 'based_on_version_id', 'author_id', 'preview_defaults', 'validation_status',
    'validation_errors', 'validated_at'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft checklist versions can be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND (OLD.status, NEW.status) NOT IN (
    ('draft', 'in_review'), ('in_review', 'draft'), ('in_review', 'scheduled'), ('scheduled', 'published'), ('scheduled', 'archived'),
    ('published', 'superseded'), ('superseded', 'archived')
  ) THEN
    RAISE EXCEPTION 'A checklist version cannot move from % to %', OLD.status, NEW.status USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status <> 'draft' THEN
    FOREACH c IN ARRAY v_frozen LOOP
      IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
        RAISE EXCEPTION 'Submitted checklist versions are immutable (%)', c USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER template_versions_lifecycle_guard BEFORE UPDATE OR DELETE ON template_versions FOR EACH ROW EXECUTE FUNCTION template_version_lifecycle_guard();
--> statement-breakpoint
-- Task codes keep their meaning once published.
CREATE OR REPLACE FUNCTION task_library_item_code_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.code <> OLD.code AND OLD.first_published_at IS NOT NULL THEN
    RAISE EXCEPTION 'Task codes cannot change after their first publication' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER task_library_items_code_immutable BEFORE UPDATE ON task_library_items FOR EACH ROW EXECUTE FUNCTION task_library_item_code_immutable();
--> statement-breakpoint
-- Safety net behind the service's DAG check.
CREATE OR REPLACE FUNCTION task_dependency_no_cycle() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    WITH RECURSIVE r(id) AS (
      SELECT NEW.depends_on_id
      UNION
      SELECT d.depends_on_id FROM task_dependencies d JOIN r ON d.definition_id = r.id
    )
    SELECT 1 FROM r WHERE id = NEW.definition_id
  ) THEN
    RAISE EXCEPTION 'Task dependencies cannot form a cycle' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER task_dependencies_no_cycle BEFORE INSERT OR UPDATE ON task_dependencies FOR EACH ROW EXECUTE FUNCTION task_dependency_no_cycle();
--> statement-breakpoint
-- Display order is unique per checklist version but may be re-sequenced inside one transaction.
ALTER TABLE task_definitions ADD CONSTRAINT task_definitions_display_order_uq UNIQUE (template_version_id, display_order) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE task_assignment_groups ADD CONSTRAINT task_assignment_groups_display_order_uq UNIQUE (template_version_id, display_order) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
-- Catalogue revisions are immutable; a new revision supersedes the current one (BRD p6).
CREATE OR REPLACE FUNCTION product_version_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft product revisions can be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'superseded_at']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'superseded_at']) THEN
    RAISE EXCEPTION 'Product revisions are immutable; publish a new revision' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER product_versions_immutable BEFORE UPDATE OR DELETE ON product_versions FOR EACH ROW EXECUTE FUNCTION product_version_immutable();
--> statement-breakpoint
-- IMPORT_STALE: every catalogue write bumps one revision counter that import publication compares.
CREATE OR REPLACE FUNCTION bump_catalogue_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO catalogue_state (id, revision, updated_at) VALUES (1, 1, now())
  ON CONFLICT (id) DO UPDATE SET revision = catalogue_state.revision + 1, updated_at = now();
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER products_bump_catalogue_revision AFTER INSERT OR UPDATE OR DELETE ON products FOR EACH STATEMENT EXECUTE FUNCTION bump_catalogue_revision();
--> statement-breakpoint
CREATE TRIGGER product_versions_bump_catalogue_revision AFTER INSERT OR UPDATE OR DELETE ON product_versions FOR EACH STATEMENT EXECUTE FUNCTION bump_catalogue_revision();
--> statement-breakpoint
-- Committed import batches are frozen (batches are cancelled, never deleted).
CREATE OR REPLACE FUNCTION catalogue_import_committed_frozen() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM catalogue_imports WHERE id = OLD.import_id) = 'committed' THEN
    RAISE EXCEPTION 'Committed catalogue imports cannot change' USING ERRCODE = 'P0001';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER catalogue_import_rows_frozen BEFORE UPDATE OR DELETE ON catalogue_import_rows FOR EACH ROW EXECUTE FUNCTION catalogue_import_committed_frozen();
--> statement-breakpoint
CREATE TRIGGER catalogue_import_changes_frozen BEFORE UPDATE OR DELETE ON catalogue_import_changes FOR EACH ROW EXECUTE FUNCTION catalogue_import_committed_frozen();
--> statement-breakpoint
-- Declaration wording is frozen once published (BRD p10: signatures bind to the exact wording).
CREATE OR REPLACE FUNCTION declaration_template_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_frozen text[] := ARRAY['code', 'role', 'version_no', 'title', 'body', 'consent_text', 'consent_version', 'body_hash', 'consent_text_hash',
    'prerequisite_task_codes'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft declaration wording can be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('published', 'superseded', 'retired') THEN
    FOREACH c IN ARRAY v_frozen LOOP
      IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
        RAISE EXCEPTION 'Published declaration wording is immutable (%)', c USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
    IF NEW.status NOT IN ('published', 'superseded', 'retired') THEN
      RAISE EXCEPTION 'Published declaration wording cannot return to %', NEW.status USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER declaration_templates_immutable BEFORE UPDATE OR DELETE ON declaration_templates FOR EACH ROW EXECUTE FUNCTION declaration_template_immutable();
--> statement-breakpoint
-- Second-person approvals: never by the author, only while in review, only for the current round.
CREATE OR REPLACE FUNCTION master_approval_independent() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_author uuid;
  v_status text;
  v_round integer;
BEGIN
  IF NEW.template_version_id IS NOT NULL THEN
    SELECT author_id, status, submission_no INTO v_author, v_status, v_round FROM template_versions WHERE id = NEW.template_version_id;
  ELSIF NEW.declaration_template_id IS NOT NULL THEN
    SELECT created_by, status, submission_no INTO v_author, v_status, v_round FROM declaration_templates WHERE id = NEW.declaration_template_id;
  ELSE
    SELECT created_by, status, submission_no INTO v_author, v_status, v_round FROM stc_rule_versions WHERE id = NEW.stc_rule_version_id;
  END IF;
  IF v_author IS NOT NULL AND NEW.reviewer_id = v_author THEN
    RAISE EXCEPTION 'The author cannot approve their own change' USING ERRCODE = 'P0001';
  END IF;
  IF v_status IS DISTINCT FROM 'in_review' THEN
    RAISE EXCEPTION 'Only changes in review can be decided' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.submission_no IS DISTINCT FROM v_round THEN
    RAISE EXCEPTION 'The decision does not match the current review round' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER master_approvals_independent BEFORE INSERT ON master_approvals FOR EACH ROW EXECUTE FUNCTION master_approval_independent();
--> statement-breakpoint
-- model_requests.job_id: master.ts cannot import work.ts (cycle), so the FK is declared here.
ALTER TABLE model_requests ADD CONSTRAINT model_requests_job_fk FOREIGN KEY (job_id) REFERENCES jobs(id);
--> statement-breakpoint

-- ============================================================================ work guards
-- A job number is issued once and never reused (BRD p7).
CREATE TRIGGER jobs_number_immutable BEFORE UPDATE OF job_number, job_sequence_no ON jobs FOR EACH ROW
  EXECUTE FUNCTION reject_changes_to('job_number', 'job_sequence_no');
--> statement-breakpoint
-- Job status changes follow the transition table (BRD p10; JOB_STATUS_TRANSITIONS in schema/work.ts, kept in
-- step): Draft -> Assigned -> In progress -> Field submitted -> In review -> Approved -> Exported, with
-- correction (rework) loops, holds, cancellation before approval, and reopening of approved or exported jobs
-- by a material edit. A hold resumes only to the status recorded in status_before_hold (or is cancelled).
-- Inserts are not checked (imports and fixtures may start in any status); every UPDATE that changes status is.
CREATE OR REPLACE FUNCTION jobs_status_transition_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[];
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  v_allowed := CASE OLD.status
    WHEN 'draft' THEN ARRAY['assigned', 'cancelled']
    WHEN 'assigned' THEN ARRAY['in_progress', 'on_hold', 'cancelled']
    WHEN 'in_progress' THEN ARRAY['field_submitted', 'on_hold', 'cancelled']
    WHEN 'field_submitted' THEN ARRAY['in_review', 'correction', 'on_hold', 'cancelled']
    WHEN 'in_review' THEN ARRAY['correction', 'approved', 'on_hold', 'cancelled']
    WHEN 'correction' THEN ARRAY['field_submitted', 'in_review', 'on_hold', 'cancelled']
    WHEN 'approved' THEN ARRAY['exported', 'in_review']
    WHEN 'exported' THEN ARRAY['in_review']
    WHEN 'on_hold' THEN ARRAY['assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'cancelled']
    ELSE ARRAY[]::text[]
  END;
  IF NOT (NEW.status = ANY (v_allowed))
     OR (OLD.status = 'on_hold' AND NEW.status <> 'cancelled' AND OLD.status_before_hold IS NOT NULL AND NEW.status <> OLD.status_before_hold) THEN
    RAISE EXCEPTION 'job status change % -> % is not allowed', OLD.status, NEW.status
      USING ERRCODE = '23514', CONSTRAINT = 'jobs_status_transition_ck';
  END IF;
  -- "Status since" (C02) moves with every change unless the statement sets it explicitly.
  IF NEW.status_changed_at IS NOT DISTINCT FROM OLD.status_changed_at THEN
    NEW.status_changed_at := now();
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER jobs_status_transition_guard BEFORE UPDATE OF status ON jobs FOR EACH ROW
  EXECUTE FUNCTION jobs_status_transition_guard();
--> statement-breakpoint
ALTER TABLE jobs ADD CONSTRAINT jobs_current_estimate_fk FOREIGN KEY (current_estimate_id) REFERENCES stc_estimates(id);
--> statement-breakpoint
-- The current attempt always belongs to the same task (deferred: the task and its first attempt are
-- written in one transaction).
ALTER TABLE job_tasks ADD CONSTRAINT job_tasks_current_attempt_fk FOREIGN KEY (current_attempt_id, id)
  REFERENCES task_attempts (id, job_task_id) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
-- Checklist instances (BRD p6 "Instantiation": companies cannot add, remove, rename, waive or reorder
-- global requirements; T01). Once a job leaves draft, tasks are never deleted and their copied definition
-- attributes, quantity and applicability change only inside an authorised checklist change: assignment
-- materialisation, a material edit or an applied template migration. The service that performs one
-- calls set_config('app.checklist_change', <job id>, true) in that transaction. New instances always
-- come from the job's pinned template version.
CREATE OR REPLACE FUNCTION job_tasks_instance_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_job_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.job_id ELSE NEW.job_id END;
  v_status text;
  v_version uuid;
  v_authorised boolean := coalesce(current_setting('app.checklist_change', true), '') = v_job_id::text;
  v_frozen text[] := ARRAY['company_id', 'job_id', 'task_definition_id', 'template_version_id', 'code', 'label', 'stage', 'display_order',
    'evidence_type', 'assignment_group_code', 'added_in_material_version', 'subject_membership_id', 'job_equipment_id', 'required_quantity',
    'applicability', 'not_required_reason'];
  c text;
BEGIN
  SELECT status, template_version_id INTO v_status, v_version FROM jobs WHERE id = v_job_id;
  IF NOT FOUND THEN
    -- The job itself is being deleted (cascade).
    RETURN coalesce(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF v_status <> 'draft' THEN
      RAISE EXCEPTION 'Checklist tasks of an assigned job cannot be deleted; mark them not required through a material change' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF v_version IS NOT NULL AND NEW.template_version_id IS DISTINCT FROM v_version
     AND (TG_OP = 'INSERT' OR NEW.template_version_id IS DISTINCT FROM OLD.template_version_id) THEN
    RAISE EXCEPTION 'Checklist tasks come from the job''s pinned template version' USING ERRCODE = 'P0001';
  END IF;
  IF v_status = 'draft' OR v_authorised THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Checklist tasks are added only by assignment, a material edit or a checklist migration' USING ERRCODE = 'P0001';
  END IF;
  FOREACH c IN ARRAY v_frozen LOOP
    IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
      RAISE EXCEPTION 'Global checklist requirements cannot be changed by the company (%)', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER job_tasks_instance_guard BEFORE INSERT OR UPDATE OR DELETE ON job_tasks FOR EACH ROW EXECUTE FUNCTION job_tasks_instance_guard();
--> statement-breakpoint
-- BRD p6: existing jobs retain their checklist version unless a reviewed migration records the
-- difference. Checked at commit, so the migration row may be marked applied after the job is repinned.
CREATE OR REPLACE FUNCTION job_template_version_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' AND OLD.template_version_id IS NOT NULL AND NEW.template_version_id IS DISTINCT FROM OLD.template_version_id
     AND NOT EXISTS (
       SELECT 1 FROM job_template_migrations m
       WHERE m.job_id = NEW.id AND m.status = 'applied'
         AND m.from_template_version_id = OLD.template_version_id AND m.to_template_version_id = NEW.template_version_id
     ) THEN
    RAISE EXCEPTION 'An assigned job keeps its checklist version unless an applied checklist migration records the change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER jobs_template_version_guard AFTER UPDATE OF template_version_id ON jobs DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION job_template_version_guard();
--> statement-breakpoint
-- The credential check recorded when the crew was notified is evidence of assignment (T04).
CREATE OR REPLACE FUNCTION job_team_credential_frozen() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.notified_at IS NOT NULL AND (NEW.credential_check, NEW.credential_status, NEW.credential_id)
     IS DISTINCT FROM (OLD.credential_check, OLD.credential_status, OLD.credential_id) THEN
    RAISE EXCEPTION 'The credential check of a notified team member cannot change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER job_team_credential_frozen BEFORE UPDATE ON job_team FOR EACH ROW EXECUTE FUNCTION job_team_credential_frozen();
--> statement-breakpoint
-- A field submission is a snapshot; it can only be superseded by a later one.
CREATE OR REPLACE FUNCTION field_submission_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['status', 'superseded_at', 'superseded_by_id', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Field submissions cannot be deleted' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed)
     OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'submitted' AND NEW.status = 'superseded'))
     OR (OLD.status = 'superseded' AND (NEW.superseded_at, NEW.superseded_by_id) IS DISTINCT FROM (OLD.superseded_at, OLD.superseded_by_id)) THEN
    RAISE EXCEPTION 'Field submissions are immutable; only supersession is permitted' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER field_submissions_immutable BEFORE UPDATE OR DELETE ON field_submissions FOR EACH ROW EXECUTE FUNCTION field_submission_immutable();
--> statement-breakpoint
-- Decided checklist migrations are final (BRD p6).
CREATE OR REPLACE FUNCTION job_template_migration_final() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Checklist migrations cannot be deleted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('applied', 'rejected', 'withdrawn') THEN
    RAISE EXCEPTION 'A % checklist migration cannot change', OLD.status USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER job_template_migrations_final BEFORE UPDATE OR DELETE ON job_template_migrations FOR EACH ROW EXECUTE FUNCTION job_template_migration_final();
--> statement-breakpoint

-- ============================================================================ evidence guards (BRD p9, p13; T05-T07)
-- Capture metadata of an original never changes; review, processing and supersession fields do.
CREATE TRIGGER evidence_assets_immutable BEFORE UPDATE OR DELETE ON evidence_assets FOR EACH ROW
  EXECUTE FUNCTION reject_changes_except('review_status', 'reviewed_by', 'reviewed_at', 'review_note', 'location_exception_accepted',
    'restricted_reason', 'restricted_released_by', 'restricted_released_at', 'superseded_by_asset_id', 'superseded_at', 'superseded_reason',
    'quality_flags', 'caption', 'variants_status', 'variants_ready_at', 'preview_key', 'thumbnail_key', 'width_px', 'height_px',
    'site_review_request_id', 'row_version', 'updated_at');
--> statement-breakpoint
-- Serial corrections insert a new row and supersede the old one (T06 "history remains attached").
CREATE TRIGGER serial_records_immutable BEFORE UPDATE OR DELETE ON serial_records FOR EACH ROW
  EXECUTE FUNCTION reject_changes_to('company_id', 'job_id', 'job_task_id', 'attempt_id', 'job_equipment_id', 'product_id', 'product_version_id',
    'category', 'slot_no', 'serial', 'normalized_serial', 'decoded_value', 'capture_method', 'symbology', 'frame_asset_id', 'label_asset_id',
    'format_check', 'serial_pattern_applied', 'correction_reason', 'correction_note', 'captured_by', 'membership_id', 'captured_at',
    'server_received_at', 'device_id', 'idempotency_key');
--> statement-breakpoint
-- Retries never change capture or submission data (T05, T07 no backdating).
CREATE OR REPLACE FUNCTION task_attempt_capture_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_frozen text[] := ARRAY['company_id', 'job_id', 'job_task_id', 'attempt_no', 'kind', 'submitted_by', 'membership_id', 'device_id',
    'idempotency_key', 'received_at', 'device_submitted_at', 'correction_of_attempt_id', 'issue_id', 'issue_round', 'captured_job_version',
    'captured_template_version_id'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Task attempts cannot be deleted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status <> 'draft' THEN
    v_frozen := v_frozen || ARRAY['submitted_at', 'reason_text', 'note'];
  END IF;
  FOREACH c IN ARRAY v_frozen LOOP
    IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
      RAISE EXCEPTION 'Task attempt capture data is immutable (%)', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER task_attempts_immutable BEFORE UPDATE OR DELETE ON task_attempts FOR EACH ROW EXECUTE FUNCTION task_attempt_capture_immutable();
--> statement-breakpoint
-- A delivered evidence archive is never swapped for another file (BRD p10 restricted originals).
CREATE OR REPLACE FUNCTION evidence_exports_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.company_id, NEW.job_id, NEW.requested_by, NEW.include_metadata, NEW.asset_count, NEW.created_at)
     IS DISTINCT FROM (OLD.company_id, OLD.job_id, OLD.requested_by, OLD.include_metadata, OLD.asset_count, OLD.created_at)
     OR (OLD.status IN ('ready', 'expired') AND (NEW.storage_key, NEW.sha256, NEW.byte_size, NEW.completed_at)
         IS DISTINCT FROM (OLD.storage_key, OLD.sha256, OLD.byte_size, OLD.completed_at)) THEN
    RAISE EXCEPTION 'A completed evidence export keeps its request and file' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER evidence_exports_immutable BEFORE UPDATE ON evidence_exports FOR EACH ROW EXECUTE FUNCTION evidence_exports_immutable();
--> statement-breakpoint
-- BRD p10 "Generate one versioned pack and log download", T11: a pack keeps its identity (job, job
-- version, version number, kind, billing event, requester). Once ready its file, content hash, manifest
-- hash, cover, sections, contents and provenance are frozen and it may only become superseded (final;
-- it stays downloadable). Download counters only grow. Final packs are never deleted; draft previews
-- (watermarked, never billed) may be purged.
CREATE OR REPLACE FUNCTION report_exports_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_identity text[] := ARRAY['id', 'company_id', 'job_id', 'job_version', 'version_no', 'kind', 'is_draft', 'billing_event_id', 'requested_by',
    'requested_at', 'idempotency_key'];
  v_after_ready text[] := ARRAY['status', 'superseded_at', 'superseded_reason', 'superseded_by_report_id', 'superseded_by_material_change_id',
    'download_count', 'first_downloaded_at', 'last_downloaded_at', 'updated_at'];
  n jsonb;
  o jsonb;
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.kind = 'evidence_pack' THEN
      RAISE EXCEPTION 'Evidence packs are superseded, never deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  n := to_jsonb(NEW);
  o := to_jsonb(OLD);
  FOREACH c IN ARRAY v_identity LOOP
    IF n -> c IS DISTINCT FROM o -> c THEN
      RAISE EXCEPTION 'report_exports.% cannot be changed', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NEW.download_count < OLD.download_count
     OR (OLD.first_downloaded_at IS NOT NULL AND NEW.first_downloaded_at IS DISTINCT FROM OLD.first_downloaded_at) THEN
    RAISE EXCEPTION 'Pack download history only grows' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('ready', 'superseded') THEN
    IF (n - v_after_ready) IS DISTINCT FROM (o - v_after_ready) THEN
      RAISE EXCEPTION 'A generated evidence pack keeps its file, hashes and contents' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'ready' AND NEW.status = 'superseded') THEN
      RAISE EXCEPTION 'A generated evidence pack can only be superseded' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF OLD.status = 'superseded' AND (
       (NEW.superseded_at, NEW.superseded_reason, NEW.superseded_by_material_change_id)
         IS DISTINCT FROM (OLD.superseded_at, OLD.superseded_reason, OLD.superseded_by_material_change_id)
       OR (OLD.superseded_by_report_id IS NOT NULL AND NEW.superseded_by_report_id IS DISTINCT FROM OLD.superseded_by_report_id)) THEN
    RAISE EXCEPTION 'A superseded evidence pack is final' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER report_exports_guard BEFORE UPDATE OR DELETE ON report_exports FOR EACH ROW EXECUTE FUNCTION report_exports_guard();
--> statement-breakpoint
-- C34: a document version keeps its file for ever; once locked with an approved job revision its
-- description and review outcome are fixed too. Versions are superseded, never deleted.
CREATE OR REPLACE FUNCTION job_documents_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_file text[] := ARRAY['company_id', 'job_id', 'series_id', 'version_no', 'supersedes_document_id', 'storage_key', 'file_name', 'content_type',
    'byte_size', 'sha256', 'source', 'client_document_id', 'device_id', 'uploaded_by', 'uploaded_at'];
  v_locked text[] := ARRAY['doc_type', 'title', 'issuer_reference', 'issue_date', 'review_status', 'reviewed_by', 'reviewed_at', 'locked_at',
    'locked_for_job_version'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Job documents are superseded, never deleted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.locked_at IS NOT NULL THEN
    v_file := v_file || v_locked;
  END IF;
  FOREACH c IN ARRAY v_file LOOP
    IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
      RAISE EXCEPTION 'Job document versions are immutable (%)', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER job_documents_immutable BEFORE UPDATE OR DELETE ON job_documents FOR EACH ROW EXECUTE FUNCTION job_documents_immutable();
--> statement-breakpoint
-- C45/M12: is this serial already registered by another company? Returns only a boolean. Runs in
-- system scope (app.user_id cleared) because serial_records is tenant-private.
CREATE OR REPLACE FUNCTION serial_registered_elsewhere(p_product_id uuid, p_normalized_serial text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET app.is_platform = 'on' SET app.user_id = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM serial_records
    WHERE product_id = p_product_id AND normalized_serial = p_normalized_serial
      AND status IN ('pending_review', 'accepted', 'returned', 'on_hold')
      AND company_id IS DISTINCT FROM app_company_id()
  )
$$;
--> statement-breakpoint

-- ============================================================================ outputs guards (BRD p10-p11; T08-T09)
-- Signatures never change: a material change invalidates them (once) and the signed record is attached once.
CREATE OR REPLACE FUNCTION signatures_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['status', 'invalidated_at', 'invalidated_by', 'invalidated_reason', 'invalidated_by_material_change_id',
    'signed_record_key', 'signed_record_sha256', 'signed_record_generated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Signatures cannot be deleted' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed) THEN
    RAISE EXCEPTION 'Signature records are immutable; only invalidation is permitted' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'invalidated' AND (NEW.status, NEW.invalidated_at, NEW.invalidated_by, NEW.invalidated_reason, NEW.invalidated_by_material_change_id)
     IS DISTINCT FROM (OLD.status, OLD.invalidated_at, OLD.invalidated_by, OLD.invalidated_reason, OLD.invalidated_by_material_change_id) THEN
    RAISE EXCEPTION 'An invalidated signature cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.signed_record_key IS NOT NULL AND (NEW.signed_record_key, NEW.signed_record_sha256, NEW.signed_record_generated_at)
     IS DISTINCT FROM (OLD.signed_record_key, OLD.signed_record_sha256, OLD.signed_record_generated_at) THEN
    RAISE EXCEPTION 'The signed record is attached once' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER signatures_immutable BEFORE UPDATE OR DELETE ON signatures FOR EACH ROW EXECUTE FUNCTION signatures_immutable();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION job_declaration_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_allowed text[] := ARRAY['status', 'superseded_at', 'superseded_reason', 'superseded_by_material_change_id', 'storage_key', 'pdf_sha256', 'generated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Job declarations cannot be deleted' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - v_allowed) IS DISTINCT FROM (to_jsonb(OLD) - v_allowed)
     OR (NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'current' AND NEW.status = 'superseded'))
     OR (OLD.status = 'superseded' AND (NEW.superseded_at, NEW.superseded_reason, NEW.superseded_by_material_change_id)
         IS DISTINCT FROM (OLD.superseded_at, OLD.superseded_reason, OLD.superseded_by_material_change_id))
     OR (OLD.storage_key IS NOT NULL AND (NEW.storage_key, NEW.pdf_sha256, NEW.generated_at) IS DISTINCT FROM (OLD.storage_key, OLD.pdf_sha256, OLD.generated_at)) THEN
    RAISE EXCEPTION 'Job declarations are frozen; only supersession and the rendered PDF (once) may be recorded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER job_declarations_immutable BEFORE UPDATE OR DELETE ON job_declarations FOR EACH ROW EXECUTE FUNCTION job_declaration_immutable();
--> statement-breakpoint
-- Estimate provenance (BRD p11): inputs, quantities and rules of a snapshot never change.
CREATE TRIGGER stc_estimates_immutable BEFORE UPDATE OR DELETE ON stc_estimates FOR EACH ROW
  EXECUTE FUNCTION reject_changes_to('company_id', 'job_id', 'job_version', 'kind', 'calculator_mode', 'snapshot_no', 'basis', 'pv_rule_version_id',
    'battery_rule_version_id', 'pv_rule_label', 'battery_rule_label', 'inputs', 'pv_stcs', 'battery_stcs', 'total_stcs', 'plan_version_id',
    'pv_rate_cents', 'battery_rate_cents', 'fee_cents', 'calculated_by', 'calculated_at', 'reconciliation_reason', 'reconciliation_source');
--> statement-breakpoint
-- Message wording is frozen once published; a published version may only be archived.
CREATE OR REPLACE FUNCTION message_template_version_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_frozen text[] := ARRAY['template_id', 'version_no', 'title', 'body', 'sms_text', 'push_text', 'cta_label', 'change_note', 'published_by', 'published_at'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft message templates can be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' THEN
    FOREACH c IN ARRAY v_frozen LOOP
      IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
        RAISE EXCEPTION 'Published message templates are immutable (%)', c USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (OLD.status = 'published' AND NEW.status = 'archived') THEN
      RAISE EXCEPTION 'A % message template cannot move to %', OLD.status, NEW.status USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER message_template_versions_immutable BEFORE UPDATE OR DELETE ON message_template_versions FOR EACH ROW EXECUTE FUNCTION message_template_version_immutable();
--> statement-breakpoint

-- ============================================================================ audit hash chain (BRD p13)
-- Each entry stores the previous entry's hash and the sha256 of (previous hash || canonical content),
-- where the canonical content is every column of the row except the two hashes, seq included, rendered
-- as jsonb text with time zone UTC (so the hash never depends on a session's TimeZone). Editing or
-- removing a row breaks the chain. seq is assigned after the chain lock is taken, so chain order and
-- seq order agree (prev_hash is the hash of the previous seq); the lock is held to commit.
CREATE OR REPLACE FUNCTION audit_log_hash(p_prev_hash text, p_entry audit_logs) RETURNS text
LANGUAGE sql STABLE SET TimeZone = 'UTC'
AS $$ SELECT encode(sha256(convert_to(coalesce(p_prev_hash, '') || (to_jsonb(p_entry) - 'hash' - 'prev_hash')::text, 'UTF8')), 'hex') $$;
--> statement-breakpoint
-- The chain spans every tenant, so the function reads in platform scope (SECURITY DEFINER plus
-- app.is_platform; FORCE RLS also applies to the owner).
CREATE OR REPLACE FUNCTION audit_logs_hash_chain() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET app.is_platform = 'on' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_logs_chain'));
  NEW.seq := nextval(pg_get_serial_sequence('audit_logs', 'seq'));
  SELECT hash INTO NEW.prev_hash FROM audit_logs ORDER BY seq DESC LIMIT 1;
  NEW.hash := audit_log_hash(NEW.prev_hash, NEW);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_hash_chain BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_hash_chain();
--> statement-breakpoint
-- Chain verification (S18 integrity check, restore checks T12): the seq of the first entry whose link or
-- hash does not match, or NULL when the whole chain verifies. Meaningful in platform or system scope
-- (a tenant sees only its own entries).
CREATE OR REPLACE FUNCTION audit_logs_first_broken_seq() RETURNS bigint
LANGUAGE sql STABLE SET TimeZone = 'UTC'
AS $$
  SELECT x.seq FROM (
    SELECT a.seq, a.prev_hash, a.hash, lag(a.hash) OVER (ORDER BY a.seq) AS expected_prev, audit_log_hash(a.prev_hash, a) AS expected_hash
    FROM audit_logs a
  ) x
  WHERE x.prev_hash IS DISTINCT FROM x.expected_prev OR x.hash IS DISTINCT FROM x.expected_hash
  ORDER BY x.seq
  LIMIT 1
$$;
--> statement-breakpoint
-- In company scope an entry is attributed to the signed-in user (or to no user, for system work on the
-- tenant's behalf), and a support entry names the grant that authorised it (BRD p5, S20).
CREATE OR REPLACE FUNCTION audit_logs_actor_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app_is_platform() THEN
    IF NEW.actor_user_id IS NOT NULL AND NEW.actor_user_id IS DISTINCT FROM app_user_id() THEN
      RAISE EXCEPTION 'Audit entries in company scope are attributed to the signed-in user' USING ERRCODE = '42501';
    END IF;
    IF NEW.actor_type = 'support' AND NEW.support_grant_id IS NULL THEN
      RAISE EXCEPTION 'Support actions must name the support grant' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_actor_guard BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_actor_guard();
--> statement-breakpoint

-- ============================================================================ reference counters
-- Gap-free human references (TX-, INV-, MSG-, Q- ...; per-tenant counters end with ":<company id>",
-- e.g. "issue.aud:<company id>"). Incremented in the caller's transaction. A tenant can only increment
-- platform-wide counters and its own; nobody outside platform scope can read, reset or delete them.
CREATE OR REPLACE FUNCTION next_reference(p_name text, p_prefix text, p_start integer DEFAULT 1) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET app.is_platform = 'on' AS $$
DECLARE
  -- The SET above changes only the platform flag: app_company_id() is still the caller's tenant.
  v_owner text := substring(p_name from ':([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$');
  v_value integer;
BEGIN
  IF v_owner IS NOT NULL AND app_company_id() IS NOT NULL AND v_owner::uuid IS DISTINCT FROM app_company_id() THEN
    RAISE EXCEPTION 'Reference counter % belongs to another company', p_name USING ERRCODE = '42501';
  END IF;
  INSERT INTO reference_counters (name, prefix, next_value) VALUES (p_name, p_prefix, p_start + 1)
  ON CONFLICT (name) DO UPDATE SET next_value = reference_counters.next_value + 1, updated_at = now()
  RETURNING next_value - 1 INTO v_value;
  RETURN v_value;
END $$;
--> statement-breakpoint
-- commercial.ts does not import platform.ts (job_runs), so this FK is declared here.
ALTER TABLE reconciliation_runs ADD CONSTRAINT reconciliation_runs_job_run_fk FOREIGN KEY (job_run_id) REFERENCES job_runs(id);
--> statement-breakpoint

-- ============================================================================ governance guards (BRD p2, p14, p17, p18)
-- Release readiness items (BRD p2 release gate, p18 decisions): content is frozen once submitted; an item
-- becomes approved only through a recorded approval decision of its current round, returns only through a
-- "review again" decision, and an approved item can only be revoked. Withdrawn and revoked items are final.
CREATE OR REPLACE FUNCTION release_readiness_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_content text[] := ARRAY['reference', 'kind', 'title', 'description', 'gate', 'subject_type', 'subject_id', 'subject_key', 'subject_label',
    'document_reference', 'required_approver_role', 'submission_no', 'requested_by', 'requested_at'];
  v_ok boolean;
  c text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('draft', 'pending_approval') OR NEW.approval_decision_id IS NOT NULL OR NEW.approved_at IS NOT NULL THEN
      RAISE EXCEPTION 'A readiness item starts as a draft or a submitted request' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status = 'pending_approval' AND NEW.submission_no <> 1 THEN
      RAISE EXCEPTION 'A new readiness request is submission 1' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.reference IS DISTINCT FROM OLD.reference OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Readiness item references and authors never change' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('withdrawn', 'revoked') THEN
    RAISE EXCEPTION 'A % readiness item cannot change', OLD.status USING ERRCODE = 'P0001';
  END IF;
  IF NOT (OLD.status = NEW.status
      OR (OLD.status IN ('draft', 'returned') AND NEW.status IN ('pending_approval', 'withdrawn'))
      OR (OLD.status = 'pending_approval' AND NEW.status IN ('approved', 'returned', 'withdrawn'))
      OR (OLD.status = 'approved' AND NEW.status = 'revoked')) THEN
    RAISE EXCEPTION 'A readiness item cannot move from % to %', OLD.status, NEW.status USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status IN ('pending_approval', 'approved') THEN
    FOREACH c IN ARRAY v_content LOOP
      IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
        RAISE EXCEPTION 'A submitted readiness item cannot be edited (%)', c USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;
  IF OLD.status = 'approved' AND (NEW.approval_decision_id IS DISTINCT FROM OLD.approval_decision_id OR NEW.approved_at IS DISTINCT FROM OLD.approved_at) THEN
    RAISE EXCEPTION 'The approval of a readiness item cannot be changed; revoke it instead' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'pending_approval' AND OLD.status <> 'pending_approval' AND NEW.submission_no <> OLD.submission_no + 1 THEN
    RAISE EXCEPTION 'Each submission of a readiness item starts a new round' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status IN ('draft', 'returned') AND NEW.submission_no <> OLD.submission_no THEN
    RAISE EXCEPTION 'The submission round changes only when the item is submitted' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'approved' AND OLD.status = 'pending_approval' THEN
    SELECT EXISTS (SELECT 1 FROM release_readiness_decisions d WHERE d.id = NEW.approval_decision_id AND d.item_id = NEW.id
      AND d.submission_no = NEW.submission_no AND d.decision IN ('approved', 'approved_with_changes')) INTO v_ok;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'A readiness item is approved only by a recorded approval decision of its current round' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.status = 'returned' AND OLD.status = 'pending_approval' THEN
    SELECT EXISTS (SELECT 1 FROM release_readiness_decisions d WHERE d.item_id = NEW.id AND d.submission_no = NEW.submission_no
      AND d.decision = 'review_again') INTO v_ok;
    IF NOT v_ok OR NEW.approval_decision_id IS NOT NULL THEN
      RAISE EXCEPTION 'A readiness item is returned only by a recorded "review again" decision' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER release_readiness_items_guard BEFORE INSERT OR UPDATE ON release_readiness_items FOR EACH ROW EXECUTE FUNCTION release_readiness_items_guard();
--> statement-breakpoint
-- A decision belongs to the current round of an item awaiting approval and names that round's requester;
-- release_readiness_decisions_second_person_ck keeps the decider and the requester apart.
CREATE OR REPLACE FUNCTION release_readiness_decision_independent() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
  v_round integer;
  v_requester uuid;
BEGIN
  SELECT status, submission_no, requested_by INTO v_status, v_round, v_requester FROM release_readiness_items WHERE id = NEW.item_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'pending_approval' THEN
    RAISE EXCEPTION 'Only readiness items awaiting approval can be decided' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.submission_no IS DISTINCT FROM v_round THEN
    RAISE EXCEPTION 'The decision does not match the current submission round' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.requested_by IS DISTINCT FROM v_requester THEN
    RAISE EXCEPTION 'The decision must name the requester of the round' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER release_readiness_decisions_independent BEFORE INSERT ON release_readiness_decisions FOR EACH ROW EXECUTE FUNCTION release_readiness_decision_independent();
--> statement-breakpoint
-- Terms of use text is frozen once published (BRD p2: acceptances bind to the exact version and hash).
-- Published versions are superseded or retired, never edited, reopened or deleted.
CREATE OR REPLACE FUNCTION terms_document_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_frozen text[] := ARRAY['kind', 'audience', 'version_no', 'title', 'body', 'body_sha256', 'change_note', 'based_on_version_id',
    'requires_reacceptance', 'effective_from', 'created_by', 'published_by', 'published_at'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft terms can be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' THEN
    FOREACH c IN ARRAY v_frozen LOOP
      IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
        RAISE EXCEPTION 'Published terms are immutable (%)', c USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
    IF OLD.status = 'retired' AND (to_jsonb(NEW) - ARRAY['updated_at', 'row_version']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['updated_at', 'row_version']) THEN
      RAISE EXCEPTION 'Retired terms cannot change' USING ERRCODE = 'P0001';
    END IF;
    IF NOT (NEW.status = OLD.status OR (OLD.status = 'published' AND NEW.status IN ('superseded', 'retired')) OR (OLD.status = 'superseded' AND NEW.status = 'retired')) THEN
      RAISE EXCEPTION 'Terms cannot move from % to %', OLD.status, NEW.status USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER terms_documents_immutable BEFORE UPDATE OR DELETE ON terms_documents FOR EACH ROW EXECUTE FUNCTION terms_document_immutable();
--> statement-breakpoint
-- An acceptance records the exact text the user saw: only published versions, with their hash.
CREATE OR REPLACE FUNCTION terms_acceptance_matches_version() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
  v_hash text;
BEGIN
  SELECT status, body_sha256 INTO v_status, v_hash FROM terms_documents WHERE id = NEW.terms_document_id;
  IF v_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'Only the published terms can be accepted' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.body_sha256 IS DISTINCT FROM v_hash THEN
    RAISE EXCEPTION 'The accepted text does not match the published terms' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER terms_acceptances_version_guard BEFORE INSERT ON terms_acceptances FOR EACH ROW EXECUTE FUNCTION terms_acceptance_matches_version();
--> statement-breakpoint
-- Pilot baselines (BRD p2): a decided baseline is fixed; an approved one can only be superseded.
CREATE OR REPLACE FUNCTION pilot_measure_baselines_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_supersession text[] := ARRAY['status', 'superseded_by_id', 'superseded_at', 'updated_at', 'row_version'];
BEGIN
  IF OLD.status IN ('rejected', 'superseded') THEN
    RAISE EXCEPTION 'A % pilot baseline cannot change', OLD.status USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'approved' THEN
    IF NEW.status NOT IN ('approved', 'superseded') OR (to_jsonb(NEW) - v_supersession) IS DISTINCT FROM (to_jsonb(OLD) - v_supersession) THEN
      RAISE EXCEPTION 'An approved pilot baseline is fixed; record a new baseline to supersede it' USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.status = 'superseded' THEN
    RAISE EXCEPTION 'Only an approved pilot baseline can be superseded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER pilot_measure_baselines_guard BEFORE UPDATE ON pilot_measure_baselines FOR EACH ROW EXECUTE FUNCTION pilot_measure_baselines_guard();
--> statement-breakpoint
-- Product data licences (BRD p17): terms are fixed once active; an active licence can only be revoked;
-- pending licences may be corrected or deleted.
CREATE OR REPLACE FUNCTION product_data_licences_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_revocation text[] := ARRAY['status', 'revoked_by', 'revoked_at', 'revoked_reason', 'updated_at', 'row_version'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'An active or revoked licence is kept; revoke it instead' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'A revoked licence cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'active' AND (NEW.status NOT IN ('active', 'revoked') OR (to_jsonb(NEW) - v_revocation) IS DISTINCT FROM (to_jsonb(OLD) - v_revocation)) THEN
    RAISE EXCEPTION 'The terms of an active licence are fixed; revoke it and record a new one' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'pending' AND NEW.status = 'revoked' THEN
    RAISE EXCEPTION 'A pending licence is deleted, not revoked' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER product_data_licences_guard BEFORE UPDATE OR DELETE ON product_data_licences FOR EACH ROW EXECUTE FUNCTION product_data_licences_guard();
--> statement-breakpoint

-- ============================================================================ wave 3b guards (BRD p8, p10-p11, p14, p18)
-- signatures.privacy_notice_id: platform.ts imports outputs.ts, so this FK is declared here (BRD p14-45).
ALTER TABLE signatures ADD CONSTRAINT signatures_privacy_notice_fk FOREIGN KEY (privacy_notice_id) REFERENCES terms_documents(id);
--> statement-breakpoint
-- The customer's signature records the customer privacy notice that was in force, never another document.
CREATE OR REPLACE FUNCTION signatures_privacy_notice_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_kind text;
  v_audience text;
  v_status text;
BEGIN
  IF NEW.privacy_notice_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT kind, audience, status INTO v_kind, v_audience, v_status FROM terms_documents WHERE id = NEW.privacy_notice_id;
  IF v_kind IS DISTINCT FROM 'privacy_notice' OR v_audience IS DISTINCT FROM 'customers' OR v_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'A signature records the published customer privacy notice only' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER signatures_privacy_notice_guard BEFORE INSERT ON signatures FOR EACH ROW EXECUTE FUNCTION signatures_privacy_notice_guard();
--> statement-breakpoint
-- Recovery grants (BRD p8-39): who may recover what, from which device, until when and why never changes;
-- the upload count only grows; closed, expired and revoked grants are final. Grants are never deleted.
CREATE OR REPLACE FUNCTION evidence_recovery_grants_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_frozen text[] := ARRAY['company_id', 'user_id', 'membership_id', 'device_id', 'job_id', 'reason', 'expires_at', 'max_assets', 'granted_by',
    'granted_by_membership_id', 'idempotency_key', 'created_at'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Recovery grants are kept; revoke the grant instead' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status <> 'active' THEN
    RAISE EXCEPTION 'A % recovery grant cannot change', OLD.status USING ERRCODE = 'P0001';
  END IF;
  FOREACH c IN ARRAY v_frozen LOOP
    IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
      RAISE EXCEPTION 'Recovery grant terms are fixed (%)', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NEW.uploaded_count < OLD.uploaded_count THEN
    RAISE EXCEPTION 'The recovered upload count never decreases' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER evidence_recovery_grants_guard BEFORE UPDATE OR DELETE ON evidence_recovery_grants FOR EACH ROW EXECUTE FUNCTION evidence_recovery_grants_guard();
--> statement-breakpoint
-- Signature-order exceptions (BRD p10-13): only for the customer's request of the same job, created pending;
-- the request content never changes; pending -> approved | rejected | withdrawn | revoked, approved -> revoked;
-- the decision is recorded once; decided rows are final. Never deleted.
CREATE OR REPLACE FUNCTION signature_order_exceptions_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_role text;
  v_job uuid;
  v_frozen text[] := ARRAY['company_id', 'job_id', 'signature_request_id', 'job_version', 'reason_code', 'note', 'requested_by',
    'requested_by_membership_id', 'requested_at', 'idempotency_key'];
  c text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Signature-order exceptions are kept; withdraw or revoke them instead' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'A signature-order exception starts pending approval' USING ERRCODE = 'P0001';
    END IF;
    SELECT signer_role, job_id INTO v_role, v_job FROM signature_requests WHERE id = NEW.signature_request_id;
    IF v_role IS DISTINCT FROM 'customer' OR v_job IS DISTINCT FROM NEW.job_id THEN
      RAISE EXCEPTION 'A signature-order exception applies to the customer request of the same job' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  FOREACH c IN ARRAY v_frozen LOOP
    IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
      RAISE EXCEPTION 'The exception request is fixed (%)', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF OLD.status IN ('rejected', 'withdrawn', 'revoked') THEN
    RAISE EXCEPTION 'A % signature-order exception cannot change', OLD.status USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected', 'withdrawn', 'revoked'))
       OR (OLD.status = 'approved' AND NEW.status = 'revoked')) THEN
    RAISE EXCEPTION 'A signature-order exception cannot move from % to %', OLD.status, NEW.status USING ERRCODE = 'P0001';
  END IF;
  IF OLD.decided_at IS NOT NULL AND (NEW.decided_by, NEW.decided_by_membership_id, NEW.decided_at, NEW.decision_note)
     IS DISTINCT FROM (OLD.decided_by, OLD.decided_by_membership_id, OLD.decided_at, OLD.decision_note) THEN
    RAISE EXCEPTION 'The exception decision is recorded once' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER signature_order_exceptions_guard BEFORE INSERT OR UPDATE OR DELETE ON signature_order_exceptions FOR EACH ROW
  EXECUTE FUNCTION signature_order_exceptions_guard();
--> statement-breakpoint
-- A signature request names only an approved exception raised for that same request.
CREATE OR REPLACE FUNCTION signature_requests_order_exception_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
  v_request uuid;
BEGIN
  IF NEW.order_exception_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.order_exception_id IS NOT DISTINCT FROM OLD.order_exception_id) THEN
    RETURN NEW;
  END IF;
  SELECT status, signature_request_id INTO v_status, v_request FROM signature_order_exceptions WHERE id = NEW.order_exception_id;
  IF v_status IS DISTINCT FROM 'approved' OR v_request IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'Only an approved exception of this request allows customer-first signing' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER signature_requests_order_exception_guard BEFORE INSERT OR UPDATE OF order_exception_id ON signature_requests FOR EACH ROW
  EXECUTE FUNCTION signature_requests_order_exception_guard();
--> statement-breakpoint
-- Manual estimate reconciliation (BRD p11-18): a snapshot enters pending_review only when created; the
-- second review is recorded once; a rejected reconciliation is final.
CREATE OR REPLACE FUNCTION stc_estimates_review_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'rejected' AND NEW.status IS DISTINCT FROM 'rejected' THEN
    RAISE EXCEPTION 'A rejected reconciliation cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'pending_review' AND OLD.status IS DISTINCT FROM 'pending_review' THEN
    RAISE EXCEPTION 'Only a new manual reconciliation awaits second review' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.second_reviewed_at IS NOT NULL AND (NEW.second_reviewer_id, NEW.second_reviewed_at, NEW.rejection_reason)
     IS DISTINCT FROM (OLD.second_reviewer_id, OLD.second_reviewed_at, OLD.rejection_reason) THEN
    RAISE EXCEPTION 'The second review is recorded once' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER stc_estimates_review_guard BEFORE UPDATE ON stc_estimates FOR EACH ROW EXECUTE FUNCTION stc_estimates_review_guard();
--> statement-breakpoint

-- ============================================================================ privacy, holds and quarantine (BRD p13, p14)
-- A personal-data request keeps what was asked; a decision is recorded once; closed requests change only
-- through their download file (created, counted, expired).
CREATE OR REPLACE FUNCTION privacy_requests_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_identity text[] := ARRAY['id', 'company_id', 'reference', 'kind', 'source', 'customer_id', 'received_at', 'received_channel', 'recorded_by', 'created_at'];
  v_file text[] := ARRAY['package_storage_key', 'package_sha256', 'package_byte_size', 'package_expires_at', 'package_download_count', 'updated_at', 'row_version'];
  c text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT (NEW.status = 'received' OR (NEW.source = 'retention' AND NEW.status = 'awaiting_approval')) OR NEW.approved_by IS NOT NULL THEN
      RAISE EXCEPTION 'A personal-data request starts before approval' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  FOREACH c IN ARRAY v_identity LOOP
    IF to_jsonb(NEW) -> c IS DISTINCT FROM to_jsonb(OLD) -> c THEN
      RAISE EXCEPTION 'privacy_requests.% cannot be changed', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF OLD.status IN ('completed', 'rejected', 'withdrawn') AND (to_jsonb(NEW) - v_file) IS DISTINCT FROM (to_jsonb(OLD) - v_file) THEN
    RAISE EXCEPTION 'A closed personal-data request is final' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.approved_by IS NOT NULL
     AND (NEW.approved_by, NEW.approved_at, NEW.correction) IS DISTINCT FROM (OLD.approved_by, OLD.approved_at, OLD.correction) THEN
    RAISE EXCEPTION 'An approval is recorded once' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'approved' AND OLD.status NOT IN ('awaiting_approval', 'approved') THEN
    RAISE EXCEPTION 'Only a submitted request can be approved' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status = 'completed' AND OLD.status NOT IN ('approved', 'completed') THEN
    RAISE EXCEPTION 'Only an approved request can be completed' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER privacy_requests_guard BEFORE INSERT OR UPDATE ON privacy_requests FOR EACH ROW EXECUTE FUNCTION privacy_requests_guard();
--> statement-breakpoint
CREATE TRIGGER legal_holds_guard BEFORE UPDATE OR DELETE ON legal_holds FOR EACH ROW
  EXECUTE FUNCTION reject_changes_except('released_by', 'released_at', 'release_reason', 'updated_at', 'row_version');
--> statement-breakpoint
CREATE TRIGGER legal_holds_released_final BEFORE UPDATE ON legal_holds FOR EACH ROW
  WHEN (OLD.released_at IS NOT NULL) EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
CREATE TRIGGER quarantined_files_guard BEFORE UPDATE OR DELETE ON quarantined_files FOR EACH ROW
  EXECUTE FUNCTION reject_changes_except('status', 'release_scan_id', 'resolved_by', 'resolved_at', 'resolution_note', 'updated_at', 'row_version');
--> statement-breakpoint
CREATE TRIGGER quarantined_files_resolved_final BEFORE UPDATE ON quarantined_files FOR EACH ROW
  WHEN (OLD.status <> 'quarantined') EXECUTE FUNCTION reject_mutation();
--> statement-breakpoint
-- De-identification is final and never happens while a legal hold covers the customer or one of their jobs.
CREATE OR REPLACE FUNCTION customers_deidentify_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.deidentified_at IS NOT NULL THEN
    RAISE EXCEPTION 'A de-identified customer cannot be changed' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.deidentified_at IS NOT NULL AND EXISTS (
       SELECT 1 FROM legal_holds h
       WHERE h.company_id = NEW.company_id AND h.released_at IS NULL
         AND (h.customer_id = NEW.id OR h.job_id IN (SELECT j.id FROM jobs j WHERE j.customer_id = NEW.id))) THEN
    RAISE EXCEPTION 'A legal hold covers this customer' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER customers_deidentify_guard BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION customers_deidentify_guard();
--> statement-breakpoint

-- ============================================================================ same-company references
-- Foreign-key checks bypass RLS, so a tenant could otherwise attach its rows to another tenant's job,
-- member, customer or payment (and block the victim through job-keyed unique indexes). For every
-- single-column, non-deferrable FK from a table with company_id to a table with NOT NULL company_id,
-- same_company_guard() checks that the referenced row belongs to the referencing row's company
-- (skipped when the referencing company_id is NULL, e.g. platform-wide audit rows). A missing row and
-- another tenant's row fail with the same error, so ids of other tenants cannot be probed. Runs in
-- system scope so tenant-private parents are found. Deferrable FKs (written out of order in one
-- transaction) are composite with the same table or guarded by their own checks. Arguments per FK:
-- column, referenced table, referenced column, referenced column type.
CREATE OR REPLACE FUNCTION same_company_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public SET app.is_platform = 'on' SET app.user_id = '' AS $$
DECLARE
  n jsonb := to_jsonb(NEW);
  o jsonb;
  v_company uuid := (n ->> 'company_id')::uuid;
  v_found uuid;
  i integer := 0;
BEGIN
  IF v_company IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    o := to_jsonb(OLD);
  END IF;
  WHILE i < TG_NARGS LOOP
    IF n ->> TG_ARGV[i] IS NOT NULL
       AND (TG_OP = 'INSERT' OR o -> TG_ARGV[i] IS DISTINCT FROM n -> TG_ARGV[i] OR o -> 'company_id' IS DISTINCT FROM n -> 'company_id') THEN
      v_found := NULL;
      EXECUTE format('SELECT company_id FROM %I WHERE %I = $1::%s', TG_ARGV[i + 1], TG_ARGV[i + 2], TG_ARGV[i + 3]) INTO v_found USING n ->> TG_ARGV[i];
      IF v_found IS DISTINCT FROM v_company THEN
        RAISE EXCEPTION '%.% must reference a record of the same company', TG_TABLE_NAME, TG_ARGV[i] USING ERRCODE = '23503';
      END IF;
    END IF;
    i := i + 4;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT src.relname AS tbl,
           array_agg(format('%L, %L, %L, %L', a.attname, dst.relname, fa.attname, format_type(fa.atttypid, fa.atttypmod)) ORDER BY c.conname) AS args
    FROM pg_constraint c
    JOIN pg_class src ON src.oid = c.conrelid
    JOIN pg_class dst ON dst.oid = c.confrelid
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    JOIN pg_attribute fa ON fa.attrelid = c.confrelid AND fa.attnum = c.confkey[1]
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace AND cardinality(c.conkey) = 1 AND NOT c.condeferrable
      AND a.attname <> 'company_id'
      AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.conrelid AND x.attname = 'company_id' AND NOT x.attisdropped)
      AND EXISTS (SELECT 1 FROM pg_attribute y WHERE y.attrelid = c.confrelid AND y.attname = 'company_id' AND y.attnotnull AND NOT y.attisdropped)
    GROUP BY src.relname
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION same_company_guard(%s)',
      r.tbl || '_same_company', r.tbl, array_to_string(r.args, ', '));
  END LOOP;
END $$;
