import { Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { DEFAULT_TIMEZONE, localIsoDate } from '../../common/utils/dates';
import { config } from '../../config/env';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { stcReferenceSources, stcRuleSets, stcRuleVersions } from '../../database/schema';
import { calculateWith, SERVING_STATUSES, selectVersion } from './engine/engine';
import { isIsoDate } from './engine/methods';
import type { RuleVersionSnapshot, StcCalculateOptions, StcCalculation, StcCalculationInputs, StcRuleOptions, StcTechnology } from './engine/types';

type VersionRow = typeof stcRuleVersions.$inferSelect;

/** Maps a joined version row to the engine snapshot. */
export function toSnapshot(row: VersionRow, set: { code: string; systemType: StcTechnology }, source: { name: string } | null): RuleVersionSnapshot {
  return {
    id: row.id,
    ruleSetCode: set.code,
    technology: set.systemType,
    versionNo: row.versionNo,
    name: row.name,
    status: row.status,
    methodCode: row.methodCode,
    regions: row.regions ?? [],
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo ?? null,
    parameters: row.parameters ?? {},
    parametersHash: row.parametersHash ?? null,
    validInputs: row.validInputs ?? {},
    roundingMode: row.roundingMode,
    referenceSourceId: row.referenceSourceId ?? null,
    referenceSourceName: source?.name ?? null,
    sourceReference: row.sourceReference,
    isIllustrative: row.isIllustrative,
  };
}

/**
 * STC estimation for every module that needs a quantity (estimates C20, reports, billing, plan fee
 * preview). Resolves the published rule version by technology, state and installation date (superseded
 * versions keep serving their own period, T09) and runs its method on versioned parameters only.
 *
 *   const r = await engine.calculate({ state: 'VIC', postcode: '3186', pv: { capacityKw: '11' } }, '2026-12-17');
 *   if (r.unavailable) → show "Estimate unavailable" (r.message) and block quotes/checkout (BRD p11-12)
 *   else r.totalStcs, r.components[i].ruleVersionId / parametersHash / breakdown (store with the estimate)
 *
 * Runs on the caller's transaction (any scope: tenant sessions read published versions through RLS).
 * Illustrative versions are used only with { allowIllustrative: true } outside production, and the
 * result is flagged so screens show the "Illustrative" badge.
 */
@Injectable()
export class StcEngineService {
  constructor(private readonly db: DbService) {}

  /** True when illustrative versions may serve estimates in this environment (never production). */
  illustrativeAllowedHere(): boolean {
    return config().APP_ENV !== 'production';
  }

  /**
   * @param inputs components to estimate (pv and/or battery) with the site's state and postcode
   * @param at installation date ('YYYY-MM-DD', or an instant read as an Australia/Melbourne date)
   */
  async calculate(inputs: StcCalculationInputs, at: string | Date, options: StcCalculateOptions = {}): Promise<StcCalculation> {
    const date = this.installationDate(at);
    const technologies: StcTechnology[] = [...(inputs.pv ? (['pv'] as const) : []), ...(inputs.battery ? (['battery'] as const) : [])];
    const candidates = technologies.length ? await this.db.tx((tx) => this.servingVersions(tx, technologies)) : [];
    return calculateWith(candidates, inputs, date, { allowIllustrative: this.allowIllustrative(options) });
  }

  /**
   * Valid inputs of the version that applies to a technology on a date (job wizard rule options:
   * eligible PV system classes, minimum panel count, maximum kW, battery bounds and configurations).
   */
  async ruleOptions(technology: StcTechnology, at: string | Date, state?: string | null, options: StcCalculateOptions = {}): Promise<StcRuleOptions> {
    const date = this.installationDate(at);
    if (!isIsoDate(date)) return { technology, available: false, reason: 'installation_date_invalid', message: 'Enter a valid installation date.' };
    const candidates = await this.db.tx((tx) => this.servingVersions(tx, [technology]));
    const selection = selectVersion(candidates, technology, date, state, this.allowIllustrative(options));
    if (!selection.ok) return { technology, available: false, reason: selection.reason, message: selection.message };
    const v = selection.version;
    const period = (v.parameters.deemingPeriods ?? []).find((p) => date >= p.installedFrom && (p.installedTo === null || date <= p.installedTo));
    return {
      technology,
      available: true,
      ruleVersionId: v.id,
      versionNo: v.versionNo,
      isIllustrative: v.isIllustrative,
      methodCode: v.methodCode,
      validInputs: v.validInputs,
      maxDeemingYears: technology === 'pv' ? (period?.years ?? null) : null,
    };
  }

  /** Published and superseded versions of the technologies, with their rule set and reference source. */
  async servingVersions(tx: Tx, technologies: readonly StcTechnology[]): Promise<RuleVersionSnapshot[]> {
    const rows = await tx
      .select({ version: stcRuleVersions, set: { code: stcRuleSets.code, systemType: stcRuleSets.systemType }, sourceName: stcReferenceSources.name })
      .from(stcRuleVersions)
      .innerJoin(stcRuleSets, eq(stcRuleSets.id, stcRuleVersions.ruleSetId))
      .leftJoin(stcReferenceSources, eq(stcReferenceSources.id, stcRuleVersions.referenceSourceId))
      .where(inArray(stcRuleVersions.status, [...SERVING_STATUSES]));
    return rows
      .filter((r) => technologies.includes(r.set.systemType))
      .map((r) => toSnapshot(r.version, r.set, r.sourceName ? { name: r.sourceName } : null));
  }

  private allowIllustrative(options: StcCalculateOptions): boolean {
    return !!options.allowIllustrative && this.illustrativeAllowedHere();
  }

  private installationDate(at: string | Date): string {
    return at instanceof Date ? localIsoDate(at, DEFAULT_TIMEZONE) : at;
  }
}
