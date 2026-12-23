import { useEffect, useRef } from 'react';
import portrait from '../../assets/installer-portrait.jpg';
import { prefersReducedMotion } from '../../lib/motion';
import { Stars, Suburb } from './HeroBackdrop';
import { arcPoint, useHeroLayout, type HeroLayout } from './heroLayout';
import { createPainter, FINISHED } from './heroTimeline';

const NAVY = 'var(--color-navy)';
const ORANGE = 'var(--color-orange)';
const PASS = 'var(--color-pass)';
const STCS = 136;

const CHECKPOINTS = [
  { label: 'Selfies', at: 0.22, side: -1 },
  { label: 'Serial numbers', at: 0.36, side: -1 },
  { label: 'Labels', at: 0.5, side: 0 },
  { label: 'Certificate', at: 0.64, side: 1 },
  { label: 'Signatures', at: 0.78, side: 1 },
] as const;

const ORBITS = ['M20 440Q720 -396 1420 440', 'M-50 440Q720 -515 1490 440', 'M-120 440Q720 -634 1560 440'];
const RAYS = Array.from({ length: 12 }, (_, i) => {
  const [cos, sin] = [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)];
  return `M${(36 * cos).toFixed(1)} ${(36 * sin).toFixed(1)}L${(47 * cos).toFixed(1)} ${(47 * sin).toFixed(1)}`;
}).join('');

/** The band the sun follows: two curves that meet at both ends. */
function bridgePath({ arc }: HeroLayout): string {
  const [left, middle, right] = [arc.x, arc.x + arc.width / 2, arc.x + arc.width];
  const control = arc.base - arc.rise / 2;
  return `M${left} ${arc.base}Q${middle} ${control - arc.thickness} ${right} ${arc.base}Q${middle} ${control + arc.thickness} ${left} ${arc.base}z`;
}

const Tick = ({ d }: { d: string }) => <path d={d} fill="none" stroke={PASS} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />;

/** Baselines from the top of the card, and where the two ticks start. */
const CARD_LINES = {
  roomy: { eyebrow: 36, title: 71, rows: [108, 142], rowX: 22, pad: 22 },
  tight: { eyebrow: 32, title: 61, rows: [95, 125], rowX: 22, pad: 22 },
  split: { eyebrow: 27, title: 49, rows: [29, 51], rowX: 178, pad: 16 },
} as const;

