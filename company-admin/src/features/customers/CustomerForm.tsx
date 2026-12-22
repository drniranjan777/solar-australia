import { Building2, UserRound } from 'lucide-react';
import { Field, RadioGroup, Select, Textarea, TextInput } from '@solara/ui';
import type { CustomerFields, CustomerType, CustomerView, MissingChannelCode } from './api';

/** Editable customer values; contact values are strings so the inputs stay controlled. */
export interface CustomerFormValues {
  type: CustomerType;
  firstName: string;
  lastName: string;
  organisationName: string;
  abn: string;
  contactName: string;
  email: string;
  phone: string;
  mobile: string;
  missing: { phone: MissingChannelCode | ''; mobile: MissingChannelCode | ''; email: MissingChannelCode | '' };
  missingNotes: { phone: string; mobile: string; email: string };
  preferredChannel: '' | 'email' | 'sms' | 'phone';
  notes: string;
}

export type CustomerFormErrors = Record<string, string[]>;

const CHANNELS = ['mobile', 'phone', 'email'] as const;

export const MISSING_REASON_LABELS: Record<MissingChannelCode, string> = {
  no_landline: 'No landline',
  no_mobile: 'No mobile',
  declined: 'Customer declined',
  other: 'Other (add a note)',
};

/** Reasons offered per channel (the API accepts no_landline for phone and no_mobile for mobile only). */
const REASONS_FOR: Record<(typeof CHANNELS)[number], MissingChannelCode[]> = {
  mobile: ['no_mobile', 'declined', 'other'],
  phone: ['no_landline', 'declined', 'other'],
  email: ['declined', 'other'],
};

const CHANNEL_LABELS = { mobile: 'Mobile', phone: 'Phone', email: 'Email' } as const;

export function emptyCustomerForm(type: CustomerType = 'individual'): CustomerFormValues {
  return {
    type,
    firstName: '',
    lastName: '',
    organisationName: '',
    abn: '',
    contactName: '',
    email: '',
    phone: '',
    mobile: '',
    missing: { phone: '', mobile: '', email: '' },
    missingNotes: { phone: '', mobile: '', email: '' },
    preferredChannel: '',
    notes: '',
  };
}

/** Shows +61 numbers in the national format users type ("0491 570 006"). */
function national(value: string | null): string {
  if (!value) return '';
  if (value.startsWith('+61')) {
    const rest = value.slice(3);
    const digits = `0${rest}`;
    return digits.startsWith('04') ? `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}` : `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6)}`;
  }
  return value;
}

export function customerFormFrom(view: CustomerView): CustomerFormValues {
  const reasons = view.missingChannelReasons;
  return {
    type: view.type === 'organisation' ? 'organisation' : 'individual',
    firstName: view.firstName ?? '',
    lastName: view.lastName ?? '',
    organisationName: view.organisationName ?? '',
    abn: view.abn ?? '',
    contactName: view.contactName ?? '',
    email: view.email ?? '',
    phone: national(view.phone),
    mobile: national(view.mobile),
    missing: {
      phone: (reasons.phone?.code as MissingChannelCode) ?? '',
      mobile: (reasons.mobile?.code as MissingChannelCode) ?? '',
      email: (reasons.email?.code as MissingChannelCode) ?? '',
    },
    missingNotes: { phone: reasons.phone?.note ?? '', mobile: reasons.mobile?.note ?? '', email: reasons.email?.note ?? '' },
    preferredChannel: (view.preferredChannel as CustomerFormValues['preferredChannel']) ?? '',
    notes: view.notes ?? '',
  };
}

const nul = (s: string) => (s.trim() ? s.trim() : null);

/**
 * Request body (CustomerFieldsDto). Contact values are omitted when the reader cannot see them, so a
 * save never blanks details the user was not shown.
 */
