import { useState } from "react";
import { useParams } from "react-router";
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Clock3,
  GitCompare,
  History,
  Info,
  Pencil,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";
import { isApiError } from "@solara/api-client";
import { useMe } from "@solara/api-client/react";
import { isStepUpCancelled } from "@solara/web-auth";
import {
  Alert,
  Button,
  ButtonLink,
  ErrorState,
  Field,
  formatAud,
  formatDate,
  formatLongDate,
  KeyValue,
  KeyValueList,
  Modal,
  MoneyInput,
  NumberInput,
  Panel,
  Pill,
  SkeletonText,
  Table,
  Textarea,
  TextInput,
  useToast,
  type TableColumn,
} from "@solara/ui";
import { useRouteExists } from "../jobs/workspace/useRouteExists";
import {
  useEstimateComparison,
  useJobEstimate,
  useReconciliation,
  useRecalculateEstimate,
  useUpdateExternalValues,
  type EstimateSnapshotView,
  type JobEstimateResponse,
} from "./api";
import { BASIS_LABELS, rateText, rulesText } from "./labels";

interface QuantityRow {
  id: string;
  label: string;
  quantity: number | null;
  unavailable: boolean;
  rateCents: number | null;
  valueCents: number | null;
  ruleLabel: string | null;
  total?: boolean;
}

/**
 * C20 Indicative STC estimate (company-admin-2; BRD p11; T09): three separate figures (certificate
 * quantity, optional external value, platform service fee), the basis of the snapshot, staleness after a
 * material change, comparison with earlier snapshots, and manual reconciliation with second review.
 */
export default function EstimatePage() {
  const { jobId = "" } = useParams();
  const estimate = useJobEstimate(jobId);
  if (estimate.isError)
    return (
      <ErrorState
        error={estimate.error}
        thing="estimate"
        onRetry={() => void estimate.refetch()}
        retrying={estimate.isFetching}
      />
    );
  if (estimate.isPending) return <SkeletonText lines={10} />;
  return <EstimateView jobId={jobId} data={estimate.data} />;
}

