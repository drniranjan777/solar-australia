import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, BatteryCharging, Check, Droplet, Sun, type LucideIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { api, type AbnLookup, type SignupInput } from '../app/api';
import { useWebsiteConfig } from '../app/config';
import homeLine from '../assets/home-line.svg';
import { CheckEmail, plural } from '../components/CheckEmail';
import { CheckField, PasswordField, SelectField, TextField } from '../components/fields';
import { PasswordChecks } from '../components/PasswordChecks';
import { SignUpFrame } from '../components/SignUpFrame';
import { Button, ButtonAnchor, Eyebrow, Notice, SiteLink } from '../components/ui';
import { digitsOf, formatAbn, isAuMobile, isEmail, isValidAbn } from '../lib/au';
import { applyServerErrors, errorOf } from '../lib/errors';
import { passwordChecks } from '../lib/password';
import { usePage } from '../lib/usePage';

const BUSINESS_TYPES = [
  ['retailer', 'Solar retailer'],
  ['installer', 'Solar installer'],
  ['electrical_contractor', 'Electrical contractor'],
  ['builder', 'Builder'],
  ['stc_agent', 'STC agent'],
  ['other', 'Something else'],
] as const satisfies ReadonlyArray<readonly [SignupInput['businessType'], string]>;

const JOB_VOLUMES = [
  ['under_20', 'Fewer than 20'],
  ['20_50', '20 to 50'],
  ['51_100', '51 to 100'],
  ['over_100', 'More than 100'],
] as const satisfies ReadonlyArray<readonly [SignupInput['jobsPerMonth'], string]>;

const ROLES = [
  ['owner', 'Owner or director'],
  ['operations_manager', 'Operations manager'],
  ['office_administrator', 'Office administrator'],
  ['compliance_manager', 'Compliance manager'],
  ['other', 'Something else'],
] as const satisfies ReadonlyArray<readonly [SignupInput['role'], string]>;

const INSTALLS = [
  ['solar_pv', 'Solar PV', Sun],
  ['batteries', 'Batteries', BatteryCharging],
  ['water_heaters', 'Water heaters', Droplet],
] as const satisfies ReadonlyArray<readonly [SignupInput['installs'][number], string, LucideIcon]>;

const values = <T extends string>(options: ReadonlyArray<readonly [T, ...unknown[]]>) => options.map((o) => o[0]) as [T, ...T[]];
const required = (message: string, max: number) => z.string().trim().min(1, message).max(max, `Use ${max} characters or fewer.`);

const schemaFor = (min: number) =>
  z
    .object({
      abn: z.string().refine(isValidAbn, 'Check the ABN. It has 11 digits.'),
      legalName: z.string().trim().min(2, 'Enter the legal name.').max(200),
      tradingName: z.string().trim().max(120, 'Use 120 characters or fewer.'),
      businessAddress: required('Enter the business address.', 300),
      businessType: z.enum(values(BUSINESS_TYPES), 'Choose a business type.'),
      jobsPerMonth: z.enum(values(JOB_VOLUMES), 'Choose how many jobs you do.'),
      installs: z.array(z.enum(values(INSTALLS))).min(1, 'Choose at least one.'),
      firstName: required('Enter your first name.', 80),
      lastName: required('Enter your last name.', 80),
      email: z.string().trim().max(254).refine(isEmail, 'Enter a valid work email.'),
      mobile: z.string().refine(isAuMobile, 'Enter an Australian mobile, like 0412 345 678.'),
      role: z.enum(values(ROLES), 'Choose your role.'),
      password: z.string(),
      confirm: z.string(),
      authorised: z.boolean().refine(Boolean, 'Confirm that you can create this account.'),
      acceptTerms: z.boolean().refine(Boolean, 'Agree to the terms to continue.'),
    })
    .refine((v) => passwordChecks(v.password, v.password, min).every((c) => c.ok), { path: ['password'], message: `Use ${min} or more characters with a number and a symbol.` })
    .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The passwords don’t match.' });

type FormInput = z.input<ReturnType<typeof schemaFor>>;
type FormOutput = z.output<ReturnType<typeof schemaFor>>;

const NEXT_STEPS = [
  ['Confirm your email', 'Open the link we send you to turn on the account.'],
  ['Invite your team', 'Add installers and electricians. We check their accreditation and licences as they join.'],
  ['Create your first job', 'Add the site and equipment, then assign your crew.'],
] as const;

