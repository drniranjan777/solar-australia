import { zodResolver } from '@hookform/resolvers/zod';
import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '../app/api';
import { isAuPhone, isEmail } from '../lib/au';
import { applyServerErrors } from '../lib/errors';

const schemaFor = (kind: 'demo' | 'contact') =>
  z.object({
    fullName: z.string().trim().min(2, 'Enter your name.').max(160, 'Use 160 characters or fewer.'),
    email: z.string().trim().max(254).refine(isEmail, 'Enter a valid email address.'),
    phone: z.string().trim().refine((v) => (v ? isAuPhone(v) : kind !== 'demo'), kind === 'demo' ? 'Enter an Australian number, like 0412 345 678.' : 'Enter an Australian number, or leave this empty.'),
    message: z
      .string()
      .trim()
      .max(2000, 'Use 2,000 characters or fewer.')
      .refine((v) => kind !== 'contact' || v.length > 0, 'Tell us how we can help.'),
  });

export type EnquiryValues = z.infer<ReturnType<typeof schemaFor>>;

/** The demo and contact forms: same request, different required fields. */
export function useEnquiry(kind: 'demo' | 'contact') {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const schema = useRef(schemaFor(kind));
  const form = useForm<EnquiryValues>({ resolver: zodResolver(schema.current), defaultValues: { fullName: '', email: '', phone: '', message: '' } });

  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await api.enquire({ kind, fullName: v.fullName, email: v.email, ...(v.phone ? { phone: v.phone } : {}), ...(v.message ? { message: v.message } : {}) });
      setSentTo(v.email);
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError, { fullName: 'fullName', email: 'email', phone: 'phone', message: 'message' }));
    }
  });
  return { form, submit, sentTo, formError };
}
