import { useCallback, useEffect, useRef, useState } from 'react';
import portrait from '../../assets/installer-portrait.jpg';
import { prefersReducedMotion } from '../../lib/motion';
import { Stars, Suburb } from './HeroBackdrop';
import { createPainter, FINISHED } from './heroTimeline';

const NAVY = 'var(--color-navy)';
const ORANGE = 'var(--color-orange)';
const PASS = 'var(--color-pass)';
const STCS = 136;

const CHECKPOINTS = [
  { label: 'Selfies', at: 0.22, x: 400.8, y: 228.9, anchor: 'end' },
  { label: 'Serial numbers', at: 0.36, x: 560.4, y: 156.6, anchor: 'end' },
  { label: 'Labels', at: 0.5, x: 720, y: 132.5, anchor: 'middle' },
  { label: 'Certificate', at: 0.64, x: 879.6, y: 156.6, anchor: 'start' },
  { label: 'Signatures', at: 0.78, x: 1039.2, y: 228.9, anchor: 'start' },
] as const;
const LABEL_OFFSET = { end: [-24, -24], middle: [0, -34], start: [24, -24] } as const;

const ORBITS = ['M20 440Q720 -396 1420 440', 'M-50 440Q720 -515 1490 440', 'M-120 440Q720 -634 1560 440'];
const BRIDGE = 'M150 440Q720-200 1290 440Q720-150 150 440z';
const RAYS = Array.from({ length: 12 }, (_, i) => {
  const [cos, sin] = [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)];
  return `M${(36 * cos).toFixed(1)} ${(36 * sin).toFixed(1)}L${(47 * cos).toFixed(1)} ${(47 * sin).toFixed(1)}`;
}).join('');

const Tick = ({ d }: { d: string }) => <path d={d} fill="none" stroke={PASS} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />;

function SideCard({ x, eyebrow, title, rows, moving = false }: { x: number; eyebrow: string; title: string; rows: readonly [string, string]; moving?: boolean }) {
  return (
    <g className="hidden lg:block">
      {moving && <rect data-part="ring" x={x - 4} y={326} width={298} height={182} rx={26} stroke={ORANGE} strokeWidth={3} />}
      <rect x={x} y={330} width={290} height={174} rx={22} fill="#fff" />
      <text x={x + 22} y={366} fontSize={13} fill="var(--color-body)">
        {eyebrow}
      </text>
      <text data-part={moving ? 'claim' : undefined} x={x + 22} y={401} fontSize={18} fontWeight={600} fill={NAVY} className="font-display">
        {title}
      </text>
      {rows.map((row, i) => (
        <g key={i}>
          <g data-from={moving ? 0.8 + i * 0.03 : undefined}>
            <Tick d={`M${x + 25} ${433.3 + i * 34}l4 4.2 8-9`} />
          </g>
          <text data-part={moving && i === 1 ? 'stcs' : undefined} x={x + 50} y={438 + i * 34} fontSize={14} fontWeight={500} fill={NAVY}>
            {row}
          </text>
        </g>
      ))}
    </g>
  );
}

