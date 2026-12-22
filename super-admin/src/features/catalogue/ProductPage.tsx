import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, BadgeCheck, Clock3, Image as ImageIcon, Inbox, LockKeyhole } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ButtonLink,
  ConfirmDialog,
  DateInput,
  ErrorState,
  Field,
  FormErrorSummary,
  KeyValue,
  KeyValueList,
  Mark,
  Modal,
  NotFoundState,
  NumberInput,
  Page,
  PageHeading,
  Panel,
  Photo,
  Select,
  SkeletonText,
  StaleDataAlert,
  StatusPill,
  Table,
  TextInput,
  Textarea,
  UnsavedChangesDialog,
  formatDate,
  formatDateTime,
  formatNumber,
  todayIso,
  useToast,
  type TableColumn,
} from '@solara/ui';
import {
  useModelRequest,
  useModelRequestActions,
  useProduct,
  useProductActions,
  useProductImage,
  useRevisions,
  type EquipmentCategory,
  type ProductDetail,
  type ProductFieldsInput,
  type ProductRevision,
  type ProductSource,
  type SerialUnit,
} from './api';
import { CATEGORY_LABELS, CATEGORY_OPTIONS, FIELD_LABELS, SOURCE_LABELS, SOURCE_OPTIONS } from './labels';

