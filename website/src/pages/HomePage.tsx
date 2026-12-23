import { useRef } from 'react';
import { useRise } from '../lib/motion';
import { usePage } from '../lib/usePage';
import { AiChecks } from './home/AiChecks';
import { BookDemo } from './home/BookDemo';
import { Evidence } from './home/Evidence';
import { Faq } from './home/Faq';
import { Hero } from './home/Hero';
import { HowItWorks } from './home/HowItWorks';
import { InstallerApp } from './home/InstallerApp';
import { WhoItIsFor } from './home/WhoItIsFor';

/** Home page (design: SolaraBridge - Animated home page). Job details inside the illustrations are examples. */
export function HomePage() {
  usePage();
  const sections = useRef<HTMLDivElement>(null);
  useRise(sections);
  return (
    <>
      <Hero />
      <div ref={sections} className="space-y-[72px] py-[72px] lg:space-y-[120px] lg:py-[120px]">
        <Evidence />
        <AiChecks />
        <HowItWorks />
        <InstallerApp />
        <WhoItIsFor />
        <Faq />
        <BookDemo />
      </div>
    </>
  );
}
