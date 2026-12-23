import { useSyncExternalStore } from 'react';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where everything sits in the hero drawing. Each screen size has its own arrangement of the same scene. */
export interface HeroLayout {
  name: 'compact' | 'medium' | 'wide';
  width: number;
  height: number;
  /** The drawing stops growing at this width, in CSS pixels. */
  maxWidth: number;
  /** The sun's path: `y = base - rise * u * (1 - u)` for u from 0 to 1 across `width`; `spread` widens the gaps between checks. */
  arc: { x: number; width: number; base: number; rise: number; spread: number; thickness: number };
  /** Size of the sun and checks against the wide drawing. */
  scale: number;
  label: { size: number; offset: number; fanned: boolean };
  photoCard: Box;
  photo: Box;
  face: Box;
  job: Box | null;
  claim: Box;
  /** `tight` closes up the card's lines; `split` puts the ticks beside the title. */
  cardStyle: 'roomy' | 'tight' | 'split';
  suburb: { scale: number; x: number; y: number };
}

const WIDE: HeroLayout = {
  name: 'wide',
  width: 1440,
  height: 664,
  maxWidth: 1920,
  arc: { x: 150, width: 1140, base: 440, rise: 1230, spread: 1, thickness: 25 },
  scale: 1,
  label: { size: 17, offset: 34, fanned: true },
  photoCard: { x: 510, y: 200, width: 420, height: 372 },
  photo: { x: 524, y: 214, width: 392, height: 262 },
  face: { x: 652, y: 238, width: 136, height: 192 },
  job: { x: 90, y: 330, width: 290, height: 174 },
  claim: { x: 1060, y: 330, width: 290, height: 174 },
  cardStyle: 'roomy',
  suburb: { scale: 1, x: 0, y: 0 },
};

const MEDIUM: HeroLayout = {
  name: 'medium',
  width: 820,
  height: 610,
  maxWidth: 920,
  arc: { x: 40, width: 740, base: 165, rise: 360, spread: 1.25, thickness: 16 },
  scale: 0.8,
  label: { size: 15, offset: 28, fanned: false },
  photoCard: { x: 40, y: 190, width: 420, height: 314 },
  photo: { x: 52, y: 202, width: 396, height: 222 },
  face: { x: 181, y: 206, width: 138, height: 184 },
  job: { x: 476, y: 190, width: 304, height: 150 },
  claim: { x: 476, y: 354, width: 304, height: 150 },
  cardStyle: 'tight',
  suburb: { scale: 0.57, x: 0, y: 227 },
};

const COMPACT: HeroLayout = {
  name: 'compact',
  width: 390,
  height: 628,
  maxWidth: 460,
  arc: { x: 0, width: 390, base: 132, rise: 300, spread: 1.2, thickness: 11 },
  scale: 0.6,
  label: { size: 12, offset: 20, fanned: false },
  photoCard: { x: 20, y: 152, width: 350, height: 292 },
  photo: { x: 30, y: 162, width: 330, height: 200 },
  face: { x: 138, y: 170, width: 114, height: 158 },
  job: null,
  claim: { x: 20, y: 456, width: 350, height: 68 },
  cardStyle: 'split',
  suburb: { scale: 0.68, x: -596, y: 175 },
};

/** Middle of the sun's path at a point of the timeline (`t` in heroTimeline.ts). */
export function arcPoint({ arc }: HeroLayout, t: number): { x: number; y: number } {
  const u = 0.5 + (t - 0.5) * arc.spread;
  return { x: arc.x + arc.width * u, y: arc.base - arc.rise * u * (1 - u) };
}

const compactScreen = () => window.matchMedia('(max-width: 599.98px)');
const mediumScreen = () => window.matchMedia('(max-width: 1023.98px)');

function subscribe(onChange: () => void): () => void {
  const queries = [compactScreen(), mediumScreen()];
  queries.forEach((q) => q.addEventListener('change', onChange));
  return () => queries.forEach((q) => q.removeEventListener('change', onChange));
}

export function useHeroLayout(): HeroLayout {
  return useSyncExternalStore(subscribe, () => (compactScreen().matches ? COMPACT : mediumScreen().matches ? MEDIUM : WIDE));
}
