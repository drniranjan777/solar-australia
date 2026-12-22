import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowRight, CircleCheck, Clock3, PlugZap, Power, Save, ShieldCheck, Undo2 } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  ConfirmDialog,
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
  StatusPill,
  Table,
  Tabs,
  TextInput,
  UnsavedChangesDialog,
  EmptyState,
  formatAud,
  formatDateTime,
  formatNumber,
  formatSignedNumber,
  useToast,
  type TableColumn,
  type Tone,
} from '@solara/ui';
import { useUnsavedChangesGuard } from '../../lib/unsaved-changes';
import {
  CONFIG_STATUS_LABELS,
  useGateway,
  useGatewayActions,
  usePaymentHealth,
  useProviders,
  useTransactions,
  type GatewayConfig,
  type PaymentEnvironment,
  type PaymentHealth,
  type ProviderOption,
  type TransactionItem,
} from './api';

const CONFIG_TONES: Record<string, Tone> = { connected: 'g', untested: 'y', error: 'r', disabled: 'n', not_configured: 'n' };
const SIGNATURE: Record<string, { tone: Tone; label: string }> = {
  verified: { tone: 'g', label: 'Verified' },
  failing: { tone: 'r', label: 'Failing' },
  not_received: { tone: 'n', label: 'Not received yet' },
};

export interface GatewayDraft {
  providerKey: string;
  merchantId: string;
  apiKey: string;
  webhookSigningKey: string;
}

/** Client checks before "Save settings" (the API repeats them). */
export function validateGateway(draft: GatewayDraft, config: Pick<GatewayConfig, 'apiKeyLast4'>, providers: ProviderOption[], env: PaymentEnvironment): Record<string, string> {
  const errors: Record<string, string> = {};
  const provider = providers.find((p) => p.key === draft.providerKey);
  if (!provider) errors.providerKey = 'Choose a payment provider.';
  else if (env === 'live' && !provider.supportsLive) errors.providerKey = `${provider.label} cannot process real payments.`;
  if (!/^[A-Za-z0-9_.-]{3,64}$/.test(draft.merchantId.trim())) errors.merchantId = 'Use 3 to 64 letters, numbers, dots, dashes or underscores.';
  if (!config.apiKeyLast4 && !draft.apiKey.trim()) errors.apiKey = 'Enter the API key.';
  return errors;
}

/** True when the form differs from the saved configuration (secrets count when anything was typed). */
export function isGatewayDirty(draft: GatewayDraft, config: Pick<GatewayConfig, 'providerKey' | 'merchantId'>): boolean {
  return (
    draft.providerKey !== (config.providerKey ?? '') ||
    draft.merchantId.trim() !== (config.merchantId ?? '') ||
    draft.apiKey.trim().length > 0 ||
    draft.webhookSigningKey.trim().length > 0
  );
}