export function customerBody(values: CustomerFormValues, contactVisible = true): Partial<CustomerFields> {
  const body: Partial<CustomerFields> = {
    type: values.type,
    firstName: values.type === 'individual' ? nul(values.firstName) : null,
    lastName: values.type === 'individual' ? nul(values.lastName) : null,
    organisationName: values.type === 'organisation' ? nul(values.organisationName) : null,
    abn: values.type === 'organisation' ? nul(values.abn) : null,
    contactName: values.type === 'organisation' ? nul(values.contactName) : null,
    notes: nul(values.notes),
  };
  if (contactVisible) {
    body.email = nul(values.email);
    body.phone = nul(values.phone);
    body.mobile = nul(values.mobile);
    body.preferredChannel = values.preferredChannel || null;
    const reasons: NonNullable<CustomerFields['missingChannelReasons']> = {};
    for (const c of CHANNELS) {
      const code = values.missing[c];
      reasons[c] = !values[c].trim() && code ? { code, ...(values.missingNotes[c].trim() ? { note: values.missingNotes[c].trim() } : {}) } : null;
    }
    body.missingChannelReasons = reasons;
  }
  return body;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Client-side checks mirroring the API (format errors only; the API is the final authority). */
export function validateCustomerForm(values: CustomerFormValues, contactVisible = true): CustomerFormErrors {
  const errors: CustomerFormErrors = {};
  const add = (field: string, message: string) => (errors[field] = [...(errors[field] ?? []), message]);
  if (values.type === 'individual' && !values.firstName.trim() && !values.lastName.trim()) add('firstName', 'Enter the customer’s first or last name.');
  if (values.type === 'organisation' && !values.organisationName.trim()) add('organisationName', 'Enter the organisation name.');
  if (values.type === 'organisation' && values.abn.trim() && values.abn.replace(/\s/g, '').length !== 11) add('abn', 'An ABN has 11 digits.');
  if (!contactVisible) return errors;
  if (values.email.trim() && !EMAIL.test(values.email.trim())) add('email', 'Enter an email address like name@example.com.');
  const digits = (s: string) => s.replace(/[^\d+]/g, '').replace(/^\+61/, '0');
  if (values.mobile.trim() && !/^04\d{8}$/.test(digits(values.mobile))) add('mobile', 'Enter an Australian mobile number like 0491 570 006.');
  if (values.phone.trim() && !/^0[2378]\d{8}$/.test(digits(values.phone))) add('phone', 'Enter an Australian phone number with area code, like 03 5550 0110.');
  for (const c of CHANNELS) {
    if (!values[c].trim() && values.missing[c] === 'other' && !values.missingNotes[c].trim()) add(`missingChannelReasons.${c}`, 'Add a note for “Other”.');
  }
  return errors;
}

export interface CustomerFormProps {
  values: CustomerFormValues;
  onChange: (values: CustomerFormValues) => void;
  errors: CustomerFormErrors;
  /** False when the reader lacks customers.contact_details: contact fields are hidden, not blanked. */
  contactVisible?: boolean;
  disabled?: boolean;
  /** Prefix for input ids when two forms are on one page. */
  idPrefix?: string;
  /** Blur of the mobile or email field (C03 uses it to look for an existing customer). */
  onContactBlur?: () => void;
}

/** Customer fields shared by C03 (job wizard) and the UI-CA-03 edit dialog. */
export function CustomerForm({ values, onChange, errors, contactVisible = true, disabled, idPrefix = 'customer', onContactBlur }: CustomerFormProps) {
  const set = <K extends keyof CustomerFormValues>(key: K, value: CustomerFormValues[K]) => onChange({ ...values, [key]: value });
  const err = (field: string) => errors[field]?.join(' ') || errors[`customer.${field}`]?.join(' ') || undefined;
  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <div className="stack">
      <RadioGroup
        name={id('type')}
        label="Customer type"
        variant="tiles"
        columns={2}
        value={values.type}
        disabled={disabled}
        onValueChange={(v) => set('type', v as CustomerType)}
        options={[
          { value: 'individual', label: 'Individual', icon: UserRound },
          { value: 'organisation', label: 'Organisation', icon: Building2 },
        ]}
      />
      {values.type === 'individual' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor={id('firstName')} error={err('firstName')}>
            <TextInput id={id('firstName')} value={values.firstName} maxLength={80} autoComplete="off" disabled={disabled} onChange={(e) => set('firstName', e.target.value)} />
          </Field>
          <Field label="Last name" htmlFor={id('lastName')} error={err('lastName')}>
            <TextInput id={id('lastName')} value={values.lastName} maxLength={80} autoComplete="off" disabled={disabled} onChange={(e) => set('lastName', e.target.value)} />
          </Field>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Organisation name" htmlFor={id('organisationName')} error={err('organisationName')} required>
            <TextInput id={id('organisationName')} value={values.organisationName} maxLength={160} disabled={disabled} onChange={(e) => set('organisationName', e.target.value)} />
          </Field>
          <Field label="ABN" htmlFor={id('abn')} error={err('abn')} optional>
            <TextInput id={id('abn')} value={values.abn} inputMode="numeric" maxLength={14} disabled={disabled} onChange={(e) => set('abn', e.target.value)} />
          </Field>
          <Field label="Contact person" htmlFor={id('contactName')} error={err('contactName')} optional>
            <TextInput id={id('contactName')} value={values.contactName} maxLength={120} disabled={disabled} onChange={(e) => set('contactName', e.target.value)} />
          </Field>
        </div>
      )}
      {contactVisible ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {CHANNELS.map((c) => (
              <Field key={c} label={CHANNEL_LABELS[c]} htmlFor={id(c)} error={err(c)}>
                <TextInput
                  id={id(c)}
                  type={c === 'email' ? 'email' : 'tel'}
                  inputMode={c === 'email' ? 'email' : 'tel'}
                  autoComplete="off"
                  value={values[c]}
                  maxLength={c === 'email' ? 254 : 20}
                  disabled={disabled}
                  onChange={(e) => set(c, e.target.value)}
                  onBlur={c === 'phone' ? undefined : onContactBlur}
                />
              </Field>
            ))}
          </div>
          {CHANNELS.filter((c) => !values[c].trim()).map((c) => (
            <div key={c} className="grid gap-4 sm:grid-cols-2">
              <Field label={`Why is there no ${CHANNEL_LABELS[c].toLowerCase()}?`} htmlFor={id(`${c}-missing`)} error={err(`missingChannelReasons.${c}`)} optional>
                <Select
                  id={id(`${c}-missing`)}
                  value={values.missing[c]}
                  disabled={disabled}
                  placeholder="Choose a reason"
                  options={REASONS_FOR[c].map((code) => ({ value: code, label: MISSING_REASON_LABELS[code] }))}
                  onChange={(e) => set('missing', { ...values.missing, [c]: e.target.value as MissingChannelCode | '' })}
                />
              </Field>
              {values.missing[c] === 'other' ? (
                <Field label="Note" htmlFor={id(`${c}-note`)}>
                  <TextInput
                    id={id(`${c}-note`)}
                    value={values.missingNotes[c]}
                    maxLength={200}
                    disabled={disabled}
                    onChange={(e) => set('missingNotes', { ...values.missingNotes, [c]: e.target.value })}
                  />
                </Field>
              ) : null}
            </div>
          ))}
          <Field label="Preferred contact" htmlFor={id('preferredChannel')} optional>
            <Select
              id={id('preferredChannel')}
              value={values.preferredChannel}
              disabled={disabled}
              placeholder="No preference"
              options={[
                { value: 'sms', label: 'SMS' },
                { value: 'phone', label: 'Phone call' },
                { value: 'email', label: 'Email' },
              ]}
              onChange={(e) => set('preferredChannel', e.target.value as CustomerFormValues['preferredChannel'])}
            />
          </Field>
        </>
      ) : (
        <p className="text-sm text-muted">Contact details are hidden for your role.</p>
      )}
      <Field label="Customer notes" htmlFor={id('notes')} optional>
        <Textarea id={id('notes')} value={values.notes} maxLength={1000} showCount rows={3} disabled={disabled} onChange={(e) => set('notes', e.target.value)} />
      </Field>
    </div>
  );
}
