import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import { can } from '../../common/auth/decorators';
import { RequestContext, type Actor } from '../../common/context/request-context';
import { ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { assertUpdated } from '../../common/http/concurrency';
import { DEFAULT_TIMEZONE, isValidTimeZone } from '../../common/utils/dates';
import { sha256Hex } from '../../common/utils/crypto';
import { AU_STATES, formatAbn, normaliseAuPhone, type AuState } from '../../common/validation/au';
import { AuditService } from '../../core/audit/audit.service';
import { StorageService } from '../../core/storage/storage.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import {
  companies,
  companyPartners,
  companySubscriptions,
  jobTypes,
  MESSAGE_CHANNELS,
  NOTIFICATION_LEAD_TIMES_MINUTES,
  notificationPolicies,
  notificationRules,
  plans,
  planVersions,
  type CompanySettings,
} from '../../database/schema';
import { readSetting } from '../platform-settings/shared/platform-support';
import {
  AU_STATE_NAMES,
  AU_TIMEZONES,
  channelSummary,
  COMPANY_INTEGRATIONS,
  CUSTOMER_UPDATE_LABELS,
  imageKind,
  LEAD_TIME_LABELS,
  LOGO_MAX_BYTES,
  rollupIntegration,
  SETTINGS_MANAGE,
  STATE_DEFAULT_TIMEZONES,
} from './company-settings.constants';
import type { UpdateCompanyDefaultsDto, UpdateCompanyProfileDto, UpdateNotificationPolicyDto } from './dto/company-settings.dto';
import type {
  CompanyProfile,
  CompanySettingsResponse,
  IntegrationStatusList,
  NotificationPolicyItem,
  NotificationPolicyList,
  PartnerOption,
  PlatformContactResponse,
} from './dto/company-settings.response';

export interface UploadedLogo {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname: string;
}

type CompanyRow = typeof companies.$inferSelect;
type TenantActor = Actor & { companyId: string };

/** Integration messages shown under the row (UI-14; BRD p14 show outages). */
const INTEGRATION_MESSAGES: Record<string, string | null> = {
  connected: null,
  degraded: 'Running with reduced service. Some actions may be slower or retried.',
  outage: 'Unavailable. Work is saved and retried when the service recovers.',
  not_connected: 'Not set up by the platform operator yet.',
};

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

export function formatOfficeAddress(c: Pick<CompanyRow, 'addressLine' | 'suburb' | 'state' | 'postcode'>): string | null {
  if (!c.addressLine && !c.suburb && !c.postcode) return null;
  const locality = [c.suburb, c.state, c.postcode].filter(Boolean).join(' ');
  return [c.addressLine, locality].filter(Boolean).join(', ');
}

/**
 * Company settings (C28 + UI-14; MODULES row 22): profile, branding, job defaults, notification
 * policies and read-only integration health. Every query runs in the tenant's RLS scope and is
 * additionally filtered by the session's company.
 */
