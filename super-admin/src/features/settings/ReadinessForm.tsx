import { useState } from 'react';
import { Save, Send } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { Alert, Button, Field, Modal, Select, TextInput, Textarea, useToast } from '@solara/ui';
import { useReadinessActions, type ReadinessContentInput, type ReadinessItemDetail, type ReadinessOptions } from './api';
import { firstErrors } from './shared';

interface Props {
  options: ReadinessOptions;
  item?: ReadinessItemDetail;
  /** Pre-filled subject when opened from another screen (e.g. a terms version). */
  initial?: Partial<ReadinessContentInput>;
  onClose: () => void;
  onSaved?: (item: ReadinessItemDetail) => void;
}

function initialOf(item: ReadinessItemDetail | undefined, initial: Partial<ReadinessContentInput> | undefined): ReadinessContentInput {
  return {
    kind: item?.kind ?? initial?.kind ?? '',
    title: item?.title ?? initial?.title ?? '',
    description: item?.description ?? initial?.description ?? '',
    gate: item?.gate ?? initial?.gate ?? '',
    subjectType: item?.subjectType ?? initial?.subjectType ?? '',
    subjectId: item?.subjectId ?? initial?.subjectId ?? '',
    subjectKey: item?.subjectKey ?? initial?.subjectKey ?? '',
    subjectLabel: item?.subjectLabel ?? initial?.subjectLabel ?? '',
    documentReference: item?.documentReference ?? initial?.documentReference ?? '',
    requiredApproverRole: item?.requiredApproverRole ?? initial?.requiredApproverRole ?? '',
  };
}

/** Create or edit a release readiness item (BRD p18-03: decision, gate, subject, approver role, evidence). */
export function ReadinessForm({ options, item, initial, onClose, onSaved }: Props) {
  const toast = useToast();
  const { create, update } = useReadinessActions();
  const [value, setValue] = useState<ReadinessContentInput>(() => initialOf(item, initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;
  const set = (k: keyof ReadinessContentInput, v: string) => setValue((s) => ({ ...s, [k]: v }));

  const save = async (submit: boolean) => {
    setErrors({});
    setFormError(null);
    const local: Record<string, string> = {};
    if (!value.kind) local.kind = 'Choose what is being decided.';
    if (value.title.trim().length < 3) local.title = 'Enter a title.';
    if (!value.requiredApproverRole) local.requiredApproverRole = 'Choose who must approve.';
    if (Object.keys(local).length) return setErrors(local);
    const body: ReadinessContentInput = {
      kind: value.kind,
      title: value.title.trim(),
      description: value.description?.trim() || null,
      gate: value.gate || null,
      subjectType: value.subjectType || null,
      subjectId: value.subjectId?.trim() || null,
      subjectKey: value.subjectKey?.trim() || null,
      subjectLabel: value.subjectLabel?.trim() || null,
      documentReference: value.documentReference?.trim() || null,
      requiredApproverRole: value.requiredApproverRole,
    };
    try {
      const saved = item ? await update.mutateAsync({ id: item.id, rowVersion: item.rowVersion, ...body }) : await create.mutateAsync({ ...body, submit });
      toast.success(item ? 'Readiness item saved' : submit ? `${saved.reference} sent for approval` : `${saved.reference} saved as draft`);
      onSaved?.(saved);
      onClose();
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length) return setErrors(firstErrors(error.fieldErrors));
      setFormError(isApiError(error) ? error.message : 'Something went wrong. Try again.');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={pending}
      size="lg"
      title={item ? `Edit ${item.reference}` : 'Add readiness item'}
      description="A second person records the approval with the approver’s name, role and evidence."
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <span className="row">
            <Button icon={Save} onClick={() => void save(false)} pending={pending && !create.variables?.submit}>
              {item ? 'Save changes' : 'Save draft'}
            </Button>
            {item ? null : (
              <Button variant="primary" icon={Send} onClick={() => void save(true)} pending={pending && !!create.variables?.submit}>
                Send for approval
              </Button>
            )}
          </span>
        </>
      }
    >
      <div className="stack">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Field label="Decision" name="kind" required error={errors.kind}>
            <Select placeholder="Choose a decision" options={options.kinds} value={value.kind} onChange={(ev) => set('kind', ev.target.value)} />
          </Field>
          <Field label="Approver role" name="requiredApproverRole" required error={errors.requiredApproverRole}>
            <Select placeholder="Choose a role" options={options.approverRoles} value={value.requiredApproverRole} onChange={(ev) => set('requiredApproverRole', ev.target.value)} />
          </Field>
        </div>
        <Field label="Title" name="title" required error={errors.title}>
          <TextInput value={value.title} maxLength={200} onChange={(ev) => set('title', ev.target.value)} />
        </Field>
        <Field label="Description" name="description" optional error={errors.description}>
          <Textarea rows={3} value={value.description ?? ''} onChange={(ev) => set('description', ev.target.value)} />
        </Field>
        <div className="grid" style={{ ['--cols' as string]: 2 }}>
          <Field label="Unlocks" name="gate" optional hint="The production feature this approval allows." error={errors.gate}>
            <Select
              placeholder="No gate"
              options={options.gates.map((g) => ({ value: g.value, label: g.enforced ? `${g.label} (enforced)` : g.label }))}
              value={value.gate ?? ''}
              onChange={(ev) => set('gate', ev.target.value)}
            />
          </Field>
          <Field label="Document reference" name="documentReference" optional error={errors.documentReference}>
            <TextInput value={value.documentReference ?? ''} onChange={(ev) => set('documentReference', ev.target.value)} />
          </Field>
          <Field label="Subject type" name="subjectType" optional error={errors.subjectType}>
            <Select placeholder="No subject" options={options.subjectTypes} value={value.subjectType ?? ''} onChange={(ev) => set('subjectType', ev.target.value)} />
          </Field>
          <Field label="Subject" name="subjectLabel" optional hint="What exactly is approved, e.g. “Terms of use v2”." error={errors.subjectLabel}>
            <TextInput value={value.subjectLabel ?? ''} onChange={(ev) => set('subjectLabel', ev.target.value)} />
          </Field>
        </div>
        {value.subjectId || value.subjectKey ? (
          <small className="muted">
            Linked record {value.subjectId ? <code>{value.subjectId}</code> : null}
            {value.subjectKey ? (
              <>
                {' '}
                • fingerprint <code>{value.subjectKey.slice(0, 12)}…</code>
              </>
            ) : null}
          </small>
        ) : null}
      </div>
    </Modal>
  );
}
