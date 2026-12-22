import { AlertTriangle, CircleCheck, CircleDot } from "lucide-react";
import { KeyValue, KeyValueList, Pill } from "@solara/ui";
import type { JobReadiness } from "./api";
import {
  CERTIFICATE_LABELS,
  ESTIMATE_EXAMPLE_LABEL,
  ESTIMATE_LABELS,
  INSTALLATION_LABELS,
  PRODUCT_LABELS,
} from "./labels";

function Gate({
  label,
  spec,
}: {
  label: string;
  spec: { label: string; tone: "g" | "y" | "r" | "b" | "n" };
}) {
  return (
    <KeyValue
      label={label}
      value={
        <Pill
          tone={spec.tone}
          icon={
            spec.tone === "g"
              ? CircleCheck
              : spec.tone === "r"
                ? AlertTriangle
                : CircleDot
          }
        >
          {spec.label}
        </Pill>
      }
    />
  );
}

/** Approval gates of a job (GET /jobs/:jobId/readiness), shared by C45 and the Audit tab approval panel. */
export function Gates({ r }: { r: JobReadiness }) {
  const serials = (["pv", "inverter", "battery"] as const).filter(
    (k) => r.serialCounts[k].required > 0,
  );
  const names = {
    pv: "PV serials",
    inverter: "Inverter serials",
    battery: "Battery serials",
  };
  return (
    <KeyValueList>
      <Gate
        label="Product checks"
        spec={PRODUCT_LABELS[r.productVerification]!}
      />
      <Gate
        label="Installation evidence"
        spec={INSTALLATION_LABELS[r.installationVerification]!}
      />
      {serials.map((k) => (
        <KeyValue
          key={k}
          label={names[k]}
          value={`${r.serialCounts[k].accepted} / ${r.serialCounts[k].required} accepted`}
        />
      ))}
      <KeyValue
        label="Signatures"
        value={`${r.signatures.signed} / ${r.signatures.required} signed`}
      />
      <Gate label="Certificates" spec={CERTIFICATE_LABELS[r.certificates]!} />
      <Gate
        label="STC estimate"
        spec={
          r.estimateExampleOnly
            ? ESTIMATE_EXAMPLE_LABEL
            : ESTIMATE_LABELS[r.estimateStatus]!
        }
      />
      {r.installerName ? (
        <KeyValue label="Installer" value={r.installerName} />
      ) : null}
    </KeyValueList>
  );
}

/** Open items that block approval, as returned by readiness or a 409 GATES_NOT_MET. */
export function OpenItems({
  items,
}: {
  items: Array<{ code: string; label: string; count: number }>;
}) {
  return (
    <ul className="stack gap-1">
      {items.map((i) => (
        <li key={i.code}>
          {i.count > 1 ? `${i.label} (${i.count})` : i.label}
        </li>
      ))}
    </ul>
  );
}
