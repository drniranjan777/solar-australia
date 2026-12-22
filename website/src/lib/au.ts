const ABN_WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];

export const digitsOf = (value: string) => value.replace(/\D/g, '');

/** The published ABN check: subtract 1 from the first digit, weight, and divide by 89. */
export function isValidAbn(value: string): boolean {
  const digits = digitsOf(value);
  if (digits.length !== 11) return false;
  const sum = [...digits].reduce((total, d, i) => total + (Number(d) - (i === 0 ? 1 : 0)) * ABN_WEIGHTS[i]!, 0);
  return sum % 89 === 0;
}

/** "51824753556" → "51 824 753 556", also while typing. */
export function formatAbn(value: string): string {
  const d = digitsOf(value).slice(0, 11);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8, 11)].filter(Boolean).join(' ');
}

export function isAuMobile(value: string): boolean {
  return /^(?:\+?61|0)4\d{8}$/.test(value.replace(/[\s()-]/g, ''));
}

/** Mobile or landline with area code. */
export function isAuPhone(value: string): boolean {
  const v = value.replace(/[\s()-]/g, '');
  return isAuMobile(v) || /^(?:\+?61|0)[2378]\d{8}$/.test(v);
}

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
