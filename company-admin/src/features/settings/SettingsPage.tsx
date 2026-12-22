import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { LockKeyhole } from 'lucide-react';
import { ACCOUNT_SECURITY_ROUTE } from '../account';
import { Alert, ButtonLink, ErrorState, Page, PageHeading, Skeleton } from '@solara/ui';
import { useCompanySettings } from './api';
import { BrandingPanel } from './BrandingPanel';
import { BusinessDetailsPanel } from './BusinessDetailsPanel';
import { JobDefaultsPanel } from './JobDefaultsPanel';
import { NotificationPoliciesPanel } from './NotificationPoliciesPanel';
import { PartnersPanel } from './PartnersPanel';
import { IntegrationStatusPanel, SubscriptionPanel } from './StatusPanels';

/** C28 Company settings (`/settings`), with UI-14 (currency, integration status) folded in. */
export default function SettingsPage() {
  const query = useCompanySettings();
  const location = useLocation();

  // C29 "Preferences" opens /settings#notifications: bring that panel into view once it exists.
  useEffect(() => {
    if (!query.data || location.hash !== '#notifications') return;
    const target = document.getElementById('notifications');
    if (target) {
      target.scrollIntoView({ block: 'start' });
      target.focus({ preventScroll: true });
    }
  }, [query.data, location.hash]);

  const heading = (
    <PageHeading
      title="Company settings"
      description="Manage your company profile, contacts and alert preferences."
      actions={
        <ButtonLink to={ACCOUNT_SECURITY_ROUTE} icon={LockKeyhole}>
          My security
        </ButtonLink>
      }
    />
  );

  if (query.isPending) {
    return (
      <Page>
        {heading}
        <Skeleton height={420} />
      </Page>
    );
  }
  if (query.isError) {
    return (
      <Page>
        {heading}
        <ErrorState error={query.error} thing="company settings" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Page>
    );
  }
  const settings = query.data;
  const reload = () => void query.refetch();

  return (
    <Page>
      {heading}
      {!settings.canManage ? (
        <Alert tone="b" icon={LockKeyhole} title="Read-only" live="off">
          You can view these settings. Ask a Company Admin to change them.
        </Alert>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <div className="stack">
          <BusinessDetailsPanel settings={settings} onReload={reload} reloading={query.isFetching} />
          <JobDefaultsPanel settings={settings} onReload={reload} reloading={query.isFetching} />
          <PartnersPanel canManage={settings.canManage} />
        </div>
        <div className="stack">
          <NotificationPoliciesPanel canManage={settings.canManage} />
          <SubscriptionPanel settings={settings} />
          <IntegrationStatusPanel />
          <BrandingPanel settings={settings} onReload={reload} reloading={query.isFetching} />
        </div>
      </div>
    </Page>
  );
}
