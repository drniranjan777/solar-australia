import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import { Alert, Button, Checkbox, Field, KeyValue, KeyValueList, Modal, NumberInput, Select, StaleDataAlert, Switch, TextInput, Textarea, useToast } from '@solara/ui';
import { useSettingsActions, type PlatformSettingItem } from './api';
import { formatSettingValue } from './format';

interface Props {
  setting: PlatformSettingItem | null;
  timeZones: string[];
  onClose: () => void;
  onReload: () => void;
}

type Draft = { kind: 'boolean'; value: boolean } | { kind: 'number'; value: number | null } | { kind: 'text'; value: string } | { kind: 'list'; value: string[] };

function draftOf(s: PlatformSettingItem): Draft {
  switch (s.valueType) {
    case 'boolean':
      return { kind: 'boolean', value: s.value === true };
    case 'integer':
      return s.allowed ? { kind: 'text', value: s.value == null ? '' : String(s.value) } : { kind: 'number', value: typeof s.value === 'number' ? s.value : null };
    case 'string_array':
    case 'integer_array':
      return { kind: 'list', value: Array.isArray(s.value) ? s.value.map(String) : [] };
    case 'object':
      return { kind: 'text', value: JSON.stringify(s.value ?? null, null, 2) };
    default:
      return { kind: 'text', value: s.value == null ? '' : String(s.value) };
  }
}

function valueOf(s: PlatformSettingItem, d: Draft): { ok: true; value: unknown } | { ok: false; message: string } {
  if (d.kind === 'boolean') return { ok: true, value: d.value };
  if (d.kind === 'number') {
    if (d.value === null) return s.nullable ? { ok: true, value: null } : { ok: false, message: 'Enter a whole number.' };
    if (!Number.isInteger(d.value)) return { ok: false, message: 'Enter a whole number.' };
    if (s.min !== null && d.value < s.min) return { ok: false, message: `Use ${s.min} or more.` };
    if (s.max !== null && d.value > s.max) return { ok: false, message: `Use ${s.max} or less.` };
    return { ok: true, value: d.value };
  }
  if (d.kind === 'list') {
    if (s.valueType === 'integer_array') {
      const nums = d.value.filter((v) => v.trim() !== '').map((v) => Number(v.trim()));
      if (nums.some((n) => !Number.isInteger(n))) return { ok: false, message: 'Enter whole numbers separated by commas.' };
      return { ok: true, value: nums };
    }
    return { ok: true, value: d.value.map((v) => v.trim()).filter(Boolean) };
  }
  if (s.valueType === 'object') {
    try {
      return { ok: true, value: JSON.parse(d.value) as unknown };
    } catch {
      return { ok: false, message: 'Enter valid JSON.' };
    }
  }
  if (s.valueType === 'integer') return { ok: true, value: Number(d.value) };
  if (d.value === '' && s.nullable) return { ok: true, value: null };
  return { ok: true, value: d.value };
}

