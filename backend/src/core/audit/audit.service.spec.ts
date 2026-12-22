// The audit service only needs a transaction handle; keep the database layer (and its schema) out of this unit test.
jest.mock('../../database/db.service', () => ({ DbService: class DbService {} }));
jest.mock('../../database/schema', () => ({ auditLogs: { table: 'audit_logs' } }));

import { Actor, RequestContext, RequestContextStore } from '../../common/context/request-context';
import type { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { auditLogs } from '../../database/schema';
import { AuditEntry, AuditService, deriveReference, diff } from './audit.service';

type Row = Record<string, unknown>;

/** A transaction double that records what is inserted. */
function fakeTx() {
  const rows: Row[] = [];
  const insert = jest.fn((_table: unknown) => ({
    values: jest.fn(async (row: Row) => {
      rows.push(row);
    }),
  }));
  return { tx: { insert } as unknown as Tx, insert, rows };
}

function makeService(options: { ambient?: Tx } = {}) {
  const scoped = fakeTx();
  const db = {
    currentTx: jest.fn(() => options.ambient),
    tx: jest.fn(async <T>(fn: (tx: Tx) => Promise<T>) => fn(scoped.tx)),
  };
  return { audit: new AuditService(db as unknown as DbService), db, scoped };
}

/** Records one entry on a fresh transaction double and returns the inserted row. */
async function recorded(entry: AuditEntry, store?: Partial<RequestContextStore>): Promise<Row> {
  const { audit } = makeService();
  const { tx, rows } = fakeTx();
  const write = () => audit.record(entry, tx);
  if (store) await RequestContext.run(store, write);
  else await write();
  expect(rows).toHaveLength(1);
  return rows[0];
}

const ACTOR: Actor = {
  userId: 'user-1',
  sessionId: 'session-1',
  surface: 'company',
  email: 'coordinator@example.com.au',
  name: 'Casey Coordinator',
  companyId: 'company-1',
  membershipId: 'membership-1',
  companyStatus: 'active',
  permissions: new Map([['jobs.edit', 'company']]),
};

const ENTRY: AuditEntry = { action: 'job.updated', entityType: 'job', entityId: 'job-1', jobId: 'job-1', summary: 'Changed the installation date.' };

describe('diff', () => {
  it('keeps only the fields that changed, with their before and after values', () => {
    expect(diff({ status: 'draft', name: 'Linden Road solar', capacityKw: 6.6 }, { status: 'assigned', name: 'Linden Road solar', capacityKw: 6.6 })).toEqual({
      before: { status: 'draft' },
      after: { status: 'assigned' },
    });
  });

  it('ignores updatedAt and rowVersion bookkeeping', () => {
    const result = diff(
      { status: 'draft', updatedAt: new Date('2026-12-16T00:00:00Z'), rowVersion: 3 },
      { status: 'draft', updatedAt: new Date('2026-12-17T00:00:00Z'), rowVersion: 4 },
    );
    expect(result).toEqual({ before: {}, after: {} });
  });

  it('records fields that were added or removed', () => {
    const added = diff({ name: 'Linden Road solar' }, { name: 'Linden Road solar', nmi: '6305123456' });
    expect(Object.keys(added.before)).toEqual(['nmi']);
    expect(added.before.nmi).toBeUndefined();
    expect(added.after).toEqual({ nmi: '6305123456' });

    const removed = diff({ name: 'Linden Road solar', nmi: '6305123456' }, { name: 'Linden Road solar' });
    expect(removed.before).toEqual({ nmi: '6305123456' });
    expect(Object.keys(removed.after)).toEqual(['nmi']);
    expect(removed.after.nmi).toBeUndefined();
  });

  it('records a value cleared to null', () => {
    expect(diff({ mobile: '+61412345678' }, { mobile: null })).toEqual({ before: { mobile: '+61412345678' }, after: { mobile: null } });
  });

  it('compares arrays, nested objects and dates by value rather than identity', () => {
    const before = { tags: ['pv', 'battery'], site: { postcode: '3000', state: 'VIC' }, installedOn: new Date('2026-12-17T00:00:00Z') };
    const same = { tags: ['pv', 'battery'], site: { postcode: '3000', state: 'VIC' }, installedOn: new Date('2026-12-17T00:00:00Z') };
    expect(diff(before, same)).toEqual({ before: {}, after: {} });

    const changed = { tags: ['pv'], site: { postcode: '3004', state: 'VIC' }, installedOn: new Date('2026-12-18T00:00:00Z') };
    expect(diff(before, changed)).toEqual({ before, after: changed });
  });

  it('does not modify its inputs', () => {
    const before = { status: 'draft', updatedAt: 1 };
    const after = { status: 'assigned', updatedAt: 2 };
    diff(before, after);
    expect(before).toEqual({ status: 'draft', updatedAt: 1 });
    expect(after).toEqual({ status: 'assigned', updatedAt: 2 });
  });
});

describe('AuditService', () => {
  describe('transactions', () => {
    it('writes to the transaction it is given', async () => {
      const { audit, db } = makeService();
      const { tx, insert, rows } = fakeTx();
      await audit.record(ENTRY, tx);
      expect(insert).toHaveBeenCalledWith(auditLogs);
      expect(rows).toHaveLength(1);
      expect(db.currentTx).not.toHaveBeenCalled();
      expect(db.tx).not.toHaveBeenCalled();
    });

    it('joins the ambient transaction so the entry commits or rolls back with the change', async () => {
      const ambient = fakeTx();
      const { audit, db, scoped } = makeService({ ambient: ambient.tx });
      await audit.record(ENTRY);
      expect(ambient.rows).toHaveLength(1);
      expect(scoped.rows).toHaveLength(0);
      expect(db.tx).not.toHaveBeenCalled();
    });

    it('opens a scoped transaction when none is active', async () => {
      const { audit, db, scoped } = makeService();
      await audit.record(ENTRY);
      expect(db.tx).toHaveBeenCalledTimes(1);
      expect(scoped.insert).toHaveBeenCalledWith(auditLogs);
      expect(scoped.rows).toHaveLength(1);
    });
  });

  describe('attribution', () => {
    it('attributes entries to the signed-in user, their tenant and the request', async () => {
      const row = await recorded({ ...ENTRY, reason: 'Customer moved the install date.' }, {
        requestId: 'request-42',
        ip: '203.0.113.7',
        userAgent: 'Solara test',
        actor: ACTOR,
      });
      expect(row).toEqual({
        companyId: 'company-1',
        actorUserId: 'user-1',
        actorType: 'user',
        actorLabel: 'Casey Coordinator',
        action: 'job.updated',
        entityType: 'job',
        entityId: 'job-1',
        jobId: 'job-1',
        summary: 'Changed the installation date.',
        before: null,
        after: null,
        reason: 'Customer moved the install date.',
        module: null,
        result: null,
        source: 'company_admin_web',
        referenceDisplay: null,
        supportGrantId: null,
        correlationId: 'request-42',
        requestId: 'request-42',
        ip: '203.0.113.7',
        userAgent: 'Solara test',
      });
    });

    it('stores the module, result, source and reference the caller passes', async () => {
      const row = await recorded(
        { ...ENTRY, module: 'jobs', result: 'saved', source: 'api', referenceDisplay: 'SL-1048' },
        { actor: ACTOR },
      );
      expect(row).toMatchObject({ module: 'jobs', result: 'saved', source: 'api', referenceDisplay: 'SL-1048' });
    });

    it('derives the reference from the snapshot or the summary when the caller passes none', async () => {
      const fromAfter = await recorded({ action: 'ledger.adjustment_requested', entityType: 'credit_adjustment', summary: 'Requested +5 units.', after: { reference: 'CS-7777' } }, { actor: ACTOR });
      expect(fromAfter.referenceDisplay).toBe('CS-7777');
      expect(deriveReference({ summary: 'Requested refund RF-0012 of A$10.00 on TX-1004.' })).toBe('RF-0012');
      expect(deriveReference({ summary: 'Created AU-042 Bayline Solar and invited x@example.com' })).toBe('AU-042');
      expect(deriveReference({ summary: 'Changed the installation date.' })).toBeNull();
      expect(deriveReference({ summary: 'Saved v2', after: { reference: 'not a reference' } })).toBeNull();
    });

    it('derives the source of worker and signer entries', async () => {
      expect((await recorded(ENTRY, {})).source).toBe('worker');
      const signed = await recorded(ENTRY, { signing: { signatureRequestId: 'r', tokenId: 't', companyId: 'c', jobId: 'j' } });
      expect(signed.source).toBe('signing_page');
    });

    it('marks access through an approved support grant as support', async () => {
      const row = await recorded(ENTRY, { actor: { ...ACTOR, supportGrantId: 'grant-1' } });
      expect(row.actorType).toBe('support');
      expect(row.actorUserId).toBe('user-1');
      expect(row.supportGrantId).toBe('grant-1');
    });

    it('attributes signing-link actions to the customer signer, with the link’s tenant and job', async () => {
      const row = await recorded(
        { action: 'signature.signed', entityType: 'signature_request', entityId: 'request-1' },
        { signing: { signatureRequestId: 'request-1', tokenId: 'token-1', companyId: 'company-2', jobId: 'job-9' } },
      );
      expect(row).toMatchObject({ actorType: 'signer', actorLabel: 'Customer signer', actorUserId: null, companyId: 'company-2', jobId: 'job-9' });
    });

    it('records work outside a request as the system', async () => {
      const row = await recorded({ action: 'outbox.retried', entityType: 'outbox_event', entityId: 'event-1' });
      expect(row).toMatchObject({
        actorType: 'system',
        actorLabel: 'System',
        actorUserId: null,
        companyId: null,
        jobId: null,
        correlationId: null,
        ip: null,
        userAgent: null,
      });
    });

    it('lets the caller override the tenant and the actor', async () => {
      const row = await recorded(
        { action: 'payment.settled', entityType: 'payment', entityId: 'payment-1', companyId: null, actorType: 'provider', actorUserId: null, actorLabel: 'Payment provider' },
        { actor: ACTOR },
      );
      expect(row).toMatchObject({ companyId: null, actorType: 'provider', actorUserId: null, actorLabel: 'Payment provider' });
    });

    it('defaults every optional field to null', async () => {
      const row = await recorded({ action: 'settings.updated', entityType: 'platform_settings' });
      expect(row).toMatchObject({ entityId: null, jobId: null, summary: null, before: null, after: null, reason: null });
    });
  });

  describe('redaction', () => {
    const SECRETS = {
      password: 'Solara-Field-2026!',
      passwordHash: 'scrypt$16384$8$1$c2FsdA==$aGFzaA==',
      mfaSecret: 'JBSWY3DPEHPK3PXP',
      mfaSecretEnc: 'v1.aXY=.dGFn.ZGF0YQ==',
      mfaRecoveryCodes: ['abcd-efgh', 'ijkl-mnop'],
      refreshTokenHash: 'f0e1d2',
      tokenHash: 'a1b2c3',
      secret: 'whsec_test',
      apiKey: 'sk_test_key',
      token: 'raw-token',
      code: '081804',
    };
    const REDACTED = Object.fromEntries(Object.keys(SECRETS).map((key) => [key, '[redacted]']));

    it('never writes credentials, secrets, tokens or codes to the trail', async () => {
      const row = await recorded({ ...ENTRY, after: { email: 'installer@example.com.au', ...SECRETS } });
      expect(row.after).toEqual({ email: 'installer@example.com.au', ...REDACTED });
    });

    it('redacts the before image as well as the after image', async () => {
      const row = await recorded({ ...ENTRY, before: { ...SECRETS, status: 'active' }, after: { status: 'suspended' } });
      expect(row.before).toEqual({ ...REDACTED, status: 'active' });
      expect(row.after).toEqual({ status: 'suspended' });
    });

    it('matches field names regardless of case', async () => {
      const row = await recorded({ ...ENTRY, after: { PASSWORD: 'x', ApiKey: 'y', Token: 'z', MfaSecret: 'w' } });
      expect(row.after).toEqual({ PASSWORD: '[redacted]', ApiKey: '[redacted]', Token: '[redacted]', MfaSecret: '[redacted]' });
    });

    it('keeps fields whose names merely contain a sensitive word', async () => {
      const row = await recorded({ ...ENTRY, after: { tokenId: 'token-1', postcode: '3000', passwordChangedAt: '2026-12-17T03:00:00.000Z' } });
      expect(row.after).toEqual({ tokenId: 'token-1', postcode: '3000', passwordChangedAt: '2026-12-17T03:00:00.000Z' });
    });

    it('redacts secrets nested in objects and arrays (JSON settings columns)', async () => {
      const row = await recorded({
        ...ENTRY,
        after: {
          provider: 'stripe',
          settings: {
            mode: 'live',
            apiKey: 'sk_live_key',
            webhooks: [{ url: 'https://example.com.au/hooks/payments', secret: 'whsec_live' }],
          },
          recipients: [{ email: 'finance@example.com.au', token: 'unsubscribe-token' }],
        },
      });
      expect(row.after).toEqual({
        provider: 'stripe',
        settings: {
          mode: 'live',
          apiKey: '[redacted]',
          webhooks: [{ url: 'https://example.com.au/hooks/payments', secret: '[redacted]' }],
        },
        recipients: [{ email: 'finance@example.com.au', token: '[redacted]' }],
      });
    });

    it('stores dates as ISO strings at every level', async () => {
      const row = await recorded({
        ...ENTRY,
        after: { installedOn: new Date('2026-12-17T03:12:00Z'), visit: { startsAt: new Date('2026-12-18T22:00:00Z') }, history: [new Date('2026-12-01T00:00:00Z')] },
      });
      expect(row.after).toEqual({
        installedOn: '2026-12-17T03:12:00.000Z',
        visit: { startsAt: '2026-12-18T22:00:00.000Z' },
        history: ['2026-12-01T00:00:00.000Z'],
      });
    });

    it('passes other values through unchanged and leaves the caller’s objects untouched', async () => {
      const after = { status: 'assigned', crewSize: 3, approved: false, note: null, password: 'Solara-Field-2026!', settings: { apiKey: 'sk_test_key' } };
      const row = await recorded({ ...ENTRY, after });
      expect(row.after).toEqual({ status: 'assigned', crewSize: 3, approved: false, note: null, password: '[redacted]', settings: { apiKey: '[redacted]' } });
      expect(after.password).toBe('Solara-Field-2026!');
      expect(after.settings.apiKey).toBe('sk_test_key');
    });
  });

  describe('recordChange', () => {
    it('stores only the changed fields, redacted', async () => {
      const { audit } = makeService();
      const { tx, rows } = fakeTx();
      await audit.recordChange(
        { action: 'user.updated', entityType: 'user', entityId: 'user-7' },
        { status: 'active', firstName: 'Ira', passwordHash: 'old-hash', updatedAt: new Date('2026-12-16T00:00:00Z'), rowVersion: 1 },
        { status: 'suspended', firstName: 'Ira', passwordHash: 'new-hash', updatedAt: new Date('2026-12-17T00:00:00Z'), rowVersion: 2 },
        tx,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'user.updated',
        before: { status: 'active', passwordHash: '[redacted]' },
        after: { status: 'suspended', passwordHash: '[redacted]' },
      });
    });

    it('writes nothing when only bookkeeping fields changed', async () => {
      const { audit, db } = makeService();
      const { tx, insert } = fakeTx();
      await audit.recordChange(ENTRY, { status: 'active', rowVersion: 1 }, { status: 'active', rowVersion: 2 }, tx);
      await audit.recordChange(ENTRY, { status: 'active' }, { status: 'active' });
      expect(insert).not.toHaveBeenCalled();
      expect(db.tx).not.toHaveBeenCalled();
    });
  });
});
