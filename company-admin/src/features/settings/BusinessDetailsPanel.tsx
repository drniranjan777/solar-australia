import { useEffect, useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import { useAuth } from '@solara/api-client/react';
import { Alert, Button, Field, Panel, Select, TextInput, formatAuPhone, useToast } from '@solara/ui';
import { useSettingsMutations, type CompanySettingsResponse } from './api';
import { EMAIL_RE, StaleAlert, errorMessage, fieldErrorsOf, isStale, nullable } from './shared';

interface Values {
  tradingName: string;
  state: string;
  timezone: string;
  officeEmail: string;
  phone: string;
  addressLine: string;
  suburb: string;
  postcode: string;
  customerUpdateChannels: string;
  contactName: string;
  billingName: string;
  billingEmail: string;
  website: string;
  defaultRetailerId: string;
  defaultPartnerId: string;
}

function toValues(s: CompanySettingsResponse): Values {
  const p = s.profile;
  return {
    tradingName: p.tradingName,
    state: p.state,
    timezone: p.timezone,
    officeEmail: p.officeEmail ?? '',
    phone: p.phoneE164 ? formatAuPhone(p.phoneE164) : '',
    addressLine: p.addressLine ?? '',
    suburb: p.suburb ?? '',
    postcode: p.postcode ?? '',
    customerUpdateChannels: p.customerUpdateChannels,
    contactName: p.contactName ?? '',
    billingName: p.billingName ?? '',
    billingEmail: p.billingEmail ?? '',
    website: p.website ?? '',
    defaultRetailerId: p.retailerId ?? '',
    defaultPartnerId: p.defaultPartnerId ?? '',
  };
}

export function validateProfile(v: Values): Partial<Record<keyof Values, string>> {
  const e: Partial<Record<keyof Values, string>> = {};
  const name = v.tradingName.trim();
  if (name.length < 2) e.tradingName = 'Enter a trading name of at least 2 characters.';
  else if (name.length > 120) e.tradingName = 'Use 120 characters or fewer.';
  if (!v.state) e.state = 'Choose a state or territory.';
  if (!v.timezone) e.timezone = 'Choose an Australian time zone.';
  if (v.officeEmail.trim() && !EMAIL_RE.test(v.officeEmail.trim())) e.officeEmail = 'Enter an email address like name@example.com.';
  if (v.billingEmail.trim() && !EMAIL_RE.test(v.billingEmail.trim())) e.billingEmail = 'Enter an email address like name@example.com.';
  if (v.phone.trim() && v.phone.replace(/[^\d+]/g, '').replace(/^\+61/, '0').length !== 10) e.phone = 'Enter an Australian phone number, e.g. (03) 5550 0100.';
  if (v.postcode.trim() && !/^\d{4}$/.test(v.postcode.trim())) e.postcode = 'Enter a 4-digit postcode.';
  if (v.website.trim() && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(v.website.trim())) e.website = 'Enter a web address starting with https://.';
  return e;
}

/** C28 "Business details" (plus UI-14 "Workspace name" / "Timezone"). */
export function BusinessDetailsPanel({ settings, onReload, reloading }: { settings: CompanySettingsResponse; onReload: () => void; reloading: boolean }) {
  const toast = useToast();
  const { reloadMe } = useAuth();
  const { profile } = useSettingsMutations();
  const [values, setValues] = useState<Values>(() => toValues(settings));
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [stale, setStale] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const readOnly = !settings.canManage;
  const o = settings.options;

  useEffect(() => {
    setValues(toValues(settings));
    setStale(false);
  }, [settings.profile.rowVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (name: keyof Values) => (value: string) => {
    setValues((v) => {
      const next = { ...v, [name]: value };
      // Changing the state pre-selects that state's default zone.
      if (name === 'state' && o.stateTimezones[value]) next.timezone = o.stateTimezones[value]!;
      return next;
    });
    setErrors((e) => ({ ...e, [name]: undefined }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFailure(null);
    const found = validateProfile(values);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    try {
      await profile.mutateAsync({
        rowVersion: settings.profile.rowVersion,
        tradingName: values.tradingName.trim(),
        state: values.state,
        timezone: values.timezone,
        officeEmail: nullable(values.officeEmail),
        phone: nullable(values.phone),
        addressLine: nullable(values.addressLine),
        suburb: nullable(values.suburb),
        postcode: nullable(values.postcode),
        customerUpdateChannels: values.customerUpdateChannels,
        contactName: nullable(values.contactName),
        billingName: nullable(values.billingName),
        billingEmail: nullable(values.billingEmail),
        website: nullable(values.website),
        defaultRetailerId: values.defaultRetailerId || null,
        defaultPartnerId: values.defaultPartnerId || null,
      });
      toast.success('Company profile saved');
      void reloadMe().catch(() => undefined);
    } catch (err) {
      if (isStale(err)) {
        setStale(true);
        return;
      }
      const fields = fieldErrorsOf(err) as Partial<Record<keyof Values, string>>;
      if ((err as { code?: string }).code === 'TRADING_NAME_IN_USE') fields.tradingName = errorMessage(err);
      if (Object.keys(fields).length) setErrors(fields);
      else setFailure(errorMessage(err));
    }
  };

  const text = (name: keyof Values, label: string, props: { type?: string; autoComplete?: string; maxLength?: number; inputMode?: 'tel' | 'numeric' | 'email' | 'url'; required?: boolean; hint?: string } = {}) => (
    <Field label={label} name={name} error={errors[name]} required={props.required} hint={props.hint} disabled={readOnly}>
      <TextInput
        type={props.type ?? 'text'}
        value={values[name]}
        onChange={(e) => set(name)(e.currentTarget.value)}
        autoComplete={props.autoComplete}
        maxLength={props.maxLength}
        inputMode={props.inputMode}
        readOnly={readOnly}
      />
    </Field>
  );

  const partnerOptions = (items: CompanySettingsResponse['options']['partners']) =>
    items.filter((p) => p.status === 'active' || p.id === values.defaultPartnerId || p.id === values.defaultRetailerId).map((p) => ({ value: p.id, label: p.status === 'active' ? p.name : `${p.name} (inactive)` }));

  return (
    <Panel title="Business details" description={`${settings.profile.legalName}${settings.profile.abn ? ` • ABN ${settings.profile.abn}` : ''} • ${settings.profile.code}`}>
      <form className="stack" noValidate onSubmit={(e) => void submit(e)} aria-label="Business details">
        {stale ? <StaleAlert onReload={onReload} reloading={reloading} /> : null}
        {failure ? (
          <Alert tone="r" title="The profile wasn’t saved" onDismiss={() => setFailure(null)}>
            {failure}
          </Alert>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {text('tradingName', 'Trading name', { required: true, maxLength: 120, autoComplete: 'organization' })}
          <Field label="State" name="state" required error={errors.state} disabled={readOnly}>
            <Select value={values.state} onChange={(e) => set('state')(e.currentTarget.value)} options={o.states} disabled={readOnly} />
          </Field>
          {text('officeEmail', 'Office email', { type: 'email', autoComplete: 'email', maxLength: 254, inputMode: 'email' })}
          {text('phone', 'Phone', { type: 'tel', autoComplete: 'tel', maxLength: 20, inputMode: 'tel' })}
          <Field label="Retailer" name="defaultRetailerId" optional error={errors.defaultRetailerId} disabled={readOnly}>
            <Select value={values.defaultRetailerId} onChange={(e) => set('defaultRetailerId')(e.currentTarget.value)} placeholder="No default retailer" options={partnerOptions(o.retailers)} disabled={readOnly} />
          </Field>
          <Field label="Default partner" name="defaultPartnerId" optional error={errors.defaultPartnerId} disabled={readOnly}>
            <Select value={values.defaultPartnerId} onChange={(e) => set('defaultPartnerId')(e.currentTarget.value)} placeholder="No default partner" options={partnerOptions(o.partners)} disabled={readOnly} />
          </Field>
          <Field label="Time zone" name="timezone" required error={errors.timezone} disabled={readOnly}>
            <Select value={values.timezone} onChange={(e) => set('timezone')(e.currentTarget.value)} options={o.timezones.map((z) => ({ value: z, label: z }))} disabled={readOnly} />
          </Field>
          <Field label="Customer updates" name="customerUpdateChannels" required error={errors.customerUpdateChannels} disabled={readOnly}>
            <Select value={values.customerUpdateChannels} onChange={(e) => set('customerUpdateChannels')(e.currentTarget.value)} options={o.customerUpdateChannels} disabled={readOnly} />
          </Field>
        </div>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="label">Office address</legend>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_0.6fr]">
            {text('addressLine', 'Street address', { autoComplete: 'street-address', maxLength: 160 })}
            {text('suburb', 'Suburb', { autoComplete: 'address-level2', maxLength: 80 })}
            {text('postcode', 'Postcode', { autoComplete: 'postal-code', maxLength: 4, inputMode: 'numeric' })}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          {text('contactName', 'Main contact', { autoComplete: 'name', maxLength: 120 })}
          {text('website', 'Website', { type: 'url', autoComplete: 'url', maxLength: 200, inputMode: 'url' })}
          {text('billingName', 'Billing name', { maxLength: 160 })}
          {text('billingEmail', 'Billing email', { type: 'email', maxLength: 254, inputMode: 'email' })}
        </div>
        {readOnly ? null : (
          <div>
            <Button type="submit" variant="primary" icon={Save} pending={profile.isPending} pendingLabel="Saving…">
              Save profile
            </Button>
          </div>
        )}
      </form>
    </Panel>
  );
}

