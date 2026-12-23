import { Check } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import hexNavy from '../../assets/hex-navy.svg';
import serialLabel from '../../assets/serial-label.jpg';
import { Eyebrow } from '../../components/ui';
import { useRunWhenVisible } from '../../lib/motion';

const Done = ({ children }: { children: ReactNode }) => (
  <p className="flex items-center gap-1.5 text-sm leading-[22px] font-medium text-navy">
    <Check size={16} strokeWidth={1.8} className="shrink-0 text-pass" aria-hidden />
    {children}
  </p>
);

const Member = ({ initials, name }: { initials: string; name: string }) => (
  <div className="flex items-center gap-2.5">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-mist text-[13px] font-medium text-navy" aria-hidden>
      {initials}
    </span>
    <p className="text-sm leading-[22px] font-medium text-navy">
      {name}
      <span className="block text-[13px] leading-5 font-normal text-pass">Licence current</span>
    </p>
  </div>
);

const DAYS = [
  ['Mon', 14],
  ['Tue', 15],
  ['Wed', 16],
  ['Thu', 17],
  ['Fri', 18],
] as const;
const JOB_DAY = 17;

/** The pictures are examples of the product's screens, not controls. */
const STEPS: ReadonlyArray<{ title: string; text: string; visual: ReactNode }> = [
  {
    title: 'Sign up',
    text: 'Register your business and add your team.',
    visual: (
      <>
        <div className="text-[13px] leading-5 font-medium">
          ABN
          <p className="mt-1.5 flex h-11 items-center rounded-[10px] border border-line px-[11px] text-sm text-navy">12 345 678 901</p>
        </div>
        <Done>Company found</Done>
      </>
    ),
  },
  {
    title: 'Invite installers',
    text: 'Accreditation and licences are checked as people join.',
    visual: (
      <>
        <Member initials="DC" name="Daniel Cho" />
        <div className="h-px bg-line" />
        <Member initials="MT" name="Mei Tan" />
      </>
    ),
  },
  {
    title: 'Schedule the job',
    text: 'The evidence list is built to suit solar, battery or both.',
    visual: (
      <>
        <div className="text-[13px] leading-5">
          <p className="font-medium">December 2026</p>
          <div className="mt-2.5 grid grid-cols-5 text-center">
            {DAYS.map(([day, date]) => (
              <div key={day}>
                {day}
                <span className={`mx-auto mt-1 grid h-8 w-8 place-items-center rounded-full text-sm font-medium text-navy ${date === JOB_DAY ? 'bg-orange' : ''}`}>{date}</span>
              </div>
            ))}
          </div>
        </div>
        <Done>Solar and battery</Done>
      </>
    ),
  },
  {
    title: 'Capture and check',
    text: 'Photos are checked while the crew is on site.',
    visual: (
      <>
        <img src={serialLabel} alt="" width={600} height={450} loading="lazy" className="mb-2 h-[104px] min-h-0 w-full rounded-[10px] object-cover" />
        <Done>Serial number matches</Done>
      </>
    ),
  },
  {
    title: 'Create STCs',
    text: 'Export a complete claim for the REC Registry.',
    visual: (
      <>
        <p className="flex items-end gap-2">
          <span className="font-display text-[30px] leading-[38px] font-semibold tracking-[-0.4px] text-navy">136</span>
          <span className="pb-1">STCs</span>
        </p>
        <div className="space-y-2">
          <Done>Evidence complete</Done>
          <Done>Ready to export</Done>
        </div>
      </>
    ),
  },
];

const number = 'grid h-11 w-11 shrink-0 place-items-center rounded-full bg-orange font-display text-base font-semibold text-navy';

/** The sun runs along the steps and lights each number as it passes (keyframes in site.css). */
function Track() {
  const ref = useRef<HTMLDivElement>(null);
  useRunWhenVisible(ref);
  return (
    <div ref={ref} className="relative mb-6 hidden h-11 xl:block" aria-hidden>
      <div className="absolute inset-x-0 top-[21px] h-[3px] rounded-sm bg-navy-soft" />
      <div className="track-line absolute top-[21px] left-0 h-[3px] w-[calc(100%-26px)] rounded-sm bg-orange" />
      <svg viewBox="-26 -26 52 52" className="track-sun absolute -top-1 left-[calc(100%-52px)] h-[52px] w-[52px]" fill="none" focusable="false">
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d="M18 0h6" transform={`rotate(${i * 30})`} stroke="#FFC46B" strokeWidth={2.4} strokeLinecap="round" />
        ))}
        <circle r={13} fill="#FFB02E" />
        <circle r={9} fill="#FFD073" />
      </svg>
      <div className="relative grid grid-cols-5 gap-5">
        {STEPS.map(({ title }, i) => (
          // The delay is when the sun reaches this number on its 3.2 second run.
          <span key={title} className={`track-stop ${number}`} style={{ animationDelay: `${40 + i * 663}ms` }}>
            {i + 1}
          </span>
        ))}
      </div>
    </div>
  );
}

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="steps-title" className="relative overflow-hidden bg-navy py-[72px] text-on-navy lg:py-[120px]">
      <img src={hexNavy} alt="" className="absolute -top-[260px] left-[calc(50%+350px)] hidden w-[400px] lg:block" />
      <div className="page-wrap relative">
        <Eyebrow className="text-white">How it works</Eyebrow>
        <h2 id="steps-title" className="text-h2 text-white">
          From sign-up to STCs in five steps
        </h2>
        <div className="mt-8 lg:mt-14">
          <Track />
          <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-5 xl:gap-5">
            {STEPS.map(({ title, text, visual }, i) => (
              <li key={title} data-rise className="flex flex-col gap-5 rounded-[20px] bg-navy-soft p-4 pb-6 md:last:col-span-2 xl:last:col-span-1">
                <div className="flex h-[172px] flex-col justify-between rounded-xl bg-white p-3.5 text-body">{visual}</div>
                <div className="flex gap-3.5">
                  <span className={`${number} xl:hidden`} aria-hidden>
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-lg leading-[26px] text-white">{title}</h3>
                    <p className="mt-1.5">{text}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
