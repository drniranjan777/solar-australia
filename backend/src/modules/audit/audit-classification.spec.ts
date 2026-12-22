import { changesOf } from './audit-events.service';
import { deriveModule, deriveResult, deriveSource, humaniseAction, localMidnightUtc, periodBounds, platformVisibleSqlText, resultSqlText } from './audit-classification';

describe('audit classification', () => {
  it('prefers stored values and derives the module from the action prefix', () => {
    expect(deriveModule('ledger.adjustment_approved', 'payments')).toBe('payments');
    expect(deriveModule('ledger.adjustment_approved')).toBe('ledger');
    expect(deriveModule('auth.mfa_reset')).toBe('security');
    expect(deriveModule('platform_user.role_changed')).toBe('users');
    expect(deriveModule('jobs.exported')).toBe('reports');
    expect(deriveModule('unknown_thing.happened')).toBeNull();
  });

  it('derives the outcome from the verb', () => {
    expect(deriveResult('ledger.adjustment_approved')).toBe('approved');
    expect(deriveResult('message.delivery_failed')).toBe('failed');
    expect(deriveResult('auth.invitation_resent')).toBe('sent');
    expect(deriveResult('stc_rule.published')).toBe('published');
    expect(deriveResult('evidence.rejected')).toBe('rejected');
    expect(deriveResult('company.updated')).toBe('saved');
    expect(deriveResult('payment.reconciled')).toBe('processed');
    expect(deriveResult('company.updated', 'denied')).toBe('denied');
  });

  it('derives the source of non-user actors', () => {
    expect(deriveSource('provider')).toBe('provider_webhook');
    expect(deriveSource('system')).toBe('worker');
    expect(deriveSource('signer')).toBe('signing_page');
    expect(deriveSource('user')).toBeNull();
    expect(deriveSource('user', 'field_app')).toBe('field_app');
  });

  it('builds SQL from constants only', () => {
    expect(resultSqlText('a')).toContain("coalesce(a.result,");
    expect(platformVisibleSqlText('x')).toContain('x.company_id is null');
    expect(platformVisibleSqlText('x')).not.toMatch(/\$\{|undefined/);
  });

  it('humanises action keys', () => {
    expect(humaniseAction('ledger.adjustment_requested')).toBe('Adjustment requested');
    expect(humaniseAction('company.suspended')).toBe('Company suspended');
  });

  it('computes local-midnight bounds across daylight saving (Melbourne)', () => {
    // AEDT (UTC+11) in December, AEST (UTC+10) in June.
    expect(localMidnightUtc('2026-12-17', 'Australia/Melbourne').toISOString()).toBe('2026-12-16T13:00:00.000Z');
    expect(localMidnightUtc('2026-06-17', 'Australia/Melbourne').toISOString()).toBe('2026-06-16T14:00:00.000Z');
    const { start, end } = periodBounds('2026-12-17', '2026-12-17', 'Australia/Melbourne');
    expect(start?.toISOString()).toBe('2026-12-16T13:00:00.000Z');
    expect(end?.toISOString()).toBe('2026-12-17T13:00:00.000Z');
    expect(periodBounds(undefined, undefined, 'Australia/Perth')).toEqual({ start: null, end: null });
  });

  it('lists changes and hides redacted values', () => {
    expect(changesOf({ status: 'active', passwordHash: '[redacted]' }, { status: 'suspended', passwordHash: '[redacted]', reason: 'x' })).toEqual([
      { field: 'status', previous: 'active', new: 'suspended', hidden: false },
      { field: 'passwordHash', previous: null, new: null, hidden: true },
      { field: 'reason', previous: null, new: 'x', hidden: false },
    ]);
    expect(changesOf(null, null)).toEqual([]);
  });
});
