import { Check } from 'lucide-react';
import { ButtonLink, Eyebrow } from '../../components/ui';
import { HeroScene } from './HeroScene';

export function Hero() {
  return (
    <section aria-labelledby="hero-title">
      <HeroScene />
      <div className="page-wrap grid gap-5 pt-9 lg:grid-cols-[minmax(0,720px)_440px] lg:justify-between lg:gap-12 lg:pt-10">
        <div>
          <Eyebrow>AI-enabled compliance cloud</Eyebrow>
          <h1 id="hero-title" className="mt-6 text-[34px] leading-[41px] tracking-[-0.6px] md:text-[48px] md:leading-[56px] xl:text-[58px] xl:leading-[66px] xl:tracking-[-1.2px]">
            Fix claim problems before the installer leaves site
          </h1>
        </div>
        <div className="lg:pt-9">
          <p className="md:text-lg md:leading-[30px]">SolaraBridge checks photos, serial numbers and paperwork as they’re captured, so solar and battery jobs reach the REC Registry with their evidence in order.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink to="/#book-a-demo">Book a demo</ButtonLink>
            <ButtonLink to="/#how-it-works" variant="secondary">
              See how it works
            </ButtonLink>
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm leading-[22px] font-medium">
            {['Solar PV', 'Batteries', 'Solar water heaters'].map((c) => (
              <li key={c} className="flex items-center gap-2">
                <Check size={16} strokeWidth={1.8} className="text-navy" aria-hidden />
                {c}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
