import { ValidationFailedError } from '../../common/errors/app-errors';
import { buildAttention, compactDue, type AttentionRow } from './attention';
import { seriesOf, topCategory } from './dashboard.service';
import type { DashboardRange } from './dto/dashboard.response';
import { cityOf, datesOf, rangeTooLongMessage, resolveRange, todayIn } from './report-range';

const row = (o: Partial<AttentionRow>): AttentionRow => ({
  source: 'missing_unit',
  source_id: 's1',
  sub_kind: null,
  job_id: 'j1',
  job_number: 'SL-1',
  since: '2026-11-01T00:00:00Z',
  label: null,
  done: null,
  required: null,
  distance_m: null,
  asset_id: null,
  due_at: null,
  ...o,
});

describe('report range', () => {
  it('defaults to month to date', () => {
    expect(resolveRange(undefined, undefined, '2026-12-17', 366)).toEqual({ from: '2026-12-01', to: '2026-12-17', defaulted: true });
  });

  it('runs a lone from to today and a lone to from the first of its month', () => {
    expect(resolveRange('2026-11-20', undefined, '2026-12-17', 366)).toMatchObject({ from: '2026-11-20', to: '2026-12-17', defaulted: false });
    expect(resolveRange(undefined, '2026-10-12', '2026-12-17', 366)).toMatchObject({ from: '2026-10-01', to: '2026-10-12' });
  });

  it('rejects impossible dates, reversed ranges and ranges over the maximum', () => {
    expect(() => resolveRange('2026-02-30', undefined, '2026-12-17', 366)).toThrow(ValidationFailedError);
    expect(() => resolveRange('2026-12-10', '2026-12-01', '2026-12-17', 366)).toThrow('End date must be on or after the start date.');
    expect(() => resolveRange('2025-01-01', '2026-12-17', '2026-12-17', 366)).toThrow('Choose a range of up to 12 months.');
    expect(resolveRange('2025-12-17', '2026-12-17', '2026-12-17', 366).from).toBe('2025-12-17');
  });

  it('words a non-yearly maximum in days', () => {
    expect(rangeTooLongMessage(90)).toBe('Choose a range of up to 90 days.');
    expect(rangeTooLongMessage(1)).toBe('Choose a range of up to 1 day.');
  });

  it('lists every date inclusively across month ends', () => {
    expect(datesOf({ from: '2026-11-29', to: '2026-12-02' })).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });

  it('reads today in the company zone and falls back to the default zone', () => {
    const at = new Date('2026-12-16T14:30:00Z');
    expect(todayIn('Australia/Melbourne', at)).toEqual({ today: '2026-12-17', timeZone: 'Australia/Melbourne' });
    expect(todayIn('Australia/Perth', at).today).toBe('2026-12-16');
    expect(todayIn('Not/AZone', at).timeZone).toBe('Australia/Melbourne');
    expect(cityOf('Australia/Melbourne')).toBe('Melbourne');
    expect(cityOf('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
  });
});

describe('jobs created series', () => {
  const range = { from: '2026-12-01', to: '2026-12-04', timeZone: 'Australia/Melbourne', today: '2026-12-04', defaulted: false, maxDays: 366 } as DashboardRange;

  it('fills zero days and picks the earliest highest day', () => {
    const s = seriesOf(range, [
      { d: '2026-12-02', n: 3 },
      { d: '2026-12-04', n: 3 },
    ]);
    expect(s.points.map((p) => p.count)).toEqual([0, 3, 0, 3]);
    expect(s.total).toBe(6);
    expect(s.peak).toEqual({ date: '2026-12-02', count: 3 });
  });

  it('has no peak without jobs', () => {
    expect(seriesOf(range, []).peak).toBeNull();
  });
});

describe('action needed category', () => {
  it('picks the largest category with ties in the C01 order', () => {
    expect(topCategory({ missing_serials: 1, location_flags: 2 })).toEqual({ kind: 'location_flags', count: 2 });
    expect(topCategory({ document_requests: 2, missing_serials: 2 })).toEqual({ kind: 'missing_serials', count: 2 });
    expect(topCategory({})).toBeNull();
  });
});

describe('needs attention', () => {
  it('writes the compact due time in the company zone', () => {
    expect(compactDue(new Date('2026-12-17T04:00:00Z'), 'Australia/Melbourne')).toBe('17 Dec • 15:00');
    expect(compactDue(new Date('2026-12-17T04:00:00Z'), 'Australia/Perth')).toBe('17 Dec • 12:00');
  });

  it('orders red before amber, oldest first', () => {
    const items = buildAttention(
      [
        row({ source: 'signature_expired', source_id: 'a', since: '2026-10-01T00:00:00Z' }),
        row({ source: 'location', source_id: 'b', since: '2026-11-05T00:00:00Z', distance_m: '112.4', asset_id: 'asset-1' }),
        row({ source: 'missing_unit', source_id: 'c', since: '2026-11-02T00:00:00Z', done: 5, required: 6, label: 'Panel serials' }),
        row({ source: 'document', source_id: 'd', since: '2026-09-01T00:00:00Z', sub_kind: 'review' }),
      ],
      'Australia/Melbourne',
    );
    expect(items.map((i) => i.key)).toEqual(['missing_unit:c', 'location:b', 'document:d', 'signature_expired:a']);
    expect(items[0]).toMatchObject({ title: 'SL-1 • Panel serials', detail: '5 of 6 recorded', pill: { label: 'Missing', tone: 'r' } });
    expect(items[1]).toMatchObject({ detail: '112 m from confirmed site', targetRoute: '/jobs/j1/photos/asset-1' });
    expect(items[2]).toMatchObject({ detail: 'Uploaded, waiting for review', pill: { label: 'Waiting', tone: 'y' }, targetRoute: '/jobs/j1/documents' });
  });

  it('describes duplicates and overdue tasks', () => {
    const [dup, overdue] = buildAttention(
      [
        row({ source: 'missing_unit', source_id: 'x', sub_kind: 'duplicate_serial' }),
        row({ source: 'overdue_task', source_id: 'y', label: 'Inverter photo', due_at: '2026-12-17T04:00:00Z', since: '2026-12-17T04:00:00Z' }),
      ],
      'Australia/Melbourne',
    );
    expect(dup.detail).toBe('Duplicate serial found');
    expect(overdue).toMatchObject({ title: 'SL-1 • Inverter photo', detail: 'Due 17 Dec • 15:00', dueAt: '2026-12-17T04:00:00.000Z' });
  });
});
