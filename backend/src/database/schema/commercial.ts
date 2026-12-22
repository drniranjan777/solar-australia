import { sql, type SQLWrapper } from 'drizzle-orm';
import { type AnyPgColumn, bigint, boolean, check, date, index, integer, jsonb, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, JOB_TYPES, pk, rowVersion, tstz, updatedAt, table } from './_common';
import { companies, users } from './identity';
import { stcRuleVersions } from './master';
import { stcEstimates } from './outputs';
import { jobs } from './work';

/*
 * Commercial domain (BRD p5, p11, p12, p13; S05, S06, S14–S16, S19, S25, UI-05, UI-12, C19, C21–C23,
 * C35, C36, C46–C49): plans and plan versions (the BRD "rate version"), company subscriptions,
 * prepaid credits and the append-only credit ledger, billing events, fee quotes, credit
 * reservations, payments (export fees and credit purchases), refunds, invoices and receipts,
 * provider webhook events, reconciliation, and gateway / integration configuration.
 *
 * BRD p13 chain: calculation → fee quote → reservation → payment or credit entry → invoice and
 * reversal. Money is integer cents in AUD; units are whole STC service units.
 *
 * Spec entity names map onto these tables (never duplicated):
 *   tenant_subscriptions / company_subscription → company_subscriptions
 *   RateVersion / rate_versions                 → plan_versions
 *   credit_account                              → company_credit_balances
 *   ledger_entry / CreditLedgerEntry            → credit_ledger_entries
 *   CreditPurchase                              → credit_purchases
 *   payment_transaction(s) / Payment            → payments (refund transactions are confirmed
 *                                                 refunds rows, numbered from the same TX- sequence)
 *   refund_request                              → refunds
 *   payment_events / PaymentProviderEvent       → payment_webhook_events
 *   ReceiptDelivery                             → platform message_deliveries (relatedEntityType 'invoice')
 *   payment_settings / payment_gateway_config /
 *   integration_config                          → integration_settings
 */

/** Renders compile-time constant values as the body of a SQL `in (...)` list. Never pass user input. */
const sqlList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

/** Tax arithmetic shared by quotes, credit purchases and invoices (BRD p5: show tax separately once agreed). */
const taxConsistent = (policy: SQLWrapper, base: SQLWrapper, tax: SQLWrapper, total: SQLWrapper) =>
  sql`${tax} >= 0 and ((${policy} = 'gst_exclusive' and ${total} = ${base} + ${tax}) or (${policy} = 'gst_inclusive' and ${total} = ${base} and ${tax} <= ${base}) or (${policy} in ('gst_free', 'to_be_confirmed') and ${tax} = 0 and ${total} = ${base}))`;

// ------------------------------------------------------------------ shared commercial enums
/**
 * Tax treatment snapshotted on quotes, credit purchases and invoices. GST on service fees is an open
 * decision (BRD p11, p12), so the default policy is `to_be_confirmed` (no tax line, tax = 0).
 */
export const TAX_POLICIES = ['to_be_confirmed', 'gst_exclusive', 'gst_inclusive', 'gst_free'] as const;
export type TaxPolicy = (typeof TAX_POLICIES)[number];