/** S15 Payment settings (`/payments/settings`). View: platform.payments.read; edit and test: platform.payments.manage. */
export default function PaymentSettingsPage() {
  const [params, setParams] = useSearchParams();
  const env: PaymentEnvironment = params.get('environment') === 'live' ? 'live' : 'sandbox';
  const health = usePaymentHealth();
  const me = useMe();
  const canManage = useCan('platform.payments.manage');
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const [dirty, setDirty] = useState(false);
  const [pendingEnv, setPendingEnv] = useState<PaymentEnvironment | null>(null);
  const guard = useUnsavedChangesGuard(dirty);
  const switchTo = (next: PaymentEnvironment) => {
    setDirty(false);
    setParams(next === 'live' ? { environment: 'live' } : {}, { replace: true });
  };

  return (
    <Page>
      <PageHeading title="Payment settings" description="Configure the gateway and check payment notifications." />
      <Tabs
        label="Environment"
        value={env}
        onChange={(id) => {
          const next = id === 'live' ? 'live' : 'sandbox';
          if (next === env) return;
          // Edits apply to one environment: switching first asks to discard them (S15 unsaved-changes guard).
          if (dirty) setPendingEnv(next);
          else switchTo(next);
        }}
        items={[
          { id: 'sandbox', label: 'Sandbox' },
          { id: 'live', label: 'Live' },
        ]}
      >
        <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.55fr) minmax(0, 1fr)', alignItems: 'start' }}>
          <GatewayPanel key={env} env={env} timeZone={timeZone} canManage={canManage} onDirtyChange={setDirty} />
          <div className="grid gap-[18px]" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
            {health.isError ? (
              <ErrorState error={health.error} title="Payment health unavailable" onRetry={() => void health.refetch()} retrying={health.isFetching} />
            ) : health.data ? (
              <>
                <HealthPanel health={health.data} timeZone={timeZone} />
                <HealthAlerts health={health.data} />
              </>
            ) : (
              <Skeleton className="h-40" />
            )}
          </div>
        </div>
      </Tabs>
      {health.data && canManage ? <LiveModePanel health={health.data} timeZone={timeZone} /> : null}
      {health.data ? <PaymentEventsPanel environment={health.data.activeEnvironment ?? env} timeZone={timeZone} /> : null}
      <UnsavedChangesDialog
        open={pendingEnv !== null}
        onCancel={() => setPendingEnv(null)}
        onDiscard={() => {
          if (pendingEnv) switchTo(pendingEnv);
          setPendingEnv(null);
        }}
      />
      {guard.dialog}
    </Page>
  );
}

/** S15 states: not configured, webhook signatures failing, live disabled / enabled. */
function HealthAlerts({ health }: { health: PaymentHealth }) {
  return (
    <>
      {!health.activeEnvironment || health.configStatus === 'not_configured' ? (
        <Alert tone="r" title="Gateway not configured">
          Companies cannot check out until a tested gateway is saved.
        </Alert>
      ) : null}
      {health.webhookSignature === 'failing' ? (
        <Alert tone="r" title="Webhook signatures failing">
          Events are being rejected. Check the webhook signing key.
        </Alert>
      ) : null}
      {health.liveEnabled ? (
        <Alert tone="g" icon={CircleCheck} title="Live payments enabled">
          Charges use the live merchant account. Test events are ignored.
        </Alert>
      ) : (
        <Alert tone="y" icon={Clock3} title="Live payments disabled">
          Only test events can affect this environment.
        </Alert>
      )}
    </>
  );
}

/** S15 "Payment events": the latest transactions of the active environment (same cells as UI-05). */
function PaymentEventsPanel({ environment, timeZone }: { environment: PaymentEnvironment; timeZone: string }) {
  const navigate = useNavigate();
  const events = useTransactions({ environment, pageSize: 10 });
  const columns = useMemo<TableColumn<TransactionItem>[]>(
    () => [
      {
        id: 'entry',
        header: 'Entry',
        cell: (r) => (
          <div>
            <b>{r.reference}</b>
            <small className="block">{formatDateTime(r.occurredAt, timeZone)}</small>
          </div>
        ),
      },
      {
        id: 'company',
        header: 'Company',
        cell: (r) => (
          <div>
            {r.company.tradingName}
            <small className="block">{r.company.code}</small>
          </div>
        ),
      },
      {
        id: 'event',
        header: 'Event',
        cell: (r) => (
          <div>
            {r.typeLabel}
            {r.subjectLabel ? <small className="block">{r.subjectLabel}</small> : null}
          </div>
        ),
      },
      { id: 'units', header: 'Units', align: 'right', cell: (r) => (r.units < 0 ? formatSignedNumber(r.units) : formatNumber(r.units)) },
      { id: 'amount', header: 'Amount', align: 'right', cell: (r) => formatAud(r.amountCents) },
      { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="payment" value={r.status} params={{ label: r.statusLabel }} /> },
    ],
    [timeZone],
  );
  return (
    <Panel title="Payment events" flush actions={<ButtonLink to="/ledger" iconAfter={ArrowRight}>Review ledger</ButtonLink>}>
      {events.isError ? (
        <ErrorState error={events.error} title="Payment events unavailable" onRetry={() => void events.refetch()} retrying={events.isFetching} />
      ) : (
        <Table
          caption="Payment events"
          columns={columns}
          rows={events.data?.items ?? []}
          getRowId={(r) => `${r.kind}:${r.id}`}
          getRowHref={(r) => `/transactions/${r.id}`}
          onRowClick={(r) => navigate(`/transactions/${r.id}`)}
          loading={events.isPending}
          skeletonRows={3}
          empty={<EmptyState title={`No ${environment === 'live' ? 'live' : 'sandbox'} payment events yet.`} compact />}
        />
      )}
    </Panel>
  );
}

