import { registerDecorator, ValidationArguments, ValidationOptions } from 'class-validator';

/** Australian states and territories. */
export const AU_STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT'] as const;
export type AuState = (typeof AU_STATES)[number];

const ABN_WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];

/** ABN checksum (ATO algorithm): subtract 1 from the first digit, weight, sum, divisible by 89. */
export function isValidAbn(value: string): boolean {
  const digits = value.replace(/\s+/g, '');
  if (!/^\d{11}$/.test(digits)) return false;
  const nums = digits.split('').map(Number);
  nums[0] -= 1;
  return nums.reduce((sum, d, i) => sum + d * ABN_WEIGHTS[i], 0) % 89 === 0;
}

/** "51824753556" → "51 824 753 556" */
export function formatAbn(value: string): string {
  const d = value.replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : value;
}

export function isValidAuPostcode(value: string): boolean {
  return /^\d{4}$/.test(value) && Number(value) >= 200;
}

/** Normalises an Australian mobile to E.164 (+614XXXXXXXX), or returns null when it is not one. */
export function normaliseAuMobile(value: string): string | null {
  const compact = value.replace(/[\s()-]/g, '');
  if (/^04\d{8}$/.test(compact)) return `+61${compact.slice(1)}`;
  if (/^\+614\d{8}$/.test(compact)) return compact;
  if (/^614\d{8}$/.test(compact)) return `+${compact}`;
  return null;
}

/** "+61412345678" → "0412 345 678" */
export function formatAuMobile(e164: string): string {
  const m = /^\+61(4\d{2})(\d{3})(\d{3})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164;
}

/** Any Australian phone (mobile or landline incl. area code) to E.164, or null. */
export function normaliseAuPhone(value: string): string | null {
  const mobile = normaliseAuMobile(value);
  if (mobile) return mobile;
  const compact = value.replace(/[\s()-]/g, '');
  if (/^0[2378]\d{8}$/.test(compact)) return `+61${compact.slice(1)}`;
  if (/^\+61[2378]\d{8}$/.test(compact)) return compact;
  if (/^1[38]00\d{6}$/.test(compact) || /^13\d{4}$/.test(compact)) return compact;
  return null;
}

function decorator(name: string, test: (v: string) => boolean, message: string) {
  return (options?: ValidationOptions): PropertyDecorator =>
    (object, propertyName) =>
      registerDecorator({
        name,
        target: object.constructor,
        propertyName: propertyName as string,
        options: { message, ...options },
        validator: { validate: (value: unknown, _args: ValidationArguments) => typeof value === 'string' && test(value) },
      });
}

export const IsAbn = decorator('isAbn', isValidAbn, 'Enter a valid 11-digit ABN');
export const IsAuPostcode = decorator('isAuPostcode', isValidAuPostcode, 'Enter a valid 4-digit postcode');
export const IsAuMobile = decorator('isAuMobile', (v) => normaliseAuMobile(v) !== null, 'Enter an Australian mobile number, e.g. 0412 345 678');
export const IsAuPhone = decorator('isAuPhone', (v) => normaliseAuPhone(v) !== null, 'Enter an Australian phone number');
export const IsAuState = decorator('isAuState', (v) => (AU_STATES as readonly string[]).includes(v), `Choose a state or territory (${AU_STATES.join(', ')})`);
