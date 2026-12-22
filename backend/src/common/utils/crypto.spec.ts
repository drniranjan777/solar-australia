import { randomBytes } from 'node:crypto';
import { overrideConfig } from '../../config/env';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  hmacSha256Hex,
  passwordProblems,
  randomNumericCode,
  randomToken,
  safeEqual,
  sha256Hex,
  verifyPassword,
} from './crypto';

const LENGTH_PROBLEM = 'Use at least 12 characters.';
const CLASS_PROBLEM = 'Use a mix of upper and lower case letters, numbers and symbols.';

describe('crypto', () => {
  describe('digests', () => {
    it('computes SHA-256 as lower-case hex (FIPS 180-2 vectors)', () => {
      expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
      expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
      expect(sha256Hex(Buffer.from('abc'))).toBe(sha256Hex('abc'));
    });

    it('computes HMAC-SHA-256 as lower-case hex (RFC 4231 test case 2)', () => {
      expect(hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    });
  });

  describe('randomToken', () => {
    it('returns 32 bytes of entropy as unpadded base64url by default', () => {
      const token = randomToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    });

    it('honours a requested size', () => {
      expect(randomToken(16)).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(Buffer.from(randomToken(48), 'base64url')).toHaveLength(48);
    });

    it('does not repeat', () => {
      const tokens = new Set(Array.from({ length: 500 }, () => randomToken()));
      expect(tokens.size).toBe(500);
    });
  });

  describe('randomNumericCode', () => {
    it('returns six digits by default and keeps leading zeros', () => {
      const codes = Array.from({ length: 2000 }, () => randomNumericCode());
      for (const code of codes) expect(code).toMatch(/^\d{6}$/);
      // With 2,000 uniform draws the chance of never seeing a leading zero is 0.9^2000, effectively nil.
      expect(codes.some((code) => code.startsWith('0'))).toBe(true);
      expect(new Set(codes).size).toBeGreaterThan(1900);
    });

    it('honours a requested length', () => {
      for (let i = 0; i < 200; i++) {
        expect(randomNumericCode(8)).toMatch(/^\d{8}$/);
        expect(randomNumericCode(4)).toMatch(/^\d{4}$/);
      }
    });
  });

  describe('safeEqual', () => {
    it('is true only for identical strings', () => {
      expect(safeEqual('a1b2c3', 'a1b2c3')).toBe(true);
      expect(safeEqual('', '')).toBe(true);
      expect(safeEqual('a1b2c3', 'a1b2c4')).toBe(false);
      expect(safeEqual('A1B2C3', 'a1b2c3')).toBe(false);
    });

    it('returns false instead of throwing when lengths differ', () => {
      expect(safeEqual('short', 'longer value')).toBe(false);
      expect(safeEqual('abc', '')).toBe(false);
    });

    it('compares UTF-8 bytes', () => {
      expect(safeEqual('café', 'café')).toBe(true);
      expect(safeEqual('é', 'e')).toBe(false);
      expect(safeEqual('é', 'é')).toBe(false);
    });
  });

  describe('passwords', () => {
    const PASSWORD = 'Solara-Field-2026!';
    let stored: string;

    beforeAll(async () => {
      stored = await hashPassword(PASSWORD);
    });

    /** Replaces one "$"-separated field of a stored hash. */
    const withField = (hash: string, index: number, value: string) => {
      const parts = hash.split('$');
      parts[index] = value;
      return parts.join('$');
    };

    it('stores scrypt parameters, a 16-byte salt and a 64-byte digest', () => {
      expect(stored).toMatch(/^scrypt\$16384\$8\$1\$[A-Za-z0-9+/]+={0,2}\$[A-Za-z0-9+/]+={0,2}$/);
      const [, , , , salt, digest] = stored.split('$');
      expect(Buffer.from(salt, 'base64')).toHaveLength(16);
      expect(Buffer.from(digest, 'base64')).toHaveLength(64);
      expect(stored).not.toContain(PASSWORD);
    });

    it('verifies the right password', async () => {
      await expect(verifyPassword(PASSWORD, stored)).resolves.toBe(true);
    });

    it.each(['Solara-Field-2026', 'solara-field-2026!', 'Solara-Field-2026! ', '', 'Ｓｏｌａｒａ'])('rejects the wrong password %p', async (attempt) => {
      await expect(verifyPassword(attempt, stored)).resolves.toBe(false);
    });

    it('salts every hash, so equal passwords produce different hashes that both verify', async () => {
      const again = await hashPassword(PASSWORD);
      expect(again).not.toBe(stored);
      await expect(verifyPassword(PASSWORD, again)).resolves.toBe(true);
    });

    it('normalises passwords (NFKC) so equivalent Unicode input verifies', async () => {
      const composed = await hashPassword('Café Solara 2026');
      await expect(verifyPassword('Café Solara 2026', composed)).resolves.toBe(true);
      const ascii = await hashPassword('Solara 2026!');
      await expect(verifyPassword('Ｓｏｌａｒａ 2026!', ascii)).resolves.toBe(true);
    });

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['an empty string', ''],
      ['a plain-text password', 'Solara-Field-2026!'],
      ['another algorithm', 'bcrypt$12$8$1$c2FsdHNhbHRzYWx0c2FsdA==$aGFzaGhhc2hoYXNoaGFzaA=='],
      ['too few fields', 'scrypt$16384$8$1$c2FsdHNhbHRzYWx0c2FsdA=='],
    ])('returns false for %s', async (_label, value) => {
      await expect(verifyPassword(PASSWORD, value)).resolves.toBe(false);
    });

    const corruptions: Array<[string, (hash: string) => string]> = [
      ['an empty digest', (hash) => withField(hash, 5, '')],
      ['a truncated digest', (hash) => withField(hash, 5, Buffer.from(hash.split('$')[5], 'base64').subarray(0, 4).toString('base64'))],
      ['an invalid digest encoding', (hash) => withField(hash, 5, '!!!!')],
      ['a non-numeric cost', (hash) => withField(hash, 1, 'abc')],
      ['a cost that is not a power of two', (hash) => withField(hash, 1, '1000')],
      ['a cost beyond the memory limit', (hash) => withField(hash, 1, String(2 ** 20))],
      ['a negative block size', (hash) => withField(hash, 2, '-8')],
      ['an empty salt', (hash) => withField(hash, 4, '')],
      ['a different salt', (hash) => withField(hash, 4, randomBytes(16).toString('base64'))],
      ['an extra field', (hash) => `${hash}$extra`],
    ];

    it.each(corruptions)('fails closed (false, never true or an exception) for a stored hash with %s', async (_label, corrupt) => {
      const value = corrupt(stored);
      await expect(verifyPassword(PASSWORD, value)).resolves.toBe(false);
      await expect(verifyPassword('any other password', value)).resolves.toBe(false);
    });
  });

  describe('passwordProblems (12+ characters, three character classes)', () => {
    it.each(['Solara-Field-2026', 'Abcdefghijk1', 'abcdefghij1!', 'ABCDEFGHIJ1!', 'Abcdefghij!!'])('accepts %p', (password) => {
      expect(passwordProblems(password)).toEqual([]);
    });

    it('requires at least 12 characters', () => {
      expect(passwordProblems('Ab1!Ab1!Ab1')).toEqual([LENGTH_PROBLEM]);
      expect(passwordProblems('Ab1!Ab1!Ab1!')).toEqual([]);
    });

    it.each(['abcdefghijkl', 'abcdefghijk1', 'ABCDEFGHIJK1', '123456789012', '!!!!!!!!!!!!', 'abcdefghijk!'])(
      'requires three character classes: %p',
      (password) => {
        expect(passwordProblems(password)).toEqual([CLASS_PROBLEM]);
      },
    );

    it('reports every problem, length first', () => {
      expect(passwordProblems('short')).toEqual([LENGTH_PROBLEM, CLASS_PROBLEM]);
      expect(passwordProblems('')).toEqual([LENGTH_PROBLEM, CLASS_PROBLEM]);
    });
  });

  describe('encryptSecret / decryptSecret (AES-256-GCM)', () => {
    const KEY = randomBytes(32).toString('base64');
    const OTHER_KEY = randomBytes(32).toString('base64');
    const SECRET = 'JBSWY3DPEHPK3PXP';

    beforeEach(() => {
      overrideConfig({ ENCRYPTION_KEY: KEY });
    });

    afterAll(() => {
      overrideConfig({});
    });

    /** Applies `mutate` to one base64 segment of a v1 payload. */
    const tamper = (payload: string, segment: 1 | 2 | 3, mutate: (bytes: Buffer) => Buffer) => {
      const parts = payload.split('.');
      parts[segment] = mutate(Buffer.from(parts[segment], 'base64')).toString('base64');
      return parts.join('.');
    };
    const flipFirstBit = (bytes: Buffer) => {
      const copy = Buffer.from(bytes);
      copy[0] ^= 0x01;
      return copy;
    };

    it.each([SECRET, '', 'Tēnā koe, Solara ☀ — 13.5 kWh', 'x'.repeat(4096)])('round-trips %#', (plain) => {
      expect(decryptSecret(encryptSecret(plain))).toBe(plain);
    });

    it('produces v1.iv.tag.data with a 12-byte IV and a 16-byte tag', () => {
      const payload = encryptSecret(SECRET);
      const [version, iv, tag, data] = payload.split('.');
      expect(version).toBe('v1');
      expect(Buffer.from(iv, 'base64')).toHaveLength(12);
      expect(Buffer.from(tag, 'base64')).toHaveLength(16);
      expect(Buffer.from(data, 'base64')).toHaveLength(Buffer.byteLength(SECRET));
      expect(payload).not.toContain(SECRET);
    });

    it('uses a fresh IV for every encryption', () => {
      const first = encryptSecret(SECRET);
      const second = encryptSecret(SECRET);
      expect(first).not.toBe(second);
      expect(first.split('.')[1]).not.toBe(second.split('.')[1]);
      expect(decryptSecret(first)).toBe(SECRET);
      expect(decryptSecret(second)).toBe(SECRET);
    });

    it('detects a modified ciphertext', () => {
      expect(() => decryptSecret(tamper(encryptSecret(SECRET), 3, flipFirstBit))).toThrow();
    });

    it('detects a modified authentication tag', () => {
      expect(() => decryptSecret(tamper(encryptSecret(SECRET), 2, flipFirstBit))).toThrow();
    });

    it('detects a modified IV', () => {
      expect(() => decryptSecret(tamper(encryptSecret(SECRET), 1, flipFirstBit))).toThrow();
    });

    it('rejects a truncated authentication tag', () => {
      const payload = encryptSecret(SECRET);
      expect(() => decryptSecret(tamper(payload, 2, (tag) => tag.subarray(0, 4)))).toThrow();
      expect(() => decryptSecret(tamper(payload, 2, (tag) => tag.subarray(0, 12)))).toThrow();
      expect(() => decryptSecret(tamper(payload, 2, () => Buffer.alloc(0)))).toThrow();
    });

    it('rejects ciphertext encrypted under another key', () => {
      overrideConfig({ ENCRYPTION_KEY: OTHER_KEY });
      const foreign = encryptSecret(SECRET);
      overrideConfig({ ENCRYPTION_KEY: KEY });
      expect(() => decryptSecret(foreign)).toThrow();
    });

    it('rejects unknown formats', () => {
      const payload = encryptSecret(SECRET);
      expect(() => decryptSecret(payload.replace(/^v1\./, 'v2.'))).toThrow('Unsupported secret format');
      expect(() => decryptSecret(SECRET)).toThrow('Unsupported secret format');
      expect(() => decryptSecret('')).toThrow('Unsupported secret format');
    });

    it('refuses a key that does not decode to 32 bytes', () => {
      overrideConfig({ ENCRYPTION_KEY: randomBytes(16).toString('base64') });
      expect(() => encryptSecret(SECRET)).toThrow('ENCRYPTION_KEY must decode to 32 bytes');
    });
  });
});
