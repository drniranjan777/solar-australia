import { addIsoDays, addIsoMonths, daysBetween, displayStatusOf } from './company-status';
import { splitFullName } from './company-lifecycle.service';

describe('displayStatusOf (S03 display status, first match wins)', () => {
  const today = '2026-12-19';
  const expiring = 7;

  it.each([
    [{ status: 'archived', endsOn: '2020-01-01' }, 'archived'],
    [{ status: 'suspended', endsOn: '2020-01-01' }, 'suspended'],
    [{ status: 'expired', endsOn: '2027-06-30' }, 'expired'],
    [{ status: 'active', endsOn: '2026-12-18' }, 'expired'],
    [{ status: 'invited', endsOn: '2026-12-18' }, 'expired'],
    [{ status: 'invited', endsOn: '2027-06-30' }, 'invited'],
    [{ status: 'active', endsOn: '2026-12-26' }, 'expiring'],
    [{ status: 'active', endsOn: '2026-12-19' }, 'expiring'],
    [{ status: 'active', endsOn: '2026-12-27' }, 'active'],
    [{ status: 'active', endsOn: null }, 'active'],
  ] as const)('%o → %s', (company, expected) => {
    expect(displayStatusOf(company, today, expiring)).toBe(expected);
  });
});

describe('date helpers', () => {
  it('counts days and adds days or months', () => {
    expect(daysBetween('2026-12-19', '2026-12-26')).toBe(7);
    expect(daysBetween('2026-12-19', '2026-12-18')).toBe(-1);
    expect(addIsoDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addIsoMonths('2026-12-19', 12)).toBe('2027-12-19');
    expect(addIsoMonths('2027-01-31', 1)).toBe('2027-02-28');
  });
});

describe('splitFullName', () => {
  it('needs a first and last name', () => {
    expect(splitFullName('Marcus Lee')).toEqual({ firstName: 'Marcus', lastName: 'Lee' });
    expect(splitFullName(' Mary Jane  Watson ')).toEqual({ firstName: 'Mary Jane', lastName: 'Watson' });
    expect(splitFullName('Cher')).toBeNull();
  });
});
