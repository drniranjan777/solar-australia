import { ContentPage } from '../components/ContentPage';
import { ButtonLink } from '../components/ui';
import { usePage } from '../lib/usePage';

export default function NotFoundPage() {
  usePage('Page not found', { noindex: true });
  return (
    <ContentPage eyebrow="Page not found" title="We can’t find that page" lead="The address may be wrong, or the page may have moved.">
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/">Go to the home page</ButtonLink>
        <ButtonLink to="/help" variant="secondary">
          Help centre
        </ButtonLink>
      </div>
    </ContentPage>
  );
}
