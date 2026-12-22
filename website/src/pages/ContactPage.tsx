import { useWebsiteConfig } from '../app/config';
import { ContentPage } from '../components/ContentPage';
import { TextAreaField, TextField } from '../components/fields';
import { Button, Notice } from '../components/ui';
import { useEnquiry } from '../components/useEnquiry';
import { usePage } from '../lib/usePage';

export default function ContactPage() {
  usePage('Contact');
  const { config } = useWebsiteConfig();
  const { form, submit, sentTo, formError } = useEnquiry('contact');
  const { errors, isSubmitting } = form.formState;
  return (
    <ContentPage eyebrow="Contact" title="Contact us" lead="Tell us what you need and we’ll reply by email." width="max-w-[560px]">
      {sentTo ? (
        <div role="status" className="rounded-2xl bg-panel p-6">
          <h2 className="text-[22px] leading-[30px]">Thanks. We have your message</h2>
          <p className="mt-2 break-words">We’ll reply to {sentTo}.</p>
        </div>
      ) : (
        <form noValidate onSubmit={submit} className="space-y-5">
          <TextField label="Full name" autoComplete="name" error={errors.fullName?.message} {...form.register('fullName')} />
          <TextField label="Work email" type="email" autoComplete="email" error={errors.email?.message} {...form.register('email')} />
          <TextField label="Phone" type="tel" optional autoComplete="tel" error={errors.phone?.message} {...form.register('phone')} />
          <TextAreaField label="How can we help?" maxLength={2000} hint="Don’t include passwords or customer documents." error={errors.message?.message} {...form.register('message')} />
          {formError && <Notice>{formError}</Notice>}
          <Button type="submit" size="lg" busy={isSubmitting}>
            Send message
          </Button>
        </form>
      )}
      {config?.supportEmail && (
        <p className="mt-10">
          You can also email{' '}
          <a href={`mailto:${config.supportEmail}`} className="font-medium text-navy underline underline-offset-4">
            {config.supportEmail}
          </a>
          .
        </p>
      )}
    </ContentPage>
  );
}
