import { useState } from 'react';
import { useParams } from 'react-router';
import { MapPin, Pencil, Plus } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  formatAbn,
  formatAuMobile,
  formatDate,
  KeyValue,
  KeyValueList,
  Modal,
  NotFoundState,
  Page,
  PageHeading,
  Panel,
  SkeletonText,
  StatusPill,
  Table,
  useToast,
} from '@solara/ui';
import { CustomerForm, customerBody, customerFormFrom, MISSING_REASON_LABELS, validateCustomerForm, type CustomerFormErrors, type CustomerFormValues } from './CustomerForm';
import { useCustomer, useUpdateCustomer, type CustomerView, type MissingChannelCode, type MissingChannelReasonView } from './api';

const JOB_TYPE = { PV: 'Solar PV', PVB: 'PV + battery' } as Record<string, string>;
const CHANNEL = { sms: 'SMS', phone: 'Phone call', email: 'Email' } as Record<string, string>;

function missing(reason: MissingChannelReasonView | null): string {
  if (!reason) return 'Not provided';
  const label = MISSING_REASON_LABELS[reason.code as MissingChannelCode] ?? reason.code;
  return reason.note ? `${label}: ${reason.note}` : label;
}

/** UI-CA-03 Customer detail (`/customers/:customerId`): contact details, sites with pin state, jobs. */
export default function CustomerDetailPage() {
  const { customerId = '' } = useParams();
  const detail = useCustomer(customerId);
  const canManage = useCan('customers.manage');
  const canCreateJob = useCan('jobs.create');
  const me = useMe();
  const tz = me.timezone;
  const [editing, setEditing] = useState(false);

  if (detail.isError) {
    if (isApiError(detail.error, 'NOT_FOUND')) return <NotFoundState backTo="/customers" backLabel="Back to customers" />;
    return (
      <Page>
        <ErrorState error={detail.error} thing="customer" onRetry={() => void detail.refetch()} retrying={detail.isFetching} />
      </Page>
    );
  }
  if (detail.isPending) {
    return (
      <Page>
        <SkeletonText lines={10} />
      </Page>
    );
  }
  const { customer, sites, jobs } = detail.data;
  const archived = Boolean(customer.archivedAt);

  return (
    <Page>
      <PageHeading
        title={customer.displayName ?? 'Unnamed customer'}
        eyebrow={customer.type === 'organisation' ? 'Organisation' : 'Individual'}
        back={{ to: '/customers', label: 'Customers' }}
        meta={`Customer since ${formatDate(customer.createdAt, { timeZone: tz })} • ${customer.jobCount} ${customer.jobCount === 1 ? 'job' : 'jobs'}`}
        actions={
          <>
            {canManage && !archived ? (
              <Button icon={Pencil} onClick={() => setEditing(true)}>
                Edit customer
              </Button>
            ) : null}
            {canCreateJob && !archived ? (
              <ButtonLink to={`/jobs/new?customerId=${customer.id}`} variant="primary" icon={Plus}>
                New job for this customer
              </ButtonLink>
            ) : null}
          </>
        }
      />
      {archived ? (
        <Alert tone="n" title="Archived customer" className="mb-4">
          This customer was archived on {formatDate(customer.archivedAt, { timeZone: tz })}. Their details can’t be changed and new jobs can’t use them.
        </Alert>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.6fr]">
        <Panel title="Contact details">
          <KeyValueList>
            {customer.type === 'organisation' ? (
              <>
                <KeyValue label="ABN" value={customer.abn ? formatAbn(customer.abn) : 'Not provided'} />
                <KeyValue label="Contact person" value={customer.contactName ?? 'Not provided'} />
              </>
            ) : null}
            {customer.contactDetailsVisible ? (
              <>
                <KeyValue label="Mobile" value={customer.mobile ? formatAuMobile(customer.mobile) : missing(customer.missingChannelReasons.mobile)} />
                <KeyValue label="Phone" value={customer.phone ?? missing(customer.missingChannelReasons.phone)} />
                <KeyValue label="Email" value={customer.email ?? missing(customer.missingChannelReasons.email)} />
                <KeyValue label="Preferred contact" value={customer.preferredChannel ? CHANNEL[customer.preferredChannel] : 'No preference'} />
              </>
            ) : (
              <KeyValue label="Contact" value="Hidden for your role" />
            )}
            <KeyValue label="Notes" value={customer.notes ?? 'None'} />
          </KeyValueList>
        </Panel>
        <div className="stack">
          <Panel title="Sites" description="Installation addresses used on this customer’s jobs.">
            {sites.length === 0 ? (
              <EmptyState compact icon={MapPin} title="No sites yet" description="A site is added on the job’s site step." />
            ) : (
              <Table
                caption="Sites"
                size="small"
                rows={sites}
                getRowId={(s) => s.id}
                columns={[
                  { id: 'address', header: 'Address', cell: (s) => s.formattedAddress ?? s.shortAddress ?? 'Address incomplete' },
                  { id: 'pin', header: 'Map pin', cell: (s) => <StatusPill domain="pin" value={s.pinStatus} params={{ version: s.pinVersion }} /> },
                  { id: 'jobs', header: 'Jobs', align: 'right', cell: (s) => <span className="num">{s.jobCount}</span> },
                ]}
              />
            )}
          </Panel>
          <Panel title="Jobs">
            {jobs.length === 0 ? (
              <EmptyState compact title="No jobs you can see" description="Jobs appear here once they are created for this customer." />
            ) : (
              <Table
                caption="Jobs"
                size="small"
                rows={jobs}
                getRowId={(j) => j.id}
                getRowHref={(j) => (j.status === 'draft' ? `/jobs/${j.id}/edit/${j.wizardStep === 'review' ? 'validation' : j.wizardStep}` : `/jobs/${j.id}`)}
                columns={[
                  { id: 'number', header: 'Job', cell: (j) => <span className="num font-semibold">{j.jobNumber}</span> },
                  { id: 'type', header: 'Type', cell: (j) => JOB_TYPE[j.jobType] ?? j.jobType },
                  { id: 'site', header: 'Site', cell: (j) => j.siteShortAddress ?? 'No site yet' },
                  { id: 'date', header: 'Installation', cell: (j) => formatDate(j.installationDate, { fallback: 'Not set' }) },
                  { id: 'status', header: 'Status', cell: (j) => <StatusPill domain="job" value={j.status} /> },
                ]}
              />
            )}
          </Panel>
        </div>
      </div>
      {editing ? <EditCustomerModal customer={customer} onClose={() => setEditing(false)} /> : null}
    </Page>
  );
}

function EditCustomerModal({ customer, onClose }: { customer: CustomerView; onClose: () => void }) {
  const [values, setValues] = useState<CustomerFormValues>(() => customerFormFrom(customer));
  const [errors, setErrors] = useState<CustomerFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const update = useUpdateCustomer(customer.id);
  const toast = useToast();

  const save = async () => {
    const local = validateCustomerForm(values, customer.contactDetailsVisible);
    setErrors(local);
    if (Object.keys(local).length) return;
    setFormError(null);
    try {
      await update.mutateAsync({ ...customerBody(values, customer.contactDetailsVisible), rowVersion: customer.rowVersion });
      toast.success('Customer details saved.');
      onClose();
    } catch (e) {
      if (isApiError(e) && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else if (isApiError(e, 'STALE_VERSION')) setFormError('Someone else changed this customer. Close this dialog to see their changes, then try again.');
      else setFormError(isApiError(e) ? e.message : 'The customer couldn’t be saved. Try again.');
    }
  };

  return (
    <Modal
      open
      size="lg"
      title="Edit customer"
      description={customer.nonDraftJobCount > 0 ? 'These details are shared by this customer’s jobs. Changes appear on every job.' : undefined}
      onClose={onClose}
      busy={update.isPending}
      formProps={{
        onSubmit: (e) => {
          e.preventDefault();
          void save();
        },
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={update.isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" pending={update.isPending} pendingLabel="Saving…">
            Save changes
          </Button>
        </>
      }
    >
      {formError ? (
        <Alert tone="r" className="mb-3">
          {formError}
        </Alert>
      ) : null}
      <CustomerForm values={values} onChange={setValues} errors={errors} contactVisible={customer.contactDetailsVisible} idPrefix="edit-customer" disabled={update.isPending} />
    </Modal>
  );
}
