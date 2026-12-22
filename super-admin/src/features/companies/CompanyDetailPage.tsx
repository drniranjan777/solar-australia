import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, BookOpen, Check, Coins, Lock, Pencil, RefreshCw, RotateCcw, Send, ShieldCheck, UserRound } from 'lucide-react';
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
  Item,
  KeyValue,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  Pill,
  Progress,
  Select,
  Skeleton,
  StaleDataAlert,
  StatusPill,
  Table,
  TextInput,
  Tooltip,
  formatAbn,
  formatAud,
  formatDate,
  formatDateTime,
  formatLongDate,
  formatNumber,
  renewalPill,
  useToast,
  type TableColumn,
} from '@solara/ui';
import {
  useCompany,
  useCompanyActions,
  useCompanyUsage,
  usePlanOptions,
  useStatusHistory,
  type ChangeReason,
  type CompanyDetail,
  type StatusHistoryEntry,
  type UpdateCompanyInput,
} from './api';
import { ReactivateModal, ReasonModal, RenewModal } from './CompanyModals';
import { STATE_OPTIONS, TIMEZONE_OPTIONS, isValidAbn, monthName, serviceFeeLabel, stateName, statusWord, todayIn } from './labels';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

const schema = z
  .object({
    legalName: z.string().trim().min(2, 'Enter the legal name.').max(160, 'Use 160 characters or fewer.'),
    tradingName: z.string().trim().min(2, 'Enter the trading name.').max(120, 'Use 120 characters or fewer.'),
    abn: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidAbn(v), 'Enter a valid 11-digit ABN.'),
    state: z.string().min(1, 'Choose a state or territory.'),
    timezone: z.string().min(1, 'Choose a time zone.'),
    adminName: z.string().trim().max(120),
    adminEmail: z.string().trim().max(254).refine((v) => v === '' || z.string().email().safeParse(v).success, 'Enter a valid work email.'),
    planId: z.string(),
    validFrom: z.string(),
    validUntil: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.planId) {
      if (!ISO.test(v.validFrom)) ctx.addIssue({ code: 'custom', path: ['validFrom'], message: 'Enter a date as DD/MM/YYYY.' });
      if (!ISO.test(v.validUntil)) ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'Enter a date as DD/MM/YYYY.' });
      else if (ISO.test(v.validFrom) && v.validUntil < v.validFrom) ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'Valid until must be on or after Valid from.' });
    }
    if (v.adminEmail && v.adminName.split(/\s+/).filter(Boolean).length < 2) {
      ctx.addIssue({ code: 'custom', path: ['adminName'], message: 'Enter the administrator’s first and last name.' });
    }
  });
type FormValues = z.infer<typeof schema>;

const FIELD_MAP: Record<string, keyof FormValues> = {
  'company.legalName': 'legalName',
  'company.tradingName': 'tradingName',
  'company.abn': 'abn',
  'company.state': 'state',
  'company.timezone': 'timezone',
  'primaryAdmin.fullName': 'adminName',
  'primaryAdmin.email': 'adminEmail',
  'subscription.planId': 'planId',
  'subscription.validFrom': 'validFrom',
  'subscription.validUntil': 'validUntil',
};

function valuesOf(c: CompanyDetail): FormValues {
  return {
    legalName: c.legalName,
    tradingName: c.tradingName,
    abn: c.abn ?? '',
    state: c.state ?? '',
    timezone: c.timezone,
    adminName: c.primaryAdmin?.fullName ?? '',
    adminEmail: c.primaryAdmin?.email ?? '',
    planId: c.subscription?.planId ?? '',
    validFrom: c.subscription?.validFrom ?? c.validFrom ?? '',
    validUntil: c.subscription?.validUntil ?? c.validUntil ?? '',
  };
}