function HealthPanel({ health, timeZone }: { health: PaymentHealth; timeZone: string }) {
  const signature = SIGNATURE[health.webhookSignature] ?? SIGNATURE.not_received;
  return (
    <Panel title="Connection health" actions={health.liveEnabled ? <Pill tone="g" icon={ShieldCheck}>Live payments on</Pill> : <Pill tone="b">Sandbox only</Pill>}>
      <KeyValueList>
        <KeyValue label="Processing checkouts" value={health.activeEnvironment ? `${health.providerLabel ?? health.providerKey} (${health.activeEnvironment === 'live' ? 'Live' : 'Sandbox'})` : 'No provider connected'} />
        <KeyValue label="Connection" value={<Pill tone={CONFIG_TONES[health.configStatus] ?? 'n'}>{CONFIG_STATUS_LABELS[health.configStatus] ?? health.configStatus}</Pill>} />
        <KeyValue label="Webhook signature" value={<Pill tone={signature.tone}>{signature.label}</Pill>} />
        <KeyValue label="Last webhook" value={health.lastWebhookAt ? formatDateTime(health.lastWebhookAt, timeZone) : 'None yet'} />
        <KeyValue label="Last test" value={health.lastTestAt ? `${formatDateTime(health.lastTestAt, timeZone)} • ${health.lastTestResult?.ok ? 'Passed' : 'Failed'}` : 'Not tested'} />
        <KeyValue
          label="Unmatched events"
          value={health.unmatchedEvents > 0 ? <Link to="/transactions?tab=attention">{formatNumber(health.unmatchedEvents)} to resolve</Link> : 'None'}
        />
      </KeyValueList>
    </Panel>
  );
}