function StatusCard({ layout, box, eyebrow, title, rows, moving = false }: { layout: HeroLayout; box: HeroLayout['claim']; eyebrow: string; title: string; rows: readonly [string, string]; moving?: boolean }) {
  const { x, y, width, height } = box;
  const lines = CARD_LINES[layout.cardStyle];
  const split = layout.cardStyle === 'split';
  const textX = x + lines.rowX + (split ? 20 : 28);
  return (
    <g>
      {moving && <rect data-part="ring" x={x - 4} y={y - 4} width={width + 8} height={height + 8} rx={split ? 20 : 26} stroke={ORANGE} strokeWidth={3} />}
      <rect x={x} y={y} width={width} height={height} rx={split ? 16 : 22} fill="#fff" />
      <text x={x + lines.pad} y={y + lines.eyebrow} fontSize={split ? 12 : 13} fill="var(--color-body)">
        {eyebrow}
      </text>
      <text data-part={moving ? 'claim' : undefined} x={x + lines.pad} y={y + lines.title} fontSize={split ? 16 : 18} fontWeight={600} fill={NAVY} className="font-display">
        {title}
      </text>
      {rows.map((row, i) => {
        const rowY = y + lines.rows[i]!;
        return (
          <g key={i}>
            <g data-from={moving ? 0.8 + i * 0.03 : undefined}>
              <Tick d={`M${x + lines.rowX + (split ? 0 : 3)} ${rowY - 4.7}l4 4.2 8-9`} />
            </g>
            <text data-part={moving && i === 1 ? 'stcs' : undefined} x={textX} y={rowY} fontSize={split ? 13 : 14} fontWeight={500} fill={NAVY}>
              {row}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function PhotoRow({ photo, label, value, y, width, from }: { photo: HeroLayout['photo']; label: string; value: string; y: number; width: number; from: number }) {
  const x = photo.x + photo.width - 6 - width;
  return (
    <>
      <text x={photo.x + 6} y={y} fontSize={14} fontWeight={500} fill={NAVY}>
        {label}
      </text>
      <g data-from={from}>
        <rect x={x} y={y - 19} width={width} height={28} rx={14} fill="var(--color-pass-bg)" />
        <text x={x + width / 2} y={y - 0.5} fontSize={13} fontWeight={500} fill={PASS} textAnchor="middle">
          {value}
        </text>
      </g>
    </>
  );
}

function PhotoCard({ layout: { photoCard, photo, face } }: { layout: HeroLayout }) {
  const middle = face.x + face.width / 2;
  const below = photo.y + photo.height;
  return (
    <g>
      <rect {...photoCard} rx="22" fill="#fff" />
      <g clipPath="url(#hero-photo)">
        <image href={portrait} {...photo} preserveAspectRatio="xMidYMid slice" />
        <g data-part="scan" opacity={0}>
          <rect x={photo.x} width={photo.width} height="46" fill="#FFB14D" opacity={0.28} />
          <rect x={photo.x} y="44" width={photo.width} height="3" fill={ORANGE} />
        </g>
      </g>
      <rect {...face} rx="12" stroke="#fff" strokeWidth={2.5} />
      <g data-from={0.34}>
        <rect x={middle - 75} y={below - 39} width="150" height="28" rx="8" fill="#fff" />
        <text x={middle} y={below - 20.5} fontSize={13} fontWeight={500} fill={NAVY} textAnchor="middle">
          Face matches Daniel
        </text>
      </g>
      <PhotoRow photo={photo} label="Job setup selfie" value="On site, 8:42 am" y={below + 29} width={118} from={0.22} />
      <PhotoRow photo={photo} label="Location" value="12 m from address" y={below + 62} width={130} from={0.29} />
    </g>
  );
}

/** Plays the scene while it is on screen. With reduced motion it shows the finished state. */
function useHeroPlayback(layout: HeroLayout) {
  const svg = useRef<SVGSVGElement>(null);
  /** Kept between layouts, so turning a tablet carries on from the same moment. */
  const clock = useRef(0);

  useEffect(() => {
    if (!svg.current) return;
    const paint = createPainter(svg.current, layout, STCS);
    if (prefersReducedMotion()) {
      paint(FINISHED);
      return;
    }
    let request = 0;
    let last = 0;
    const tick = (now: number) => {
      // A long gap (tab in the background, scene off screen) resumes instead of jumping ahead.
      clock.current += last ? Math.min(60, now - last) : 0;
      last = now;
      paint(clock.current);
      request = requestAnimationFrame(tick);
    };
    const start = () => {
      if (request) return;
      last = 0;
      request = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(request);
      request = 0;
    };
    paint(clock.current);
    if (!('IntersectionObserver' in window)) {
      start();
      return stop;
    }
    const observer = new IntersectionObserver((entries) => (entries.at(-1)?.isIntersecting ? start() : stop()));
    observer.observe(svg.current);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [layout]);
  return svg;
}

/** Hero illustration (design: Animated home page), rearranged for tablets and phones so the whole story stays in view. */
export function HeroScene() {
  const layout = useHeroLayout();
  const svg = useHeroPlayback(layout);
  const { width, height, scale, label, suburb } = layout;
  const bridge = bridgePath(layout);
  return (
    <figure aria-label="Example: a solar and battery job with its selfies, serial numbers, labels, certificate and signatures checked, ready to claim" className="overflow-hidden bg-navy">
      <svg key={layout.name} ref={svg} viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: layout.maxWidth }} fill="none" className="mx-auto block w-full overflow-visible font-sans" aria-hidden focusable="false">
        <defs>
          <linearGradient id="hero-sky" x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
            <stop stopColor={NAVY} />
            <stop offset="1" stopColor="#08295C" />
          </linearGradient>
          <linearGradient id="hero-day" x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
            <stop stopColor="#1557B0" />
            <stop offset="1" stopColor="#6FA8E8" />
          </linearGradient>
          <radialGradient id="hero-glow" cx="0" cy="0" r="330" gradientUnits="userSpaceOnUse">
            <stop stopColor="#FFB14D" stopOpacity={0.75} />
            <stop offset=".35" stopColor={ORANGE} stopOpacity={0.28} />
            <stop offset="1" stopColor={ORANGE} stopOpacity={0} />
          </radialGradient>
          <clipPath id="hero-trail">
            <rect data-part="trail-clip" x="0" y="0" width={width} height={height} />
          </clipPath>
          <clipPath id="hero-photo">
            <rect {...layout.photo} rx="14" />
          </clipPath>
        </defs>

        {/* The sky and ground run past the drawing so wider screens stay filled. */}
        <rect x="-1440" width="4320" height={height} fill="url(#hero-sky)" />
        <rect data-part="day" x="-1440" width="4320" height={height} fill="url(#hero-day)" opacity={0.12} />
        <Stars />
        <g stroke="#1B3D73" strokeWidth={1.5} transform={`scale(${width / 1440} ${layout.arc.base / 440})`}>
          {ORBITS.map((d) => (
            <path key={d} d={d} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
        <g data-part="glow">
          <circle r="330" transform={`scale(${scale})`} fill="url(#hero-glow)" />
        </g>
        <path d={bridge} fill="#1B3D73" />
        <g data-part="trail" clipPath="url(#hero-trail)">
          <path d={bridge} fill={ORANGE} />
        </g>
        {CHECKPOINTS.map(({ label: name, at }) => {
          const { x, y } = arcPoint(layout, at);
          return <circle key={name} cx={x} cy={y} r={15 * scale} fill={NAVY} stroke="#4A689A" strokeWidth={2} />;
        })}
        <g data-part="sun">
          <g transform={`scale(${scale})`}>
            <path data-part="rays" d={RAYS} stroke="#FFC46B" strokeWidth={3} strokeLinecap="round" />
            <circle r={27} fill="#FFB02E" />
            <circle r={20} fill="#FFD073" />
          </g>
        </g>
        <g transform={`translate(${suburb.x} ${suburb.y}) scale(${suburb.scale})`}>
          <Suburb />
        </g>
        {CHECKPOINTS.map(({ label: name, at, side }) => {
          const { x, y } = arcPoint(layout, at);
          const fan = label.fanned ? side : 0;
          return (
            <g key={name}>
              <g data-check={at} data-x={x} data-y={y} transform={`translate(${x} ${y})`}>
                <g transform={`scale(${scale})`}>
                  <circle r={20} fill="#fff" />
                  <Tick d="M-7.2.4l4.8 5 9.6-10.8" />
                </g>
              </g>
              <text x={x + fan * 24} y={y - (fan ? 24 : label.offset)} textAnchor={fan < 0 ? 'end' : fan > 0 ? 'start' : 'middle'} fontSize={label.size} fontWeight={600} fill="#fff" className="font-display">
                {name}
              </text>
            </g>
          );
        })}

        {layout.job && <StatusCard layout={layout} box={layout.job} eyebrow="Job SB-2044" title="Solar and battery, Penrith" rows={['Installer accreditation current', 'Electrician licensed in NSW']} />}
        <PhotoCard layout={layout} />
        <StatusCard moving layout={layout} box={layout.claim} eyebrow="REC Registry" title="Ready to claim" rows={['All evidence attached', `${STCS} STCs calculated`]} />
      </svg>
    </figure>
  );
}