export const PAYMENT_PROVIDERS = ['sandbox', 'stripe'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

/** Sandbox and live are separate configurations; only the active one processes checkouts (BRD p5, S15). */
export const PAYMENT_MODES = ['sandbox', 'live'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

// ------------------------------------------------------------------ feature flags (S06)
/**
 * Platform-wide master data (no tenant column; readable by every tenant, written by Super Admin):
 * the data-driven options of the S06 "Feature flags" multi-select (GET /platform/feature-flags).
 * Plan versions store the enabled codes in `plan_versions.features`.
 */
export const featureFlags = table('feature_flags', {
  code: text().primaryKey(),
  label: text().notNull(),
  description: text(),
  active: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ------------------------------------------------------------------ plans & pricing (S05, S06; BRD p5 plan builder, unit pricing)
export const PLAN_STATUSES = ['draft', 'active', 'archived'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/**
 * Platform-wide master data (read by all tenants, written by Super Admin only). A plan is `draft`
 * until its first version activates (S06 "/plans/new"); `name` is copied from the version that
 * activates. S05 shows "To be confirmed" for a plan without an active version.
 */
export const plans = table(
  'plans',
  {
    id: pk(),
    code: text().notNull(),
    name: text().notNull(),
    description: text(),
    status: text({ enum: PLAN_STATUSES }).notNull().default('draft'),
    /** S05 card order (spec `displayOrder`). */
    sortOrder: integer().notNull().default(0),
    archivedAt: tstz(),
    archivedBy: uuid(),
    archiveReason: text(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('plans_code_uq').on(t.code),
    // S06 "Plan name": unique among non-archived plans, case-insensitive.
    uniqueIndex('plans_name_uq')
      .on(sql`lower(${t.name})`)
      .where(sql`${t.status} <> 'archived'`),
    check('plans_archived_ck', sql`${t.status} <> 'archived' or ${t.archivedAt} is not null`),
  ],
);

/**
 * draft → scheduled (S06 "Schedule rate", needs a change note) → active (00:00 platform time on
 * effectiveFrom) → archived (superseded by the next version). A scheduled version may be cancelled
 * with a reason before it activates. Draft versions may be discarded (deleted).
 */
export const PLAN_VERSION_STATUSES = ['draft', 'scheduled', 'active', 'archived', 'cancelled'] as const;
export type PlanVersionStatus = (typeof PLAN_VERSION_STATUSES)[number];

/** S06 "Renewal" (the pilot offers monthly and annual). */
export const BILLING_CYCLES = ['monthly', 'quarterly', 'annual'] as const;

/** Unit the administrator typed the price in (S06 "Price unit" tile); stored values are always whole cents. */
export const RATE_ENTRY_UNITS = ['cents', 'aud'] as const;

/** S06 "Billing event". Only the first approved final export is enabled in the pilot (BRD p12; others need finance approval). */
export const BILLING_TRIGGERS = ['first_approved_export'] as const;

/**
 * Versioned plan terms and STC unit pricing: the BRD "rate version" (BRD p5 plan builder and unit
 * pricing; S05, S06). One draft and one active version per plan. Scheduled, active and archived
 * versions never overlap per plan (trigger plan_versions_no_overlap, 23P01). Non-draft versions are
 * read-only apart from lifecycle columns; quotes, payments and ledger entries keep the version they
 * snapshotted, so new prices apply prospectively (BRD p5, p12).
 */
export const planVersions = table(
  'plan_versions',
  {
    id: pk(),
    planId: uuid()
      .notNull()
      .references(() => plans.id),
    versionNo: integer().notNull(),
    status: text({ enum: PLAN_VERSION_STATUSES }).notNull().default('draft'),
    /** S06 "Plan name" (2–40 characters); copied to plans.name when this version activates. */
    name: text().notNull(),
    /** Version this draft was copied from (S06 "Create new version" sends basedOnVersionId). */
    basedOnVersionId: uuid().references((): AnyPgColumn => planVersions.id),
    billingCycle: text({ enum: BILLING_CYCLES }).notNull().default('monthly'),
    /** S06 "Validity": default subscription length in months for companies on this plan. */
    validityMonths: integer().notNull().default(12),
    /** S06 "User limit" (1–10,000): active and invited seats per company (C24). Required once scheduled. */
    userLimit: integer(),
    /** S06 "Included STCs": units included per subscription period, applied PV first, then battery (BRD p5). */
    includedUnits: integer().notNull().default(0),
    /** S06 "Overage": true = charge the plan rate per STC; false = block exports until prepaid credits cover them. */
    overageAllowed: boolean().notNull().default(true),
    billingTrigger: text({ enum: BILLING_TRIGGERS }).notNull().default('first_approved_export'),
    /** Subscription price per billing cycle in cents; 0 = usage-based only (the pilot). */
    priceCents: integer().notNull().default(0),
    /** PV STC service fee per unit in whole cents (BRD p5: non-negative, no fractional cents). Required once scheduled. */
    pvRateCents: integer(),
    /** Battery STC service fee per unit in whole cents; may differ from PV (BRD p12 open decision). Required once scheduled. */
    batteryRateCents: integer(),
    enteredUnit: text({ enum: RATE_ENTRY_UNITS }).notNull().default('cents'),
    /** Price per prepaid credit unit (C46 "Rate per unit"); null = prepaid credits are not offered on this plan. */
    creditUnitPriceCents: integer(),
    /** Months until purchased credits expire; null = no expiry (BRD p12: prepaid expiry is a Finance decision). */
    creditExpiryMonths: integer(),
    currency: text().notNull().default('AUD'),
    /** Enabled feature flag codes (feature_flags.code). */
    features: jsonb().$type<string[]>().notNull().default([]),
    /** S06 "Eligible job types" (at least one; battery-only and SWH are outside the pilot, BRD p2). */
    eligibleJobTypes: text({ enum: JOB_TYPES })
      .array()
      .notNull()
      .default(sql`array['PV','PVB']::text[]`),
    /** First day the version applies (00:00 platform time). Must be today or later when scheduled. Required once scheduled. */
    effectiveFrom: date(),
    /** Last day the version applies; set when a successor is scheduled, cleared if that successor is cancelled. */
    effectiveTo: date(),
    /** Required to schedule (S06 modal "Change note", ≤ 500 characters). */
    changeNote: text(),
    createdBy: uuid(),
    updatedBy: uuid(),
    /** Who scheduled ("published") the version; it is read-only from then on (S05, S06). */
    publishedBy: uuid(),
    publishedAt: tstz(),
    /** Set by the 00:00 activation job. */
    activatedAt: tstz(),
    /** Set when the next version activates. */
    archivedAt: tstz(),
    cancelledBy: uuid(),
    cancelledAt: tstz(),
    cancelReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('plan_versions_no_uq').on(t.planId, t.versionNo),
    uniqueIndex('plan_versions_one_draft_uq')
      .on(t.planId)
      .where(sql`${t.status} = 'draft'`),
    uniqueIndex('plan_versions_one_active_uq')
      .on(t.planId)
      .where(sql`${t.status} = 'active'`),
    index('plan_versions_plan_status_idx').on(t.planId, t.status, t.effectiveFrom),
    index('plan_versions_due_idx')
      .on(t.effectiveFrom)
      .where(sql`${t.status} = 'scheduled'`),
    check(
      'plan_versions_amounts_ck',
      sql`${t.priceCents} >= 0 and ${t.includedUnits} >= 0 and (${t.userLimit} is null or ${t.userLimit} between 1 and 10000) and ${t.validityMonths} between 1 and 120`,
    ),
    check(
      'plan_versions_rates_ck',
      sql`(${t.pvRateCents} is null or ${t.pvRateCents} between 0 and 100000) and (${t.batteryRateCents} is null or ${t.batteryRateCents} between 0 and 100000) and (${t.creditUnitPriceCents} is null or ${t.creditUnitPriceCents} between 1 and 100000) and (${t.creditExpiryMonths} is null or ${t.creditExpiryMonths} between 1 and 120)`,
    ),
    check(
      'plan_versions_schedulable_ck',
      sql`${t.status} = 'draft' or (${t.pvRateCents} is not null and ${t.batteryRateCents} is not null and ${t.userLimit} is not null and ${t.effectiveFrom} is not null and ${t.changeNote} is not null)`,
    ),
    check('plan_versions_period_ck', sql`${t.effectiveTo} is null or ${t.effectiveTo} >= ${t.effectiveFrom}`),
    check('plan_versions_cancel_ck', sql`${t.status} <> 'cancelled' or (${t.cancelledAt} is not null and ${t.cancelReason} is not null)`),
    check('plan_versions_job_types_ck', sql`cardinality(${t.eligibleJobTypes}) >= 1 and ${t.eligibleJobTypes} <@ array[${sqlList(JOB_TYPES)}]::text[]`),
    check('plan_versions_currency_ck', sql`${t.currency} = 'AUD'`),
  ],
);

// ------------------------------------------------------------------ subscriptions (S02, S03, S22; BRD p5 expiry)
export const SUBSCRIPTION_STATUSES = ['scheduled', 'active', 'superseded', 'expired', 'cancelled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** S03 "Reason for change" (BRD p5: require a reason for access changes); new_company for S22 onboarding. */
export const SUBSCRIPTION_CHANGE_REASONS = ['new_company', 'renewal', 'plan_change', 'correction', 'customer_request', 'security', 'other'] as const;

/**
 * A company's plan and validity window. Periods of scheduled, active, superseded and expired rows
 * never overlap per company (trigger company_subscriptions_no_overlap, 23P01); restricted mode
 * applies once the active subscription has ended (BRD p5). Prices always come from the plan's
 * version active on the quote date; planVersionId records the version in effect when this
 * subscription started (null when the plan had none, e.g. a "To be confirmed" trial).
 */
export const companySubscriptions = table(
  'company_subscriptions',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    planId: uuid()
      .notNull()
      .references(() => plans.id),
    planVersionId: uuid().references(() => planVersions.id),
    status: text({ enum: SUBSCRIPTION_STATUSES }).notNull().default('active'),
    /** S03 "Valid from" (inclusive). */
    startsOn: date().notNull(),
    /** S03 "Valid until" (inclusive). */
    endsOn: date().notNull(),
    autoRenew: boolean().notNull().default(false),
    /** Negotiated seat limit for this company; null = the active plan version's userLimit applies. */
    seatLimit: integer(),
    /** Included units for this subscription period (snapshot of plan_versions.includedUnits). */
    unitsAllowance: integer().notNull().default(0),
    /** Included units already applied to billing events in this period. */
    includedUnitsUsed: integer().notNull().default(0),
    changeReasonCode: text({ enum: SUBSCRIPTION_CHANGE_REASONS }).notNull(),
    /** Required when changeReasonCode = 'other' (≤ 500 characters). */
    changeNote: text(),
    /** Subscription this one renews or replaces. */
    previousSubscriptionId: uuid().references((): AnyPgColumn => companySubscriptions.id),
    activatedAt: tstz(),
    /** When a superseded or expired subscription stopped applying. */
    endedAt: tstz(),
    cancelledAt: tstz(),
    cancelledBy: uuid(),
    cancelReason: text(),
    createdBy: uuid(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    index('company_subscriptions_company_idx').on(t.companyId, t.status),
    uniqueIndex('company_subscriptions_one_active_uq')
      .on(t.companyId)
      .where(sql`${t.status} = 'active'`),
    index('company_subscriptions_plan_idx').on(t.planId, t.status),
    // S02 "Expiring" (active and ending within the configured threshold) and the expiry sweep.
    index('company_subscriptions_ending_idx').on(t.status, t.endsOn),
    check('company_subscriptions_period_ck', sql`${t.endsOn} >= ${t.startsOn}`),
    check(
      'company_subscriptions_units_ck',
      sql`${t.unitsAllowance} >= 0 and ${t.includedUnitsUsed} between 0 and ${t.unitsAllowance} and (${t.seatLimit} is null or ${t.seatLimit} between 1 and 10000)`,
    ),
    check('company_subscriptions_reason_ck', sql`${t.changeReasonCode} <> 'other' or ${t.changeNote} is not null`),
    check('company_subscriptions_cancel_ck', sql`${t.status} <> 'cancelled' or (${t.cancelledAt} is not null and ${t.cancelReason} is not null)`),
  ],
);

// ------------------------------------------------------------------ credits & ledger (S14, S14-A, S25, C21, C46; BRD p5 STC controls, p12)
/**
 * Current credit position per company (S14 KPIs, S25 "Available", C21), updated under a row lock
 * in the same transaction as each ledger entry. CHECKs keep balances non-negative (BRD p12).
 */
export const companyCreditBalances = table(
  'company_credit_balances',
  {
    companyId: uuid()
      .primaryKey()
      .references(() => companies.id),
    /** Units free to reserve or spend (excludes reserved units). */
    availableUnits: integer().notNull().default(0),
    /** Units held by active reservations (checkout in progress). */
    reservedUnits: integer().notNull().default(0),
    /** Lifetime units consumed by settled exports. */
    usedUnits: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [check('credit_balances_non_negative_ck', sql`${t.availableUnits} >= 0 and ${t.reservedUnits} >= 0 and ${t.usedUnits} >= 0`)],
);

/**
 * Ledger entry types. Spec kinds map as: credit_purchase → purchase, plan_allowance → allowance,
 * reservation_hold → hold, reservation_release → release, reservation_consume → usage,
 * adjustment_add / adjustment_remove → adjustment (sign of units), refund_reversal → reversal,
 * credit_expiry → expiry. `grant` adds credits without payment, `paid_usage` records card-settled
 * units for the usage statement (no balance change) and `opening` carries a migrated balance.
 */
export const LEDGER_ENTRY_TYPES = [
  'opening',
  'purchase',
  'grant',
  'allowance',
  'hold',
  'release',
  'usage',
  'paid_usage',
  'reversal',
  'adjustment',
  'expiry',
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

/**
 * Immutable credit ledger (append-only; trigger credit_ledger_entries_append_only blocks UPDATE and
 * DELETE). Deltas move units between available, reserved and used; corrections are new entries
 * (reversal / adjustment), never edits (BRD p12 "Post an immutable ledger entry"). The S14 ledger is a
 * read model over these entries plus TX, RES and case-referenced adjustments.
 */
export const creditLedgerEntries = table(
  'credit_ledger_entries',
  {
    id: pk(),
    seq: bigint({ mode: 'number' }).generatedAlwaysAsIdentity(),
    /** LE-###### (S14-A "Ledger entry"). */
    reference: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    entryType: text({ enum: LEDGER_ENTRY_TYPES }).notNull(),
    /** Signed units as shown in the S14 / C21 "Units" column. */
    units: integer().notNull(),
    availableDelta: integer().notNull().default(0),
    reservedDelta: integer().notNull().default(0),
    usedDelta: integer().notNull().default(0),
    /** Available units after this entry (statement balance). */
    availableAfter: integer().notNull(),
    /** Reserved units after this entry. */
    reservedAfter: integer().notNull(),
    /** Signed money value linked to the entry in cents (e.g. purchase amount, reversal); null when none. */
    amountCents: integer(),
    /** Rate version in force for the posting ("group paid usage by rate version", BRD p5). */
    planVersionId: uuid().references((): AnyPgColumn => planVersions.id),
    /** Subscription whose included units an `allowance` entry draws on. */
    subscriptionId: uuid().references((): AnyPgColumn => companySubscriptions.id),
    jobId: uuid().references((): AnyPgColumn => jobs.id),
    billingEventId: uuid().references((): AnyPgColumn => billingEvents.id),
    paymentId: uuid().references((): AnyPgColumn => payments.id),
    reservationId: uuid().references((): AnyPgColumn => creditReservations.id),
    adjustmentId: uuid().references((): AnyPgColumn => creditAdjustments.id),
    creditPurchaseId: uuid().references((): AnyPgColumn => creditPurchases.id),
    refundId: uuid().references((): AnyPgColumn => refunds.id),
    /** Entry this one reverses (refund reversal, expiry of a purchase lot). */
    reversesEntryId: uuid().references((): AnyPgColumn => creditLedgerEntries.id),
    /** Unique per company so each posting happens once, e.g. `reservation:{id}:consume`, `credit_purchase:{id}:paid`. */
    idempotencyKey: text().notNull(),
    description: text().notNull(),
    reason: text(),
    createdBy: uuid(),
    /** Second person who approved the adjustment behind this entry (BRD p5, p11). */
    approvedBy: uuid(),
    correlationId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('credit_ledger_reference_uq').on(t.reference),
    uniqueIndex('credit_ledger_idempotency_uq').on(t.companyId, t.idempotencyKey),
    index('credit_ledger_company_idx').on(t.companyId, t.seq),
    index('credit_ledger_company_created_idx').on(t.companyId, t.createdAt),
    index('credit_ledger_job_idx').on(t.jobId),
    index('credit_ledger_payment_idx').on(t.paymentId),
    index('credit_ledger_reservation_idx').on(t.reservationId),
    index('credit_ledger_purchase_idx').on(t.creditPurchaseId),
    check('credit_ledger_balances_ck', sql`${t.availableAfter} >= 0 and ${t.reservedAfter} >= 0`),
  ],
);

export const CREDIT_ADJUSTMENT_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;
export type CreditAdjustmentStatus = (typeof CREDIT_ADJUSTMENT_STATUSES)[number];

/**
 * Manual credit corrections (S25 request, S14-A review): a reason and approval by a named second
 * person (BRD p5 STC controls, p11). The balance changes only on approval, under a row lock, never
 * below zero (BRD p12); evidence and certificate estimates are never touched (BRD p11).
 * `reference` is the external case reference typed by staff, e.g. CS-1834 (`^[A-Z]{2,5}-\d{1,8}$`).
 */
export const creditAdjustments = table(
  'credit_adjustments',
  {
    id: pk(),
    reference: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** Signed: positive = "Add credit", negative = "Remove credit"; magnitude 1–100,000 (S25). */
    units: integer().notNull(),
    /** Optional classification for reporting; S25 captures free-text reason only. */
    reasonCode: text(),
    /** S25 "Reason" (10–500 characters). */
    reason: text().notNull(),
    relatedJobId: uuid().references((): AnyPgColumn => jobs.id),
    relatedPaymentId: uuid().references((): AnyPgColumn => payments.id),
    status: text({ enum: CREDIT_ADJUSTMENT_STATUSES }).notNull().default('pending'),
    requestedBy: uuid()
      .notNull()
      .references(() => users.id),
    requestedAt: createdAt(),
    /** Named second reviewer: an active platform user holding platform.ledger.approve, not the requester (S25). */
    secondReviewerId: uuid()
      .notNull()
      .references(() => users.id),
    decidedBy: uuid().references(() => users.id),
    decidedAt: tstz(),
    /** S14-A "Decision note" (≤ 500 characters; required to reject). */
    decisionNote: text(),
    withdrawnAt: tstz(),
    /** Available units immediately before and after approval (S14-A). */
    availableBefore: integer(),
    availableAfter: integer(),
    ledgerEntryId: uuid().references((): AnyPgColumn => creditLedgerEntries.id),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('credit_adjustments_reference_uq').on(t.reference),
    index('credit_adjustments_company_idx').on(t.companyId, t.status, t.requestedAt),
    index('credit_adjustments_reviewer_idx').on(t.secondReviewerId, t.status),
    check('credit_adjustments_nonzero_ck', sql`${t.units} <> 0 and abs(${t.units}) <= 100000`),
    check(
      'credit_adjustments_second_person_ck',
      sql`${t.secondReviewerId} <> ${t.requestedBy} and (${t.decidedBy} is null or ${t.decidedBy} = ${t.secondReviewerId})`,
    ),
    check(
      'credit_adjustments_decision_ck',
      sql`(${t.status} not in ('approved', 'rejected') or (${t.decidedBy} is not null and ${t.decidedAt} is not null)) and (${t.status} <> 'rejected' or ${t.decisionNote} is not null) and (${t.status} <> 'approved' or (${t.ledgerEntryId} is not null and ${t.availableAfter} is not null)) and (${t.status} <> 'withdrawn' or ${t.withdrawnAt} is not null) and (${t.availableAfter} is null or ${t.availableAfter} >= 0)`,
    ),
  ],
);

export const CREDIT_PURCHASE_STATUSES = ['pending', 'paid', 'failed', 'cancelled', 'expired'] as const;
export type CreditPurchaseStatus = (typeof CREDIT_PURCHASE_STATUSES)[number];

/**
 * Prepaid STC credit purchase (CR-###; C46, C47, C49; S14). Paid by hosted checkout only; credits
 * are posted to the ledger once, when the provider confirms payment (BRD p12). A pending purchase
 * blocks another purchase for the company, preventing duplicate charges (BRD p2). A paid purchase
 * is a credit lot: unitsRemaining tracks unused units for oldest-expiry-first consumption, expiry
 * and refunds of unused credits (S16). Credits carry no certificate ownership (C46).
 */
export const creditPurchases = table(
  'credit_purchases',
  {
    id: pk(),
    /** CR-### (C46 response `number`). */
    number: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** Rate version that priced the purchase (plan_versions.creditUnitPriceCents). */
    planVersionId: uuid()
      .notNull()
      .references(() => planVersions.id),
    subscriptionId: uuid().references(() => companySubscriptions.id),
    /** Units bought (platform setting billing.creditPurchaseLimits bounds the request). */
    units: integer().notNull(),
    unitPriceCents: integer().notNull(),
    /** units × unitPriceCents, before tax (C46 "Service cost"). */
    amountCents: integer().notNull(),
    taxPolicy: text({ enum: TAX_POLICIES }).notNull().default('to_be_confirmed'),
    /** Basis points, e.g. 1000 = 10 %, once a tax policy is agreed. */
    taxRateBp: integer(),
    taxCents: integer().notNull().default(0),
    /** Amount charged through hosted checkout. */
    totalCents: integer().notNull(),
    currency: text().notNull().default('AUD'),
    status: text({ enum: CREDIT_PURCHASE_STATUSES }).notNull().default('pending'),
    /** Available credits before and after posting (C49 receipt). */
    openingBalance: integer(),
    closingBalance: integer(),
    /** Expiry of these credits when the plan defines one (C46 "Credits expire"). */
    expiresOn: date(),
    unitsRemaining: integer().notNull().default(0),
    unitsExpired: integer().notNull().default(0),
    paidAt: tstz(),
    failedAt: tstz(),
    cancelledAt: tstz(),
    expiredAt: tstz(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('credit_purchases_number_uq').on(t.number),
    uniqueIndex('credit_purchases_one_pending_uq')
      .on(t.companyId)
      .where(sql`${t.status} = 'pending'`),
    index('credit_purchases_company_idx').on(t.companyId, t.createdAt),
    index('credit_purchases_lots_idx')
      .on(t.companyId, t.expiresOn)
      .where(sql`${t.status} = 'paid' and ${t.unitsRemaining} > 0`),
    check('credit_purchases_amount_ck', sql`${t.units} > 0 and ${t.unitPriceCents} > 0 and ${t.amountCents} = ${t.units}::bigint * ${t.unitPriceCents}`),
    check('credit_purchases_tax_ck', taxConsistent(t.taxPolicy, t.amountCents, t.taxCents, t.totalCents)),
    check('credit_purchases_lot_ck', sql`${t.unitsRemaining} >= 0 and ${t.unitsExpired} >= 0 and ${t.unitsRemaining} + ${t.unitsExpired} <= ${t.units}`),
    check('credit_purchases_paid_ck', sql`${t.status} <> 'paid' or (${t.paidAt} is not null and ${t.closingBalance} is not null)`),
    check('credit_purchases_currency_ck', sql`${t.currency} = 'AUD'`),
  ],
);

// ------------------------------------------------------------------ billing events & quotes (C19, C22; BRD p12 Quote, Changed job; T10, T11)
/** export = first approved final export (spec trigger first_approved_export); delta = agreed difference after a paid export (change_delta). */
export const BILLING_EVENT_KINDS = ['export', 'delta'] as const;

export const BILLING_EVENT_STATUSES = [
  'open',
  'quoted',
  'reserved',
  'pending_payment',
  'paid',
  'covered',
  'failed',
  'cancelled',
  'refunded',
  'partially_refunded',
  'superseded',
] as const;
export type BillingEventStatus = (typeof BILLING_EVENT_STATUSES)[number];

/**
 * How a settled event was paid (S14 "settlement"): card, prepaid credits, plan included units, a mix,
 * or no_charge for a delta with no additional billable units.
 */
export const BILLING_SETTLEMENTS = ['gateway', 'prepaid_credits', 'included_units', 'mixed', 'no_charge'] as const;

/**
 * One chargeable event per approved job version (BRD p12 "charge once"; T10, T11). A job's first
 * approved final export creates its single live `export` event; a later material version creates a
 * `delta` event for the agreed difference only ("never bill all prior units again"). Pack generation
 * retries, re-downloads and draft previews reuse the event and never charge again. An unpaid event
 * whose job version changed is `superseded` and re-created for the new version. Pack versions point
 * here through report_exports.billingEventId.
 */
export const billingEvents = table(
  'billing_events',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    jobId: uuid()
      .notNull()
      .references((): AnyPgColumn => jobs.id),
    /** Job material version (jobs.materialVersion) this event bills. */
    jobVersion: integer().notNull(),
    /** Job type at approval; must be eligible on the plan version (plan_versions.eligibleJobTypes). */
    jobType: text({ enum: JOB_TYPES }).notNull(),
    kind: text({ enum: BILLING_EVENT_KINDS }).notNull(),
    status: text({ enum: BILLING_EVENT_STATUSES }).notNull().default('open'),
    /** For a delta: the job's latest paid event. For a replacement: the event it supersedes. */
    previousEventId: uuid().references((): AnyPgColumn => billingEvents.id),
    /** Eligible units billed by this event (for a delta, the additional units only). */
    pvUnits: integer().notNull().default(0),
    batteryUnits: integer().notNull().default(0),
    totalUnits: integer().notNull().default(0),
    /** Units already paid for this job by earlier events (BRD p12 "compare billable units to paid units"). */
    priorPaidUnits: integer().notNull().default(0),
    /**
     * Delta credit (BRD-p12-20): units already paid that the changed job no longer needs (prior paid
     * units − billable units of the new version, when positive). A delta is either a charge
     * (totalUnits > 0) or a credit (creditUnits > 0), never both; an export event never carries a
     * credit. The credit itself is issued by the platform (credit adjustment or refund with a credit
     * note); this row records what the company agreed to.
     */
    creditUnits: integer().notNull().default(0),
    /** Value of creditUnits at the rates of the paid event(s) they come from, cents. */
    creditValueCents: integer().notNull().default(0),
    /**
     * Mixed change (one unit type rose, the other fell): the reduced units that this charge does not
     * credit. Shown to the company and Finance (C22, S14); a credit for them is a manual adjustment.
     */
    uncreditedReductionUnits: integer().notNull().default(0),
    /**
     * Company agreement to a delta (BRD-p12-20 "ask the company to agree a delta charge or credit").
     * A charge is agreed by accepting its fee quote; a credit is agreed here before it is settled.
     */
    agreedAt: tstz(),
    agreedBy: uuid(),
    currentQuoteId: uuid().references((): AnyPgColumn => feeQuotes.id),
    /** Rate version of the quote that settled the event ("group paid usage by rate version", BRD p5; S19). */
    planVersionId: uuid().references(() => planVersions.id),
    settlement: text({ enum: BILLING_SETTLEMENTS }),
    includedUnitsApplied: integer().notNull().default(0),
    creditsAppliedUnits: integer().notNull().default(0),
    /** Chargeable units settled by card and/or credits (spec paid_units; excludes included units). */
    paidUnits: integer().notNull().default(0),
    /** Fee settled before tax, cents (spec fee_total_cents). */
    feeCents: integer().notNull().default(0),
    /** Units reversed by confirmed refunds (S14 "reversed"). */
    reversedUnits: integer().notNull().default(0),
    refundedCents: integer().notNull().default(0),
    /** Payment that settled the event (spec paidPaymentId); a later duplicate success goes to reconciliation. */
    paidPaymentId: uuid().references((): AnyPgColumn => payments.id),
    paidAt: tstz(),
    failedAt: tstz(),
    cancelledAt: tstz(),
    cancelledBy: uuid(),
    cancelReason: text(),
    supersededAt: tstz(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('billing_events_one_export_per_job_uq')
      .on(t.jobId)
      .where(sql`${t.kind} = 'export' and ${t.status} not in ('cancelled', 'superseded')`),
    // Idempotent per approved revision (C19): one live event per job version, so one paid event per version.
    uniqueIndex('billing_events_job_version_uq')
      .on(t.jobId, t.jobVersion)
      .where(sql`${t.status} not in ('cancelled', 'superseded')`),
    index('billing_events_company_idx').on(t.companyId, t.createdAt),
    index('billing_events_company_status_idx').on(t.companyId, t.status),
    index('billing_events_company_paid_idx').on(t.companyId, t.paidAt),
    index('billing_events_job_idx').on(t.jobId, t.createdAt),
    index('billing_events_plan_version_idx').on(t.planVersionId, t.paidAt),
    check(
      'billing_events_units_ck',
      sql`${t.pvUnits} >= 0 and ${t.batteryUnits} >= 0 and ${t.totalUnits} = ${t.pvUnits} + ${t.batteryUnits} and ${t.priorPaidUnits} >= 0`,
    ),
    check(
      'billing_events_settled_ck',
      sql`${t.includedUnitsApplied} >= 0 and ${t.creditsAppliedUnits} >= 0 and ${t.paidUnits} >= 0 and ${t.paidUnits} + ${t.includedUnitsApplied} <= ${t.totalUnits} and ${t.creditsAppliedUnits} <= ${t.paidUnits} and ${t.reversedUnits} between 0 and ${t.paidUnits} and ${t.feeCents} >= 0 and ${t.refundedCents} >= 0`,
    ),
    check(
      'billing_events_paid_ck',
      sql`${t.status} not in ('paid', 'covered', 'refunded', 'partially_refunded') or (${t.paidAt} is not null and ${t.settlement} is not null)`,
    ),
    check('billing_events_delta_ck', sql`${t.kind} <> 'delta' or ${t.previousEventId} is not null`),
    check('billing_events_uncredited_ck', sql`${t.uncreditedReductionUnits} >= 0 and (${t.uncreditedReductionUnits} = 0 or (${t.kind} = 'delta' and ${t.totalUnits} > 0))`),
    check(
      'billing_events_credit_ck',
      sql`${t.creditUnits} >= 0 and ${t.creditValueCents} >= 0 and (${t.kind} = 'delta' or (${t.creditUnits} = 0 and ${t.creditValueCents} = 0)) and (${t.creditUnits} = 0 or ${t.totalUnits} = 0) and (${t.creditValueCents} = 0 or ${t.creditUnits} > 0)`,
    ),
    // A delta credit is settled only after the company agreed to it (BRD-p12-20).
    check(
      'billing_events_agreed_ck',
      sql`(${t.agreedAt} is null) = (${t.agreedBy} is null) and (${t.creditUnits} = 0 or ${t.status} not in ('paid', 'covered', 'refunded', 'partially_refunded') or ${t.agreedAt} is not null)`,
    ),
    check('billing_events_cancel_ck', sql`${t.status} <> 'cancelled' or (${t.cancelledAt} is not null and ${t.cancelReason} is not null)`),
  ],
);

export const FEE_QUOTE_STATUSES = ['active', 'expired', 'accepted', 'superseded'] as const;
export type FeeQuoteStatus = (typeof FEE_QUOTE_STATUSES)[number];

/**
 * Price snapshot shown before checkout (Q-####; C22; BRD p12 "Quote"): eligible units, PV and battery
 * rates, included units, credit balance, fee in cents, tax policy and expiry. Immutable apart from
 * its status; an expired quote or a changed job gets a new quote (the old one is superseded). The fee
 * is chargeable PV × PV rate + chargeable battery × battery rate, enforced by CHECK
 * (65 × 40¢ + 154 × 40¢ = 8,760¢ = A$87.60 before tax, T10).
 */
export const feeQuotes = table(
  'fee_quotes',
  {
    id: pk(),
    /** Q-#### (C22 / C47 "Reference"). */
    number: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    billingEventId: uuid()
      .notNull()
      .references(() => billingEvents.id),
    jobId: uuid()
      .notNull()
      .references((): AnyPgColumn => jobs.id),
    jobVersion: integer().notNull(),
    /** Certificate estimate the units come from; a missing or unverified rule blocks quoting, never zero (BRD p11). */
    estimateId: uuid()
      .notNull()
      .references((): AnyPgColumn => stcEstimates.id),
    pvRuleVersionId: uuid().references((): AnyPgColumn => stcRuleVersions.id),
    batteryRuleVersionId: uuid().references((): AnyPgColumn => stcRuleVersions.id),
    /** Rate version (plan version) that priced the quote. */
    planVersionId: uuid()
      .notNull()
      .references(() => planVersions.id),
    /** Subscription whose included units were applied. */
    subscriptionId: uuid().references(() => companySubscriptions.id),
    pvUnits: integer().notNull(),
    batteryUnits: integer().notNull(),
    totalUnits: integer().notNull(),
    pvRateCents: integer().notNull(),
    batteryRateCents: integer().notNull(),
    /** Included units applied, PV first then battery (spec included_units_applied; BRD p5). */
    allowanceUnits: integer().notNull().default(0),
    chargeablePvUnits: integer().notNull().default(0),
    chargeableBatteryUnits: integer().notNull().default(0),
    /** pvUnits × pvRateCents (C22 "PV • 65 units A$26.00"). */
    pvAmountCents: integer().notNull(),
    /** batteryUnits × batteryRateCents (C22 "Battery • 154 units A$61.60"). */
    batteryAmountCents: integer().notNull(),
    /** Value of the included units applied (C22 "Included units applied"). */
    includedValueCents: integer().notNull().default(0),
    /** Fee before tax = chargeable PV × PV rate + chargeable battery × battery rate. */
    feeCents: integer().notNull(),
    /** Available credits when quoted (spec credits_available_snapshot; checkout returns credits_changed if it moved). */
    creditBalanceUnits: integer().notNull().default(0),
    /** Prepaid units that apply if the company pays with credits: min(balance, chargeable units). */
    creditsApplied: integer().notNull().default(0),
    /** Value of those units; higher-rate units are covered first (C22, to be confirmed). */
    creditsValueCents: integer().notNull().default(0),
    taxPolicy: text({ enum: TAX_POLICIES }).notNull().default('to_be_confirmed'),
    taxRateBp: integer(),
    taxCents: integer().notNull().default(0),
    totalCents: integer().notNull(),
    currency: text().notNull().default('AUD'),
    status: text({ enum: FEE_QUOTE_STATUSES }).notNull().default('active'),
    /** Platform setting billing.quoteValidityMinutes after creation (default 30). */
    expiresAt: tstz().notNull(),
    acceptedAt: tstz(),
    acceptedBy: uuid(),
    supersededAt: tstz(),
    createdBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [
    index('fee_quotes_job_idx').on(t.jobId),
    uniqueIndex('fee_quotes_number_uq').on(t.number),
    uniqueIndex('fee_quotes_one_active_uq')
      .on(t.billingEventId)
      .where(sql`${t.status} = 'active'`),
    index('fee_quotes_event_idx').on(t.billingEventId),
    index('fee_quotes_company_idx').on(t.companyId, t.createdAt),
    check(
      'fee_quotes_units_ck',
      sql`${t.pvUnits} >= 0 and ${t.batteryUnits} >= 0 and ${t.totalUnits} = ${t.pvUnits} + ${t.batteryUnits} and ${t.chargeablePvUnits} between 0 and ${t.pvUnits} and ${t.chargeableBatteryUnits} between 0 and ${t.batteryUnits} and ${t.allowanceUnits} = ${t.totalUnits} - ${t.chargeablePvUnits} - ${t.chargeableBatteryUnits}`,
    ),
    check(
      'fee_quotes_fee_ck',
      sql`${t.pvRateCents} >= 0 and ${t.batteryRateCents} >= 0 and ${t.pvAmountCents} = ${t.pvUnits}::bigint * ${t.pvRateCents} and ${t.batteryAmountCents} = ${t.batteryUnits}::bigint * ${t.batteryRateCents} and ${t.feeCents} = ${t.chargeablePvUnits}::bigint * ${t.pvRateCents} + ${t.chargeableBatteryUnits}::bigint * ${t.batteryRateCents} and ${t.includedValueCents} = ${t.pvAmountCents} + ${t.batteryAmountCents} - ${t.feeCents}`,
    ),
    check(
      'fee_quotes_credits_ck',
      sql`${t.creditBalanceUnits} >= 0 and ${t.creditsApplied} between 0 and least(${t.creditBalanceUnits}, ${t.chargeablePvUnits} + ${t.chargeableBatteryUnits}) and ${t.creditsValueCents} between 0 and ${t.feeCents}`,
    ),
    check('fee_quotes_amounts_ck', taxConsistent(t.taxPolicy, t.feeCents, t.taxCents, t.totalCents)),
    check('fee_quotes_currency_ck', sql`${t.currency} = 'AUD'`),
  ],
);

export const RESERVATION_STATUSES = ['held', 'consumed', 'released'] as const;
export const RESERVATION_RELEASE_REASONS = ['checkout_failed', 'checkout_cancelled', 'checkout_expired', 'quote_expired', 'job_changed', 'manual'] as const;

/**
 * Credits held for one checkout (RES-####; BRD p12 "Reserve"; S14, S16 timeline): reserved
 * atomically while the billing event is locked, consumed once on verified success, released when a
 * failure, cancellation or expiry makes it safe. One held reservation per billing event; balances
 * never go negative.
 */
export const creditReservations = table(
  'credit_reservations',
  {
    id: pk(),
    /** RES-#### */
    reference: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    billingEventId: uuid()
      .notNull()
      .references(() => billingEvents.id),
    quoteId: uuid().references(() => feeQuotes.id),
    /** Checkout attempt this reservation backs (hosted shortfall or credits-only A$0.00). */
    paymentId: uuid().references((): AnyPgColumn => payments.id),
    units: integer().notNull(),
    status: text({ enum: RESERVATION_STATUSES }).notNull().default('held'),
    /** Hold lapses with the provider session when not consumed. */
    expiresAt: tstz(),
    consumedAt: tstz(),
    releasedAt: tstz(),
    releasedBy: uuid(),
    releaseReason: text({ enum: RESERVATION_RELEASE_REASONS }),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('credit_reservations_reference_uq').on(t.reference),
    uniqueIndex('credit_reservations_one_held_uq')
      .on(t.billingEventId)
      .where(sql`${t.status} = 'held'`),
    index('credit_reservations_company_idx').on(t.companyId, t.status),
    index('credit_reservations_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'held'`),
    index('credit_reservations_payment_idx').on(t.paymentId),
    check('credit_reservations_positive_ck', sql`${t.units} > 0`),
    check(
      'credit_reservations_state_ck',
      sql`(${t.status} <> 'consumed' or ${t.consumedAt} is not null) and (${t.status} <> 'released' or (${t.releasedAt} is not null and ${t.releaseReason} is not null))`,
    ),
  ],
);

// ------------------------------------------------------------------ payments (C22, C23, C36, C47, C49; S16, UI-05; BRD p12 Pending, Success, Failure)
export const PAYMENT_PURPOSES = ['export_fee', 'credit_purchase'] as const;

/** C22 method: hosted checkout, prepaid credits only, or credits first then hosted checkout for the balance. */
export const PAYMENT_METHODS = ['hosted', 'credits', 'credits_and_hosted'] as const;

export const PAYMENT_STATUSES = ['created', 'pending', 'succeeded', 'failed', 'cancelled', 'expired', 'refunded', 'partially_refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Attempts that may still succeed; at most one per billing event or credit purchase. */
export const OPEN_PAYMENT_STATUSES = ['created', 'pending'] as const;

/** C36 failure categories; the redacted provider detail goes to failureMessage. */
export const PAYMENT_FAILURE_CATEGORIES = [
  'card_declined',
  'insufficient_funds',
  'authentication_failed',
  'cancelled_by_user',
  'session_expired',
  'processing_error',
  'amount_mismatch',
] as const;

/** How success was established; a browser return alone never counts (BRD p12 "Pending"). */
export const PAYMENT_VERIFICATION_SOURCES = ['webhook', 'provider_lookup', 'credits_only', 'manual_reconciliation'] as const;

/**
 * Payment attempt (TX-####): an export fee or a credit purchase. Each attempt owns at most one
 * provider-hosted session; "Try another method" creates a new attempt after checking for a delayed
 * success (BRD p12). Success is applied only after a signed webhook or authenticated provider lookup
 * matches merchant, job, currency, payment id and amount. Card data is never stored. Exports settled
 * only with credits still create an A$0.00 attempt (method credits, verifiedVia credits_only; S14).
 */
export const payments = table(
  'payments',
  {
    id: pk(),
    /** TX-#### (shared sequence with refunds.transactionReference). */
    reference: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    purpose: text({ enum: PAYMENT_PURPOSES }).notNull(),
    billingEventId: uuid().references(() => billingEvents.id),
    quoteId: uuid().references(() => feeQuotes.id),
    creditPurchaseId: uuid().references(() => creditPurchases.id),
    /** Job of an export fee, for listings and refunds. */
    jobId: uuid().references((): AnyPgColumn => jobs.id),
    /** Rate version applied (from the quote or the credit purchase). */
    planVersionId: uuid().references(() => planVersions.id),
    method: text({ enum: PAYMENT_METHODS }).notNull().default('hosted'),
    /** Chargeable units settled by this attempt; credit purchases: units bought (S16 "Units"). */
    units: integer().notNull().default(0),
    creditsAppliedUnits: integer().notNull().default(0),
    /** Units reversed by confirmed refunds (S16: units concerned ≤ units − units already reversed). */
    refundedUnits: integer().notNull().default(0),
    /** Null for credits-only settlement (no provider involved). */
    provider: text({ enum: PAYMENT_PROVIDERS }),
    mode: text({ enum: PAYMENT_MODES }).notNull(),
    providerSessionId: text(),
    providerPaymentId: text(),
    /** Provider-hosted checkout URL of the open session. */
    checkoutUrl: text(),
    /** Platform setting billing.providerSessionMinutes after creation. */
    sessionExpiresAt: tstz(),
    /** C47 step 2 "provider response received". */
    providerRespondedAt: tstz(),
    /** Last authenticated provider lookup (C47 "Check status", platform setting billing.paymentLookupCooldownSeconds). */
    lastProviderLookupAt: tstz(),
    /** Provider timestamp of the latest applied event; older events are recorded as out of order (BRD p12). */
    lastProviderEventAt: tstz(),
    /** Amount collected by the provider, cents; 0 when credits cover everything. */
    amountCents: integer().notNull(),
    currency: text().notNull().default('AUD'),
    status: text({ enum: PAYMENT_STATUSES }).notNull().default('created'),
    /** Confirmed refunds; capped at the captured amount (BRD p12). */
    refundedCents: integer().notNull().default(0),
    failureCategory: text({ enum: PAYMENT_FAILURE_CATEGORIES }),
    failureCode: text(),
    /** Redacted provider message (C36). */
    failureMessage: text(),
    verifiedVia: text({ enum: PAYMENT_VERIFICATION_SOURCES }),
    /** When success was verified (spec verified_at / captured_at). */
    confirmedAt: tstz(),
    failedAt: tstz(),
    cancelledAt: tstz(),
    expiredAt: tstz(),
    /** C22 "Billing company", snapshotted onto the payment and the invoice. */
    billingName: text(),
    /** C22 "Receipt email", snapshotted. */
    receiptEmail: text(),
    /** Client Idempotency-Key of the checkout or credit purchase request. */
    idempotencyKey: text().notNull(),
    createdBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('payments_reference_uq').on(t.reference),
    uniqueIndex('payments_provider_session_uq').on(t.provider, t.providerSessionId),
    uniqueIndex('payments_provider_payment_uq').on(t.provider, t.providerPaymentId),
    uniqueIndex('payments_idempotency_uq').on(t.companyId, t.idempotencyKey),
    // Check for a delayed success before creating another payment (BRD p12 "Failure or cancellation").
    uniqueIndex('payments_one_open_per_event_uq')
      .on(t.billingEventId)
      .where(sql`${t.billingEventId} is not null and ${t.status} in (${sqlList(OPEN_PAYMENT_STATUSES)})`),
    uniqueIndex('payments_one_open_per_purchase_uq')
      .on(t.creditPurchaseId)
      .where(sql`${t.creditPurchaseId} is not null and ${t.status} in (${sqlList(OPEN_PAYMENT_STATUSES)})`),
    index('payments_company_idx').on(t.companyId, t.createdAt),
    index('payments_company_status_idx').on(t.companyId, t.purpose, t.status),
    index('payments_status_idx').on(t.status, t.createdAt),
    // Cash-basis KPIs by transaction date (BRD p5 "What the reports count").
    index('payments_confirmed_idx')
      .on(t.confirmedAt)
      .where(sql`${t.confirmedAt} is not null`),
    index('payments_event_idx').on(t.billingEventId),
    index('payments_job_idx').on(t.jobId),
    check('payments_amount_ck', sql`${t.amountCents} >= 0 and ${t.refundedCents} >= 0 and ${t.refundedCents} <= ${t.amountCents}`),
    check(
      'payments_units_ck',
      sql`${t.units} >= 0 and ${t.creditsAppliedUnits} between 0 and ${t.units} and ${t.refundedUnits} between 0 and ${t.units}`,
    ),
    check(
      'payments_purpose_ck',
      sql`(${t.purpose} = 'export_fee' and ${t.billingEventId} is not null and ${t.creditPurchaseId} is null) or (${t.purpose} = 'credit_purchase' and ${t.creditPurchaseId} is not null and ${t.billingEventId} is null and ${t.method} = 'hosted')`,
    ),
    check(
      'payments_method_ck',
      sql`(${t.method} = 'credits' and ${t.provider} is null and ${t.amountCents} = 0 and ${t.creditsAppliedUnits} > 0) or (${t.method} = 'hosted' and ${t.provider} is not null and ${t.amountCents} > 0 and ${t.creditsAppliedUnits} = 0) or (${t.method} = 'credits_and_hosted' and ${t.provider} is not null and ${t.amountCents} > 0 and ${t.creditsAppliedUnits} > 0)`,
    ),
    check(
      'payments_verified_ck',
      sql`${t.status} not in ('succeeded', 'refunded', 'partially_refunded') or (${t.confirmedAt} is not null and ${t.verifiedVia} is not null)`,
    ),
    check('payments_currency_ck', sql`${t.currency} = 'AUD'`),
  ],
);

// ------------------------------------------------------------------ refunds (S16; BRD p12 "Refund or reversal"; T12)
export const REFUND_REASON_CODES = ['incorrect_quantity', 'duplicate_charge', 'charged_in_error', 'export_not_delivered', 'goodwill', 'other'] as const;

/** pending_approval = spec awaiting_approval. */
export const REFUND_STATUSES = ['pending_approval', 'approved', 'processing', 'succeeded', 'failed', 'rejected', 'withdrawn'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** Requests that count against the refundable maximum; only one may be open per payment (409 REFUND_REQUEST_OPEN). */
export const OPEN_REFUND_STATUSES = ['pending_approval', 'approved', 'processing'] as const;

/**
 * Refund request and its execution (S16): permission, original payment, reason, amount and
 * approval by a named second person. Maximum = captured − confirmed refunds − open requests;
 * cumulative confirmed refunds are capped by payments_amount_ck. The provider refund uses this
 * row's id as its idempotency key. Verified confirmation assigns the reversal transaction number
 * (TX-, same sequence as payments) and appends the ledger reversal and a credit note; the original
 * payment is never edited apart from its refunded totals. `reference` is the external case
 * reference typed by staff, e.g. CS-1942 (`^[A-Z]{2,5}-\d{1,8}$`).
 */
export const refunds = table(
  'refunds',
  {
    id: pk(),
    reference: text().notNull(),
    paymentId: uuid()
      .notNull()
      .references(() => payments.id),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    amountCents: integer().notNull(),
    /** S16 "Units concerned" (0 allowed); split into PV and battery when their rates differ. */
    unitsConcerned: integer().notNull().default(0),
    pvUnits: integer().notNull().default(0),
    batteryUnits: integer().notNull().default(0),
    reasonCode: text({ enum: REFUND_REASON_CODES }).notNull(),
    /** S16 "Reason details" (≤ 500 characters); required when reasonCode = 'other'. */
    reason: text(),
    status: text({ enum: REFUND_STATUSES }).notNull().default('pending_approval'),
    requestedBy: uuid()
      .notNull()
      .references(() => users.id),
    /** Named approver: an active platform user holding platform.payments.refund, not the requester (S16). */
    approverId: uuid()
      .notNull()
      .references(() => users.id),
    approvedBy: uuid().references(() => users.id),
    /** When the approver approved or rejected. */
    decidedAt: tstz(),
    /** Required to reject (S16 "Decision note"). */
    decisionNote: text(),
    withdrawnAt: tstz(),
    /** Provider refund created (status processing). */
    processingStartedAt: tstz(),
    providerRefundId: text(),
    /** TX-#### of the reversal, assigned on verified provider confirmation. */
    transactionReference: text(),
    confirmedAt: tstz(),
    failedAt: tstz(),
    /** Redacted provider message. */
    failureMessage: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('refunds_reference_uq').on(t.reference),
    uniqueIndex('refunds_one_open_per_payment_uq')
      .on(t.paymentId)
      .where(sql`${t.status} in (${sqlList(OPEN_REFUND_STATUSES)})`),
    uniqueIndex('refunds_provider_refund_uq')
      .on(t.providerRefundId)
      .where(sql`${t.providerRefundId} is not null`),
    uniqueIndex('refunds_transaction_reference_uq')
      .on(t.transactionReference)
      .where(sql`${t.transactionReference} is not null`),
    index('refunds_company_idx').on(t.companyId, t.createdAt),
    index('refunds_payment_idx').on(t.paymentId),
    index('refunds_approver_idx').on(t.approverId, t.status),
    index('refunds_status_idx').on(t.status, t.createdAt),
    check('refunds_amount_ck', sql`${t.amountCents} > 0`),
    check(
      'refunds_units_ck',
      sql`${t.unitsConcerned} >= 0 and ${t.pvUnits} >= 0 and ${t.batteryUnits} >= 0 and ${t.pvUnits} + ${t.batteryUnits} <= ${t.unitsConcerned}`,
    ),
    check('refunds_reason_ck', sql`${t.reasonCode} <> 'other' or ${t.reason} is not null`),
    check(
      'refunds_second_person_ck',
      sql`${t.approverId} <> ${t.requestedBy} and (${t.approvedBy} is null or ${t.approvedBy} = ${t.approverId})`,
    ),
    check(
      'refunds_state_ck',
      sql`(${t.status} <> 'rejected' or (${t.decidedAt} is not null and ${t.decisionNote} is not null)) and (${t.status} not in ('approved', 'processing', 'succeeded') or (${t.approvedBy} is not null and ${t.decidedAt} is not null)) and (${t.status} <> 'succeeded' or (${t.transactionReference} is not null and ${t.confirmedAt} is not null)) and (${t.status} <> 'withdrawn' or ${t.withdrawnAt} is not null)`,
    ),
  ],
);

// ------------------------------------------------------------------ invoices & receipts (C21, C23, C35, C49; S16)
export const INVOICE_KINDS = ['service_fee', 'credit_purchase', 'subscription', 'credit_note'] as const;

/** issued = spec "paid" (a receipt for a settled payment or event). */
export const INVOICE_STATUSES = ['issued', 'partially_refunded', 'refunded', 'void'] as const;
export const INVOICE_PDF_STATUSES = ['pending', 'ready', 'failed'] as const;

/** C35 line components; tax lines appear only once a tax policy is configured. */
export const INVOICE_LINE_COMPONENTS = ['pv', 'battery', 'included_units', 'credits_applied', 'credits_purchase', 'subscription', 'refund', 'tax'] as const;

/**
 * Receipts and tax invoices (INV-###). Issued once per settled payment or billing event, including an
 * A$0.00 receipt when credits or included units cover an export. Issuer and customer details are
 * snapshotted at issue; core fields are immutable once issued. Refunds are issued as credit notes
 * (kind credit_note → originalInvoiceId, refundId) and roll up into the original's refundedCents and
 * status. Receipt email deliveries are message_deliveries rows (relatedEntityType 'invoice').
 */
export const invoices = table(
  'invoices',
  {
    id: pk(),
    /** INV-### */
    number: text().notNull(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    kind: text({ enum: INVOICE_KINDS }).notNull(),
    status: text({ enum: INVOICE_STATUSES }).notNull().default('issued'),
    paymentId: uuid().references(() => payments.id),
    billingEventId: uuid().references(() => billingEvents.id),
    creditPurchaseId: uuid().references(() => creditPurchases.id),
    subscriptionId: uuid().references(() => companySubscriptions.id),
    jobId: uuid().references((): AnyPgColumn => jobs.id),
    /** Refund a credit note documents. */
    refundId: uuid().references(() => refunds.id),
    /** Invoice a credit note adjusts. */
    originalInvoiceId: uuid().references((): AnyPgColumn => invoices.id),
    /** Issue date in the platform time zone (C35 "Issue date"). */
    issuedOn: date().notNull(),
    issuedAt: tstz().notNull().defaultNow(),
    /** Customer at issue (payment billingName, falling back to the company's billing or legal name). */
    billedToName: text().notNull(),
    billedToEmail: text(),
    billedToAbn: text(),
    billedToAddress: text(),
    /** Issuer at issue, from platform setting billing.invoiceIssuer. */
    issuerName: text().notNull(),
    issuerAbn: text(),
    issuerAddress: text(),
    issuerEmail: text(),
    /** Issuer contact phone at issue (billing.invoiceIssuer.phone; BRD-p18-30). */
    issuerPhone: text(),
    /** Invoice footer wording at issue (billing.invoiceIssuer.footer; BRD-p18-30), printed on the PDF. */
    issuerFooter: text(),
    /** Sum of the lines before tax (included units and prepaid credits applied are negative lines). */
    subtotalCents: integer().notNull(),
    taxPolicy: text({ enum: TAX_POLICIES }).notNull().default('to_be_confirmed'),
    taxRateBp: integer(),
    taxCents: integer().notNull().default(0),
    totalCents: integer().notNull(),
    currency: text().notNull().default('AUD'),
    /** C35 "Prepaid units applied". */
    creditsAppliedUnits: integer().notNull().default(0),
    /** Collected by the provider for this document (C35 "Amount received"). */
    amountReceivedCents: integer().notNull().default(0),
    /** Confirmed refunds against this document (C35 "Refunded"); balance = received − refunded. */
    refundedCents: integer().notNull().default(0),
    pdfStatus: text({ enum: INVOICE_PDF_STATUSES }).notNull().default('pending'),
    /** Private object key of the generated PDF (served by short-lived signed URL). */
    pdfKey: text(),
    pdfSha256: text(),
    pdfGeneratedAt: tstz(),
    voidedAt: tstz(),
    voidedBy: uuid(),
    voidReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('invoices_job_idx').on(t.jobId)
      .where(sql`${t.jobId} is not null`),
    uniqueIndex('invoices_number_uq').on(t.number),
    uniqueIndex('invoices_one_receipt_per_payment_uq')
      .on(t.paymentId)
      .where(sql`${t.paymentId} is not null and ${t.kind} <> 'credit_note' and ${t.status} <> 'void'`),
    // One receipt per settled export event: a duplicate success never issues a second receipt (T10).
    uniqueIndex('invoices_one_fee_receipt_per_event_uq')
      .on(t.billingEventId)
      .where(sql`${t.kind} = 'service_fee' and ${t.status} <> 'void'`),
    uniqueIndex('invoices_one_per_credit_purchase_uq')
      .on(t.creditPurchaseId)
      .where(sql`${t.kind} = 'credit_purchase' and ${t.status} <> 'void'`),
    uniqueIndex('invoices_one_credit_note_per_refund_uq')
      .on(t.refundId)
      .where(sql`${t.kind} = 'credit_note' and ${t.status} <> 'void'`),
    index('invoices_company_idx').on(t.companyId, t.issuedOn),
    // C21 invoice list filtered by status, newest first.
    index('invoices_company_status_idx').on(t.companyId, t.status, t.issuedOn),
    index('invoices_original_idx').on(t.originalInvoiceId),
    check(
      'invoices_amounts_ck',
      sql`${t.subtotalCents} >= 0 and ${t.amountReceivedCents} between 0 and ${t.totalCents} and ${t.refundedCents} between 0 and ${t.amountReceivedCents} and ${t.creditsAppliedUnits} >= 0`,
    ),
    check('invoices_tax_ck', taxConsistent(t.taxPolicy, t.subtotalCents, t.taxCents, t.totalCents)),
    check(
      'invoices_kind_ck',
      sql`(${t.kind} <> 'service_fee' or ${t.billingEventId} is not null) and (${t.kind} <> 'credit_purchase' or (${t.creditPurchaseId} is not null and ${t.paymentId} is not null)) and (${t.kind} <> 'credit_note' or (${t.originalInvoiceId} is not null and ${t.refundId} is not null))`,
    ),
    check('invoices_void_ck', sql`${t.status} <> 'void' or (${t.voidedAt} is not null and ${t.voidReason} is not null)`),
    // BRD-p18-30: no invoice without the issuer's ABN and address (billing.invoiceIssuer must be set).
    check('invoices_issuer_ck', sql`${t.issuerAbn} is not null and ${t.issuerAbn} ~ '^[0-9]{11}$' and ${t.issuerAddress} is not null and length(${t.issuerName}) >= 2`),
    check('invoices_currency_ck', sql`${t.currency} = 'AUD'`),
  ],
);

/** Invoice lines (C35 table). Written with the invoice and append-only afterwards. */
export const invoiceLines = table(
  'invoice_lines',
  {
    id: pk(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    invoiceId: uuid()
      .notNull()
      .references(() => invoices.id),
    lineNo: integer().notNull(),
    component: text({ enum: INVOICE_LINE_COMPONENTS }).notNull(),
    description: text().notNull(),
    /** Units on the line; null for tax lines. */
    units: integer(),
    unitPriceCents: integer(),
    /** Signed cents: included units and prepaid credits applied are negative. */
    amountCents: integer().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invoice_lines_no_uq').on(t.invoiceId, t.lineNo),
    index('invoice_lines_company_idx').on(t.companyId, t.invoiceId),
    check(
      'invoice_lines_amount_ck',
      sql`(${t.units} is null or ${t.units} >= 0) and (${t.unitPriceCents} is null or ${t.unitPriceCents} >= 0) and (${t.component} not in ('pv', 'battery', 'credits_purchase') or (${t.units} is not null and ${t.unitPriceCents} is not null and ${t.amountCents} = ${t.units}::bigint * ${t.unitPriceCents})) and (${t.component} not in ('included_units', 'credits_applied') or ${t.amountCents} <= 0)`,
    ),
  ],
);

// ------------------------------------------------------------------ provider webhooks & reconciliation (S15, S19, UI-05; BRD p5 gateway, p12, p14)
export const WEBHOOK_EVENT_STATUSES = ['received', 'processed', 'ignored', 'duplicate', 'out_of_order', 'unmatched', 'rejected', 'failed'] as const;
export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];

/**
 * Platform-wide (no tenant RLS; companyId is the matched company, if any): payment provider webhook
 * events. Persisted before acknowledgement and processed once per provider event id; re-deliveries
 * only increment deliveryCount. `duplicate` = a distinct event repeating an outcome already applied;
 * `out_of_order` = older than the payment's last applied event; `unmatched` = merchant, job,
 * currency, payment id or amount did not match (routed to reconciliation); `rejected` = invalid
 * signature; `ignored` = wrong environment or irrelevant type. Raw fields are immutable.
 */
export const paymentWebhookEvents = table(
  'payment_webhook_events',
  {
    id: pk(),
    provider: text().notNull(),
    /** Environment the event claims (test events are ignored while live is active, S15). */
    mode: text({ enum: PAYMENT_MODES }),
    providerEventId: text().notNull(),
    eventType: text().notNull(),
    signatureValid: boolean().notNull(),
    /** Provider's event creation time, used for ordering. */
    providerCreatedAt: tstz(),
    /** sha256 of the raw body as received. */
    payloadSha256: text().notNull(),
    /** Redacted payload (no card data or secrets). */
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    providerPaymentId: text(),
    providerSessionId: text(),
    providerRefundId: text(),
    merchantId: text(),
    amountCents: integer(),
    currency: text(),
    status: text({ enum: WEBHOOK_EVENT_STATUSES }).notNull().default('received'),
    companyId: uuid().references(() => companies.id),
    paymentId: uuid().references(() => payments.id),
    refundId: uuid().references(() => refunds.id),
    /** Times this provider event id was delivered (duplicates are counted, never re-applied). */
    deliveryCount: integer().notNull().default(1),
    lastDeliveredAt: tstz(),
    attempts: integer().notNull().default(0),
    error: text(),
    correlationId: text(),
    receivedAt: createdAt(),
    processedAt: tstz(),
  },
  (t) => [
    uniqueIndex('payment_webhook_events_provider_uq').on(t.provider, t.providerEventId),
    index('payment_webhook_events_received_idx').on(t.receivedAt),
    index('payment_webhook_events_status_idx').on(t.status, t.receivedAt),
    index('payment_webhook_events_payment_idx').on(t.paymentId),
    index('payment_webhook_events_provider_payment_idx').on(t.provider, t.providerPaymentId),
  ],
);

export const RECONCILIATION_RUN_STATUSES = ['running', 'matched', 'differences_found', 'failed'] as const;

/**
 * Platform-wide: daily gateway reconciliation by provider reference (BRD p12 Reports "Reconcile
 * gateway totals daily by provider reference"; S19, UI-05). One run per provider, mode and business
 * date (platform time zone); each difference becomes a reconciliation item.
 */
export const reconciliationRuns = table(
  'reconciliation_runs',
  {
    id: pk(),
    provider: text().notNull(),
    mode: text({ enum: PAYMENT_MODES }).notNull(),
    runDate: date().notNull(),
    status: text({ enum: RECONCILIATION_RUN_STATUSES }).notNull().default('running'),
    providerCapturedCents: integer().notNull().default(0),
    localCapturedCents: integer().notNull().default(0),
    providerRefundedCents: integer().notNull().default(0),
    localRefundedCents: integer().notNull().default(0),
    providerPaymentCount: integer().notNull().default(0),
    localPaymentCount: integer().notNull().default(0),
    providerRefundCount: integer().notNull().default(0),
    localRefundCount: integer().notNull().default(0),
    differenceCount: integer().notNull().default(0),
    /** job_runs.id of the worker execution, for operations visibility. */
    jobRunId: uuid(),
    error: text(),
    startedAt: createdAt(),
    finishedAt: tstz(),
  },
  (t) => [
    uniqueIndex('reconciliation_runs_day_uq').on(t.provider, t.mode, t.runDate),
    check(
      'reconciliation_runs_counts_ck',
      sql`${t.providerCapturedCents} >= 0 and ${t.localCapturedCents} >= 0 and ${t.providerRefundedCents} >= 0 and ${t.localRefundedCents} >= 0 and ${t.providerPaymentCount} >= 0 and ${t.localPaymentCount} >= 0 and ${t.providerRefundCount} >= 0 and ${t.localRefundCount} >= 0 and ${t.differenceCount} >= 0`,
    ),
  ],
);

/** Spec kinds map as: unmatched_event → unmatched, duplicate_charge → duplicate, missing_confirmation → late_success. */
export const RECONCILIATION_REASONS = [
  'unmatched',
  'amount_mismatch',
  'duplicate',
  'late_success',
  'missing_locally',
  'missing_at_provider',
  'failed_payment',
  'refund_failed',
  'daily_difference',
] as const;
export const RECONCILIATION_STATUSES = ['open', 'resolved', 'dismissed'] as const;

/** UI-05 "Resolve payment event" outcomes. */
export const RECONCILIATION_RESOLUTIONS = ['matched_to_billing_event', 'marked_for_refund', 'duplicate_no_action', 'investigated_no_action'] as const;

/** Structured context captured with a reconciliation item (no card data, no secrets). */
export interface ReconciliationDetails {
  expectedAmountCents?: number;
  providerAmountCents?: number;
  localStatus?: string;
  providerStatus?: string;
  merchantId?: string;
  /** Billing event chosen when resolving "Match to billing event" (re-verified by the server). */
  matchedBillingEventId?: string;
  note?: string;
}

/**
 * Platform-wide (companyId is informational and may be unknown): the reconciliation queue for failed
 * and unmatched provider events, amount mismatches, duplicate charges and daily differences
 * (REC-####; UI-05 "Needs attention", S15 "Unmatched events", S19 "open discrepancies"). Every
 * resolution needs a reason and is audited; original records are never edited.
 */
export const reconciliationItems = table(
  'reconciliation_items',
  {
    id: pk(),
    /** REC-#### */
    reference: text().notNull(),
    provider: text().notNull(),
    mode: text({ enum: PAYMENT_MODES }),
    /** Provider payment, refund or event id the item concerns. */
    providerReference: text().notNull(),
    reason: text({ enum: RECONCILIATION_REASONS }).notNull(),
    status: text({ enum: RECONCILIATION_STATUSES }).notNull().default('open'),
    companyId: uuid().references(() => companies.id),
    paymentId: uuid().references(() => payments.id),
    refundId: uuid().references(() => refunds.id),
    billingEventId: uuid().references(() => billingEvents.id),
    webhookEventId: uuid().references(() => paymentWebhookEvents.id),
    runId: uuid().references(() => reconciliationRuns.id),
    amountCents: integer(),
    currency: text().default('AUD'),
    details: jsonb().$type<ReconciliationDetails>(),
    resolution: text({ enum: RECONCILIATION_RESOLUTIONS }),
    resolvedBy: uuid().references(() => users.id),
    resolvedAt: tstz(),
    /** Required reason for the resolution or dismissal. */
    resolutionNote: text(),
    /** Optional second reviewer for a manual reconciliation; never the resolver. */
    secondReviewerId: uuid().references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('reconciliation_items_reference_uq').on(t.reference),
    uniqueIndex('reconciliation_items_one_open_per_event_uq')
      .on(t.webhookEventId)
      .where(sql`${t.webhookEventId} is not null and ${t.status} = 'open'`),
    uniqueIndex('reconciliation_items_one_open_per_payment_uq')
      .on(t.paymentId, t.reason)
      .where(sql`${t.paymentId} is not null and ${t.status} = 'open'`),
    index('reconciliation_items_status_idx').on(t.status, t.createdAt),
    index('reconciliation_items_company_idx').on(t.companyId, t.createdAt),
    index('reconciliation_items_run_idx').on(t.runId),
    check(
      'reconciliation_items_resolution_ck',
      sql`(${t.status} = 'open' or (${t.resolvedBy} is not null and ${t.resolvedAt} is not null and ${t.resolutionNote} is not null)) and (${t.status} <> 'resolved' or ${t.resolution} is not null) and (${t.secondReviewerId} is null or ${t.secondReviewerId} <> ${t.resolvedBy})`,
    ),
  ],
);

// ------------------------------------------------------------------ gateway & integrations (S15, S17, UI-12, UI-12-A; BRD p5 gateway, p13)
export const INTEGRATION_KINDS = ['payments', 'email', 'sms', 'push', 'maps', 'geocoding', 'storage', 'antivirus', 'equipment_data'] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];

/** Configuration state: saving changed settings resets to `untested` until a test passes (S15); spec passed = connected, failed = error. */
export const INTEGRATION_STATUSES = ['not_configured', 'untested', 'connected', 'error', 'disabled'] as const;

/** UI-12 health: 3 consecutive failed checks = outage; error rate above the threshold = degraded (platform setting integrations.healthCheck). */
export const INTEGRATION_HEALTH_STATUSES = ['unknown', 'healthy', 'degraded', 'outage'] as const;

/** S15 "Webhook signature". */
export const WEBHOOK_SIGNATURE_STATUSES = ['not_received', 'verified', 'failing'] as const;

/** S15 gateway connection (secrets live in secretRefs, never here). */
export interface PaymentGatewayConfig {
  merchantId?: string;
  currency?: 'AUD';
  /** e.g. /webhooks/payment */
  callbackPath?: string;
}
/** S17 mail provider settings. */
export interface EmailProviderConfig {
  smtpHost?: string;
  smtpPort?: number;
  smtpSecurity?: 'starttls' | 'tls';
  fromAddress?: string;
  /** e.g. "{company} via Solara" */
  senderNamePattern?: string;
  /** S17 helper "Domain verified" / "Domain verification pending"; SPF/DKIM must pass before live use. */
  domainStatus?: 'verified' | 'pending' | 'failed';
}
/** S17 SMS settings. */
export interface SmsProviderConfig {
  senderId?: string;
}
/** UI-12-A push notifications. */
export interface PushProviderConfig {
  keyId?: string;
  teamId?: string;
  appBundleId?: string;
}
/** UI-12-A maps / geocoding. */
export interface MapsProviderConfig {
  country?: 'AU';
  layers?: Array<'map' | 'satellite'>;
}
/** UI-12-A private file storage (Australian regions only, BRD p13). */
export interface StorageProviderConfig {
  bucket?: string;
  region?: 'ap-southeast-2' | 'ap-southeast-4';
  encryptionKeyAlias?: string;
  /** 1–15 minutes. */
  signedUrlMinutes?: number;
}
/** UI-12-A approved equipment data source. */
export interface EquipmentDataConfig {
  sourceName?: string;
  syncMode?: 'manual_csv' | 'scheduled_feed';
  feedUrl?: string;
  /** HH:mm in the platform time zone. */
  dailyRunTime?: string;
}
/** Malware scanning engine settings. */
export interface AntivirusConfig {
  engine?: string;
  /** Reported by the engine at the last check (e.g. "ClamAV 1.4.1/27500"). */
  engineVersion?: string;
}
export type IntegrationConfig =
  | PaymentGatewayConfig
  | EmailProviderConfig
  | SmsProviderConfig
  | PushProviderConfig
  | MapsProviderConfig
  | StorageProviderConfig
  | EquipmentDataConfig
  | AntivirusConfig;

/** Name → secret-manager reference (e.g. apiKey, webhookSigningKey). Never the secret itself. */
export type IntegrationSecretRefs = Record<string, string>;
/** Name → last four characters of the secret, for the masked display "•••••••••• 5321". */
export type IntegrationSecretLast4 = Record<string, string>;
export interface IntegrationTestResult {
  ok: boolean;
  /** Redacted message. */
  message: string;
  latencyMs?: number;
}

/**
 * Platform-wide (no tenant column): provider configuration per integration and environment (S15
 * payment gateway per sandbox/live, S17 mail and SMS, UI-12-A others). Secrets are never stored: only
 * secret-manager references plus their last four characters (BRD p5, p13). Exactly one environment is
 * active per integration; switching payments to live needs a passed live test, a reason, release-gate
 * confirmation (BRD p2) and step-up.
 */
export const integrationSettings = table(
  'integration_settings',
  {
    id: pk(),
    kind: text({ enum: INTEGRATION_KINDS }).notNull(),
    mode: text({ enum: PAYMENT_MODES }).notNull(),
    /** Adapter key, e.g. sandbox, stripe, smtp, s3. */
    provider: text().notNull(),
    enabled: boolean().notNull().default(false),
    /** The environment that processes traffic for this kind (S15 active_environment). */
    isActive: boolean().notNull().default(false),
    config: jsonb().$type<IntegrationConfig>().notNull().default({}),
    secretRefs: jsonb().$type<IntegrationSecretRefs>().notNull().default({}),
    secretLast4: jsonb().$type<IntegrationSecretLast4>().notNull().default({}),
    status: text({ enum: INTEGRATION_STATUSES }).notNull().default('not_configured'),
    lastTestedAt: tstz(),
    testedBy: uuid(),
    lastTestResult: jsonb().$type<IntegrationTestResult>(),
    healthStatus: text({ enum: INTEGRATION_HEALTH_STATUSES }).notNull().default('unknown'),
    lastCheckAt: tstz(),
    consecutiveFailures: integer().notNull().default(0),
    outageSince: tstz(),
    lastErrorRedacted: text(),
    /** Payments only. */
    webhookSignatureStatus: text({ enum: WEBHOOK_SIGNATURE_STATUSES }),
    lastWebhookAt: tstz(),
    activatedAt: tstz(),
    activatedBy: uuid(),
    activationReason: text(),
    /** S15 "The release gate is approved" checkbox, required to enable live payments. */
    releaseGateConfirmedAt: tstz(),
    deactivatedAt: tstz(),
    deactivatedBy: uuid(),
    deactivationReason: text(),
    updatedBy: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    uniqueIndex('integration_settings_kind_mode_uq').on(t.kind, t.mode),
    uniqueIndex('integration_settings_one_active_uq')
      .on(t.kind)
      .where(sql`${t.isActive}`),
    check('integration_settings_failures_ck', sql`${t.consecutiveFailures} >= 0`),
    check(
      'integration_settings_live_payments_ck',
      sql`not (${t.kind} = 'payments' and ${t.mode} = 'live' and ${t.isActive}) or (${t.releaseGateConfirmedAt} is not null and ${t.activationReason} is not null and ${t.activatedBy} is not null)`,
    ),
  ],
);
