import type { ReactNode } from 'react';
import portrait from '../assets/installer-portrait.jpg';

/** The "live photo check" card: the installer's photo with the detected face, and rows below it. */
export function PhotoCheck({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[22px] bg-white p-3.5 ${className}`}>
      <div className="relative aspect-[392/262] overflow-hidden rounded-[14px] bg-mist">
        <img src={portrait} alt="Installer in a white hard hat in front of solar panels" width={760} height={508} className="h-full w-full object-cover" />
        <span className="absolute top-[9.2%] left-[32.7%] h-[73.3%] w-[34.7%] rounded-xl border-2 border-white" aria-hidden />
        <span className="absolute bottom-[5.3%] left-1/2 -translate-x-1/2 rounded-lg bg-white px-2.5 py-0.5 text-[13px] leading-[22px] whitespace-nowrap text-navy">Face matches Daniel</span>
      </div>
      <div className="px-1.5">{children}</div>
    </div>
  );
}
