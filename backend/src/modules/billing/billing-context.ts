/*
 * Read helpers shared by the billing services: the company's plan and rate version in force, billing
 * settings (never hardcoded: every value comes from platform_settings or its registry default), seats,
 * the job and estimate a billing event bills, and the gateway availability as seen by a company.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { RESTRICTED_COMPANY_STATUSES } from '../../common/auth/permissions';
import type { Actor } from '../../common/context/request-context';
import { DEFAULT_TIMEZONE, isValidTimeZone, localIsoDate } from '../../common/utils/dates';
import type { Tx } from '../../database/db.types';
import { firstRow, rowsOf } from '../../database/rows';
import { companies, companySubscriptions, memberships, planVersions, plans, TAX_POLICIES, type TaxPolicy } from '../../database/schema';
import { includedUnitsAllocation, readSetting } from '../plans/plan-settings';
import type { CreditsAllocation, TaxConfig } from './billing-math';

export type CompanyRow = typeof companies.$inferSelect;
export type PlanVersionRow = typeof planVersions.$inferSelect;
export type SubscriptionRow = typeof companySubscriptions.$inferSelect;

export interface Blocker {
  code: string;
  message: string;
}

export interface PlanContext {
  company: CompanyRow;
  restricted: boolean;
  timezone: string;
  subscription: SubscriptionRow | null;
  planName: string | null;
  /** Active rate version of the subscribed plan (prices are prospective, BRD p5). */
  version: PlanVersionRow | null;
  /** Next scheduled version of the same plan, if any. */
  upcoming: PlanVersionRow | null;
}

