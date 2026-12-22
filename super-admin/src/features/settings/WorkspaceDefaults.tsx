import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Info, Save } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useAuth } from '@solara/api-client/react';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import { Alert, Button, ConfirmDialog, Field, FormErrorSummary, Panel, Select, StaleDataAlert, TextInput, useToast } from '@solara/ui';
import { useSettingsActions, type PlatformSettingItem, type PlatformSettingsResponse } from './api';

/** Registry keys behind the S21 "Workspace defaults" form. */
export const WORKSPACE_KEYS = {
  displayName: 'platform.displayName',
  market: 'platform.market',
  timeZone: 'platform.timezone',
  currency: 'platform.currency',
  dateFormat: 'platform.dateFormat',
  language: 'platform.language',
  sessionTimeout: 'security.sessionIdleMinutes',
  phishingResistantMfa: 'security.adminMfaPhishingResistant',
  restrictedModules: 'platform.restrictedModules',
} as const;

export interface WorkspaceDraft {
  displayName: string;
  timeZone: string;
  dateFormat: string;
  sessionTimeout: string;
  adminMfa: 'required' | 'phishing_resistant';
}

/** S21 wording of the restricted module codes stored in platform.restrictedModules (BRD p2). */
const MODULE_LABELS: Record<string, string> = {
  battery_only: 'Battery-only',
  hot_water: 'hot water',
  prc: 'PRC',
  external_trading: 'external trading',
};

/** "Battery-only, hot water, PRC and external trading remain disabled for the pilot." */
export function restrictedModulesSentence(codes: readonly string[]): string | null {
  if (!codes.length) return null;
  const labels = codes.map((c) => MODULE_LABELS[c] ?? c.replace(/_/g, ' '));
  const first = labels[0].charAt(0).toUpperCase() + labels[0].slice(1);
  const all = [first, ...labels.slice(1)];
  const list = all.length === 1 ? all[0] : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
  return `${list} remain${all.length === 1 ? 's' : ''} disabled for the pilot.`;
}

function byKey(items: PlatformSettingItem[]): Map<string, PlatformSettingItem> {
  return new Map(items.map((i) => [i.key, i]));
}

export function draftFrom(items: PlatformSettingItem[]): WorkspaceDraft {
  const s = byKey(items);
  const str = (key: string) => (s.get(key)?.value == null ? '' : String(s.get(key)!.value));
  return {
    displayName: str(WORKSPACE_KEYS.displayName),
    timeZone: str(WORKSPACE_KEYS.timeZone),
    dateFormat: str(WORKSPACE_KEYS.dateFormat),
    sessionTimeout: str(WORKSPACE_KEYS.sessionTimeout),
    adminMfa: s.get(WORKSPACE_KEYS.phishingResistantMfa)?.value === true ? 'phishing_resistant' : 'required',
  };
}

/** Client checks before "Save defaults" (the API repeats them). */
export function validateWorkspace(draft: WorkspaceDraft, keys?: ReadonlySet<string>): Record<string, string> {
  const errors: Record<string, string> = {};
  const has = (key: string) => !keys || keys.has(key);
  const name = draft.displayName.trim();
  if (has(WORKSPACE_KEYS.displayName) && (name.length < 2 || name.length > 40)) errors.displayName = 'Use 2 to 40 characters.';
  if (has(WORKSPACE_KEYS.timeZone) && !draft.timeZone) errors.timeZone = 'Choose a time zone.';
  if (has(WORKSPACE_KEYS.dateFormat) && !draft.dateFormat) errors.dateFormat = 'Choose a date format.';
  if (has(WORKSPACE_KEYS.sessionTimeout) && !draft.sessionTimeout) errors.sessionTimeout = 'Choose a session timeout.';
  return errors;
}

/** The registry changes a draft makes, each with the rowVersion it was loaded with. */
export function workspaceChanges(items: PlatformSettingItem[], draft: WorkspaceDraft): Array<{ key: string; value: unknown; rowVersion: number }> {
  const s = byKey(items);
  const current = draftFrom(items);
  const changes: Array<{ key: string; value: unknown; rowVersion: number }> = [];
  const push = (key: string, value: unknown) => {
    const item = s.get(key);
    if (item) changes.push({ key, value, rowVersion: item.rowVersion });
  };
  if (draft.displayName.trim() !== current.displayName) push(WORKSPACE_KEYS.displayName, draft.displayName.trim());
  if (draft.timeZone !== current.timeZone) push(WORKSPACE_KEYS.timeZone, draft.timeZone);
  if (draft.dateFormat !== current.dateFormat) push(WORKSPACE_KEYS.dateFormat, draft.dateFormat);
  if (draft.sessionTimeout !== current.sessionTimeout) push(WORKSPACE_KEYS.sessionTimeout, Number(draft.sessionTimeout));
  if (draft.adminMfa !== current.adminMfa) push(WORKSPACE_KEYS.phishingResistantMfa, draft.adminMfa === 'phishing_resistant');
  return changes;
}

