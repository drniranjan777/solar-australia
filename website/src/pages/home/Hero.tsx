import { Check } from 'lucide-react';
import { PhotoCheck } from '../../components/PhotoCheck';
import { ButtonLink, Eyebrow, TickRow } from '../../components/ui';

const CHECKPOINTS = [
  { label: 'Selfies', x: 304, y: 227 },
  { label: 'Serial numbers', x: 463, y: 148 },
  { label: 'Labels', x: 622, y: 122 },
  { label: 'Certificate', x: 781, y: 148 },
  { label: 'Signatures', x: 940, y: 227 },
] as const;

const ARCS = ['M-10 440Q640 -384 1290 440', 'M-65 440Q640 -477.5 1345 440', 'M-120 440Q640 -571 1400 440', 'M-175 440Q640 -664.5 1455 440'];

function BridgeArt() {
  return (
    <svg viewBox="0 0 1280 600" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 hidden h-full w-full md:block" aria-hidden focusable="false">
      <g stroke="var(--color-navy-line)" strokeWidth={1.5} fill="none">
        {ARCS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <path fill="var(--color-orange)" d="M110 440Q640-180 1170 440Q640-136 110 440z" />
      {CHECKPOINTS.map(({ label, x, y }) => (
        <g key={label}>
          <circle cx={x + 18} cy={y + 18} r={18} fill="#fff" />
          <path d="M20 6 9 17l-5-5" transform={`translate(${x + 8} ${y + 8}) scale(0.8333)`} stroke="var(--color-pass)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <text x={x + 18} y={y - 19} textAnchor="middle" fill="#fff" className="font-display text-[15px] font-semibold">
            {label}
          </text>
        </g>
      ))}
    </svg>
  );
}

function SideCard({ eyebrow, title, rows, className }: { eyebrow: string; title: string; rows: string[]; className: string }) {
  return (
    <div className={`absolute top-[372px] hidden h-[176px] w-[290px] rounded-[22px] bg-white p-[22px] xl:block ${className}`}>
      <p className="text-[13px] leading-[22px]">{eyebrow}</p>
      <p className="mt-3.5 font-display text-lg leading-[26px] font-semibold text-navy">{title}</p>
      <div className="mt-2.5 space-y-3.5">
        {rows.map((r) => (
          <TickRow key={r}>{r}</TickRow>
        ))}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-navy">
      <span>{label}</span>
      <span className="rounded-full bg-pass-bg px-[11px] text-[13px] leading-7 text-pass">{value}</span>
    </div>
  );
}

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="page-wrap pt-10 lg:pt-[74px]">
      <div className="grid gap-6 lg:grid-cols-[1fr_440px] lg:items-end lg:gap-12">
        <div>
          <Eyebrow>AI-enabled compliance cloud</Eyebrow>
          <h1 id="hero-title" className="max-w-[760px] text-[38px] leading-[46px] tracking-[-0.8px] md:text-[48px] md:leading-[56px] xl:text-[58px] xl:leading-[66px] xl:tracking-[-1.2px]">
            Fix claim problems before the installer leaves site
          </h1>
        </div>
        <div>
          <p className="text-lead">SolaraBridge checks photos, serial numbers and paperwork as they’re captured, so solar and battery jobs reach the REC Registry with their evidence in order.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <ButtonLink to="/#book-a-demo">Book a demo</ButtonLink>
            <ButtonLink to="/#how-it-works" variant="secondary">
              See how it works
            </ButtonLink>
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm leading-[22px]">
            {['Solar PV', 'Batteries', 'Solar water heaters'].map((c) => (
              <li key={c} className="flex items-center gap-2">
                <Check size={16} strokeWidth={1.8} className="text-navy" aria-hidden />
                {c}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <figure aria-label="Example: a solar and battery job with its selfies, serial numbers, labels, certificate and signatures checked, ready to claim" className="relative mt-9 overflow-hidden rounded-[28px] bg-navy p-4 md:h-[600px] md:rounded-[36px] md:p-0 lg:mt-[58px]">
        <BridgeArt />
        <SideCard className="left-10" eyebrow="Job SB-2044" title="Solar and battery, Penrith" rows={['Installer accreditation current', 'Electrician licensed in NSW']} />
        <PhotoCheck className="relative mx-auto max-w-[420px] md:absolute md:top-[206px] md:left-1/2 md:w-[420px] md:-translate-x-1/2">
          <div className="space-y-2 pt-3.5 pb-1">
            <Row label="Job setup selfie" value="On site, 8:42 am" />
            <Row label="Location" value="12 m from address" />
          </div>
        </PhotoCheck>
        <SideCard className="right-10" eyebrow="REC Registry" title="Ready to claim" rows={['All evidence attached', '136 STCs calculated']} />
        <ul className="mt-5 space-y-3 px-2.5 pb-3 md:hidden">
          {CHECKPOINTS.map(({ label }) => (
            <li key={label} className="flex items-center gap-2.5 text-sm text-white">
              <Check size={18} strokeWidth={1.8} className="text-orange" aria-hidden />
              {label} checked
            </li>
          ))}
        </ul>
      </figure>
    </section>
  );
}