export function companyTz(company: Pick<CompanyRow, 'timezone'> | null | undefined): string {
  const tz = company?.timezone;
  return tz && isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

export function isRestricted(status: string | null | undefined): boolean {
  return !!status && RESTRICTED_COMPANY_STATUSES.has(status);
}

export async function loadCompany(tx: Tx, companyId: string): Promise<CompanyRow> {
  const [row] = await tx.select().from(companies).where(eq(companies.id, companyId)).limit(1);
  if (!row) throw new Error(`Company ${companyId} not found`);
  return row;
}

/** Company, its current subscription and the plan's active (and next scheduled) rate version. */
export async function planContext(tx: Tx, companyId: string, now = new Date()): Promise<PlanContext> {
  const company = await loadCompany(tx, companyId);
  const timezone = companyTz(company);
  const today = localIsoDate(now, timezone);
  const subs = await tx
    .select()
    .from(companySubscriptions)
    .where(and(eq(companySubscriptions.companyId, companyId), inArray(companySubscriptions.status, ['active', 'expired'])))
    .orderBy(desc(companySubscriptions.startsOn))
    .limit(5);
  const subscription = subs.find((s) => s.status === 'active' && s.startsOn <= today) ?? subs[0] ?? null;
  let version: PlanVersionRow | null = null;
  let upcoming: PlanVersionRow | null = null;
  let planName: string | null = null;
  if (subscription) {
    const [plan] = await tx.select({ name: plans.name }).from(plans).where(eq(plans.id, subscription.planId)).limit(1);
    planName = plan?.name ?? null;
    const versions = await tx
      .select()
      .from(planVersions)
      .where(and(eq(planVersions.planId, subscription.planId), inArray(planVersions.status, ['active', 'scheduled'])))
      .orderBy(asc(planVersions.effectiveFrom));
    version = versions.find((v) => v.status === 'active') ?? null;
    upcoming = versions.find((v) => v.status === 'scheduled') ?? null;
    if (version) planName = version.name;
  }
  return { company, restricted: isRestricted(company.status), timezone, subscription, planName, version, upcoming };
}

/** Subscription usable for billing: active and covering today. */
export function liveSubscription(ctx: PlanContext, now = new Date()): SubscriptionRow | null {
  const s = ctx.subscription;
  if (!s || s.status !== 'active') return null;
  const today = localIsoDate(now, ctx.timezone);
  return s.startsOn <= today && s.endsOn >= today ? s : null;
}

/** Why the company cannot be charged export fees with its plan right now (empty when it can). */
export function rateBlockers(ctx: PlanContext, jobType?: string | null): Blocker[] {
  const out: Blocker[] = [];
  if (!liveSubscription(ctx)) out.push({ code: 'no_active_plan', message: 'Your company has no active plan. Contact the platform operator.' });
  const v = ctx.version;
  if (!v || v.pvRateCents === null || v.batteryRateCents === null) {
    out.push({ code: 'no_published_rate', message: 'No published price for your plan.' });
  } else if (jobType && !v.eligibleJobTypes.includes(jobType as never)) {
    out.push({ code: 'job_type_not_eligible', message: `${jobType} jobs are not billable on the ${v.name} plan. Contact the platform operator.` });
  }
  return out;
}

export async function seatsUsed(tx: Tx, companyId: string): Promise<number> {
  const row = firstRow<{ n: number | string }>(
    await tx.execute(sql`select count(*)::int as n from ${memberships} where ${memberships.companyId} = ${companyId} and ${memberships.status} in ('active', 'invited')`),
  );
  return Number(row?.n ?? 0);
}

// ------------------------------------------------------------------ settings

export interface InvoiceIssuer {
  name: string;
  abn: string;
  address: string;
  email: string | null;
  phone: string | null;
  footer: string | null;
}

/** billing.invoiceIssuer when complete (name ≥ 2 characters, 11-digit ABN, address); null = not configured. */
export async function invoiceIssuer(tx: Tx): Promise<InvoiceIssuer | null> {
  const value = await readSetting<Record<string, unknown> | null>(tx, 'billing.invoiceIssuer');
  if (!value || typeof value !== 'object') return null;
  const str = (k: string) => (typeof value[k] === 'string' && (value[k] as string).trim() ? (value[k] as string).trim() : null);
  const name = str('name');
  const abn = str('abn')?.replace(/\s+/g, '') ?? null;
  const address = str('address');
  if (!name || name.length < 2 || !abn || !/^\d{11}$/.test(abn) || !address) return null;
  return { name, abn, address, email: str('email'), phone: str('phone'), footer: str('footer') };
}

/** Tax policy for new quotes, purchases and invoices (billing.taxPolicy from billing.taxPolicyEffectiveFrom). */
export async function taxSetting(tx: Tx, now = new Date()): Promise<TaxConfig & { configured: boolean }> {
  const policyRaw = await readSetting<string>(tx, 'billing.taxPolicy');
  const from = await readSetting<string | null>(tx, 'billing.taxPolicyEffectiveFrom');
  const rate = await readSetting<number | null>(tx, 'billing.taxRateBp');
  const tz = await platformTz(tx);
  let policy: TaxPolicy = (TAX_POLICIES as readonly string[]).includes(policyRaw) ? (policyRaw as TaxPolicy) : 'to_be_confirmed';
  if (policy !== 'to_be_confirmed' && typeof from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(from) && from > localIsoDate(now, tz)) policy = 'to_be_confirmed';
  const rateBp = typeof rate === 'number' && Number.isSafeInteger(rate) && rate >= 0 ? rate : null;
  const configured = !(policy === 'gst_exclusive' || policy === 'gst_inclusive') || rateBp !== null;
  return { policy, rateBp: policy === 'to_be_confirmed' || policy === 'gst_free' ? null : rateBp, configured };
}

export const TAX_POLICY_LABELS: Record<TaxPolicy, string> = {
  to_be_confirmed: 'Tax treatment to be confirmed',
  gst_exclusive: 'GST added to the service fee',
  gst_inclusive: 'Service fee includes GST',
  gst_free: 'GST-free service fee',
};

export async function creditsAllocation(tx: Tx): Promise<CreditsAllocation> {
  const v = await readSetting<string>(tx, 'billing.creditsAllocation');
  return v === 'pv_first' || v === 'battery_first' ? v : 'higher_rate_first';
}

export { includedUnitsAllocation };

export async function numberSetting(tx: Tx, key: string, fallbackWhenInvalid: number): Promise<number> {
  const v = await readSetting<number>(tx, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : fallbackWhenInvalid;
}

export async function creditPurchaseLimits(tx: Tx): Promise<{ minUnits: number; maxUnits: number; minimumChargeCents: number | null }> {
  const limits = await readSetting<{ minUnits?: number; maxUnits?: number } | null>(tx, 'billing.creditPurchaseLimits');
  const minimum = await readSetting<number | null>(tx, 'billing.minimumChargeCents');
  const whole = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null);
  const minUnits = whole(limits?.minUnits) ?? 1;
  const maxUnits = Math.max(minUnits, whole(limits?.maxUnits) ?? minUnits);
  return { minUnits, maxUnits, minimumChargeCents: typeof minimum === 'number' && Number.isSafeInteger(minimum) && minimum > 0 ? minimum : null };
}

export async function platformTz(tx: Tx): Promise<string> {
  const tz = await readSetting<string>(tx, 'platform.timezone');
  return typeof tz === 'string' && isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

/**
 * Whether a payment gateway is active for hosted checkout, as far as a company may know (status only; the
 * configuration and secrets stay in platform scope, through the SECURITY DEFINER company_integration_status()).
 */
export async function gatewayAvailable(tx: Tx): Promise<boolean> {
  const rows = rowsOf<{ kind: string; status: string; health_status: string }>(await tx.execute(sql`select kind, status, health_status from company_integration_status()`));
  const payments = rows.find((r) => r.kind === 'payments');
  return !!payments && payments.status !== 'disabled' && payments.status !== 'not_configured' && payments.health_status !== 'outage';
}

// ------------------------------------------------------------------ jobs and estimates

export interface BillingJob {
  id: string;
  companyId: string;
  jobNumber: string;
  name: string | null;
  status: string;
  jobType: string;
  materialVersion: number;
  approvedMaterialVersion: number | null;
  currentEstimateId: string | null;
}

export async function loadJob(tx: Tx, companyId: string, jobId: string, lock = false): Promise<BillingJob | null> {
  const row = firstRow<{
    id: string;
    company_id: string;
    job_number: string;
    name: string | null;
    status: string;
    job_type: string;
    material_version: number;
    approved_material_version: number | null;
    current_estimate_id: string | null;
  }>(
    await tx.execute(sql`select id, company_id, job_number, name, status, job_type, material_version, approved_material_version, current_estimate_id
      from jobs where id = ${jobId} and company_id = ${companyId} ${lock ? sql`for update` : sql``}`),
  );
  if (!row) return null;
  return {
    id: row.id,
    companyId: row.company_id,
    jobNumber: row.job_number,
    name: row.name,
    status: row.status,
    jobType: row.job_type,
    materialVersion: Number(row.material_version),
    approvedMaterialVersion: row.approved_material_version === null ? null : Number(row.approved_material_version),
    currentEstimateId: row.current_estimate_id,
  };
}

/** The approved revision a billing event bills, or why the job is not billable now. */
export function jobChangedReason(job: BillingJob, jobVersion: number): string | null {
  if (job.status === 'cancelled') return 'This job was cancelled.';
  if (job.materialVersion !== jobVersion || job.approvedMaterialVersion !== jobVersion || !['approved', 'exported'].includes(job.status)) {
    return 'This job was reopened for review. A new quote is created after approval.';
  }
  return null;
}

export interface BillableEstimate {
  id: string;
  pvStcs: number;
  batteryStcs: number;
  totalStcs: number;
  pvRuleVersionId: string | null;
  batteryRuleVersionId: string | null;
  basis: string;
}

/**
 * The verified estimate of a job revision (BRD p11-13/14: a missing, removed or unverified rule never
 * charges zero). Returns null with the reason when charging must be blocked.
 */
export async function billableEstimate(tx: Tx, job: BillingJob, jobVersion: number): Promise<{ estimate: BillableEstimate | null; reason: string | null }> {
  if (!job.currentEstimateId) return { estimate: null, reason: 'This job has no STC estimate. Charging is blocked until a verified estimate exists.' };
  const row = firstRow<{
    id: string;
    status: string;
    basis: string;
    job_version: number | null;
    pv_stcs: number | null;
    battery_stcs: number | null;
    total_stcs: number | null;
    pv_rule_version_id: string | null;
    battery_rule_version_id: string | null;
  }>(
    await tx.execute(sql`select id, status, basis, job_version, pv_stcs, battery_stcs, total_stcs, pv_rule_version_id, battery_rule_version_id
      from stc_estimates where id = ${job.currentEstimateId} and company_id = ${job.companyId}`),
  );
  const unavailable = 'The applicable STC rule is missing or unverified. Charging is blocked until the platform publishes a verified rule.';
  if (!row || row.status !== 'current' || row.total_stcs === null) return { estimate: null, reason: unavailable };
  if (row.basis === 'example_only') return { estimate: null, reason: 'The estimate uses an illustrative example rule. Charging is blocked until a verified rule applies.' };
  if (Number(row.job_version) !== jobVersion) return { estimate: null, reason: 'The estimate belongs to an earlier revision of this job. Recalculate it before paying.' };
  return {
    estimate: {
      id: row.id,
      pvStcs: Number(row.pv_stcs ?? 0),
      batteryStcs: Number(row.battery_stcs ?? 0),
      totalStcs: Number(row.total_stcs),
      pvRuleVersionId: row.pv_rule_version_id,
      batteryRuleVersionId: row.battery_rule_version_id,
      basis: row.basis,
    },
    reason: null,
  };
}

/** Company session only (field app sessions do not use billing). */
export function companyIdOf(actor: Actor): string {
  return actor.companyId!;
}

/**
 * Included units of a subscription held by open hosted checkouts (BRD p5): billing events waiting for the
 * provider (status pending_payment with a created or pending payment) whose quote drew on this
 * subscription. They are not yet in included_units_used (that moves only when the payment is verified),
 * so quotes and checkouts subtract them to stop two open checkouts using the same allowance. A held
 * amount is freed automatically when the payment fails, expires or is cancelled, or the event is
 * superseded, because the event then no longer matches.
 */
export async function includedUnitsHeld(tx: Tx, subscriptionId: string, excludeEventId: string | null = null): Promise<number> {
  const row = firstRow<{ units: number }>(
    await tx.execute(sql`select coalesce(sum(e.included_units_applied), 0)::int as units
      from billing_events e join fee_quotes q on q.id = e.current_quote_id
      where q.subscription_id = ${subscriptionId} and e.status = 'pending_payment' and e.included_units_applied > 0
        and (${excludeEventId}::uuid is null or e.id <> ${excludeEventId}::uuid)
        and exists (select 1 from payments p where p.billing_event_id = e.id and p.status in ('created', 'pending'))`),
  );
  return Number(row?.units ?? 0);
}

/** Locks the subscription row (serialises included-unit draws) and returns the units still free. */
export async function lockIncludedRemaining(tx: Tx, subscriptionId: string, excludeEventId: string | null): Promise<{ allowance: number; used: number; held: number; remaining: number }> {
  const [sub] = await tx
    .select({ allowance: companySubscriptions.unitsAllowance, used: companySubscriptions.includedUnitsUsed })
    .from(companySubscriptions)
    .where(eq(companySubscriptions.id, subscriptionId))
    .for('update');
  if (!sub) return { allowance: 0, used: 0, held: 0, remaining: 0 };
  const held = await includedUnitsHeld(tx, subscriptionId, excludeEventId);
  return { allowance: sub.allowance, used: sub.used, held, remaining: Math.max(0, sub.allowance - sub.used - held) };
}