function GatewayPanel({
  env,
  timeZone,
  canManage,
  onDirtyChange,
}: {
  env: PaymentEnvironment;
  timeZone: string;
  canManage: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const toast = useToast();
  const gateway = useGateway(env);
  const providers = useProviders();
  const { save, test } = useGatewayActions();
  const [draft, setDraft] = useState<GatewayDraft>({ providerKey: '', merchantId: '', apiKey: '', webhookSigningKey: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const config = gateway.data;
  const dirty = !!config && canManage && isGatewayDirty(draft, config);

  useEffect(() => {
    if (config) setDraft({ providerKey: config.providerKey ?? '', merchantId: config.merchantId ?? '', apiKey: '', webhookSigningKey: '' });
  }, [config?.rowVersion, config?.environment]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  if (gateway.isError) return <ErrorState error={gateway.error} title="Settings unavailable" onRetry={() => void gateway.refetch()} retrying={gateway.isFetching} />;
  if (!config || !providers.data) return <Skeleton className="h-72" />;
  const options = providers.data.items.filter((p) => env === 'sandbox' || p.supportsLive);
  const set = (key: keyof GatewayDraft, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const onSave = async () => {
    const found = validateGateway(draft, config, providers.data.items, env);
    setErrors(found);
    if (Object.keys(found).length) return;
    setFormError(null);
    try {
      await save.mutateAsync({
        environment: env,
        providerKey: draft.providerKey,
        merchantId: draft.merchantId.trim(),
        currency: 'AUD',
        apiKey: draft.apiKey.trim() || undefined,
        webhookSigningKey: draft.webhookSigningKey.trim() || undefined,
        rowVersion: config.rowVersion,
      });
      toast.success('Payment settings saved. Test the connection before use.');
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error)) {
        const fields = Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0]]));
        setErrors(fields);
        setFormError(Object.keys(fields).length ? null : error.status === 409 ? 'Someone else changed these settings. Reload to see their changes.' : error.message);
        if (error.status === 409) void gateway.refetch();
      } else setFormError('The settings could not be saved. Try again.');
    }
  };

  const onTest = async () => {
    // The test uses the saved values (S15): testing unsaved edits would report on settings nobody saved.
    if (dirty) {
      setFormError('Save settings before testing.');
      return;
    }
    setFormError(null);
    try {
      const result = await test.mutateAsync(env);
      if (result.result === 'passed') toast.success(result.webhookVerified === false ? `${result.message} The signed test webhook did not verify.` : result.message);
      else toast.error(result.message);
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The test could not run. Try again.');
    }
  };

  return (
    <Panel
      title="Gateway connection"
      description={
        env === 'live'
          ? 'Live environment: real card payments. Keys are write-only and never shown again.'
          : 'Sandbox environment: test payments with no real money. Keys are write-only.'
      }
      actions={<Pill tone={CONFIG_TONES[config.configStatus] ?? 'n'}>{CONFIG_STATUS_LABELS[config.configStatus] ?? config.configStatus}</Pill>}
    >
      <div className="grid gap-4">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        {config.lastTestResult ? (
          <Alert tone={config.lastTestResult.ok ? 'g' : 'r'} title={config.lastTestResult.ok ? 'Last test passed' : 'Last test failed'}>
            {config.lastTestResult.message}
            {config.lastTestAt ? ` (${formatDateTime(config.lastTestAt, timeZone)})` : null}
          </Alert>
        ) : null}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Provider" error={errors.providerKey} required>
            <Select
              value={draft.providerKey}
              onChange={(e) => set('providerKey', e.target.value)}
              placeholder="Choose a provider"
              options={options.map((p) => ({ value: p.key, label: p.label }))}
              disabled={!canManage}
            />
          </Field>
          <Field label="Merchant ID" error={errors.merchantId} required>
            <TextInput value={draft.merchantId} onChange={(e) => set('merchantId', e.target.value)} maxLength={64} autoComplete="off" readOnly={!canManage} />
          </Field>
          <Field label="Currency" hint="Payments are taken in Australian dollars only.">
            <TextInput value="AUD" readOnly />
          </Field>
          <Field
            label="API key"
            error={errors.apiKey}
            required={!config.apiKeyLast4}
            hint={config.apiKeyLast4 ? `Stored key ending ${config.apiKeyLast4}${config.apiKeySource === 'environment' ? ' (from the deployment secret manager)' : ''}. Leave blank to keep it.` : undefined}
          >
            <PasswordInput value={draft.apiKey} onChange={(e) => set('apiKey', e.target.value)} autoComplete="new-password" maxLength={255} readOnly={!canManage} />
          </Field>
          <Field
            label="Webhook signing secret"
            error={errors.webhookSigningKey}
            optional
            hint={config.webhookSecretLast4 ? `Stored secret ending ${config.webhookSecretLast4}. Leave blank to keep it.` : 'Copy it from the provider dashboard after adding the callback URL.'}
          >
            <PasswordInput
              value={draft.webhookSigningKey}
              onChange={(e) => set('webhookSigningKey', e.target.value)}
              autoComplete="new-password"
              maxLength={255}
              readOnly={!canManage}
            />
          </Field>
          <Field label="Callback URL" hint="Add this URL to the provider's webhook settings.">
            <TextInput value={config.callbackUrl} readOnly onFocus={(e) => e.currentTarget.select()} />
          </Field>
        </div>
        {canManage ? (
          <div className="between flex flex-wrap gap-2">
            <Button icon={PlugZap} onClick={() => void onTest()} pending={test.isPending} disabled={!config.providerKey}>
              Test connection
            </Button>
            <Button variant="primary" icon={Save} onClick={() => void onSave()} pending={save.isPending}>
              Save settings
            </Button>
          </div>
        ) : (
          <p className="mut">You can view these settings. Changing or testing them needs the payments manage permission.</p>
        )}
      </div>
    </Panel>
  );
}

