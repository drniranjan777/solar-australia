import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { FileText, Lock, Pencil, Save, Send } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Page,
  PageHeading,
  Panel,
  PasswordInput,
  Pill,
  Select,
  Skeleton,
  StaleDataAlert,
  Table,
  TextInput,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useCommunicationActions, useCommunicationSettings, useDeliveryRules, useStoredPreview, type CommunicationSettingsView, type DeliveryRuleView } from './api';
import { channelStatusPill, deliveryPill, domainPill, environmentPill, type PillSpec } from './labels';
import { RuleModal } from './RuleModal';
import { TestMessageModal } from './TestMessageModal';

export function SpecPill({ spec }: { spec: PillSpec | null }) {
  if (!spec) return null;
  return (
    <Pill tone={spec.tone} icon={spec.icon}>
      {spec.label}
    </Pill>
  );
}

const SENDER_ID = /^(?:[A-Za-z0-9 ]{3,11}|\+[1-9]\d{6,14})$/;

const schema = z
  .object({
    smtpHost: z.string().trim().min(3, 'Enter the SMTP host.').max(253, 'Use 253 characters or fewer.'),
    smtpPort: z.string().trim().regex(/^\d{1,5}$/, 'Enter a port number.'),
    smtpSecurity: z.enum(['starttls', 'tls']),
    senderNamePattern: z.string().trim().min(1, 'Enter the sender name.').max(60, 'Use 60 characters or fewer.'),
    fromAddress: z.string().trim().email('Enter a valid email address.'),
    emailKey: z.string(),
    smsProvider: z.enum(['sandbox', 'twilio']),
    senderId: z.string().trim(),
    smsKey: z.string(),
  })
  .superRefine((v, ctx) => {
    const port = Number(v.smtpPort);
    if (port < 1 || port > 65535) ctx.addIssue({ code: 'custom', path: ['smtpPort'], message: 'Use a port between 1 and 65535.' });
    // Sandbox sends nothing, so SMS can be left unset while only email is in use.
    if ((v.smsProvider !== 'sandbox' || v.senderId) && !SENDER_ID.test(v.senderId)) {
      ctx.addIssue({ code: 'custom', path: ['senderId'], message: 'Use 3–11 letters, digits or spaces, or a number in +61 format.' });
    }
    if (v.emailKey && v.emailKey.trim().length < 8) ctx.addIssue({ code: 'custom', path: ['emailKey'], message: 'This key looks too short.' });
    if (v.smsKey && v.smsKey.trim().length < 8) ctx.addIssue({ code: 'custom', path: ['smsKey'], message: 'This key looks too short.' });
  });
type FormValues = z.infer<typeof schema>;

const FIELD_MAP: Record<string, keyof FormValues> = {
  'email.smtpHost': 'smtpHost',
  'email.smtpPort': 'smtpPort',
  'email.smtpSecurity': 'smtpSecurity',
  'email.senderNamePattern': 'senderNamePattern',
  'email.fromAddress': 'fromAddress',
  'email.apiKey': 'emailKey',
  'sms.provider': 'smsProvider',
  'sms.senderId': 'senderId',
  'sms.apiKey': 'smsKey',
};

function defaultsOf(s: CommunicationSettingsView): FormValues {
  return {
    smtpHost: s.email.smtpHost ?? '',
    smtpPort: s.email.smtpPort ? String(s.email.smtpPort) : '587',
    smtpSecurity: s.email.smtpSecurity ?? 'starttls',
    senderNamePattern: s.email.senderNamePattern ?? '{company} via Solara',
    fromAddress: s.email.fromAddress ?? '',
    emailKey: '',
    smsProvider: s.sms.provider === 'twilio' ? 'twilio' : 'sandbox',
    senderId: s.sms.senderId ?? '',
    smsKey: '',
  };
}

function keyHint(configured: boolean, last4: string | null): string {
  return configured ? `Saved key ending ${last4 ?? '••••'}. Leave blank to keep it; a new key needs step-up.` : 'Write-only: the key is encrypted and never shown again.';
}

