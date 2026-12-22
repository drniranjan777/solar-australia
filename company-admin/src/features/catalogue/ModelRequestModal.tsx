import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Send } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan } from '@solara/api-client/react';
import { Alert, Button, Field, Modal, Select, TextInput, Textarea, useToast } from '@solara/ui';
import { newIdempotencyKey, useCreateModelRequest, useJobOptions, type CompanyProductDetail, type CreateModelRequestBody, type EquipmentCategory } from './api';
import { CATEGORY_LABELS } from './labels';

interface Values {
  category: string;
  brand: string;
  model: string;
  variant: string;
  listingId: string;
  jobId: string;
  notes: string;
}

const LIMITS = { brand: 80, model: 80, variant: 40, listingId: 60, notes: 1000 } as const;

/** Values typed elsewhere (C05 search text and category) that start a missing-model request. */
export interface ModelRequestPrefill {
  category?: string;
  brand?: string;
  model?: string;
}

function initial(product?: CompanyProductDetail | null, jobId?: string, prefill?: ModelRequestPrefill): Values {
  return {
    category: product?.category ?? prefill?.category ?? '',
    brand: product?.brand ?? prefill?.brand ?? '',
    model: product?.model ?? prefill?.model ?? '',
    variant: product?.variant ?? '',
    listingId: product?.listingId ?? '',
    jobId: jobId ?? '',
    notes: '',
  };
}

export function validateModelRequest(values: Values): Partial<Record<keyof Values, string>> {
  const errors: Partial<Record<keyof Values, string>> = {};
  if (!values.category) errors.category = 'Choose a product type.';
  if (!values.brand.trim()) errors.brand = 'Enter the brand.';
  if (!values.model.trim()) errors.model = 'Enter the model.';
  for (const [key, max] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, number]>) {
    if (values[key].trim().length > max) errors[key] = `Use ${max.toLocaleString('en-AU')} characters or fewer.`;
  }
  return errors;
}

/** UI-CA-05 / C05 "Request a missing model" or "Request a correction" (catalogue.request). */
export function ModelRequestModal({
  open,
  onClose,
  product,
  jobId,
  prefill,
}: {
  open: boolean;
  onClose: () => void;
  product?: CompanyProductDetail | null;
  jobId?: string;
  prefill?: ModelRequestPrefill;
}) {
  const toast = useToast();
  const create = useCreateModelRequest();
  const canJobs = useCan('jobs.read');
  const jobs = useJobOptions(open && canJobs);
  const [values, setValues] = useState<Values>(() => initial(product, jobId, prefill));
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [conflict, setConflict] = useState<{ message: string; productId?: string } | null>(null);
  const key = useRef(newIdempotencyKey());
  const correction = !!product;

  useEffect(() => {
    if (open) {
      setValues(initial(product, jobId, prefill));
      setErrors({});
      setConflict(null);
      key.current = newIdempotencyKey();
    }
    // prefill is read when the modal opens; later changes to the search text don't reset the form.
  }, [open, product, jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (name: keyof Values) => (value: string) => {
    setValues((v) => ({ ...v, [name]: value }));
    setErrors((e) => ({ ...e, [name]: undefined }));
    // A changed request is a new request.
    key.current = newIdempotencyKey();
  };

  const jobOptions = useMemo(() => (jobs.data ?? []).map((j) => ({ value: j.id, label: j.name ? `${j.jobNumber} • ${j.name}` : j.jobNumber })), [jobs.data]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setConflict(null);
    const found = validateModelRequest(values);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const body: CreateModelRequestBody = {
      kind: correction ? 'correction' : 'missing',
      category: values.category as EquipmentCategory,
      brand: values.brand.trim(),
      model: values.model.trim(),
      variant: values.variant.trim() || null,
      listingId: values.listingId.trim() || null,
      notes: values.notes.trim() || null,
      jobId: values.jobId || null,
      ...(correction ? { productId: product!.id } : {}),
    };
    try {
      const created = await create.mutateAsync({ body, key: key.current });
      toast.success(`Request ${created.reference} sent. We'll notify you when it's reviewed.`);
      onClose();
    } catch (err) {
      if (isApiError(err) && err.code === 'PRODUCT_EXISTS') {
        const details = (err.details ?? {}) as { productId?: string };
        setConflict({ message: `${body.brand} ${body.model} is already in the catalogue.`, productId: details.productId });
      } else if (isApiError(err) && err.code === 'REQUEST_EXISTS') {
        const details = (err.details ?? {}) as { reference?: string };
        setConflict({ message: `Your team already requested this model${details.reference ? ` (${details.reference})` : ''}.` });
      } else if (isApiError(err) && Object.keys(err.fieldErrors).length) {
        const mapped: Partial<Record<keyof Values, string>> = {};
        for (const k of Object.keys(values) as Array<keyof Values>) {
          const v = err.fieldErrors[k];
          if (v?.length) mapped[k] = v[0];
        }
        setErrors(mapped);
      } else {
        setConflict({ message: isApiError(err) ? err.message : 'Something went wrong. Try again.' });
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={create.isPending}
      title={correction ? 'Request a correction' : 'Request a missing model'}
      description="The platform team checks the product listing before the model becomes selectable. We'll notify you when it's reviewed."
      formProps={{ onSubmit: (e) => void submit(e), noValidate: true }}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" icon={Send} pending={create.isPending} pendingLabel="Sending…">
            Send request
          </Button>
        </>
      }
    >
      <div className="stack">
        {conflict ? (
          <Alert tone="y" title="Request not sent" actions={conflict.productId ? <Link to={`/catalogue/${conflict.productId}`} onClick={onClose}>View product</Link> : undefined}>
            {conflict.message}
          </Alert>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category" name="category" required error={errors.category}>
            <Select
              value={values.category}
              onChange={(e) => set('category')(e.currentTarget.value)}
              placeholder="Choose a product type"
              options={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))}
              disabled={correction}
            />
          </Field>
          <Field label="Brand" name="brand" required error={errors.brand}>
            <TextInput value={values.brand} onChange={(e) => set('brand')(e.currentTarget.value)} maxLength={LIMITS.brand} autoComplete="off" />
          </Field>
          <Field label="Model" name="model" required error={errors.model}>
            <TextInput value={values.model} onChange={(e) => set('model')(e.currentTarget.value)} maxLength={LIMITS.model} autoComplete="off" />
          </Field>
          <Field label="Variant" name="variant" optional error={errors.variant}>
            <TextInput value={values.variant} onChange={(e) => set('variant')(e.currentTarget.value)} maxLength={LIMITS.variant} autoComplete="off" />
          </Field>
          <Field label="Listing ID" name="listingId" optional error={errors.listingId}>
            <TextInput value={values.listingId} onChange={(e) => set('listingId')(e.currentTarget.value)} maxLength={LIMITS.listingId} autoComplete="off" />
          </Field>
          {canJobs ? (
            <Field label="Related job" name="jobId" optional>
              <Select value={values.jobId} onChange={(e) => set('jobId')(e.currentTarget.value)} placeholder={jobs.isPending ? 'Loading jobs…' : 'No related job'} options={jobOptions} />
            </Field>
          ) : null}
        </div>
        <Field label="Notes" name="notes" optional hint={correction ? 'Describe what is wrong with this record.' : 'Rating, datasheet link or anything that helps the platform team.'} error={errors.notes}>
          <Textarea value={values.notes} onChange={(e) => set('notes')(e.currentTarget.value)} maxLength={LIMITS.notes} showCount rows={3} />
        </Field>
      </div>
    </Modal>
  );
}