function LiveModePanel({ health, timeZone }: { health: PaymentHealth; timeZone: string }) {
  const toast = useToast();
  const { liveMode } = useGatewayActions();
  const [open, setOpen] = useState(false);
  const [gateConfirmed, setGateConfirmed] = useState(false);
  const enabling = !health.liveEnabled;
  const blockers: string[] = [];
  if (enabling && !health.liveConfigured) blockers.push('Save the live gateway settings.');
  if (enabling && health.liveConfigured && !health.liveConfigTested) blockers.push('Test the live connection successfully.');
  if (enabling && health.liveGate.enforced && !health.liveGate.satisfied) blockers.push('Finance must approve the release readiness items listed below.');

  const submit = async (reason?: string) => {
    try {
      await liveMode.mutateAsync({ enabled: enabling, reason: reason ?? '', releaseGateConfirmed: enabling ? gateConfirmed : undefined });
      toast.success(enabling ? 'Live payments are on' : 'Checkouts are back on the sandbox');
      setOpen(false);
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      toast.error(isApiError(error) ? error.message : 'The change could not be saved.');
    }
  };

  return (
    <Panel
      title="Live payments"
      description={
        health.liveEnabled
          ? `Live since ${formatDateTime(health.liveActivatedAt, timeZone)}${health.liveActivatedBy ? ` (${health.liveActivatedBy.name})` : ''}.`
          : 'Checkouts use the sandbox until live payments are enabled.'
      }
      actions={
        enabling ? (
          <Button variant="primary" icon={Power} disabled={blockers.length > 0} onClick={() => setOpen(true)}>
            Enable live payments
          </Button>
        ) : (
          <Button icon={Undo2} onClick={() => setOpen(true)}>
            Return to sandbox
          </Button>
        )
      }
    >
      {blockers.length ? (
        <Alert tone="y" title="Before going live">
          <ul className="list-disc pl-5">
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {health.liveGate.items.length ? (
        <ul className="mt-3 grid gap-1.5">
          {health.liveGate.items.map((item) => (
            <li key={item.kind} className="flex flex-wrap items-center gap-2">
              <Pill tone={item.satisfied ? 'g' : 'y'} icon={item.satisfied ? CircleCheck : undefined}>
                {item.satisfied ? 'Approved' : 'Pending'}
              </Pill>
              {item.label}
              {item.reference ? <small>({item.reference})</small> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={enabling ? 'Enable live payments?' : 'Return to sandbox?'}
        description={
          enabling
            ? 'Every new checkout will charge real cards through the live provider. You will confirm with your authenticator code.'
            : 'New checkouts will use the sandbox and no real money will be taken. Checkouts already open finish on the live provider.'
        }
        confirmLabel={enabling ? 'Enable live payments' : 'Return to sandbox'}
        tone={enabling ? 'default' : 'danger'}
        requireReason
        reasonLabel="Reason"
        reasonMinLength={5}
        reasonMaxLength={500}
        pending={liveMode.isPending}
        closeOnConfirm={false}
        onConfirm={(reason) => submit(reason)}
      >
        {enabling ? (
          <Checkbox
            checked={gateConfirmed}
            onChange={(e) => setGateConfirmed(e.target.checked)}
            label="Finance has signed off the live payment release checks."
          />
        ) : null}
      </ConfirmDialog>
    </Panel>
  );
}