function EstimateView({
  jobId,
  data,
}: {
  jobId: string;
  data: JobEstimateResponse;
}) {
  const me = useMe();
  const toast = useToast();
  const exists = useRouteExists();
  const recalc = useRecalculateEstimate(jobId);
  const [editing, setEditing] = useState(false);
  const [comparing, setComparing] = useState<{
    snapshotId: string;
    against?: string;
  } | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const cur = data.current;
  const pvb = data.job.jobType === "PVB";
  const unavailable = cur?.status === "unavailable";
  const installDate = data.job.installationDate
    ? formatLongDate(data.job.installationDate)
    : "the installation date";
  const logPath = `/jobs/${jobId}/activity?eventType=estimates`;
  const reportPath = `/jobs/${jobId}/report`;

  const runRecalc = async () => {
    try {
      const res = await recalc.mutateAsync({});
      if (res.current?.status === "unavailable")
        toast.warning("Estimate unavailable. No verified rule applies.");
      else toast.success(`Snapshot v${res.current?.snapshotNo} calculated.`);
      if (res.current?.previousEstimateId)
        setComparing({ snapshotId: res.current.id });
    } catch (e) {
      toast.error(
        isApiError(e)
          ? e.message
          : "The estimate couldn’t be calculated. Try again.",
      );
    }
  };

  const byComponent = (c: "pv" | "battery") =>
    data.components.find((x) => x.component === c);
  const rows: QuantityRow[] = (
    ["pv", ...(pvb ? ["battery"] : [])] as Array<"pv" | "battery">
  ).map((c) => {
    const comp = byComponent(c);
    return {
      id: c,
      label: c === "pv" ? "Solar PV" : "Battery",
      quantity: unavailable
        ? null
        : (comp?.quantity ??
          (c === "pv" ? (cur?.pvStcs ?? null) : (cur?.batteryStcs ?? null))),
      unavailable: unavailable || comp?.status === "unavailable",
      rateCents: cur?.referenceRateCents ?? null,
      valueCents: comp?.externalValueCents ?? null,
      ruleLabel: comp?.ruleLabel ?? null,
    };
  });
  rows.push({
    id: "total",
    label: "Total",
    quantity: cur?.totalStcs ?? null,
    unavailable,
    rateCents: null,
    valueCents: cur?.externalValueCents ?? null,
    ruleLabel: null,
    total: true,
  });

  const columns: TableColumn<QuantityRow>[] = [
    {
      id: "source",
      header: "Source",
      cell: (r) => (
        <span className="stack gap-0">
          {r.total ? <b>{r.label}</b> : r.label}
          {r.ruleLabel ? (
            <span className="text-caption text-muted">{r.ruleLabel}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: "quantity",
      header: "Quantity",
      align: "right",
      cell: (r) =>
        r.unavailable ? (
          <span className="text-danger">Estimate unavailable</span>
        ) : (
          <span className="num">{r.quantity ?? "—"}</span>
        ),
    },
    {
      id: "rate",
      header: "Reference rate",
      align: "right",
      cell: (r) =>
        r.total || r.rateCents === null ? "—" : formatAud(r.rateCents),
    },
    {
      id: "value",
      header: "External value",
      align: "right",
      cell: (r) => (r.valueCents === null ? "—" : formatAud(r.valueCents)),
    },
  ];

  const recalcButton = data.actions.canRecalculate ? (
    <Button
      variant={cur?.status === "invalidated" || !cur ? "primary" : "secondary"}
      icon={cur ? RefreshCcw : Calculator}
      onClick={() => void runRecalc()}
      pending={recalc.isPending}
      pendingLabel="Calculating…"
    >
      {cur ? "Recalculate" : "Calculate estimate"}
    </Button>
  ) : null;

  const earlier = data.history.filter(
    (h) => h.id !== cur?.id && h.status !== "pending_review",
  );

  return (
    <div className="stack gap-4">
      <div className="between flex-wrap gap-2">
        <h2 className="text-lg font-bold">Indicative STC estimate</h2>
        <span className="row flex-wrap gap-2">
          {exists(logPath) ? (
            <ButtonLink to={logPath} icon={History}>
              Calculation log
            </ButtonLink>
          ) : null}
          {data.actions.canReconcile && cur ? (
            <Button icon={ShieldCheck} onClick={() => setReconciling(true)}>
              Manual reconciliation
            </Button>
          ) : null}
          {cur?.status !== "invalidated" ? recalcButton : null}
        </span>
      </div>

      <BasisAlert
        data={data}
        installDate={installDate}
        recalcButton={recalcButton}
      />

      {data.missingInputs.length ? (
        <Alert tone="y" title="Job details needed">
          Add {data.missingInputs.map((m) => m.label.toLowerCase()).join(", ")}{" "}
          to the job before calculating the estimate.
        </Alert>
      ) : null}

      {data.pendingReconciliation ? (
        <PendingReconciliation
          jobId={jobId}
          data={data}
          snapshot={data.pendingReconciliation}
        />
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="stack gap-4">
          <Panel title="Certificate quantity" flush>
            <Table
              caption="Certificate quantity"
              columns={columns}
              rows={cur ? rows : []}
              getRowId={(r) => r.id}
              empty="No estimate yet."
            />
          </Panel>
          {cur ? (
            <Panel
              title="External proposal example"
              actions={
                data.actions.canEditExternalValues ? (
                  <Button
                    variant="link"
                    icon={Pencil}
                    onClick={() => setEditing(true)}
                  >
                    Edit values
                  </Button>
                ) : null
              }
            >
              {cur.installationPriceInclGstCents !== null ? (
                <KeyValueList>
                  <KeyValue
                    label="Installation price incl. GST"
                    value={formatAud(cur.installationPriceInclGstCents)}
                  />
                  <KeyValue
                    label="Less illustrative value"
                    value={
                      cur.externalValueCents === null
                        ? "—"
                        : formatAud(-cur.externalValueCents)
                    }
                  />
                  <KeyValue
                    label="Customer balance"
                    value={
                      cur.customerBalanceCents === null
                        ? "—"
                        : formatAud(cur.customerBalanceCents)
                    }
                  />
                </KeyValueList>
              ) : (
                <p className="text-muted">
                  No installation price entered. These figures never change the
                  certificate quantity or the platform fee.
                </p>
              )}
              {cur.referenceSource ? (
                <p className="mt-2 text-caption text-muted">
                  Reference rate source: {cur.referenceSource}
                </p>
              ) : null}
            </Panel>
          ) : null}
        </div>
        <div className="stack gap-4">
          <Panel dark eyebrow="Platform service fee">
            <KeyValueList>
              <KeyValue
                label="Billable units"
                value={data.fee.billableUnits ?? "—"}
              />
              <KeyValue
                label={data.fee.planName ? `${data.fee.planName} plan` : "Plan"}
                value={
                  data.fee.planName
                    ? rateText(data.fee, data.job.jobType)
                    : "No active plan"
                }
              />
            </KeyValueList>
            <p className="big">
              {data.fee.available && data.fee.amountCents !== null
                ? formatAud(data.fee.amountCents)
                : "—"}
            </p>
            <p className="text-caption">
              {data.fee.available
                ? "Before any separate tax."
                : (data.fee.unavailableReason ?? "Fee unavailable.")}
            </p>
            {exists(reportPath) ? (
              <ButtonLink
                to={reportPath}
                variant="sun"
                icon={ArrowRight}
                className="mt-2"
              >
                View export
              </ButtonLink>
            ) : null}
          </Panel>
          <Panel title="Estimate history">
            {cur ? (
              <KeyValueList>
                <KeyValue
                  label="Date"
                  value={formatDate(cur.calculatedAt, {
                    timeZone: me.timezone,
                  })}
                />
                <KeyValue label="Basis" value={BASIS_LABELS[cur.basis]} />
                <KeyValue
                  label="Calculation"
                  value={`Snapshot v${cur.snapshotNo}`}
                />
                <KeyValue
                  label="Rules"
                  value={rulesText(cur.pvRuleLabel, cur.batteryRuleLabel)}
                />
                {cur.calculatedByName ? (
                  <KeyValue label="By" value={cur.calculatedByName} />
                ) : null}
              </KeyValueList>
            ) : (
              <p className="text-muted">No snapshots yet.</p>
            )}
            {earlier.length ? (
              <ul className="stack mt-3 gap-2" aria-label="Earlier snapshots">
                {earlier.map((h) => (
                  <li key={h.id} className="between flex-wrap gap-2">
                    <span>
                      Snapshot v{h.snapshotNo} •{" "}
                      {formatDate(h.calculatedAt, { timeZone: me.timezone })} •{" "}
                      {h.totalStcs === null
                        ? "Unavailable"
                        : `${h.totalStcs} STCs`}
                    </span>
                    <span className="row gap-2">
                      <SnapshotPill status={h.status} />
                      {cur && h.totalStcs !== null ? (
                        <Button
                          variant="link"
                          icon={GitCompare}
                          onClick={() =>
                            setComparing({ snapshotId: cur.id, against: h.id })
                          }
                          aria-label={`Compare snapshot v${cur.snapshotNo} with v${h.snapshotNo}`}
                        >
                          Compare
                        </Button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </div>
      </div>
      {editing && cur ? (
        <ExternalValuesModal
          jobId={jobId}
          snapshot={cur}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {comparing ? (
        <CompareModal
          jobId={jobId}
          {...comparing}
          onClose={() => setComparing(null)}
        />
      ) : null}
      {reconciling ? (
        <ReconcileModal
          jobId={jobId}
          pvb={pvb}
          onClose={() => setReconciling(false)}
        />
      ) : null}
    </div>
  );
}

function SnapshotPill({ status }: { status: EstimateSnapshotView["status"] }) {
  if (status === "superseded") return <Pill tone="n">Superseded</Pill>;
  if (status === "rejected") return <Pill tone="r">Rejected</Pill>;
  if (status === "unavailable") return <Pill tone="r">Unavailable</Pill>;
  if (status === "invalidated")
    return (
      <Pill tone="y" icon={Clock3}>
        Out of date
      </Pill>
    );
  if (status === "pending_review")
    return (
      <Pill tone="y" icon={Clock3}>
        Pending review
      </Pill>
    );
  return <Pill tone="g">Current</Pill>;
}

function BasisAlert({
  data,
  installDate,
  recalcButton,
}: {
  data: JobEstimateResponse;
  installDate: string;
  recalcButton: React.ReactNode;
}) {
  const cur = data.current;
  if (!cur) {
    return (
      <Alert tone="b" icon={Info} title="No estimate yet">
        Calculate the estimate from the published rules for {installDate}. This
        is not a certificate entitlement.
      </Alert>
    );
  }
  if (cur.status === "invalidated") {
    return (
      <Alert
        tone="y"
        icon={Clock3}
        title="Estimate out of date"
        actions={recalcButton}
      >
        {data.invalidation?.reason ?? "The job changed after this estimate"}
        {data.invalidation?.changedAt
          ? ` on ${formatDate(data.invalidation.changedAt, { year: false })}`
          : ""}
        . Recalculate to compare with snapshot v{cur.snapshotNo}.
      </Alert>
    );
  }
  if (cur.status === "unavailable") {
    const failed = data.components
      .filter((c) => c.status === "unavailable")
      .map((c) => c.label.toLowerCase());
    return (
      <Alert tone="r" icon={AlertTriangle} title="Estimate unavailable">
        No verified rule applies to{" "}
        {failed.length ? failed.join(" and ") : "this job"} on {installDate}.
        Charging is blocked until a verified rule is published.
        {cur.unavailableReason ? (
          <span className="mt-1 block text-caption">
            {cur.unavailableReason}
          </span>
        ) : null}
      </Alert>
    );
  }
  if (cur.basis === "example_only") {
    return (
      <Alert tone="y" icon={AlertTriangle} title="Discussion example">
        The quantities below illustrate the commercial workflow. Verify
        entitlement against the applicable rule version before billing. Job
        approval stays blocked until a verified rule is published or a manual
        reconciliation is approved.
      </Alert>
    );
  }
  if (cur.basis === "manual_reconciliation") {
    return (
      <Alert tone="b" icon={Info} title="Manual reconciliation">
        Verified quantities from {cur.reconciliationSource}, approved by{" "}
        {cur.secondReviewerName ?? "a second reviewer"}. This is not a
        certificate entitlement.
      </Alert>
    );
  }
  const labels = [cur.pvRuleLabel, cur.batteryRuleLabel]
    .filter(Boolean)
    .join(" and ");
  return (
    <Alert tone="b" icon={Info} title="Indicative estimate">
      Calculated with {labels} for {installDate}. This is not a certificate
      entitlement.
    </Alert>
  );
}

function ExternalValuesModal({
  jobId,
  snapshot,
  onClose,
}: {
  jobId: string;
  snapshot: EstimateSnapshotView;
  onClose: () => void;
}) {
  const save = useUpdateExternalValues(jobId);
  const toast = useToast();
  const [rate, setRate] = useState<number | null>(snapshot.referenceRateCents);
  const [price, setPrice] = useState<number | null>(
    snapshot.installationPriceInclGstCents,
  );
  const [source, setSource] = useState(snapshot.referenceSource ?? "");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    const next: Record<string, string | undefined> = {};
    if (rate !== null && Number.isNaN(rate))
      next.rate = "Enter an amount with up to 2 decimals.";
    if (price !== null && Number.isNaN(price))
      next.price = "Enter an amount with up to 2 decimals.";
    if (rate !== null && !Number.isNaN(rate) && !source.trim())
      next.source = "Enter where the reference rate comes from.";
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    try {
      await save.mutateAsync({
        expectedVersion: snapshot.rowVersion,
        referenceRateCents: rate,
        referenceSource: source.trim() || null,
        installationPriceInclGstCents: price,
      });
      toast.success("External values saved.");
      onClose();
    } catch (e) {
      if (isApiError(e) && e.status === 409)
        setProblem(
          "Someone else changed this estimate. Close and reopen to see their values.",
        );
      else if (isApiError(e) && Object.keys(e.fieldErrors).length)
        setErrors({
          source: e.fieldErrors.referenceSource?.join(" "),
          rate: e.fieldErrors.referenceRateCents?.join(" "),
          price: e.fieldErrors.installationPriceInclGstCents?.join(" "),
        });
      else
        setProblem(
          isApiError(e)
            ? e.message
            : "The values couldn’t be saved. Try again.",
        );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="External values"
      description="These figures never affect the certificate quantity or the platform fee."
      busy={save.isPending}
      formProps={{
        onSubmit: (e) => {
          e.preventDefault();
          void submit();
        },
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            pending={save.isPending}
            pendingLabel="Saving…"
          >
            Save values
          </Button>
        </>
      }
    >
      <div className="stack gap-3">
        <Field
          label="Reference rate per STC (AUD)"
          name="referenceRateCents"
          error={errors.rate}
          optional
        >
          <MoneyInput value={rate} onChange={setRate} />
        </Field>
        <Field
          label="Source"
          name="referenceSource"
          error={errors.source}
          required={rate !== null}
          optional={rate === null}
          hint="Up to 120 characters."
        >
          <TextInput
            value={source}
            onChange={(e) => setSource(e.target.value)}
            maxLength={120}
          />
        </Field>
        <Field
          label="Installation price incl. GST (AUD)"
          name="installationPriceInclGstCents"
          error={errors.price}
          optional
        >
          <MoneyInput value={price} onChange={setPrice} />
        </Field>
        {problem ? <Alert tone="r">{problem}</Alert> : null}
      </div>
    </Modal>
  );
}

function CompareModal({
  jobId,
  snapshotId,
  against,
  onClose,
}: {
  jobId: string;
  snapshotId: string;
  against?: string;
  onClose: () => void;
}) {
  const cmp = useEstimateComparison(jobId, snapshotId, against);
  return (
    <Modal
      open
      onClose={onClose}
      title="Compare snapshots"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {cmp.isError ? (
        <ErrorState
          error={cmp.error}
          thing="comparison"
          onRetry={() => void cmp.refetch()}
          retrying={cmp.isFetching}
        />
      ) : cmp.isPending ? (
        <SkeletonText lines={4} />
      ) : (
        <div className="stack gap-3">
          <Table
            caption="Snapshot comparison"
            size="small"
            columns={[
              {
                id: "component",
                header: "Component",
                cell: (r) =>
                  r.component === "pv"
                    ? "Solar PV"
                    : r.component === "battery"
                      ? "Battery"
                      : "Total",
              },
              {
                id: "prev",
                header: `Snapshot v${cmp.data.against.snapshotNo}`,
                align: "right",
                cell: (r) =>
                  (r.previousQuantity ?? "—") +
                  (r.previousRuleLabel ? ` (${r.previousRuleLabel})` : ""),
              },
              {
                id: "next",
                header: `Snapshot v${cmp.data.snapshot.snapshotNo}`,
                align: "right",
                cell: (r) =>
                  (r.newQuantity ?? "—") +
                  (r.newRuleLabel ? ` (${r.newRuleLabel})` : ""),
              },
            ]}
            rows={[
              ...cmp.data.components,
              {
                component: "total" as never,
                previousQuantity: cmp.data.previousTotal,
                newQuantity: cmp.data.newTotal,
                previousRuleLabel: null,
                newRuleLabel: null,
              },
            ]}
            getRowId={(r) => r.component}
          />
          {cmp.data.changedInputs.length ? (
            <div>
              <h3 className="font-semibold">Changed inputs</h3>
              <ul className="stack gap-1">
                {cmp.data.changedInputs.map((c) => (
                  <li key={c.key}>
                    {c.key}: {String(c.previous ?? "—")} →{" "}
                    {String(c.next ?? "—")}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-muted">
              No inputs changed between these snapshots.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

function ReconcileModal({
  jobId,
  pvb,
  onClose,
}: {
  jobId: string;
  pvb: boolean;
  onClose: () => void;
}) {
  const { request } = useReconciliation(jobId);
  const toast = useToast();
  const [pv, setPv] = useState<number | null>(null);
  const [battery, setBattery] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const [source, setSource] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    const next: Record<string, string | undefined> = {};
    if (pv === null || !Number.isInteger(pv) || pv < 0)
      next.pv = "Enter the verified PV certificates.";
    if (pvb && (battery === null || !Number.isInteger(battery) || battery < 0))
      next.battery = "Enter the verified battery certificates.";
    if (reason.trim().length < 10)
      next.reason = "Explain the reconciliation (at least 10 characters).";
    if (!source.trim())
      next.source = "Enter where the verified quantity comes from.";
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    try {
      await request.mutateAsync({
        pvStcs: pv!,
        batteryStcs: pvb ? battery : null,
        reason: reason.trim(),
        source: source.trim(),
      });
      toast.success(
        "Reconciliation recorded. Another reviewer must approve it.",
      );
      onClose();
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      setProblem(
        isApiError(e)
          ? e.message
          : "The reconciliation couldn’t be recorded. Try again.",
      );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Manual reconciliation"
      description="Record externally verified certificate quantities. A second reviewer must approve them before they replace the current estimate."
      busy={request.isPending}
      formProps={{
        onSubmit: (e) => {
          e.preventDefault();
          void submit();
        },
      }}
      footer={
        <>
          <Button onClick={onClose} disabled={request.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            pending={request.isPending}
            pendingLabel="Recording…"
          >
            Send for second review
          </Button>
        </>
      }
    >
      <div className="stack gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="PV certificates"
            name="pvStcs"
            error={errors.pv}
            required
          >
            <NumberInput value={pv} onChange={setPv} min={0} />
          </Field>
          {pvb ? (
            <Field
              label="Battery certificates"
              name="batteryStcs"
              error={errors.battery}
              required
            >
              <NumberInput value={battery} onChange={setBattery} min={0} />
            </Field>
          ) : null}
        </div>
        <Field label="Reason" name="reason" error={errors.reason} required>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={1000}
            showCount
          />
        </Field>
        <Field
          label="Source of the verified quantity"
          name="source"
          error={errors.source}
          required
          hint="For example a registry record reference."
        >
          <TextInput
            value={source}
            onChange={(e) => setSource(e.target.value)}
            maxLength={200}
          />
        </Field>
        {problem ? <Alert tone="r">{problem}</Alert> : null}
      </div>
    </Modal>
  );
}

function PendingReconciliation({
  jobId,
  data,
  snapshot,
}: {
  jobId: string;
  data: JobEstimateResponse;
  snapshot: EstimateSnapshotView;
}) {
  const { review } = useReconciliation(jobId);
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "approve" | "reject") => {
    if (decision === "reject" && reason.trim().length < 10)
      return setError(
        "Explain why the reconciliation is rejected (at least 10 characters).",
      );
    setError(null);
    try {
      await review.mutateAsync({
        estimateId: snapshot.id,
        decision,
        ...(decision === "reject" ? { reason: reason.trim() } : {}),
      });
      toast.success(
        decision === "approve"
          ? "Reconciliation approved."
          : "Reconciliation rejected.",
      );
      setRejecting(false);
    } catch (e) {
      if (isStepUpCancelled(e)) return;
      setError(
        isApiError(e)
          ? e.message
          : "The decision couldn’t be saved. Try again.",
      );
    }
  };

  return (
    <Panel
      title="Manual reconciliation waiting for second review"
      actions={
        <Pill tone="y" icon={Clock3}>
          Pending review
        </Pill>
      }
    >
      <KeyValueList>
        <KeyValue
          label="Quantity"
          value={`${snapshot.totalStcs} STCs (PV ${snapshot.pvStcs}${snapshot.batteryStcs !== null ? ` • Battery ${snapshot.batteryStcs}` : ""})`}
        />
        <KeyValue label="Source" value={snapshot.reconciliationSource} />
        <KeyValue label="Reason" value={snapshot.reconciliationReason} />
        <KeyValue
          label="Recorded by"
          value={snapshot.calculatedByName ?? "—"}
        />
      </KeyValueList>
      {data.actions.canReviewReconciliation ? (
        <div className="stack mt-3 gap-2">
          {rejecting ? (
            <Field
              label="Reason for rejection"
              name="rejectionReason"
              error={error ?? undefined}
              required
            >
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={1000}
              />
            </Field>
          ) : error ? (
            <Alert tone="r">{error}</Alert>
          ) : null}
          <span className="row justify-end gap-2">
            {rejecting ? (
              <>
                <Button
                  onClick={() => setRejecting(false)}
                  disabled={review.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  onClick={() => void decide("reject")}
                  pending={review.isPending}
                  pendingLabel="Rejecting…"
                >
                  Reject
                </Button>
              </>
            ) : (
              <>
                <Button variant="danger" onClick={() => setRejecting(true)}>
                  Reject
                </Button>
                <Button
                  variant="primary"
                  icon={ShieldCheck}
                  onClick={() => void decide("approve")}
                  pending={review.isPending}
                  pendingLabel="Approving…"
                >
                  Approve
                </Button>
              </>
            )}
          </span>
        </div>
      ) : data.actions.reviewBlockedReason ? (
        <p className="mt-2 text-caption text-muted">
          {data.actions.reviewBlockedReason}
        </p>
      ) : null}
    </Panel>
  );
}