function ProviderSettings({ settings, onReload }: { settings: CommunicationSettingsView; onReload: () => void }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const { saveSettings } = useCommunicationActions();
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const canManage = settings.canManage;
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaultsOf(settings) });
  const { register, handleSubmit, formState, setError, reset, control } = form;
  const e = formState.errors;
  const smsSandbox = useWatch({ control, name: 'smsProvider' }) === 'sandbox';

  useEffect(() => {
    reset(defaultsOf(settings));
  }, [settings, reset]);

  const submit = handleSubmit(async (v) => {
    setFormError(null);
    const body = {
      email: {
        smtpHost: v.smtpHost,
        smtpPort: Number(v.smtpPort),
        smtpSecurity: v.smtpSecurity,
        senderNamePattern: v.senderNamePattern,
        fromAddress: v.fromAddress,
        apiKey: v.emailKey.trim() || undefined,
        rowVersion: settings.email.rowVersion,
      },
      sms: { provider: v.smsProvider, senderId: v.senderId || undefined, apiKey: v.smsKey.trim() || undefined, rowVersion: settings.sms.rowVersion },
    };
    const run = () => saveSettings.mutateAsync(body);
    try {
      // A new provider key is a sensitive change: confirm with step-up first (BRD p13).
      await (body.email.apiKey || body.sms.apiKey ? stepUp(run) : run());
      toast.success('Email and SMS settings saved');
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error, 'STALE_VERSION')) return setStale(true);
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        for (const [field, messages] of Object.entries(error.fieldErrors)) {
          const target = FIELD_MAP[field];
          if (target) setError(target, { message: messages[0] });
          else setFormError(messages[0] ?? error.message);
        }
        return;
      }
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  });

  return (
    <form noValidate className="stack" onSubmit={(ev) => void submit(ev)} aria-label="Provider settings">
      {stale ? (
        <StaleDataAlert
          onReload={() => {
            setStale(false);
            onReload();
          }}
        />
      ) : null}
      {formError ? <Alert tone="r">{formError}</Alert> : null}
      <div className="grid" style={{ ['--cols' as string]: 2 }}>
        <Panel
          title="Email provider"
          headingLevel={3}
          actions={
            <div className="row">
              <SpecPill spec={environmentPill(settings.email.environment)} />
              <SpecPill spec={channelStatusPill(settings.email.configStatus, settings.email.configured)} />
            </div>
          }
        >
          <div className="stack">
            <div className="grid" style={{ ['--cols' as string]: 2 }}>
              <Field label="SMTP host" name="smtpHost" required error={e.smtpHost?.message}>
                <TextInput autoComplete="off" disabled={!canManage} {...register('smtpHost')} />
              </Field>
              <Field label="Port" name="smtpPort" required error={e.smtpPort?.message}>
                <TextInput inputMode="numeric" autoComplete="off" disabled={!canManage} {...register('smtpPort')} />
              </Field>
            </div>
            <Field label="Security" name="smtpSecurity" required error={e.smtpSecurity?.message}>
              <Select options={settings.smtpSecurityOptions} disabled={!canManage} {...register('smtpSecurity')} />
            </Field>
            <Field
              label="Sender name"
              name="senderNamePattern"
              required
              hint={settings.email.senderNameExample ? `Recipients see “${settings.email.senderNameExample}”. {company} is the installer’s trading name.` : '{company} is replaced by the installer’s trading name.'}
              error={e.senderNamePattern?.message}
            >
              <TextInput autoComplete="off" disabled={!canManage} {...register('senderNamePattern')} />
            </Field>
            <Field label="From address" name="fromAddress" required error={e.fromAddress?.message}>
              <TextInput type="email" autoComplete="off" disabled={!canManage} {...register('fromAddress')} />
            </Field>
            {settings.email.configured ? <SpecPill spec={domainPill(settings.email.domainStatus)} /> : null}
            <Field label="SMTP password / API key" name="emailKey" hint={keyHint(settings.email.apiKey.configured, settings.email.apiKey.last4)} error={e.emailKey?.message}>
              <PasswordInput autoComplete="new-password" toggleLabel="Show key" disabled={!canManage} {...register('emailKey')} />
            </Field>
          </div>
        </Panel>
        <Panel
          title="SMS provider"
          headingLevel={3}
          actions={
            <div className="row">
              <SpecPill spec={environmentPill(settings.sms.environment)} />
              <SpecPill spec={channelStatusPill(settings.sms.configStatus, settings.sms.configured)} />
            </div>
          }
        >
          <div className="stack">
            <Field label="Provider" name="smsProvider" required error={e.smsProvider?.message} hint="Sandbox logs messages without sending them.">
              <Controller
                control={control}
                name="smsProvider"
                render={({ field }) => <Select options={settings.smsProviders} disabled={!canManage} value={field.value} onChange={(ev) => field.onChange(ev.target.value)} onBlur={field.onBlur} name={field.name} />}
              />
            </Field>
            <Field label="Sender ID" name="senderId" required={!smsSandbox} hint={`3–11 letters or digits, or a number in +61 format.${smsSandbox ? ' Leave blank if you don’t use SMS.' : ''}`} error={e.senderId?.message}>
              <TextInput autoComplete="off" disabled={!canManage} {...register('senderId')} />
            </Field>
            <Field label="Auth token" name="smsKey" hint={keyHint(settings.sms.apiKey.configured, settings.sms.apiKey.last4)} error={e.smsKey?.message}>
              <PasswordInput autoComplete="new-password" toggleLabel="Show token" disabled={!canManage} {...register('smsKey')} />
            </Field>
            <KeyValueList>
              <KeyValue label="Last test" value={settings.sms.lastTestResult ? `${settings.sms.lastTestResult.ok ? 'Passed' : 'Failed'}${settings.sms.lastTestResult.messageReference ? ` • ${settings.sms.lastTestResult.messageReference}` : ''}` : 'Not tested'} />
              <KeyValue label="Email last test" value={settings.email.lastTestResult ? `${settings.email.lastTestResult.ok ? 'Passed' : 'Failed'}${settings.email.lastTestResult.messageReference ? ` • ${settings.email.lastTestResult.messageReference}` : ''}` : 'Not tested'} />
            </KeyValueList>
          </div>
        </Panel>
      </div>
      {canManage ? (
        <div className="row">
          <Button type="submit" variant="primary" icon={Save} pending={saveSettings.isPending} pendingLabel="Saving…">
            Save settings
          </Button>
        </div>
      ) : (
        <Alert tone="b">You can view these settings. Ask a platform owner to change them.</Alert>
      )}
    </form>
  );
}

