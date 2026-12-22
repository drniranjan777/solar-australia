import { useEffect, useState } from 'react';
import { CircleCheck, Minus, Pencil, Plus, Star } from 'lucide-react';
import { Alert, Button, Checkbox, EmptyState, ErrorState, Field, Modal, Panel, Pill, Select, Table, Tabs, TextInput, formatAbn, formatCount, isValidAbn, useToast, type TableColumn } from '@solara/ui';
import { usePartners, useSettingsMutations, type CompanyPartnerItem, type PartnerBody } from './api';
import { EMAIL_RE, StaleAlert, errorMessage, fieldErrorsOf, isStale, nullable } from './shared';

type Kind = 'partner' | 'retailer';
const KIND_WORDS: Record<Kind, { one: string; many: string }> = { partner: { one: 'partner', many: 'Partners' }, retailer: { one: 'retailer', many: 'Retailers' } };

interface Values {
  kind: Kind;
  name: string;
  abn: string;
  contactEmail: string;
  contactPhone: string;
  isDefault: boolean;
  status: 'active' | 'inactive';
}

export function validatePartner(v: Values): Partial<Record<keyof Values, string>> {
  const e: Partial<Record<keyof Values, string>> = {};
  const name = v.name.trim();
  if (name.length < 2) e.name = 'Enter a name of at least 2 characters.';
  else if (name.length > 120) e.name = 'Use 120 characters or fewer.';
  if (v.abn.trim() && !isValidAbn(v.abn)) e.abn = 'Enter a valid 11-digit ABN.';
  if (v.contactEmail.trim() && !EMAIL_RE.test(v.contactEmail.trim())) e.contactEmail = 'Enter an email address like name@example.com.';
  if (v.contactPhone.trim() && v.contactPhone.replace(/[^\d+]/g, '').replace(/^\+61/, '0').length !== 10) e.contactPhone = 'Enter an Australian phone number.';
  return e;
}

function PartnerModal({ open, kind, partner, onClose }: { open: boolean; kind: Kind; partner: CompanyPartnerItem | null; onClose: () => void }) {
  const toast = useToast();
  const partners = usePartners();
  const { createPartner, updatePartner } = useSettingsMutations();
  const blank: Values = { kind, name: '', abn: '', contactEmail: '', contactPhone: '', isDefault: false, status: 'active' };
  const [values, setValues] = useState<Values>(blank);
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const pending = createPartner.isPending || updatePartner.isPending;

  useEffect(() => {
    if (!open) return;
    setValues(
      partner
        ? { kind: partner.kind as Kind, name: partner.name, abn: partner.abn ? formatAbn(partner.abn) : '', contactEmail: partner.contactEmail ?? '', contactPhone: partner.contactPhone ?? '', isDefault: partner.isDefault, status: partner.status === 'inactive' ? 'inactive' : 'active' }
        : { ...blank, kind },
    );
    setErrors({});
    setFailure(null);
    setStale(false);
  }, [open, partner, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Values>(name: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [name]: value, ...(name === 'status' && value === 'inactive' ? { isDefault: false } : {}) }));
    setErrors((e) => ({ ...e, [name]: undefined }));
  };

  const submit = async () => {
    setFailure(null);
    const found = validatePartner(values);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const body: PartnerBody = {
      name: values.name.trim(),
      abn: nullable(values.abn.replace(/\s/g, '')),
      contactEmail: nullable(values.contactEmail),
      contactPhone: nullable(values.contactPhone),
      isDefault: values.status === 'active' && values.isDefault,
    };
    try {
      if (partner) {
        await updatePartner.mutateAsync({ id: partner.id, body: { ...body, status: values.status, rowVersion: partner.rowVersion } });
        toast.success(`${values.name.trim()} saved`);
      } else {
        await createPartner.mutateAsync({ ...body, kind: values.kind });
        toast.success(`${values.name.trim()} added`);
      }
      onClose();
    } catch (err) {
      if (isStale(err)) {
        setStale(true);
        return;
      }
      const fields = fieldErrorsOf(err) as Partial<Record<keyof Values, string>>;
      if ((err as { code?: string }).code === 'NAME_IN_USE') fields.name = errorMessage(err);
      if (Object.keys(fields).length) setErrors(fields);
      else setFailure(errorMessage(err));
    }
  };

  const word = KIND_WORDS[partner ? (partner.kind as Kind) : kind].one;
  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={pending}
      size="sm"
      title={partner ? `Edit ${word}` : `Add ${word}`}
      description={`${word === 'retailer' ? 'Retailers' : 'Partners'} can be chosen on jobs and used as the company default.`}
      formProps={{
        noValidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          void submit();
        },
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" pending={pending}>
            {partner ? 'Save' : `Add ${word}`}
          </Button>
        </>
      }
    >
      <div className="stack">
        {stale ? (
          <StaleAlert
            onReload={() => {
              void partners.refetch();
              onClose();
            }}
          />
        ) : null}
        {failure ? <Alert tone="r">{failure}</Alert> : null}
        <Field label="Name" name="name" required error={errors.name}>
          <TextInput value={values.name} onChange={(e) => set('name', e.currentTarget.value)} maxLength={120} autoComplete="organization" />
        </Field>
        <Field label="ABN" name="abn" optional error={errors.abn}>
          <TextInput value={values.abn} onChange={(e) => set('abn', e.currentTarget.value)} inputMode="numeric" maxLength={14} />
        </Field>
        <Field label="Contact email" name="contactEmail" optional error={errors.contactEmail}>
          <TextInput type="email" value={values.contactEmail} onChange={(e) => set('contactEmail', e.currentTarget.value)} maxLength={254} />
        </Field>
        <Field label="Contact phone" name="contactPhone" optional error={errors.contactPhone}>
          <TextInput type="tel" value={values.contactPhone} onChange={(e) => set('contactPhone', e.currentTarget.value)} maxLength={20} />
        </Field>
        {partner ? (
          <Field label="Status" name="status" hint={partner.jobCount ? `Used on ${formatCount(partner.jobCount, 'job')}. Inactive ${word}s stay on those jobs but can’t be chosen on new ones.` : undefined}>
            <Select
              value={values.status}
              onChange={(e) => set('status', e.currentTarget.value as Values['status'])}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ]}
            />
          </Field>
        ) : null}
        <Checkbox label={`Company default ${word}`} description="Pre-selected on new jobs." checked={values.isDefault} onChange={(e) => set('isDefault', e.currentTarget.checked)} disabled={values.status === 'inactive'} />
      </div>
    </Modal>
  );
}

