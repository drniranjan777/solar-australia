import { ContentPage } from '../components/ContentPage';
import { ButtonLink } from '../components/ui';
import { usePage } from '../lib/usePage';
import { QuestionList } from './home/Faq';
import { HELP_GROUPS } from './questions';

export default function HelpPage() {
  usePage('Help centre');
  return (
    <ContentPage eyebrow="Help centre" title="How can we help?" lead="Short answers to common questions. If yours isn’t here, contact us.">
      <div className="space-y-12">
        {HELP_GROUPS.map((g) => (
          <section key={g.id} id={g.id} aria-labelledby={`${g.id}-title`}>
            <h2 id={`${g.id}-title`} className="text-[28px] leading-9 tracking-[-0.4px]">
              {g.title}
            </h2>
            <QuestionList items={g.items} name={g.id} />
          </section>
        ))}
        <section className="rounded-[28px] bg-panel p-6 md:p-9">
          <h2 className="text-[22px] leading-[30px]">Still stuck?</h2>
          <p className="mt-2 mb-6">Tell us what happened and we’ll reply by email.</p>
          <ButtonLink to="/contact">Contact us</ButtonLink>
        </section>
      </div>
    </ContentPage>
  );
}
