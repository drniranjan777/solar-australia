import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { Alert, Button, Checkbox, Field, Modal, NumberInput, Select, StaleDataAlert, Switch, useToast } from '@solara/ui';
import { useCommunicationActions, type DeliveryRuleView, type MessageChannel, type RuleTiming } from './api';
import { CHANNEL_LABELS, TIMING_LABELS, timingOptions } from './labels';

interface Props {
  rule: DeliveryRuleView | null;
  onClose: () => void;
}

/** S17 "Edit delivery rule": channels, timing and on/off for one trigger. Locked rules never open this. */
export function RuleModal({ rule, onClose }: Props) {
  const toast = useToast();
  const { updateRule } = useCommunicationActions();
  const [channels, setChannels] = useState<MessageChannel[]>([]);
  const [timing, setTiming] = useState<RuleTiming>('immediate');
  const [timingHours, setTimingHours] = useState<number | null>(null);
  const [remindEveryHours, setRemindEveryHours] = useState<number | null>(null);
  const [maxReminders, setMaxReminders] = useState<number | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!rule) return;
    setChannels(rule.channels);
    setTiming(rule.timing);
    setTimingHours(rule.timingHours);
    setRemindEveryHours(rule.remindEveryHours);
    setMaxReminders(rule.maxReminders);
    setEnabled(rule.enabled);
    setErrors({});
    setFormError(null);
    setStale(false);
  }, [rule]);

  if (!rule) return null;

  const toggle = (channel: MessageChannel, on: boolean) => setChannels((list) => (on ? [...new Set([...list, channel])] : list.filter((c) => c !== channel)));

  const save = async () => {
    const local: Record<string, string> = {};
    if (!channels.length) local.channels = 'Choose at least one channel.';
    if (timing === 'before_due' && !(timingHours && timingHours >= 1 && timingHours <= 48)) local.timingHours = 'Enter 1 to 48 hours.';
    if (timing === 'reminder_until_done') {
      if (!(remindEveryHours && remindEveryHours >= 1 && remindEveryHours <= 72)) local.remindEveryHours = 'Enter 1 to 72 hours.';
      if (maxReminders === null || maxReminders < 0 || maxReminders > 5) local.maxReminders = 'Enter 0 to 5 reminders.';
    }
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length) return;
    try {
      await updateRule.mutateAsync({
        triggerKey: rule.triggerKey,
        channels,
        timing,
        timingHours: timing === 'before_due' ? (timingHours ?? undefined) : undefined,
        remindEveryHours: timing === 'reminder_until_done' ? (remindEveryHours ?? undefined) : undefined,
        maxReminders: timing === 'reminder_until_done' ? (maxReminders ?? undefined) : undefined,
        enabled,
        rowVersion: rule.rowVersion,
      });
      toast.success(`${rule.name} updated`);
      onClose();
    } catch (error) {
      if (isApiError(error, 'STALE_VERSION')) return setStale(true);
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        setErrors(Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0] ?? ''])));
        return;
      }
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={updateRule.isPending}
      title={`Edit ${rule.name}`}
      description={rule.description ?? undefined}
      footer={
        <>
          <Button onClick={onClose} disabled={updateRule.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Save} pending={updateRule.isPending} pendingLabel="Saving…" onClick={() => void save()}>
            Save rule
          </Button>
        </>
      }
    >
      <div className="stack">
        {stale ? <StaleDataAlert onReload={onClose} /> : null}
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <fieldset className="stack">
          <legend>Channels</legend>
          {rule.supportedChannels.map((c) => (
            <Checkbox key={c} label={CHANNEL_LABELS[c]} checked={channels.includes(c)} onChange={(ev) => toggle(c, ev.target.checked)} />
          ))}
          {errors.channels ? <small className="error">{errors.channels}</small> : null}
        </fieldset>
        <Field label="Timing" name="timing" error={errors.timing}>
          <Select value={timing} onChange={(ev) => setTiming(ev.target.value as RuleTiming)} options={timingOptions(rule.triggerKey, rule.timing).map((t) => ({ value: t, label: TIMING_LABELS[t] }))} />
        </Field>
        {timing === 'before_due' ? (
          <Field label="Hours before due" name="timingHours" error={errors.timingHours}>
            <NumberInput integer unit="hours" value={timingHours} onChange={setTimingHours} />
          </Field>
        ) : null}
        {timing === 'reminder_until_done' ? (
          <div className="grid" style={{ ['--cols' as string]: 2 }}>
            <Field label="Remind every" name="remindEveryHours" error={errors.remindEveryHours}>
              <NumberInput integer unit="hours" value={remindEveryHours} onChange={setRemindEveryHours} />
            </Field>
            <Field label="Maximum reminders" name="maxReminders" error={errors.maxReminders}>
              <NumberInput integer value={maxReminders} onChange={setMaxReminders} />
            </Field>
          </div>
        ) : null}
        {rule.timing === 'before_expiry' && rule.daysBefore.length ? <Alert tone="b">Sent {rule.daysBefore.join(', ')} days before expiry.</Alert> : null}
        <Switch label="Send this message" description="Turned off, no company receives it." checked={enabled} onChange={(ev) => setEnabled(ev.target.checked)} />
      </div>
    </Modal>
  );
}
