/**
 * Bundled breached-password asset (PASSWORD_BREACH_CHECK=local, docs/contracts/auth.md).
 *
 * A compact offline list compiled from the most common entries of public breach corpora that meet the
 * 12-character minimum, plus the base words those passwords are built from. A password is treated as
 * breached when it equals a listed password (ignoring case), or when it is a listed base word followed
 * or preceded only by digits and symbols (e.g. "Password12345!", "2024qwertyuiop"). Sequences of one
 * repeated character or a straight keyboard/number run are also rejected.
 */
export const BREACHED_PASSWORDS: readonly string[] = [
  '123456789012', '1234567890123', '12345678901234', '123456789123', '123123123123', '111111111111', '000000000000',
  '121212121212', '123412341234', '098765432109', '987654321098', '147258369147', '159753159753', '112233445566',
  'qwertyuiop12', 'qwertyuiop123', 'qwertyuiop1234', 'qwerty123456', 'qwerty1234567', '1qaz2wsx3edc', '1qaz2wsx3edc4rfv',
  'zaq12wsxcde3', 'qazwsxedcrfv', 'qweasdzxc123', 'asdfghjkl123', 'asdfghjkl1234', 'zxcvbnm12345', 'qwertyqwerty',
  'password1234', 'password12345', 'password123456', 'password1234567', 'password123!', 'password2020', 'password2021',
  'password2022', 'password2023', 'password2024', 'password2025', 'password2026', 'passwordpassword', 'password!123',
  'p@ssword1234', 'p@ssw0rd1234', 'passw0rd1234', 'pa55word1234', 'mypassword123', 'mypassword1234', 'newpassword123',
  'changeme1234', 'changeme12345', 'letmein12345', 'letmein123456', 'welcome12345', 'welcome123456', 'welcome2024!',
  'iloveyou1234', 'iloveyou12345', 'iloveyouforever', 'ihateyou1234', 'trustno1trustno1', 'administrator', 'administrator1',
  'admin1234567', 'adminadmin123', 'superman1234', 'batman123456', 'spiderman123', 'starwars1234', 'football1234',
  'football12345', 'baseball1234', 'basketball12', 'basketball123', 'soccer123456', 'liverpool123', 'chelsea12345',
  'manchester123', 'arsenal12345', 'princess1234', 'sunshine1234', 'sunshine12345', 'monkey123456', 'dragon123456',
  'shadow123456', 'master123456', 'michael12345', 'jennifer1234', 'jordan231234', 'hunter123456', 'charlie12345',
  'computer1234', 'internet1234', 'whatever1234', 'abcdefghijkl', 'abcdefg12345', 'abc123456789', 'abcd12345678',
  'aaaaaaaaaaaa', 'qqqqqqqqqqqq', 'zzzzzzzzzzzz', 'thequickbrownfox', 'correcthorsebatterystaple', 'iloveyoubaby',
  'australia123', 'australia1234', 'melbourne123', 'melbourne1234', 'sydney123456', 'brisbane1234', 'adelaide1234',
  'perth1234567', 'kangaroo1234', 'solarpanels1', 'solarpower123', 'solarenergy123', 'solara123456', 'solara2026!',
  'summer123456', 'winter123456', 'autumn123456', 'spring123456', 'christmas123', 'birthday1234', 'happyday1234',
  'freedom12345', 'flower123456', 'pokemon12345', 'minecraft123', 'fortnite1234', 'blink1821234', 'matrix123456',
  'mustang12345', 'ferrari12345', 'corvette1234', 'harley123456', 'yankees12345', 'cowboys12345', 'eagles123456',
  'qwerty123qwerty', 'asdfasdfasdf', 'zxczxczxczxc', 'qweqweqweqwe', 'abcabcabcabc', '1q2w3e4r5t6y', '1q2w3e4r5t6y7u',
  'q1w2e3r4t5y6', 'a1b2c3d4e5f6', 'passw0rd!234', 'welcome@1234', 'admin@123456', 'india1234567', 'google123456',
  'samsung12345', 'iphone123456', 'microsoft123', 'linkedin1234', 'facebook1234', 'twitter12345', 'youtube12345',
];

/** Words breached passwords are most often built from (matched with only digits/symbols around them). */
export const BREACHED_BASE_WORDS: readonly string[] = [
  'password', 'passw0rd', 'p@ssword', 'p@ssw0rd', 'pa55word', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'letmein',
  'welcome', 'iloveyou', 'admin', 'administrator', 'changeme', 'monkey', 'dragon', 'football', 'baseball', 'superman',
  'batman', 'master', 'shadow', 'sunshine', 'princess', 'trustno1', 'abc123', 'abcdef', 'solara', 'solar', 'australia',
  'melbourne', 'sydney', 'secret', 'default', 'login', 'user', 'test', 'guest', 'hello', 'freedom', 'whatever',
];

const BREACHED = new Set(BREACHED_PASSWORDS.map((p) => p.toLowerCase()));
const BASE_WORDS = new Set(BREACHED_BASE_WORDS);

const SEQUENCES = ['0123456789012345678901234567890', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnm'];

/** True when the password appears in (or is a trivial variation of) the bundled breached list. */
export function isBreachedPassword(password: string): boolean {
  const lower = password.normalize('NFKC').toLowerCase();
  if (BREACHED.has(lower)) return true;
  // One character repeated.
  if (/^(.)\1+$/.test(lower)) return true;
  // A straight run (forwards or backwards) such as 123456789012 or abcdefghijkl.
  for (const seq of SEQUENCES) {
    if (seq.includes(lower) || [...seq].reverse().join('').includes(lower)) return true;
  }
  // A base word surrounded only by digits and symbols, e.g. "Password12345!" or "2026qwerty!!".
  const core = lower.replace(/^[^a-z]+/, '').replace(/[^a-z]+$/, '');
  if (core && BASE_WORDS.has(core)) return true;
  // The same short word repeated ("qweqweqweqwe").
  return /^(.{2,6})\1+$/.test(lower);
}
