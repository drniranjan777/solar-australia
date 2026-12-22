import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../../common/context/request-context';
import { ValidationFailedError } from '../../common/errors/app-errors';
import { DEFAULT_TIMEZONE, localIsoDate } from '../../common/utils/dates';
import { AuditService } from '../../core/audit/audit.service';
import { DbService } from '../../database/db.service';
import type { StcEstimateInputs } from '../../database/schema';
import { stcEstimateComponents, stcEstimates } from '../../database/schema';
import { AU_STATES, type StcRuleOptions, type StcTechnology } from '../stc-rules/engine/types';
import { StcEngineService } from '../stc-rules/stc-engine.service';
import type { CalculatorContextQueryDto, CalculatorEstimateDto } from './dto/estimates.dto';
import type { CalculatorContextResponse, CalculatorEstimateResponse, CalculatorReason, CalculatorRuleOption } from './dto/estimates.response';
import { type Component, externalValueCents, ruleLabel } from './estimate-math';
import { componentRowsFrom, currentPlan, feeView } from './estimates.service';

/**
 * UI-CA-10 STC calculator: a standalone what-if (never attached to a job, never billed). "From system
 * details" runs StcEngineService with the published rules; "Verified quantities" takes externally verified
 * counts. Each run is stored as a calculator estimate with the plan fee snapshot for traceability.
 */
@Injectable()
export class CalculatorService {
  constructor(
    private readonly db: DbService,
    private readonly engine: StcEngineService,
    private readonly audit: AuditService,
  ) {}

  async context(actor: Actor, query: CalculatorContextQueryDto): Promise<CalculatorContextResponse> {
    const date = query.installationDate ?? localIsoDate(new Date(), actor.companyTimezone ?? DEFAULT_TIMEZONE);
    return this.db.tx(async (tx) => {
      const plan = await currentPlan(tx, actor.companyId!);
      const rules: CalculatorRuleOption[] = [];
      for (const technology of ['pv', 'battery'] as const) {
        rules.push(toOption(technology, await this.engine.ruleOptions(technology, date, query.state ?? null, { allowIllustrative: true })));
      }
      return {
        plan: plan ? { planVersionId: plan.planVersionId, name: plan.name, pvRateCents: plan.pvRateCents, batteryRateCents: plan.batteryRateCents } : null,
        installationDate: date,
        state: query.state ?? null,
        states: [...AU_STATES],
        rules,
      };
    });
  }

