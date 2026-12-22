import { useState } from 'react';
import { CheckCircle2, Plus, Save, Trash2, XCircle } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { isStepUpCancelled, useStepUp } from '@solara/web-auth';
import { Alert, Button, Checkbox, ConfirmDialog, DateInput, EmptyState, ErrorState, Field, Modal, Panel, Pill, Table, TextInput, Textarea, formatDate, useToast, type TableColumn } from '@solara/ui';
import { useLicenceActions, useLicences, type LicenceInput, type ProductDataLicenceView } from './api';
import { LICENCE_STATUS } from './labels';

const EMPTY: LicenceInput = {
  sourceName: '',
  licensor: '',
  holder: '',
  licenceReference: '',
  scope: '',
  usageRights: false,
  updateRights: false,
  startsOn: '',
  expiresOn: '',
  evidenceReference: '',
  notes: '',
};

function LicenceModal({ licence, onClose }: { licence: ProductDataLicenceView | 'new'; onClose: () => void }) {
  const toast = useToast();
  const { create, update } = useLicenceActions();
  const editing = licence === 'new' ? null : licence;
  const [value, setValue] = useState<LicenceInput>(() =>
    editing
      ? {
          sourceName: editing.sourceName,
          licensor: editing.licensor,
          holder: editing.holder,
          licenceReference: editing.licenceReference,
          scope: editing.scope,
          usageRights: editing.usageRights,
          updateRights: editing.updateRights,
          startsOn: editing.startsOn,
          expiresOn: editing.expiresOn ?? '',
          evidenceReference: editing.evidenceReference,
          notes: editing.notes ?? '',
        }
      : EMPTY,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;
  const set = <K extends keyof LicenceInput>(k: K, v: LicenceInput[K]) => setValue((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    setErrors({});
    setFormError(null);
    const body: LicenceInput = { ...value, expiresOn: value.expiresOn || null, notes: value.notes?.trim() || null };
    try {
      if (editing) await update.mutateAsync({ id: editing.id, rowVersion: editing.rowVersion, ...body });
      else await create.mutateAsync(body);
      toast.success(editing ? 'Licence updated' : 'Licence recorded');
      onClose();
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length) {
        setErrors(Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0] ?? ''])));
        return;
      }
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  const text = (k: 'sourceName' | 'licensor' | 'holder' | 'licenceReference' | 'scope' | 'evidenceReference', label: string, hint?: string) => (
    <Field label={label} name={k} required error={errors[k]} hint={hint}>
      <TextInput value={value[k]} onChange={(ev) => set(k, ev.target.value)} />
    </Field>
  );

  return (
    <Modal
      open
      onClose={onClose}
      busy={pending}
      size="lg"
      title={editing ? 'Edit product data licence' : 'Record product data licence'}
      description="Real product listings can only be selected while an active licence with usage rights covers today."
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" icon={Save} onClick={() => void submit()} pending={pending} pendingLabel="Saving…">
            {editing ? 'Save licence' : 'Record licence'}
          </Button>
        </>
      }
    >
      <div className="stack">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          {text('sourceName', 'Data source')}
          {text('licensor', 'Licensor')}
          {text('holder', 'Licence holder')}
          {text('licenceReference', 'Licence reference')}
          <Field label="Starts" name="startsOn" required error={errors.startsOn}>
            <DateInput value={value.startsOn} onChange={(v) => set('startsOn', v)} />
          </Field>
          <Field label="Expires" name="expiresOn" optional error={errors.expiresOn}>
            <DateInput value={value.expiresOn ?? ''} onChange={(v) => set('expiresOn', v)} />
          </Field>
        </div>
        {text('scope', 'Scope', 'What the licence covers, e.g. approved PV modules, inverters and batteries.')}
        {text('evidenceReference', 'Evidence reference', 'Where the signed licence is kept.')}
        <Checkbox label="Usage rights (show listings to companies)" checked={value.usageRights} onChange={(ev) => set('usageRights', ev.target.checked)} />
        <Checkbox label="Update rights (import updates from the source)" checked={value.updateRights} onChange={(ev) => set('updateRights', ev.target.checked)} />
        <Field label="Notes" name="notes" optional error={errors.notes}>
          <Textarea rows={2} value={value.notes ?? ''} onChange={(ev) => set('notes', ev.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** UI-12-A "Approved equipment data": the product data licence register (BRD p13). */
export function LicencesPanel({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const stepUp = useStepUp();
  const licences = useLicences();
  const { activate, revoke, remove } = useLicenceActions();
  const [editing, setEditing] = useState<ProductDataLicenceView | 'new' | null>(null);
  const [revoking, setRevoking] = useState<ProductDataLicenceView | null>(null);
  const [deleting, setDeleting] = useState<ProductDataLicenceView | null>(null);

  const doActivate = async (l: ProductDataLicenceView) => {
    try {
      await stepUp(() => activate.mutateAsync({ id: l.id, rowVersion: l.rowVersion }));
      toast.success('Licence activated');
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      toast.error(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  const columns: TableColumn<ProductDataLicenceView>[] = [
    {
      id: 'source',
      header: 'Licence',
      cell: (l) => (
        <div>
          <b>{l.sourceName}</b>
          <br />
          <small className="muted">
            {l.licensor} • {l.licenceReference}
          </small>
        </div>
      ),
    },
    { id: 'period', header: 'Period', cell: (l) => `${formatDate(l.startsOn)} – ${l.expiresOn ? formatDate(l.expiresOn) : 'No end date'}` },
    { id: 'rights', header: 'Rights', cell: (l) => [l.usageRights ? 'Usage' : null, l.updateRights ? 'Updates' : null].filter(Boolean).join(', ') || 'None' },
    {
      id: 'status',
      header: 'Status',
      cell: (l) => {
        const s = LICENCE_STATUS[l.status] ?? { tone: 'n' as const, label: l.status };
        return (
          <Pill tone={l.status === 'active' && !l.inForce ? 'y' : s.tone} icon={l.status === 'active' ? CheckCircle2 : l.status === 'revoked' ? XCircle : undefined}>
            {l.status === 'active' && !l.inForce ? 'Active, not in force today' : s.label}
          </Pill>
        );
      },
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (l) =>
        canManage ? (
          <span className="row">
            {l.status === 'pending' ? (
              <>
                <Button variant="link" onClick={() => setEditing(l)}>
                  Edit
                </Button>
                <Button variant="link" icon={CheckCircle2} onClick={() => void doActivate(l)} pending={activate.isPending}>
                  Activate
                </Button>
                <Button variant="link" icon={Trash2} onClick={() => setDeleting(l)} aria-label={`Delete ${l.sourceName}`}>
                  Delete
                </Button>
              </>
            ) : l.status === 'active' ? (
              <Button variant="link" icon={XCircle} onClick={() => setRevoking(l)}>
                Revoke
              </Button>
            ) : null}
          </span>
        ) : null,
    },
  ];

  return (
    <Panel
      title="Product data licence"
      description="Activation needs step-up. Without an active licence, catalogue listings stay sample data."
      flush
      actions={
        canManage ? (
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Record licence
          </Button>
        ) : null
      }
    >
      {licences.isError ? (
        <ErrorState error={licences.error} thing="licences" onRetry={() => void licences.refetch()} />
      ) : (
        <Table caption="Product data licences" columns={columns} rows={licences.data?.items ?? []} getRowId={(l) => l.id} loading={licences.isPending} empty={<EmptyState title="No licence recorded." compact />} />
      )}
      {editing ? <LicenceModal licence={editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title="Revoke this licence?"
        description="Real product listings stop being selectable straight away."
        confirmLabel="Revoke licence"
        tone="danger"
        requireReason
        reasonMinLength={5}
        pending={revoke.isPending}
        onConfirm={async (reason) => {
          const l = revoking!;
          await stepUp(() => revoke.mutateAsync({ id: l.id, rowVersion: l.rowVersion, reason: reason! }));
          toast.success('Licence revoked');
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this pending licence?"
        description="Only licences that were never activated can be deleted."
        confirmLabel="Delete"
        tone="danger"
        pending={remove.isPending}
        onConfirm={async () => {
          const l = deleting!;
          await remove.mutateAsync({ id: l.id, rowVersion: l.rowVersion });
          toast.success('Licence deleted');
        }}
      />
    </Panel>
  );
}
