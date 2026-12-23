import { ArrowRight, FileCheck, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import serialLabel from '../../assets/serial-label.jpg';
import { Eyebrow } from '../../components/ui';

function Tile({ title, text, className, children, dark = false }: { title: string; text: string; className: string; children: ReactNode; dark?: boolean }) {
  return (
    <article data-rise className={`flex flex-col justify-between gap-8 rounded-[28px] p-6 md:p-9 lg:min-h-[430px] ${className}`}>
      <div>
        <h3 className={`text-[22px] leading-[30px] tracking-[-0.2px] ${dark ? 'text-white' : ''}`}>{title}</h3>
        <p className={`mt-2.5 max-w-[470px] ${dark ? 'text-on-navy' : ''}`}>{text}</p>
      </div>
      {children}
    </article>
  );
}

const FORM_FIELDS = [
  ['Certificate number', 'CES-448120'],
  ['Testing date', '14 December 2026'],
  ['Electrician licence', 'NSW 284119C'],
  ['System size', '6.6 kW'],
] as const;

export function AiChecks() {
  return (
    <section aria-labelledby="ai-title" className="page-wrap">
      <Eyebrow>AI checks</Eyebrow>
      <h2 id="ai-title" className="text-h2">
        AI that shows its working
      </h2>
      <div className="mt-8 grid gap-5 lg:mt-12 lg:grid-cols-[500fr_240fr_500fr]">
        <Tile className="bg-panel lg:col-span-2" title="Reads serial numbers from the photo" text="Every number is compared with the job sheet. You see both, and you decide.">
          <div className="grid gap-5 sm:grid-cols-[minmax(0,300px)_minmax(0,1fr)] sm:items-end">
            <img src={serialLabel} alt="Serial number label with a barcode on a solar panel" width={600} height={450} loading="lazy" className="w-full rounded-2xl" />
            <div className="text-sm leading-[22px]">
              <p className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-xl bg-white px-4">
                Photo reads <span className="font-medium text-navy">LX7721-0418</span>
              </p>
              <p className="mt-2.5 flex min-h-12 flex-wrap items-center justify-between gap-x-3 rounded-xl bg-fail-bg px-4">
                Job sheet says <span className="font-medium text-navy">LX7721-0481</span>
              </p>
              <p className="mt-2.5">Two digits are swapped. Use the photo number?</p>
              {/* Part of the example screen, not a control. */}
              <span className="mt-2.5 inline-flex min-h-12 items-center rounded-[10px] bg-orange px-[22px] font-display text-[15px] font-semibold text-navy">Use photo number</span>
            </div>
          </div>
        </Tile>

        <Tile dark className="bg-navy" title="Answers with the source attached" text="Ask about a job in plain English.">
          <div className="text-sm leading-[22px]">
            <p className="ml-auto w-fit max-w-[300px] rounded-[18px] bg-orange px-4 py-4 text-navy">Why is job SB-2040 on hold?</p>
            <div className="mt-3 rounded-[18px] bg-navy-soft p-[18px] text-white">
              <p>The electrical certificate shows testing on 15 December. The commissioning selfie was taken on 16 December.</p>
              <p className="mt-2 flex items-center gap-2 font-medium">
                <FileCheck size={18} strokeWidth={1.8} className="text-orange" aria-hidden />
                Certificate, page 1
              </p>
            </div>
          </div>
        </Tile>

        <Tile className="bg-peach" title="Tells you when rules change" text="See which scheduled jobs a change affects.">
          <div className="rounded-[20px] bg-white p-5 text-sm leading-[22px]">
            <p className="flex flex-wrap items-center justify-between gap-2 font-medium text-navy">
              Battery STC factor <span className="rounded-full bg-peach px-[11px] text-[13px] leading-7 font-normal">From 1 Jan 2027</span>
            </p>
            <p className="mt-4 flex items-center gap-4 font-display text-[30px] leading-9 font-semibold tracking-[-0.4px]">
              6.8 <ArrowRight size={24} strokeWidth={1.8} aria-label="changes to" /> <span className="text-navy">5.7</span>
            </p>
            <p className="mt-3">4 scheduled jobs are affected</p>
          </div>
        </Tile>

        <Tile className="bg-mist lg:col-span-2" title="Fills forms from your documents" text="Upload a certificate or quote. SolaraBridge fills the fields and marks what it filled.">
          <dl className="grid gap-x-3.5 gap-y-3 rounded-[20px] bg-white p-5 sm:grid-cols-2">
            {FORM_FIELDS.map(([label, value]) => (
              <div key={label}>
                <dt className="text-[13px] leading-[22px]">{label}</dt>
                <dd className="mt-1 flex h-[46px] items-center justify-between rounded-[10px] border border-line px-3.5 text-sm text-navy">
                  {value}
                  <Sparkles size={16} strokeWidth={1.8} className="text-orange" aria-label="Filled from your document" />
                </dd>
              </div>
            ))}
          </dl>
        </Tile>
      </div>
    </section>
  );
}
