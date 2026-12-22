import type { AuState } from '../../common/validation/au';

export interface BusinessAddress {
  addressLine: string;
  suburb: string;
  state: AuState;
  postcode: string;
}

/** Reads a one-line business address such as "12 Smith St, Richmond VIC 3121"; null when a part is missing. */
export function parseBusinessAddress(value: string): BusinessAddress | null {
  const m = /^(.*\S)\s*,\s*([^,]*[^,\s])\s*,?\s+(NSW|VIC|QLD|SA|WA|TAS|NT|ACT)\s*,?\s*(\d{4})$/i.exec(value.trim().replace(/\s+/g, ' '));
  if (!m || Number(m[4]) < 200) return null;
  return { addressLine: m[1].trim(), suburb: m[2].trim(), state: m[3].toUpperCase() as AuState, postcode: m[4] };
}
