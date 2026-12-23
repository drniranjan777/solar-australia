/**
 * What one browser may ask of Google in a day. Every call is billable, so this stops a fault or a forgotten tab
 * from running up the bill; normal work stays far below it. It is a safety net only: the binding limits are the
 * daily quotas in Google Cloud (docs/deployment/GOOGLE_MAPS_COSTS.md).
 */
export const DAILY_LIMITS = { map: 60, search: 200, details: 40 } as const;
export type GoogleCall = keyof typeof DAILY_LIMITS;

const KEY = 'solara.google-usage';
type Usage = Record<GoogleCall, number> & { day: string };

// Also kept in memory, for browsers that refuse storage.
let memory: Usage | null = null;

function today(): Usage {
  const now = new Date();
  const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  let saved: Usage | null = memory;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Usage | null;
    if (stored) saved = stored;
  } catch {
    // Unreadable: the count in memory applies.
  }
  const count = (call: GoogleCall) => (saved?.day === day && Number.isFinite(saved[call]) ? saved[call] : 0);
  return { day, map: count('map'), search: count('search'), details: count('details') };
}

/** Counts one call; false when today's limit is used up and the call must not be made. */
export function takeGoogleCall(call: GoogleCall): boolean {
  const usage = today();
  if (usage[call] >= DAILY_LIMITS[call]) return false;
  usage[call] += 1;
  memory = usage;
  try {
    localStorage.setItem(KEY, JSON.stringify(usage));
  } catch {
    // Counted in memory only.
  }
  return true;
}
