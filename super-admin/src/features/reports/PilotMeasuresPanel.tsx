import { useEffect, useState } from 'react';
import { CircleCheck, Plus } from 'lucide-react';
import { isApiError } from '@solara/api-client';
import { useCan, useMe } from '@solara/api-client/react';
import { isStepUpCancelled } from '@solara/web-auth';
import {
  Alert,
  Button,
  ConfirmDialog,
  DateInput,
  ErrorState,
  Field,
  Modal,
  NumberInput,
  Panel,
  Pill,
  Select,
  Table,
  TextInput,
  Textarea,
  formatDate,
  formatDecimal,
  todayIso,
  useToast,
  type TableColumn,
} from '@solara/ui';
import { PILOT_UNITS, PILOT_UNIT_LABELS, useBaselineActions, usePilotBaselines, usePilotMeasures, type PilotBaseline, type PilotMeasureRow } from './api';

/** BRD p2 pilot measures (codes mirror PILOT_MEASURES in the schema). */
export const PILOT_MEASURES = [
  { value: 'first_pass_approval_rate', label: 'First-pass approval rate', unit: 'percent' },
  { value: 'incomplete_serial_sets_per_job', label: 'Incomplete serial sets per job', unit: 'per_job' },
  { value: 'returns_by_reason', label: 'Returns by reason', unit: 'count' },
  { value: 'median_assignment_to_export_hours', label: 'Median assignment to export (hours)', unit: 'hours' },
  { value: 'upload_retries', label: 'Upload retries', unit: 'count' },
  { value: 'paid_units', label: 'Paid units', unit: 'units' },
  { value: 'duplicate_charges', label: 'Duplicate charges', unit: 'count' },
] as const;

export interface BaselineDraft {
  measure: string;
  dimension: string;
  periodStart: string | null;
  periodEnd: string | null;
  value: number | null;
  unit: string;
  sampleSize: number | null;
  source: string;
  note: string;
}

export function validateBaseline(d: BaselineDraft, today: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!d.measure) errors.measure = 'Choose a measure.';
  if (d.measure === 'returns_by_reason' && !d.dimension.trim()) errors.dimension = 'Enter the return reason this baseline counts.';
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!d.periodStart) errors.periodStart = 'Enter the start date.';
  else if (!iso.test(d.periodStart)) errors.periodStart = 'Enter a date as DD/MM/YYYY.';
  if (!d.periodEnd) errors.periodEnd = 'Enter the end date.';
  else if (!iso.test(d.periodEnd)) errors.periodEnd = 'Enter a date as DD/MM/YYYY.';
  else if (d.periodStart && d.periodEnd < d.periodStart) errors.periodEnd = 'The end date must be on or after the start date.';
  else if (d.periodEnd > today) errors.periodEnd = 'A baseline period must have ended.';
  if (d.value === null || Number.isNaN(d.value)) errors.value = 'Enter the baseline value.';
  else if (d.value < 0) errors.value = 'Enter zero or more.';
  if (!d.unit) errors.unit = 'Choose a unit.';
  if (d.sampleSize !== null && (Number.isNaN(d.sampleSize) || d.sampleSize < 0 || !Number.isInteger(d.sampleSize))) errors.sampleSize = 'Enter a whole number.';
  if (d.source.trim().length < 3) errors.source = 'Describe where the figure comes from.';
  return errors;
}

