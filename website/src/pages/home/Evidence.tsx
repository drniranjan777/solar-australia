import { BadgeCheck, BatteryCharging, Camera, FileCheck, PenLine, ScanBarcode, type LucideIcon } from 'lucide-react';
import { Eyebrow } from '../../components/ui';

const ITEMS: ReadonlyArray<readonly [LucideIcon, string, string]> = [
  [Camera, 'On-site selfies', 'Job setup, mid-installation, and testing and commissioning.'],
  [ScanBarcode, 'Serial numbers', 'Panels, batteries and inverters, matched to the job.'],
  [BatteryCharging, 'Battery labels', 'Geotagged photos of critical labelling, required since 1 March 2026.'],
  [FileCheck, 'Electrical certificate', 'Read automatically and compared with the testing date.'],
  [PenLine, 'Written statements', 'Signed by the designer, installer and retailer.'],
  [BadgeCheck, 'Accreditation', 'SAA numbers and electrician licences, checked by state.'],
];

export function Evidence() {
  return (
    <section id="platform" aria-labelledby="evidence-title" className="page-wrap grid gap-10 lg:grid-cols-[minmax(0,500px)_1fr] lg:gap-20">
      <div>
        <Eyebrow>Evidence</Eyebrow>
        <h2 id="evidence-title" className="text-h2 max-w-[480px]">
          You can’t go back for a missed photo
        </h2>
        <p className="text-lead mt-5">Installers aren’t allowed to return after the job to take evidence photos. SolaraBridge guides the team through each one on the day.</p>
      </div>
      <ul className="grid content-start gap-x-8 gap-y-8 sm:grid-cols-2">
        {ITEMS.map(([Icon, title, text]) => (
          <li key={title} className="flex gap-[18px]">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-peach text-navy">
              <Icon size={24} strokeWidth={1.8} aria-hidden />
            </span>
            <div>
              <h3 className="text-lg leading-[26px]">{title}</h3>
              <p className="mt-0.5 sm:max-w-[260px]">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
