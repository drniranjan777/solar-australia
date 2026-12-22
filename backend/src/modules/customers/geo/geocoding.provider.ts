/*
 * Address lookup behind C04 (BRD p7 step 2, p14 "manual entry and manual pin when the lookup fails").
 * Providers are chosen by the GEOCODER environment variable:
 *   - nominatim: OpenStreetMap Nominatim at NOMINATIM_URL (countrycodes=au).
 *   - mock (development and tests): DatasetGeocoder answers only from the JSON file named by
 *     GEOCODER_DATASET. It never invents an address or a coordinate; with no file configured the
 *     lookup reports "not configured" and the screen offers manual entry and a manual pin.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { AU_STATES, type AuState } from '../../../common/validation/au';

export interface AddressParts {
  unitType: string | null;
  unitNumber: string | null;
  streetNumber: string | null;
  streetName: string | null;
  streetType: string | null;
  suburb: string | null;
  state: AuState | null;
  postcode: string | null;
}

export interface GeoSuggestion {
  placeId: string;
  label: string;
}

export interface GeoPlace extends AddressParts {
  placeId: string;
  formattedAddress: string;
  latitude: number;
  longitude: number;
}

export type SuggestResult = { available: true; suggestions: GeoSuggestion[] } | { available: false; reason: 'not_configured'; message: string };

export interface GeocodingProvider {
  readonly name: string;
  suggest(q: string, sessionToken?: string): Promise<SuggestResult>;
  /** The place, null when the provider does not know it; throws GeocoderUnavailable on an outage. */
  details(placeId: string, sessionToken?: string): Promise<GeoPlace | null | 'not_configured'>;
}

export class GeocoderUnavailable extends Error {
  readonly retryReference = `GEO-${randomUUID().slice(0, 8).toUpperCase()}`;
}

const NOT_CONFIGURED_MESSAGE = 'Address lookup isn’t set up for this environment. Enter the address and place the pin on the map yourself.';

const STREET_TYPES: Record<string, string> = {
  road: 'Road', rd: 'Road', street: 'Street', st: 'Street', avenue: 'Avenue', ave: 'Avenue', av: 'Avenue', court: 'Court', ct: 'Court',
  drive: 'Drive', dr: 'Drive', place: 'Place', pl: 'Place', crescent: 'Crescent', cres: 'Crescent', lane: 'Lane', ln: 'Lane',
  parade: 'Parade', pde: 'Parade', highway: 'Highway', hwy: 'Highway', terrace: 'Terrace', tce: 'Terrace', way: 'Way', close: 'Close',
  circuit: 'Circuit', cct: 'Circuit', boulevard: 'Boulevard', bvd: 'Boulevard', grove: 'Grove', gr: 'Grove', square: 'Square', sq: 'Square',
};

/** Splits "Linden Road" into street name and a recognised street type. */
export function splitStreet(road: string | null | undefined): { streetName: string | null; streetType: string | null } {
  const value = (road ?? '').trim();
  if (!value) return { streetName: null, streetType: null };
  const parts = value.split(/\s+/);
  const last = parts[parts.length - 1]!.toLowerCase().replace(/\.$/, '');
  if (parts.length > 1 && STREET_TYPES[last]) return { streetName: parts.slice(0, -1).join(' '), streetType: STREET_TYPES[last]! };
  return { streetName: value, streetType: null };
}

const STATE_NAMES: Record<string, AuState> = {
  'new south wales': 'NSW', victoria: 'VIC', queensland: 'QLD', 'south australia': 'SA', 'western australia': 'WA',
  tasmania: 'TAS', 'northern territory': 'NT', 'australian capital territory': 'ACT',
};

export function toAuState(value: string | null | undefined): AuState | null {
  if (!value) return null;
  const upper = value.trim().toUpperCase();
  if ((AU_STATES as readonly string[]).includes(upper)) return upper as AuState;
  return STATE_NAMES[value.trim().toLowerCase()] ?? null;
}

export function formatAddress(p: AddressParts): string {
  const unit = p.unitNumber ? `${p.unitType ? `${p.unitType} ` : ''}${p.unitNumber}/` : '';
  const street = [`${unit}${p.streetNumber ?? ''}`.trim(), p.streetName, p.streetType].filter(Boolean).join(' ');
  const locality = [p.suburb, p.state, p.postcode].filter(Boolean).join(' ');
  return [street, locality].filter(Boolean).join(', ');
}

// ------------------------------------------------------------------ dataset (development)
interface DatasetEntry extends Partial<AddressParts> {
  id: string;
  latitude: number;
  longitude: number;
}

/** Reads a configured JSON array of known addresses; answers only from it. */
export class DatasetGeocoder implements GeocodingProvider {
  readonly name = 'dataset';
  private entries: GeoPlace[] | null = null;

