import { useEffect, useMemo, useState } from 'react';
import { Send } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { Alert, Button, Field, KeyValue, KeyValueList, Modal, RadioGroup, Select, useToast } from '@solara/ui';
import { useCommunicationActions, type CommunicationSettingsView, type DeliveryRuleView, type MessageChannel } from './api';
import { CHANNEL_LABELS } from './labels';

interface Props {
  open: boolean;
  onClose: () => void;
  settings: CommunicationSettingsView;
  rules: DeliveryRuleView[];
}

/** S17 "Send test": sends a published template with sample values to the signed-in administrator only. */
export function TestMessageModal({ open, onClose, settings, rules }: Props) {
  const toast = useToast();
  const { sendTest } = useCommunicationActions();
  const [channel, setChannel] = useState<MessageChannel>('email');
  const [templateKey, setTemplateKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  const templates = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rules) if (r.supportedChannels.includes(channel) && !seen.has(r.templateKey)) seen.set(r.templateKey, r.templateName);
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [rules, channel]);

  useEffect(() => {
    if (open) {
      setError(null);
      sendTest.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!templates.some((t) => t.value === templateKey)) setTemplateKey(templates[0]?.value ?? '');
  }, [templates, templateKey]);

  const recipient = channel === 'email' ? settings.testRecipient.email : channel === 'sms' ? settings.testRecipient.mobile : settings.testRecipient.pushDevices ? `${settings.testRecipient.pushDevices} signed-in device(s)` : null;

  const send = async () => {
    setError(null);
    try {
      const queued = await sendTest.mutateAsync({ channel, templateKey: templateKey || undefined });
      toast.success(`Test ${queued.messageReference} queued to ${queued.recipient}`);
      onClose();
    } catch (err) {
      setError(isApiError(err) ? err.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={sendTest.isPending}
      title="Send a test message"
      description="Test messages use sample values and go only to you. They are marked as tests in the message log."
      footer={
        <>
          <Button onClick={onClose} disabled={sendTest.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Send} pending={sendTest.isPending} pendingLabel="Sending…" onClick={() => void send()} disabled={!recipient || !templateKey}>
            Send test
          </Button>
        </>
      }
    >
      <div className="stack">
        {error ? <Alert tone="r">{error}</Alert> : null}
        <RadioGroup
          name="channel"
          label="Channel"
          variant="inline"
          value={channel}
          onValueChange={(v) => setChannel(v as MessageChannel)}
          options={(['email', 'sms', 'push'] as const).map((value) => ({ value, label: CHANNEL_LABELS[value] }))}
        />
        <Field label="Template" name="testTemplate" hint="Customer signature messages cannot be sent as tests.">
          <Select options={templates} value={templateKey} onChange={(ev) => setTemplateKey(ev.target.value)} placeholder={templates.length ? undefined : 'No template uses this channel'} />
        </Field>
        <KeyValueList>
          <KeyValue label="Recipient" value={recipient ?? 'Not available'} />
        </KeyValueList>
        {!recipient ? (
          <Alert tone="y">{channel === 'sms' ? 'Add a mobile number to your account to receive a test SMS.' : channel === 'push' ? 'Sign in to the field app to receive a test notification.' : 'Your account has no email address.'}</Alert>
        ) : null}
      </div>
    </Modal>
  );
}
