import { SETTING_CATEGORIES, SETTING_VALUE_TYPES } from '../../schema/platform';
import { PLATFORM_SETTING_INDEX, PLATFORM_SETTINGS, settingDefault } from './platform-settings';

/** Mirrors platform_settings_key_ck and platform_settings_type_ck so a bad entry fails before migration. */
const KEY = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;
const matchesType = (type: string, value: unknown): boolean => {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return typeof value === 'number';
    case 'boolean':
      return typeof value === 'boolean';
    case 'string_array':
      return Array.isArray(value) && value.every((v) => typeof v === 'string');
    case 'integer_array':
      return Array.isArray(value) && value.every((v) => Number.isInteger(v));
    default:
      return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
};

describe('platform settings registry', () => {
  it('has unique, well-formed keys', () => {
    const keys = PLATFORM_SETTINGS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(KEY);
    expect(PLATFORM_SETTING_INDEX.size).toBe(keys.length);
  });

  it.each(PLATFORM_SETTINGS.map((d) => [d.key, d] as const))('%s has a default of its declared type and category', (_key, d) => {
    expect(SETTING_VALUE_TYPES).toContain(d.valueType);
    expect(SETTING_CATEGORIES).toContain(d.category);
    expect(d.description.trim().length).toBeGreaterThan(10);
    if (d.default === null) expect(d.nullable).toBe(true);
    else expect(matchesType(d.valueType, d.default)).toBe(true);
    if (typeof d.default === 'number') {
      if (d.min !== undefined) expect(d.default).toBeGreaterThanOrEqual(d.min);
      if (d.max !== undefined) expect(d.default).toBeLessThanOrEqual(d.max);
    }
    if (d.allowed && d.default !== null) expect(d.allowed).toContain(d.default as string | number);
  });

  it('returns registry defaults and rejects unknown keys', () => {
    expect(settingDefault<number>('security.sessionIdleMinutes')).toBe(30);
    expect(() => settingDefault('nope.unknown' as never)).toThrow(/Unknown platform setting/);
  });
});
