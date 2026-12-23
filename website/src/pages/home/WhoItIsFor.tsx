import { Briefcase, ShieldCheck, Sun, type LucideIcon } from 'lucide-react';
import { Eyebrow } from '../../components/ui';

const GROUPS: ReadonlyArray<readonly [LucideIcon, string, string]> = [
  [Briefcase, 'Solar retailers', 'Schedule crews, track every job, and create claims from one place.'],
  [Sun, 'Installers and electricians', 'Know what’s needed before you arrive, and that it’s done before you go.'],
  [ShieldCheck, 'Compliance teams', 'Review only the jobs with a problem. Permissions keep access tidy.'],
];

export function WhoItIsFor() {
  return (
    <section aria-labelledby="who-title" className="page-wrap">
      <Eyebrow>Who it is for</Eyebrow>
      <h2 id="who-title" className="text-h2">
        Built for everyone on the job
      </h2>
      <ul className="mt-8 grid gap-8 md:grid-cols-3 lg:mt-[52px] lg:gap-12">
        {GROUPS.map(([Icon, title, text]) => (
          <li key={title} data-rise>
            <Icon size={32} strokeWidth={1.8} className="text-orange" aria-hidden />
            <h3 className="mt-5 text-lg leading-[26px]">{title}</h3>
            <p className="mt-1.5 max-w-[395px]">{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
