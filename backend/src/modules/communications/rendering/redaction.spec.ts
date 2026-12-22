import { hashRecipient, maskEmail, maskMobile, redactError } from './redaction';

describe('delivery log redaction', () => {
  it('masks addresses the way the message log shows them (UI-11)', () => {
    expect(maskEmail('Lena.Ng@example.test')).toBe('L•••@example.test');
    expect(maskMobile('+61412345821')).toBe('+61 4•• ••• 821');
    expect(maskMobile('0412 345 821')).toBe('04•• ••• 821');
  });

  it('hashes the normalised address', () => {
    expect(hashRecipient(' A@B.test ')).toBe(hashRecipient('a@b.test'));
    expect(hashRecipient('a@b.test')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('removes addresses, numbers, links and tokens from provider errors', () => {
    const out = redactError('550 rejected lena@example.test via https://smtp.example/x for +61 412 345 821 token abcdefghijklmnopqrstuvwxyz123456');
    expect(out).toBe('550 rejected [email] via [link] for [number] token [token]');
  });
});