const STATUS_ALERTS: Partial<Record<CompanyDetail['status'], (c: CompanyDetail, tz: string) => { tone: 'r' | 'y' | 'b' | 'n'; title: string; body: string }>> = {
  suspended: (c) => ({
    tone: 'r',
    title: 'Access suspended',
    body: `${c.suspension?.reasonLabel ?? 'Suspended'} since ${c.suspension ? formatLongDate(c.suspension.since) : formatLongDate(c.statusChangedAt)}.${
      c.suspension?.reviewOn ? ` Review on ${formatLongDate(c.suspension.reviewOn)}.` : ''
    } Members can sign in to read records; new assignments, payments and reports are paused.`,
  }),
  expired: (c) => ({
    tone: 'r',
    title: 'Subscription expired',
    body: `The subscription ended on ${c.validUntil ? formatLongDate(c.validUntil) : '—'}. Members keep read access until it is renewed.`,
  }),
  invited: (c, tz) => ({
    tone: 'b',
    title: 'Invitation pending',
    body: `${c.primaryAdmin?.email ?? 'The administrator'} hasn’t activated their account.${c.primaryAdmin?.invitation ? ` Sent ${formatDateTime(c.primaryAdmin.invitation.sentAt, tz)}.` : ''}`,
  }),
  archived: () => ({ tone: 'n', title: 'Archived company', body: 'Records are read-only. Evidence and financial records are retained.' }),
};

/** S04 Company detail (`/companies/:companyId`). */
export default function CompanyDetailPage() {
  const { companyId = '' } = useParams();
  const query = useCompany(companyId);
  if (query.isPending) {
    return (
      <Page>
        <Skeleton height={48} />
        <Skeleton height={420} />
      </Page>
    );
  }
  if (query.isError) {
    if (isApiError(query.error) && query.error.status === 404) return <NotFoundState backTo="/companies" backLabel="Back to companies" />;
    return (
      <Page>
        <ErrorState error={query.error} thing="this company" onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Page>
    );
  }
  return <CompanyDetailView company={query.data} onReload={() => void query.refetch()} />;
}

