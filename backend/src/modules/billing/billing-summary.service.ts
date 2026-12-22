import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError } from '../../common/errors/app-errors';
import { daysUntil, localIsoDate } from '../../common/utils/dates';
import { unitsTimesRate } from '../../common/utils/money';
import { DbService } from '../../database/db.service';
import { firstRow } from '../../database/rows';
import { LedgerService } from '../ledger/ledger.service';
import { readSetting } from '../plans/plan-settings';
import {
  creditPurchaseLimits,
  gatewayAvailable,
  invoiceIssuer,
  liveSubscription,
  planContext,
  rateBlockers,
  seatsUsed,
  TAX_POLICY_LABELS,
  taxSetting,
  type Blocker,
  type PlanContext,
  type PlanVersionRow,
} from './billing-context';
import type { FeeEstimateDto } from './dto/billing.dto';
import type { BillingRate, BillingSummary, FeeEstimateResult } from './dto/billing.response';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** C21 Billing and usage and the UI-11 fee estimator. */
@Injectable()
export class BillingSummaryService {
  constructor(
    private readonly db: DbService,
    private readonly ledger: LedgerService,
  ) {}

  async summary(actor: Actor, now = new Date()): Promise<BillingSummary> {
    const companyId = actor.companyId!;
    return this.db.tx(async (tx) => {
      const ctx = await planContext(tx, companyId, now);
      const sub = ctx.subscription;
      const version = ctx.version;
      const today = localIsoDate(now, ctx.timezone);
      const from = `${today.slice(0, 7)}-01`;
      const [y, m] = today.split('-').map(Number);
      const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const tz = ctx.timezone;

      const usage = firstRow<{ paid_units: number; fees: number }>(
        await tx.execute(sql`select
            coalesce(sum(paid_units), 0)::int as paid_units,
            coalesce(sum(fee_cents), 0)::bigint as fees
          from billing_events
          where company_id = ${companyId} and status in ('paid', 'covered', 'refunded', 'partially_refunded')
            and paid_at is not null and (paid_at at time zone ${tz})::date between ${from}::date and ${to}::date`),
      );
      const refunds = firstRow<{ units: number; cents: number }>(
        await tx.execute(sql`select coalesce(sum(r.units_concerned), 0)::int as units, coalesce(sum(r.amount_cents), 0)::bigint as cents
          from refunds r join payments p on p.id = r.payment_id
          where r.company_id = ${companyId} and r.status = 'succeeded' and p.purpose = 'export_fee'
            and r.confirmed_at is not null and (r.confirmed_at at time zone ${tz})::date between ${from}::date and ${to}::date`),
      );
      const unpaid = firstRow<{ n: number }>(
        await tx.execute(sql`select count(*)::int as n from billing_events
          where company_id = ${companyId} and total_units > 0 and status in ('open', 'quoted', 'reserved', 'pending_payment', 'failed')`),
      );
      const balance = await this.ledger.balance(companyId);
      const tax = await taxSetting(tx, now);
      const limits = await creditPurchaseLimits(tx);
      const gatewayUp = await gatewayAvailable(tx);
      const pending = firstRow<{ id: string }>(
        await tx.execute(sql`select p.id from payments p join credit_purchases c on c.id = p.credit_purchase_id
          where c.company_id = ${companyId} and c.status = 'pending' and p.status in ('created', 'pending')
          order by p.created_at desc limit 1`),
      );
      const issuer = await invoiceIssuer(tx);
      const awaiting = firstRow<{ n: number }>(
        await tx.execute(sql`select (
            (select count(*) from payments p where p.company_id = ${companyId} and p.status in ('succeeded', 'partially_refunded', 'refunded')
               and not exists (select 1 from invoices i where i.payment_id = p.id and i.kind <> 'credit_note'))
          + (select count(*) from billing_events e where e.company_id = ${companyId} and e.status = 'covered' and e.settlement = 'included_units'
               and not exists (select 1 from invoices i where i.billing_event_id = e.id and i.kind = 'service_fee'))
          )::int as n`),
      );
      const warningDays = Number(await readSetting<number>(tx, 'companies.renewalWarningDays')) || 30;
      const daysToRenewal = sub ? daysUntil(sub.endsOn, now, tz) : 0;

      return {
        company: {
          id: ctx.company.id,
          code: ctx.company.code,
          tradingName: ctx.company.tradingName,
          status: ctx.company.status,
          restricted: ctx.restricted,
          timezone: tz,
        },
        plan: {
          name: ctx.planName,
          rate: rateOf(version),
          upcomingRate: rateOf(ctx.upcoming),
          userLimit: sub?.seatLimit ?? version?.userLimit ?? null,
          overageAllowed: version?.overageAllowed ?? true,
          creditUnitPriceCents: version?.creditUnitPriceCents ?? null,
        },
        subscription: sub
          ? {
              id: sub.id,
              status: sub.status,
              startsOn: sub.startsOn,
              endsOn: sub.endsOn,
              includedUnits: sub.unitsAllowance,
              includedUnitsUsed: sub.includedUnitsUsed,
              renewalDue: sub.status === 'active' && daysToRenewal <= warningDays,
              daysToRenewal,
            }
          : null,
        seats: { used: await seatsUsed(tx, companyId), limit: sub?.seatLimit ?? version?.userLimit ?? null },
        usage: {
          monthName: MONTHS[m - 1],
          from,
          to,
          paidUnits: Math.max(0, Number(usage?.paid_units ?? 0) - Number(refunds?.units ?? 0)),
          serviceFeesCents: Math.max(0, Number(usage?.fees ?? 0) - Number(refunds?.cents ?? 0)),
        },
        credits: { available: balance.availableUnits, reserved: balance.reservedUnits, used: balance.usedUnits },
        unpaidExports: Number(unpaid?.n ?? 0),
        creditPurchase: {
          enabled: false,
          unitPriceCents: version?.creditUnitPriceCents ?? null,
          minUnits: limits.minUnits,
          maxUnits: limits.maxUnits,
          minimumChargeCents: limits.minimumChargeCents,
          creditExpiryMonths: version?.creditExpiryMonths ?? null,
          pendingPaymentId: pending?.id ?? null,
          blockers: creditPurchaseBlockers(ctx, tax.configured, gatewayUp, now),
        },
        taxPolicy: tax.policy,
        taxPolicyLabel: TAX_POLICY_LABELS[tax.policy],
        invoicing: { issuerConfigured: !!issuer, awaitingReceipt: Number(awaiting?.n ?? 0) },
        gatewayAvailable: gatewayUp,
        blockers: rateBlockers(ctx),
      };
    }).then((s) => ({ ...s, creditPurchase: { ...s.creditPurchase, enabled: s.creditPurchase.blockers.length === 0 && !s.creditPurchase.pendingPaymentId } }));
  }

