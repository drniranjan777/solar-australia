import { unitsTimesRate } from '../../common/utils/money';
import type { TaxPolicy } from '../../database/schema';
import { previewFee, type IncludedUnitsAllocation } from '../plans/fee-preview';

/*
 * Billing arithmetic (BRD p5 unit pricing, p11-04, p12 Quote/Reserve; C22; T10). Integer cents and whole
 * units only. Nothing here is a price: rates, allowances, allocations and tax come from the company's plan
 * version and platform settings and are passed in by the caller.
 *
 *   fee = chargeable PV × PV rate + chargeable battery × battery rate      (included units removed first)
 *   credits = min(available credits, chargeable units), valued component by component in the configured order
 *   tax = only when a tax policy and rate are configured (GST is an open decision, BRD p11)
 */

export type CreditsAllocation = 'higher_rate_first' | 'pv_first' | 'battery_first';

export interface TaxConfig {
  policy: TaxPolicy;
  /** Basis points (1000 = 10 %); required for gst_exclusive and gst_inclusive. */
  rateBp: number | null;
}

/** A tax policy that charges tax but has no rate cannot be applied: charging stays blocked (never invented). */
export function taxConfigured(tax: TaxConfig): boolean {
  if (tax.policy === 'gst_exclusive' || tax.policy === 'gst_inclusive') return tax.rateBp !== null && Number.isSafeInteger(tax.rateBp) && tax.rateBp >= 0;
  return true;
}

export class TaxNotConfiguredError extends Error {
  constructor() {
    super('The tax policy needs a tax rate before anything can be charged.');
  }
}

/**
 * Tax on a base amount under a policy. Exclusive adds tax on top; inclusive takes the tax portion out of
 * the base; gst_free and to_be_confirmed add none (C22 "Tax treatment to be confirmed"). Rounded to the
 * nearest cent, halves up (proposed; Finance to confirm with the tax policy).
 */
export function computeTax(tax: TaxConfig, baseCents: number): { taxCents: number; totalCents: number } {
  assertWhole('baseCents', baseCents);
  if (!taxConfigured(tax)) throw new TaxNotConfiguredError();
  const bp = tax.rateBp ?? 0;
  switch (tax.policy) {
    case 'gst_exclusive': {
      const taxCents = Math.floor((baseCents * bp + 5000) / 10000);
      return { taxCents, totalCents: baseCents + taxCents };
    }
    case 'gst_inclusive': {
      const taxCents = Math.floor((baseCents * bp + (10000 + bp) / 2) / (10000 + bp));
      return { taxCents, totalCents: baseCents };
    }
    default:
      return { taxCents: 0, totalCents: baseCents };
  }
}

export interface CreditValue {
  units: number;
  pvUnits: number;
  batteryUnits: number;
  valueCents: number;
}

/**
 * Prepaid credits applied to the chargeable units (C22 "Use prepaid units"): min(available, chargeable),
 * covering components in the configured order (billing.creditsAllocation; default higher rate first).
 */
export function creditsCover(
  input: { chargeablePvUnits: number; chargeableBatteryUnits: number; pvRateCents: number; batteryRateCents: number; availableCredits: number },
  allocation: CreditsAllocation,
): CreditValue {
  const { chargeablePvUnits, chargeableBatteryUnits, pvRateCents, batteryRateCents, availableCredits } = input;
  for (const [name, v] of Object.entries(input)) assertWhole(name, v);
  const pvFirst = allocation === 'pv_first' || (allocation === 'higher_rate_first' && pvRateCents >= batteryRateCents);
  let remaining = Math.min(availableCredits, chargeablePvUnits + chargeableBatteryUnits);
  const take = (units: number) => {
    const used = Math.min(units, remaining);
    remaining -= used;
    return used;
  };
  let pvUnits: number;
  let batteryUnits: number;
  if (pvFirst) {
    pvUnits = take(chargeablePvUnits);
    batteryUnits = take(chargeableBatteryUnits);
  } else {
    batteryUnits = take(chargeableBatteryUnits);
    pvUnits = take(chargeablePvUnits);
  }
  return {
    units: pvUnits + batteryUnits,
    pvUnits,
    batteryUnits,
    valueCents: unitsTimesRate(pvUnits, pvRateCents) + unitsTimesRate(batteryUnits, batteryRateCents),
  };
}

export interface QuoteInput {
  pvUnits: number;
  batteryUnits: number;
  pvRateCents: number;
  batteryRateCents: number;
  /** Included units still unused in the subscription period. */
  includedRemaining: number;
  includedAllocation: IncludedUnitsAllocation;
  availableCredits: number;
  creditsAllocation: CreditsAllocation;
  tax: TaxConfig;
}

/** Figures of one fee quote (fee_quotes columns; the CHECK constraints there hold for every result). */
export interface QuoteFigures {
  pvUnits: number;
  batteryUnits: number;
  totalUnits: number;
  pvRateCents: number;
  batteryRateCents: number;
  allowanceUnits: number;
  chargeablePvUnits: number;
  chargeableBatteryUnits: number;
  pvAmountCents: number;
  batteryAmountCents: number;
  includedValueCents: number;
  feeCents: number;
  creditBalanceUnits: number;
  creditsApplied: number;
  creditsValueCents: number;
  taxPolicy: TaxPolicy;
  taxRateBp: number | null;
  taxCents: number;
  totalCents: number;
}