@Injectable()
export class CompanySettingsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private actor(): TenantActor {
    const actor = RequestContext.requireActor();
    if (!actor.companyId) throw new NotFoundError('Company');
    return actor as TenantActor;
  }

  private async company(tx: Tx, companyId: string): Promise<CompanyRow> {
    const [row] = await tx.select().from(companies).where(eq(companies.id, companyId)).limit(1);
    if (!row) throw new NotFoundError('Company');
    return row;
  }

  // ------------------------------------------------------------------ GET /company/settings

  async settings(): Promise<CompanySettingsResponse> {
    const actor = this.actor();
    const data = await this.db.tx(async (tx) => {
      const company = await this.company(tx, actor.companyId);
      const partners = await tx
        .select({ id: companyPartners.id, kind: companyPartners.kind, name: companyPartners.name, status: companyPartners.status, isDefault: companyPartners.isDefault })
        .from(companyPartners)
        .where(eq(companyPartners.companyId, actor.companyId))
        .orderBy(asc(sql`lower(${companyPartners.name})`));
      const types = await tx
        .select({ code: jobTypes.code, label: jobTypes.label, enabled: jobTypes.enabled, restricted: jobTypes.restricted })
        .from(jobTypes)
        .orderBy(asc(jobTypes.sortOrder), asc(jobTypes.code));
      const subscription = await this.subscription(tx, actor.companyId);
      const platformWarningDays = Number(await readSetting<number>(tx, 'team.credentialExpiringSoonDays'));
      const supportEmail = await readSetting<string>(tx, 'platform.supportEmail');
      return { company, partners, types, subscription, platformWarningDays, supportEmail };
    });
    const { company, partners } = data;
    const settings = (company.settings ?? {}) as CompanySettings;
    let logo: { url: string; expiresAt: Date } | null = null;
    if (company.logoKey) {
      try {
        logo = await this.storage.signedDownloadUrl(company.logoKey, { disposition: 'inline', expiresInSeconds: 600 });
      } catch {
        logo = null;
      }
    }
    const option = (p: (typeof partners)[number]): PartnerOption => ({ id: p.id, name: p.name, status: p.status, isDefault: p.isDefault });
    return {
      profile: this.profileOf(company, partners),
      branding: {
        hasLogo: !!company.logoKey,
        logoUrl: logo?.url ?? null,
        logoUrlExpiresAt: iso(logo?.expiresAt),
        logoSha256: company.logoSha256 ?? null,
      },
      defaults: {
        defaultJobType: settings.defaultJobType ?? null,
        coesRequiredDefault: settings.coesRequiredDefault === true,
        credentialExpiryWarningDays: typeof settings.credentialExpiryWarningDays === 'number' ? settings.credentialExpiryWarningDays : null,
        platformCredentialExpiryWarningDays: Number.isFinite(data.platformWarningDays) ? data.platformWarningDays : 30,
        fieldShareTeamPhone: settings.fieldShareTeamPhone === true,
        businessHours: businessHoursOf(settings),
      },
      subscription: data.subscription,
      currency: 'AUD',
      platformSupportEmail: typeof data.supportEmail === 'string' && data.supportEmail.trim() ? data.supportEmail.trim() : null,
      canManage: can(actor, SETTINGS_MANAGE),
      options: {
        states: AU_STATES.map((s) => ({ value: s, label: AU_STATE_NAMES[s] })),
        timezones: [...AU_TIMEZONES],
        stateTimezones: { ...STATE_DEFAULT_TIMEZONES },
        customerUpdateChannels: Object.entries(CUSTOMER_UPDATE_LABELS).map(([value, label]) => ({ value, label })),
        retailers: partners.filter((p) => p.kind === 'retailer').map(option),
        partners: partners.filter((p) => p.kind === 'partner').map(option),
        jobTypes: data.types.map((t) => ({ value: t.code, label: t.label, enabled: t.enabled && !t.restricted })),
      },
    };
  }

  /** GET /company/platform-contact (any member). */
  async platformContact(): Promise<PlatformContactResponse> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      const company = await this.company(tx, actor.companyId);
      const email = await readSetting<string>(tx, 'platform.supportEmail');
      const name = await readSetting<string>(tx, 'platform.displayName');
      return {
        supportEmail: typeof email === 'string' && email.trim() ? email.trim() : null,
        platformName: typeof name === 'string' && name.trim() ? name.trim() : 'Solara',
        companyName: company.tradingName,
      };
    });
  }

  private profileOf(company: CompanyRow, partners: ReadonlyArray<{ id: string; kind: string; status: string; isDefault: boolean }>): CompanyProfile {
    const def = (kind: string) => partners.find((p) => p.kind === kind && p.isDefault && p.status === 'active')?.id ?? null;
    return {
      id: company.id,
      code: company.code,
      tradingName: company.tradingName,
      legalName: company.legalName,
      abn: company.abn ? formatAbn(company.abn) : null,
      state: company.state ?? 'VIC',
      timezone: company.timezone && isValidTimeZone(company.timezone) ? company.timezone : DEFAULT_TIMEZONE,
      officeEmail: company.contactEmail ?? null,
      phoneE164: company.contactPhone ?? null,
      addressLine: company.addressLine ?? null,
      suburb: company.suburb ?? null,
      postcode: company.postcode ?? null,
      officeAddress: formatOfficeAddress(company),
      customerUpdateChannels: company.customerUpdateChannels,
      contactName: company.contactName ?? null,
      billingName: company.billingName ?? null,
      billingEmail: company.billingEmail ?? null,
      website: company.website ?? null,
      retailerId: def('retailer'),
      defaultPartnerId: def('partner'),
      rowVersion: company.rowVersion,
    };
  }

  /** The subscription shown in C28 "Subscription": the active one, else the latest scheduled or expired. */
  private async subscription(tx: Tx, companyId: string): Promise<CompanySettingsResponse['subscription']> {
    const [row] = await tx
      .select({
        planName: sql<string>`coalesce(${planVersions.name}, ${plans.name})`,
        status: companySubscriptions.status,
        startsOn: companySubscriptions.startsOn,
        endsOn: companySubscriptions.endsOn,
        pvRateCents: planVersions.pvRateCents,
        batteryRateCents: planVersions.batteryRateCents,
      })
      .from(companySubscriptions)
      .innerJoin(plans, eq(plans.id, companySubscriptions.planId))
      .leftJoin(planVersions, eq(planVersions.id, companySubscriptions.planVersionId))
      .where(and(eq(companySubscriptions.companyId, companyId), sql`${companySubscriptions.status} in ('active', 'scheduled', 'expired')`))
      .orderBy(sql`(${companySubscriptions.status} = 'active') desc`, sql`${companySubscriptions.endsOn} desc`)
      .limit(1);
    if (!row) return null;
    return {
      planName: row.planName,
      status: row.status,
      startsOn: String(row.startsOn),
      endsOn: String(row.endsOn),
      pvRateCents: row.pvRateCents ?? null,
      batteryRateCents: row.batteryRateCents ?? null,
    };
  }

  // ------------------------------------------------------------------ PATCH /company/profile

  async updateProfile(dto: UpdateCompanyProfileDto): Promise<CompanySettingsResponse> {
    const actor = this.actor();
    const phone = dto.phone === undefined ? undefined : dto.phone === null ? null : normaliseAuPhone(dto.phone);
    if (dto.phone && !phone) throw ValidationFailedError.field('phone', 'Enter an Australian phone number, e.g. (03) 5550 0100.');
    try {
      await this.db.tx(async (tx) => {
        const before = await this.company(tx, actor.companyId);
        if (before.rowVersion !== dto.rowVersion) throw ConflictError.stale('company profile');
        const patch: Partial<typeof companies.$inferInsert> = {
          tradingName: dto.tradingName,
          state: dto.state as AuState,
          timezone: dto.timezone,
          customerUpdateChannels: dto.customerUpdateChannels,
        };
        if (dto.officeEmail !== undefined) patch.contactEmail = dto.officeEmail;
        if (phone !== undefined) patch.contactPhone = phone;
        if (dto.addressLine !== undefined) patch.addressLine = dto.addressLine;
        if (dto.suburb !== undefined) patch.suburb = dto.suburb;
        if (dto.postcode !== undefined) patch.postcode = dto.postcode;
        if (dto.contactName !== undefined) patch.contactName = dto.contactName;
        if (dto.billingName !== undefined) patch.billingName = dto.billingName;
        if (dto.billingEmail !== undefined) patch.billingEmail = dto.billingEmail;
        if (dto.website !== undefined) patch.website = dto.website;

        const partnerBefore = await this.defaults(tx, actor.companyId);
        if (dto.defaultRetailerId !== undefined) await this.setDefaultPartner(tx, actor, 'retailer', dto.defaultRetailerId, 'defaultRetailerId');
        if (dto.defaultPartnerId !== undefined) await this.setDefaultPartner(tx, actor, 'partner', dto.defaultPartnerId, 'defaultPartnerId');
        const partnerAfter = await this.defaults(tx, actor.companyId);

        const updated = await tx
          .update(companies)
          .set({ ...patch, updatedAt: new Date(), rowVersion: sql`${companies.rowVersion} + 1` })
          .where(and(eq(companies.id, actor.companyId), eq(companies.rowVersion, dto.rowVersion)))
          .returning({ id: companies.id });
        assertUpdated(updated);
        const pick = (c: Partial<CompanyRow>) => ({
          tradingName: c.tradingName,
          state: c.state,
          timezone: c.timezone,
          customerUpdateChannels: c.customerUpdateChannels,
          officeEmail: c.contactEmail,
          phone: c.contactPhone,
          officeAddress: formatOfficeAddress({ addressLine: c.addressLine ?? null, suburb: c.suburb ?? null, state: c.state ?? null, postcode: c.postcode ?? null }),
          contactName: c.contactName,
          billingName: c.billingName,
          billingEmail: c.billingEmail,
          website: c.website,
        });
        await this.audit.recordChange(
          {
            action: 'company.profile_updated',
            entityType: 'company',
            entityId: actor.companyId,
            module: 'settings',
            summary: `Updated the company profile of ${dto.tradingName}`,
            referenceDisplay: before.code,
          },
          { ...pick(before), ...partnerBefore },
          { ...pick({ ...before, ...patch }), ...partnerAfter },
          tx,
        );
      });
    } catch (err) {
      throw tradingNameConflict(err) ?? err;
    }
    return this.settings();
  }

  private async defaults(tx: Tx, companyId: string): Promise<{ defaultRetailer: string | null; defaultPartner: string | null }> {
    const rows = await tx
      .select({ kind: companyPartners.kind, name: companyPartners.name })
      .from(companyPartners)
      .where(and(eq(companyPartners.companyId, companyId), eq(companyPartners.isDefault, true)));
    return {
      defaultRetailer: rows.find((r) => r.kind === 'retailer')?.name ?? null,
      defaultPartner: rows.find((r) => r.kind === 'partner')?.name ?? null,
    };
  }

  /** Makes one active partner of the kind the default (or clears the default when null). */
  async setDefaultPartner(tx: Tx, actor: TenantActor, kind: 'partner' | 'retailer', partnerId: string | null, field: string): Promise<void> {
    if (partnerId) {
      const [target] = await tx
        .select({ id: companyPartners.id, status: companyPartners.status, isDefault: companyPartners.isDefault })
        .from(companyPartners)
        .where(and(eq(companyPartners.id, partnerId), eq(companyPartners.companyId, actor.companyId), eq(companyPartners.kind, kind)))
        .limit(1);
      if (!target) throw ValidationFailedError.field(field, kind === 'retailer' ? 'Choose a retailer from the list.' : 'Choose a partner from the list.');
      if (target.status !== 'active') throw ValidationFailedError.field(field, 'Inactive entries cannot be the default. Reactivate it first.');
      if (target.isDefault) return;
    }
    await tx
      .update(companyPartners)
      .set({ isDefault: false, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${companyPartners.rowVersion} + 1` })
      .where(and(eq(companyPartners.companyId, actor.companyId), eq(companyPartners.kind, kind), eq(companyPartners.isDefault, true)));
    if (partnerId) {
      await tx
        .update(companyPartners)
        .set({ isDefault: true, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${companyPartners.rowVersion} + 1` })
        .where(and(eq(companyPartners.id, partnerId), eq(companyPartners.companyId, actor.companyId)));
    }
  }

  // ------------------------------------------------------------------ PATCH /company/defaults

  async updateDefaults(dto: UpdateCompanyDefaultsDto): Promise<CompanySettingsResponse> {
    const actor = this.actor();
    await this.db.tx(async (tx) => {
      const before = await this.company(tx, actor.companyId);
      if (before.rowVersion !== dto.rowVersion) throw ConflictError.stale('company settings');
      const current = { ...((before.settings ?? {}) as CompanySettings) };
      const next: CompanySettings = { ...current };
      if (dto.defaultJobType !== undefined) {
        if (dto.defaultJobType === null) delete next.defaultJobType;
        else {
          const [type] = await tx.select({ enabled: jobTypes.enabled, restricted: jobTypes.restricted }).from(jobTypes).where(eq(jobTypes.code, dto.defaultJobType)).limit(1);
          if (!type || !type.enabled || type.restricted) throw ValidationFailedError.field('defaultJobType', 'This job type is not available. Choose an enabled job type.');
          next.defaultJobType = dto.defaultJobType;
        }
      }
      if (dto.coesRequiredDefault !== undefined) next.coesRequiredDefault = dto.coesRequiredDefault;
      if (dto.credentialExpiryWarningDays !== undefined) {
        if (dto.credentialExpiryWarningDays === null) delete next.credentialExpiryWarningDays;
        else next.credentialExpiryWarningDays = dto.credentialExpiryWarningDays;
      }
      if (dto.fieldShareTeamPhone !== undefined) next.fieldShareTeamPhone = dto.fieldShareTeamPhone;
      if (dto.businessHoursStart !== undefined || dto.businessHoursEnd !== undefined) {
        const start = dto.businessHoursStart ?? null;
        const end = dto.businessHoursEnd ?? null;
        if (start === null && end === null) delete next.businessHours;
        else if (start === null) throw ValidationFailedError.field('businessHoursStart', 'Enter the opening time.');
        else if (end === null) throw ValidationFailedError.field('businessHoursEnd', 'Enter the closing time.');
        else if (end <= start) throw ValidationFailedError.field('businessHoursEnd', 'The closing time must be later than the opening time.');
        else next.businessHours = { start, end };
      }
      const updated = await tx
        .update(companies)
        .set({ settings: next, updatedAt: new Date(), rowVersion: sql`${companies.rowVersion} + 1` })
        .where(and(eq(companies.id, actor.companyId), eq(companies.rowVersion, dto.rowVersion)))
        .returning({ id: companies.id });
      assertUpdated(updated);
      const pick = (s: CompanySettings) => ({
        defaultJobType: s.defaultJobType ?? null,
        coesRequiredDefault: s.coesRequiredDefault ?? false,
        credentialExpiryWarningDays: s.credentialExpiryWarningDays ?? null,
        fieldShareTeamPhone: s.fieldShareTeamPhone ?? false,
        businessHours: businessHoursOf(s),
      });
      await this.audit.recordChange(
        { action: 'company.defaults_updated', entityType: 'company', entityId: actor.companyId, module: 'settings', summary: 'Updated the company job defaults', referenceDisplay: before.code },
        pick(current),
        pick(next),
        tx,
      );
    });
    return this.settings();
  }

  // ------------------------------------------------------------------ branding

  async uploadLogo(rowVersion: number, file: UploadedLogo | undefined): Promise<CompanySettingsResponse> {
    const actor = this.actor();
    if (!file?.buffer?.length) throw ValidationFailedError.field('file', 'Choose a PNG or JPEG image.');
    if (file.size > LOGO_MAX_BYTES || file.buffer.length > LOGO_MAX_BYTES) throw ValidationFailedError.field('file', 'The logo must be 2 MB or smaller.');
    const kind = imageKind(file.buffer);
    if (!kind) throw ValidationFailedError.field('file', 'Choose a PNG or JPEG image.');
    const sha = sha256Hex(file.buffer);
    const key = StorageService.companyKey(actor.companyId, 'branding', `logo-${sha}.${kind === 'png' ? 'png' : 'jpg'}`);
    // Content-addressed: a retry stores the same object; the row update below commits atomically.
    await this.storage.put(key, file.buffer, { contentType: kind === 'png' ? 'image/png' : 'image/jpeg', metadata: { sha256: sha } });
    await this.db.tx(async (tx) => {
      const before = await this.company(tx, actor.companyId);
      if (before.rowVersion !== rowVersion) throw ConflictError.stale('company profile');
      const updated = await tx
        .update(companies)
        .set({ logoKey: key, logoSha256: sha, updatedAt: new Date(), rowVersion: sql`${companies.rowVersion} + 1` })
        .where(and(eq(companies.id, actor.companyId), eq(companies.rowVersion, rowVersion)))
        .returning({ id: companies.id });
      assertUpdated(updated);
      await this.audit.record(
        {
          action: 'company.logo_updated',
          entityType: 'company',
          entityId: actor.companyId,
          module: 'settings',
          summary: 'Replaced the company logo',
          referenceDisplay: before.code,
          before: { logoSha256: before.logoSha256 ?? null },
          after: { logoSha256: sha, fileName: file.originalname.slice(0, 200), sizeBytes: file.buffer.length },
        },
        tx,
      );
    });
    return this.settings();
  }

  async removeLogo(rowVersion: number): Promise<CompanySettingsResponse> {
    const actor = this.actor();
    await this.db.tx(async (tx) => {
      const before = await this.company(tx, actor.companyId);
      if (before.rowVersion !== rowVersion) throw ConflictError.stale('company profile');
      if (!before.logoKey) throw new ConflictError('NO_LOGO', 'There is no logo to remove.');
      const updated = await tx
        .update(companies)
        .set({ logoKey: null, logoSha256: null, updatedAt: new Date(), rowVersion: sql`${companies.rowVersion} + 1` })
        .where(and(eq(companies.id, actor.companyId), eq(companies.rowVersion, rowVersion)))
        .returning({ id: companies.id });
      assertUpdated(updated);
      // The stored object is kept: earlier PDF packs reference it and backups verify it by hash (T12).
      await this.audit.record(
        {
          action: 'company.logo_removed',
          entityType: 'company',
          entityId: actor.companyId,
          module: 'settings',
          summary: 'Removed the company logo',
          referenceDisplay: before.code,
          before: { logoSha256: before.logoSha256 ?? null },
          after: { logoSha256: null },
        },
        tx,
      );
    });
    return this.settings();
  }

  // ------------------------------------------------------------------ notification policies

  /**
   * Rules a company sees in C28 "Notifications": those the platform made company-configurable, plus
   * locked rules for company and field staff (shown locked, e.g. security alerts can't be turned off).
   */
  async notificationPolicies(): Promise<NotificationPolicyList> {
    const actor = this.actor();
    const items = await this.db.tx((tx) => this.loadPolicies(tx, actor.companyId));
    return {
      items,
      leadTimes: NOTIFICATION_LEAD_TIMES_MINUTES.map((m) => ({ value: String(m), label: LEAD_TIME_LABELS[m] ?? `${m} minutes before` })),
    };
  }

  private async loadPolicies(tx: Tx, companyId: string, eventKey?: string): Promise<NotificationPolicyItem[]> {
    const visible = or(
      eq(notificationRules.companyConfigurable, true),
      and(eq(notificationRules.locked, true), inArray(notificationRules.audience, ['company_staff', 'field_staff'])),
    );
    const rules = await tx
      .select()
      .from(notificationRules)
      .where(eventKey ? and(visible, eq(notificationRules.triggerKey, eventKey)) : visible)
      .orderBy(asc(notificationRules.category), asc(notificationRules.name));
    if (!rules.length) return [];
    const policies = await tx
      .select()
      .from(notificationPolicies)
      .where(and(eq(notificationPolicies.companyId, companyId), inArray(notificationPolicies.eventKey, rules.map((r) => r.triggerKey))));
    const byKey = new Map(policies.map((p) => [p.eventKey, p]));
    return rules.map((rule) => {
      const policy = byKey.get(rule.triggerKey);
      const locked = rule.locked || !rule.companyConfigurable;
      const supportsLeadTime = rule.timing === 'before_due';
      const ruleLead = supportsLeadTime && rule.timingHours ? rule.timingHours * 60 : null;
      const enabled = locked ? rule.enabled : (policy?.enabled ?? rule.enabled);
      const channels = (locked ? rule.channels : (policy?.channels ?? rule.channels)).filter((c) => rule.supportedChannels.includes(c));
      const leadRaw = supportsLeadTime ? (policy?.leadTimeMinutes ?? ruleLead) : null;
      const leadTimeMinutes = leadRaw;
      const leadTimeLabel = leadTimeMinutes !== null ? (LEAD_TIME_LABELS[leadTimeMinutes] ?? `${leadTimeMinutes} minutes before`) : null;
      return {
        eventKey: rule.triggerKey,
        label: rule.name,
        description: rule.description ?? null,
        category: rule.category,
        audience: rule.audience,
        enabled,
        channels,
        availableChannels: [...rule.supportedChannels],
        supportsLeadTime,
        leadTimeMinutes,
        leadTimeLabel,
        summary: !enabled ? 'Off' : supportsLeadTime && leadTimeLabel ? `${channelSummary(channels)} • ${leadTimeLabel}` : channelSummary(channels),
        locked,
        platformDisabled: !rule.enabled,
        customised: !!policy,
        rowVersion: policy?.rowVersion ?? null,
      };
    });
  }

  async updateNotificationPolicy(eventKey: string, dto: UpdateNotificationPolicyDto): Promise<NotificationPolicyItem> {
    const actor = this.actor();
    return this.db.tx(async (tx) => {
      const [current] = await this.loadPolicies(tx, actor.companyId, eventKey);
      if (!current) throw new NotFoundError('Notification policy', 'We can’t find this notification.');
      if (current.locked) throw new ConflictError('POLICY_LOCKED', 'This notification is set by the platform and can’t be changed. Security alerts can’t be turned off.');
      if (current.platformDisabled) throw new ConflictError('POLICY_DISABLED', 'The platform has turned this notification off for every company.');
      const channels = [...new Set(dto.channels)];
      const unsupported = channels.filter((c) => !current.availableChannels.includes(c));
      if (unsupported.length) throw ValidationFailedError.field('channels', `This notification can’t be sent by ${unsupported.map((c) => (c === 'sms' ? 'SMS' : c)).join(' or ')}.`);
      if (dto.enabled && !channels.length) throw ValidationFailedError.field('channels', 'Choose at least one channel, or turn the notification off.');
      let leadTimeMinutes: number | null = null;
      if (current.supportsLeadTime) {
        leadTimeMinutes = dto.leadTimeMinutes ?? current.leadTimeMinutes;
        if (leadTimeMinutes === null || !(NOTIFICATION_LEAD_TIMES_MINUTES as readonly number[]).includes(leadTimeMinutes)) {
          throw ValidationFailedError.field('leadTimeMinutes', 'Choose when the reminder is sent.');
        }
      } else if (dto.leadTimeMinutes !== undefined && dto.leadTimeMinutes !== null) {
        throw ValidationFailedError.field('leadTimeMinutes', 'This notification has no reminder time.');
      }
      const storedChannels = (channels.length ? channels : current.channels) as Array<(typeof MESSAGE_CHANNELS)[number]>;
      if (current.customised) {
        if (dto.rowVersion === undefined || dto.rowVersion === null || dto.rowVersion !== current.rowVersion) throw ConflictError.stale('notification setting');
        const updated = await tx
          .update(notificationPolicies)
          .set({ enabled: dto.enabled, channels: storedChannels, leadTimeMinutes, updatedBy: actor.userId, updatedAt: new Date(), rowVersion: sql`${notificationPolicies.rowVersion} + 1` })
          .where(and(eq(notificationPolicies.companyId, actor.companyId), eq(notificationPolicies.eventKey, eventKey), eq(notificationPolicies.rowVersion, dto.rowVersion)))
          .returning({ id: notificationPolicies.id });
        assertUpdated(updated);
      } else {
        if (dto.rowVersion !== undefined && dto.rowVersion !== null) throw ConflictError.stale('notification setting');
        const inserted = await tx
          .insert(notificationPolicies)
          .values({ companyId: actor.companyId, eventKey, enabled: dto.enabled, channels: storedChannels, leadTimeMinutes, locked: false, updatedBy: actor.userId })
          .onConflictDoNothing()
          .returning({ id: notificationPolicies.id });
        if (!inserted.length) throw ConflictError.stale('notification setting');
      }
      const [after] = await this.loadPolicies(tx, actor.companyId, eventKey);
      await this.audit.recordChange(
        {
          action: 'company.notification_policy_updated',
          entityType: 'notification_policy',
          entityId: null,
          module: 'settings',
          summary: `Updated the "${current.label}" notification: ${after.summary}`,
        },
        { eventKey, enabled: current.enabled, channels: current.channels, leadTimeMinutes: current.leadTimeMinutes },
        { eventKey, enabled: after.enabled, channels: after.channels, leadTimeMinutes: after.leadTimeMinutes },
        tx,
      );
      return after;
    });
  }

  // ------------------------------------------------------------------ integrations

  async integrationStatus(): Promise<IntegrationStatusList> {
    const actor = this.actor();
    const { rows, timezone } = await this.db.tx(async (tx) => {
      const company = await this.company(tx, actor.companyId);
      const result = rowsOf<{ kind: string; mode: string; status: string; health_status: string; last_check_at: Date | string | null }>(
        await tx.execute(sql`select kind, mode, status, health_status, last_check_at from company_integration_status()`),
      );
      return { rows: result, timezone: company.timezone && isValidTimeZone(company.timezone) ? company.timezone : DEFAULT_TIMEZONE };
    });
    const items = COMPANY_INTEGRATIONS.map((def) => {
      const behind = rows.filter((r) => (def.kinds as string[]).includes(r.kind));
      const status = rollupIntegration(behind.map((r) => ({ status: r.status, health: r.health_status })), def.kinds.length);
      const checks = behind.map((r) => (r.last_check_at ? new Date(r.last_check_at) : null)).filter((d): d is Date => !!d && !Number.isNaN(d.getTime()));
      const checkedAt = checks.length ? new Date(Math.max(...checks.map((d) => d.getTime()))) : null;
      return {
        key: def.key,
        label: def.label,
        icon: def.icon,
        status,
        sandbox: behind.some((r) => r.mode === 'sandbox' || r.mode === 'test'),
        message: INTEGRATION_MESSAGES[status] ?? null,
        checkedAt: iso(checkedAt),
      };
    });
    return { items, timezone };
  }
}

/** companies_trading_name_uq → a field error instead of the generic DUPLICATE. */
function tradingNameConflict(err: unknown): ConflictError | null {
  const pg = err as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const code = pg?.cause?.code ?? pg?.code;
  const constraint = pg?.cause?.constraint ?? pg?.constraint;
  if (code === '23505' && constraint === 'companies_trading_name_uq') {
    return new ConflictError('TRADING_NAME_IN_USE', 'Another company already uses this trading name. Choose a different name.', { field: 'tradingName' });
  }
  return null;
}


/** companies.settings.businessHours when both times are valid HH:MM and end > start (as crew-data reads it). */
function businessHoursOf(settings: CompanySettings): { start: string; end: string } | null {
  const h = settings.businessHours;
  const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!h || typeof h.start !== 'string' || typeof h.end !== 'string' || !hm.test(h.start) || !hm.test(h.end) || h.end <= h.start) return null;
  return { start: h.start, end: h.end };
}