/** BRD p18-06: the company's partners and retailers (chosen on jobs; one default each). */
export function PartnersPanel({ canManage }: { canManage: boolean }) {
  const list = usePartners();
  const [kind, setKind] = useState<Kind>('partner');
  const [editing, setEditing] = useState<CompanyPartnerItem | null>(null);
  const [adding, setAdding] = useState(false);
  const items = (list.data?.items ?? []).filter((p) => p.kind === kind);
  const word = KIND_WORDS[kind];

  const columns: TableColumn<CompanyPartnerItem>[] = [
    {
      id: 'name',
      header: 'Name',
      cell: (p) => (
        <div>
          <b>{p.name}</b>
          {p.abn ? <small className="block">{`ABN ${formatAbn(p.abn)}`}</small> : null}
        </div>
      ),
    },
    { id: 'contact', header: 'Contact', cell: (p) => [p.contactEmail, p.contactPhone].filter(Boolean).join(' • ') || '—' },
    { id: 'jobs', header: 'Jobs', cell: (p) => p.jobCount.toLocaleString('en-AU'), align: 'right' },
    {
      id: 'status',
      header: 'Status',
      cell: (p) => (
        <span className="row" style={{ gap: 6 }}>
          {p.status === 'active' ? (
            <Pill tone="g" icon={CircleCheck}>
              Active
            </Pill>
          ) : (
            <Pill tone="n" icon={Minus}>
              Inactive
            </Pill>
          )}
          {p.isDefault ? (
            <Pill tone="b" icon={Star}>
              Default
            </Pill>
          ) : null}
        </span>
      ),
    },
    ...(canManage
      ? [
          {
            id: 'edit',
            header: 'Actions',
            hideHeader: true,
            cell: (p: CompanyPartnerItem) => (
              <Button variant="link" icon={Pencil} onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                Edit
              </Button>
            ),
          } satisfies TableColumn<CompanyPartnerItem>,
        ]
      : []),
  ];

  return (
    <Panel
      title="Partners and retailers"
      description="Organisations your jobs are delivered with or for."
      actions={
        canManage ? (
          <Button icon={Plus} onClick={() => setAdding(true)}>
            {`Add ${word.one}`}
          </Button>
        ) : null
      }
    >
      <Tabs
        label="Partner type"
        value={kind}
        onChange={(id) => setKind(id as Kind)}
        items={(['partner', 'retailer'] as const).map((k) => ({ id: k, label: KIND_WORDS[k].many, count: list.data ? list.data.items.filter((p) => p.kind === k).length : undefined }))}
      >
        {list.isError ? (
          <ErrorState error={list.error} thing="partners and retailers" onRetry={() => void list.refetch()} />
        ) : (
          <Table
            caption={word.many}
            columns={columns}
            rows={items}
            getRowId={(p) => p.id}
            loading={list.isPending}
            size="small"
            empty={<EmptyState title={`No ${word.many.toLowerCase()} yet.`} compact />}
          />
        )}
      </Tabs>
      <PartnerModal open={adding || !!editing} kind={kind} partner={editing} onClose={() => (setAdding(false), setEditing(null))} />
    </Panel>
  );
}
