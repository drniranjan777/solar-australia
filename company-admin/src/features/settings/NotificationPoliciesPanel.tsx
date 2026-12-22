import { useEffect, useState } from 'react';
import { Bell, BellOff, CircleCheck, Clock4, LockKeyhole, Minus, Shield, type LucideIcon } from 'lucide-react';
import { Alert, Button, Checkbox, EmptyState, ErrorState, Field, Item, Mark, Modal, Panel, Pill, Select, SkeletonText, Switch, useToast } from '@solara/ui';
import { useNotificationPolicies, useSettingsMutations, type NotificationPolicyItem, type OptionItem } from './api';
import { StaleAlert, errorMessage, isStale } from './shared';

const CHANNEL_LABELS: Record<string, string> = { push: 'Push', email: 'Email', sms: 'SMS' };

function policyIcon(p: NotificationPolicyItem): LucideIcon {
  if (p.locked) return Shield;
  if (p.supportsLeadTime) return Clock4;
  return p.enabled ? Bell : BellOff;
}

function PolicyPill({ policy }: { policy: NotificationPolicyItem }) {
  if (policy.platformDisabled) {
    return (
      <Pill tone="n" icon={Minus}>
        Turned off by platform
      </Pill>
    );
  }
  return policy.enabled ? (
    <Pill tone="g" icon={CircleCheck}>
      Enabled
    </Pill>
  ) : (
    <Pill tone="n" icon={Minus}>
      Off
    </Pill>
  );
}

function PolicyModal({ policy, leadTimes, canManage, onClose }: { policy: NotificationPolicyItem | null; leadTimes: OptionItem[]; canManage: boolean; onClose: () => void }) {
  const toast = useToast();
  const { policy: save } = useSettingsMutations();
  const policies = useNotificationPolicies();
  const [enabled, setEnabled] = useState(true);
  const [channels, setChannels] = useState<string[]>([]);
  const [lead, setLead] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!policy) return;
    setEnabled(policy.enabled);
    setChannels(policy.channels);
    setLead(policy.leadTimeMinutes ? String(policy.leadTimeMinutes) : '');
    setError(null);
    setStale(false);
  }, [policy]);

  if (!policy) return null;
  const editable = canManage && !policy.locked && !policy.platformDisabled;

  const toggleChannel = (channel: string, on: boolean) => {
    setChannels((c) => (on ? [...c, channel] : c.filter((x) => x !== channel)));
    setError(null);
  };

  const submit = async () => {
    if (enabled && channels.length === 0) {
      setError('Choose at least one channel, or turn this notification off.');
      return;
    }
    try {
      await save.mutateAsync({
        eventKey: policy.eventKey,
        body: {
          enabled,
          channels: channels.filter((c) => policy.availableChannels.includes(c)),
          ...(policy.supportsLeadTime ? { leadTimeMinutes: lead ? Number(lead) : null } : {}),
          rowVersion: policy.rowVersion,
        },
      });
      toast.success(`${policy.label} saved`);
      onClose();
    } catch (err) {
      if (isStale(err)) setStale(true);
      else setError(errorMessage(err));
    }
  };

  return (
    <Modal
      open={!!policy}
      onClose={onClose}
      busy={save.isPending}
      size="sm"
      title={policy.label}
      description={policy.description ?? undefined}
      formProps={{
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          void submit();
        },
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            {editable ? 'Cancel' : 'Close'}
          </Button>
          {editable ? (
            <Button type="submit" variant="primary" pending={save.isPending}>
              Save
            </Button>
          ) : null}
        </>
      }
    >
      <div className="stack">
        {stale ? (
          <StaleAlert
            onReload={() => {
              void policies.refetch();
              onClose();
            }}
          />
        ) : null}
        {policy.locked ? (
          <Alert tone="b" icon={LockKeyhole} title="Always on" live="off">
            {policy.category === 'security' ? 'Security alerts can’t be turned off.' : 'The platform requires this notification, so it can’t be changed here.'}
          </Alert>
        ) : null}
        {policy.platformDisabled ? (
          <Alert tone="n" title="Turned off by the platform" live="off">
            The platform team has turned this notification off for every company.
          </Alert>
        ) : null}
        <Switch label="Enabled" checked={enabled} onChange={(e) => setEnabled(e.currentTarget.checked)} disabled={!editable} />
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }} aria-describedby={error ? 'policy-channel-error' : undefined}>
          <legend className="label">Channels</legend>
          {policy.availableChannels.map((channel) => (
            <Checkbox
              key={channel}
              label={CHANNEL_LABELS[channel] ?? channel}
              checked={channels.includes(channel)}
              onChange={(e) => toggleChannel(channel, e.currentTarget.checked)}
              disabled={!editable || !enabled}
            />
          ))}
          {error ? (
            <p id="policy-channel-error" className="field-error" role="alert">
              {error}
            </p>
          ) : null}
        </fieldset>
        {policy.supportsLeadTime ? (
          <Field label="When" name="leadTimeMinutes" disabled={!editable || !enabled}>
            <Select value={lead} onChange={(e) => setLead(e.currentTarget.value)} options={leadTimes} placeholder="Platform default" disabled={!editable || !enabled} />
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

/** C28 "Notifications" (the `#notifications` target of C29 "Preferences"). */
export function NotificationPoliciesPanel({ canManage }: { canManage: boolean }) {
  const list = useNotificationPolicies();
  const [open, setOpen] = useState<NotificationPolicyItem | null>(null);
  const items = list.data?.items ?? [];

  return (
    <Panel id="notifications" title="Notifications" description="Choose which alerts your team receives and how. Message templates are set by the platform." tabIndex={-1}>
      {list.isError ? (
        <ErrorState error={list.error} thing="notification settings" onRetry={() => void list.refetch()} />
      ) : list.isPending ? (
        <SkeletonText lines={3} />
      ) : !items.length ? (
        <EmptyState title="No configurable notifications." compact />
      ) : (
        <ul aria-label="Notification settings">
          {items.map((p) => (
            <li key={p.eventKey}>
              <Item
                leading={<Mark icon={policyIcon(p)} tone={p.enabled ? undefined : 'n'} />}
                title={p.label}
                description={p.summary}
                trailing={<PolicyPill policy={p} />}
                onClick={() => setOpen(p)}
              />
            </li>
          ))}
        </ul>
      )}
      <PolicyModal policy={open} leadTimes={list.data?.leadTimes ?? []} canManage={canManage} onClose={() => setOpen(null)} />
    </Panel>
  );
}