  /** UI-11 estimator: entered quantities × the company's published rates. Nothing is stored. */
  async feeEstimate(actor: Actor, dto: FeeEstimateDto): Promise<FeeEstimateResult> {
    return this.db.tx(async (tx) => {
      const ctx = await planContext(tx, actor.companyId!);
      const v = ctx.version;
      if (!v || v.pvRateCents === null || v.batteryRateCents === null) {
        throw new BusinessRuleError('NO_PUBLISHED_RATE', 'No published price for your plan.');
      }
      const pvFeeCents = unitsTimesRate(dto.pvUnits, v.pvRateCents);
      const batteryFeeCents = unitsTimesRate(dto.batteryUnits, v.batteryRateCents);
      const totalUnits = dto.pvUnits + dto.batteryUnits;
      return {
        rateVersionId: v.id,
        pvRateCents: v.pvRateCents,
        batteryRateCents: v.batteryRateCents,
        pvFeeCents,
        batteryFeeCents,
        totalFeeCents: pvFeeCents + batteryFeeCents,
        totalUnits,
        externalValueCents: dto.externalValuePerUnitCents === undefined ? null : unitsTimesRate(totalUnits, dto.externalValuePerUnitCents),
      };
    });
  }
}

function rateOf(v: PlanVersionRow | null): BillingRate | null {
  if (!v || v.pvRateCents === null || v.batteryRateCents === null) return null;
  return { versionId: v.id, pvRateCents: v.pvRateCents, batteryRateCents: v.batteryRateCents, effectiveFrom: v.effectiveFrom ?? null };
}

/** Why the company cannot buy credits now (C21 tooltip, C46 alerts). */
export function creditPurchaseBlockers(ctx: PlanContext, taxConfigured: boolean, gatewayUp: boolean, now = new Date()): Blocker[] {
  const out: Blocker[] = [];
  if (ctx.restricted) out.push({ code: 'company_restricted', message: 'Your company is restricted. Contact the platform operator.' });
  if (!liveSubscription(ctx, now)) out.push({ code: 'no_active_plan', message: 'Your company has no active plan. Contact the platform operator.' });
  else if (!ctx.version || ctx.version.pvRateCents === null) out.push({ code: 'no_published_rate', message: 'No published price for your plan.' });
  else if (ctx.version.creditUnitPriceCents === null) {
    out.push({ code: 'credits_not_offered', message: `Prepaid credits aren’t available on your ${ctx.version.name} plan.` });
  }
  if (!taxConfigured) out.push({ code: 'tax_not_configured', message: 'The platform has not configured the tax rate for its tax policy. Purchases are blocked until it does.' });
  if (!gatewayUp) out.push({ code: 'gateway_unavailable', message: 'Payment service unavailable. Try again shortly.' });
  return out;
}

