import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { BatteryCharging, Search, Sun, UserCheck } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import { Alert, Button, ButtonLink, DateInput, Field, Panel, RadioGroup, Select, SkeletonText, TextInput, useToast } from '@solara/ui';
import { CustomerForm, customerBody, customerFormFrom, emptyCustomerForm, validateCustomerForm, type CustomerFormErrors, type CustomerFormValues } from '../../customers/CustomerForm';
import { useCustomer, useCustomerMatch, type CustomerMatch } from '../../customers/api';
import { newIdempotencyKey, useCreateJob, useJobFilterOptions, usePutJobCustomer, useUpdateJob, type JobType, type JobView } from '../api';
import { JOB_TYPE_LABELS } from '../labels';
import { useWizard } from './context';
import { DiscardDraftButton } from './DiscardDraft';
import { fieldError, saveProblem } from './saveErrors';
import { StepFooter } from './StepFooter';
import { useUnsavedChangesGuard } from './unsavedChanges';

interface JobFieldValues {
  name: string;
  reference: string;
  partnerId: string;
  retailerId: string;
  accountManagerMembershipId: string;
  installationDate: string;
}

function jobFieldsFrom(job: JobView | null): JobFieldValues {
  return {
    name: job?.name ?? '',
    reference: job?.reference ?? '',
    partnerId: job?.partner?.id ?? '',
    retailerId: job?.retailer?.id ?? '',
    accountManagerMembershipId: job?.accountManager?.memberId ?? '',
    installationDate: job?.installationDate ?? '',
  };
}

const nul = (s: string) => (s.trim() ? s.trim() : null);

/** Same rule as the API (jobs.service REFERENCE): letters, numbers, spaces, hyphens, underscores and slashes. */
const REFERENCE = /^[A-Za-z0-9 _/-]+$/;
const ASSIGN_HINT = 'Needed before the job can be assigned.';

/** C03 Job and customer (`/jobs/new`, `/jobs/:jobId/edit/customer`). */
export default function CustomerStep() {
  const wizard = useWizard();
  const job = wizard.job;
  const [params] = useSearchParams();
  const pickedId = params.get('customerId');
  const linkedId = pickedId ?? job?.customer?.id ?? null;
  const picked = useCustomer(pickedId && pickedId !== job?.customer?.id ? pickedId : '');
  const pickedLoading = Boolean(pickedId && pickedId !== job?.customer?.id && picked.isPending);

  if (pickedLoading) return <SkeletonText lines={10} />;
  const linkedCustomer = pickedId && pickedId !== job?.customer?.id ? (picked.data?.customer ?? null) : (job?.customer ?? null);
  // Remount the form when the linked customer changes so its values are taken afresh.
  return <CustomerStepForm key={`${job?.id ?? 'new'}:${linkedId ?? 'none'}:${linkedCustomer ? 'loaded' : 'empty'}`} linkedCustomer={linkedCustomer} pickedId={pickedId} pickError={picked.isError} />;
}