export function quoteFigures(input: QuoteInput): QuoteFigures {
  assertWhole('availableCredits', input.availableCredits);
  const fee = previewFee({
    pvUnits: input.pvUnits,
    batteryUnits: input.batteryUnits,
    pvRateCents: input.pvRateCents,
    batteryRateCents: input.batteryRateCents,
    includedUnits: Math.max(0, input.includedRemaining),
    allocation: input.includedAllocation,
  });
  const credits = creditsCover(
    {
      chargeablePvUnits: fee.billablePvUnits,
      chargeableBatteryUnits: fee.billableBatteryUnits,
      pvRateCents: input.pvRateCents,
      batteryRateCents: input.batteryRateCents,
      availableCredits: input.availableCredits,
    },
    input.creditsAllocation,
  );
  const taxed = computeTax(input.tax, fee.totalCents);
  return {
    pvUnits: fee.pvUnits,
    batteryUnits: fee.batteryUnits,
    totalUnits: fee.totalUnits,
    pvRateCents: fee.pvRateCents,
    batteryRateCents: fee.batteryRateCents,
    allowanceUnits: fee.includedApplied,
    chargeablePvUnits: fee.billablePvUnits,
    chargeableBatteryUnits: fee.billableBatteryUnits,
    pvAmountCents: fee.pvAmountCents,
    batteryAmountCents: fee.batteryAmountCents,
    includedValueCents: fee.includedValueCents,
    feeCents: fee.totalCents,
    creditBalanceUnits: input.availableCredits,
    creditsApplied: credits.units,
    creditsValueCents: credits.valueCents,
    taxPolicy: input.tax.policy,
    taxRateBp: input.tax.rateBp,
    taxCents: taxed.taxCents,
    totalCents: taxed.totalCents,
  };
}

export type CheckoutMethod = 'hosted' | 'credits';

export interface CheckoutAmounts {
  /** Prepaid units consumed (0 for hosted checkout). */
  creditsUnits: number;
  creditsValueCents: number;
  /** Fee left after credits, before tax. */
  baseCents: number;
  taxCents: number;
  /** Amount collected by the provider (0 when credits cover everything). */
  totalCents: number;
  /** Chargeable units settled by this checkout (card and credits; excludes included units). */
  chargeableUnits: number;
}

/**
 * What a checkout collects for a quote and a method (C22): hosted checkout pays the quote total; "use
 * prepaid units" applies the quote's credits first and collects the shortfall (BRD p12-09).
 */
export function checkoutAmounts(
  quote: Pick<QuoteFigures, 'feeCents' | 'taxCents' | 'totalCents' | 'creditsApplied' | 'creditsValueCents' | 'chargeablePvUnits' | 'chargeableBatteryUnits'>,
  method: CheckoutMethod,
  tax: TaxConfig,
): CheckoutAmounts {
  const chargeableUnits = quote.chargeablePvUnits + quote.chargeableBatteryUnits;
  if (method === 'hosted' || quote.creditsApplied === 0) {
    return { creditsUnits: 0, creditsValueCents: 0, baseCents: quote.feeCents, taxCents: quote.taxCents, totalCents: quote.totalCents, chargeableUnits };
  }
  const baseCents = quote.feeCents - quote.creditsValueCents;
  const taxed = computeTax(tax, baseCents);
  return { creditsUnits: quote.creditsApplied, creditsValueCents: quote.creditsValueCents, baseCents, taxCents: taxed.taxCents, totalCents: taxed.totalCents, chargeableUnits };
}

export interface DeltaInput {
  newPvUnits: number;
  newBatteryUnits: number;
  paidPvUnits: number;
  paidBatteryUnits: number;
  /** Rates of the paid event the credit comes from. */
  paidPvRateCents: number;
  paidBatteryRateCents: number;
}

export interface DeltaFigures {
  pvUnits: number;
  batteryUnits: number;
  totalUnits: number;
  priorPaidUnits: number;
  creditUnits: number;
  creditValueCents: number;
  /** Units the job no longer needs that are not credited because other units increased (raised with the platform). */
  uncreditedReductionUnits: number;
}

/**
 * Changed job after a paid export (BRD-p12-20): compare billable units with units already paid, per
 * component. Increases are charged (never all prior units again). When nothing increased, the reduction
 * becomes a credit at the rates that were paid, which the company must agree before it settles. A delta
 * is either a charge or a credit (billing_events_credit_ck); a reduction alongside an increase is not
 * credited automatically and is reported so the platform can review it.
 */
export function deltaFigures(input: DeltaInput): DeltaFigures {
  for (const [name, v] of Object.entries(input)) assertWhole(name, v);
  const pvUnits = Math.max(0, input.newPvUnits - input.paidPvUnits);
  const batteryUnits = Math.max(0, input.newBatteryUnits - input.paidBatteryUnits);
  const reducedPv = Math.max(0, input.paidPvUnits - input.newPvUnits);
  const reducedBattery = Math.max(0, input.paidBatteryUnits - input.newBatteryUnits);
  const charging = pvUnits + batteryUnits > 0;
  const creditUnits = charging ? 0 : reducedPv + reducedBattery;
  return {
    pvUnits,
    batteryUnits,
    totalUnits: pvUnits + batteryUnits,
    priorPaidUnits: input.paidPvUnits + input.paidBatteryUnits,
    creditUnits,
    creditValueCents: charging ? 0 : unitsTimesRate(reducedPv, input.paidPvRateCents) + unitsTimesRate(reducedBattery, input.paidBatteryRateCents),
    uncreditedReductionUnits: charging ? reducedPv + reducedBattery : 0,
  };
}

/** Units × unit price for a credit purchase (C46), validated against the configured bounds. */
export function creditPurchaseAmount(units: number, unitPriceCents: number): number {
  assertWhole('units', units);
  assertWhole('unitPriceCents', unitPriceCents);
  return unitsTimesRate(units, unitPriceCents);
}

/** Adds whole months to a calendar date (YYYY-MM-DD), clamping to the month's last day. */
export function addMonthsIso(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

function assertWhole(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative whole number`);
}
