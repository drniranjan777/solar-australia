import { Lock } from 'lucide-react';
import { useMe } from '@solara/api-client/react';
import { Alert, ButtonLink } from '@solara/ui';
import { formatDate } from '@solara/ui/format';
import { holdsAny } from '../navigation';
import { useShell } from '../shellContext';

const PAUSED = 'You can view jobs and save drafts, but new assignments and exports are paused.';

/** Body text of the restricted-mode alert for the company's status (company-admin-1 §0.6, BRD p5). */
export function restrictedMessage(status: string, tradingName: string, subscriptionEndedOn?: string | null): string {
  if (status === 'suspended') return `${tradingName} is suspended. ${PAUSED}`;
  if (subscriptionEndedOn) return `Your subscription ended on ${formatDate(subscriptionEndedOn)}. ${PAUSED}`;
  return `Your subscription has ended. ${PAUSED}`;
}

/** Global red alert under the header on every page while `me.company.restricted`. */
export function RestrictedBanner() {
  const me = useMe();
  const { granted } = useShell();
  const company = me.company;
  if (!company?.restricted) return null;
  return (
    <div className="restricted-banner" style={{ padding: '16px 34px 0' }}>
      <Alert
        tone="r"
        icon={Lock}
        title="Restricted mode"
        live="polite"
        actions={
          holdsAny(granted, 'billing.read') ? (
            <ButtonLink variant="link" to="/billing">
              View billing
            </ButtonLink>
          ) : undefined
        }
      >
        {restrictedMessage(company.status, company.tradingName, company.subscriptionEndedOn)}
      </Alert>
    </div>
  );
}