/** "Pilot measures": approved baseline beside the value for the range; record and approve baselines. */
export function PilotMeasuresPanel({ from, to, companyId }: { from?: string; to?: string; companyId?: string }) {
  const me = useMe();
  const timeZone = me?.timezone ?? 'Australia/Melbourne';
  const toast = useToast();
  const canRecord = useCan('platform.readiness.manage');
  const canApprove = useCan('platform.readiness.approve');
  const measures = usePilotMeasures({ from, to, companyId });
  const proposed = usePilotBaselines('proposed');
  const { approve, reject } = useBaselineActions();
  const [recording, setRecording] = useState(false);
  const [deciding, setDeciding] = useState<{ baseline: PilotBaseline; action: 'approve' | 'reject' } | null>(null);

  const columns: TableColumn<PilotMeasureRow>[] = [
    { id: 'measure', header: 'Measure', cell: (r) => <b>{r.label}</b> },
    {
      id: 'baseline',
      header: 'Approved baseline',
      cell: (r) =>
        r.baseline ? (
          <div>
            {formatValue(r.baseline.value, r.baseline.unit)}
            <small className="block">
              {formatDate(r.baseline.periodStart)} – {formatDate(r.baseline.periodEnd)}
              {r.baseline.companyName ? ` • ${r.baseline.companyName}` : ''}
            </small>
          </div>
        ) : (
          <Pill tone="y">No baseline</Pill>
        ),
    },
    {
      id: 'current',
      header: 'This period',
      cell: (r) => (
        <div>
          {r.current === null ? 'Not available here' : formatValue(String(r.current), r.unit)}
          <small className="block">{r.currentSource}</small>
        </div>
      ),
    },
    { id: 'proposed', header: 'Awaiting approval', align: 'right', cell: (r) => (r.proposedCount ? <Pill tone="y">{r.proposedCount}</Pill> : '—') },
  ];

  const decide = async (note?: string) => {
    if (!deciding) return;
    const { baseline, action } = deciding;
    try {
      if (action === 'approve') await approve.mutateAsync({ id: baseline.id, rowVersion: baseline.rowVersion, note: note || undefined });
      else await reject.mutateAsync({ id: baseline.id, rowVersion: baseline.rowVersion, note: note ?? '' });
      toast.success(action === 'approve' ? 'Baseline approved' : 'Baseline rejected');
      setDeciding(null);
    } catch (error) {
      if (isStepUpCancelled(error)) return;
      toast.error(isApiError(error, 'SELF_APPROVAL_NOT_ALLOWED') ? 'A different person must decide a baseline you recorded.' : isApiError(error) ? error.message : 'The decision could not be saved.');
    }
  };

  const pending = proposed.data?.items ?? [];

  return (
    <Panel
      title="Pilot measures"
      description="Approved baselines for the pilot measures beside the figure for this period. Operational measures come from company reports."
      actions={
        canRecord ? (
          <Button icon={Plus} onClick={() => setRecording(true)}>
            Record baseline
          </Button>
        ) : null
      }
      flush
    >
      {measures.isError ? (
        <ErrorState error={measures.error} title="Pilot measures unavailable" onRetry={() => void measures.refetch()} retrying={measures.isFetching} />
      ) : (
        <Table caption="Pilot measures" columns={columns} rows={measures.data?.items ?? []} getRowId={(r) => r.measure} loading={measures.isPending} skeletonRows={4} />
      )}
      {pending.length ? (
        <div className="grid gap-2 border-t p-5">
          <b>Baselines awaiting approval</b>
          <ul className="grid gap-2">
            {pending.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {b.measureLabel}
                  {b.dimension ? ` (${b.dimension})` : ''}: {formatValue(b.value, b.unit)} • {formatDate(b.periodStart)} – {formatDate(b.periodEnd)} • recorded by {b.recordedBy.name}
                  <small className="block">{b.source}</small>
                </span>
                {canApprove && b.recordedBy.id !== me?.user.id ? (
                  <span className="flex gap-2">
                    <Button variant="primary" icon={CircleCheck} onClick={() => setDeciding({ baseline: b, action: 'approve' })}>
                      Approve
                    </Button>
                    <Button variant="danger" onClick={() => setDeciding({ baseline: b, action: 'reject' })}>
                      Reject
                    </Button>
                  </span>
                ) : (
                  <Pill tone="y">Awaiting another approver</Pill>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {canRecord ? <RecordBaselineModal open={recording} timeZone={timeZone} onClose={() => setRecording(false)} /> : null}
      <ConfirmDialog
        open={!!deciding}
        onClose={() => setDeciding(null)}
        title={deciding?.action === 'approve' ? `Approve the ${deciding.baseline.measureLabel.toLowerCase()} baseline?` : 'Reject this baseline?'}
        description={deciding?.action === 'approve' ? 'It replaces the current approved baseline for this measure. You will confirm with your authenticator code.' : undefined}
        confirmLabel={deciding?.action === 'approve' ? 'Approve' : 'Reject'}
        tone={deciding?.action === 'reject' ? 'danger' : 'default'}
        requireReason={deciding?.action === 'reject'}
        reasonLabel="Reason"
        reasonMinLength={3}
        reasonMaxLength={500}
        pending={approve.isPending || reject.isPending}
        closeOnConfirm={false}
        onConfirm={(note) => decide(note)}
      />
    </Panel>
  );
}

function formatValue(value: string, unit: string): string {
  const n = Number(value);
  const text = formatDecimal(n, { maxDecimals: 2 });
  if (unit === 'percent') return `${text}%`;
  if (unit === 'hours') return `${text} h`;
  if (unit === 'per_job') return `${text} per job`;
  return text;
}

function RecordBaselineModal({ open, timeZone, onClose }: { open: boolean; timeZone: string; onClose: () => void }) {
  const toast = useToast();
  const { record } = useBaselineActions();
  const today = todayIso(timeZone);
  const blank = (): BaselineDraft => ({ measure: '', dimension: '', periodStart: null, periodEnd: null, value: null, unit: '', sampleSize: null, source: '', note: '' });
  const [d, setD] = useState<BaselineDraft>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setD(blank());
      setErrors({});
      setFormError(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof BaselineDraft>(key: K, value: BaselineDraft[K]) => setD((x) => ({ ...x, [key]: value }));

  const submit = async () => {
    const found = validateBaseline(d, today);
    setErrors(found);
    if (Object.keys(found).length) return;
    try {
      await record.mutateAsync({
        measure: d.measure,
        dimension: d.dimension.trim() || undefined,
        periodStart: d.periodStart!,
        periodEnd: d.periodEnd!,
        value: d.value!,
        unit: d.unit,
        sampleSize: d.sampleSize ?? undefined,
        source: d.source.trim(),
        note: d.note.trim() || undefined,
      });
      toast.success('Baseline recorded. A different person must approve it.');
      onClose();
    } catch (error) {
      if (isApiError(error)) {
        const fields = Object.fromEntries(Object.entries(error.fieldErrors).map(([k, v]) => [k, v[0]]));
        setErrors(fields);
        setFormError(Object.keys(fields).length ? null : error.message);
      } else setFormError('The baseline could not be saved. Try again.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record pilot baseline"
      description="Platform-wide baseline for a pilot measure over a period that has ended."
      busy={record.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={record.isPending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} pending={record.isPending}>
            Record baseline
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {formError ? <Alert tone="r">{formError}</Alert> : null}
        <Field label="Measure" error={errors.measure} required>
          <Select
            value={d.measure}
            placeholder="Choose a measure"
            options={PILOT_MEASURES.map((m) => ({ value: m.value, label: m.label }))}
            onChange={(e) => {
              const m = PILOT_MEASURES.find((x) => x.value === e.target.value);
              setD((x) => ({ ...x, measure: e.target.value, unit: m?.unit ?? x.unit }));
            }}
          />
        </Field>
        {d.measure === 'returns_by_reason' ? (
          <Field label="Return reason" error={errors.dimension} required>
            <TextInput value={d.dimension} onChange={(e) => set('dimension', e.target.value)} maxLength={80} />
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Period start" error={errors.periodStart} required>
            <DateInput value={d.periodStart} onChange={(v) => set('periodStart', v || null)} max={today} />
          </Field>
          <Field label="Period end" error={errors.periodEnd} required>
            <DateInput value={d.periodEnd} onChange={(v) => set('periodEnd', v || null)} max={today} />
          </Field>
          <Field label="Value" error={errors.value} required>
            <NumberInput value={d.value} onChange={(v) => set('value', v)} min={0} />
          </Field>
          <Field label="Unit" error={errors.unit} required>
            <Select value={d.unit} placeholder="Choose a unit" options={PILOT_UNITS.map((u) => ({ value: u, label: PILOT_UNIT_LABELS[u] }))} onChange={(e) => set('unit', e.target.value)} />
          </Field>
          <Field label="Sample size" error={errors.sampleSize} optional>
            <NumberInput value={d.sampleSize} onChange={(v) => set('sampleSize', v)} integer min={0} />
          </Field>
        </div>
        <Field label="Source" error={errors.source} required hint="Where the figure comes from, e.g. the S19 export for the first pilot month.">
          <TextInput value={d.source} onChange={(e) => set('source', e.target.value)} maxLength={500} />
        </Field>
        <Field label="Note" optional>
          <Textarea value={d.note} onChange={(e) => set('note', e.target.value)} maxLength={500} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}

