import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { PlugZap, Save } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useMe } from '@solara/api-client/react';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import {
  Alert,
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  NotFoundState,
  NumberInput,
  Page,
  PageHeading,
  Panel,
  PasswordInput,
  Select,
  Skeleton,
  StaleDataAlert,
  StatusPill,
  Switch,
  Table,
  TextInput,
  errorStatus,
  formatDateTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { useIntegration, useIntegrationActions, useIntegrationEvents, type IntegrationDetail, type IntegrationEvent } from './api';
import { ENVIRONMENT_LABELS, integrationPillLabel, integrationPillValue } from './labels';
import { LicencesPanel } from './LicencesPanel';

const EDITABLE = ['maps', 'push', 'file-storage', 'equipment-data'];

type Settings = Record<string, unknown>;

function initialSettings(key: string, saved: Settings | undefined, regions: IntegrationDetail['regions']): Settings {
  const s = saved ?? {};
  switch (key) {
    case 'maps':
      return { layers: Array.isArray(s.layers) ? s.layers : ['map'] };
    case 'push':
      return { keyId: s.keyId ?? '', teamId: s.teamId ?? '', appBundleId: s.appBundleId ?? '' };
    case 'file-storage':
      return { bucket: s.bucket ?? '', region: s.region ?? regions[0]?.value ?? '', encryptionKeyAlias: s.encryptionKeyAlias ?? '', signedUrlMinutes: typeof s.signedUrlMinutes === 'number' ? s.signedUrlMinutes : 5 };
    case 'equipment-data':
      return { sourceName: s.sourceName ?? '', syncMode: s.syncMode ?? 'manual_csv', feedUrl: s.feedUrl ?? '', dailyRunTime: s.dailyRunTime ?? '' };
    default:
      return { ...s };
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function SettingsFields({ detail, settings, set, errors, disabled }: { detail: IntegrationDetail; settings: Settings; set: (k: string, v: unknown) => void; errors: Record<string, string>; disabled: boolean }) {
  const err = (k: string) => errors[k] ?? errors[`settings.${k}`];
  switch (detail.key) {
    case 'maps': {
      const layers = (settings.layers as string[]) ?? [];
      const toggle = (layer: string, on: boolean) => set('layers', on ? [...new Set([...layers, layer])] : layers.filter((l) => l !== layer));
      return (
        <fieldset className="stack">
          <legend>Map layers</legend>
          <Checkbox label="Map" checked={layers.includes('map')} disabled={disabled} onChange={(ev) => toggle('map', ev.target.checked)} />
          <Checkbox label="Satellite" checked={layers.includes('satellite')} disabled={disabled} onChange={(ev) => toggle('satellite', ev.target.checked)} />
          {err('layers') ? <small className="error">{err('layers')}</small> : null}
          <small className="muted">Address search is limited to Australia. Manual pin confirmation is always available.</small>
        </fieldset>
      );
    }
    case 'push':
      return (
        <div className="grid" style={{ ['--cols' as string]: 3 }}>
          <Field label="App bundle ID" name="appBundleId" required error={err('appBundleId')}>
            <TextInput value={str(settings.appBundleId)} disabled={disabled} onChange={(ev) => set('appBundleId', ev.target.value)} />
          </Field>
          <Field label="Key ID" name="keyId" error={err('keyId')} hint="Required for live push.">
            <TextInput value={str(settings.keyId)} disabled={disabled} onChange={(ev) => set('keyId', ev.target.value)} />
          </Field>
          <Field label="Team ID" name="teamId" error={err('teamId')} hint="Required for live push.">
            <TextInput value={str(settings.teamId)} disabled={disabled} onChange={(ev) => set('teamId', ev.target.value)} />
          </Field>
        </div>
      );
    case 'file-storage':
      return (
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Field label="Bucket" name="bucket" required error={err('bucket')}>
            <TextInput value={str(settings.bucket)} disabled={disabled} onChange={(ev) => set('bucket', ev.target.value)} />
          </Field>
          <Field label="Region" name="region" required error={err('region')} hint="Evidence stays in Australia.">
            <Select options={detail.regions} value={str(settings.region)} disabled={disabled} onChange={(ev) => set('region', ev.target.value)} />
          </Field>
          <Field label="Encryption key alias" name="encryptionKeyAlias" required error={err('encryptionKeyAlias')}>
            <TextInput value={str(settings.encryptionKeyAlias)} disabled={disabled} onChange={(ev) => set('encryptionKeyAlias', ev.target.value)} />
          </Field>
          <Field label="Signed link lifetime" name="signedUrlMinutes" required error={err('signedUrlMinutes')}>
            <NumberInput integer unit="minutes" value={(settings.signedUrlMinutes as number | null) ?? null} disabled={disabled} onChange={(v) => set('signedUrlMinutes', v)} />
          </Field>
        </div>
      );
    case 'equipment-data':
      return (
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Field label="Source name" name="sourceName" required error={err('sourceName')}>
            <TextInput value={str(settings.sourceName)} disabled={disabled} onChange={(ev) => set('sourceName', ev.target.value)} />
          </Field>
          <Field label="Updates" name="syncMode" required error={err('syncMode')}>
            <Select
              value={str(settings.syncMode)}
              disabled={disabled}
              onChange={(ev) => set('syncMode', ev.target.value)}
              options={[
                { value: 'manual_csv', label: 'Manual CSV import' },
                { value: 'scheduled_feed', label: 'Scheduled feed' },
              ]}
            />
          </Field>
          {settings.syncMode === 'scheduled_feed' ? (
            <>
              <Field label="Feed address" name="feedUrl" required error={err('feedUrl')}>
                <TextInput value={str(settings.feedUrl)} disabled={disabled} onChange={(ev) => set('feedUrl', ev.target.value)} />
              </Field>
              <Field label="Daily run time" name="dailyRunTime" required error={err('dailyRunTime')} hint="HH:MM, platform time zone.">
                <TextInput value={str(settings.dailyRunTime)} disabled={disabled} onChange={(ev) => set('dailyRunTime', ev.target.value)} />
              </Field>
            </>
          ) : null}
        </div>
      );
    default:
      return null;
  }
}

function Editor({ detail, onReload }: { detail: IntegrationDetail; onReload: () => void }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const { save, test } = useIntegrationActions(detail.key);
  const events = useIntegrationEvents(detail.key);
  const active = detail.environments.find((e) => e.isActive) ?? detail.environments[0];
  const [environment, setEnvironment] = useState(active?.environment ?? 'sandbox');
  const current = detail.environments.find((e) => e.environment === environment);
  const [provider, setProvider] = useState(current?.provider ?? detail.providers[0]?.value ?? '');
  const [enabled, setEnabled] = useState(current?.enabled ?? true);
  const [settings, setSettings] = useState<Settings>(() => initialSettings(detail.key, current?.settings, detail.regions));
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const disabled = !detail.canManage;

  useEffect(() => {
    const env = detail.environments.find((e) => e.environment === environment);
    setProvider(env?.provider ?? detail.providers[0]?.value ?? '');
    setEnabled(env?.enabled ?? true);
    setSettings(initialSettings(detail.key, env?.settings, detail.regions));
    setSecrets({});
  }, [detail, environment]);

  const submit = async () => {
    setErrors({});
    setFormError(null);
    const filled = Object.fromEntries(Object.entries(secrets).filter(([, v]) => v.trim()));
    const run = () => save.mutateAsync({ environment, provider, enabled, settings, secrets: Object.keys(filled).length ? filled : undefined, rowVersion: current?.rowVersion ?? 0 });
    try {
      await (Object.keys(filled).length ? stepUp(run) : run());
      toast.success(`${detail.name} saved`);
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      if (isApiError(error, 'STALE_VERSION')) return setStale(true);
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        setErrors(Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0] ?? ''])));
        setFormError(error.message);
        return;
      }
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  const runTest = async () => {
    try {
      const result = await test.mutateAsync();
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    } catch (error) {
      toast.error(isApiError(error) ? error.message : 'The connection test failed. Try again.');
    }
  };

  const columns: TableColumn<IntegrationEvent>[] = [
    { id: 'time', header: 'Time', cell: (e) => formatDateTime(e.occurredAt, timeZone) },
    { id: 'event', header: 'Event', cell: (e) => e.event },
    { id: 'actor', header: 'By', cell: (e) => e.actorName ?? 'System' },
    { id: 'result', header: 'Result', cell: (e) => <StatusPill domain="activityResult" value={e.result === 'failed' ? 'failed' : e.result === 'denied' ? 'denied' : 'processed'} /> },
  ];

  return (
    <>
      <PageHeading
        title={detail.name}
        description={detail.description}
        back={{ to: '/integrations', label: 'Back to integrations' }}
        meta={<StatusPill domain="integration" value={integrationPillValue(detail.status)} params={{ label: integrationPillLabel(detail.status) }} />}
        actions={
          detail.canManage ? (
            <Button icon={PlugZap} onClick={() => void runTest()} pending={test.isPending} pendingLabel="Testing…" disabled={!detail.environments.length}>
              Test connection
            </Button>
          ) : null
        }
      />
      {detail.status === 'outage' || detail.status === 'degraded' ? (
        <Alert tone={detail.status === 'outage' ? 'r' : 'y'} title={`${detail.consecutiveFailures} failed check${detail.consecutiveFailures === 1 ? '' : 's'} in a row`}>
          {detail.lastError ? `${detail.lastError} ` : ''}
          {detail.consequence}
        </Alert>
      ) : null}
      {stale ? (
        <StaleDataAlert
          onReload={() => {
            setStale(false);
            onReload();
          }}
        />
      ) : null}
      {formError ? <Alert tone="r">{formError}</Alert> : null}
      <div className="grid" style={{ gridTemplateColumns: '1.6fr 1fr' }}>
        <Panel title="Connection">
          <div className="stack">
            <div className="grid" style={{ ['--cols' as string]: 2 }}>
              <Field label="Environment" name="environment" hint="Saving makes this environment the active one.">
                <Select value={environment} disabled={disabled} onChange={(ev) => setEnvironment(ev.target.value)} options={['sandbox', 'live'].map((v) => ({ value: v, label: ENVIRONMENT_LABELS[v] ?? v }))} />
              </Field>
              <Field label="Provider" name="provider" required error={errors.provider}>
                <Select value={provider} disabled={disabled} onChange={(ev) => setProvider(ev.target.value)} options={detail.providers} />
              </Field>
            </div>
            <SettingsFields detail={detail} settings={settings} set={(k, v) => setSettings((s) => ({ ...s, [k]: v }))} errors={errors} disabled={disabled} />
            {detail.secretFields.map((f) => {
              const state = current?.secrets.find((s) => s.name === f.value);
              return (
                <Field
                  key={f.value}
                  label={f.label}
                  name={`secret-${f.value}`}
                  error={errors[`secrets.${f.value}`]}
                  hint={state?.configured ? `Saved value ending ${state.last4 ?? '••••'}. Leave blank to keep it; a new value needs step-up.` : 'Write-only: encrypted and never shown again.'}
                >
                  <PasswordInput autoComplete="new-password" toggleLabel="Show value" disabled={disabled} value={secrets[f.value] ?? ''} onChange={(ev) => setSecrets((s) => ({ ...s, [f.value]: ev.target.value }))} />
                </Field>
              );
            })}
            <Switch label="Service enabled" checked={enabled} disabled={disabled} onChange={(ev) => setEnabled(ev.target.checked)} />
            {detail.canManage ? (
              <div>
                <Button variant="primary" icon={Save} onClick={() => void submit()} pending={save.isPending} pendingLabel="Saving…">
                  Save connection
                </Button>
              </div>
            ) : (
              <Alert tone="b">You can view this service. Ask a platform owner to change it.</Alert>
            )}
          </div>
        </Panel>
        <Panel title="Status">
          <KeyValueList>
            <KeyValue label="Active environment" value={active ? (ENVIRONMENT_LABELS[active.environment] ?? active.environment) : 'Not configured'} />
            <KeyValue label="Configuration" value={current ? current.configStatus.replace(/_/g, ' ') : 'Not configured'} />
            <KeyValue label="Last test" value={current?.lastTestedAt ? formatDateTime(current.lastTestedAt, timeZone, { zone: true }) : 'Never'} />
            <KeyValue label="Result" value={current?.lastTestResult ? `${current.lastTestResult.ok ? 'Passed' : 'Failed'}: ${current.lastTestResult.message}` : '—'} />
            {current?.lastTestResult?.latencyMs != null ? <KeyValue label="Response time" value={`${current.lastTestResult.latencyMs} ms`} /> : null}
            <KeyValue label="When not connected" value={detail.consequence} />
          </KeyValueList>
        </Panel>
      </div>
      {detail.key === 'equipment-data' ? <LicencesPanel canManage={detail.canManage} /> : null}
      <Panel title="Events" flush>
        {events.isError ? (
          <ErrorState error={events.error} thing="events" onRetry={() => void events.refetch()} />
        ) : (
          <Table caption={`${detail.name} events`} columns={columns} rows={events.data?.items ?? []} getRowId={(e) => e.id} loading={events.isPending} empty={<EmptyState title="No events yet." compact />} />
        )}
      </Panel>
    </>
  );
}

/** UI-12-A Integration detail (`/integrations/:integrationKey`). Email & SMS and payments have their own screens. */
export default function IntegrationDetailPage() {
  const { integrationKey = '' } = useParams();
  const editable = EDITABLE.includes(integrationKey);
  const detail = useIntegration(integrationKey, editable);
  if (integrationKey === 'email-sms') return <Navigate to="/communications" replace />;
  if (integrationKey === 'payments') return <Navigate to="/payments/settings" replace />;
  return (
    <Page>
      {!editable || (detail.isError && errorStatus(detail.error) === 404) ? (
        <NotFoundState backTo="/integrations" backLabel="Back to integrations" />
      ) : detail.isError ? (
        <ErrorState error={detail.error} thing="the integration" onRetry={() => void detail.refetch()} />
      ) : !detail.data ? (
        <Skeleton height={420} />
      ) : (
        <Editor detail={detail.data} onReload={() => void detail.refetch()} />
      )}
    </Page>
  );
}