function PreviewPanel({ rules }: { rules: DeliveryRuleView[] }) {
  const templates = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of rules) if (!seen.has(r.templateKey)) seen.set(r.templateKey, r.templateName);
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [rules]);
  const [key, setKey] = useState<string>('');
  const selected = key || (templates.find((t) => t.value === 'correction_request') ?? templates[0])?.value || '';
  const preview = useStoredPreview(selected, !!selected);

  return (
    <Panel
      title="Template preview"
      description="Published wording rendered with sample values."
      actions={
        selected ? (
          <ButtonLink variant="link" icon={Pencil} to={`/communications/templates/${encodeURIComponent(selected)}`}>
            Edit template
          </ButtonLink>
        ) : null
      }
    >
      <div className="stack">
        <Field label="Template" name="previewTemplate">
          <Select options={templates} value={selected} onChange={(ev) => setKey(ev.target.value)} />
        </Field>
        {preview.isError ? (
          <ErrorState error={preview.error} thing="the preview" onRetry={() => void preview.refetch()} />
        ) : !preview.data ? (
          <Skeleton height={140} />
        ) : (
          <div className="stack" aria-label="Rendered preview">
            <small className="muted">{preview.data.eyebrow}</small>
            <b>{preview.data.title}</b>
            <p>{preview.data.body}</p>
            {preview.data.ctaLabel ? (
              <div>
                <Pill tone="b" icon={FileText}>
                  {preview.data.ctaLabel}
                </Pill>
              </div>
            ) : null}
            <KeyValueList>
              <KeyValue label="Channels" value={preview.data.channelsLabel} />
              <KeyValue label="SMS" value={preview.data.smsText ? `${preview.data.smsLength} characters • ${preview.data.smsParts} part${preview.data.smsParts === 1 ? '' : 's'}` : 'No SMS text'} />
              <KeyValue label="Personal data" value={preview.data.personalData ? 'Yes' : 'No'} />
            </KeyValueList>
          </div>
        )}
      </div>
    </Panel>
  );
}

