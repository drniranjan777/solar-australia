import { Injectable, Logger } from '@nestjs/common';
import { config } from '../../config/env';
import type { AbnLookupResponse } from './dto/website.response';

/** Reads the ABN Lookup JSONP body `callback({...})`. */
export function parseAbrBody(body: string): Record<string, unknown> | null {
  const start = body.indexOf('(');
  const end = body.lastIndexOf(')');
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(body.slice(start + 1, end));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const EMPTY = { legalName: null, businessNames: [], gstRegistered: null, state: null, postcode: null };

/**
 * ABN Lookup (Australian Business Register JSON service). Without ABR_GUID, or when the register cannot be
 * reached, the answer is `unavailable`: the applicant types the names and nothing is shown as verified.
 */
@Injectable()
export class AbnLookupService {
  private readonly logger = new Logger(AbnLookupService.name);

  get configured(): boolean {
    return !!config().ABR_GUID?.trim();
  }

  async lookup(abn: string): Promise<AbnLookupResponse> {
    const cfg = config();
    const guid = cfg.ABR_GUID?.trim();
    if (!guid) return { abn, status: 'unavailable', ...EMPTY };
    try {
      const url = new URL('/json/AbnDetails.aspx', cfg.ABR_API_BASE_URL);
      url.search = new URLSearchParams({ abn, callback: 'callback', guid }).toString();
      const res = await fetch(url, { signal: AbortSignal.timeout(cfg.PROVIDER_TIMEOUT_MS) });
      const data = res.ok ? parseAbrBody(await res.text()) : null;
      if (!data) throw new Error(`Unexpected answer (HTTP ${res.status})`);
      const text = (key: string) => (typeof data[key] === 'string' && (data[key] as string).trim() ? (data[key] as string).trim() : null);
      const status = text('AbnStatus');
      if (!status) {
        // The service reports "not found" and an unregistered GUID in the same field; only the first is about the ABN.
        const message = text('Message') ?? '';
        if (/guid|not recognised as a registered/i.test(message)) throw new Error('The ABR GUID was refused');
        return { abn, status: 'not_found', ...EMPTY };
      }
      return {
        abn,
        status: status.toLowerCase() === 'active' ? 'active' : 'cancelled',
        legalName: text('EntityName'),
        businessNames: Array.isArray(data.BusinessName) ? data.BusinessName.filter((n): n is string => typeof n === 'string' && !!n.trim()).slice(0, 10) : [],
        gstRegistered: text('Gst') !== null,
        state: text('AddressState'),
        postcode: text('AddressPostcode'),
      };
    } catch (err) {
      this.logger.warn(`ABN lookup failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      return { abn, status: 'unavailable', ...EMPTY };
    }
  }
}