function PhotoRow({ label, value, y, x, width, from }: { label: string; value: string; y: number; x: number; width: number; from: number }) {
  return (
    <>
      <text x={530} y={y} fontSize={14} fontWeight={500} fill={NAVY}>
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

/** Plays the scene while it is on screen. With reduced motion it starts paused on the finished state. */
function useHeroPlayback() {
  const svg = useRef<SVGSVGElement>(null);
  const clock = useRef(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());

  useEffect(() => {
    if (!svg.current) return;
    const paint = createPainter(svg.current, STCS);
    if (!playing) {
      if (clock.current === 0) clock.current = FINISHED;
      paint(clock.current);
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
    const observer = new IntersectionObserver(([entry]) => (entry?.isIntersecting ? start() : stop()));
    observer.observe(svg.current);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [playing]);

  const toggle = useCallback(() => {
    setPlaying((p) => {
      if (!p && prefersReducedMotion() && clock.current === FINISHED) clock.current = 0;
      return !p;
    });
  }, []);
  return { svg, playing, toggle };
}

/** Hero illustration (design: Animated home page). Small screens show the middle of the same drawing. */
export function HeroScene() {
  const { svg, playing, toggle } = useHeroPlayback();
  return (
    <div className="relative">
      <figure aria-label="Example: a solar and battery job with its selfies, serial numbers, labels, certificate and signatures checked, ready to claim" className="hero-scene">
        <svg ref={svg} viewBox="0 0 1440 664" fill="none" className="font-sans" aria-hidden focusable="false">
          <defs>
            <linearGradient id="hero-sky" x1="0" y1="0" x2="0" y2="664" gradientUnits="userSpaceOnUse">
              <stop stopColor={NAVY} />
              <stop offset="1" stopColor="#08295C" />
            </linearGradient>
            <linearGradient id="hero-day" x1="0" y1="0" x2="0" y2="664" gradientUnits="userSpaceOnUse">
              <stop stopColor="#1557B0" />
              <stop offset="1" stopColor="#6FA8E8" />
            </linearGradient>
            <radialGradient id="hero-glow" cx="0" cy="0" r="330" gradientUnits="userSpaceOnUse">
              <stop stopColor="#FFB14D" stopOpacity={0.75} />
              <stop offset=".35" stopColor={ORANGE} stopOpacity={0.28} />
              <stop offset="1" stopColor={ORANGE} stopOpacity={0} />
            </radialGradient>
            <clipPath id="hero-trail">
              <rect data-part="trail-clip" x="0" y="0" width="1440" height="664" />
            </clipPath>
            <clipPath id="hero-photo">
              <rect x="524" y="214" width="392" height="262" rx="14" />
            </clipPath>
          </defs>

          {/* The sky and ground run past the drawing so very wide screens stay filled. */}
          <rect x="-1440" width="4320" height="664" fill="url(#hero-sky)" />
          <rect data-part="day" x="-1440" width="4320" height="664" fill="url(#hero-day)" opacity={0.12} />
          <Stars />
          <g stroke="#1B3D73" strokeWidth={1.5}>
            {ORBITS.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          <g data-part="glow">
            <circle r="330" fill="url(#hero-glow)" />
          </g>
          <path d={BRIDGE} fill="#1B3D73" />
          <g data-part="trail" clipPath="url(#hero-trail)">
            <path d={BRIDGE} fill={ORANGE} />
          </g>
          {CHECKPOINTS.map(({ label, x, y }) => (
            <circle key={label} cx={x} cy={y} r={15} fill={NAVY} stroke="#4A689A" strokeWidth={2} />
          ))}
          <g data-part="sun">
            <path data-part="rays" d={RAYS} stroke="#FFC46B" strokeWidth={3} strokeLinecap="round" />
            <circle r={27} fill="#FFB02E" />
            <circle r={20} fill="#FFD073" />
          </g>
          <Suburb />
          {CHECKPOINTS.map(({ label, at, x, y, anchor }) => (
            <g key={label}>
              <g data-check={at} data-x={x} data-y={y} transform={`translate(${x} ${y})`}>
                <circle r={20} fill="#fff" />
                <Tick d="M-7.2.4l4.8 5 9.6-10.8" />
              </g>
              <text x={x + LABEL_OFFSET[anchor][0]} y={y + LABEL_OFFSET[anchor][1]} textAnchor={anchor} fontSize={17} fontWeight={600} fill="#fff" className="font-display">
                {label}
              </text>
            </g>
          ))}

          <SideCard x={90} eyebrow="Job SB-2044" title="Solar and battery, Penrith" rows={['Installer accreditation current', 'Electrician licensed in NSW']} />
          <g>
            <rect x="510" y="200" width="420" height="372" rx="22" fill="#fff" />
            <g clipPath="url(#hero-photo)">
              <image href={portrait} x="524" y="214" width="392" height="262" preserveAspectRatio="xMidYMid slice" />
              <g data-part="scan" opacity={0}>
                <rect x="524" y="0" width="392" height="46" fill="#FFB14D" opacity={0.28} />
                <rect x="524" y="44" width="392" height="3" fill={ORANGE} />
              </g>
            </g>
            <rect x="652" y="238" width="136" height="192" rx="12" stroke="#fff" strokeWidth={2.5} />
            <g data-from={0.34}>
              <rect x="645" y="437" width="150" height="28" rx="8" fill="#fff" />
              <text x="720" y="455.5" fontSize={13} fontWeight={500} fill={NAVY} textAnchor="middle">
                Face matches Daniel
              </text>
            </g>
            <PhotoRow label="Job setup selfie" value="On site, 8:42 am" y={508} x={792} width={118} from={0.22} />
            <PhotoRow label="Location" value="12 m from address" y={544} x={780} width={130} from={0.29} />
          </g>
          <SideCard moving x={1060} eyebrow="REC Registry" title="Ready to claim" rows={['All evidence attached', `${STCS} STCs calculated`]} />
        </svg>
      </figure>
      <button
        type="button"
        onClick={toggle}
        className="absolute right-3 bottom-3 min-h-9 rounded-full border border-white/40 bg-navy/60 px-3.5 text-[13px] leading-none font-medium text-white hover:bg-navy focus-visible:outline-orange lg:top-5 lg:right-[max(24px,calc((100%-1280px)/2))] lg:bottom-auto"
      >
        {playing ? 'Pause animation' : 'Play animation'}
      </button>
    </div>
  );
}