const FIELD_LABELS: Record<string, string> = {
  displayName: 'Display name',
  timeZone: 'Time zone',
  dateFormat: 'Default date format',
  sessionTimeout: 'Session timeout',
  adminMfa: 'Admin MFA',
};
const KEY_TO_FIELD: Record<string, keyof WorkspaceDraft> = {
  [WORKSPACE_KEYS.displayName]: 'displayName',
  [WORKSPACE_KEYS.timeZone]: 'timeZone',
  [WORKSPACE_KEYS.dateFormat]: 'dateFormat',
  [WORKSPACE_KEYS.sessionTimeout]: 'sessionTimeout',
  [WORKSPACE_KEYS.phishingResistantMfa]: 'adminMfa',
};

/** S21 "Workspace defaults": the localisation and administrator-access settings of the registry as one form. */
export function WorkspaceDefaultsPanel({
  settings,
  onDirtyChange,
  onReload,
  onSaved,
}: {
  settings: PlatformSettingsResponse;
  onDirtyChange: (dirty: boolean) => void;
  onReload: () => void;
  /** Called after a successful save, before leaving for the dashboard (releases the unsaved-changes guard). */
  onSaved: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const stepUp = useStepUp();
  const { saveSettings } = useSettingsActions();
  const items = settings.items;
  const canManage = settings.canManage;
  const s = useMemo(() => byKey(items), [items]);
  const keys = useMemo(() => new Set(items.map((i) => i.key)), [items]);
  const [draft, setDraft] = useState<WorkspaceDraft>(() => draftFrom(items));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [confirmZone, setConfirmZone] = useState(false);
  const loadedVersions = items.map((i) => i.rowVersion).join(',');

  useEffect(() => {
    setDraft(draftFrom(items));
  }, [loadedVersions]); // eslint-disable-line react-hooks/exhaustive-deps

  const changes = workspaceChanges(items, draft);
  const dirty = canManage && changes.length > 0;
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const set = <K extends keyof WorkspaceDraft>(key: K, value: WorkspaceDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const label = (key: string) => {
    const item = s.get(key);
    return item ? (item.allowed?.find((a) => String(a.value) === String(item.value))?.label ?? String(item.value ?? '')) : '';
  };
  const option = (key: string) => s.get(key)?.allowed?.map((a) => ({ value: String(a.value), label: a.label })) ?? [];
  const sessionOptions = option(WORKSPACE_KEYS.sessionTimeout).map((o) => ({ ...o, label: /^\d+$/.test(o.label) ? `${o.label} minutes` : o.label }));
  const restricted = restrictedModulesSentence(Array.isArray(s.get(WORKSPACE_KEYS.restrictedModules)?.value) ? (s.get(WORKSPACE_KEYS.restrictedModules)!.value as string[]) : []);

  const save = async () => {
    setFormError(null);
    const found = validateWorkspace(draft, keys);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (!changes.length) {
      toast.info('No changes to save.');
      return;
    }
    const run = () => saveSettings.mutateAsync({ changes });
    const sensitive = changes.some((c) => s.get(c.key)?.requiresStepUp);
    try {
      await (sensitive ? stepUp(run) : run());
      onDirtyChange(false);
      onSaved();
      toast.success('Platform defaults saved');
      navigate('/dashboard');
    } catch (err) {
      if (isStepUpCancelled(err)) return;
      if (isApiError(err, 'STALE_VERSION')) {
        setStale(true);
        return;
      }
      if (isApiError(err) && Object.keys(err.fieldErrors).length) {
        const mapped: Record<string, string> = {};
        for (const [key, messages] of Object.entries(err.fieldErrors)) {
          const settingKey = key.replace(/^changes\.\d+\./, '');
          const field = KEY_TO_FIELD[settingKey] ?? KEY_TO_FIELD[key];
          if (field) mapped[field] = messages[0] ?? err.message;
        }
        setErrors(mapped);
        if (!Object.keys(mapped).length) setFormError(err.message);
        return;
      }
      setFormError(isApiError(err) ? err.message : 'The defaults could not be saved. Try again.');
    }
  };

  const onSave = () => {
    setSubmitCount((n) => n + 1);
    // S21: a time-zone change first asks for confirmation (reports and activity dates regroup).
    if (draft.timeZone !== draftFrom(items).timeZone && !Object.keys(validateWorkspace(draft, keys)).length) setConfirmZone(true);
    else void save();
  };

  const [submitCount, setSubmitCount] = useState(0);
  // Hidden while the server signs portal users in with a password only (WEB_MFA_ENABLED).
  const usesMfa = useAuth().me?.session.webMfaEnabled === true;
  const summary = Object.entries(errors).map(([name, message]) => ({ name, message }));

  return (
    <Panel title="Workspace defaults">
      <div className="stack">
        {stale ? <StaleDataAlert onReload={onReload} /> : null}
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <FormErrorSummary errors={summary} labels={FIELD_LABELS} submitCount={submitCount} />
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Field label="Display name" name="displayName" error={errors.displayName} required>
            <TextInput value={draft.displayName} onChange={(e) => set('displayName', e.target.value)} maxLength={40} readOnly={!canManage} />
          </Field>
          <Field label="Market" hint="Australia only in the pilot.">
            <Select value={String(s.get(WORKSPACE_KEYS.market)?.value ?? '')} options={option(WORKSPACE_KEYS.market)} disabled onChange={() => undefined} />
          </Field>
          <Field label="Time zone" name="timeZone" error={errors.timeZone} required>
            <Select value={draft.timeZone} onChange={(e) => set('timeZone', e.target.value)} options={settings.timeZones.map((z) => ({ value: z, label: z }))} disabled={!canManage} />
          </Field>
          <Field label="Currency">
            <Select value={String(s.get(WORKSPACE_KEYS.currency)?.value ?? '')} options={option(WORKSPACE_KEYS.currency)} disabled onChange={() => undefined} />
          </Field>
          <Field label="Default date format" name="dateFormat" error={errors.dateFormat} required>
            <Select value={draft.dateFormat} onChange={(e) => set('dateFormat', e.target.value)} options={option(WORKSPACE_KEYS.dateFormat)} disabled={!canManage} />
          </Field>
          <Field label="Language">
            <Select value={String(s.get(WORKSPACE_KEYS.language)?.value ?? '')} options={option(WORKSPACE_KEYS.language)} disabled onChange={() => undefined} />
          </Field>
          <Field label="Session timeout" name="sessionTimeout" error={errors.sessionTimeout} required hint="Applies at the next token refresh.">
            <Select value={draft.sessionTimeout} onChange={(e) => set('sessionTimeout', e.target.value)} options={sessionOptions} disabled={!canManage} />
          </Field>
          {usesMfa ? (
            <Field label="Admin MFA" name="adminMfa" required hint="Applies to other administrators at their next sign-in.">
              <Select
                value={draft.adminMfa}
                onChange={(e) => set('adminMfa', e.target.value as WorkspaceDraft['adminMfa'])}
                options={[
                  { value: 'required', label: 'Required' },
                  { value: 'phishing_resistant', label: 'Required — passkey or security key only' },
                ]}
                disabled={!canManage}
              />
            </Field>
          ) : null}
        </div>
        {restricted ? (
          <Alert tone="b" icon={Info} title="Restricted modules">
            {restricted}
          </Alert>
        ) : null}
        {canManage ? (
          <div>
            <Button variant="primary" icon={Save} onClick={onSave} pending={saveSettings.isPending} pendingLabel="Saving…">
              Save defaults
            </Button>
          </div>
        ) : (
          <p className="mut">Current values: {label(WORKSPACE_KEYS.timeZone) || draft.timeZone}. Changing them needs the settings manage permission.</p>
        )}
      </div>
      <ConfirmDialog
        open={confirmZone}
        onClose={() => setConfirmZone(false)}
        title="Change the platform time zone?"
        description={`Daily reports and activity dates will be grouped by ${draft.timeZone} from now on.`}
        confirmLabel="Change time zone"
        onConfirm={async () => {
          setConfirmZone(false);
          await save();
        }}
      />
    </Panel>
  );
}
