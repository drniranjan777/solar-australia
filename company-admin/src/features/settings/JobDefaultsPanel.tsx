import { useEffect, useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import { Alert, Button, Checkbox, Field, Panel, Select, TextInput, useToast } from '@solara/ui';
import { useSettingsMutations, type CompanySettingsResponse } from './api';
import { StaleAlert, errorMessage, fieldErrorsOf, isStale } from './shared';

interface Values {
  defaultJobType: string;
  coesRequiredDefault: boolean;
  credentialExpiryWarningDays: string;
  fieldShareTeamPhone: boolean;
  businessHoursStart: string;
  businessHoursEnd: string;
}

function toValues(s: CompanySettingsResponse): Values {
  return {
    defaultJobType: s.defaults.defaultJobType ?? '',
    coesRequiredDefault: s.defaults.coesRequiredDefault,
    credentialExpiryWarningDays: s.defaults.credentialExpiryWarningDays === null ? '' : String(s.defaults.credentialExpiryWarningDays),
    fieldShareTeamPhone: s.defaults.fieldShareTeamPhone,
    businessHoursStart: s.defaults.businessHours?.start ?? '',
    businessHoursEnd: s.defaults.businessHours?.end ?? '',
  };
}

export function warningDaysError(text: string): string | undefined {
  if (!text.trim()) return undefined;
  const n = Number(text);
  if (!Number.isInteger(n)) return 'Enter a whole number of days.';
  if (n < 1) return 'Enter at least 1 day.';
  if (n > 180) return 'Enter 180 days or fewer.';
  return undefined;
}

/** Both times or neither; closing after opening (the API checks the same). */
export function businessHoursErrors(start: string, end: string): Record<string, string | undefined> {
  if (!start && !end) return {};
  if (!start) return { businessHoursStart: 'Enter the opening time.' };
  if (!end) return { businessHoursEnd: 'Enter the closing time.' };
  if (end <= start) return { businessHoursEnd: 'The closing time must be later than the opening time.' };
  return {};
}

/** Job and team defaults the company may set (job type, COES default, credential warning, field contact). */
export function JobDefaultsPanel({ settings, onReload, reloading }: { settings: CompanySettingsResponse; onReload: () => void; reloading: boolean }) {
  const toast = useToast();
  const { defaults } = useSettingsMutations();
  const [values, setValues] = useState<Values>(() => toValues(settings));
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const readOnly = !settings.canManage;

  useEffect(() => {
    setValues(toValues(settings));
    setStale(false);
  }, [settings.profile.rowVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFailure(null);
    const daysError = warningDaysError(values.credentialExpiryWarningDays);
    const hoursErrors = businessHoursErrors(values.businessHoursStart, values.businessHoursEnd);
    setErrors({ credentialExpiryWarningDays: daysError, ...hoursErrors });
    if (daysError || Object.keys(hoursErrors).length) return;
    try {
      await defaults.mutateAsync({
        rowVersion: settings.profile.rowVersion,
        defaultJobType: values.defaultJobType || null,
        coesRequiredDefault: values.coesRequiredDefault,
        credentialExpiryWarningDays: values.credentialExpiryWarningDays.trim() ? Number(values.credentialExpiryWarningDays) : null,
        fieldShareTeamPhone: values.fieldShareTeamPhone,
        businessHoursStart: values.businessHoursStart || null,
        businessHoursEnd: values.businessHoursEnd || null,
      });
      toast.success('Job defaults saved');
    } catch (err) {
      if (isStale(err)) {
        setStale(true);
        return;
      }
      const fields = fieldErrorsOf(err);
      if (Object.keys(fields).length) setErrors(fields);
      else setFailure(errorMessage(err));
    }
  };

  return (
    <Panel title="Job defaults" description="Starting values for new jobs and team reminders. Each job can still be changed.">
      <form className="stack" noValidate onSubmit={(e) => void submit(e)} aria-label="Job defaults">
        {stale ? <StaleAlert onReload={onReload} reloading={reloading} /> : null}
        {failure ? (
          <Alert tone="r" title="The defaults weren’t saved" onDismiss={() => setFailure(null)}>
            {failure}
          </Alert>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Default job type" name="defaultJobType" optional error={errors.defaultJobType} disabled={readOnly}>
            <Select
              value={values.defaultJobType}
              onChange={(e) => setValues((v) => ({ ...v, defaultJobType: e.currentTarget.value }))}
              placeholder="Choose on each job"
              options={settings.options.jobTypes.map((t) => ({ value: t.value, label: t.enabled ? t.label : `${t.label} (not in your plan)`, disabled: !t.enabled }))}
              disabled={readOnly}
            />
          </Field>
          <Field
            label="Credential expiry warning (days)"
            name="credentialExpiryWarningDays"
            optional
            hint={`Leave blank to use the platform default of ${settings.defaults.platformCredentialExpiryWarningDays} days.`}
            error={errors.credentialExpiryWarningDays}
            disabled={readOnly}
          >
            <TextInput
              inputMode="numeric"
              value={values.credentialExpiryWarningDays}
              onChange={(e) => {
                const v = e.currentTarget.value;
                setValues((x) => ({ ...x, credentialExpiryWarningDays: v }));
                setErrors({});
              }}
              maxLength={3}
              readOnly={readOnly}
            />
          </Field>
          <Field
            label="Business hours open"
            name="businessHoursStart"
            optional
            hint="Default arrival window and due times for crews, and the columns of the crew schedule."
            error={errors.businessHoursStart}
            disabled={readOnly}
          >
            <TextInput
              type="time"
              value={values.businessHoursStart}
              onChange={(e) => {
                const v = e.currentTarget.value;
                setValues((x) => ({ ...x, businessHoursStart: v }));
                setErrors({});
              }}
              readOnly={readOnly}
            />
          </Field>
          <Field label="Business hours close" name="businessHoursEnd" optional error={errors.businessHoursEnd} disabled={readOnly}>
            <TextInput
              type="time"
              value={values.businessHoursEnd}
              onChange={(e) => {
                const v = e.currentTarget.value;
                setValues((x) => ({ ...x, businessHoursEnd: v }));
                setErrors({});
              }}
              readOnly={readOnly}
            />
          </Field>
        </div>
        <Checkbox
          label="COES required by default"
          description="New jobs start with the certificate of electrical safety marked as required."
          checked={values.coesRequiredDefault}
          onChange={(e) => setValues((v) => ({ ...v, coesRequiredDefault: e.currentTarget.checked }))}
          disabled={readOnly}
        />
        <Checkbox
          label="Show team phone numbers in the field app"
          description="Installers can call other members assigned to the same job."
          checked={values.fieldShareTeamPhone}
          onChange={(e) => setValues((v) => ({ ...v, fieldShareTeamPhone: e.currentTarget.checked }))}
          disabled={readOnly}
        />
        {readOnly ? null : (
          <div>
            <Button type="submit" variant="primary" icon={Save} pending={defaults.isPending} pendingLabel="Saving…">
              Save defaults
            </Button>
          </div>
        )}
      </form>
    </Panel>
  );
}