  constructor(private readonly path: string | undefined) {}

  private load(): GeoPlace[] | null {
    if (!this.path) return null;
    if (this.entries) return this.entries;
    const raw = JSON.parse(readFileSync(this.path, 'utf8')) as DatasetEntry[];
    if (!Array.isArray(raw)) throw new Error(`GEOCODER_DATASET ${this.path} must contain a JSON array`);
    this.entries = raw
      .filter((e) => e && typeof e.id === 'string' && Number.isFinite(e.latitude) && Number.isFinite(e.longitude))
      .map((e) => {
        const parts: AddressParts = {
          unitType: e.unitType ?? null,
          unitNumber: e.unitNumber ?? null,
          streetNumber: e.streetNumber ?? null,
          streetName: e.streetName ?? null,
          streetType: e.streetType ?? null,
          suburb: e.suburb ?? null,
          state: toAuState(e.state ?? null),
          postcode: e.postcode ?? null,
        };
        return { ...parts, placeId: `ds:${e.id}`, formattedAddress: formatAddress(parts), latitude: e.latitude, longitude: e.longitude };
      });
    return this.entries;
  }

  async suggest(q: string): Promise<SuggestResult> {
    const entries = this.load();
    if (!entries) return { available: false, reason: 'not_configured', message: NOT_CONFIGURED_MESSAGE };
    const words = q.toLowerCase().replace(/[,]/g, ' ').split(/\s+/).filter(Boolean);
    const suggestions = entries
      .filter((e) => {
        const label = e.formattedAddress.toLowerCase();
        return words.every((w) => label.includes(w));
      })
      .slice(0, 8)
      .map((e) => ({ placeId: e.placeId, label: e.formattedAddress }));
    return { available: true, suggestions };
  }

  async details(placeId: string): Promise<GeoPlace | null | 'not_configured'> {
    const entries = this.load();
    if (!entries) return 'not_configured';
    return entries.find((e) => e.placeId === placeId) ?? null;
  }
}

// ------------------------------------------------------------------ Nominatim
interface NominatimResult {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
}

const OSM_PREFIX: Record<string, string> = { node: 'N', way: 'W', relation: 'R' };

export class NominatimGeocoder implements GeocodingProvider {
  readonly name = 'nominatim';

  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 5000,
  ) {}

  private async get(path: string, params: Record<string, string>): Promise<NominatimResult[]> {
    const url = new URL(path, this.baseUrl.endsWith('/') ? this.baseUrl : `${this.baseUrl}/`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, { signal: controller.signal, headers: { 'User-Agent': 'solara-stc-platform', Accept: 'application/json' } });
      if (!res.ok) throw new GeocoderUnavailable(`Nominatim responded ${res.status}`);
      const body = (await res.json()) as unknown;
      return Array.isArray(body) ? (body as NominatimResult[]) : [];
    } catch (e) {
      if (e instanceof GeocoderUnavailable) throw e;
      throw new GeocoderUnavailable((e as Error).message);
    } finally {
      clearTimeout(timer);
    }
  }

  private toPlace(r: NominatimResult): GeoPlace | null {
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    const prefix = OSM_PREFIX[r.osm_type ?? ''];
    if (!prefix || !r.osm_id || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const a = r.address ?? {};
    const { streetName, streetType } = splitStreet(a.road);
    const parts: AddressParts = {
      unitType: null,
      unitNumber: null,
      streetNumber: a.house_number ?? null,
      streetName,
      streetType,
      suburb: a.suburb ?? a.town ?? a.city_district ?? a.village ?? a.city ?? null,
      state: toAuState(a.state ?? null),
      postcode: a.postcode ?? null,
    };
    return { ...parts, placeId: `${prefix}${r.osm_id}`, formattedAddress: formatAddress(parts) || (r.display_name ?? ''), latitude: lat, longitude: lng };
  }

  async suggest(q: string): Promise<SuggestResult> {
    const rows = await this.get('search', { q, countrycodes: 'au', limit: '8' });
    const suggestions = rows.map((r) => this.toPlace(r)).filter((p): p is GeoPlace => !!p).map((p) => ({ placeId: p.placeId, label: p.formattedAddress }));
    return { available: true, suggestions };
  }

  async details(placeId: string): Promise<GeoPlace | null> {
    if (!/^[NWR]\d{1,15}$/.test(placeId)) return null;
    const rows = await this.get('lookup', { osm_ids: placeId });
    const place = rows.map((r) => this.toPlace(r)).find((p) => p?.placeId === placeId);
    return place ?? null;
  }
}

export const GEOCODING_PROVIDER = Symbol('GEOCODING_PROVIDER');
