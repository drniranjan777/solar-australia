import type { IssueTab, NotifyChannel, QueueItemType, Tone } from "./api";

/** UI-CA-09 tabs (order and empty-state copy). */
export const ISSUE_TABS: ReadonlyArray<{
  id: IssueTab;
  label: string;
  empty: string;
}> = [
  {
    id: "open",
    label: "Waiting for assignee",
    empty: "No requests are waiting for an assignee.",
  },
  {
    id: "resubmitted",
    label: "Resubmitted",
    empty: "No resubmissions are waiting for review.",
  },
  {
    id: "compliance_hold",
    label: "Compliance holds",
    empty: "No tasks are held for compliance review.",
  },
  { id: "overdue", label: "Overdue", empty: "No requests are overdue." },
  { id: "closed", label: "Closed", empty: "No closed issues yet." },
];

/** C18 state filter (review_queue_items.item_type). */
export const QUEUE_STATE_OPTIONS: ReadonlyArray<{
  value: QueueItemType | "";
  label: string;
}> = [
  { value: "", label: "All states" },
  { value: "resubmission", label: "Resubmitted" },
  { value: "field_submitted", label: "Submitted" },
  { value: "location_flag", label: "Location flagged" },
  { value: "duplicate_serial", label: "Duplicate serial" },
  { value: "document_review", label: "Document pending" },
  { value: "signature_expired", label: "Signature expired" },
  { value: "signature_declined", label: "Change requested" },
  { value: "compliance_hold", label: "On hold" },
  { value: "ready_for_approval", label: "Ready for approval" },
];

export const CHANNEL_LABELS: Record<NotifyChannel | "push", string> = {
  in_app: "In-app",
  email: "Email",
  sms: "SMS",
  push: "Push",
};

export const DUPLICATE_LABELS: Record<string, { label: string; tone: Tone }> = {
  clear: { label: "Clear", tone: "g" },
  duplicate_in_job: { label: "Duplicate in this job", tone: "r" },
  duplicate_in_company: { label: "Duplicate in company", tone: "r" },
  possible_duplicate_external: {
    label: "Possible external duplicate",
    tone: "y",
  },
};

export const PRODUCT_LABELS: Record<string, { label: string; tone: Tone }> = {
  passed: { label: "Passed", tone: "g" },
  pending: { label: "Pending", tone: "y" },
  failed: { label: "Failed", tone: "r" },
};
export const INSTALLATION_LABELS: Record<
  string,
  { label: string; tone: Tone }
> = {
  passed: { label: "Passed", tone: "g" },
  awaiting_decision: { label: "Awaiting decision", tone: "y" },
  open_issues: { label: "Open issues", tone: "r" },
};
export const CERTIFICATE_LABELS: Record<string, { label: string; tone: Tone }> =
  {
    reviewed: { label: "Reviewed", tone: "g" },
    pending: { label: "Pending", tone: "y" },
    missing: { label: "Missing", tone: "r" },
    not_required: { label: "Not required", tone: "n" },
  };
export const ESTIMATE_LABELS: Record<string, { label: string; tone: Tone }> = {
  current: { label: "Current", tone: "g" },
  invalidated: { label: "Needs recalculation", tone: "y" },
  unavailable: { label: "Unavailable", tone: "n" },
};

/** Gate pill when the current estimate was calculated with an example rule version (approval blocked). */
export const ESTIMATE_EXAMPLE_LABEL: { label: string; tone: Tone } = {
  label: "Example rule only",
  tone: "r",
};

export const RESOLUTION_LABELS: Record<string, string> = {
  accepted_resubmission: "Resubmission accepted",
  records_accepted: "Records accepted",
  eligibility_unresolved: "Eligibility unresolved",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn",
  corrected: "Site pin moved",
  no_change: "Site pin confirmed",
};

/** "3 items" / "1 item". */
export function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

// ------------------------------------------------------------------ company time zone helpers

function zoneParts(ms: number, timeZone: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const out: Record<string, number> = {};
  for (const p of parts)
    if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

function offsetMs(ms: number, timeZone: string): number {
  const p = zoneParts(ms, timeZone);
  return (
    Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) -
    Math.floor(ms / 1000) * 1000
  );
}

/** ISO instant → "YYYY-MM-DDTHH:mm" wall time in the company zone (datetime-local value). */
export function toZonedInput(
  iso: string | null | undefined,
  timeZone: string,
): string {
  if (!iso) return "";
  const p = zoneParts(new Date(iso).getTime(), timeZone);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${two(p.month!)}-${two(p.day!)}T${two(p.hour!)}:${two(p.minute!)}`;
}

/** "YYYY-MM-DDTHH:mm" wall time in the company zone → ISO instant (null when blank or invalid). */
export function fromZonedInput(value: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const guess = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
  );
  let ms = guess - offsetMs(guess, timeZone);
  ms = guess - offsetMs(ms, timeZone);
  return new Date(ms).toISOString();
}