/** S21 "Edit setting": typed editor from the registry, optional reason, step-up for sensitive settings. */
export function SettingModal({ setting, timeZones, onClose, onReload }: Props) {
  const toast = useToast();
  const stepUp = useStepUp();
  const { saveSettings } = useSettingsActions();
  const [draft, setDraft] = useState<Draft>({ kind: 'text', value: '' });
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!setting) return;
    setDraft(draftOf(setting));
    setReason('');
    setError(null);
    setFormError(null);
    setStale(false);
  }, [setting]);

  if (!setting) return null;
  const s = setting;

  const save = async () => {
    setError(null);
    setFormError(null);
    const parsed = valueOf(s, draft);
    if (!parsed.ok) return setError(parsed.message);
    const run = () => saveSettings.mutateAsync({ changes: [{ key: s.key, value: parsed.value, rowVersion: s.rowVersion }], reason: reason.trim() || undefined });
    try {
      await (s.requiresStepUp ? stepUp(run) : run());
      toast.success(`${s.label} saved`);
      onClose();
    } catch (err) {
      if (isStepUpCancelled(err)) return;
      if (isApiError(err, 'STALE_VERSION')) return setStale(true);
      if (isApiError(err) && Object.keys(err.fieldErrors).length) return setError(Object.values(err.fieldErrors)[0]?.[0] ?? err.message);
      setFormError(isApiError(err) ? err.message : 'Something went wrong. Try again.');
    }
  };

  const options = s.key === 'platform.timezone' ? timeZones.map((z) => ({ value: z, label: z })) : s.allowed?.map((a) => ({ value: String(a.value), label: a.label }));

  let editor;
  if (draft.kind === 'boolean') {
    editor = <Switch label={s.label} checked={draft.value} onChange={(ev) => setDraft({ kind: 'boolean', value: ev.target.checked })} />;
  } else if (draft.kind === 'number') {
    editor = (
      <Field label="Value" name="value" error={error} hint={s.min !== null || s.max !== null ? `Allowed: ${s.min ?? '…'} to ${s.max ?? '…'}` : undefined}>
        <NumberInput integer unit={s.unit ?? undefined} value={draft.value} onChange={(v) => setDraft({ kind: 'number', value: v })} />
      </Field>
    );
  } else if (draft.kind === 'list') {
    const list = draft.value;
    editor = s.allowed ? (
      <fieldset className="stack">
        <legend>Values</legend>
        {s.allowed.map((a) => (
          <Checkbox
            key={String(a.value)}
            label={a.label}
            checked={list.includes(String(a.value))}
            onChange={(ev) => setDraft({ kind: 'list', value: ev.target.checked ? [...list, String(a.value)] : list.filter((v) => v !== String(a.value)) })}
          />
        ))}
        {error ? <small className="error">{error}</small> : null}
      </fieldset>
    ) : (
      <Field label="Values" name="value" error={error} hint="Separate values with commas.">
        <TextInput value={list.join(', ')} onChange={(ev) => setDraft({ kind: 'list', value: ev.target.value.split(',') })} />
      </Field>
    );
  } else if (options) {
    editor = (
      <Field label="Value" name="value" error={error}>
        <Select options={options} value={draft.value} onChange={(ev) => setDraft({ kind: 'text', value: ev.target.value })} />
      </Field>
    );
  } else if (s.valueType === 'object') {
    editor = (
      <Field label="Value (JSON)" name="value" error={error}>
        <Textarea rows={8} value={draft.value} onChange={(ev) => setDraft({ kind: 'text', value: ev.target.value })} />
      </Field>
    );
  } else {
    editor = (
      <Field label="Value" name="value" error={error}>
        <TextInput value={draft.value} onChange={(ev) => setDraft({ kind: 'text', value: ev.target.value })} />
      </Field>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      busy={saveSettings.isPending}
      title={`Edit ${s.label}`}
      description={s.description}
      footer={
        <>
          <Button onClick={onClose} disabled={saveSettings.isPending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Save} onClick={() => void save()} pending={saveSettings.isPending} pendingLabel="Saving…">
            Save setting
          </Button>
        </>
      }
    >
      <div className="stack">
        {stale ? (
          <StaleDataAlert
            onReload={() => {
              onReload();
              onClose();
            }}
          />
        ) : null}
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        {s.requiresStepUp ? <Alert tone="y">This is a sensitive setting. You will be asked to confirm it’s you.</Alert> : null}
        <KeyValueList>
          <KeyValue label="Key" value={<code>{s.key}</code>} />
          <KeyValue label="Default" value={formatSettingValue({ ...s, value: s.defaultValue })} />
        </KeyValueList>
        {editor}
        <Field label="Reason" name="reason" optional hint="Recorded in the audit log.">
          <Textarea rows={2} maxLength={500} value={reason} onChange={(ev) => setReason(ev.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
