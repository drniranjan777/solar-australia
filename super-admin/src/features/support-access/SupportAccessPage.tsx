import { useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShieldCheck } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  Combobox,
  EmptyState,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Select,
  StatusPill,
  Table,
  TextInput,
  Textarea,
  formatTime,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { newIdempotencyKey, useSupportActions, useSupportCompanySummary, useSupportOptions, useSupportRequests, type SupportRequestSummary, type SupportScopeType } from './api';
import { pillValue } from './labels';

const TICKET = /^[A-Z]{2,5}-\d{1,8}$/;
const PAGE_SIZE = 10;

const schema = z
  .object({
    companyId: z.string().min(1, 'Choose a company.'),
    ticket: z
      .string()
      .trim()
      .min(1, 'Enter the support ticket reference.')
      .transform((v) => v.toUpperCase())
      .refine((v) => TICKET.test(v), 'Use a ticket reference like SUP-081.'),
    scopeType: z.string().min(1, 'Choose a scope.'),
    jobRef: z.string().trim().max(40),
    uploadRef: z.string().trim().max(120),
    durationMinutes: z.string().min(1, 'Choose a duration.'),
    reason: z.string().trim().min(10, 'Describe the reason in at least 10 characters.').max(500, 'Use 500 characters or fewer.'),
    requiresJob: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.requiresJob && !v.jobRef) ctx.addIssue({ code: 'custom', path: ['jobRef'], message: 'Enter the job number from the ticket.' });
  });
type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

const FIELD_MAP: Record<string, keyof FormInput> = {
  companyId: 'companyId',
  ticket: 'ticket',
  scopeType: 'scopeType',
  jobRef: 'jobRef',
  uploadRef: 'uploadRef',
  durationMinutes: 'durationMinutes',
  reason: 'reason',
};

