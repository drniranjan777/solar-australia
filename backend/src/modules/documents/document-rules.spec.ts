import { CERTIFICATE_REFERENCE_PATTERN, cleanFileName, displayStateOf, groupOf, ownUploadConflict, scanDocument, typesOfGroup } from './document-rules';

describe('document rules', () => {
  it('maps document types onto the C17 groups', () => {
    expect(groupOf('coes')).toBe('coes');
    expect(groupOf('stc_form')).toBe('stc_form');
    expect(groupOf('design')).toBe('other');
    expect(typesOfGroup('other')).toEqual(['design', 'site_plan', 'compliance', 'other']);
  });

  it('derives the review column state in priority order', () => {
    const base = { supersededAt: null, scanStatus: 'clean', reviewStatus: 'pending' };
    expect(displayStateOf(base)).toBe('pending');
    expect(displayStateOf({ ...base, reviewStatus: 'accepted' })).toBe('reviewed');
    expect(displayStateOf({ ...base, reviewStatus: 'returned' })).toBe('returned');
    expect(displayStateOf({ ...base, scanStatus: 'pending' })).toBe('scanning');
    expect(displayStateOf({ ...base, scanStatus: 'infected' })).toBe('blocked');
    expect(displayStateOf({ ...base, scanStatus: 'failed' })).toBe('blocked');
    expect(displayStateOf({ ...base, reviewStatus: 'accepted', supersededAt: new Date() })).toBe('superseded');
  });

  it('accepts certificate references of letters, digits, spaces, hyphens and slashes', () => {
    expect(CERTIFICATE_REFERENCE_PATTERN.test('DEMO-COES-1048')).toBe(true);
    expect(CERTIFICATE_REFERENCE_PATTERN.test('VIC 123/45')).toBe(true);
    expect(CERTIFICATE_REFERENCE_PATTERN.test('AB')).toBe(false);
    expect(CERTIFICATE_REFERENCE_PATTERN.test('-ABC')).toBe(false);
    expect(CERTIFICATE_REFERENCE_PATTERN.test('ABC_123')).toBe(false);
    expect(CERTIFICATE_REFERENCE_PATTERN.test('A'.repeat(61))).toBe(false);
  });

  it('refuses self-acceptance under independent review or a documents separation pair', () => {
    expect(ownUploadConflict(false, [], true)).toBe(false);
    expect(ownUploadConflict(true, [], true)).toBe(true);
    expect(ownUploadConflict(true, [], false)).toBe(false);
    expect(ownUploadConflict(true, [{ first: 'documents.review', second: 'documents.upload' }], false)).toBe(true);
    expect(ownUploadConflict(true, [{ first: 'evidence.capture', second: 'jobs.approve' }], false)).toBe(false);
  });

  it('cleans file names', () => {
    expect(cleanFileName('C:\\Users\\me\\COES-1048.pdf')).toBe('COES-1048.pdf');
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
    expect(cleanFileName('   ')).toBe('document');
    expect(cleanFileName('a\u0000b.pdf')).toBe('ab.pdf');
  });

  it('rejects the EICAR signature and active PDF content', () => {
    const eicar = Buffer.from('%PDF-1.4 X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    expect(scanDocument(eicar, 'application/pdf').clean).toBe(false);
    expect(scanDocument(Buffer.from('%PDF-1.4 /OpenAction << /JavaScript (x) >>'), 'application/pdf').clean).toBe(false);
    expect(scanDocument(Buffer.from('%PDF-1.4 /Type /Page'), 'application/pdf')).toEqual({ clean: true, detail: null });
    // The PDF active-content rule only applies to PDFs.
    expect(scanDocument(Buffer.from([0xff, 0xd8, 0xff, 0x2f, 0x4a, 0x53]), 'image/jpeg').clean).toBe(true);
  });
});
