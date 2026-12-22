import { Eyebrow } from '../../components/ui';

const STEPS = [
  ['Sign up', 'Register your business and set permissions for your team.'],
  ['Invite installers', 'Accreditation and licences are checked as people join.'],
  ['Schedule the job', 'The right evidence list is built for solar, battery or both.'],
  ['Capture and check', 'The app checks each photo while the crew is on site.'],
  ['Create STCs', 'Export a complete claim for the REC Registry.'],
] as const;

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="steps-title" className="page-wrap">
      <Eyebrow>How it works</Eyebrow>
      <h2 id="steps-title" className="text-h2">
        From sign-up to STCs in five steps
      </h2>
      <ol className="relative mt-8 grid gap-7 lg:mt-12 lg:grid-cols-5 lg:gap-7">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="relative flex gap-[18px] lg:block">
            {i < STEPS.length - 1 && (
              <svg className="absolute top-[21px] left-11 hidden h-0.5 w-[calc(100%-16px)] lg:block" aria-hidden focusable="false">
                <line x1="0" y1="1" x2="100%" y2="1" stroke="#8FA0BA" strokeWidth="2" strokeDasharray="2 8" strokeLinecap="round" />
              </svg>
            )}
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-navy font-display text-[15px] font-semibold text-white" aria-hidden>
              {i + 1}
            </span>
            <div>
              <h3 className="text-lg leading-[26px] lg:mt-6">{title}</h3>
              <p className="mt-1 lg:max-w-[250px]">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