function CompanyDetailView({ company, onReload }: { company: CompanyDetail; onReload: () => void }) {
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const navigate = useNavigate();
  const toast = useToast();
  const canManage = useCan('platform.companies.manage');
  const canAdjust = useCan('platform.ledger.adjust');
  const canSupport = useCan('platform.support.request');
  const canPlans = useCan('platform.plans.manage');
  const actions = useCompanyActions(company.id);
  const readOnly = !canManage || company.status === 'archived';
  const month = todayIn(timeZone).slice(0, 7);
  const usage = useCompanyUsage(company.id, month);
  const history = useStatusHistory(company.id);

  const [stale, setStale] = useState(false);
  const [editAbn, setEditAbn] = useState(false);
  const [pending, setPending] = useState<{ body: UpdateCompanyInput; changes: string[] } | null>(null);
  const [modal, setModal] = useState<'reactivate' | 'renew' | 'archive' | null>(null);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: valuesOf(company) });
  const { register, handleSubmit, formState, reset, setError, control, watch } = form;
  useEffect(() => reset(valuesOf(company)), [company, reset]);
  const validFrom = watch('validFrom');
  const plans = usePlanOptions(ISO.test(validFrom) ? validFrom : undefined);
  const planOptions = useMemo(() => {
    const items = (plans.data?.items ?? []).map((p) => ({ value: p.planId, label: p.planName }));
    if (company.subscription && !items.some((i) => i.value === company.subscription!.planId)) {
      items.unshift({ value: company.subscription.planId, label: company.subscription.planName });
    }
    return items;
  }, [plans.data, company.subscription]);

  const save = async (body: UpdateCompanyInput) => {
    try {
      const res = await actions.update.mutateAsync(body);
      setPending(null);
      toast.success(`${res.tradingName} updated`);
      navigate('/companies');
    } catch (error) {
      setPending(null);
      if (isApiError(error, 'STALE_VERSION')) {
        setStale(true);
        return;
      }
      if (isApiError(error, 'TRADING_NAME_IN_USE')) return setError('tradingName', { message: error.message });
      if (isApiError(error, 'ABN_IN_USE')) return setError('abn', { message: error.message });
      if (isApiError(error, 'SEAT_LIMIT_EXCEEDED')) return setError('planId', { message: error.message });
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        for (const [field, messages] of Object.entries(error.fieldErrors)) {
          const target = FIELD_MAP[field];
          if (target) setError(target, { message: messages[0] });
          else toast.error(messages[0]);
        }
        return;
      }
      toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  const submit = handleSubmit((v) => {
    const original = valuesOf(company);
    const body: UpdateCompanyInput = {
      company: { legalName: v.legalName, tradingName: v.tradingName, abn: v.abn ? v.abn.replace(/\s+/g, '') : undefined, state: v.state, timezone: v.timezone },
      rowVersion: company.rowVersion,
    };
    const changes: string[] = [];
    if (v.adminName !== original.adminName) changes.push('the administrator');
    if (v.adminEmail.toLowerCase() !== original.adminEmail.toLowerCase()) changes.push('the work email');
    if (v.planId !== original.planId) changes.push('the plan');
    if (v.validFrom !== original.validFrom || v.validUntil !== original.validUntil) changes.push('the dates');
    if ((v.adminName !== original.adminName || v.adminEmail.toLowerCase() !== original.adminEmail.toLowerCase()) && v.adminEmail) {
      body.primaryAdmin = { fullName: v.adminName, email: v.adminEmail };
    }
    if (v.planId && (v.planId !== original.planId || v.validFrom !== original.validFrom || v.validUntil !== original.validUntil)) {
      body.subscription = { planId: v.planId, validFrom: v.validFrom, validUntil: v.validUntil };
    }
    if (changes.length) setPending({ body, changes });
    else void save(body);
  });

  const confirmWithReason = (reason: ChangeReason) => {
    if (pending) void save({ ...pending.body, reason });
  };

  const resend = () =>
    actions.resend.mutate(undefined, {
      onSuccess: (res) => toast.success(`Invitation sent to ${res.sentTo}`),
      onError: (error) => toast.error(isApiError(error) ? error.message : 'The invitation was not sent. Try again.'),
    });

  const archive = async (reason?: string) => {
    try {
      const res = await actions.archive.mutateAsync(reason ?? '');
      toast.success(`${res.tradingName} archived`);
      setModal(null);
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  const status = company.status;
  const alert = STATUS_ALERTS[status]?.(company, timeZone);
  const e = formState.errors;
  const renewal = company.daysToExpiry !== null ? renewalPill(company.daysToExpiry, company.renewalWarningDays) : null;

  const lifecycleButtons = canManage ? (
    <div className="row">
      {status === 'active' || status === 'expiring' ? (
        <ButtonLink to={`/companies/${company.id}/suspend`} icon={Lock}>
          Suspend access
        </ButtonLink>
      ) : null}
      {status === 'invited' ? (
        <Button icon={Send} onClick={resend} pending={actions.resend.isPending}>
          Resend invitation
        </Button>
      ) : null}
      {status === 'suspended' ? (
        <Button icon={RotateCcw} onClick={() => setModal('reactivate')}>
          Reactivate
        </Button>
      ) : null}
      {status === 'expired' || status === 'expiring' ? (
        <Button icon={RefreshCw} onClick={() => setModal('renew')}>
          Renew
        </Button>
      ) : null}
      {status === 'suspended' || status === 'expired' ? (
        company.lifecycle.canArchive ? (
          <Button variant="danger" icon={Archive} onClick={() => setModal('archive')}>
            Archive company
          </Button>
        ) : (
          <Tooltip content={company.lifecycle.archiveBlockedReason ?? 'Close open jobs and pending payments first.'}>
            <Button variant="danger" icon={Archive} aria-disabled="true" onClick={(ev) => ev.preventDefault()}>
              Archive company
            </Button>
          </Tooltip>
        )
      ) : null}
    </div>
  ) : (
    <span />
  );

  const historyColumns: TableColumn<StatusHistoryEntry>[] = [
    { id: 'when', header: 'Date', cell: (r) => formatDateTime(r.effectiveAt, timeZone) },
    {
      id: 'change',
      header: 'Change',
      cell: (r) => (r.fromStatus && r.fromStatus !== r.toStatus ? `${statusWord(r.fromStatus)} → ${statusWord(r.toStatus)}` : r.fromStatus ? `${statusWord(r.toStatus)} (details)` : `Created as ${statusWord(r.toStatus)}`),
    },
    {
      id: 'reason',
      header: 'Reason',
      cell: (r) => (
        <div>
          {r.reason}
          {r.internalNote ? <small className="block">Internal note: {r.internalNote}</small> : null}
          {r.reviewOn ? <small className="block">Review on {formatDate(r.reviewOn)}</small> : null}
        </div>
      ),
    },
    { id: 'by', header: 'By', cell: (r) => r.actorName ?? '—' },
  ];

  const seats = usage.data;
  return (
    <Page>
      <PageHeading
        title={company.tradingName}
        description={`${company.code} / ${stateName(company.state)} / ${statusWord(status)} since ${formatLongDate(company.statusChangedAt, { timeZone })}`}
        back={{ to: '/companies', label: 'Back to companies' }}
      />
      {stale ? <StaleDataAlert onReload={() => { setStale(false); onReload(); }} /> : null}
      {alert ? (
        <Alert tone={alert.tone} title={alert.title}>
          {alert.body}
        </Alert>
      ) : null}
      <div className="grid" style={{ gridTemplateColumns: '1.65fr 1fr' }}>
        <Panel title="Company and subscription" actions={<StatusPill domain="company" value={status} />}>
          <form noValidate onSubmit={(ev) => void submit(ev)}>
            <fieldset disabled={readOnly} className="stack">
              <div className="grid" style={{ ['--cols' as string]: 2 }}>
                <Field label="Legal name" name="legalName" required error={e.legalName?.message}>
                  <TextInput {...register('legalName')} />
                </Field>
                <Field label="Trading name" name="tradingName" required error={e.tradingName?.message}>
                  <TextInput {...register('tradingName')} />
                </Field>
                <Field label="ABN" name="abn" optional error={e.abn?.message}>
                  {editAbn ? (
                    <TextInput inputMode="numeric" autoComplete="off" {...register('abn')} />
                  ) : (
                    <div className="row">
                      <span>{company.abn ? formatAbn(company.abn, { masked: true }) : 'Not recorded'}</span>
                      {!readOnly ? (
                        <Button variant="link" icon={Pencil} onClick={() => setEditAbn(true)}>
                          Change
                        </Button>
                      ) : null}
                    </div>
                  )}
                </Field>
                <Field label="State" name="state" required error={e.state?.message}>
                  <Select options={STATE_OPTIONS} {...register('state')} />
                </Field>
                <Field label="Administrator" name="adminName" error={e.adminName?.message}>
                  <TextInput {...register('adminName')} />
                </Field>
                <Field label="Work email" name="adminEmail" error={e.adminEmail?.message}>
                  <TextInput type="email" {...register('adminEmail')} />
                </Field>
                <Field label="Subscription" name="planId" error={e.planId?.message}>
                  <Select placeholder="Choose a plan" options={planOptions} {...register('planId')} />
                </Field>
                <Field label="Company time zone" name="timezone" required error={e.timezone?.message}>
                  <Select options={TIMEZONE_OPTIONS} {...register('timezone')} />
                </Field>
                <Field label="Valid from" name="validFrom" error={e.validFrom?.message}>
                  <Controller control={control} name="validFrom" render={({ field }) => <DateInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />} />
                </Field>
                <Field label="Valid until" name="validUntil" error={e.validUntil?.message}>
                  <Controller control={control} name="validUntil" render={({ field }) => <DateInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />} />
                </Field>
              </div>
              <div className="between">
                {lifecycleButtons}
                {!readOnly ? (
                  <Button type="submit" variant="primary" icon={Check} pending={actions.update.isPending}>
                    Save changes
                  </Button>
                ) : null}
              </div>
            </fieldset>
          </form>
        </Panel>
        <div className="stack">
          <Panel dark eyebrow={`${monthName(month)} usage`}>
            {usage.isError ? (
              <ErrorState error={usage.error} thing="usage" onRetry={() => void usage.refetch()} />
            ) : (
              <div className="stack">
                <KeyValue label="Paid STCs" value={seats ? formatNumber(seats.paidStcs) : '—'} />
                <KeyValue label="Usage rate" value={seats?.usageRate ? serviceFeeLabel(seats.usageRate.pvCents, seats.usageRate.batteryCents) : '—'} />
                <KeyValue label="Service fees" value={seats ? formatAud(seats.serviceFeesCents) : '—'} />
                <KeyValue label="Estimated (not billed)" value={seats ? `${formatNumber(seats.estimatedUnbilledStcs)} STCs • ${formatNumber(seats.estimatedJobs)} jobs` : '—'} />
                <KeyValue
                  label="Active seats"
                  value={seats ? (seats.userLimit !== null ? `${formatNumber(seats.activeSeats)} of ${formatNumber(seats.userLimit)}` : formatNumber(seats.activeSeats)) : '—'}
                />
                {seats && seats.userLimit !== null ? (
                  <Progress
                    value={seats.activeSeats}
                    max={seats.userLimit}
                    label="Seats used"
                    tone={seats.activeSeats >= seats.userLimit ? 'danger' : seats.activeSeats / seats.userLimit >= 0.8 ? 'warn' : 'default'}
                  />
                ) : null}
                <div className="row">
                  <ButtonLink to={`/ledger?companyId=${company.id}`} icon={BookOpen}>
                    Open ledger
                  </ButtonLink>
                  {canAdjust && status !== 'archived' ? (
                    <ButtonLink to={`/companies/${company.id}/credits/adjust`} icon={Coins}>
                      Adjust credits
                    </ButtonLink>
                  ) : null}
                </div>
              </div>
            )}
          </Panel>
          <Panel title="Company access">
            <div className="stack">
              <Item
                leading={<UserRound aria-hidden />}
                title={company.primaryAdmin?.fullName ?? 'No administrator'}
                description={company.primaryAdmin ? `${company.primaryAdmin.activated ? 'Primary administrator' : 'Invited administrator'} • ${company.primaryAdmin.email ?? ''}` : undefined}
                trailing={canSupport ? <ShieldCheck aria-label="Support access" /> : undefined}
                to={canSupport ? `/support-access?companyId=${company.id}` : undefined}
              />
              <Item
                leading={<RefreshCw aria-hidden />}
                title="Plan renewal"
                description={company.subscription ? `${company.subscription.planName} until ${formatDate(company.subscription.validUntil)}` : 'No subscription'}
                trailing={renewal ? <Pill tone={renewal.tone} icon={renewal.icon}>{renewal.label}</Pill> : undefined}
                to={company.subscription && canPlans ? `/plans?planId=${company.subscription.planId}` : undefined}
              />
            </div>
          </Panel>
        </div>
      </div>
      <Panel title="Status history" flush>
        {history.isError ? (
          <ErrorState error={history.error} thing="the status history" onRetry={() => void history.refetch()} />
        ) : (
          <Table caption="Status history" columns={historyColumns} rows={history.data?.items ?? []} getRowId={(r) => r.id} loading={history.isPending} empty={<span>No status changes yet.</span>} />
        )}
      </Panel>
      <p>
        <small>
          Created {formatLongDate(company.createdAt, { timeZone })}
          {company.activatedAt ? ` • Activated ${formatLongDate(company.activatedAt, { timeZone })}` : ''}.
        </small>
      </p>

      <ReasonModal open={!!pending} onClose={() => setPending(null)} onConfirm={confirmWithReason} pending={actions.update.isPending} changes={pending?.changes ?? []} />
      <ReactivateModal open={modal === 'reactivate'} onClose={() => setModal(null)} company={company} />
      <RenewModal open={modal === 'renew'} onClose={() => setModal(null)} company={company} timeZone={timeZone} />
      <ConfirmDialog
        open={modal === 'archive'}
        onClose={() => setModal(null)}
        onConfirm={archive}
        title={`Archive ${company.tradingName}?`}
        description="Archived companies become read-only. Evidence and financial records are retained."
        confirmLabel="Archive company"
        confirmIcon={Archive}
        tone="danger"
        requireReason
        reasonLabel="Reason"
        reasonMinLength={5}
        reasonMaxLength={500}
        pending={actions.archive.isPending}
        closeOnConfirm={false}
      />
    </Page>
  );
}
