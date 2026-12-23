import { Plus } from 'lucide-react';
import homeLine from '../../assets/home-line.svg';
import { Eyebrow } from '../../components/ui';
import { HOME_QUESTIONS, type Question } from '../questions';

export function QuestionList({ items, openFirst = false, name }: { items: readonly Question[]; openFirst?: boolean; name: string }) {
  return (
    <div>
      {items.map(({ question, answer }, i) => (
        <details key={question} name={name} open={openFirst && i === 0} className="group border-b border-line">
          <summary className="flex min-h-[70px] list-none items-center justify-between gap-6 py-4 font-display text-lg leading-[26px] font-semibold text-navy [&::-webkit-details-marker]:hidden">
            {question}
            <Plus size={22} strokeWidth={1.8} className="shrink-0 transition-transform group-open:rotate-45" aria-hidden />
          </summary>
          <p className="-mt-1.5 pb-5">{answer}</p>
        </details>
      ))}
    </div>
  );
}

export function Faq() {
  return (
    <section data-rise aria-labelledby="faq-title" className="page-wrap grid gap-6 lg:grid-cols-[minmax(0,500px)_1fr] lg:gap-20">
      <div>
        <Eyebrow>FAQ</Eyebrow>
        <h2 id="faq-title" className="text-h2">
          Common questions
        </h2>
        <img src={homeLine} alt="" width={446} height={220} loading="lazy" className="mt-14 hidden w-[440px] lg:block" />
      </div>
      <QuestionList items={HOME_QUESTIONS} openFirst name="faq" />
    </section>
  );
}
