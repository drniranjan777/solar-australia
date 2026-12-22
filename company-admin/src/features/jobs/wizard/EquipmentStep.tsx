import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Plus, RefreshCcw, Send, Trash2 } from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  Button,
  Combobox,
  ConfirmDialog,
  ErrorState,
  Field,
  KeyValue,
  KeyValueList,
  NumberInput,
  Panel,
  Pill,
  RadioGroup,
  SkeletonText,
  StatusPill,
  Table,
  Tabs,
  Textarea,
  useToast,
  type ComboboxOption,
} from '@solara/ui';
import {
  useAddEquipment,
  useCatalogueSearch,
  useJobEquipment,
  useRemoveEquipment,
  useRuleOptions,
  useUpdateEquipment,
  useUpdateJob,
  type CompanyProductItem,
  type EquipmentLine,
} from '../api';
import { ModelRequestModal } from '../../catalogue/ModelRequestModal';
import { CATEGORY_LABELS, capacity, kw } from '../labels';
import { useWizard } from './context';
import { saveProblem } from './saveErrors';
import { StepFooter } from './StepFooter';

type Category = 'panel' | 'inverter' | 'battery';

function rating(p: CompanyProductItem): string {
  if (p.category === 'panel' && p.panelW) return `${Number(p.panelW)} W`;
  if (p.category === 'inverter' && p.nominalAcKw) return `${Number(p.nominalAcKw)} kW AC`;
  if (p.category === 'battery' && p.usableKwh) return `${Number(p.usableKwh)} kWh usable`;
  return '';
}

