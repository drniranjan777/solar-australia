/**
 * Row-level security coverage (BRD p13-p15). Migrates an in-memory PGlite database with the real
 * migrations and checks the catalogue, so a table added without a policy, a tenant table whose policy
 * ignores the tenant, a customer-evidence table readable by platform users, a tenant FK without its
 * same-company guard, or a lost append-only trigger fails the build. Behavioural checks cover the
 * guards: role scope, identity takeover, sign-in tokens, cross-tenant references, commercial
 * settlement, outbox, reference counters, checklist instances (T01), refunds, audit hash chain, delta
 * billing agreement, invoice issuer and immutable evidence packs (wave 3c).
 */
import 'reflect-metadata';
import { sql } from 'drizzle-orm';
import { type Actor, RequestContext } from '../src/common/context/request-context';
import { overrideConfig } from '../src/config/env';
import { ReferenceService, tenantCounter } from '../src/core/references/reference.service';
import { DbService } from '../src/database/db.service';
import type { Tx } from '../src/database/db.types';
import { runMigrations } from '../src/database/migrate';
import { rowsOf } from '../src/database/rows';
import { seedReference } from '../src/database/seed/reference';
import { PLATFORM_SETTINGS } from '../src/database/seed/reference/platform-settings';

/**
 * Tables deliberately without row-level security. Keep this list short and justify every entry.
 */
const NO_RLS_ALLOWLIST = new Set<string>([
  // Empty: reference_counters is platform-only and incremented through next_reference().
]);

/**
 * Customer PII and customer evidence: tenant and system scope only (BRD p4: no routine platform access
 * to customer evidence; support goes through a grant in tenant scope).
 */
const TENANT_PRIVATE = [
  'customers',
  'sites',
  'site_pin_history',
  'field_check_ins',
  'site_review_requests',
  'task_attempts',
  'task_attempt_items',
  'upload_sessions',
  'upload_session_parts',
  'evidence_assets',
  'capture_events',
  'serial_records',
  'review_issues',
  'review_decisions',
  'evidence_exports',
  'evidence_export_items',
  'job_declarations',
  'signature_requests',
  'signing_tokens',
  'signatures',
  'job_documents',
  'report_exports',
  'signature_order_exceptions',
  'privacy_requests',
  'privacy_request_events',
  'legal_holds',
  'lawful_access_log',
  'file_scans',
  'quarantined_files',
];

/** Settlement records the tenant reads and only platform or system scope writes. */
const TENANT_READ_ONLY = ['credit_adjustments', 'refunds', 'invoices', 'invoice_lines', 'pilot_measure_baselines'];

/**
 * Tables with a NOT NULL company_id whose policies intentionally do not admit the tenant.
 */
const PLATFORM_ONLY_TENANT_TABLES = new Set([
  // S23: status history carries the platform-only internal note; the company sees companies.suspended_reason.
  'company_status_history',
]);

/** Append-only tables: every UPDATE and DELETE is rejected by a reject_mutation() trigger. */
const APPEND_ONLY = [
  'privacy_request_events',
  'lawful_access_log',
  'reminder_dispatches',
  'file_scans',
  'credit_ledger_entries',
  'audit_logs',
  'review_decisions',
  'job_state_history',
  'site_pin_history',
  'company_status_history',
  'consent_records',
  'support_access_events',
  'invoice_lines',
  'product_verifications',
  'master_approvals',
  'job_material_changes',
  'job_reassignments',
  'job_reassignment_items',
  'site_review_requests',
  'job_package_downloads',
  'task_attempt_items',
  'capture_events',
  'review_bulk_decisions',
  'evidence_export_items',
  'signing_renewal_requests',
  'stc_estimate_components',
  'file_access_log',
  'location_access_log',
  'release_readiness_decisions',
  'terms_acceptances',
  'job_external_status_events',
];

/** Other integrity triggers that must exist (table -> trigger name). */
const REQUIRED_TRIGGERS: Array<[string, string]> = [
  ['field_check_ins', 'field_check_ins_append_only'],
  ['stc_rule_test_runs', 'stc_rule_test_runs_append_only'],
  ['evidence_assets', 'evidence_assets_immutable'],
  ['serial_records', 'serial_records_immutable'],
  ['task_attempts', 'task_attempts_immutable'],
  ['signatures', 'signatures_immutable'],
  ['job_declarations', 'job_declarations_immutable'],
  ['stc_estimates', 'stc_estimates_immutable'],
  ['role_permissions', 'role_permissions_scope_guard'],
  ['membership_roles', 'membership_roles_scope_guard'],
  ['platform_memberships', 'platform_memberships_role_guard'],
  ['companies', 'companies_tenant_guard'],
  ['support_grants', 'support_grants_tenant_guard'],
  ['plan_versions', 'plan_versions_no_overlap'],
  ['plan_versions', 'plan_versions_lock'],
  ['company_subscriptions', 'company_subscriptions_no_overlap'],
  ['stc_rule_versions', 'stc_rule_versions_no_overlap'],
  ['stc_rule_versions', 'stc_rule_versions_immutable'],
  ['stc_rule_test_cases', 'stc_rule_test_cases_guard'],
  ['task_definitions', 'task_definitions_published_immutable'],
  ['task_dependencies', 'task_dependencies_published_immutable'],
  ['task_assignment_groups', 'task_assignment_groups_published_immutable'],
  ['task_dependencies', 'task_dependencies_no_cycle'],
  ['template_versions', 'template_versions_lifecycle_guard'],
  ['task_library_items', 'task_library_items_code_immutable'],
  ['product_versions', 'product_versions_immutable'],
  ['products', 'products_bump_catalogue_revision'],
  ['catalogue_import_rows', 'catalogue_import_rows_frozen'],
  ['declaration_templates', 'declaration_templates_immutable'],
  ['master_approvals', 'master_approvals_independent'],
  ['fee_quotes', 'fee_quotes_immutable'],
  ['invoices', 'invoices_immutable'],
  ['payments', 'payments_immutable'],
  ['payment_webhook_events', 'payment_webhook_events_immutable'],
  ['jobs', 'jobs_number_immutable'],
  ['jobs', 'jobs_status_transition_guard'],
  ['job_team', 'job_team_credential_frozen'],
  ['field_submissions', 'field_submissions_immutable'],
  ['job_template_migrations', 'job_template_migrations_final'],
  ['message_template_versions', 'message_template_versions_immutable'],
  ['release_readiness_items', 'release_readiness_items_guard'],
  ['release_readiness_items', 'release_readiness_items_no_delete'],
  ['release_readiness_decisions', 'release_readiness_decisions_independent'],
  ['terms_documents', 'terms_documents_immutable'],
  ['terms_acceptances', 'terms_acceptances_version_guard'],
  ['pilot_measure_baselines', 'pilot_measure_baselines_guard'],
  ['pilot_measure_baselines', 'pilot_measure_baselines_no_delete'],
  ['product_data_licences', 'product_data_licences_guard'],
  ['audit_logs', 'audit_logs_hash_chain'],
  ['billing_events', 'billing_events_no_delete'],
  ['refunds', 'refunds_no_delete'],
  ['users', 'users_tenant_guard'],
  ['memberships', 'memberships_tenant_guard'],
  ['auth_tokens', 'auth_tokens_tenant_guard'],
  ['company_subscriptions', 'company_subscriptions_tenant_guard'],
  ['company_credit_balances', 'company_credit_balances_tenant_guard'],
  ['credit_ledger_entries', 'credit_ledger_entries_tenant_guard'],
  ['credit_purchases', 'credit_purchases_immutable'],
  ['credit_purchases', 'credit_purchases_tenant_guard'],
  ['credit_reservations', 'credit_reservations_guard'],
  ['billing_events', 'billing_events_guard'],
  ['payments', 'payments_tenant_guard'],
  ['refunds', 'refunds_guard'],
  ['credit_adjustments', 'credit_adjustments_guard'],
  ['job_tasks', 'job_tasks_instance_guard'],
  ['jobs', 'jobs_template_version_guard'],
  ['evidence_exports', 'evidence_exports_immutable'],
  ['job_documents', 'job_documents_immutable'],
  ['audit_logs', 'audit_logs_actor_guard'],
  // Wave 3b (BRD p8-39, p10-13, p11-18, p14-45).
  ['evidence_recovery_grants', 'evidence_recovery_grants_guard'],
  ['signature_order_exceptions', 'signature_order_exceptions_guard'],
  ['signature_requests', 'signature_requests_order_exception_guard'],
  ['signatures', 'signatures_privacy_notice_guard'],
  ['stc_estimates', 'stc_estimates_review_guard'],
  // Wave 3c (BRD p10 versioned packs, p12-20 delta agreement, T11).
  ['report_exports', 'report_exports_guard'],
];

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const UA = '33333333-3333-4333-8333-333333333333';
const UB = '44444444-4444-4444-8444-444444444444';
const MA = '55555555-5555-4555-8555-555555555555';
const MB = '66666666-6666-4666-8666-666666666666';
/** A contractor who belongs to both companies. */
const US = '88888888-8888-4888-8888-888888888888';
/** Platform staff. */
const UP = '99999999-9999-4999-8999-999999999999';

const platformActor = (userId: string): Actor => ({
  userId,
  sessionId: 'session-platform',
  surface: 'platform',
  email: 'ops@solara.example',
  name: 'Platform operator',
  permissions: new Map(),
});

