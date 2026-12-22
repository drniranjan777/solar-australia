import { base32Decode, base32Encode, generateTotpSecret, otpauthUri, totpAt, verifyTotp } from './totp';

/** RFC 4226 / RFC 6238 test seed for SHA-1: the ASCII string "12345678901234567890". */
const RFC_SEED = Buffer.from('12345678901234567890', 'ascii');
const RFC_SECRET = base32Encode(RFC_SEED);

/** RFC 6238 Appendix B (SHA-1): Unix time in seconds -> 8-digit TOTP. */
const RFC6238_SHA1: Array<[number, string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

/** RFC 4226 Appendix D: HOTP values for counters 0-9 (TOTP counter = floor(time / 30 s)). */
const RFC4226_HOTP = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];

describe('totp', () => {
  describe('base32', () => {
    it('encodes the RFC test seed', () => {
      expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    });

    it.each([
      ['', ''],
      ['f', 'MY'],
      ['fo', 'MZXQ'],
      ['foo', 'MZXW6'],
      ['foob', 'MZXW6YQ'],
      ['fooba', 'MZXW6YTB'],
      ['foobar', 'MZXW6YTBOI'],
    ])('encodes %p as %p (RFC 4648 vectors, unpadded)', (plain, encoded) => {
      expect(base32Encode(Buffer.from(plain, 'ascii'))).toBe(encoded);
      expect(base32Decode(encoded).toString('ascii')).toBe(plain);
    });

    it('decodes padded, lower-case and spaced input as typed from an authenticator app', () => {
      expect(base32Decode('MZXW6YTBOI======').toString('ascii')).toBe('foobar');
      expect(base32Decode('mzxw6ytboi').toString('ascii')).toBe('foobar');
      expect(base32Decode('MZXW 6YTB OI').toString('ascii')).toBe('foobar');
      expect(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq').equals(RFC_SEED)).toBe(true);
    });

    it.each(['MZXW0', 'MZXW1', 'MZXW8', 'MZXW9', 'MZ-XW', 'MZXW6!'])('rejects the non-base32 input %p', (input) => {
      expect(() => base32Decode(input)).toThrow('Invalid base32 character');
    });

    it('round-trips arbitrary bytes of every length up to 64', () => {
      for (let length = 0; length <= 64; length++) {
        const bytes = Buffer.from(Array.from({ length }, (_, i) => (i * 37 + length * 11) & 0xff));
        expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
      }
      const allBytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
      expect(base32Decode(base32Encode(allBytes)).equals(allBytes)).toBe(true);
    });
  });

  describe('generateTotpSecret', () => {
    it('returns a 160-bit secret as 32 base32 characters', () => {
      const secret = generateTotpSecret();
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(base32Decode(secret)).toHaveLength(20);
    });

    it('does not repeat', () => {
      const secrets = new Set(Array.from({ length: 200 }, () => generateTotpSecret()));
      expect(secrets.size).toBe(200);
    });
  });

  describe('totpAt', () => {
    it.each(RFC6238_SHA1)('matches RFC 6238 at T=%p s truncated to six digits', (seconds, eightDigits) => {
      expect(totpAt(RFC_SECRET, seconds * 1000)).toBe(eightDigits.slice(-6));
    });

    it.each(RFC6238_SHA1)('matches RFC 6238 at T=%p s with eight digits', (seconds, eightDigits) => {
      expect(totpAt(RFC_SECRET, seconds * 1000, 30, 8)).toBe(eightDigits);
    });

    it('keeps leading zeros (T=1111111109 s -> 081804)', () => {
      expect(totpAt(RFC_SECRET, 1111111109 * 1000)).toBe('081804');
      expect(totpAt(RFC_SECRET, 1234567890 * 1000)).toBe('005924');
    });

    it.each(RFC4226_HOTP.map((code, counter) => [counter, code] as [number, string]))('equals RFC 4226 HOTP for counter %p', (counter, code) => {
      expect(totpAt(RFC_SECRET, counter * 30_000)).toBe(code);
    });

    it('changes only at 30-second boundaries', () => {
      expect(totpAt(RFC_SECRET, 30_000)).toBe(totpAt(RFC_SECRET, 59_999));
      expect(totpAt(RFC_SECRET, 60_000)).not.toBe(totpAt(RFC_SECRET, 59_999));
    });

    it('accepts the secret in lower case or with spaces, as shown in authenticator apps', () => {
      const t = 1111111109 * 1000;
      expect(totpAt(RFC_SECRET.toLowerCase(), t)).toBe('081804');
      expect(totpAt(RFC_SECRET.replace(/(.{4})/g, '$1 ').trim(), t)).toBe('081804');
    });
  });

  describe('verifyTotp (±1 step of clock drift)', () => {
    const T0 = 1111111109 * 1000; // counter 37037036, code 081804
    const COUNTER = Math.floor(T0 / 30_000);

    it('accepts the current code and returns its time-step counter', () => {
      expect(COUNTER).toBe(37037036);
      expect(verifyTotp(RFC_SECRET, '081804', T0)).toBe(COUNTER);
    });

    it('accepts the code one step either side and still returns the code’s own counter', () => {
      expect(verifyTotp(RFC_SECRET, '081804', T0 + 30_000)).toBe(COUNTER);
      expect(verifyTotp(RFC_SECRET, '081804', T0 - 30_000)).toBe(COUNTER);
    });

    it('rejects the code two steps either side', () => {
      expect(verifyTotp(RFC_SECRET, '081804', T0 + 60_000)).toBeNull();
      expect(verifyTotp(RFC_SECRET, '081804', T0 - 60_000)).toBeNull();
    });

    it('honours a narrower window', () => {
      expect(verifyTotp(RFC_SECRET, '081804', T0, 0)).toBe(COUNTER);
      expect(verifyTotp(RFC_SECRET, '081804', T0 + 30_000, 0)).toBeNull();
    });

    it('returns distinct counters for consecutive codes so callers can refuse a replayed code', () => {
      const next = totpAt(RFC_SECRET, T0 + 30_000);
      expect(verifyTotp(RFC_SECRET, next, T0 + 30_000)).toBe(COUNTER + 1);
      expect(verifyTotp(RFC_SECRET, '081804', T0 + 30_000)).toBe(COUNTER);
    });

    it('ignores spaces typed into the code', () => {
      expect(verifyTotp(RFC_SECRET, '081 804', T0)).toBe(COUNTER);
      expect(verifyTotp(RFC_SECRET, ' 081804 ', T0)).toBe(COUNTER);
    });

    it.each(['081805', '81804', '0081804', '07081804', '08180a', '', '------'])('rejects %p', (code) => {
      expect(verifyTotp(RFC_SECRET, code, T0)).toBeNull();
    });

    it('rejects a valid code for a different secret', () => {
      const other = base32Encode(Buffer.from('another-secret-seed!', 'ascii'));
      expect(verifyTotp(other, '081804', T0)).toBeNull();
    });

    it('verifies codes generated now by default', () => {
      const secret = generateTotpSecret();
      expect(verifyTotp(secret, totpAt(secret, Date.now()))).not.toBeNull();
    });
  });

  describe('otpauthUri', () => {
    it('builds the key URI scanned by authenticator apps', () => {
      expect(otpauthUri('JBSWY3DPEHPK3PXP', 'installer@example.com.au', 'Solara')).toBe(
        'otpauth://totp/Solara%3Ainstaller%40example.com.au?secret=JBSWY3DPEHPK3PXP&issuer=Solara&algorithm=SHA1&digits=6&period=30',
      );
    });

    it('percent-encodes the issuer and account so reserved characters cannot break the URI', () => {
      const uri = otpauthUri('JBSWY3DPEHPK3PXP', 'sam+field@example.com.au', 'Solara STC & Co');
      expect(uri.split('&')).toHaveLength(5);
      const url = new URL(uri);
      expect(url.protocol).toBe('otpauth:');
      expect(url.host).toBe('totp');
      expect(decodeURIComponent(url.pathname.slice(1))).toBe('Solara STC & Co:sam+field@example.com.au');
      expect(url.searchParams.get('issuer')).toBe('Solara STC & Co');
      expect(url.searchParams.get('secret')).toBe('JBSWY3DPEHPK3PXP');
      expect(url.searchParams.get('algorithm')).toBe('SHA1');
      expect(url.searchParams.get('digits')).toBe('6');
      expect(url.searchParams.get('period')).toBe('30');
    });

    it('carries a secret that produces verifiable codes', () => {
      const secret = generateTotpSecret();
      const fromUri = new URL(otpauthUri(secret, 'installer@example.com.au', 'Solara')).searchParams.get('secret') as string;
      const now = Date.now();
      expect(verifyTotp(secret, totpAt(fromUri, now), now)).not.toBeNull();
    });
  });
});