/** C05 Equipment (`/jobs/:jobId/edit/equipment`): catalogue picker, quantities, totals, battery questions and rule options. */
export default function EquipmentStep() {
  const wizard = useWizard();
  const job = wizard.job!;
  const navigate = useNavigate();
  const toast = useToast();
  const equipment = useJobEquipment(job.id);
  const rules = useRuleOptions(job.id);
  const search = useCatalogueSearch();
  const add = useAddEquipment(job.id);
  const update = useUpdateEquipment(job.id);
  const remove = useRemoveEquipment(job.id);
  const updateJob = useUpdateJob(job.id);
  const categories: Category[] = job.jobType === 'PVB' ? ['panel', 'inverter', 'battery'] : ['panel', 'inverter'];
  const [category, setCategory] = useState<Category>('panel');
  const [product, setProduct] = useState<{ id: string; label: string } | null>(null);
  const [quantity, setQuantity] = useState<number | null>(1);
  const [error, setError] = useState<{ message: string; stale: boolean } | null>(null);
  const [removing, setRemoving] = useState<EquipmentLine | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number | null>>({});
  // BRD p6: a model that isn't in the catalogue is requested from the platform team, never typed in.
  const canRequest = useCan('catalogue.request');
  const [requesting, setRequesting] = useState(false);
  const [lastSearch, setLastSearch] = useState<{ q: string; count: number } | null>(null);
  // The newest job version seen, so quick successive changes don't trip the optimistic lock.
  const version = useRef(job.version);
  version.current = Math.max(version.current, job.version, equipment.data?.version ?? 0);
  const reason = wizard.reasonRequired ? wizard.reason.trim() : undefined;

  const guardReason = () => {
    if (wizard.reasonRequired && !reason) {
      setError({ message: 'Enter the reason for the change at the top of the page.', stale: false });
      return false;
    }
    return true;
  };

  const fail = (e: unknown) => {
    const p = saveProblem(e);
    wizard.setSaveState('failed');
    const first = Object.values(p.fieldErrors)[0]?.[0];
    setError({ message: first ?? p.message ?? 'The change couldn’t be saved.', stale: p.stale });
  };

  const loadProducts = async (q: string): Promise<ComboboxOption[]> => {
    const page = await search(q, category);
    setLastSearch({ q: q.trim(), count: page.items.length });
    return page.items.map((p) => ({
      value: p.id,
      label: `${p.brand} ${p.model}${p.variant ? ` ${p.variant}` : ''}`,
      description: [rating(p), p.listingId ? `Listing ${p.listingId}` : null, p.selectability.selectable ? (p.selectability.state === 'pending_verification' ? 'Pending verification' : null) : p.selectability.reason].filter(Boolean).join(' • '),
      disabled: !p.selectability.selectable,
    }));
  };

  const addLine = async () => {
    if (!product || !quantity || !guardReason()) return;
    setError(null);
    wizard.setSaveState('saving');
    try {
      const res = await add.mutateAsync({ productId: product.id, quantity, expectedVersion: version.current, reason });
      version.current = res.version;
      wizard.setSaveState('saved');
      setProduct(null);
      setQuantity(1);
      toast.success(`${product.label} added.`);
    } catch (e) {
      fail(e);
    }
  };

  const saveQuantity = async (line: EquipmentLine) => {
    const q = quantities[line.id];
    if (!q || q === line.quantity || !guardReason()) return;
    setError(null);
    wizard.setSaveState('saving');
    try {
      const res = await update.mutateAsync({ lineId: line.id, quantity: q, expectedVersion: version.current, reason });
      version.current = res.version;
      wizard.setSaveState('saved');
      setQuantities(({ [line.id]: _drop, ...rest }) => rest);
    } catch (e) {
      fail(e);
    }
  };

  const refresh = async (line: EquipmentLine) => {
    if (!guardReason()) return;
    setError(null);
    try {
      const res = await update.mutateAsync({ lineId: line.id, refreshSnapshot: true, expectedVersion: version.current, reason });
      version.current = res.version;
      toast.success('Updated to the newest catalogue record.');
    } catch (e) {
      fail(e);
    }
  };

  const removeLine = async () => {
    if (!removing || !guardReason()) return;
    try {
      const res = await remove.mutateAsync({ lineId: removing.id, expectedVersion: version.current, reason });
      version.current = res.version;
      setRemoving(null);
    } catch (e) {
      setRemoving(null);
      fail(e);
    }
  };

  const saveBattery = async (patch: { aggregatedControl?: boolean | null; defaultsChanged?: boolean | null; changedSettings?: string | null }) => {
    if (!guardReason()) return;
    setError(null);
    wizard.setSaveState('saving');
    try {
      const res = await updateJob.mutateAsync({ expectedVersion: version.current, battery: patch, reason });
      version.current = res.job.version;
      wizard.setSaveState('saved');
    } catch (e) {
      fail(e);
    }
  };

  if (equipment.isError) return <ErrorState error={equipment.error} thing="equipment" onRetry={() => void equipment.refetch()} />;
  if (equipment.isPending) return <SkeletonText lines={10} />;
  const data = equipment.data;
  const hasBattery = data.lines.some((l) => l.category === 'battery');
  const r = rules.data;

  return (
    <div className="stack">
      {error ? (
        <Alert tone="r" actions={error.stale ? <Button onClick={() => void wizard.reload()}>Reload the job</Button> : undefined}>
          {error.message}
        </Alert>
      ) : null}
      <Panel title="Add equipment" description="Only products listed on the installation date can be added. Records are copied to the job as they are today.">
        <Tabs label="Equipment type" value={category} onChange={(id) => (setCategory(id as Category), setProduct(null), setLastSearch(null))} items={categories.map((c) => ({ id: c, label: CATEGORY_LABELS[c]! }))}>
          <div className="grid items-end gap-4 pt-3 md:grid-cols-[3fr_1fr_auto]">
            <Field label={`Find ${CATEGORY_LABELS[category]!.toLowerCase()}`} htmlFor="equipment-search">
              <Combobox
                key={category}
                id="equipment-search"
                value={product?.id ?? null}
                selectedOption={product ? { value: product.id, label: product.label } : null}
                onChange={(v, o) => setProduct(v && o ? { id: v, label: o.label } : null)}
                loadOptions={(q) => loadProducts(q)}
                minChars={2}
                placeholder="Brand or model"
                searchIcon
                emptyMessage="No matching products in the catalogue"
              />
            </Field>
            <Field label="Quantity" htmlFor="equipment-qty">
              <NumberInput id="equipment-qty" integer min={1} value={quantity} onChange={setQuantity} />
            </Field>
            <Button variant="primary" icon={Plus} onClick={() => void addLine()} pending={add.isPending} disabled={!product || !quantity}>
              Add
            </Button>
          </div>
          {canRequest ? (
            <div className="row mt-2 flex-wrap gap-2" aria-live="polite">
              {lastSearch && lastSearch.count === 0 && lastSearch.q ? (
                <span className="text-caption text-muted">No match for “{lastSearch.q}”. Request the model and the platform team will add it.</span>
              ) : (
                <span className="text-caption text-muted">Can’t find the model?</span>
              )}
              <Button variant="link" icon={Send} onClick={() => setRequesting(true)}>
                Request a missing model
              </Button>
            </div>
          ) : null}
        </Tabs>
      </Panel>
      <Panel title="Equipment on this job" flush>
        <Table
          caption="Equipment on this job"
          rows={data.lines}
          getRowId={(l) => l.id}
          empty={<p className="p-4 text-muted">No equipment yet. Add the panels and inverter above.</p>}
          columns={[
            {
              id: 'product',
              header: 'Product',
              cell: (l) => (
                <div className="stack gap-0.5">
                  <span className="font-semibold">
                    {l.snapshot.brand} {l.snapshot.model}
                  </span>
                  <span className="text-caption text-muted">
                    {CATEGORY_LABELS[l.category]?.replace(/s$/, '')} • {l.unitRatingLabel}
                    {l.snapshot.listingId ? ` • Listing ${l.snapshot.listingId}` : ''}
                  </span>
                </div>
              ),
            },
            {
              id: 'quantity',
              header: 'Quantity',
              cell: (l) => (
                <div className="row gap-2">
                  <NumberInput
                    aria-label={`Quantity of ${l.snapshot.model}`}
                    integer
                    min={1}
                    value={quantities[l.id] ?? l.quantity}
                    onChange={(v) => setQuantities((q) => ({ ...q, [l.id]: v }))}
                    className="w-20"
                  />
                  {quantities[l.id] && quantities[l.id] !== l.quantity ? (
                    <Button onClick={() => void saveQuantity(l)} pending={update.isPending}>
                      Save
                    </Button>
                  ) : null}
                </div>
              ),
            },
            { id: 'total', header: 'Total', cell: (l) => l.totalLabel },
            {
              id: 'status',
              header: 'Checks',
              cell: (l) =>
                l.verificationStatus === 'verified' ? (
                  <Pill tone="g">Listed</Pill>
                ) : (
                  <div className="stack items-start gap-1">
                    <StatusPill domain="equipmentVerification" value={l.verificationStatus} />
                    {l.snapshotStatus === 'stale' ? (
                      <Button variant="link" icon={RefreshCcw} onClick={() => void refresh(l)}>
                        Use the newer record
                      </Button>
                    ) : null}
                  </div>
                ),
            },
            {
              id: 'remove',
              header: 'Remove',
              hideHeader: true,
              align: 'right',
              cell: (l) => (
                <Button variant="danger" icon={Trash2} aria-label={`Remove ${l.snapshot.brand} ${l.snapshot.model}`} onClick={() => setRemoving(l)}>
                  Remove
                </Button>
              ),
            },
          ]}
        />
      </Panel>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="System totals">
          <KeyValueList>
            <KeyValue label="Solar (DC)" value={capacity(data.totals.dcKw, data.totals.panelCount) ?? 'No panels yet'} />
            <KeyValue label="Inverter (AC)" value={capacity(data.totals.acKw, data.totals.inverterCount) ?? 'No inverter yet'} />
            <KeyValue label="DC to AC ratio" value={data.totals.dcAcRatio ?? 'Not available'} />
            <KeyValue label="Panels" value={String(data.totals.panelCount)} />
            {job.jobType === 'PVB' ? <KeyValue label="Battery (usable)" value={capacity(data.totals.batteryUsableKwh, data.totals.batteryModuleCount, 'kWh') ?? 'No battery yet'} /> : null}
            {job.jobType === 'PVB' ? <KeyValue label="Battery (nominal)" value={capacity(data.totals.batteryNominalKwh, data.totals.batteryModuleCount, 'kWh') ?? 'No battery yet'} /> : null}
          </KeyValueList>
          {data.warnings.length ? (
            <ul className="stack mt-3 gap-2">
              {data.warnings.map((w) => (
                <li key={`${w.code}-${w.field ?? ''}`}>
                  <Alert tone={w.severity === 'warning' ? 'y' : 'r'}>{w.message}</Alert>
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
        <Panel title="Rules for this job" description="From the STC rule version in force on the installation date.">
          {rules.isError ? (
            <ErrorState error={rules.error} thing="rule options" onRetry={() => void rules.refetch()} />
          ) : !r ? (
            <SkeletonText lines={4} />
          ) : !r.available ? (
            <Alert tone="y">{r.message ?? 'No rule version applies to this job yet.'}</Alert>
          ) : (
            <KeyValueList>
              <KeyValue label="Rule version" value={`Version ${r.ruleVersion?.versionNo}${r.ruleVersion?.isIllustrative ? ' (illustrative values)' : ''}`} />
              {r.minPanelCount ? <KeyValue label="Minimum panels" value={`${r.minPanelCount.value}${r.minPanelCount.source === 'setting' ? ' (company setting)' : ''}`} /> : null}
              {r.maxEligibleKw ? <KeyValue label="Largest eligible system" value={kw(r.maxEligibleKw) ?? r.maxEligibleKw} /> : null}
              {r.systemClasses.length ? <KeyValue label="System classes" value={r.systemClasses.join(', ')} /> : null}
              {r.battery?.available && (r.battery.minUsableKwh || r.battery.maxUsableKwh) ? (
                <KeyValue label="Eligible battery size" value={`${r.battery.minUsableKwh ?? '0'}–${r.battery.maxUsableKwh ?? 'no limit'} kWh usable`} />
              ) : null}
            </KeyValueList>
          )}
          {r?.panelCountWarning ? (
            <Alert tone="y" className="mt-3">
              {r.panelCountWarning}
            </Alert>
          ) : null}
        </Panel>
      </div>
      {job.jobType === 'PVB' && hasBattery ? (
        <Panel title="Battery questions">
          <div className="stack">
            <RadioGroup
              name="aggregatedControl"
              label="Will the battery be part of an aggregated control (virtual power plant) arrangement?"
              variant="inline"
              value={data.battery.aggregatedControl === null ? null : String(data.battery.aggregatedControl)}
              onValueChange={(v) => void saveBattery({ aggregatedControl: v === 'true' })}
              options={[
                { value: 'true', label: 'Yes' },
                { value: 'false', label: 'No' },
              ]}
            />
            <RadioGroup
              name="defaultsChanged"
              label="Will the installer change the battery’s default settings?"
              variant="inline"
              value={data.battery.defaultsChanged === null ? null : String(data.battery.defaultsChanged)}
              onValueChange={(v) => void saveBattery({ defaultsChanged: v === 'true', ...(v === 'false' ? { changedSettings: null } : {}) })}
              options={[
                { value: 'true', label: 'Yes' },
                { value: 'false', label: 'No' },
              ]}
            />
            {data.battery.defaultsChanged ? <BatterySettings key={data.battery.changedSettings ?? ''} initial={data.battery.changedSettings ?? ''} onSave={(v) => void saveBattery({ changedSettings: v || null })} pending={updateJob.isPending} /> : null}
          </div>
        </Panel>
      ) : null}
      <StepFooter hideSave onSave={() => wizard.nextPath && void navigate(wizard.nextPath)} continueLabel="Continue" />
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => removeLine()}
        title="Remove this equipment?"
        description={removing ? `${removing.snapshot.brand} ${removing.snapshot.model} (${removing.quantity}) will be removed from the job. The change is kept in the job’s history.` : undefined}
        confirmLabel="Remove"
        confirmIcon={Trash2}
        tone="danger"
        pending={remove.isPending}
      />
      {canRequest ? (
        <ModelRequestModal open={requesting} onClose={() => setRequesting(false)} jobId={job.id} prefill={{ category, model: lastSearch?.q ?? '' }} />
      ) : null}
    </div>
  );
}

function BatterySettings({ initial, onSave, pending }: { initial: string; onSave: (v: string) => void; pending: boolean }) {
  const [value, setValue] = useState(initial);
  return (
    <div className="stack">
      <Field label="Which settings will change?" htmlFor="battery-settings">
        <Textarea id="battery-settings" value={value} maxLength={500} rows={2} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <div>
        <Button onClick={() => onSave(value.trim())} pending={pending} disabled={value.trim() === initial}>
          Save settings
        </Button>
      </div>
    </div>
  );
}
