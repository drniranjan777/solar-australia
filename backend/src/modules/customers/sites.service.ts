import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { BusinessRuleError, ConflictError, NotFoundError, ServiceUnavailableError, ValidationFailedError, type FieldErrors } from '../../common/errors/app-errors';
import { haversineMetres } from '../../common/utils/geo';
import { AU_STATES, isValidAuPostcode, type AuState } from '../../common/validation/au';
import { AuditService } from '../../core/audit/audit.service';
import { NotifierService } from '../../core/notifications/notifier.service';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { rowsOf } from '../../database/rows';
import { jobs, sitePinHistory, sites, type PostalAddress, type SiteGeocodeStatus, type SitePinSource } from '../../database/schema';
import { AccessLogService } from '../audit/access-log.service';
import type { ConfirmPinDto } from './dto/customers.dto';
import type { AddressDetails, AddressSuggestionList, PinConfirmed, PinHistory } from './dto/customers.response';
import { formatAddress, GEOCODING_PROVIDER, GeocoderUnavailable, type GeocodingProvider } from './geo/geocoding.provider';
import { readJobSettings } from './settings';

export type SiteRow = typeof sites.$inferSelect;

/** C04 bounds ("Place the pin in Australia"); matches sites_pin_bounds_ck. */
export const AU_BOUNDS = { minLat: -44, maxLat: -9, minLng: 112, maxLng: 160 } as const;

export function inAustralia(lat: number, lng: number): boolean {
  return lat >= AU_BOUNDS.minLat && lat <= AU_BOUNDS.maxLat && lng >= AU_BOUNDS.minLng && lng <= AU_BOUNDS.maxLng;
}

/** IANA zone of each state's capital (local capture and due times; sites_timezone_ck). */
const STATE_TIMEZONES: Record<AuState, string> = {
  NSW: 'Australia/Sydney', VIC: 'Australia/Melbourne', QLD: 'Australia/Brisbane', SA: 'Australia/Adelaide',
  WA: 'Australia/Perth', TAS: 'Australia/Hobart', NT: 'Australia/Darwin', ACT: 'Australia/Sydney',
};

/** Site address fields accepted from C04. */
export interface SiteAddressInput {
  unitType?: string | null;
  unitNumber?: string | null;
  streetNumber?: string | null;
  streetName?: string | null;
  streetType?: string | null;
  suburb?: string | null;
  state?: string | null;
  postcode?: string | null;
  placeId?: string | null;
  postalSameAsSite?: boolean;
  postalAddress?: PostalAddress | null;
  accessNotes?: string | null;
  /** Unconfirmed pin placement shown on the map (confirmed only through POST /sites/:id/pin). */
  pin?: { latitude: number; longitude: number; source: SitePinSource } | null;
}

const ADDRESS_KEYS = ['unitType', 'unitNumber', 'streetNumber', 'streetName', 'streetType', 'suburb', 'state', 'postcode'] as const;

const clean = (v: string | null | undefined) => {
  if (v === undefined || v === null) return null;
  const t = v.trim().replace(/\s+/g, ' ');
  return t.length ? t : null;
};

