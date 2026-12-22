/**
 * Prototype tone classes: g (green / success), y (yellow / warning or waiting), r (red / blocked),
 * b (blue / in progress or info), n (neutral), v (violet / special).
 */
export type Tone = 'g' | 'y' | 'r' | 'b' | 'n' | 'v';

export const TONES: readonly Tone[] = ['g', 'y', 'r', 'b', 'n', 'v'];

/** Readable names for the tones, used in the gallery and documentation. */
export const TONE_NAMES: Record<Tone, string> = {
  g: 'Success',
  y: 'Warning',
  r: 'Danger',
  b: 'Info',
  n: 'Neutral',
  v: 'Special',
};