/** S17 Email & SMS (`/communications`): provider settings, test send, preview and delivery rules. */
export default function CommunicationsPage() {
  const settings = useCommunicationSettings();
  const rules = useDeliveryRules();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const canManage = useCan('platform.communications.manage');
  const canSeeLog = useCan(['platform.communications.manage', 'platform.audit.read'], { mode: 'any' });
  const [testOpen, setTestOpen] = useState(false);
  const [editing, setEditing] = useState<DeliveryRuleView | null>(null);

  const columns: TableColumn<DeliveryRuleView>[] = [
    {
      id: 'trigger',
      header: 'Trigger',
      cell: (r) => (
        <div>
          <b>{r.name}</b>
          {r.description ? (
            <>
              <br />
              <small className="muted">{r.description}</small>
            </>
          ) : null}
        </div>
      ),
    },
    { id: 'channels', header: 'Channels', cell: (r) => r.channelsLabel },
    { id: 'timing', header: 'Timing', cell: (r) => r.timingLabel },
    { id: 'template', header: 'Template', cell: (r) => <Link to={`/communications/templates/${encodeURIComponent(r.templateKey)}`}>{r.templateName}</Link> },
    {
      id: 'last',
      header: 'Last delivery',
      cell: (r) => (
        <div>
          <SpecPill spec={deliveryPill(r.enabled ? r.lastDelivery : 'off')} />
          {r.lastDeliveryAt ? (
            <>
              <br />
              <small className="muted">
                {r.lastDeliveryReference} • {formatDateTime(r.lastDeliveryAt, timeZone)}
              </small>
            </>
          ) : null}
        </div>
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (r) =>
        r.locked ? (
          <Pill tone="n" icon={Lock}>
            Always on
          </Pill>
        ) : canManage ? (
          <Button variant="link" icon={Pencil} onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>
            Edit
          </Button>
        ) : null,
    },
  ];

  return (
    <Page>
      <PageHeading
        title="Email & SMS"
        description="Set up sender identities, reminders and delivery tracking."
        actions={
          <>
            {canSeeLog ? (
              <ButtonLink to="/notifications?tab=messages" icon={FileText}>
                Message log
              </ButtonLink>
            ) : null}
            {canManage ? (
              <Button variant="primary" icon={Send} onClick={() => setTestOpen(true)} disabled={!settings.data}>
                Send test
              </Button>
            ) : null}
          </>
        }
      />
      {settings.isError ? (
        <ErrorState error={settings.error} thing="the email and SMS settings" onRetry={() => void settings.refetch()} />
      ) : !settings.data ? (
        <Skeleton height={320} />
      ) : (
        <ProviderSettings settings={settings.data} onReload={() => void settings.refetch()} />
      )}
      <div className="grid" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <Panel title="Delivery rules" description="Which events send messages, on which channels and when." flush>
          {rules.isError ? (
            <ErrorState error={rules.error} thing="the delivery rules" onRetry={() => void rules.refetch()} />
          ) : (
            <Table
              caption="Delivery rules"
              columns={columns}
              rows={rules.data?.items ?? []}
              getRowId={(r) => r.triggerKey}
              loading={rules.isPending}
              empty={<EmptyState title="No delivery rules." compact />}
            />
          )}
        </Panel>
        {rules.data ? <PreviewPanel rules={rules.data.items} /> : <Skeleton height={320} />}
      </div>
      {settings.data ? <TestMessageModal open={testOpen} onClose={() => setTestOpen(false)} settings={settings.data} rules={rules.data?.items ?? []} /> : null}
      <RuleModal rule={editing} onClose={() => setEditing(null)} />
    </Page>
  );
}
