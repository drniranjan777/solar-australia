/** One frame of the hero scene: the sun crosses the arc and each evidence check is ticked as it passes. */

import { arcPoint, type HeroLayout } from './heroLayout';

const RUN = 7500;
const HOLD = 5000;
const FADE = 700;
/** Where the sun starts and stops along the arc (0 to 1). */
const START = 0.1;
const END = 0.87;

/** Clock value at which the scene shows its finished state. */
export const FINISHED = RUN;

export interface Frame {
  /** Position of the sun along the arc, 0 to 1. */
  t: number;
  /** 1 while the scene is lit; fades at both ends of the loop. */
  live: number;
}

const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x));
const ease = (x: number) => 1 - (1 - x) ** 3;

export function frameAt(clock: number): Frame {
  const c = clock % (RUN + HOLD + FADE);
  if (c < RUN) return { t: START + (END - START) * (c / RUN), live: clamp(c / 500) };
  if (c < RUN + HOLD) return { t: END, live: 1 };
  return { t: END, live: 1 - (c - RUN - HOLD) / FADE };
}

/** Finds the moving parts once, then draws any frame. `count` is the STC total the counter ends on. */
export function createPainter(svg: SVGSVGElement, layout: HeroLayout, count: number): (clock: number) => void {
  const one = (name: string) => svg.querySelector<SVGElement>(`[data-part="${name}"]`)!;
  const all = (selector: string) => [...svg.querySelectorAll<SVGElement>(selector)];
  const [sun, rays, glow, day, stars, trail, trailClip, scan, ring, claim, stcs] = (['sun', 'rays', 'glow', 'day', 'stars', 'trail', 'trail-clip', 'scan', 'ring', 'claim', 'stcs'] as const).map(one) as [
    SVGElement, SVGElement, SVGElement, SVGElement, SVGElement, SVGElement, SVGElement, SVGElement, SVGElement, SVGElement, SVGElement,
  ];
  const checks = all('[data-check]').map((el) => ({ el, at: Number(el.dataset.check), x: Number(el.dataset.x), y: Number(el.dataset.y) }));
  const fades = all('[data-from]').map((el) => ({ el, from: Number(el.dataset.from) }));
  const panels = all('[data-panel]').map((el) => ({ el, x: layout.suburb.x + Number(el.dataset.panel) * layout.suburb.scale }));

  return (clock) => {
    const { t, live } = frameAt(clock);
    const { x, y } = arcPoint(layout, t);
    const daylight = Math.sin(Math.PI * clamp((t - START) / (1 - START * 2)));

    for (const part of [sun, glow]) {
      part.setAttribute('transform', `translate(${x} ${y})`);
      part.style.opacity = String(live);
    }
    rays.setAttribute('transform', `rotate(${(clock / 90) % 360})`);
    day.style.opacity = String(0.1 + 0.42 * daylight * live);
    stars.style.opacity = String(1 - 0.95 * daylight * live);
    trailClip.setAttribute('width', String(Math.max(0, x)));
    trail.style.opacity = String(live);

    for (const c of checks) {
      const shown = ease(clamp((t - c.at + 0.012) / 0.035)) * live;
      const scale = shown * (1 + 0.35 * Math.sin(Math.PI * clamp((t - c.at) / 0.07)));
      c.el.style.opacity = String(shown);
      c.el.setAttribute('transform', `translate(${c.x} ${c.y}) scale(${scale})`);
    }
    for (const f of fades) f.el.style.opacity = String(ease(clamp((t - f.from) / 0.04)) * live);
    for (const p of panels) {
      const d = (x - p.x) / layout.width;
      p.el.style.fillOpacity = String((0.06 + 0.24 * clamp(d * 9 + 1) + 0.62 * Math.exp(-((d * 7) ** 2))) * live + 0.05 * (1 - live));
    }

    const scanned = clamp((t - 0.12) / 0.2);
    scan.style.opacity = scanned > 0 && scanned < 1 && live === 1 ? '1' : '0';
    scan.setAttribute('transform', `translate(0 ${layout.photo.y - 14 + (layout.photo.height + 14) * scanned})`);

    const ready = t >= 0.83 && live > 0.5;
    ring.style.opacity = String(ready ? live : 0);
    const claimText = ready ? 'Ready to claim' : 'Checking evidence';
    if (claim.textContent !== claimText) claim.textContent = claimText;
    const stcText = `${Math.round(count * clamp((t - 0.4) / 0.42) * live)} STCs calculated`;
    if (stcs.textContent !== stcText) stcs.textContent = stcText;
  };
}
