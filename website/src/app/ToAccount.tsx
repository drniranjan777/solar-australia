import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { Button } from '../components/ui';
import { goTo } from '../lib/navigate';
import { usePage } from '../lib/usePage';
import { useWebsiteConfig } from './config';

/** Company accounts live on the Company Admin host. Old website addresses and emailed links continue there. */
export function ToAccount() {
  usePage('Sign in', { noindex: true });
  const { config, failed, retry } = useWebsiteConfig();
  const { pathname, search } = useLocation();
  const base = config?.companyAppUrl;
  useEffect(() => {
    if (base) goTo(`${base}${pathname}${search}`);
  }, [base, pathname, search]);
  return (
    <main id="main" className="page-wrap grid min-h-screen place-content-center justify-items-center gap-6 py-10 text-center">
      <p role="status">{failed ? 'We can’t reach your company account right now.' : 'Opening your company account…'}</p>
      {failed && <Button onClick={retry}>Try again</Button>}
    </main>
  );
}