/** S20 Support access (`/support-access?companyId=`): request company-approved access and see request history. */
export default function SupportAccessPage() {
  const [params, setParams] = useSearchParams();
  const companyFilter = params.get('companyId') ?? undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const canRequest = useCan('platform.support.request');
  const navigate = useNavigate();
  const toast = useToast();
  const options = useSupportOptions(canRequest);
  const list = useSupportRequests({ companyId: companyFilter, page, pageSize: PAGE_SIZE }, canRequest);
  const { create } = useSupportActions();
  const idempotencyKey = useRef(newIdempotencyKey());
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      companyId: companyFilter ?? '',
      ticket: '',
      scopeType: '',
      jobRef: '',
      uploadRef: '',
      durationMinutes: '30',
      reason: '',
      requiresJob: false,
    },
  });
  const { register, handleSubmit, formState, setError, setValue, control } = form;
  const [companyId, scopeType] = useWatch({ control, name: ['companyId', 'scopeType'] });
  const scope = options.data?.scopes.find((s) => s.value === scopeType) ?? null;
  const company = options.data?.companies.find((c) => c.id === companyId) ?? null;
  const companyOptions = useMemo(() => (options.data?.companies ?? []).map((c) => ({ value: c.id, label: c.tradingName, description: c.code })), [options.data]);

  // S20 Access limits for the chosen company: approver roles and its pending or active request (server summary).
  const summary = useSupportCompanySummary(companyId || undefined, canRequest);
  const live = summary.data?.current ?? null;
  const currentAccess = !companyId
    ? '—'
    : summary.isError
      ? 'Unavailable'
      : !summary.data
        ? 'Checking…'
        : !live
          ? 'None'
          : live.status === 'active'
            ? `Active until ${formatTime(live.expiresAt, timeZone, { zone: true })}`
            : `Pending • ${live.reference}`;
  const approver = !companyId ? 'The company’s approvers' : summary.data ? summary.data.approverLabel : '—';
  const lapseHours = summary.data?.requestLapseHours ?? options.data?.requestLapseHours;

  const submit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      const created = await create.mutateAsync({
        companyId: v.companyId,
        ticket: v.ticket,
        scopeType: v.scopeType as SupportScopeType,
        jobRef: scope?.requiresJob ? v.jobRef : undefined,
        uploadRef: v.scopeType === 'upload_event' && v.uploadRef ? v.uploadRef : undefined,
        durationMinutes: Number(v.durationMinutes),
        reason: v.reason,
        idempotencyKey: idempotencyKey.current,
      });
      idempotencyKey.current = newIdempotencyKey();
      toast.success(`Approval requested from ${created.company.tradingName}`);
      navigate(`/support-access/${created.id}`);
    } catch (error) {
      idempotencyKey.current = newIdempotencyKey();
      if (isApiError(error, 'TICKET_IN_USE')) return setError('ticket', { message: error.message });
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        for (const [field, messages] of Object.entries(error.fieldErrors)) {
          const target = FIELD_MAP[field];
          if (target) setError(target, { message: messages[0] });
          else setFormError(messages[0]);
        }
        return;
      }
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  });

  const columns: TableColumn<SupportRequestSummary>[] = [
    { id: 'reference', header: 'Request', cell: (r) => <b>{r.reference}</b> },
    { id: 'company', header: 'Company', cell: (r) => r.company.tradingName },
    { id: 'scope', header: 'Scope', cell: (r) => (r.job ? `${r.scopeLabel} • ${r.job.number}` : r.scopeLabel) },
    { id: 'duration', header: 'Duration', cell: (r) => `${r.durationMinutes} min` },
    { id: 'status', header: 'Status', cell: (r) => <StatusPill domain="supportAccess" value={pillValue(r.status)} /> },
  ];

  const e = formState.errors;
  const setPage = (p: number) => {
    const next = new URLSearchParams(params);
    if (p > 1) next.set('page', String(p));
    else next.delete('page');
    setParams(next, { replace: true });
  };
  const clearCompany = () => {
    const next = new URLSearchParams(params);
    next.delete('companyId');
    next.delete('page');
    setParams(next, { replace: true });
  };

  return (
    <Page>
      <PageHeading title="Support access" description="Tenant evidence remains private unless the company grants temporary access." />
      {canRequest ? (
        <div className="grid" style={{ gridTemplateColumns: '1.5fr 1fr' }}>
          <Panel title="Request access">
            {options.isError ? (
              <ErrorState error={options.error} thing="the request options" onRetry={() => void options.refetch()} />
            ) : (
              <form noValidate className="stack" onSubmit={(ev) => void submit(ev)}>
                {formError ? <Alert tone="r">{formError}</Alert> : null}
                <div className="grid" style={{ ['--cols' as string]: 2 }}>
                  <Field label="Company" name="companyId" required error={e.companyId?.message}>
                    <Controller
                      control={control}
                      name="companyId"
                      render={({ field }) => (
                        <Combobox
                          value={field.value || null}
                          onChange={(value) => field.onChange(value ?? '')}
                          onBlur={field.onBlur}
                          options={companyOptions}
                          placeholder={options.isPending ? 'Loading companies…' : 'Search companies'}
                          emptyMessage="No active or suspended company matches."
                          clearable
                        />
                      )}
                    />
                  </Field>
                  <Field label="Ticket" name="ticket" required hint="Becomes the request reference, e.g. SUP-081." error={e.ticket?.message}>
                    <TextInput autoComplete="off" {...register('ticket')} />
                  </Field>
                  <Field label="Scope" name="scopeType" required error={e.scopeType?.message}>
                    <Select
                      placeholder="Choose a scope"
                      options={(options.data?.scopes ?? []).map((s) => ({ value: s.value, label: s.label }))}
                      {...register('scopeType', {
                        onChange: (ev: { target: { value: string } }) =>
                          setValue('requiresJob', !!options.data?.scopes.find((s) => s.value === ev.target.value)?.requiresJob),
                      })}
                    />
                  </Field>
                  <Field label="Duration" name="durationMinutes" required hint="Starts when the company grants access." error={e.durationMinutes?.message}>
                    <Select options={(options.data?.durations ?? []).map((d) => ({ value: String(d.minutes), label: d.label }))} {...register('durationMinutes')} />
                  </Field>
                  {scope?.requiresJob ? (
                    <Field label="Job reference" name="jobRef" required hint={company ? `A job number in ${company.tradingName}.` : undefined} error={e.jobRef?.message}>
                      <TextInput autoComplete="off" {...register('jobRef')} />
                    </Field>
                  ) : null}
                  {scopeType === 'upload_event' ? (
                    <Field label="Upload reference" name="uploadRef" optional hint="Blank uses the job’s latest failed upload." error={e.uploadRef?.message}>
                      <TextInput autoComplete="off" {...register('uploadRef')} />
                    </Field>
                  ) : null}
                </div>
                <Field label="Reason" name="reason" required hint="Shown to the company approver." error={e.reason?.message}>
                  <Textarea rows={3} maxLength={500} showCount {...register('reason')} />
                </Field>
                <div>
                  <Button type="submit" variant="primary" icon={ShieldCheck} pending={create.isPending}>
                    Request company approval
                  </Button>
                </div>
              </form>
            )}
          </Panel>
          <Panel title="Access limits">
            <KeyValueList>
              <KeyValue label="Approver" value={approver} />
              <KeyValue label="Current access" value={currentAccess} />
              <KeyValue label="File download" value="Disabled" />
              <KeyValue label="All actions" value="Logged" />
              <KeyValue label="Auto-revoke" value="On expiry" />
              <KeyValue label="Unanswered requests lapse" value={lapseHours !== undefined ? `After ${lapseHours} hours` : '—'} />
            </KeyValueList>
          </Panel>
        </div>
      ) : null}
      <Panel
        title="Recent requests"
        flush
        actions={
          companyFilter ? (
            <Button variant="link" onClick={clearCompany}>
              Show all companies
            </Button>
          ) : null
        }
      >
        {!canRequest ? (
          <EmptyState title="You can’t request support access" description="Ask a platform owner for the support request permission." compact />
        ) : list.isError ? (
          <ErrorState error={list.error} thing="support requests" onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : (
          <>
            <Table
              caption="Recent support requests"
              columns={columns}
              rows={list.data?.items ?? []}
              getRowId={(r) => r.id}
              getRowHref={(r) => `/support-access/${r.id}`}
              onRowClick={(r) => navigate(`/support-access/${r.id}`)}
              loading={list.isPending}
              empty={<EmptyState title="No support requests yet." compact />}
            />
            {list.data && list.data.total > PAGE_SIZE ? <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPageChange={setPage} noun="requests" /> : null}
          </>
        )}
      </Panel>
    </Page>
  );
}