const pgMessage = (e: unknown): string => {
  const err = e as { cause?: { message?: string }; message?: string };
  return err.cause?.message ?? err.message ?? String(e);
};
async function expectDbError(p: Promise<unknown>, pattern: RegExp): Promise<void> {
  let error: unknown;
  try {
    await p;
  } catch (e) {
    error = e;
  }
  expect(error).toBeDefined();
  expect(pgMessage(error)).toMatch(pattern);
}

describe('database RLS coverage and integrity guards', () => {
  let db: DbService;
  const q = async (query: ReturnType<typeof sql>) => rowsOf(await (await db.raw()).execute(query));

  beforeAll(async () => {
    overrideConfig({ DATABASE_URL: 'pglite://memory' });
    db = new DbService();
    await runMigrations(db);
    await seedReference(db);
    // Fixtures are written in system scope: the tenant guards fail closed for unscoped sessions.
    await db.systemTx(async (tx) => {
      await tx.execute(
        sql`insert into companies (id, code, legal_name, trading_name, status, timezone) values (${A}, 'AU-001', 'Sun Pty Ltd', 'SunCo', 'active', 'Australia/Melbourne'), (${B}, 'AU-002', 'Bright Pty Ltd', 'Bright', 'active', 'Australia/Sydney')`,
      );
      await tx.execute(
        sql`insert into users (id, email, mobile, first_name, last_name, status, password_hash) values
          (${UA}, 'ava@sunco.example', '+61412345678', 'Ava', 'Nguyen', 'active', 'hash-a'),
          (${UB}, 'ben@bright.example', null, 'Ben', 'Ross', 'active', 'hash-b'),
          (${US}, 'sam@contractor.example', null, 'Sam', 'Lee', 'active', 'hash-s'),
          (${UP}, 'ops@solara.example', null, 'Pat', 'Ops', 'active', 'hash-p')`,
      );
      await tx.execute(
        sql`insert into memberships (id, company_id, user_id, status) values (${MA}, ${A}, ${UA}, 'active'), (${MB}, ${B}, ${UB}, 'active'), (gen_random_uuid(), ${A}, ${US}, 'active'), (gen_random_uuid(), ${B}, ${US}, 'active')`,
      );
      await tx.execute(
        sql`insert into platform_memberships (user_id, role_id, status) select ${UP}, id, 'active' from roles where scope = 'platform' and code = 'platform_admin'`,
      );
    });
  });

  /** Runs fn as a signed-in platform user (platform scope with a user: not system scope). */
  const asPlatformUser = <T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> =>
    RequestContext.run({ actor: platformActor(userId) }, () => db.platformTx(fn));

  afterAll(async () => {
    await db.onModuleDestroy();
  });

  describe('catalogue', () => {
    let tables: Array<{ name: string; rls: boolean; forced: boolean; policies: number }>;

    beforeAll(async () => {
      tables = (await q(sql`
        select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
               (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p')
        order by c.relname`)) as typeof tables;
    });

    it('finds the integrated schema', () => {
      expect(tables.length).toBeGreaterThan(100);
    });

    it('enables and forces RLS with at least one policy on every table outside the allowlist', () => {
      const missing = tables.filter((t) => !NO_RLS_ALLOWLIST.has(t.name) && !(t.rls && t.forced && t.policies > 0)).map((t) => t.name);
      expect(missing).toEqual([]);
    });

    it('hides customer PII and evidence from platform users (tenant-private policies)', async () => {
      const policies = (await q(sql`
        select tablename as name, coalesce(qual, '') || ' ' || coalesce(with_check, '') as expr from pg_policies where schemaname = 'public'`)) as Array<{
        name: string;
        expr: string;
      }>;
      for (const table of TENANT_PRIVATE) {
        const own = policies.filter((p) => p.name === table);
        expect({ table, policies: own.length }).toEqual({ table, policies: 1 });
        expect(own[0].expr).toContain('app_is_system()');
        expect(own[0].expr).not.toContain('app_is_platform()');
      }
    });

    it('keeps settlement records read-only for tenants', async () => {
      for (const table of TENANT_READ_ONLY) {
        const writes = (await q(sql`
          select cmd, coalesce(qual, '') || ' ' || coalesce(with_check, '') as expr from pg_policies
          where schemaname = 'public' and tablename = ${table} and cmd <> 'SELECT'`)) as Array<{ cmd: string; expr: string }>;
        expect(writes.length).toBeGreaterThanOrEqual(3);
        for (const w of writes) expect({ table, expr: w.expr }).toEqual({ table, expr: expect.not.stringContaining('app_company_id()') });
      }
    });

    it('guards every foreign key between tenant tables with a same-company trigger', async () => {
      const expected = (await q(sql`
        select distinct src.relname as name
        from pg_constraint c
        join pg_class src on src.oid = c.conrelid
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        where c.contype = 'f' and c.connamespace = 'public'::regnamespace and cardinality(c.conkey) = 1 and not c.condeferrable
          and a.attname <> 'company_id'
          and exists (select 1 from pg_attribute x where x.attrelid = c.conrelid and x.attname = 'company_id')
          and exists (select 1 from pg_attribute y where y.attrelid = c.confrelid and y.attname = 'company_id' and y.attnotnull)`)) as Array<{ name: string }>;
      expect(expected.length).toBeGreaterThan(50);
      const triggers = new Set(
        ((await q(sql`select c.relname as name from pg_trigger t join pg_class c on c.oid = t.tgrelid where t.tgname = c.relname || '_same_company'`)) as Array<{
          name: string;
        }>).map((r) => r.name),
      );
      expect(expected.map((r) => r.name).filter((n) => !triggers.has(n))).toEqual([]);
    });

    it('declares a CHECK for every enum column (status vocabularies are enforced by the database)', async () => {
      const r = await q(sql`select count(*)::int as n from pg_constraint where contype = 'c' and conname like '%\_enum'`);
      expect(r[0].n).toBeGreaterThan(250);
    });

    it('keeps the allowlist current (every entry exists and really has no RLS)', () => {
      for (const name of NO_RLS_ALLOWLIST) {
        const t = tables.find((x) => x.name === name);
        expect(t).toBeDefined();
        expect(t!.rls).toBe(false);
      }
    });

    it('scopes every table with a NOT NULL company_id to the tenant through app_company_id()', async () => {
      const tenantTables = (await q(sql`
        select table_name as name from information_schema.columns
        where table_schema = 'public' and column_name = 'company_id' and is_nullable = 'NO'`)) as Array<{ name: string }>;
      expect(tenantTables.length).toBeGreaterThan(60);
      const scoped = (await q(sql`
        select distinct tablename as name from pg_policies
        where schemaname = 'public' and (coalesce(qual, '') like '%app_company_id()%' or coalesce(with_check, '') like '%app_company_id()%')`)) as Array<{
        name: string;
      }>;
      const scopedSet = new Set(scoped.map((r) => r.name));
      const unscoped = tenantTables.map((t) => t.name).filter((n) => !scopedSet.has(n) && !PLATFORM_ONLY_TENANT_TABLES.has(n));
      expect(unscoped).toEqual([]);
      for (const name of PLATFORM_ONLY_TENANT_TABLES) expect(tenantTables.map((t) => t.name)).toContain(name);
    });

    it('protects every tenant table from moving rows between companies', async () => {
      const missing = (await q(sql`
        select c.table_name as name from information_schema.columns c
        where c.table_schema = 'public' and c.column_name = 'company_id'
          and not exists (select 1 from information_schema.triggers t where t.event_object_table = c.table_name and t.trigger_name = c.table_name || '_company_immutable')`)) as Array<{
        name: string;
      }>;
      expect(missing.map((r) => r.name)).toEqual([]);
    });

    it.each(APPEND_ONLY)('keeps %s append-only', async (table) => {
      const r = await q(sql`
        select t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
        where c.relname = ${table} and t.tgname = ${`${table}_append_only`} and p.proname = 'reject_mutation' and not t.tgisinternal`);
      expect(r).toHaveLength(1);
    });

    it.each(REQUIRED_TRIGGERS)('has trigger on %s: %s', async (table, trigger) => {
      const r = await q(sql`select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relname = ${table} and t.tgname = ${trigger}`);
      expect(r).toHaveLength(1);
    });

    it('names only existing columns in column-list triggers', async () => {
      const triggers = (await q(sql`
        select c.relname as table, t.tgname as trigger, encode(t.tgargs, 'escape') as args
        from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
        where p.proname in ('reject_changes_to', 'reject_changes_except') and not t.tgisinternal`)) as Array<{ table: string; trigger: string; args: string }>;
      expect(triggers.length).toBeGreaterThanOrEqual(8);
      for (const t of triggers) {
        const args = t.args.split('\\000').filter(Boolean);
        const cols = (await q(sql`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = ${t.table}`)) as Array<{
          c: string;
        }>;
        const known = new Set(cols.map((x) => x.c));
        expect({ trigger: t.trigger, unknown: args.filter((a) => !known.has(a)) }).toEqual({ trigger: t.trigger, unknown: [] });
      }
    });

    it('declares the foreign keys that cannot live in the Drizzle schema (import cycles)', async () => {
      const names = (await q(sql`select conname as n from pg_constraint where contype = 'f'`)) as Array<{ n: string }>;
      const set = new Set(names.map((r) => r.n));
      for (const fk of [
        'support_grants_job_id_jobs_id_fk',
        'jobs_current_estimate_fk',
        'job_tasks_current_attempt_fk',
        'model_requests_job_fk',
        'reconciliation_runs_job_run_fk',
        'signatures_privacy_notice_fk',
      ]) {
        expect(set.has(fk)).toBe(true);
      }
    });
  });

  describe('reference seed', () => {
    it('seeds every platform setting once, with a value of its declared type', async () => {
      const r = (await q(sql`select key, value_type from platform_settings`)) as Array<{ key: string; value_type: string }>;
      expect(r.map((x) => x.key).sort()).toEqual(PLATFORM_SETTINGS.map((d) => d.key).sort());
      await seedReference(db);
      const again = await q(sql`select count(*)::int as n from platform_settings`);
      expect(again[0].n).toBe(PLATFORM_SETTINGS.length);
    });

    it('never overwrites a value an operator changed', async () => {
      await db.systemTx((tx) => tx.execute(sql`update platform_settings set value = '15'::jsonb where key = 'security.sessionIdleMinutes'`));
      await seedReference(db);
      const r = await q(sql`select value from platform_settings where key = 'security.sessionIdleMinutes'`);
      expect(r[0].value).toBe(15);
    });
  });

  describe('identity guards', () => {
    it('rejects assigning another tenant’s custom role or a platform role to a member', async () => {
      const roleB = '77777777-7777-4777-8777-777777777777';
      await db.systemTx((tx) => tx.execute(sql`insert into roles (id, company_id, scope, kind, name) values (${roleB}, ${B}, 'company', 'custom', 'Bright reviewers')`));
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`insert into membership_roles (company_id, membership_id, role_id) values (${A}, ${MA}, ${roleB})`)),
        /Only active roles/,
      );
      const platformRole = await q(sql`select id from roles where scope = 'platform' limit 1`);
      await expectDbError(
        db.systemTx((tx) => tx.execute(sql`insert into membership_roles (company_id, membership_id, role_id) values (${A}, ${MA}, ${platformRole[0].id})`)),
        /Only active roles/,
      );
      await expectDbError(
        db.systemTx((tx) => tx.execute(sql`insert into membership_roles (company_id, membership_id, role_id) values (${B}, ${MA}, ${roleB})`)),
        /member's company|must reference a record of the same company/,
      );
      const adminRole = await q(sql`select id from roles where scope = 'company' and code = 'company_admin' and company_id is null`);
      await db.tenantTx(A, (tx) => tx.execute(sql`insert into membership_roles (company_id, membership_id, role_id) values (${A}, ${MA}, ${adminRole[0].id})`));
    });

    it('lets a tenant edit its profile but not its status or identity', async () => {
      await db.tenantTx(A, (tx) => tx.execute(sql`update companies set trading_name = 'SunCo Solar' where id = ${A}`));
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update companies set status = 'archived', archived_at = now() where id = ${A}`)), /Only the platform/);
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update companies set recovery_contact_user_id = ${UB} where id = ${A}`)),
        /recovery contact must be an active member/,
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`update companies set recovery_contact_user_id = ${UA} where id = ${A}`));
      await asPlatformUser(UP, (tx) => tx.execute(sql`update companies set review_on = '2027-01-31' where id = ${A}`));
    });

    it('refuses platform scope without a signed-in platform user', async () => {
      await expect(db.platformTx(async () => 1)).rejects.toMatchObject({ code: 'PLATFORM_ONLY' });
    });

    it('finds identities by mobile without exposing the row', async () => {
      const r = rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select find_user_id_by_mobile(${'+61412345678'}) as id`)));
      expect(r[0].id).toBe(UA);
      const visible = rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from users where id = ${UA}`)));
      expect(visible).toHaveLength(0);
    });

    it('keeps company status history out of tenant scope', async () => {
      await db.systemTx((tx) =>
        tx.execute(sql`insert into company_status_history (company_id, to_status, reason, actor_type, internal_note) values (${A}, 'active', 'Activated', 'system', 'Internal only')`),
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from company_status_history`)))).toHaveLength(0);
      expect(rowsOf(await asPlatformUser(UP, (tx) => tx.execute(sql`select id from company_status_history`))).length).toBeGreaterThan(0);
    });

    it('blocks rows moving to another company', async () => {
      await expectDbError(db.systemTx((tx) => tx.execute(sql`update memberships set company_id = ${B} where id = ${MA}`)), /cannot move to another company/);
    });
  });

  describe('personal and customer data', () => {
    it('hides customer records from platform users but not from the tenant or system workers', async () => {
      await db.tenantTx(A, (tx) => tx.execute(sql`insert into customers (company_id, type, first_name, last_name) values (${A}, 'individual', 'Chloe', 'Tran')`));
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from customers`)))).toHaveLength(1);
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from customers`)))).toHaveLength(0);
      expect(rowsOf(await db.systemTx((tx) => tx.execute(sql`select id from customers`)))).toHaveLength(1);
      const platformRows = rowsOf(await asPlatformUser(UP, (tx) => tx.execute(sql`select id from customers`)));
      expect(platformRows).toHaveLength(0);
    });

    it('shows each member only their own notifications', async () => {
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`insert into notifications (company_id, user_id, type, title, body) values (${A}, ${UA}, 'job_assignment', 'New job', 'You were assigned SL-1001.')`),
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from notifications`), UA))).toHaveLength(1);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from notifications`)))).toHaveLength(0);
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into notifications (company_id, user_id, type, title, body) values (${A}, ${UB}, 'job_assignment', 'New job', 'Not a member.')`),
        ),
        /row-level security/,
      );
    });
  });

  describe('identity takeover guards', () => {
    it('lets a tenant add people only as invitations, never platform staff', async () => {
      const someone = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      await db.systemTx((tx) =>
        tx.execute(sql`insert into users (id, email, first_name, last_name, status, password_hash) values (${someone}, 'kim@else.example', 'Kim', 'Else', 'active', 'hash-k')`),
      );
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`insert into memberships (company_id, user_id, status) values (${A}, ${someone}, 'active')`)),
        /invitation only/,
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`insert into memberships (company_id, user_id, status) values (${A}, ${UP}, 'invited')`)), /Platform staff/);
      await db.tenantTx(A, (tx) => tx.execute(sql`insert into memberships (company_id, user_id, status) values (${A}, ${someone}, 'invited')`));
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update memberships set status = 'active' where user_id = ${someone} and company_id = ${A}`)),
        /accepting the invitation/,
      );
      // Linking an existing identity never reaches its credentials.
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update users set password_hash = 'attacker' where id = ${someone}`)), /only change the profile/);
    });

    it('never lets a company change the credentials of a person who also belongs elsewhere', async () => {
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update users set password_hash = 'attacker' where id = ${US}`)), /only change the profile/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update users set email = 'evil@x.example' where id = ${US}`)), /only change the profile/);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`update users set first_name = 'Samuel' where id = ${US} returning id`)))).toHaveLength(1);
      // Not a member: invisible, nothing changes.
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`update users set password_hash = 'x' where id = ${UP} returning id`)))).toHaveLength(0);
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into users (email, first_name, last_name, status, password_hash) values ('new@x.example', 'Nia', 'Xu', 'active', 'h')`),
        ),
        /invited identity/,
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`insert into users (email, first_name, last_name) values ('invitee@sunco.example', 'Ivy', 'Invitee')`));
      // A person changes their own password; nobody changes their own status.
      await db.tenantTx(A, (tx) => tx.execute(sql`update users set password_hash = 'new-hash' where id = ${UA}`), UA);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update users set status = 'locked' where id = ${UA}`), UA), /own identity/);
    });

    it('keeps MFA factors to their owner; a company resets only people who belong to it alone', async () => {
      await db.systemTx((tx) =>
        tx.execute(
          sql`insert into mfa_enrolments (user_id, method, status, secret_enc, verified_at) values (${US}, 'totp', 'active', 'enc-s', now()), (${UA}, 'totp', 'active', 'enc-a', now())`,
        ),
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select secret_enc from mfa_enrolments`)))).toHaveLength(0);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select secret_enc from mfa_enrolments`), UA))).toHaveLength(1);
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into mfa_enrolments (user_id, method, status, secret_enc, expires_at) values (${US}, 'totp', 'pending', 'evil', now() + interval '1 hour')`),
        ),
        /row-level security/,
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`select reset_member_mfa(${US})`)), /belongs to this company alone/);
      const reset = rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select reset_member_mfa(${UA}) as n`)));
      expect(Number(reset[0].n)).toBe(1);
      const after = await q(sql`select user_id, status from mfa_enrolments order by user_id`);
      expect(after.map((r) => r.status)).toEqual(['retired', 'active']);
    });

    it('issues sign-in tokens in company scope only for its own invitations and the signed-in user', async () => {
      const invitee = 'abababab-abab-4bab-8bab-abababababab';
      const membership = 'acacacac-acac-4cac-8cac-acacacacacac';
      await db.systemTx(async (tx) => {
        await tx.execute(sql`insert into users (id, email, first_name, last_name) values (${invitee}, 'ivan@sunco.example', 'Ivan', 'Invited')`);
        await tx.execute(sql`insert into memberships (id, company_id, user_id, status) values (${membership}, ${A}, ${invitee}, 'invited')`);
      });
      const token = (purpose: string, userId: string, extra = sql``) =>
        sql`insert into auth_tokens (purpose, user_id, company_id, membership_id, token_hash, code_hash, expires_at)
            values (${purpose}, ${userId}, ${A}, ${membership}, md5(random()::text) || md5(random()::text), 'code', now() + interval '1 hour') ${extra}`;
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(token('password_reset', UP))), /cannot be issued in company scope/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(token('invitation', US))), /cannot be issued in company scope/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(token('mfa_enrolment', US))), /cannot be issued in company scope/);
      await db.tenantTx(A, (tx) => tx.execute(token('invitation', invitee)));
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update auth_tokens set user_id = ${UP} where membership_id = ${membership}`)),
        /re-targeted/,
      );
    });
  });

  describe('cross-tenant references', () => {
    const JB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    beforeAll(async () => {
      await db.systemTx((tx) => tx.execute(sql`insert into jobs (id, company_id, job_number, job_sequence_no, job_type) values (${JB}, ${B}, 'SL-1001', 1001, 'PV')`));
    });

    it('rejects a row pointing at another tenant’s job or member exactly like a missing id', async () => {
      const event = (jobId: unknown) =>
        sql`insert into billing_events (company_id, job_id, job_version, job_type, kind) values (${A}, ${jobId}, 1, 'PV', 'export')`;
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(event(JB))), /billing_events\.job_id must reference a record of the same company/);
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(event('cccccccc-cccc-4ccc-8ccc-cccccccccccc'))),
        /billing_events\.job_id must reference a record of the same company/,
      );
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into devices (company_id, user_id, membership_id, installation_id, platform) values (${A}, ${UB}, ${MB}, 'inst-1', 'ios')`),
        ),
        /devices\.membership_id must reference a record of the same company/,
      );
      // The owner is not blocked by anybody else's rows.
      await db.tenantTx(B, (tx) => tx.execute(sql`insert into billing_events (company_id, job_id, job_version, job_type, kind) values (${B}, ${JB}, 1, 'PV', 'export')`));
    });
  });

  describe('commercial settlement', () => {
    const PLAN = 'dededede-dede-4ede-8ede-dededededede';
    const JA = 'eaeaeaea-eaea-4eae-8eae-eaeaeaeaeaea';
    const EVENT = 'ebebebeb-ebeb-4beb-8beb-ebebebebebeb';
    const PAY = 'ecececec-ecec-4cec-8cec-ecececececec';

    beforeAll(async () => {
      await db.systemTx(async (tx) => {
        await tx.execute(sql`insert into plans (id, code, name) values (${PLAN}, 'standard', 'Standard')`);
        await tx.execute(
          sql`insert into company_subscriptions (company_id, plan_id, starts_on, ends_on, change_reason_code, units_allowance) values (${A}, ${PLAN}, '2026-01-01', '2026-12-31', 'new_company', 100)`,
        );
        await tx.execute(sql`insert into company_credit_balances (company_id, available_units) values (${A}, 10)`);
        await tx.execute(sql`insert into jobs (id, company_id, job_number, job_sequence_no, job_type) values (${JA}, ${A}, 'SL-1002', 1002, 'PV')`);
        await tx.execute(
          sql`insert into billing_events (id, company_id, job_id, job_version, job_type, kind, pv_units, total_units) values (${EVENT}, ${A}, ${JA}, 1, 'PV', 'export', 10, 10)`,
        );
        await tx.execute(
          sql`insert into payments (id, reference, company_id, purpose, billing_event_id, method, provider, mode, units, amount_cents, status, confirmed_at, verified_via, idempotency_key)
              values (${PAY}, 'TX-1', ${A}, 'export_fee', ${EVENT}, 'hosted', 'sandbox', 'sandbox', 10, 1000, 'succeeded', now(), 'webhook', 'key-1')`,
        );
      });
    });

    it('lets a tenant draw included units but not extend its subscription', async () => {
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update company_subscriptions set ends_on = '2099-12-31', units_allowance = 1000000 where company_id = ${A}`)),
        /Only the platform/,
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`update company_subscriptions set included_units_used = 5 where company_id = ${A}`));
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update company_subscriptions set included_units_used = 0 where company_id = ${A}`)), /Only the platform/);
    });

    it('lets a tenant move its credits between available and reserved but never mint them', async () => {
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update company_credit_balances set available_units = 999999 where company_id = ${A}`)),
        /cannot add credits/,
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`update company_credit_balances set available_units = 6, reserved_units = 4 where company_id = ${A}`));
      const ledger = (type: string, available: number, reserved: number) =>
        sql`insert into credit_ledger_entries (reference, company_id, entry_type, units, available_delta, reserved_delta, available_after, reserved_after, idempotency_key, description)
            values (${`LE-${type}`}, ${A}, ${type}, ${available + reserved}, ${available}, ${reserved}, 6, 4, ${`test:${type}`}, 'Test entry')`;
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(ledger('purchase', 999, 0))), /only post holds/);
      await db.tenantTx(A, (tx) => tx.execute(ledger('hold', -4, 4)));
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`insert into credit_adjustments (reference, company_id, units, reason, requested_by, second_reviewer_id) values ('CS-1', ${A}, 50, 'Goodwill credit', ${UA}, ${UB})`)),
        /row-level security/,
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from refunds`)))).toHaveLength(0);
    });

    it('marks payments and billing events paid only after verified settlement', async () => {
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(
            sql`insert into payments (reference, company_id, purpose, billing_event_id, method, provider, mode, units, amount_cents, status, confirmed_at, verified_via, idempotency_key)
                values ('TX-2', ${A}, 'export_fee', ${EVENT}, 'hosted', 'sandbox', 'sandbox', 10, 1000, 'succeeded', now(), 'provider_lookup', 'key-2')`,
          ),
        ),
        /provider verification/,
      );
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update billing_events set status = 'paid', paid_at = now(), settlement = 'gateway' where id = ${EVENT}`)),
        /verified payment settlement/,
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update payments set refunded_cents = 0, status = 'refunded' where id = ${PAY}`)), /provider verification/);
    });

    it('freezes settled events and caps refunds at the captured amount', async () => {
      await db.systemTx((tx) =>
        tx.execute(sql`update billing_events set status = 'paid', paid_at = now(), settlement = 'gateway', paid_units = 10, fee_cents = 1000 where id = ${EVENT}`),
      );
      await expectDbError(db.systemTx((tx) => tx.execute(sql`update billing_events set paid_units = 1 where id = ${EVENT}`)), /changes only through refunds/);
      const refund = (reference: string, cents: number) =>
        sql`insert into refunds (reference, payment_id, company_id, amount_cents, reason_code, requested_by, approver_id) values (${reference}, ${PAY}, ${A}, ${cents}, 'goodwill', ${UP}, ${UB})`;
      await expectDbError(db.systemTx((tx) => tx.execute(refund('CS-10', 1200))), /cannot exceed/);
      await db.systemTx((tx) => tx.execute(refund('CS-11', 600)));
      await expectDbError(db.systemTx((tx) => tx.execute(refund('CS-12', 500))), /cannot exceed/);
      await db.systemTx((tx) => tx.execute(sql`update refunds set status = 'withdrawn', withdrawn_at = now() where reference = 'CS-11'`));
      await expectDbError(db.systemTx((tx) => tx.execute(sql`update refunds set amount_cents = 1 where reference = 'CS-11'`)), /withdrawn refund cannot change/);
    });
  });

  describe('outbox and reference counters', () => {
    it('lets a tenant enqueue work only for its own company', async () => {
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`insert into outbox_events (topic, payload, company_id) values ('platform.anything', '{}'::jsonb, null)`)),
        /row-level security/,
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`insert into outbox_events (topic, payload, company_id) values ('job.created', '{}'::jsonb, ${A})`));
    });

    it('increments counters only through next_reference, within the caller’s namespace', async () => {
      const refs = new ReferenceService(db);
      expect(await db.tenantTx(A, () => refs.next('payment', 'TX', { start: 10001 }))).toBe('TX-10001');
      expect(await db.tenantTx(B, () => refs.next('payment', 'TX', { start: 10001 }))).toBe('TX-10002');
      expect(await db.tenantTx(A, () => refs.next(tenantCounter('issue.aud', A), 'AUD'))).toBe('AUD-001');
      await expectDbError(db.tenantTx(A, () => refs.next(tenantCounter('issue.aud', B), 'AUD')), /belongs to another company/);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select name from reference_counters`)))).toHaveLength(0);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`update reference_counters set next_value = 1 returning name`)))).toHaveLength(0);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`delete from reference_counters returning name`)))).toHaveLength(0);
      expect(await refs.next('payment', 'TX')).toBe('TX-10003');
    });
  });

  describe('checklist instances (T01)', () => {
    const T1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
    const T2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';
    const V1 = 'f3f3f3f3-f3f3-4f3f-8f3f-f3f3f3f3f3f3';
    const V2 = 'f4f4f4f4-f4f4-4f4f-8f4f-f4f4f4f4f4f4';
    const LI = 'f5f5f5f5-f5f5-4f5f-8f5f-f5f5f5f5f5f5';
    const D1 = 'f6f6f6f6-f6f6-4f6f-8f6f-f6f6f6f6f6f6';
    const D2 = 'f7f7f7f7-f7f7-4f7f-8f7f-f7f7f7f7f7f7';
    const J = 'f8f8f8f8-f8f8-4f8f-8f8f-f8f8f8f8f8f8';
    const TASK = 'f9f9f9f9-f9f9-4f9f-8f9f-f9f9f9f9f9f9';

    beforeAll(async () => {
      await db.systemTx(async (tx) => {
        // Archived fixtures with test-only codes: the reference seed already publishes the active PV and PVB checklists.
        await tx.execute(sql`insert into task_templates (id, code, name, job_type, status) values (${T1}, 'RLS-PV', 'RLS fixture PV', 'PV', 'archived'), (${T2}, 'RLS-PVB', 'RLS fixture PVB', 'PVB', 'archived')`);
        await tx.execute(sql`insert into template_versions (id, template_id, version_no) values (${V1}, ${T1}, 1), (${V2}, ${T2}, 1)`);
        await tx.execute(sql`insert into task_library_items (id, code) values (${LI}, 'RLS-01')`);
        await tx.execute(sql`
          insert into task_definitions (id, template_version_id, library_item_id, code, label, display_order, stage, job_types, evidence_type, eligible_roles)
          values (${D1}, ${V1}, ${LI}, 'RLS-01', 'Arrival photo', 1, 'arrival', array['PV'], 'photo', array['installer']),
                 (${D2}, ${V2}, ${LI}, 'RLS-01', 'Arrival photo', 1, 'arrival', array['PVB'], 'photo', array['installer'])`);
        await tx.execute(
          sql`insert into jobs (id, company_id, job_number, job_sequence_no, job_type, template_version_id) values (${J}, ${A}, 'SL-1003', 1003, 'PV', ${V1})`,
        );
      });
    });

    const task = (id: string, definition: string, version: string) =>
      sql`insert into job_tasks (id, company_id, job_id, task_definition_id, template_version_id, code, label, stage, display_order, evidence_type, required_quantity)
          values (${id}, ${A}, ${J}, ${definition}, ${version}, 'RLS-01', 'Arrival photo', 'arrival', 1, 'photo', 1)`;

    it('materialises tasks only from the job’s pinned version and freezes them once the job leaves draft', async () => {
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(task('fafafafa-fafa-4afa-8afa-fafafafafafa', D2, V2))), /pinned template version/);
      await db.tenantTx(A, (tx) => tx.execute(task(TASK, D1, V1)));
      await db.systemTx((tx) => tx.execute(sql`update jobs set status = 'cancelled', cancelled_at = now(), cancel_reason_code = 'duplicate' where id = ${J}`));
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update job_tasks set label = 'Renamed' where id = ${TASK}`)), /Global checklist requirements/);
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`update job_tasks set applicability = 'not_required', status = 'not_required', not_required_reason = 'Waived' where id = ${TASK}`),
        ),
        /Global checklist requirements/,
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`delete from job_tasks where id = ${TASK}`)), /cannot be deleted/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(task('fbfbfbfb-fbfb-4bfb-8bfb-fbfbfbfbfbfb', D1, V1))), /added only by assignment/);
      // Operational fields stay editable; structural changes need an authorised checklist change.
      await db.tenantTx(A, (tx) => tx.execute(sql`update job_tasks set due_at = now() where id = ${TASK}`));
      await db.tenantTx(A, async (tx) => {
        await tx.execute(sql`select set_config('app.checklist_change', ${J}, true)`);
        await tx.execute(sql`update job_tasks set required_quantity = 2 where id = ${TASK}`);
      });
    });

    it('keeps an assigned job on its checklist version unless an applied migration records the change', async () => {
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update jobs set template_version_id = ${V2} where id = ${J}`)),
        /applied checklist migration/,
      );
    });
  });

  describe('job status transitions and external registry status (BRD p10)', () => {
    const JS = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';

    beforeAll(async () => {
      await db.systemTx((tx) =>
        tx.execute(sql`insert into jobs (id, company_id, job_number, job_sequence_no, job_type) values (${JS}, ${A}, 'SL-1004', 1004, 'PV')`),
      );
    });

    it('refuses a status change outside the transition table, in any scope', async () => {
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update jobs set status = 'approved' where id = ${JS}`)), /draft -> approved is not allowed/);
      await expectDbError(db.systemTx((tx) => tx.execute(sql`update jobs set status = 'exported' where id = ${JS}`)), /is not allowed/);
      await db.tenantTx(A, (tx) => tx.execute(sql`update jobs set status = 'cancelled', cancelled_at = now(), cancel_reason_code = 'draft_discarded' where id = ${JS}`));
      await expectDbError(db.systemTx((tx) => tx.execute(sql`update jobs set status = 'draft' where id = ${JS}`)), /cancelled -> draft is not allowed/);
      const r = await q(sql`select status, status_changed_at is not null as stamped from jobs where id = ${JS}`);
      expect(r[0]).toMatchObject({ status: 'cancelled', stamped: true });
    });

    it('keeps the external status apart from the job status and its history append-only', async () => {
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update jobs set external_status = 'Submitted!' , external_status_updated_at = now(), external_status_updated_by = ${UA} where id = ${JS}`)),
        /jobs_external_status_ck/,
      );
      await db.tenantTx(A, async (tx) => {
        await tx.execute(sql`update jobs set external_status = 'submitted', external_reference = 'PVD-1004', external_status_updated_at = now(), external_status_updated_by = ${UA} where id = ${JS}`);
        await tx.execute(
          sql`insert into job_external_status_events (company_id, job_id, from_status, to_status, external_reference, changed_by) values (${A}, ${JS}, null, 'submitted', 'PVD-1004', ${UA})`,
        );
      });
      const r = await q(sql`select status, external_status from jobs where id = ${JS}`);
      expect(r[0]).toEqual({ status: 'cancelled', external_status: 'submitted' });
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update job_external_status_events set note = 'x' where job_id = ${JS}`)), /is append-only/);
      await expectDbError(
        db.tenantTx(B, (tx) =>
          tx.execute(sql`insert into job_external_status_events (company_id, job_id, to_status, changed_by) values (${B}, ${JS}, 'submitted', ${UB})`),
        ),
        /same company|not present|violates/,
      );
    });
  });

  describe('audit hash chain', () => {
    it('chains every entry to the previous one across tenants', async () => {
      await db.tenantTx(A, (tx) => tx.execute(sql`insert into audit_logs (company_id, actor_type, action, entity_type) values (${A}, 'system', 'chain.first', 'company')`));
      await db.tenantTx(B, (tx) => tx.execute(sql`insert into audit_logs (company_id, actor_type, action, entity_type) values (${B}, 'system', 'chain.second', 'company')`));
      const r = await q(sql`select action, hash, prev_hash from audit_logs where action like 'chain.%' order by seq`);
      expect(r).toHaveLength(2);
      expect(r[0].hash).toMatch(/^[0-9a-f]{64}$/);
      expect(r[1].prev_hash).toBe(r[0].hash);
    });

    it('verifies the whole chain in seq order from any session time zone', async () => {
      await db.tenantTx(A, async (tx) => {
        await tx.execute(sql`set local time zone 'Australia/Perth'`);
        await tx.execute(sql`insert into audit_logs (company_id, actor_type, action, entity_type, summary) values (${A}, 'system', 'chain.third', 'company', 'Perth session')`);
      });
      const broken = rowsOf(
        await db.systemTx(async (tx) => {
          await tx.execute(sql`set local time zone 'Pacific/Auckland'`);
          return tx.execute(sql`select audit_logs_first_broken_seq() as seq`);
        }),
      );
      expect(broken[0].seq).toBeNull();
      const chain = await q(sql`select seq, hash, prev_hash from audit_logs order by seq`);
      for (let i = 1; i < chain.length; i++) expect(chain[i].prev_hash).toBe(chain[i - 1].hash);
    });

    it('detects a change made behind the triggers, including columns outside the old hash', async () => {
      const raw = await db.raw();
      let detected: unknown;
      await raw
        .transaction(async (tx) => {
          await tx.execute(sql`set local session_replication_role = replica`);
          await tx.execute(sql`update audit_logs set summary = 'Tampered' where action = 'chain.third'`);
          detected = rowsOf(await tx.execute(sql`select audit_logs_first_broken_seq() as seq`))[0].seq;
          tx.rollback();
        })
        .catch(() => undefined);
      const tampered = await q(sql`select seq from audit_logs where action = 'chain.third'`);
      expect(String(detected)).toBe(String(tampered[0].seq));
    });

    it('attributes company-scope entries to the signed-in user, and support entries to a grant', async () => {
      const entry = (actor: string, type: string) =>
        sql`insert into audit_logs (company_id, actor_user_id, actor_type, action, entity_type) values (${A}, ${actor}, ${type}, 'company.suspend', 'company')`;
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(entry(UP, 'user')), UA), /attributed to the signed-in user/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(entry(UA, 'support')), UA), /name the support grant/);
      await db.tenantTx(A, (tx) => tx.execute(entry(UA, 'user')), UA);
    });
  });

  describe('governance records (BRD p2, p14, p17, p18)', () => {
    /** A second platform user who records decisions on UP's requests. */
    const UQ = 'abcdefab-cdef-4abc-8def-abcdefabcdef';

    beforeAll(async () => {
      await db.systemTx(async (tx) => {
        await tx.execute(sql`insert into users (id, email, first_name, last_name, status, password_hash) values (${UQ}, 'compliance@solara.example', 'Quinn', 'Reid', 'active', 'hash-q')`);
        await tx.execute(
          sql`insert into platform_memberships (user_id, role_id, status) select ${UQ}, id, 'active' from roles where scope = 'platform' and code = 'platform_compliance'`,
        );
      });
    });

    it('records release readiness approvals from a second person against a frozen submission', async () => {
      const [item] = rowsOf(
        await asPlatformUser(UP, (tx) =>
          tx.execute(sql`insert into release_readiness_items (reference, kind, title, gate, document_reference, required_approver_role, created_by)
            values ('RR-1', 'terms_of_use', 'Terms of use v1', 'terms_publication', 'Terms of use v1 (draft 3)', 'business_owner', ${UP}) returning id`),
        ),
      );
      await asPlatformUser(UP, (tx) =>
        tx.execute(sql`update release_readiness_items set status = 'pending_approval', submission_no = 1, requested_by = ${UP}, requested_at = now() where id = ${item.id}`),
      );
      await expectDbError(
        asPlatformUser(UP, (tx) => tx.execute(sql`update release_readiness_items set title = 'Changed after submission' where id = ${item.id}`)),
        /cannot be edited/,
      );
      const decide = (by: string, decision: string) =>
        sql`insert into release_readiness_decisions (item_id, submission_no, decision, requested_by, decided_by, approver_name, approver_role, evidence_reference)
            values (${item.id}, 1, ${decision}, ${UP}, ${by}, 'Business owner', 'business_owner', 'Signed minutes 2026-12-01') returning id`;
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(decide(UP, 'approved'))), /second_person/);
      await expectDbError(
        asPlatformUser(UP, (tx) => tx.execute(sql`update release_readiness_items set status = 'approved', approved_at = now(), approval_decision_id = gen_random_uuid() where id = ${item.id}`)),
        /recorded approval decision|foreign key/,
      );
      const [decision] = rowsOf(await asPlatformUser(UQ, (tx) => tx.execute(decide(UQ, 'approved'))));
      await asPlatformUser(UQ, (tx) =>
        tx.execute(sql`update release_readiness_items set status = 'approved', approved_at = now(), approval_decision_id = ${decision.id} where id = ${item.id}`),
      );
      await expectDbError(asPlatformUser(UQ, (tx) => tx.execute(decide(UQ, 'approved'))), /awaiting approval|duplicate key/);
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(sql`delete from release_readiness_items where id = ${item.id}`)), /not permitted/);
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(sql`update release_readiness_decisions set comment = 'x' where id = ${decision.id}`)), /append-only/);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from release_readiness_items`)))).toHaveLength(0);
    });

    it('freezes published terms and binds each acceptance to the published text', async () => {
      const [doc] = rowsOf(
        await asPlatformUser(UP, (tx) =>
          tx.execute(sql`insert into terms_documents (kind, audience, version_no, title, body, created_by) values ('terms_of_use', 'all', 1, 'Terms of use', 'Use the platform lawfully.', ${UP}) returning id`),
        ),
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from terms_documents`)))).toHaveLength(0);
      await asPlatformUser(UP, (tx) =>
        tx.execute(sql`update terms_documents set status = 'published', body_sha256 = encode(sha256(convert_to(body, 'UTF8')), 'hex'), change_note = 'First version',
          effective_from = now(), published_by = ${UP}, published_at = now() where id = ${doc.id}`),
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from terms_documents`)))).toHaveLength(1);
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(sql`update terms_documents set body = 'Changed' where id = ${doc.id}`)), /immutable/);
      const [{ hash }] = await q(sql`select body_sha256 as hash from terms_documents where id = ${doc.id}`);
      const accept = (company: string, user: string, membership: string, sha: string) =>
        sql`insert into terms_acceptances (terms_document_id, user_id, company_id, membership_id, surface, body_sha256) values (${doc.id}, ${user}, ${company}, ${membership}, 'company', ${sha})`;
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(accept(A, UA, MA, '0'.repeat(64))), UA), /does not match/);
      await db.tenantTx(A, (tx) => tx.execute(accept(A, UA, MA, String(hash))), UA);
      await asPlatformUser(UP, (tx) =>
        tx.execute(sql`insert into terms_acceptances (terms_document_id, user_id, surface, body_sha256) values (${doc.id}, ${UP}, 'platform', ${String(hash)})`),
      );
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from terms_acceptances`)))).toHaveLength(0);
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from terms_acceptances`)))).toHaveLength(1);
      await expectDbError(db.systemTx((tx) => tx.execute(sql`delete from terms_acceptances`)), /append-only/);
    });

    it('logs location reads per tenant, append-only, with support reads tied to a grant', async () => {
      const log = (company: string, actorType: string, user: string) =>
        sql`insert into location_access_log (company_id, actor_type, user_id, subject_type, item_count, data_kinds, purpose) values (${company}, ${actorType}, ${user}, 'job', 3, array['coordinates', 'map'], 'evidence_review')`;
      await db.tenantTx(A, (tx) => tx.execute(log(A, 'user', UA)), UA);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(log(A, 'support', UP)), UA), /location_access_log_support_ck/);
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into location_access_log (company_id, actor_type, user_id, subject_type, data_kinds, purpose) values (${A}, 'user', ${UA}, 'job', array['address'], 'x')`),
        ),
        /location_access_log_kinds_ck/,
      );
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from location_access_log`)))).toHaveLength(0);
      expect(rowsOf(await asPlatformUser(UP, (tx) => tx.execute(sql`select id from location_access_log`)))).toHaveLength(1);
      await expectDbError(db.systemTx((tx) => tx.execute(sql`update location_access_log set purpose = 'other'`)), /append-only/);
    });

    it('shows pilot baselines read-only to their company and fixes them once approved by a second person', async () => {
      const [row] = rowsOf(
        await asPlatformUser(UP, (tx) =>
          tx.execute(sql`insert into pilot_measure_baselines (measure, company_id, period_start, period_end, value, unit, source, recorded_by)
            values ('first_pass_approval_rate', ${A}, '2026-10-01', '2026-10-31', 62.5, 'percent', 'Review decisions report, October', ${UP}) returning id`),
        ),
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from pilot_measure_baselines`)))).toHaveLength(1);
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from pilot_measure_baselines`)))).toHaveLength(0);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update pilot_measure_baselines set value = 99 where id = ${row.id} returning id`).then((r) => {
        if (!rowsOf(r).length) throw new Error('row-level security: no row updated');
      })), /row-level security/);
      await expectDbError(
        asPlatformUser(UP, (tx) => tx.execute(sql`update pilot_measure_baselines set status = 'approved', decided_by = ${UP}, decided_at = now() where id = ${row.id}`)),
        /second_person/,
      );
      await asPlatformUser(UQ, (tx) => tx.execute(sql`update pilot_measure_baselines set status = 'approved', decided_by = ${UQ}, decided_at = now() where id = ${row.id}`));
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(sql`update pilot_measure_baselines set value = 70 where id = ${row.id}`)), /fixed/);
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(sql`delete from pilot_measure_baselines where id = ${row.id}`)), /not permitted/);
    });

    it('shows only active product data licences outside platform scope and fixes their terms', async () => {
      const [lic] = rowsOf(
        await asPlatformUser(UP, (tx) =>
          tx.execute(sql`insert into product_data_licences (source_name, licensor, holder, licence_reference, scope, usage_rights, update_rights, starts_on, evidence_reference, recorded_by)
            values ('Approved product register', 'Register operator', 'Solara Pty Ltd', 'LIC-001', 'Product selection and updates', true, true, '2026-12-01', 'Signed licence 2026-11-28', ${UP}) returning id`),
        ),
      );
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from product_data_licences`)))).toHaveLength(0);
      await asPlatformUser(UP, (tx) => tx.execute(sql`update product_data_licences set status = 'active', activated_by = ${UP}, activated_at = now() where id = ${lic.id}`));
      expect(rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select id from product_data_licences`)))).toHaveLength(1);
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(sql`update product_data_licences set scope = 'Everything' where id = ${lic.id}`)), /fixed/);
      await expectDbError(asPlatformUser(UP, (tx) => tx.execute(sql`delete from product_data_licences where id = ${lic.id}`)), /revoke it instead/);
    });
  });

  describe('evidence recovery, signing exceptions and estimate reconciliation (BRD p8, p10, p11)', () => {
    const JW = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
    const UC = 'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2';
    const MC = 'd3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3';
    const DEV = 'd4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4';
    const CUS = 'd5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5';
    const DEC = 'd6d6d6d6-d6d6-4d6d-8d6d-d6d6d6d6d6d6';
    const REQ = 'd7d7d7d7-d7d7-4d7d-8d7d-d7d7d7d7d7d7';
    const HASH = 'a'.repeat(64);

    beforeAll(async () => {
      await db.systemTx(async (tx) => {
        await tx.execute(sql`insert into users (id, email, first_name, last_name, status, password_hash) values (${UC}, 'cara@sunco.example', 'Cara', 'Wong', 'active', 'hash-c')`);
        await tx.execute(sql`insert into memberships (id, company_id, user_id, status) values (${MC}, ${A}, ${UC}, 'active')`);
        await tx.execute(sql`insert into jobs (id, company_id, job_number, job_sequence_no, job_type) values (${JW}, ${A}, 'SL-1005', 1005, 'PV')`);
        await tx.execute(sql`insert into devices (id, user_id, company_id, membership_id, installation_id, platform) values (${DEV}, ${UA}, ${A}, ${MA}, 'install-rls-1', 'android')`);
        await tx.execute(sql`insert into customers (id, company_id, type, first_name, last_name) values (${CUS}, ${A}, 'individual', 'Kim', 'Park')`);
        await tx.execute(sql`insert into job_declarations (id, company_id, job_id, role, version_no, job_version, declaration_template_id, consent_version, document_hash, snapshot)
          select ${DEC}, ${A}, ${JW}, 'customer', 1, 1, id, 1, ${HASH}, '{}'::jsonb from declaration_templates where role = 'customer' order by version_no desc limit 1`);
        await tx.execute(sql`insert into signature_requests (id, company_id, job_id, job_declaration_id, job_version, signer_role, signer_name, customer_id, declaration_template_id, declaration_version, document_hash, channel, sequence)
          select ${REQ}, ${A}, ${JW}, ${DEC}, 1, 'customer', 'Kim Park', ${CUS}, declaration_template_id, 1, ${HASH}, 'email', 4 from job_declarations where id = ${DEC}`);
      });
    });

    it('issues recovery grants from a second person, fixes their terms and keeps them', async () => {
      const grant = (by: string, byMembership: string) =>
        sql`insert into evidence_recovery_grants (company_id, user_id, membership_id, device_id, job_id, reason, expires_at, granted_by, granted_by_membership_id)
            values (${A}, ${UA}, ${MA}, ${DEV}, ${JW}, 'Phone replaced; originals still on the old device', now() + interval '1 day', ${by}, ${byMembership}) returning id`;
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(grant(UA, MA)), UA), /evidence_recovery_grants_independent_ck/);
      const [g] = rowsOf(await db.tenantTx(A, (tx) => tx.execute(grant(UC, MC)), UC));
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from evidence_recovery_grants`)))).toHaveLength(0);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update evidence_recovery_grants set expires_at = now() + interval '30 days' where id = ${g.id}`)), /terms are fixed/);
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update evidence_recovery_grants set uploaded_count = 1, first_used_at = now(), last_used_at = now() where id = ${g.id}`),
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update evidence_recovery_grants set uploaded_count = 0 where id = ${g.id}`)), /never decreases/);
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update evidence_recovery_grants set status = 'revoked', revoked_at = now(), revoked_by = ${UC}, revoked_reason = 'Done' where id = ${g.id}`),
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update evidence_recovery_grants set status = 'active', revoked_at = null where id = ${g.id}`)), /revoked recovery grant cannot change/);
      await expectDbError(db.systemTx((tx) => tx.execute(sql`delete from evidence_recovery_grants where id = ${g.id}`)), /revoke the grant/);
      // Only evidence upload sessions may use a grant.
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into upload_sessions (company_id, user_id, idempotency_key, purpose, content_type, expected_bytes, expected_sha256, part_size, expires_at, recovery_grant_id)
            values (${A}, ${UA}, 'rls-recovery-1', 'credential', 'application/pdf', 10, ${HASH}, 10, now() + interval '1 day', ${g.id})`),
        ),
        /upload_sessions_recovery_ck|violates/,
      );
    });

    it('approves a customer-first signing exception only by a second person, once', async () => {
      const raise = sql`insert into signature_order_exceptions (company_id, job_id, signature_request_id, job_version, reason_code, note, requested_by, requested_by_membership_id)
        values (${A}, ${JW}, ${REQ}, 1, 'customer_travelling', 'Customer leaves the country before the installer can sign', ${UA}, ${MA}) returning id`;
      const [ex] = rowsOf(await db.tenantTx(A, (tx) => tx.execute(raise), UA));
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(raise), UA), /signature_order_exceptions_open_uq|duplicate key/);
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update signature_requests set order_exception_id = ${ex.id}, order_exception_approved_by = ${UC}, order_exception_approved_at = now(), order_exception_reason = 'customer_travelling' where id = ${REQ}`)),
        /Only an approved exception/,
      );
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update signature_order_exceptions set status = 'approved', decided_by = ${UA}, decided_by_membership_id = ${MA}, decided_at = now() where id = ${ex.id}`)),
        /signature_order_exceptions_independent_ck/,
      );
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update signature_order_exceptions set status = 'approved', decided_by = ${UC}, decided_by_membership_id = ${MC}, decided_at = now() where id = ${ex.id}`),
      );
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update signature_requests set order_exception_id = ${ex.id}, order_exception_approved_by = ${UC}, order_exception_approved_at = now(), order_exception_reason = 'customer_travelling' where id = ${REQ}`),
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update signature_order_exceptions set note = 'Rewritten after approval of the request' where id = ${ex.id}`)), /request is fixed/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update signature_order_exceptions set status = 'pending', decided_at = null, decided_by = null where id = ${ex.id}`)), /cannot move|recorded once/);
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update signature_order_exceptions set status = 'revoked', revoked_at = now(), revoked_by = ${UC}, revoked_reason = 'Installer available after all' where id = ${ex.id}`),
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update signature_order_exceptions set revoked_reason = 'Other' where id = ${ex.id}`)), /revoked signature-order exception cannot change/);
      await expectDbError(db.systemTx((tx) => tx.execute(sql`delete from signature_order_exceptions where id = ${ex.id}`)), /withdraw or revoke/);
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`insert into signature_order_exceptions (company_id, job_id, signature_request_id, job_version, reason_code, note, requested_by, requested_by_membership_id)
          values (${A}, ${JW}, gen_random_uuid(), 1, 'customer_travelling', 'No such signature request exists here', ${UA}, ${MA})`)),
        /customer request of the same job|violates/,
      );
      expect(rowsOf(await asPlatformUser(UP, (tx) => tx.execute(sql`select id from signature_order_exceptions`)))).toHaveLength(0);
    });

    it('keeps a manual reconciliation pending until an independent second reviewer decides it', async () => {
      const pending = sql`insert into stc_estimates (company_id, job_id, job_version, kind, snapshot_no, status, basis, inputs, pv_stcs, total_stcs, reconciliation_reason, reconciliation_source, calculated_by)
        values (${A}, ${JW}, 1, 'job', 1, 'pending_review', 'manual_reconciliation', '{}'::jsonb, 42, 42, 'Registry created 42 certificates for this system', 'REC registry PVD-1005', ${UA}) returning id`;
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into stc_estimates (company_id, job_id, job_version, kind, snapshot_no, status, basis, inputs, pv_stcs, total_stcs, reconciliation_reason, reconciliation_source, calculated_by)
            values (${A}, ${JW}, 1, 'job', 1, 'current', 'manual_reconciliation', '{}'::jsonb, 42, 42, 'Registry created 42 certificates for this system', 'REC registry PVD-1005', ${UA})`),
        ),
        /stc_estimates_reconciliation_ck/,
      );
      const [est] = rowsOf(await db.tenantTx(A, (tx) => tx.execute(pending)));
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(pending)), /stc_estimates_one_pending_uq|duplicate key/);
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update stc_estimates set status = 'current', second_reviewer_id = ${UA}, second_reviewed_at = now() where id = ${est.id}`)),
        /stc_estimates_second_reviewer_ck/,
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update stc_estimates set reconciliation_source = 'Other' where id = ${est.id}`)), /cannot be changed/);
      await db.tenantTx(A, (tx) => tx.execute(sql`update stc_estimates set status = 'current', second_reviewer_id = ${UC}, second_reviewed_at = now() where id = ${est.id}`));
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update stc_estimates set second_reviewer_id = ${UP} where id = ${est.id}`)), /recorded once/);
      const [second] = rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`insert into stc_estimates (company_id, job_id, job_version, kind, snapshot_no, status, basis, inputs, pv_stcs, total_stcs, reconciliation_reason, reconciliation_source, calculated_by)
        values (${A}, ${JW}, 1, 'job', 2, 'pending_review', 'manual_reconciliation', '{}'::jsonb, 40, 40, 'Registry later revoked two certificates here', 'REC registry PVD-1005', ${UA}) returning id`)));
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update stc_estimates set status = 'rejected', second_reviewer_id = ${UC}, second_reviewed_at = now(), rejection_reason = 'Registry shows 42' where id = ${second.id}`),
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update stc_estimates set status = 'superseded', superseded_at = now() where id = ${second.id}`)), /rejected reconciliation/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update stc_estimates set status = 'pending_review', second_reviewer_id = null, second_reviewed_at = null where id = ${est.id}`)), /awaits second review|recorded once/);
    });

    it('records only the published customer privacy notice on a signature', async () => {
      await expectDbError(
        asPlatformUser(UP, (tx) =>
          tx.execute(sql`insert into terms_documents (kind, audience, version_no, title, body, created_by) values ('terms_of_use', 'customers', 9, 'Customer terms', 'Text', ${UP})`),
        ),
        /terms_documents_customer_audience_ck/,
      );
      const r = await q(sql`select tgname from pg_trigger where tgname = 'signatures_privacy_notice_guard'`);
      expect(r).toHaveLength(1);
    });
  });
  describe('wave 3c: delta billing, invoice issuer and versioned evidence packs (BRD p10, p12, p18; T11)', () => {
    const PLAN3 = 'c3c3c3c3-0001-4c3c-8c3c-c3c3c3c3c3c3';
    const JOB3 = 'c3c3c3c3-0002-4c3c-8c3c-c3c3c3c3c3c3';
    const EXPORT3 = 'c3c3c3c3-0003-4c3c-8c3c-c3c3c3c3c3c3';
    const DELTA3 = 'c3c3c3c3-0004-4c3c-8c3c-c3c3c3c3c3c3';
    const PACK3 = 'c3c3c3c3-0005-4c3c-8c3c-c3c3c3c3c3c3';
    const HASH = 'b'.repeat(64);
    const MANIFEST = 'c'.repeat(64);

    beforeAll(async () => {
      await db.systemTx(async (tx) => {
        await tx.execute(sql`insert into plans (id, code, name) values (${PLAN3}, 'wave3c', 'Wave 3c')`);
        await tx.execute(sql`insert into jobs (id, company_id, job_number, job_sequence_no, job_type) values (${JOB3}, ${A}, 'SL-1030', 1030, 'PVB')`);
        await tx.execute(
          sql`insert into billing_events (id, company_id, job_id, job_version, job_type, kind, pv_units, battery_units, total_units) values (${EXPORT3}, ${A}, ${JOB3}, 1, 'PVB', 'export', 65, 154, 219)`,
        );
        await tx.execute(
          sql`update billing_events set status = 'paid', paid_at = now(), settlement = 'gateway', paid_units = 219, fee_cents = 8760 where id = ${EXPORT3}`,
        );
      });
    });

    it('records a delta as a charge or a credit, never both, and settles a credit only after the company agreed', async () => {
      const delta = (cols: string, values: ReturnType<typeof sql>) =>
        sql`insert into billing_events (id, company_id, job_id, job_version, job_type, kind, previous_event_id, prior_paid_units, ${sql.raw(cols)}) values (${DELTA3}, ${A}, ${JOB3}, 2, 'PVB', 'delta', ${EXPORT3}, 219, ${values})`;
      await expectDbError(
        db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into billing_events (company_id, job_id, job_version, job_type, kind, credit_units, credit_value_cents) values (${A}, ${JOB3}, 3, 'PVB', 'export', 5, 200)`),
        ),
        /billing_events_credit_ck/,
      );
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(delta('pv_units, total_units, credit_units, credit_value_cents', sql`4, 4, 5, 200`))),
        /billing_events_credit_ck/,
      );
      await db.tenantTx(A, (tx) => tx.execute(delta('credit_units, credit_value_cents', sql`5, 200`)));
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update billing_events set status = 'covered', settlement = 'no_charge', paid_at = now() where id = ${DELTA3}`)),
        /billing_events_agreed_ck/,
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update billing_events set agreed_at = now() where id = ${DELTA3}`)), /billing_events_agreed_ck/);
      await db.tenantTx(A, (tx) => tx.execute(sql`update billing_events set agreed_at = now(), agreed_by = ${UA} where id = ${DELTA3}`));
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update billing_events set credit_units = 50, credit_value_cents = 2000 where id = ${DELTA3}`)),
        /agreed delta keeps its agreement/,
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`update billing_events set status = 'covered', settlement = 'no_charge', paid_at = now() where id = ${DELTA3}`));
      const [row] = rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select status, credit_units, credit_value_cents from billing_events where id = ${DELTA3}`)));
      expect(row).toMatchObject({ status: 'covered', credit_units: 5, credit_value_cents: 200 });
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from billing_events where id = ${DELTA3}`)))).toHaveLength(0);
    });

    it('issues an invoice only with the issuer ABN and address, and freezes its content', async () => {
      const invoice = (number: string, abn: string | null, address: string | null) =>
        sql`insert into invoices (number, company_id, kind, billing_event_id, job_id, issued_on, billed_to_name, issuer_name, issuer_abn, issuer_address, issuer_phone, issuer_footer, subtotal_cents, total_cents, amount_received_cents)
            values (${number}, ${A}, 'service_fee', ${EXPORT3}, ${JOB3}, '2026-12-17', 'SunCo Pty Ltd', 'Solara Platform Pty Ltd', ${abn}, ${address}, '03 5550 0100', 'Thank you.', 8760, 8760, 8760)`;
      await expectDbError(db.systemTx((tx) => tx.execute(invoice('INV-3C-1', null, '1 Collins St, Melbourne VIC 3000'))), /invoices_issuer_ck/);
      await expectDbError(db.systemTx((tx) => tx.execute(invoice('INV-3C-1', '5300 4085 616', '1 Collins St, Melbourne VIC 3000'))), /invoices_issuer_ck/);
      await expectDbError(db.systemTx((tx) => tx.execute(invoice('INV-3C-1', '53004085616', null))), /invoices_issuer_ck/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(invoice('INV-3C-1', '53004085616', '1 Collins St, Melbourne VIC 3000'))), /row-level security/);
      await db.systemTx((tx) => tx.execute(invoice('INV-3C-1', '53004085616', '1 Collins St, Melbourne VIC 3000')));
      await expectDbError(db.systemTx((tx) => tx.execute(sql`update invoices set issuer_footer = 'Changed' where number = 'INV-3C-1'`)), /cannot|immutable|not permitted/i);
      await db.systemTx((tx) => tx.execute(sql`update invoices set pdf_status = 'ready', pdf_key = 'companies/x/invoices/INV-3C-1.pdf', pdf_sha256 = ${HASH} where number = 'INV-3C-1'`));
      const [inv] = rowsOf(await db.tenantTx(A, (tx) => tx.execute(sql`select issuer_phone, issuer_footer, pdf_status from invoices where number = 'INV-3C-1'`)));
      expect(inv).toMatchObject({ issuer_phone: '03 5550 0100', issuer_footer: 'Thank you.', pdf_status: 'ready' });
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from invoices`)))).toHaveLength(0);
    });

    it('freezes a generated evidence pack, lets it only be superseded and never deletes it', async () => {
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`insert into report_exports (id, company_id, job_id, job_version, version_no, kind, billing_event_id, approved_reviewer_id, approved_at, requested_by)
          values (${PACK3}, ${A}, ${JOB3}, 1, 1, 'evidence_pack', ${EXPORT3}, ${UA}, now(), ${UA})`),
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set status = 'generating', attempts = 1, started_at = now() where id = ${PACK3}`));
      const ready = (manifest: string | null) =>
        sql`update report_exports set status = 'ready', storage_key = 'companies/a/reports/pack-v1.pdf', sha256 = ${HASH}, manifest_sha256 = ${manifest}, byte_size = 2048, page_count = 4,
              generated_at = now(), generator_version = 'solara-pdf/1', cover = '{"jobNumber":"SL-1030"}'::jsonb where id = ${PACK3}`;
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(ready(null))), /report_exports_manifest_ck/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(ready('not-a-hash'))), /report_exports_hash_ck/);
      await db.tenantTx(A, (tx) => tx.execute(ready(MANIFEST)));

      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set sha256 = ${'d'.repeat(64)} where id = ${PACK3}`)), /keeps its file, hashes and contents/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set cover = '{"jobNumber":"SL-9999"}'::jsonb where id = ${PACK3}`)), /keeps its file/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set job_version = 2 where id = ${PACK3}`)), /report_exports\.job_version cannot be changed/);
      await expectDbError(
        db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set status = 'failed', failed_at = now(), error_code = 'X' where id = ${PACK3}`)),
        /can only be superseded|keeps its file/,
      );
      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update report_exports set download_count = download_count + 1, first_downloaded_at = now(), last_downloaded_at = now() where id = ${PACK3}`),
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set download_count = 0 where id = ${PACK3}`)), /only grows/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`delete from report_exports where id = ${PACK3}`)), /never deleted/);

      await db.tenantTx(A, (tx) =>
        tx.execute(sql`update report_exports set status = 'superseded', superseded_at = now(), superseded_reason = 'Material change v2' where id = ${PACK3}`),
      );
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set status = 'ready' where id = ${PACK3}`)), /can only be superseded/);
      await expectDbError(db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set superseded_reason = 'Other' where id = ${PACK3}`)), /superseded evidence pack is final/);
      // A superseded pack stays downloadable (T11): counters still move.
      await db.tenantTx(A, (tx) => tx.execute(sql`update report_exports set download_count = download_count + 1, last_downloaded_at = now() where id = ${PACK3}`));
      expect(rowsOf(await db.tenantTx(B, (tx) => tx.execute(sql`select id from report_exports`)))).toHaveLength(0);
      expect(rowsOf(await asPlatformUser(UP, (tx) => tx.execute(sql`select id from report_exports`)))).toHaveLength(0);

      // Draft previews are never billed and may be purged.
      const [preview] = rowsOf(
        await db.tenantTx(A, (tx) =>
          tx.execute(sql`insert into report_exports (company_id, job_id, job_version, version_no, kind, is_draft, requested_by) values (${A}, ${JOB3}, 2, 1, 'draft_preview', true, ${UA}) returning id`),
        ),
      );
      await db.tenantTx(A, (tx) => tx.execute(sql`delete from report_exports where id = ${preview.id}`));
    });
  });
});
