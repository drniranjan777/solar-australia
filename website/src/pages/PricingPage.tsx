import { useWebsiteConfig } from '../app/config';
import { ContentPage } from '../components/ContentPage';
import { Button, ButtonLink, Notice, TickRow } from '../components/ui';
import { usePage } from '../lib/usePage';

const money = (cents: number) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);

/** Prices come from the live subscription plans, and only while Super Admin has turned them on for the website. */
export default function PricingPage() {
  usePage('Pricing');
  const { config, failed, retry } = useWebsiteConfig();
  const plans = config?.plans ?? [];

  if (!config) {
    return (
      <ContentPage eyebrow="Pricing" title="Pricing">
        {failed ? (
          <div className="space-y-4">
            <Notice>We couldn’t load our prices. Check your connection and try again.</Notice>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status">Loading…</p>
        )}
      </ContentPage>
    );
  }
  if (!plans.length) {
    return (
      <ContentPage eyebrow="Pricing" title="Pricing that suits the jobs you do" lead="Tell us how many jobs you do each month and what you install. We’ll go through the options in your demo.">
        <ButtonLink to="/#book-a-demo">Book a demo</ButtonLink>
      </ContentPage>
    );
  }
  return (
    <ContentPage eyebrow="Pricing" title="Choose a plan for the jobs you do" lead="Prices are in Australian dollars." width="">
      <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {plans.map((p) => (
          <li key={`${p.name}-${p.billingCycle}`} className="flex flex-col rounded-[28px] bg-panel p-6 md:p-9">
            <h2 className="text-[22px] leading-[30px]">{p.name}</h2>
            <p className="mt-4 text-sm">
              <span className="font-display text-[40px] leading-[48px] font-semibold tracking-[-0.6px] text-navy">{money(p.priceCents)}</span> {p.billingCycle === 'annual' ? 'a year' : 'a month'}
            </p>
            <div className="mt-6 flex-1 space-y-3">
              <TickRow>{p.userLimit === null ? 'Unlimited users' : `Up to ${p.userLimit} ${p.userLimit === 1 ? 'user' : 'users'}`}</TickRow>
              {p.includedUnits > 0 && <TickRow>{`${p.includedUnits} jobs included`}</TickRow>}
              {p.pvRateCents !== null && <TickRow>{`${money(p.pvRateCents)} for each extra solar job`}</TickRow>}
              {p.batteryRateCents !== null && <TickRow>{`${money(p.batteryRateCents)} for each extra battery job`}</TickRow>}
            </div>
            <ButtonLink to="/#book-a-demo" className="mt-8">
              Book a demo
            </ButtonLink>
          </li>
        ))}
      </ul>
    </ContentPage>
  );
}
