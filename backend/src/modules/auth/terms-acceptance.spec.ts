import { blockingTerms, TERMS_SURFACE_AUDIENCES, termsRequiredError, type TermsDocumentRow } from './terms-acceptance.service';

const doc = (id: string, effectiveFrom: string): TermsDocumentRow =>
  ({ id, kind: 'terms_of_use', title: 'Terms', versionNo: 1, effectiveFrom: new Date(effectiveFrom) }) as TermsDocumentRow;

describe('terms acceptance helpers (BRD p2-52)', () => {
  const docs = [doc('a', '2026-12-01T00:00:00Z'), doc('b', '2026-12-10T00:00:00Z')];

  it('blocks web sessions only for versions effective when the session started', () => {
    expect(blockingTerms(docs, 'company', new Date('2026-12-05T00:00:00Z')).map((d) => d.id)).toEqual(['a']);
    expect(blockingTerms(docs, 'platform', new Date('2026-12-11T00:00:00Z')).map((d) => d.id)).toEqual(['a', 'b']);
    expect(blockingTerms(docs, 'company', new Date('2026-11-30T00:00:00Z'))).toEqual([]);
  });

  it('does not block the field app yet', () => {
    expect(blockingTerms(docs, 'field', new Date('2026-12-11T00:00:00Z'))).toEqual([]);
  });

  it('maps surfaces to audiences', () => {
    expect(TERMS_SURFACE_AUDIENCES.company).toEqual(['all', 'company_users']);
    expect(TERMS_SURFACE_AUDIENCES.platform).toEqual(['all', 'platform_staff']);
    expect(TERMS_SURFACE_AUDIENCES.field).toEqual(['all', 'field_users']);
  });

  it('answers 403 TERMS_ACCEPTANCE_REQUIRED with the documents', () => {
    const err = termsRequiredError(docs);
    expect(err.status).toBe(403);
    expect(err.code).toBe('TERMS_ACCEPTANCE_REQUIRED');
    expect(err.details).toEqual({ documents: [{ id: 'a', kind: 'terms_of_use', title: 'Terms', versionNo: 1 }, { id: 'b', kind: 'terms_of_use', title: 'Terms', versionNo: 1 }] });
  });
});