function Section({ number, title, text, children }: { number: number; title: string; text: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`step-${number}`} className="mt-10 border-t border-line pt-10 first-of-type:mt-8 first-of-type:border-0 first-of-type:pt-0">
      <div className="mb-6 flex gap-4">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-navy font-display text-[15px] font-semibold text-white" aria-hidden>
          {number}
        </span>
        <div>
          <h2 id={`step-${number}`} className="text-xl leading-[28px]">
            {title}
          </h2>
          <p className="mt-0.5 text-sm leading-[22px]">{text}</p>
        </div>
      </div>
      <div className="grid gap-x-5 gap-y-5 sm:grid-cols-2">{children}</div>
    </section>
  );
}

const Wide = ({ children }: { children: ReactNode }) => <div className="sm:col-span-2">{children}</div>;

function NextSteps() {
  return (
    <aside aria-labelledby="next-title" className="on-navy h-fit rounded-[28px] bg-navy p-6 text-sm leading-[22px] text-on-navy sm:p-10">
      <h2 id="next-title" className="text-[28px] leading-[36px] tracking-[-0.4px] text-white">
        What happens next
      </h2>
      <ol className="mt-8 space-y-6">
        {NEXT_STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-4">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange text-navy" aria-hidden>
              {i + 1}
            </span>
            <div>
              <h3 className="text-base leading-6 text-white">{title}</h3>
              <p className="mt-0.5 max-w-[290px]">{text}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-8 rounded-2xl bg-navy-soft p-5">
        <h3 className="text-[15px] leading-6 text-white">Need a hand?</h3>
        <p className="mt-0.5">Our team can set up the account with you over a call.</p>
        <SiteLink to="/contact" className="mt-2 inline-flex min-h-8 items-center gap-2 font-medium text-orange underline-offset-4 hover:underline">
          Contact support <ArrowRight size={16} strokeWidth={1.8} aria-hidden />
        </SiteLink>
      </div>
      <img src={homeLine} alt="" width={446} height={220} className="mt-10 w-full" />
    </aside>
  );
}

export default function SignUpPage() {
  usePage('Create a company account');
  const { config, failed, retry } = useWebsiteConfig();
  const [sent, setSent] = useState<{ input: SignupInput; linkHours: number } | null>(null);

  return (
    <SignUpFrame>
      {sent && (
        <div className="mx-auto max-w-[440px] lg:py-10">
          <CheckEmail
            email={sent.input.email}
            intro="Open the link we sent and enter your password to turn on your account."
            lifetime={plural(sent.linkHours, 'hour')}
            onChange={() => setSent(null)}
            onResend={async () => {
              await api.signUp(sent.input);
            }}
            showBack={false}
          />
        </div>
      )}
      {/* Stays mounted while the email screen shows, so "Change" returns to the filled-in form. */}
      <div hidden={sent !== null} className="grid gap-12 [&[hidden]]:hidden lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_440px] xl:gap-20">
        <div>
          <Eyebrow>Company sign-up</Eyebrow>
          <h1 className="text-h2">Create your company account</h1>
          {config?.signupEnabled ? (
            <>
              <p className="text-lead mt-2">It takes about five minutes. You’ll need your ABN.</p>
              <SignUpForm abnLookup={config.abnLookup} minLength={config.passwordMinLength} onSent={(input, linkHours) => setSent({ input, linkHours })} />
            </>
          ) : config ? (
            <div className="mt-4 max-w-[560px]">
              <p>We’re setting up new accounts with each company at the moment. Book a demo and we’ll get you started.</p>
              <ButtonAnchor href={`${config?.websiteUrl ?? ''}/#book-a-demo`} className="mt-6">
                Book a demo
              </ButtonAnchor>
            </div>
          ) : failed ? (
            <div className="mt-6 max-w-[560px] space-y-4">
              <Notice>We couldn’t load the sign-up form. Check your connection and try again.</Notice>
              <Button variant="secondary" onClick={retry}>
                Try again
              </Button>
            </div>
          ) : (
            <p role="status" className="mt-4">
              Loading the form…
            </p>
          )}
        </div>
        <NextSteps />
      </div>
    </SignUpFrame>
  );
}

function SignUpForm({ abnLookup, minLength, onSent }: { abnLookup: boolean; minLength: number; onSent: (input: SignupInput, linkHours: number) => void }) {
  const [found, setFound] = useState<AbnLookup | null>(null);
  const [looking, setLooking] = useState(false);
  const [lookupNote, setLookupNote] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const schema = useMemo(() => schemaFor(minLength), [minLength]);
  const { register, handleSubmit, setError, setValue, trigger, getValues, clearErrors, control, formState } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: { abn: '', legalName: '', tradingName: '', businessAddress: '', businessType: '' as never, jobsPerMonth: '' as never, installs: [], firstName: '', lastName: '', email: '', mobile: '', role: '' as never, password: '', confirm: '', authorised: false, acceptTerms: false },
  });
  const v = useWatch({ control }) as FormInput;
  const { errors, touchedFields, isSubmitting } = formState;
  const ok = (name: 'legalName' | 'tradingName' | 'businessAddress' | 'firstName' | 'lastName' | 'email' | 'mobile') => Boolean(touchedFields[name] && !errors[name] && v[name].trim());
  const fromRegister = found?.status === 'active' && found.legalName !== null;

  const findCompany = async () => {
    if (!(await trigger('abn', { shouldFocus: true }))) return;
    const abn = digitsOf(getValues('abn'));
    setLooking(true);
    setLookupNote(null);
    try {
      const result = await api.lookupAbn(abn);
      if (digitsOf(getValues('abn')) !== abn) return;
      if (result.status === 'cancelled') setError('abn', { type: 'lookup', message: 'This ABN has been cancelled. Check the number.' });
      else if (result.status === 'not_found') setError('abn', { type: 'lookup', message: 'We couldn’t find this ABN. Check the number.' });
      else if (result.status === 'unavailable') setLookupNote('We can’t reach the ABN register right now. Type your company names below.');
      else {
        setFound(result);
        if (result.legalName) setValue('legalName', result.legalName, { shouldTouch: true });
        setValue('tradingName', result.businessNames[0] ?? result.legalName ?? '', { shouldTouch: true });
        clearErrors(['legalName', 'tradingName']);
      }
    } catch (e) {
      setLookupNote(errorOf(e).message);
    } finally {
      setLooking(false);
    }
  };

  const submit = handleSubmit(async ({ confirm: _confirm, tradingName, ...rest }) => {
    setFormError(null);
    const input: SignupInput = { ...rest, abn: digitsOf(rest.abn), ...(tradingName ? { tradingName } : {}) };
    try {
      const { linkHours } = await api.signUp(input);
      onSent(input, linkHours);
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (e) {
      const err = errorOf(e);
      if (err.code === 'ABN_IN_USE') setError('abn', { type: 'server', message: err.message }, { shouldFocus: true });
      else if (err.code === 'TRADING_NAME_IN_USE') setError('tradingName', { type: 'server', message: err.message }, { shouldFocus: true });
      else {
        const same = ['abn', 'legalName', 'tradingName', 'businessAddress', 'businessType', 'jobsPerMonth', 'installs', 'firstName', 'lastName', 'email', 'mobile', 'role', 'password', 'authorised', 'acceptTerms'] as const;
        setFormError(applyServerErrors(e, setError, Object.fromEntries(same.map((k) => [k, k]))));
      }
    }
  });

  const company = v.legalName.trim();
  return (
    <form noValidate onSubmit={submit}>
      <Section number={1} title="Company details" text={abnLookup ? 'Enter your ABN and we’ll fill in your company names.' : 'Use the names registered with your ABN.'}>
        <Wide>
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <TextField
                label="ABN"
                inputMode="numeric"
                autoComplete="off"
                placeholder="11 digits"
                error={errors.abn?.message}
                hint={lookupNote ?? undefined}
                valid={!abnLookup && isValidAbn(v.abn)}
                {...register('abn', {
                  onChange: (e: { target: { value: string } }) => {
                    setValue('abn', formatAbn(e.target.value), { shouldValidate: Boolean(errors.abn) });
                    setFound(null);
                    setLookupNote(null);
                  },
                })}
              />
            </div>
            {abnLookup && (
              <Button variant="secondary" busy={looking} onClick={() => void findCompany()} className="mt-[30px] min-h-[52px] px-4 sm:px-[22px]">
                Find company
              </Button>
            )}
          </div>
          {found?.status === 'active' && !errors.abn && (
            <p role="status" className="mt-2 flex items-center gap-2 text-[13px] leading-5 text-pass">
              <Check size={16} strokeWidth={2} aria-hidden />
              {found.gstRegistered ? 'Active ABN, registered for GST' : 'Active ABN, not registered for GST'}
            </p>
          )}
        </Wide>
        <TextField label="Legal name" autoComplete="organization" readOnly={fromRegister} valid={fromRegister || ok('legalName')} hint={fromRegister ? 'Filled from your ABN' : undefined} error={errors.legalName?.message} {...register('legalName')} />
        <TextField label="Trading name" optional={!fromRegister} autoComplete="off" valid={ok('tradingName')} hint={fromRegister ? 'Filled from your ABN. Change it if you trade under another name.' : 'Leave empty if it’s the same as the legal name.'} error={errors.tradingName?.message} {...register('tradingName')} />
        <Wide>
          <TextField label="Business address" autoComplete="street-address" placeholder="Street, suburb, state and postcode" valid={ok('businessAddress')} error={errors.businessAddress?.message} {...register('businessAddress')} />
        </Wide>
        <SelectField label="Business type" options={BUSINESS_TYPES} error={errors.businessType?.message} {...register('businessType')} />
        <SelectField label="Jobs per month" options={JOB_VOLUMES} error={errors.jobsPerMonth?.message} {...register('jobsPerMonth')} />
        <Wide>
          <fieldset aria-describedby={errors.installs ? 'installs-note' : undefined}>
            <legend className="mb-2 text-sm leading-[22px] font-medium text-navy">What do you install?</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {INSTALLS.map(([value, label, Icon]) => (
                <label key={value} className="group flex h-[60px] cursor-pointer items-center gap-2.5 rounded-[10px] border border-line px-4 text-sm font-medium text-navy hover:border-[#9aa8bf] has-checked:border-orange has-checked:bg-peach has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-navy">
                  <Icon size={22} strokeWidth={1.8} aria-hidden />
                  <span className="flex-1">{label}</span>
                  <input type="checkbox" value={value} className="sr-only" {...register('installs')} />
                  <span className="grid h-5 w-5 place-items-center rounded-md border border-[#9aa8bf] bg-white text-white group-has-checked:border-navy group-has-checked:bg-navy" aria-hidden>
                    <Check size={14} strokeWidth={2.2} />
                  </span>
                </label>
              ))}
            </div>
            {errors.installs?.message && (
              <p id="installs-note" className="mt-1.5 text-[13px] leading-5 text-fail">
                {errors.installs.message}
              </p>
            )}
          </fieldset>
        </Wide>
      </Section>

      <Section number={2} title="Your details" text="You’ll be the account owner. You can add your team later.">
        <TextField label="First name" autoComplete="given-name" valid={ok('firstName')} error={errors.firstName?.message} {...register('firstName')} />
        <TextField label="Last name" autoComplete="family-name" valid={ok('lastName')} error={errors.lastName?.message} {...register('lastName')} />
        <TextField label="Work email" type="email" autoComplete="email" valid={ok('email')} hint="We’ll send a link to confirm this address." error={errors.email?.message} {...register('email')} />
        <TextField label="Mobile" type="tel" autoComplete="tel" valid={ok('mobile')} hint="We’ll only call about your account." error={errors.mobile?.message} {...register('mobile')} />
        <Wide>
          <SelectField label="Your role" options={ROLES} error={errors.role?.message} {...register('role')} />
        </Wide>
      </Section>

      <Section number={3} title="Password" text="Keep your company account secure.">
        <PasswordField label="Create password" autoComplete="new-password" error={errors.password?.message} {...register('password', { deps: touchedFields.confirm ? ['confirm'] : [] })} />
        <PasswordField label="Confirm password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
        <Wide>
          <PasswordChecks checks={passwordChecks(v.password, v.confirm, minLength)} className="flex flex-wrap gap-x-7 gap-y-2" />
        </Wide>
      </Section>

      <div className="mt-10 space-y-3.5 border-t border-line pt-10">
        <CheckField error={errors.authorised?.message} {...register('authorised')}>
          I’m authorised to create this account{company ? ` for ${company}` : ''}.
        </CheckField>
        <CheckField error={errors.acceptTerms?.message} {...register('acceptTerms')}>
          I agree to the{' '}
          <SiteLink to="/terms" target="_blank" rel="noreferrer" className="underline underline-offset-4">
            Terms
          </SiteLink>{' '}
          and the{' '}
          <SiteLink to="/privacy" target="_blank" rel="noreferrer" className="underline underline-offset-4">
            Privacy Policy
          </SiteLink>
          .
        </CheckField>
        {formError && <Notice>{formError}</Notice>}
        <div className="flex flex-col gap-x-5 gap-y-3 pt-2.5 sm:flex-row sm:items-center">
          <Button type="submit" size="lg" busy={isSubmitting}>
            Create company account
          </Button>
          <span className="text-sm">No payment details needed.</span>
        </div>
      </div>
    </form>
  );
}