function CustomerStepForm({ linkedCustomer, pickedId, pickError }: { linkedCustomer: JobView['customer']; pickedId: string | null; pickError: boolean }) {
  const wizard = useWizard();
  const job = wizard.job;
  const navigate = useNavigate();
  const toast = useToast();
  const options = useJobFilterOptions();
  const canManageCustomers = useCan('customers.manage');
  const createJob = useCreateJob();
  const updateJob = useUpdateJob(job?.id ?? '');
  const putCustomer = usePutJobCustomer(job?.id ?? '');
  const match = useCustomerMatch();
  const idempotencyKey = useRef(newIdempotencyKey());

  const contactVisible = linkedCustomer ? linkedCustomer.contactDetailsVisible : true;
  const initialCustomer = useMemo(() => (linkedCustomer ? customerFormFrom(linkedCustomer) : emptyCustomerForm()), [linkedCustomer]);
  // Re-derived after every save (version), so saved values stop counting as unsaved changes.
  const initialJob = useMemo(() => jobFieldsFrom(job), [job?.id, job?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [jobType, setJobType] = useState<JobType>((job?.jobType as JobType) ?? 'PV');
  const [jobFields, setJobFields] = useState<JobFieldValues>(initialJob);
  const [customer, setCustomer] = useState<CustomerFormValues>(initialCustomer);
  const [errors, setErrors] = useState<CustomerFormErrors>({});
  const [banner, setBanner] = useState<{ message: string; stale: boolean } | null>(null);
  const [matches, setMatches] = useState<CustomerMatch[]>([]);
  const pending = createJob.isPending || updateJob.isPending || putCustomer.isPending;

  // The company default job type applies to new jobs once the options arrive.
  useEffect(() => {
    if (!job && options.data?.defaultJobType && (options.data.defaultJobType === 'PV' || options.data.defaultJobType === 'PVB')) setJobType(options.data.defaultJobType);
  }, [job, options.data?.defaultJobType]);

  const customerDirty = JSON.stringify(customer) !== JSON.stringify(initialCustomer);
  const jobDirty = JSON.stringify(jobFields) !== JSON.stringify(initialJob) || (job ? jobType !== job.jobType : false);
  const linkChanged = Boolean(pickedId && pickedId !== job?.customer?.id);
  const dirty = !job || customerDirty || jobDirty || linkChanged;
  // On /jobs/new nothing is stored until "Create job and continue": anything typed (or a picked customer)
  // is guarded too, including the "Choose an existing customer" link (§0.8: nothing typed is lost silently).
  const typedOnNew = !job && (customerDirty || JSON.stringify(jobFields) !== JSON.stringify(initialJob) || Boolean(pickedId));
  const guard = useUnsavedChangesGuard((job ? customerDirty || jobDirty || linkChanged : typedOnNew) && !pending);

  const setField = <K extends keyof JobFieldValues>(key: K, value: string) => setJobFields((f) => ({ ...f, [key]: value }));

  const lookForMatches = async () => {
    if (linkedCustomer || !contactVisible) return;
    const mobile = customer.mobile.trim();
    const email = customer.email.trim();
    if (!mobile && !email) return setMatches([]);
    try {
      const res = await match({ ...(mobile ? { mobile } : {}), ...(email ? { email } : {}) });
      setMatches(res.matches);
    } catch {
      setMatches([]);
    }
  };

  const chooseMatch = (m: CustomerMatch) => {
    const base = job ? `/jobs/${job.id}/edit/customer` : '/jobs/new';
    void navigate(`${base}?customerId=${m.id}`, { replace: true });
  };

  const jobBody = () => ({
    name: nul(jobFields.name),
    reference: nul(jobFields.reference),
    partnerId: jobFields.partnerId || null,
    retailerId: jobFields.retailerId || null,
    accountManagerMembershipId: jobFields.accountManagerMembershipId || null,
    installationDate: jobFields.installationDate || null,
  });

  const save = async (next: boolean) => {
    setBanner(null);
    const sendCustomer = !linkedCustomer || customerDirty;
    const local: CustomerFormErrors = sendCustomer ? validateCustomerForm(customer, contactVisible) : {};
    if (jobFields.reference.trim() && !REFERENCE.test(jobFields.reference.trim())) local.reference = ['Use letters, numbers, spaces, hyphens, underscores or slashes.'];
    setErrors(local);
    if (Object.keys(local).length) {
      setBanner({ message: 'Fix the highlighted fields.', stale: false });
      return;
    }
    if (wizard.reasonRequired && !wizard.reason.trim()) {
      setBanner({ message: 'Enter the reason for the change at the top of the page.', stale: false });
      return;
    }
    wizard.setSaveState('saving');
    const reason = wizard.reasonRequired ? wizard.reason.trim() : undefined;
    try {
      let current = job;
      if (!current) {
        const created = await createJob.mutateAsync({
          idempotencyKey: idempotencyKey.current,
          body: { jobType, ...jobBody(), ...(pickedId ? { customerId: pickedId } : {}) },
        });
        current = created.job;
        idempotencyKey.current = newIdempotencyKey();
      } else if (jobDirty) {
        const res = await updateJob.mutateAsync({ expectedVersion: current.version, ...jobBody(), ...(jobType !== current.jobType ? { jobType } : {}), wizardStep: 'customer', reason });
        current = res.job;
      }
      const needsPut = (!job && !pickedId) || (job && linkChanged) || (customerDirty && sendCustomer);
      if (needsPut) {
        const body = customerBody(customer, contactVisible);
        const res = await putCustomer.mutateAsync({
          jobId: current.id,
          expectedVersion: current.version,
          ...(linkChanged || (!job && pickedId) ? { customerId: pickedId! } : {}),
          ...(sendCustomer ? { customer: body } : {}),
          reason,
        });
        current = res.job;
      }
      wizard.setSaveState('saved');
      setJobFields(jobFieldsFrom(current));
      guard.release();
      if (!job) toast.success(`Job ${current.jobNumber} created as a draft.`);
      void navigate(next ? `/jobs/${current.id}/edit/site` : `/jobs/${current.id}/edit/customer`, { replace: !next });
    } catch (e) {
      const problem = saveProblem(e);
      wizard.setSaveState('failed');
      setErrors(problem.fieldErrors);
      setBanner(problem.message ? { message: problem.message, stale: problem.stale } : null);
    }
  };

  const eligible = (options.data?.eligibleJobTypes.length ? options.data.eligibleJobTypes : ['PV', 'PVB']).filter((t) => t === 'PV' || t === 'PVB');
  const sharedWarning = linkedCustomer && linkedCustomer.nonDraftJobCount > 0 && !canManageCustomers;

  return (
    <div className="stack">
      {banner ? (
        <Alert tone="r" actions={banner.stale ? <Button onClick={() => void wizard.reload()}>Reload the job</Button> : undefined}>
          {banner.message}
        </Alert>
      ) : null}
      {pickError ? <Alert tone="r">The chosen customer couldn’t be loaded. Choose them again.</Alert> : null}
      <Panel title="Job">
        <div className="stack">
          <RadioGroup
            name="jobType"
            label="Job type"
            variant="tiles"
            columns={2}
            value={jobType}
            onValueChange={(v) => setJobType(v as JobType)}
            error={fieldError(errors, 'jobType')}
            options={(['PV', 'PVB'] as const).map((t) => ({
              value: t,
              label: JOB_TYPE_LABELS[t]!,
              icon: t === 'PV' ? Sun : BatteryCharging,
              disabled: !eligible.includes(t),
              description: eligible.includes(t) ? undefined : 'Not included in your plan',
            }))}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Job name" htmlFor="job-name" error={fieldError(errors, 'name')} hint={`A short name your team will recognise, like “Linden Road solar”. ${ASSIGN_HINT}`}>
              <TextInput id="job-name" value={jobFields.name} maxLength={120} onChange={(e) => setField('name', e.target.value)} />
            </Field>
            <Field label="Your reference" htmlFor="job-reference" error={fieldError(errors, 'reference')} hint={`Use letters, numbers, spaces, hyphens, underscores or slashes. ${ASSIGN_HINT}`}>
              <TextInput id="job-reference" value={jobFields.reference} maxLength={40} onChange={(e) => setField('reference', e.target.value)} />
            </Field>
            <Field label="Partner" htmlFor="job-partner" error={fieldError(errors, 'partnerId')}>
              <Select
                id="job-partner"
                value={jobFields.partnerId}
                placeholder={options.isPending ? 'Loading…' : 'Choose a partner'}
                onChange={(e) => setField('partnerId', e.target.value)}
                options={(options.data?.partners ?? []).filter((p) => p.status === 'active' || p.id === jobFields.partnerId).map((p) => ({ value: p.id, label: p.name }))}
              />
            </Field>
            <Field label="Retailer" htmlFor="job-retailer" error={fieldError(errors, 'retailerId')}>
              <Select
                id="job-retailer"
                value={jobFields.retailerId}
                placeholder={options.isPending ? 'Loading…' : 'Choose a retailer'}
                onChange={(e) => setField('retailerId', e.target.value)}
                options={(options.data?.retailers ?? []).filter((p) => p.status === 'active' || p.id === jobFields.retailerId).map((p) => ({ value: p.id, label: p.name }))}
              />
            </Field>
            <Field label="Account manager" htmlFor="job-manager" error={fieldError(errors, 'accountManagerMembershipId')} optional>
              <Select
                id="job-manager"
                value={jobFields.accountManagerMembershipId}
                placeholder="No account manager"
                onChange={(e) => setField('accountManagerMembershipId', e.target.value)}
                options={(options.data?.accountManagers ?? []).map((m) => ({ value: m.memberId, label: m.name }))}
              />
            </Field>
            <Field label="Installation date" htmlFor="job-date" error={fieldError(errors, 'installationDate')}>
              <DateInput id="job-date" value={jobFields.installationDate} onChange={(v) => setField('installationDate', v)} />
            </Field>
          </div>
        </div>
      </Panel>
      <Panel
        title="Customer"
        actions={
          <ButtonLink to={`/customers?select=job${job ? `&jobId=${job.id}` : ''}`} icon={Search}>
            {linkedCustomer ? 'Choose a different customer' : 'Choose an existing customer'}
          </ButtonLink>
        }
      >
        {linkedCustomer ? (
          <Alert tone="g" icon={UserCheck} className="mb-3">
            {linkChanged ? 'This job will use ' : 'This job uses '}
            <strong>{linkedCustomer.displayName ?? 'this customer'}</strong>
            {linkedCustomer.jobCount ? `, who has ${linkedCustomer.jobCount} other ${linkedCustomer.jobCount === 1 ? 'job' : 'jobs'}` : ''}. Changes to their details apply to every job.
          </Alert>
        ) : null}
        {sharedWarning ? (
          <Alert tone="y" className="mb-3">
            This customer is on assigned jobs. Only someone who can manage customers can change their details.
          </Alert>
        ) : null}
        {matches.length > 0 ? (
          <Alert tone="b" title="This customer may already exist" className="mb-3">
            <ul className="stack mt-1 gap-2">
              {matches.map((m) => (
                <li key={m.id} className="between flex-wrap gap-2">
                  <span>
                    <strong>{m.displayName ?? 'Unnamed customer'}</strong> • {[m.mobileMasked, m.emailMasked].filter(Boolean).join(' • ')} • {m.jobCount} {m.jobCount === 1 ? 'job' : 'jobs'}
                  </span>
                  <Button onClick={() => chooseMatch(m)}>Use this customer</Button>
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}
        <CustomerForm values={customer} onChange={setCustomer} errors={errors} contactVisible={contactVisible} disabled={pending || Boolean(sharedWarning)} onContactBlur={() => void lookForMatches()} />
      </Panel>
      {job && job.status === 'draft' && job.allowedActions.discardDraft?.allowed && !wizard.readOnly ? (
        <Panel title="Job record" description={`Draft ${job.jobNumber}. Discarding cancels it and keeps it in the job history.`}>
          <DiscardDraftButton job={job} onBeforeLeave={guard.release} />
        </Panel>
      ) : null}
      <StepFooter onSave={(next) => void save(next)} pending={pending} hideSave={!job} continueLabel={job ? 'Save and continue' : 'Create job and continue'} disabled={!dirty && !job} />
      {guard.dialog}
    </div>
  );
}