const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const DECIMALS = (max: number) => (v: number | null) => v === null || Math.round(v * 10 ** max) === v * 10 ** max;
const optionalText = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`);

const schema = z
  .object({
    category: z.enum(['panel', 'inverter', 'battery'], { message: 'Choose a product type.' }),
    manufacturer: z.string().trim().min(1, 'Enter the manufacturer.').max(80, 'Use 80 characters or fewer.'),
    brand: z.string().trim().min(1, 'Enter the brand.').max(80, 'Use 80 characters or fewer.'),
    series: optionalText(40),
    model: z.string().trim().min(1, 'Enter the model code.').max(60, 'Use 60 characters or fewer.'),
    variant: optionalText(40),
    listingId: optionalText(60),
    panelW: z.number().nullable(),
    nominalAcKw: z.number().nullable(),
    mpptCount: z.number().nullable(),
    permittedDcLoadingPct: z.number().nullable(),
    nominalKwh: z.number().nullable(),
    usableKwh: z.number().nullable(),
    moduleCount: z.number().nullable(),
    supportedConfiguration: optionalText(120),
    serialUnit: z.string(),
    serialPattern: optionalText(200),
    serialExample: optionalText(60),
    approvedOn: z.string(),
    expiresOn: z.string(),
    source: z.enum(['product_register', 'manufacturer_datasheet', 'csv_import', 'manual', 'demo_only'], { message: 'Choose the data source.' }),
    publication: z.enum(['draft', 'active', 'retired']),
    changeNote: optionalText(500),
    today: z.string(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const range = (path: 'panelW' | 'nominalAcKw' | 'nominalKwh' | 'usableKwh', max: number, decimals: number, label: string) => {
      const n = v[path];
      if (n === null) return;
      if (n <= 0 || n > max) issue(path, `Enter ${label} above 0 and up to ${formatNumber(max)}.`);
      else if (!DECIMALS(decimals)(n)) issue(path, `Use at most ${decimals} decimal ${decimals === 1 ? 'place' : 'places'}.`);
    };
    if (v.category === 'panel') {
      if (v.panelW === null) issue('panelW', 'Enter the panel output.');
      range('panelW', 1000, 1, 'a panel output');
    }
    if (v.category === 'inverter') {
      if (v.nominalAcKw === null) issue('nominalAcKw', 'Enter the nominal AC output.');
      range('nominalAcKw', 200, 3, 'an output');
      if (v.mpptCount !== null && (!Number.isInteger(v.mpptCount) || v.mpptCount < 1 || v.mpptCount > 12)) issue('mpptCount', 'Enter a whole number from 1 to 12.');
      if (v.permittedDcLoadingPct !== null) {
        if (v.permittedDcLoadingPct < 100 || v.permittedDcLoadingPct > 200 || !DECIMALS(1)(v.permittedDcLoadingPct)) issue('permittedDcLoadingPct', 'Enter 100 to 200 with at most 1 decimal place.');
        else if (v.source !== 'product_register' && v.source !== 'manufacturer_datasheet') issue('permittedDcLoadingPct', 'Enter permitted DC loading only from the product register or a manufacturer datasheet.');
      }
    }
    if (v.category === 'battery') {
      if (v.usableKwh === null) issue('usableKwh', 'Enter the usable capacity.');
      range('nominalKwh', 1000, 2, 'a capacity');
      range('usableKwh', 1000, 2, 'a capacity');
      if (v.usableKwh !== null && v.nominalKwh !== null && v.usableKwh > v.nominalKwh) issue('usableKwh', 'Usable capacity can’t exceed nominal capacity.');
      if (v.moduleCount !== null && (!Number.isInteger(v.moduleCount) || v.moduleCount < 1 || v.moduleCount > 1000)) issue('moduleCount', 'Enter a whole number of 1 or more.');
      if (v.serialUnit !== 'module' && v.serialUnit !== 'system') issue('serialUnit', 'Choose Module or System.');
    }
    if (v.serialPattern) {
      try {
        new RegExp(v.serialPattern);
      } catch {
        issue('serialPattern', 'Enter a valid serial format, e.g. ^AX5[0-9]{9}$.');
      }
    }
    if (v.approvedOn && v.expiresOn && v.expiresOn <= v.approvedOn) issue('expiresOn', 'The expiry date must be after the approval date.');
    if (v.publication === 'active') {
      if (!v.listingId) issue('listingId', 'Enter the listing ID to publish this product.');
      if (!v.approvedOn) issue('approvedOn', 'Enter the approval date to publish this product.');
      if (!v.expiresOn) issue('expiresOn', 'Enter the expiry date to publish this product.');
      else if (v.expiresOn < v.today) issue('expiresOn', 'This listing has expired. Retire it or update the expiry date.');
    }
  });

type FormValues = z.infer<typeof schema>;

const num = (v: string | number | null | undefined): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

function valuesOf(p: ProductDetail | undefined, today: string): FormValues {
  const r = p?.currentRevision;
  return {
    category: r?.category ?? 'panel',
    manufacturer: r?.manufacturer ?? '',
    brand: r?.brand ?? '',
    series: r?.series ?? '',
    model: r?.model ?? '',
    variant: r?.variant ?? '',
    listingId: r?.listingId ?? '',
    panelW: num(r?.panelW),
    nominalAcKw: num(r?.nominalAcKw),
    mpptCount: r?.mpptCount ?? null,
    permittedDcLoadingPct: num(r?.permittedDcLoadingPct),
    nominalKwh: num(r?.nominalKwh),
    usableKwh: num(r?.usableKwh),
    moduleCount: r?.moduleCount ?? null,
    supportedConfiguration: r?.supportedConfiguration ?? '',
    serialUnit: r?.serialUnit ?? '',
    serialPattern: r?.serialPattern ?? '',
    serialExample: r?.serialExample ?? '',
    approvedOn: r?.approvedOn ?? '',
    expiresOn: r?.expiresOn ?? '',
    source: (r?.source ?? 'manual') as ProductSource,
    publication: p?.status ?? 'draft',
    changeNote: '',
    today,
  };
}

function toInput(v: FormValues): ProductFieldsInput {
  const text = (s: string) => (s.trim() === '' ? null : s.trim());
  return {
    category: v.category,
    manufacturer: v.manufacturer.trim(),
    brand: v.brand.trim(),
    series: text(v.series),
    model: v.model.trim(),
    variant: text(v.variant),
    listingId: text(v.listingId),
    panelW: v.category === 'panel' ? v.panelW : null,
    nominalAcKw: v.category === 'inverter' ? v.nominalAcKw : null,
    mpptCount: v.category === 'inverter' ? v.mpptCount : null,
    permittedDcLoadingPct: v.category === 'inverter' ? v.permittedDcLoadingPct : null,
    nominalKwh: v.category === 'battery' ? v.nominalKwh : null,
    usableKwh: v.category === 'battery' ? v.usableKwh : null,
    moduleCount: v.category === 'battery' ? v.moduleCount : null,
    supportedConfiguration: v.category === 'battery' ? text(v.supportedConfiguration) : null,
    serialUnit: v.category === 'battery' ? (v.serialUnit as SerialUnit) : null,
    serialPattern: text(v.serialPattern),
    serialExample: text(v.serialExample),
    approvedOn: v.approvedOn || null,
    expiresOn: v.expiresOn || null,
    source: v.source,
    publication: v.publication === 'active' ? 'active' : 'draft',
    changeNote: text(v.changeNote),
  };
}

const FORM_FIELDS = new Set(Object.keys(valuesOf(undefined, '')));

/** S09 Product details (`/catalogue/:productId`) and create (`/catalogue/new`). */
export default function ProductPage() {
  const { productId } = useParams();
  const isNew = !productId;
  const [params] = useSearchParams();
  const requestId = params.get('requestId');
  const navigate = useNavigate();
  const toast = useToast();
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const today = todayIso(timeZone);
  const canManage = useCan('platform.catalogue.manage');
  const product = useProduct(productId);
  const request = useModelRequest(requestId);
  const actions = useProductActions();
  const { resolve } = useModelRequestActions();

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: valuesOf(undefined, today) });
  const { register, control, handleSubmit, formState, reset, setError } = form;
  const category = useWatch({ control, name: 'category' }) as EquipmentCategory;
  const publication = useWatch({ control, name: 'publication' });

  const [stale, setStale] = useState(false);
  const [retireOpen, setRetireOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [conflictLink, setConflictLink] = useState<{ productId: string; field: string } | null>(null);
  const leaving = useRef(false);
  const loadedVersion = useRef<number | null>(null);

  // Load the record into the form (and again after a save or reload).
  useEffect(() => {
    if (product.data && loadedVersion.current !== product.data.rowVersion) {
      loadedVersion.current = product.data.rowVersion;
      reset(valuesOf(product.data, today));
    }
  }, [product.data, reset, today]);

  // "Create product" from a model request: prefill the requested identity.
  const prefilled = useRef(false);
  useEffect(() => {
    if (isNew && request.data && !prefilled.current) {
      prefilled.current = true;
      const r = request.data;
      reset({
        ...valuesOf(undefined, today),
        category: r.category,
        manufacturer: r.manufacturer ?? r.brand,
        brand: r.brand,
        model: r.model,
        variant: r.variant ?? '',
        listingId: r.listingId ?? '',
        publication: 'active',
      });
    }
  }, [isNew, request.data, reset, today]);

  const blocker = useBlocker(({ currentLocation, nextLocation }) => !leaving.current && formState.isDirty && currentLocation.pathname !== nextLocation.pathname);

  const detail = product.data;
  const readOnly = !canManage;
  const usedOnJobs = detail?.usedOnJobs ?? 0;

  const applyServerErrors = (error: unknown): boolean => {
    if (isApiError(error, 'STALE_VERSION')) {
      setStale(true);
      return true;
    }
    if (isApiError(error, 'CANDIDATE_KEY_EXISTS') || isApiError(error, 'LISTING_ID_IN_USE')) {
      const field = (error.details?.field as string | undefined) ?? 'model';
      setError(field as keyof FormValues, { message: error.message });
      if (typeof error.details?.productId === 'string') setConflictLink({ productId: error.details.productId, field });
      return true;
    }
    if (isApiError(error) && Object.keys(error.fieldErrors).length) {
      for (const [field, messages] of Object.entries(error.fieldErrors)) {
        if (FORM_FIELDS.has(field)) setError(field as keyof FormValues, { message: messages[0] });
        else toast.error(messages[0]);
      }
      return true;
    }
    return false;
  };

  const submit = handleSubmit(async (values) => {
    setConflictLink(null);
    if (values.publication === 'retired') {
      if (detail?.status === 'retired') {
        setError('publication', { message: 'Choose Active to publish this product again.' });
        return;
      }
      setRetireOpen(true);
      return;
    }
    try {
      const input = toInput(values);
      if (isNew) {
        const created = await actions.create.mutateAsync({ ...input, modelRequestId: request.data?.id });
        toast.success(
          request.data ? `${created.model} created. ${request.data.reference} is resolved and the company has been notified.` : `${created.model} created as revision 1`,
        );
      } else {
        const saved = await actions.revise.mutateAsync({ ...input, productId: productId!, rowVersion: detail!.rowVersion });
        toast.success(`${saved.model} saved as revision ${saved.currentRevision.revisionNo}`);
      }
      leaving.current = true;
      navigate('/catalogue');
    } catch (error) {
      if (applyServerErrors(error)) return;
      if (isApiError(error, 'NO_CHANGES')) {
        toast.info(error.message);
        return;
      }
      toast.error(isApiError(error) ? error.message : 'The product could not be saved. Try again.');
    }
  });

  const errorCount = Object.keys(formState.errors).length;
  const heading = isNew
    ? 'New product / Draft'
    : detail
      ? `${CATEGORY_LABELS[detail.category]} / ${detail.model} / Catalogue record v${detail.currentRevision.revisionNo}`
      : undefined;

  if (!isNew && product.isError) {
    if (isApiError(product.error) && product.error.status === 404) return <NotFoundState backTo="/catalogue" backLabel="Back to catalogue" />;
    return (
      <Page>
        <PageHeading title="Product details" back={{ to: '/catalogue', label: 'Equipment catalogue' }} />
        <ErrorState error={product.error} thing="this product" onRetry={() => void product.refetch()} />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeading title="Product details" description={heading} back={{ to: '/catalogue', label: 'Equipment catalogue' }} />
      {stale ? (
        <StaleDataAlert
          updatedAt={detail ? formatDateTime(detail.updatedAt, timeZone, { zone: true }) : undefined}
          onReload={() => {
            setStale(false);
            loadedVersion.current = null;
            void product.refetch();
          }}
        />
      ) : null}
      {detail?.status === 'retired' ? (
        <Alert tone="n" icon={LockKeyhole} title={`Retired on ${formatDate(detail.retiredAt, { timeZone })}`}>
          Companies can no longer select this model. Existing jobs keep their snapshot.
          {detail.retiredReason ? <small className="block">Reason: {detail.retiredReason}</small> : null}
        </Alert>
      ) : null}
      {requestId && request.data ? (
        <Alert
          tone="b"
          icon={Inbox}
          title={`${isNew ? 'Creating' : 'Correcting'} from ${request.data.reference}`}
          actions={
            !isNew && canManage && detail && (request.data.status === 'open' || request.data.status === 'in_review') && detail.status !== 'draft' ? (
              <Button
                variant="link"
                pending={resolve.isPending}
                onClick={() =>
                  void resolve
                    .mutateAsync({ id: request.data!.id, productId: detail.id, rowVersion: request.data!.rowVersion, note: `Corrected in revision ${detail.currentRevision.revisionNo}.` })
                    .then(() => toast.success(`${request.data!.reference} resolved. The company has been notified.`))
                    .catch((e: unknown) => toast.error(isApiError(e) ? e.message : 'The request could not be resolved.'))
                }
              >
                Resolve request
              </Button>
            ) : null
          }
        >
          {request.data.company?.tradingName} asked for {request.data.brand} {request.data.model}
          {request.data.notes ? `: “${request.data.notes}”` : '.'}
          {isNew ? <small className="block">Publish it as Active to resolve the request and notify the company.</small> : null}
        </Alert>
      ) : null}

      <div className="grid gap-[18px]" style={{ gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)' }}>
        <Panel title="Identity and rating">
          {!isNew && product.isPending ? (
            <SkeletonText lines={8} />
          ) : (
            <form noValidate onSubmit={(e) => void submit(e)} aria-label="Product details">
              <fieldset disabled={readOnly} className="stack">
                {errorCount > 1 ? <FormErrorSummary errors={formState.errors} /> : null}
                <div className="grid">
                  <Field
                    label="Product type"
                    name="category"
                    required
                    error={formState.errors.category?.message}
                    hint={usedOnJobs > 0 ? `Locked: used on ${formatNumber(usedOnJobs)} ${usedOnJobs === 1 ? 'job' : 'jobs'}` : undefined}
                  >
                    <Select options={CATEGORY_OPTIONS} disabled={usedOnJobs > 0} {...register('category')} />
                  </Field>
                  <Field label="Manufacturer" name="manufacturer" required error={formState.errors.manufacturer?.message}>
                    <TextInput autoComplete="off" {...register('manufacturer')} />
                  </Field>
                  <Field label="Brand" name="brand" required error={formState.errors.brand?.message}>
                    <TextInput autoComplete="off" {...register('brand')} />
                  </Field>
                  <Field label="Series" name="series" optional error={formState.errors.series?.message}>
                    <TextInput autoComplete="off" {...register('series')} />
                  </Field>
                  <Field label="Model code" name="model" required error={formState.errors.model?.message} hint="Exact text: leading zeros, hyphens and case are kept.">
                    <TextInput autoComplete="off" {...register('model')} />
                  </Field>
                  <Field label="Variant" name="variant" optional error={formState.errors.variant?.message}>
                    <TextInput autoComplete="off" {...register('variant')} />
                  </Field>

                  {category === 'panel' ? (
                    <Field label="Panel output (W)" name="panelW" required error={formState.errors.panelW?.message}>
                      <Controller control={control} name="panelW" render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} unit="W" />} />
                    </Field>
                  ) : null}
                  {category === 'inverter' ? (
                    <>
                      <Field label="Nominal AC output (kW)" name="nominalAcKw" required error={formState.errors.nominalAcKw?.message}>
                        <Controller control={control} name="nominalAcKw" render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} unit="kW" />} />
                      </Field>
                      <Field label="MPPT count" name="mpptCount" optional error={formState.errors.mpptCount?.message}>
                        <Controller control={control} name="mpptCount" render={({ field }) => <NumberInput integer value={field.value} onChange={field.onChange} onBlur={field.onBlur} />} />
                      </Field>
                      <Field
                        label="Permitted DC loading (%)"
                        name="permittedDcLoadingPct"
                        optional
                        hint="Only from the product register or a manufacturer datasheet."
                        error={formState.errors.permittedDcLoadingPct?.message}
                      >
                        <Controller
                          control={control}
                          name="permittedDcLoadingPct"
                          render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} unit="%" />}
                        />
                      </Field>
                    </>
                  ) : null}
                  {category === 'battery' ? (
                    <>
                      <Field label="Nominal capacity (kWh)" name="nominalKwh" optional error={formState.errors.nominalKwh?.message}>
                        <Controller control={control} name="nominalKwh" render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} unit="kWh" />} />
                      </Field>
                      <Field label="Usable capacity (kWh)" name="usableKwh" required error={formState.errors.usableKwh?.message}>
                        <Controller control={control} name="usableKwh" render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} unit="kWh" />} />
                      </Field>
                      <Field label="Module count" name="moduleCount" optional error={formState.errors.moduleCount?.message}>
                        <Controller control={control} name="moduleCount" render={({ field }) => <NumberInput integer value={field.value} onChange={field.onChange} onBlur={field.onBlur} />} />
                      </Field>
                      <Field label="Supported configuration" name="supportedConfiguration" optional error={formState.errors.supportedConfiguration?.message}>
                        <TextInput autoComplete="off" {...register('supportedConfiguration')} />
                      </Field>
                      <Field label="Serial unit" name="serialUnit" required error={formState.errors.serialUnit?.message}>
                        <Select
                          placeholder="Choose"
                          options={[
                            { value: 'module', label: 'Module' },
                            { value: 'system', label: 'System' },
                          ]}
                          {...register('serialUnit')}
                        />
                      </Field>
                    </>
                  ) : null}

                  <Field label="Listing ID" name="listingId" required={publication === 'active'} optional={publication !== 'active'} error={formState.errors.listingId?.message}>
                    <TextInput autoComplete="off" {...register('listingId')} />
                  </Field>
                  <Field label="Approved on" name="approvedOn" required={publication === 'active'} optional={publication !== 'active'} error={formState.errors.approvedOn?.message}>
                    <Controller control={control} name="approvedOn" render={({ field }) => <DateInput value={field.value || null} onChange={field.onChange} onBlur={field.onBlur} />} />
                  </Field>
                  <Field label="Expiry date" name="expiresOn" required={publication === 'active'} optional={publication !== 'active'} error={formState.errors.expiresOn?.message}>
                    <Controller control={control} name="expiresOn" render={({ field }) => <DateInput value={field.value || null} onChange={field.onChange} onBlur={field.onBlur} />} />
                  </Field>
                  <Field label="Data source" name="source" required error={formState.errors.source?.message}>
                    <Select options={SOURCE_OPTIONS} {...register('source')} />
                  </Field>
                  <Field label="Serial format" name="serialPattern" optional hint="Regular expression used to check scanned serials." error={formState.errors.serialPattern?.message}>
                    <TextInput autoComplete="off" spellCheck={false} {...register('serialPattern')} />
                  </Field>
                  <Field label="Serial example" name="serialExample" optional error={formState.errors.serialExample?.message}>
                    <TextInput autoComplete="off" {...register('serialExample')} />
                  </Field>
                  <Field label="Publication" name="publication" required error={formState.errors.publication?.message}>
                    <Select
                      options={[
                        { value: 'draft', label: 'Draft' },
                        { value: 'active', label: 'Active' },
                        ...(isNew ? [] : [{ value: 'retired', label: 'Retired' }]),
                      ].filter((o) => !(detail?.status === 'retired' && o.value === 'draft'))}
                      {...register('publication')}
                    />
                  </Field>
                </div>
                {!isNew ? (
                  <Field label="Change note" name="changeNote" optional error={formState.errors.changeNote?.message}>
                    <Textarea rows={2} maxLength={500} showCount {...register('changeNote')} />
                  </Field>
                ) : null}
                {conflictLink ? (
                  <ButtonLink variant="link" to={`/catalogue/${conflictLink.productId}`}>
                    Open the existing product
                  </ButtonLink>
                ) : null}
              </fieldset>
              <div className="flex items-center justify-between" style={{ marginTop: 18 }}>
                <ButtonLink to="/catalogue" icon={ArrowLeft}>
                  Cancel
                </ButtonLink>
                {canManage ? (
                  <Button type="submit" variant="primary" iconAfter={ArrowRight} pending={actions.create.isPending || actions.revise.isPending}>
                    {isNew ? 'Create product' : 'Save revision'}
                  </Button>
                ) : null}
              </div>
            </form>
          )}
        </Panel>

        <div className="stack">
          {!isNew ? <ProductImage detail={detail} canManage={canManage} onStale={() => setStale(true)} /> : null}
          {!isNew && detail ? (
            <Panel title="Revision history">
              <KeyValueList>
                <KeyValue label="Last verified" value={detail.lastVerifiedOn ? formatDate(detail.lastVerifiedOn) : <span style={{ color: 'var(--red)' }}>Not verified</span>} />
                <KeyValue label="Used on" value={`${formatNumber(detail.usedOnJobs)} ${detail.usedOnJobs === 1 ? 'job' : 'jobs'}`} />
                <KeyValue label="Revision" value={String(detail.currentRevision.revisionNo)} />
                <KeyValue label="Listing status" value={<StatusPill domain="catalogue" value={detail.displayStatus} />} />
                <KeyValue label="Data source" value={detail.currentRevision.source ? SOURCE_LABELS[detail.currentRevision.source] : '—'} />
              </KeyValueList>
              <div className="flex flex-wrap gap-3" style={{ marginTop: 12 }}>
                <Button variant="link" onClick={() => setRevisionsOpen(true)}>
                  View revisions
                </Button>
                {canManage && detail.status !== 'retired' ? (
                  <Button variant="link" icon={BadgeCheck} onClick={() => setVerifyOpen(true)}>
                    Mark verified
                  </Button>
                ) : null}
              </div>
            </Panel>
          ) : null}
          <Alert tone="y" icon={Clock3} title="Protect existing jobs">
            Saving creates a new version. Retire this record to stop new selections.
          </Alert>
        </div>
      </div>

      {detail ? <RevisionsModal open={revisionsOpen} onClose={() => setRevisionsOpen(false)} productId={detail.id} timeZone={timeZone} /> : null}
      {detail ? <VerifyModal open={verifyOpen} onClose={() => setVerifyOpen(false)} detail={detail} today={today} onStale={() => setStale(true)} /> : null}
      <ConfirmDialog
        open={retireOpen}
        onClose={() => setRetireOpen(false)}
        title={detail ? `Retire ${detail.manufacturer} ${detail.model}?` : 'Retire product'}
        description="Companies can no longer select this model. Existing jobs keep their snapshot. The record is kept, never deleted."
        tone="danger"
        confirmLabel="Retire product"
        requireReason
        reasonLabel="Reason"
        reasonMinLength={3}
        reasonMaxLength={500}
        pending={actions.retire.isPending}
        onConfirm={async (reason) => {
          if (!detail) return;
          try {
            await actions.retire.mutateAsync({ productId: detail.id, reason: reason ?? '', rowVersion: detail.rowVersion });
          } catch (error) {
            if (isStepUpCancelled(error)) return;
            if (isApiError(error, 'STALE_VERSION')) {
              setStale(true);
              setRetireOpen(false);
              return;
            }
            throw error;
          }
          toast.success(`${detail.model} retired`);
          setRetireOpen(false);
          leaving.current = true;
          navigate('/catalogue');
        }}
      />
      <UnsavedChangesDialog open={blocker.state === 'blocked'} onCancel={() => blocker.reset?.()} onDiscard={() => blocker.proceed?.()} />
    </Page>
  );
}

/** S09 photo with "Replace image" (PNG/JPEG up to 5 MB, saved as a new revision). */
function ProductImage({ detail, canManage, onStale }: { detail: ProductDetail | undefined; canManage: boolean; onStale: () => void }) {
  const image = useProductImage(detail?.id, detail?.currentRevision);
  const { replaceImage } = useProductActions();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const choose = async (file: File | undefined) => {
    if (!file || !detail) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      toast.error('Choose a PNG or JPEG image.');
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      toast.error('The image must be 5 MB or smaller.');
      return;
    }
    try {
      const saved = await replaceImage.mutateAsync({ productId: detail.id, file, rowVersion: detail.rowVersion });
      toast.success(`Image saved as revision ${saved.currentRevision.revisionNo}`);
    } catch (error) {
      if (isApiError(error, 'STALE_VERSION')) onStale();
      else toast.error(isApiError(error) ? error.message : 'The image could not be saved. Try again.');
    }
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      {detail?.currentRevision.hasImage ? (
        <Photo src={image.data?.url ?? null} alt={`${detail.manufacturer} ${detail.model}`} height={207} unavailableText="Image unavailable" />
      ) : (
        <div className="panel flex flex-col items-center justify-center gap-2" style={{ height: 207 }}>
          <Mark icon={ImageIcon} tone="n" />
          <small className="mut">No product image</small>
        </div>
      )}
      {canManage && detail && detail.status !== 'retired' ? (
        <div>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            aria-label="Product image"
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button variant="link" icon={ImageIcon} pending={replaceImage.isPending} onClick={() => input.current?.click()}>
            Replace image
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function RevisionsModal({ open, onClose, productId, timeZone }: { open: boolean; onClose: () => void; productId: string; timeZone: string }) {
  const revisions = useRevisions(productId, open);
  const columns = useMemo<TableColumn<ProductRevision>[]>(
    () => [
      { id: 'revision', header: 'Revision', cell: (r) => <b>v{r.revisionNo}</b> },
      { id: 'saved', header: 'Saved', cell: (r) => formatDateTime(r.createdAt, timeZone) },
      { id: 'by', header: 'By', cell: (r) => r.createdBy?.name ?? (r.importReference ? `Import ${r.importReference}` : '—') },
      { id: 'note', header: 'Change note', cell: (r) => r.changeNote ?? '—' },
      { id: 'fields', header: 'Changed fields', cell: (r) => (r.changedFields.length ? r.changedFields.map((f) => FIELD_LABELS[f] ?? f).join(', ') : '—') },
    ],
    [timeZone],
  );
  return (
    <Modal open={open} onClose={onClose} title="Revisions" size="lg" footer={<Button onClick={onClose}>Close</Button>}>
      {revisions.isError ? (
        <ErrorState error={revisions.error} thing="revisions" onRetry={() => void revisions.refetch()} />
      ) : (
        <Table caption="Revisions" columns={columns} rows={revisions.data?.items ?? []} getRowId={(r) => r.id} loading={revisions.isPending} />
      )}
    </Modal>
  );
}

const verifySchema = z.object({
  outcome: z.enum(['verified', 'pending_verification']),
  verifiedOn: z.string().min(1, 'Enter the date of the check.'),
  sourceReference: z.string().trim().min(3, 'Enter the source you checked (at least 3 characters).').max(200, 'Use 200 characters or fewer.'),
  note: z.string().trim().max(500, 'Use 500 characters or fewer.'),
});
type VerifyForm = z.infer<typeof verifySchema>;

/** S09 "Mark verified": a second person confirms the listing, or records a source outage. */
function VerifyModal({ open, onClose, detail, today, onStale }: { open: boolean; onClose: () => void; detail: ProductDetail; today: string; onStale: () => void }) {
  const { verify } = useProductActions();
  const toast = useToast();
  const blocked = detail.verificationBlockedReason;
  const form = useForm<VerifyForm>({ resolver: zodResolver(verifySchema), defaultValues: { outcome: blocked ? 'pending_verification' : 'verified', verifiedOn: today, sourceReference: '', note: '' } });
  const { register, control, handleSubmit, formState, reset, setError } = form;
  useEffect(() => {
    if (open) reset({ outcome: blocked ? 'pending_verification' : 'verified', verifiedOn: today, sourceReference: '', note: '' });
  }, [open, reset, today, blocked]);
  const submit = handleSubmit(async (values) => {
    if (values.verifiedOn > today) {
      setError('verifiedOn', { message: 'The date of the check cannot be in the future.' });
      return;
    }
    try {
      await verify.mutateAsync({ productId: detail.id, ...values, note: values.note || undefined, rowVersion: detail.rowVersion });
      toast.success(values.outcome === 'verified' ? `${detail.model} marked verified` : `${detail.model} marked pending verification`);
      onClose();
    } catch (error) {
      if (isApiError(error, 'STALE_VERSION')) {
        onStale();
        onClose();
        return;
      }
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        for (const [field, messages] of Object.entries(error.fieldErrors)) setError(field as keyof VerifyForm, { message: messages[0] });
        return;
      }
      toast.error(isApiError(error) ? error.message : 'The check could not be recorded. Try again.');
    }
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mark verified"
      busy={verify.isPending}
      formProps={{ onSubmit: (e) => void submit(e), noValidate: true }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" icon={BadgeCheck} pending={verify.isPending}>
            Record check
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="mut">
          Revision {detail.currentRevision.revisionNo} • listing {detail.currentRevision.listingId ?? 'not recorded'}
        </p>
        {blocked ? (
          <Alert tone="y" title="Verification needs another person">
            {blocked} You can still record a source outage as pending verification.
          </Alert>
        ) : null}
        <Field label="Outcome" name="outcome" required error={formState.errors.outcome?.message}>
          <Select
            options={[
              ...(blocked ? [] : [{ value: 'verified', label: 'Verified against the source' }]),
              { value: 'pending_verification', label: 'Source unavailable: pending verification' },
            ]}
            {...register('outcome')}
          />
        </Field>
        <Field label="Verified on" name="verifiedOn" required error={formState.errors.verifiedOn?.message}>
          <Controller control={control} name="verifiedOn" render={({ field }) => <DateInput value={field.value || null} onChange={field.onChange} onBlur={field.onBlur} max={today} />} />
        </Field>
        <Field label="Source reference" name="sourceReference" required hint="For example the product register extract or datasheet revision." error={formState.errors.sourceReference?.message}>
          <TextInput autoComplete="off" {...register('sourceReference')} />
        </Field>
        <Field label="Note" name="note" optional error={formState.errors.note?.message}>
          <Textarea rows={2} maxLength={500} {...register('note')} />
        </Field>
      </div>
    </Modal>
  );
}
