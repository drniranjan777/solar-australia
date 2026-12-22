import { AlertCircle, Boxes, CircleCheck, Clock3, CreditCard, FlaskConical, HardDrive, Mail, Map as MapIcon, Minus, Plug, type LucideIcon } from 'lucide-react';
import { EmptyState, ErrorState, Item, KeyValue, KeyValueList, Mark, Panel, Pill, SkeletonText, formatAud, formatDate, formatTime, type Tone } from '@solara/ui';
import { useIntegrationStatus, type CompanySettingsResponse, type IntegrationStatusItem } from './api';

const ICONS: Record<string, LucideIcon> = { map: MapIcon, mail: Mail, 'credit-card': CreditCard, 'hard-drive': HardDrive, boxes: Boxes };

const INTEGRATION_PILLS: Record<string, { tone: Tone; icon: LucideIcon; label: string }> = {
  connected: { tone: 'g', icon: CircleCheck, label: 'Connected' },
  degraded: { tone: 'y', icon: Clock3, label: 'Degraded' },
  outage: { tone: 'r', icon: AlertCircle, label: 'Outage' },
  not_connected: { tone: 'n', icon: Minus, label: 'Not connected' },
};

export function integrationPill(status: string) {
  return INTEGRATION_PILLS[status] ?? INTEGRATION_PILLS.not_connected!;
}

function rateText(cents: number | null): string | null {
  return cents === null ? null : cents < 100 ? `${cents}¢ per STC` : `${formatAud(cents)} per STC`;
}

/** C28 "Subscription" with UI-14 "Currency AUD". */
export function SubscriptionPanel({ settings }: { settings: CompanySettingsResponse }) {
  const s = settings.subscription;
  const pv = rateText(s?.pvRateCents ?? null);
  const battery = rateText(s?.batteryRateCents ?? null);
  return (
    <Panel title="Subscription">
      {s ? (
        <KeyValueList>
          <KeyValue label="Plan" value={s.planName} />
          <KeyValue label="Valid to" value={formatDate(s.endsOn)} />
          <KeyValue label="Usage rate" value={pv && battery && pv !== battery ? `PV ${pv}, battery ${battery}` : (pv ?? battery ?? 'Not set')} />
          <KeyValue label="Currency" value={settings.currency} />
        </KeyValueList>
      ) : (
        <div className="stack">
          <EmptyState title="No active subscription." description={settings.platformSupportEmail ? `Contact ${settings.platformSupportEmail} to arrange a plan.` : 'Contact the platform team to arrange a plan.'} compact />
          <KeyValueList>
            <KeyValue label="Currency" value={settings.currency} />
          </KeyValueList>
        </div>
      )}
    </Panel>
  );
}

function integrationDescription(item: IntegrationStatusItem, timeZone: string): string {
  if (item.message) return item.message;
  if (item.checkedAt) return `Checked ${formatTime(item.checkedAt, timeZone, { zone: true })}`;
  return item.status === 'not_connected' ? 'Set up by the platform team' : 'Not checked yet';
}

/** UI-14 "Integration status": read-only health of platform integrations (BRD p14: show outages). */
export function IntegrationStatusPanel() {
  const list = useIntegrationStatus();
  return (
    <Panel title="Integration status" description="Configured by the platform team. Outages are shown here as soon as they are reported.">
      {list.isError ? (
        <ErrorState error={list.error} thing="integration status" onRetry={() => void list.refetch()} />
      ) : list.isPending ? (
        <SkeletonText lines={5} />
      ) : (
        <ul aria-label="Integration status">
          {list.data.items.map((item) => {
            const pill = integrationPill(item.status);
            return (
              <li key={item.key}>
                <Item
                  leading={<Mark icon={ICONS[item.icon] ?? Plug} tone={pill.tone === 'g' ? undefined : pill.tone} />}
                  title={item.label}
                  description={integrationDescription(item, list.data.timezone)}
                  trailing={
                    <span className="row">
                      {item.sandbox ? (
                        <Pill tone="b" icon={FlaskConical}>
                          Sandbox
                        </Pill>
                      ) : null}
                      <Pill tone={pill.tone} icon={pill.icon}>
                        {pill.label}
                      </Pill>
                    </span>
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
