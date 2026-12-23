import { useId, type InputHTMLAttributes, type Ref } from 'react';
import hexOrange from '../../assets/hex-orange.svg';
import { Button, textLink } from '../../components/ui';
import { useEnquiry } from '../../components/useEnquiry';

/** Where demo bookings are arranged from. */
const DEMO_EMAIL = 'demo@solarabridge.com';

function DemoField({ label, error, ref, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | undefined; ref?: Ref<HTMLInputElement> }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        placeholder={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-note` : undefined}
        className={`h-[54px] w-full rounded-xl border-2 bg-white px-4 text-base text-navy placeholder:text-body focus:border-navy focus:outline-none ${error ? 'border-fail' : 'border-white'}`}
        {...rest}
      />
      {error && (
        <p id={`${id}-note`} className="mt-1 text-[13px] leading-5 font-medium text-navy">
          {error}
        </p>
      )}
    </div>
  );
}

export function BookDemo() {
  const { form, submit, sentTo, formError } = useEnquiry('demo');
  const { errors, isSubmitting } = form.formState;
  return (
    <section data-rise id="book-a-demo" aria-labelledby="demo-title" className="mx-auto max-w-[1328px] md:px-6">
      <div className="relative overflow-hidden bg-orange px-5 py-14 text-navy md:rounded-[36px] md:px-[72px] md:py-[72px]">
        <img src={hexOrange} alt="" className="absolute top-[214px] left-[469px] hidden w-[230px] lg:block" />
        <div className="relative grid gap-8 lg:grid-cols-[1fr_480px] lg:items-center lg:gap-16">
          <div>
            <h2 id="demo-title" className="text-h2 max-w-[460px]">
              See it on one of your own jobs
            </h2>
            <p className="mt-4">Book a 30-minute demo and bring a recent install.</p>
          </div>
          {sentTo ? (
            <div role="status" className="rounded-2xl bg-white p-6">
              <h3 className="text-[22px] leading-[30px]">Thanks. We’ll be in touch</h3>
              <p className="mt-2 break-words text-body">
                We’ll call you or email from{' '}
                <a href={`mailto:${DEMO_EMAIL}`} className={textLink}>
                  {DEMO_EMAIL}
                </a>{' '}
                to pick a time.
              </p>
            </div>
          ) : (
            <form noValidate onSubmit={submit} aria-labelledby="demo-title" className="space-y-3">
              <DemoField label="Full name" autoComplete="name" error={errors.fullName?.message} {...form.register('fullName')} />
              <DemoField label="Work email" type="email" autoComplete="email" error={errors.email?.message} {...form.register('email')} />
              <DemoField label="Mobile" type="tel" autoComplete="tel" error={errors.phone?.message} {...form.register('phone')} />
              {formError && (
                <p role="alert" className="rounded-xl bg-white px-4 py-3 text-sm leading-[22px]">
                  {formError}
                </p>
              )}
              <Button type="submit" variant="dark" busy={isSubmitting} className="w-full">
                Book a demo
              </Button>
              <p className="text-[13px] leading-[22px]">We’ll only use your details to arrange your demo.</p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