@Injectable()
export class SitesService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly accessLog: AccessLogService,
    private readonly notifier: NotifierService,
    @Inject(GEOCODING_PROVIDER) private readonly geocoder: GeocodingProvider,
  ) {}

  async load(tx: Tx, actor: Actor, siteId: string): Promise<SiteRow> {
    const [row] = await tx
      .select()
      .from(sites)
      .where(and(eq(sites.id, siteId), eq(sites.companyId, actor.companyId!)));
    if (!row) throw new NotFoundError('site', 'Site not found.');
    return row;
  }

  // ------------------------------------------------------------------ geocoding (C04)
  async suggestions(q: string, sessionToken?: string): Promise<AddressSuggestionList> {
    try {
      const result = await this.geocoder.suggest(q, sessionToken);
      if (!result.available) return { available: false, provider: null, reason: result.reason, message: result.message, suggestions: [] };
      return { available: true, provider: this.geocoder.name, reason: null, message: null, suggestions: result.suggestions };
    } catch (e) {
      if (e instanceof GeocoderUnavailable) {
        throw new ServiceUnavailableError('Address lookup is unavailable right now. Enter the address and place the pin yourself.', e.retryReference, 'GEOCODER_UNAVAILABLE');
      }
      throw e;
    }
  }

  async placeDetails(placeId: string, sessionToken?: string): Promise<AddressDetails> {
    let place;
    try {
      place = await this.geocoder.details(placeId, sessionToken);
    } catch (e) {
      if (e instanceof GeocoderUnavailable) {
        throw new ServiceUnavailableError('Address lookup is unavailable right now. Enter the address and place the pin yourself.', e.retryReference, 'GEOCODER_UNAVAILABLE');
      }
      throw e;
    }
    if (place === 'not_configured') throw new BusinessRuleError('GEOCODER_NOT_CONFIGURED', 'Address lookup isn’t set up for this environment. Enter the address manually.');
    if (!place) throw new NotFoundError('address', 'That address could not be found. Search again or enter it manually.');
    await this.db.tx((tx) =>
      this.accessLog.record(
        { subjectType: 'site', itemCount: 1, dataKinds: ['coordinates'], purpose: 'address_lookup', endpoint: 'GET /geo/address-details/:placeId' },
        tx,
      ),
    );
    return {
      unitType: place.unitType,
      unitNumber: place.unitNumber,
      streetNumber: place.streetNumber,
      streetName: place.streetName,
      streetType: place.streetType,
      suburb: place.suburb,
      state: place.state,
      postcode: place.postcode,
      formattedAddress: place.formattedAddress,
      latitude: place.latitude,
      longitude: place.longitude,
      provider: this.geocoder.name,
      reference: place.placeId,
      geocodeStatus: 'matched',
    };
  }

  // ------------------------------------------------------------------ site writes used by the job wizard (C04)
  /** Validates address formats (save-time rules of the §0.9 catalogue). */
  static validateAddress(input: SiteAddressInput, prefix = 'site.'): FieldErrors {
    const errors: FieldErrors = {};
    const err = (f: string, m: string) => (errors[`${prefix}${f}`] = [m]);
    const unitNumber = clean(input.unitNumber);
    if (unitNumber && unitNumber.length > 10) err('unitNumber', 'Use 10 characters or fewer.');
    const streetNumber = clean(input.streetNumber);
    if (streetNumber && !/^[0-9]{1,5}[A-Za-z]?(-[0-9]{1,5}[A-Za-z]?)?$/.test(streetNumber)) err('streetNumber', 'Enter a street number such as 18, 18A or 18-20.');
    const streetName = clean(input.streetName);
    if (streetName && streetName.length > 60) err('streetName', 'Use 60 characters or fewer.');
    const suburb = clean(input.suburb);
    if (suburb && suburb.length > 60) err('suburb', 'Use 60 characters or fewer.');
    const state = clean(input.state)?.toUpperCase();
    if (state && !(AU_STATES as readonly string[]).includes(state)) err('state', 'Choose a state or territory.');
    const postcode = clean(input.postcode);
    if (postcode && (!isValidAuPostcode(postcode) || !/^(0[2-9][0-9]{2}|[1-9][0-9]{3})$/.test(postcode))) err('postcode', 'Enter a valid 4-digit postcode.');
    const notes = clean(input.accessNotes);
    if (notes && notes.length > 1000) err('accessNotes', 'Keep this under 1,000 characters.');
    if (input.postalSameAsSite === false) {
      const p = input.postalAddress;
      if (!p || !clean(p.line1)) err('postalAddress.line1', 'Enter the postal address.');
      if (!p || !clean(p.suburb)) err('postalAddress.suburb', 'Enter the suburb.');
      if (!p || !(AU_STATES as readonly string[]).includes(p.state)) err('postalAddress.state', 'Choose a state or territory.');
      if (!p || !isValidAuPostcode(p.postcode ?? '')) err('postalAddress.postcode', 'Enter a valid 4-digit postcode.');
    }
    if (input.pin && !inAustralia(input.pin.latitude, input.pin.longitude)) err('pin', 'Place the pin in Australia.');
    return errors;
  }

  /**
   * Creates or updates the site of a draft or assigned job (C04 autosave). Address changes after a pin
   * confirmation flag the pin "Address changed" so it is confirmed again. Returns the stored site.
   */
  async saveForJob(tx: Tx, actor: Actor, customerId: string, existing: SiteRow | null, input: SiteAddressInput): Promise<{ site: SiteRow; addressChanged: boolean }> {
    const errors = SitesService.validateAddress(input);
    if (Object.keys(errors).length) throw new ValidationFailedError(errors);
    const has = (k: keyof SiteAddressInput) => Object.prototype.hasOwnProperty.call(input, k) && input[k] !== undefined;
    const next: Record<(typeof ADDRESS_KEYS)[number], string | null> = Object.fromEntries(
      ADDRESS_KEYS.map((k) => [k, has(k) ? clean(input[k] as string | null) : ((existing?.[k] as string | null | undefined) ?? null)]),
    ) as Record<(typeof ADDRESS_KEYS)[number], string | null>;
    if (next.state) next.state = next.state.toUpperCase();
    const addressChanged = !!existing && ADDRESS_KEYS.some((k) => (existing[k] ?? null) !== next[k]);
    const values: Partial<typeof sites.$inferInsert> = {
      ...next,
      state: (next.state as AuState | null) ?? null,
      formattedAddress: formatAddress({ ...next, state: (next.state as AuState | null) ?? null }) || null,
      timezone: next.state ? STATE_TIMEZONES[next.state as AuState] : (existing?.timezone ?? null),
      updatedBy: actor.userId,
    };
    if (has('accessNotes')) values.accessNotes = clean(input.accessNotes);
    if (has('postalSameAsSite') && input.postalSameAsSite !== undefined) {
      values.postalSameAsSite = input.postalSameAsSite;
      values.postalAddress = input.postalSameAsSite
        ? null
        : { line1: clean(input.postalAddress!.line1)!, line2: clean(input.postalAddress!.line2) ?? undefined, suburb: clean(input.postalAddress!.suburb)!, state: input.postalAddress!.state, postcode: clean(input.postalAddress!.postcode)! };
    }

    // Address lookup: the address point always comes from the provider, never from the client.
    let geocodeStatus: SiteGeocodeStatus | undefined;
    if (has('placeId')) {
      if (input.placeId) {
        let place: Awaited<ReturnType<GeocodingProvider['details']>> = null;
        try {
          place = await this.geocoder.details(input.placeId);
        } catch (e) {
          if (!(e instanceof GeocoderUnavailable)) throw e;
          geocodeStatus = 'unavailable';
        }
        if (place && place !== 'not_configured') {
          const matches = (place.suburb ?? '').toLowerCase() === (next.suburb ?? '').toLowerCase() && place.state === next.state && place.postcode === next.postcode;
          geocodeStatus = matches ? 'matched' : 'unmatched';
          values.addressLatitude = place.latitude;
          values.addressLongitude = place.longitude;
          values.geocodeProvider = this.geocoder.name;
          values.geocodeReference = place.placeId;
          values.geocodedAt = new Date();
        } else if (geocodeStatus !== 'unavailable') {
          geocodeStatus = place === 'not_configured' ? 'not_checked' : 'unmatched';
          if (geocodeStatus === 'unmatched') values.geocodedAt = new Date();
        }
      } else {
        geocodeStatus = 'not_checked';
        values.addressLatitude = null;
        values.addressLongitude = null;
        values.geocodeProvider = null;
        values.geocodeReference = null;
      }
      values.geocodeStatus = geocodeStatus;
    } else if (addressChanged) {
      // A typed change invalidates the earlier lookup.
      values.geocodeStatus = 'not_checked';
      values.addressLatitude = null;
      values.addressLongitude = null;
      values.geocodeProvider = null;
      values.geocodeReference = null;
    }

    // Unconfirmed placement (drag or click before "Confirm pin"); the confirmed version is unchanged.
    if (has('pin') && input.pin) {
      values.latitude = input.pin.latitude;
      values.longitude = input.pin.longitude;
      values.pinSource = input.pin.source;
    }
    if (existing && addressChanged && existing.pinVersion >= 1) {
      values.pinStatus = 'address_changed';
      values.addressChangedAt = new Date();
    }

    if (!existing) {
      const [row] = await tx
        .insert(sites)
        .values({ ...(values as typeof sites.$inferInsert), companyId: actor.companyId!, customerId, createdBy: actor.userId })
        .returning();
      await this.audit.record({ action: 'site.created', entityType: 'site', entityId: row!.id, summary: `Added site ${row!.formattedAddress ?? ''}`.trim(), module: 'jobs' }, tx);
      return { site: row!, addressChanged: false };
    }
    const [row] = await tx
      .update(sites)
      .set({ ...values, updatedAt: new Date(), rowVersion: sql`${sites.rowVersion} + 1` })
      .where(eq(sites.id, existing.id))
      .returning();
    if (addressChanged) {
      await this.audit.record(
        {
          action: 'site.address_changed',
          entityType: 'site',
          entityId: existing.id,
          summary: `Changed site address to ${row!.formattedAddress ?? ''}`.trim(),
          before: { formattedAddress: existing.formattedAddress },
          after: { formattedAddress: row!.formattedAddress },
          module: 'jobs',
        },
        tx,
      );
    }
    return { site: row!, addressChanged };
  }

  /**
   * True when saving `input` over `existing` would change the stored site (address, lookup, unconfirmed pin,
   * access note or postal address). Used to decide copy-on-write for sites shared with other live jobs.
   */
  static wouldChange(existing: SiteRow, input: SiteAddressInput): boolean {
    const has = (k: keyof SiteAddressInput) => Object.prototype.hasOwnProperty.call(input, k) && input[k] !== undefined;
    for (const k of ADDRESS_KEYS) {
      if (!has(k)) continue;
      let v = clean(input[k] as string | null);
      if (k === 'state' && v) v = v.toUpperCase();
      if ((existing[k] ?? null) !== v) return true;
    }
    if (has('placeId') && (input.placeId ?? null) !== (existing.geocodeReference ?? null)) return true;
    if (has('pin') && input.pin && (input.pin.latitude !== existing.latitude || input.pin.longitude !== existing.longitude || input.pin.source !== existing.pinSource)) return true;
    if (has('accessNotes') && clean(input.accessNotes) !== (existing.accessNotes ?? null)) return true;
    if (has('postalSameAsSite') && input.postalSameAsSite !== existing.postalSameAsSite) return true;
    if (input.postalSameAsSite === false && input.postalAddress) {
      const norm = (a: PostalAddress | null | undefined) =>
        a ? JSON.stringify([clean(a.line1), clean(a.line2 ?? null), clean(a.suburb), a.state, clean(a.postcode)]) : null;
      if (norm(input.postalAddress) !== norm(existing.postalAddress)) return true;
    }
    return false;
  }

  /** The stored address, access note and postal details of a site as C04 input (copy-on-write base). */
  static inputOf(site: SiteRow): SiteAddressInput {
    return {
      ...Object.fromEntries(ADDRESS_KEYS.map((k) => [k, site[k] ?? null])),
      accessNotes: site.accessNotes,
      postalSameAsSite: site.postalSameAsSite,
      postalAddress: site.postalSameAsSite ? null : site.postalAddress,
    } as SiteAddressInput;
  }

  // ------------------------------------------------------------------ pin confirmation (C04 "Confirm pin")
  async confirmPin(actor: Actor, siteId: string, dto: ConfirmPinDto): Promise<PinConfirmed> {
    if (!inAustralia(dto.latitude, dto.longitude)) throw ValidationFailedError.field('latitude', 'Place the pin in Australia.');
    return this.db.tx(async (tx) => {
      const site = await this.load(tx, actor, siteId);
      if (site.pinVersion !== dto.expectedPinVersion) throw new ConflictError('STALE_VERSION', 'Someone else confirmed this pin. Reload to see the latest version.');
      const assigned = rowsOf<{ id: string; job_number: string }>(
        await tx.execute(sql`select id, job_number from jobs where site_id = ${siteId} and status not in ('draft', 'cancelled') order by created_at desc`),
      );
      const afterAssignment = assigned.length > 0 && site.pinVersion >= 1;
      const reason = dto.reason?.trim() || null;
      if (afterAssignment && !reason) throw ValidationFailedError.field('reason', 'Explain why the pin is moving after assignment.');
      const settings = await readJobSettings(tx);
      const distance =
        site.addressLatitude !== null && site.addressLongitude !== null
          ? Math.round(haversineMetres({ lat: site.addressLatitude, lng: site.addressLongitude }, { lat: dto.latitude, lng: dto.longitude }) * 100) / 100
          : null;
      const warning =
        distance !== null && distance > settings.pinAddressWarningMetres
          ? `The pin is ${Math.round(distance)} m from the address. Check that it marks the installation.`
          : null;
      const versionNo = site.pinVersion + 1;
      const [history] = await tx
        .insert(sitePinHistory)
        .values({
          companyId: actor.companyId!,
          siteId,
          versionNo,
          latitude: dto.latitude,
          longitude: dto.longitude,
          source: dto.source,
          distanceFromAddressM: distance === null ? null : distance.toFixed(2),
          jobId: assigned[0]?.id ?? null,
          afterAssignment,
          reason,
          changedBy: actor.userId,
          changedByMembershipId: actor.membershipId ?? null,
        })
        .returning();
      const now = new Date();
      const updated = await tx
        .update(sites)
        .set({
          latitude: dto.latitude,
          longitude: dto.longitude,
          pinVersion: versionNo,
          currentPinHistoryId: history!.id,
          pinStatus: 'confirmed',
          pinSource: dto.source,
          pinConfirmedBy: actor.userId,
          pinConfirmedAt: now,
          addressChangedAt: null,
          updatedBy: actor.userId,
          updatedAt: now,
          rowVersion: sql`${sites.rowVersion} + 1`,
        })
        .where(and(eq(sites.id, siteId), eq(sites.pinVersion, site.pinVersion)))
        .returning({ id: sites.id });
      if (!updated.length) throw new ConflictError('STALE_VERSION', 'Someone else confirmed this pin. Reload to see the latest version.');

      if (assigned.length) {
        // The offline job package carries the pin (BRD p8): bump its version so devices refresh.
        await tx
          .update(jobs)
          .set({ packageVersion: sql`${jobs.packageVersion} + 1`, packageUpdatedAt: now })
          .where(sql`${jobs.siteId} = ${siteId} and ${jobs.status} not in ('draft', 'cancelled')`);
      }
      if (afterAssignment) {
        for (const job of assigned) {
          const team = rowsOf<{ user_id: string }>(await tx.execute(sql`select distinct user_id from job_team where job_id = ${job.id} and status <> 'removed'`));
          if (team.length) {
            await this.notifier.notify(
              {
                userIds: team.map((t) => t.user_id),
                type: 'job.site_pin_changed',
                title: `Site pin moved on ${job.job_number}`,
                body: `The site pin is now version ${versionNo}. Check the map before you travel.`,
                severity: 'warning',
                link: `/jobs/${job.id}`,
                entityType: 'job',
                entityId: job.id,
                jobId: job.id,
              },
              tx,
            );
          }
        }
      }
      await this.audit.record(
        {
          action: 'site.pin_confirmed',
          entityType: 'site',
          entityId: siteId,
          jobId: assigned[0]?.id ?? null,
          summary: `Confirmed site pin v${versionNo}${distance !== null ? ` (${Math.round(distance)} m from the address)` : ''}`,
          before: site.pinVersion ? { pinVersion: site.pinVersion } : null,
          after: { pinVersion: versionNo, source: dto.source, afterAssignment },
          reason,
          module: 'jobs',
        },
        tx,
      );
      await this.accessLog.record(
        { subjectType: 'site', subjectId: siteId, dataKinds: distance !== null ? ['coordinates', 'distance'] : ['coordinates'], purpose: 'site_pin_confirmation', jobId: assigned[0]?.id ?? null, endpoint: 'POST /sites/:siteId/pin' },
        tx,
      );
      return {
        siteId,
        pinVersion: versionNo,
        pinStatus: 'confirmed',
        pinSource: dto.source,
        latitude: dto.latitude,
        longitude: dto.longitude,
        pinConfirmedAt: now.toISOString(),
        pinConfirmedBy: { id: actor.userId, name: actor.name },
        distanceFromAddressM: distance,
        warning,
        afterAssignment,
      };
    });
  }

  async pinHistory(actor: Actor, siteId: string): Promise<PinHistory> {
    return this.db.tx(async (tx) => {
      const site = await this.load(tx, actor, siteId);
      const rows = rowsOf<{
        id: string; version_no: number; latitude: number; longitude: number; source: string; reason: string | null; distance: string | null;
        after_assignment: boolean; changed_by: string | null; changed_by_name: string | null; created_at: string | Date;
      }>(
        await tx.execute(sql`
          select h.id, h.version_no, h.latitude, h.longitude, h.source, h.reason, h.distance_from_address_m::text as distance, h.after_assignment,
            h.changed_by, nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') as changed_by_name, h.created_at
          from site_pin_history h left join users u on u.id = h.changed_by
          where h.site_id = ${siteId}
          order by h.version_no desc`),
      );
      await this.accessLog.record(
        { subjectType: 'site_pin_history', subjectId: rows.length === 1 ? rows[0]!.id : null, itemCount: rows.length, dataKinds: ['coordinates', 'distance'], purpose: 'site_pin_history', endpoint: 'GET /sites/:siteId/pin-history' },
        tx,
      );
      return {
        siteId,
        pinStatus: site.pinStatus,
        items: rows.map((r) => ({
          id: r.id,
          versionNo: r.version_no,
          latitude: Number(r.latitude),
          longitude: Number(r.longitude),
          source: r.source,
          reason: r.reason,
          distanceFromAddressM: r.distance === null ? null : Number(r.distance),
          afterAssignment: r.after_assignment,
          changedBy: r.changed_by ? { id: r.changed_by, name: r.changed_by_name ?? 'Former member' } : null,
          createdAt: new Date(r.created_at).toISOString(),
        })),
      };
    });
  }

  /** Latest pin versions of a site, newest first (used by the job overview). */
  async latestPin(tx: Tx, siteId: string) {
    const [row] = await tx.select().from(sitePinHistory).where(eq(sitePinHistory.siteId, siteId)).orderBy(desc(sitePinHistory.versionNo)).limit(1);
    return row ?? null;
  }
}
