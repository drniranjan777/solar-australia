import { addDays, credentialDisplayStatus, memberCredentialSummary, memberDisplayStatus } from './credential-status';
import { scanCredentialDocument, sniffType } from './file-scan';

const today = '2026-12-19';

describe('credentialDisplayStatus', () => {
  it('is valid through the expiry date and expiring inside the window', () => {
    expect(credentialDisplayStatus({ status: 'verified', expiresOn: '2026-12-18' }, today, 30)).toBe('expired');
    expect(credentialDisplayStatus({ status: 'verified', expiresOn: today }, today, 30)).toBe('expiring');
    expect(credentialDisplayStatus({ status: 'verified', expiresOn: addDays(today, 30) }, today, 30)).toBe('expiring');
    expect(credentialDisplayStatus({ status: 'verified', expiresOn: addDays(today, 31) }, today, 30)).toBe('verified');
    expect(credentialDisplayStatus({ status: 'pending', expiresOn: '2020-01-01' }, today, 30)).toBe('pending');
  });
});

describe('memberCredentialSummary', () => {
  it('is not applicable without requirements and missing without a usable credential', () => {
    expect(memberCredentialSummary([], [], today, 30)).toEqual({ status: 'not_applicable', expiresOn: null });
    expect(memberCredentialSummary(['cec_installer'], [{ type: 'cec_installer', status: 'revoked', expiresOn: '2027-06-01' }], today, 30).status).toBe('missing');
  });
  it('uses the best credential per type and the worst type overall', () => {
    const creds = [
      { type: 'cec_installer' as const, status: 'verified' as const, expiresOn: '2027-06-01' },
      { type: 'cec_installer' as const, status: 'expired' as const, expiresOn: '2026-01-01' },
      { type: 'electrical_licence' as const, status: 'verified' as const, expiresOn: '2027-01-05' },
    ];
    expect(memberCredentialSummary(['cec_installer'], creds, today, 30)).toEqual({ status: 'verified', expiresOn: '2027-06-01' });
    expect(memberCredentialSummary(['cec_installer', 'electrical_licence'], creds, today, 30)).toEqual({ status: 'expiring', expiresOn: '2027-01-05' });
    expect(memberCredentialSummary(['cec_installer', 'cec_designer'], creds, today, 30).status).toBe('missing');
  });
});

describe('memberDisplayStatus', () => {
  it('follows the C24 precedence', () => {
    expect(memberDisplayStatus('suspended', null, 'expired')).toBe('suspended');
    expect(memberDisplayStatus('invited', 'pending', 'missing')).toBe('invited');
    expect(memberDisplayStatus('invited', 'bounced', 'missing')).toBe('invitation_failed');
    expect(memberDisplayStatus('invited', 'expired', 'missing')).toBe('invitation_expired');
    expect(memberDisplayStatus('active', null, 'expired')).toBe('credential_expired');
    expect(memberDisplayStatus('active', null, 'expiring')).toBe('credential_expiring');
    expect(memberDisplayStatus('active', null, 'missing')).toBe('active');
  });
});

describe('scanCredentialDocument', () => {
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF', 'latin1');
  it('accepts real files of the declared type', () => {
    expect(sniffType(pdf)).toBe('application/pdf');
    expect(scanCredentialDocument(pdf, 'application/pdf')).toEqual({ clean: true, reason: null });
    expect(scanCredentialDocument(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'image/jpeg').clean).toBe(true);
  });
  it('rejects mismatched types, unknown files, EICAR and active PDFs', () => {
    expect(scanCredentialDocument(pdf, 'image/png').clean).toBe(false);
    expect(scanCredentialDocument(Buffer.from('MZ executable'), 'application/pdf').clean).toBe(false);
    expect(scanCredentialDocument(Buffer.from('%PDF-1.4 X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*', 'latin1'), 'application/pdf').clean).toBe(false);
    expect(scanCredentialDocument(Buffer.from('%PDF-1.4 << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>', 'latin1'), 'application/pdf').clean).toBe(false);
  });
});