  async calculate(actor: Actor, dto: CalculatorEstimateDto): Promise<CalculatorEstimateResponse> {
    const i = dto.inputs;
    const jobType = i.jobType ?? 'PV';
    const errors: Record<string, string[]> = {};
    const need = (field: string, ok: boolean, message: string) => {
      if (!ok) errors[`inputs.${field}`] = [message];
    };
    if (dto.mode === 'rules') {
      need('installationDate', !!i.installationDate, 'Enter the installation date.');
      need('postcode', !!i.postcode, 'Enter the postcode.');
      need('state', !!i.state, 'Choose the state or territory.');
      need('pvCapacityKw', !!i.pvCapacityKw && Number(i.pvCapacityKw) > 0, 'Enter the PV capacity in kW DC.');
      if (jobType === 'PVB') need('batteryUsableKwh', !!i.batteryUsableKwh && Number(i.batteryUsableKwh) > 0, 'Enter the battery usable capacity.');
    } else {
      need('pvQuantity', i.pvQuantity !== undefined, 'Enter the PV certificates.');
      if (jobType === 'PVB') need('batteryQuantity', i.batteryQuantity !== undefined, 'Enter the battery certificates.');
    }
    if (Object.keys(errors).length) throw new ValidationFailedError(errors);

    return this.db.tx(async (tx) => {
      const plan = await currentPlan(tx, actor.companyId!);
      const id = randomUUID();
      const requested: Component[] = jobType === 'PVB' ? ['pv', 'battery'] : ['pv'];
      const reasons: CalculatorReason[] = [];
      let components: Array<typeof stcEstimateComponents.$inferInsert>;
      let pv: number | null;
      let battery: number | null;
      let basis: 'verified_rule' | 'example_only' | 'entered_quantities';
      let inputs: StcEstimateInputs;
      if (dto.mode === 'rules') {
        const pvInputs = { capacityKw: i.pvCapacityKw!, deemingYears: i.deemingYears ?? null, systemClass: i.systemClass ?? null };
        const batteryInputs = jobType === 'PVB' ? { usableKwh: i.batteryUsableKwh!, configuration: i.batteryConfiguration ?? null } : null;
        inputs = {
          jobType,
          installationDate: i.installationDate!,
          postcode: i.postcode!,
          state: i.state!,
          pvCapacityKwDc: i.pvCapacityKw!,
          ...(i.deemingYears ? { deemingPeriodYears: i.deemingYears } : {}),
          ...(i.systemClass ? { pvSystemClass: i.systemClass } : {}),
          ...(jobType === 'PVB' ? { batteryUsableKwh: i.batteryUsableKwh!, ...(i.batteryConfiguration ? { batteryConfiguration: i.batteryConfiguration } : {}) } : {}),
        };
        const result = await this.engine.calculate({ state: i.state, postcode: i.postcode, pv: pvInputs, battery: batteryInputs }, i.installationDate!, { allowIllustrative: true });
        components = await componentRowsFrom(tx, actor.companyId!, id, result, requested, {
          pv: { installationDate: i.installationDate!, state: i.state!, postcode: i.postcode!, ...pvInputs },
          battery: { installationDate: i.installationDate!, state: i.state!, ...(batteryInputs ?? {}) },
        });
        for (const c of components.filter((x) => x.status === 'unavailable')) {
          const trace = (c.trace ?? {}) as { reason?: string };
          reasons.push({ component: c.component, code: trace.reason ?? 'unavailable', message: c.unavailableReason! });
        }
        if (result.unavailable && !reasons.length) reasons.push({ component: 'all', code: result.reason, message: result.message });
        const unavailable = reasons.length > 0;
        pv = unavailable ? null : (components.find((c) => c.component === 'pv')?.quantity ?? null);
        battery = unavailable || jobType !== 'PVB' ? null : (components.find((c) => c.component === 'battery')?.quantity ?? null);
        basis = components.some((c) => c.status === 'ok' && c.ruleIsIllustrative) ? 'example_only' : 'verified_rule';
      } else {
        pv = i.pvQuantity!;
        battery = jobType === 'PVB' ? i.batteryQuantity! : null;
        inputs = { jobType, pvQuantity: pv, ...(battery !== null ? { batteryQuantity: battery } : {}) };
        basis = 'entered_quantities';
        const label = 'Verified quantity';
        components = requested.map((component) => ({
          companyId: actor.companyId!,
          estimateId: id,
          component,
          status: 'ok' as const,
          quantity: component === 'pv' ? pv : battery,
          ruleLabel: label,
          inputs: component === 'pv' ? { pvQuantity: pv! } : { batteryQuantity: battery! },
        }));
      }
      const unavailable = reasons.length > 0;
      const total = unavailable ? null : (pv ?? 0) + (battery ?? 0);
      const rate = dto.referenceRateCents ?? null;
      const fee = feeView(plan, unavailable ? null : pv, unavailable ? null : battery);
      const ok = (c: Component) => components.find((x) => x.component === c && x.status === 'ok' && x.ruleVersionId);
      const now = new Date();
      await tx.insert(stcEstimates).values({
        id,
        companyId: actor.companyId!,
        kind: 'calculator',
        calculatorMode: dto.mode,
        status: unavailable ? 'unavailable' : 'current',
        basis,
        pvRuleVersionId: ok('pv')?.ruleVersionId ?? null,
        batteryRuleVersionId: ok('battery')?.ruleVersionId ?? null,
        pvRuleLabel: ok('pv')?.ruleLabel ?? null,
        batteryRuleLabel: ok('battery')?.ruleLabel ?? null,
        inputs,
        pvStcs: unavailable ? null : pv,
        batteryStcs: unavailable ? null : battery,
        totalStcs: total,
        unavailableReason: unavailable ? reasons.map((r) => r.message).join(' ') : null,
        referenceRateCents: rate,
        referenceSource: rate !== null ? 'Entered in the STC calculator' : null,
        externalValueCents: externalValueCents(total, rate),
        planVersionId: plan?.planVersionId ?? null,
        pvRateCents: plan?.pvRateCents ?? null,
        batteryRateCents: plan?.batteryRateCents ?? null,
        feeCents: fee.available ? fee.amountCents : null,
        calculatedBy: actor.userId,
        calculatedAt: now,
      });
      if (components.length) await tx.insert(stcEstimateComponents).values(components);
      await this.audit.record(
        {
          action: 'estimate.calculator_run',
          entityType: 'stc_estimate',
          entityId: id,
          summary: unavailable ? 'Ran the STC calculator: estimate unavailable' : `Ran the STC calculator: ${total} STCs (${dto.mode === 'rules' ? 'published rules' : 'verified quantities'})`,
          after: { mode: dto.mode, pvStcs: pv, batteryStcs: battery, basis },
          module: 'estimates',
        },
        tx,
      );
      return {
        estimateId: id,
        status: unavailable ? 'unavailable' : 'current',
        mode: dto.mode,
        basis,
        pvQuantity: unavailable ? null : pv,
        batteryQuantity: unavailable ? null : battery,
        totalQuantity: total,
        ruleVersions: components
          .filter((c) => c.status === 'ok' && c.ruleVersionId)
          .map((c) => ({ component: c.component, ruleVersionId: c.ruleVersionId!, ruleLabel: c.ruleLabel!, isIllustrative: !!c.ruleIsIllustrative })),
        referenceRateCents: rate,
        externalValueCents: externalValueCents(total, rate),
        fee,
        reasons,
        calculatedAt: now.toISOString(),
      };
    });
  }
}

function toOption(technology: StcTechnology, o: StcRuleOptions): CalculatorRuleOption {
  const vi = o.validInputs ?? {};
  return {
    technology,
    available: o.available,
    message: o.available ? null : (o.message ?? null),
    ruleLabel: o.available && o.versionNo ? ruleLabel(technology, o.versionNo) : null,
    ruleVersionId: o.ruleVersionId ?? null,
    isIllustrative: !!o.isIllustrative,
    deemingYears: technology === 'pv' && o.maxDeemingYears ? Array.from({ length: o.maxDeemingYears }, (_, n) => n + 1) : [],
    systemClasses: vi.systemClasses ?? [],
    configurations: vi.configurations ?? [],
    maxEligibleKw: vi.maxEligibleKw ?? null,
    minUsableKwh: vi.minUsableKwh ?? null,
    maxUsableKwh: vi.maxUsableKwh ?? null,
  };
}
