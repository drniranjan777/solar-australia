/**
 * CSV export helper over HTTP (CONVENTIONS §2.1): text/csv with a UTF-8 BOM as an attachment, en-AU
 * dates and AUD, formula-injection defence, the 50,000-row cap (422 EXPORT_TOO_LARGE) and the
 * "<entity>.exported" audit entry in the exporting tenant.
 */
import { Controller, Get, Module, Query, Res } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { AuthenticatedOnly, CurrentActor } from '../src/common/auth/decorators';
import type { Actor } from '../src/common/context/request-context';
import { ApiCsvResponse, CSV_BOM, exportCsv } from '../src/common/http/csv';
import { AuditService } from '../src/core/audit/audit.service';
import { AccessTokenService } from '../src/core/auth/access-token.service';
import { auditLogs, companies, memberships, sessions, users } from '../src/database/schema';
import { API, createTestApp, TestApp } from './support/test-app';

interface Row {
  reference: string;
  customer: string;
  amountCents: number;
  paidAt: Date;
  dueOn: string;
}

class ExportQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10)
  rows?: number;
}

const ROWS: Row[] = [
  { reference: 'TX-3519', customer: 'Bayline Solar', amountCents: 129600, paidAt: new Date('2026-12-17T03:12:00Z'), dueOn: '2026-12-31' },
  { reference: 'TX-3520', customer: '=HYPERLINK("http://evil.example","Click")', amountCents: -800, paidAt: new Date('2026-06-01T02:00:00Z'), dueOn: '2027-01-15' },
  { reference: 'TX-3521', customer: 'Park, "Amelia"', amountCents: 5, paidAt: new Date('2026-12-17T13:30:00Z'), dueOn: '2027-02-01' },
];

@Controller('csv-test')
class CsvTestController {
  constructor(private readonly audit: AuditService) {}

  @Get('payments/export')
  @AuthenticatedOnly()
  @ApiCsvResponse()
  async export(@CurrentActor() actor: Actor, @Query() query: ExportQueryDto, @Res() res: Response): Promise<void> {
    await exportCsv(res, this.audit, {
      entity: 'payments',
      entityType: 'payment',
      filename: 'Payments',
      filters: { rows: query.rows },
      timeZone: actor.companyTimezone,
      maxRows: 3,
      columns: [
        { header: 'Reference', value: (r: Row) => r.reference },
        { header: 'Company', value: (r: Row) => r.customer },
        { header: 'Amount', value: (r: Row) => r.amountCents, format: 'aud' },
        { header: 'Paid', value: (r: Row) => r.paidAt, format: 'datetime' },
        { header: 'Due', value: (r: Row) => r.dueOn, format: 'date' },
      ],
      rows: async (limit) => (query.rows !== undefined ? Array.from({ length: query.rows }, (_, i) => ({ ...ROWS[0], reference: `TX-${i}` })) : ROWS).slice(0, limit),
    });
  }
}

@Module({ controllers: [CsvTestController] })
class CsvTestModule {}

describe('CSV exports', () => {
  let t: TestApp;
  let token: string;
  let companyId: string;
  let userId: string;

  beforeAll(async () => {
    t = await createTestApp({ modules: [CsvTestModule] });
    companyId = randomUUID();
    userId = randomUUID();
    const membershipId = randomUUID();
    const sessionId = randomUUID();
    await t.db.systemTx(async (tx) => {
      await tx.insert(companies).values({ id: companyId, code: 'T-CSV', legalName: 'Bayline Solar Pty Ltd', tradingName: 'Bayline Solar', status: 'active', timezone: 'Australia/Brisbane' });
      await tx.insert(users).values({ id: userId, email: 'csv.user@example.test', firstName: 'Ava', lastName: 'Cooper', status: 'active' });
      await tx.insert(memberships).values({ id: membershipId, companyId, userId, status: 'active', webAccess: true });
      await tx.insert(sessions).values({
        id: sessionId,
        userId,
        surface: 'company',
        client: 'web',
        companyId,
        membershipId,
        refreshTokenHash: randomBytes(32).toString('hex'),
        familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 3_600_000),
      });
    });
    token = (await t.app.get(AccessTokenService).issue({ sub: userId, sid: sessionId, srf: 'company', cid: companyId, mid: membershipId })).accessToken;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('streams an en-AU formatted, formula-safe CSV attachment and audits the export', async () => {
    const res = await t.http
      .get(`${API}/csv-test/payments/export`)
      .set('Authorization', `Bearer ${token}`)
      .buffer(true)
      .parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks).toString('utf8')));
      })
      .expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="payments-\d{4}-\d{2}-\d{2}\.csv"/);
    expect(res.headers['x-row-count']).toBe('3');
    const body = res.body as string;
    expect(body.startsWith(CSV_BOM)).toBe(true);
    expect(body.slice(1).split('\r\n')).toEqual([
      'Reference,Company,Amount,Paid,Due',
      'TX-3519,Bayline Solar,"A$1,296.00",17/12/2026 13:12 AEST,31/12/2026',
      `TX-3520,"'=HYPERLINK(""http://evil.example"",""Click"")",'-A$8.00,01/06/2026 12:00 AEST,15/01/2027`,
      'TX-3521,"Park, ""Amelia""",A$0.05,17/12/2026 23:30 AEST,01/02/2027',
      '',
    ]);

    const [entry] = await t.db.systemTx((tx) => tx.select().from(auditLogs).where(and(eq(auditLogs.action, 'payments.exported'), eq(auditLogs.companyId, companyId))));
    expect(entry).toMatchObject({ entityType: 'payment', actorUserId: userId, actorType: 'user' });
    expect(entry.after).toMatchObject({ rowCount: 3, filename: expect.stringMatching(/^payments-.*\.csv$/) });
    expect(entry.summary).toMatch(/^Exported 3 rows to payments-/);
  });

  it('refuses an export above the row cap with 422 EXPORT_TOO_LARGE and no audit entry', async () => {
    const before = await t.db.systemTx((tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, 'payments.exported')));
    const res = await t.http.get(`${API}/csv-test/payments/export?rows=4`).set('Authorization', `Bearer ${token}`).expect(422);
    expect(res.body).toMatchObject({ code: 'EXPORT_TOO_LARGE', details: { maxRows: 3 } });
    const after = await t.db.systemTx((tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, 'payments.exported')));
    expect(after).toHaveLength(before.length);
  });

  it('exports an empty result as a header-only file', async () => {
    const res = await t.http.get(`${API}/csv-test/payments/export?rows=0`).set('Authorization', `Bearer ${token}`).buffer(true).parse((r, done) => {
      let text = '';
      r.setEncoding('utf8');
      r.on('data', (c: string) => (text += c));
      r.on('end', () => done(null, text));
    });
    expect(res.status).toBe(200);
    expect(res.body).toBe(`${CSV_BOM}Reference,Company,Amount,Paid,Due\r\n`);
  });
});
