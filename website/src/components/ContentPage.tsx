import type { ReactNode } from 'react';
import { Eyebrow } from './ui';

export function ContentPage({ eyebrow, title, lead, children, width = 'max-w-[760px]' }: { eyebrow: string; title: string; lead?: ReactNode; children: ReactNode; width?: string }) {
  return (
    <div className="page-wrap pt-10 pb-[72px] lg:pt-20 lg:pb-[120px]">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h1 className="max-w-[760px] text-[34px] leading-[42px] tracking-[-0.6px] md:text-[48px] md:leading-[56px] md:tracking-[-1px]">{title}</h1>
      {lead && <p className="text-lead mt-4 max-w-[640px]">{lead}</p>}
      <div className={`mt-10 lg:mt-14 ${width}`}>{children}</div>
    </div>
  );
}
