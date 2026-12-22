import { type KeyboardEvent, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  Battery,
  Check,
  ClipboardCheck,
  Copy,
  FileText,
  History,
  type LucideIcon,
  MapPin,
  MessageSquare,
  PauseCircle,
  PenLine,
  Send,
} from 'lucide-react';
import { useCan } from '@solara/api-client/react';
import {
  Alert,
  ButtonLink,
  cn,
  DateRangePicker,
  EmptyState,
  ErrorState,
  FilterSelect,
  KeyValue,
  KeyValueList,
  Mark,
  NoResultsState,
  Page,
  PageHeading,
  Pagination,
  Panel,
  Pill,
  SearchInput,
  Skeleton,
  StatusPill,
  type Tone,
} from '@solara/ui';
import { useHistoryText } from '../../lib/historyText';
import { type JobReadiness, type ReviewQueueItem, useReadiness, useReviewQueue } from './api';
import { OpenItems } from './Gates';
import { CERTIFICATE_LABELS, INSTALLATION_LABELS, plural, PRODUCT_LABELS, QUEUE_STATE_OPTIONS } from './labels';

const PAGE_SIZE = 50;

/** Mark tone and icon by item type (prototype C18 marks). */
const TYPE_MARKS: Record<string, { tone: Tone; icon: LucideIcon }> = {
  resubmission: { tone: 'b', icon: Battery },
  document_review: { tone: 'y', icon: FileText },
  location_flag: { tone: 'r', icon: MapPin },
  duplicate_serial: { tone: 'r', icon: Copy },
  signature_expired: { tone: 'r', icon: PenLine },
  signature_declined: { tone: 'r', icon: PenLine },
  signing_renewal: { tone: 'y', icon: PenLine },
  compliance_hold: { tone: 'r', icon: PauseCircle },
  restricted_review: { tone: 'r', icon: AlertTriangle },
  field_submitted: { tone: 'b', icon: Send },
  field_request: { tone: 'y', icon: MessageSquare },
  ready_for_approval: { tone: 'g', icon: Check },
};

/** Primary action label by item type (C18 "CTA by type"); the link is the item's server-computed target. */
const CTA_LABELS: Record<string, string> = {
  resubmission: 'Review submission',
  document_review: 'Review document',
  location_flag: 'Review evidence',
  duplicate_serial: 'Review evidence',
  restricted_review: 'Review evidence',
  signature_expired: 'Open signatures',
  signature_declined: 'Open signatures',
  signing_renewal: 'Open signatures',
  compliance_hold: 'Review hold',
  field_submitted: 'Review submission',
  field_request: 'Review request',
  ready_for_approval: 'Open report',
};

/** Whole metres; a value just over its limit is rounded up, so it never reads as equal to the limit. */
const metresOver = (value: number, limit: number) => (Math.round(value) > limit ? Math.round(value) : Math.ceil(value));

/** Why the location was flagged, where the measurements alone do not say it. */
const LOCATION_REASONS: Record<string, string> = {
  stale: 'The GPS position was out of date when the photo was taken.',
  mock_location: 'The phone reported a simulated location.',
  precise_off: 'Precise location was turned off.',
  permission_denied: 'Location was not allowed on the phone.',
};

function locationReason(i: ReviewQueueItem): string | null {
  if (i.locationStatus === 'missing') return i.hasPosition ? 'The job has no confirmed site pin, so no distance was measured.' : 'No GPS position was recorded.';
  return i.locationStatus ? (LOCATION_REASONS[i.locationStatus] ?? null) : null;
}

/** What the capture measured and why it was flagged. "Outside" is said only of a distance over the radius; an accuracy the phone did not report is stated. */
function locationLine(i: ReviewQueueItem): string | null {
  if (i.itemType !== 'location_flag') return null;
  const { accuracyM, accuracyLimitM, distanceM, radiusM } = i;
  const reason = locationReason(i);
  if (distanceM === null && accuracyM === null && !i.hasPosition) return reason;
  const parts: string[] = reason ? [reason] : [];
  if (distanceM !== null)
    parts.push(radiusM !== null && distanceM > radiusM ? `Captured ${metresOver(distanceM, radiusM)} m from the site, outside ${radiusM} m.` : `Captured ${Math.round(distanceM)} m from the site.`);
  if (accuracyM === null) parts.push('GPS accuracy unknown: the device did not report it.');
  else if (accuracyLimitM !== null && accuracyM > accuracyLimitM) parts.push(`Accuracy ±${metresOver(accuracyM, accuracyLimitM)} m exceeds the ${accuracyLimitM} m limit.`);
  else if (distanceM === null) parts.push(`Accuracy ±${Math.round(accuracyM)} m.`);
  return parts.join(' ');
}

/** Type-driven alert of the Final checks panel (C18 "Alert copy by type"). */
function itemAlert(i: ReviewQueueItem): { tone: Tone; title: string; text: string } {
  switch (i.itemType) {
    case 'resubmission':
      return { tone: 'y', title: 'Review the correction', text: `Compare ${i.subject.replace(/ received$/, '')} with the original record before approving.` };
    case 'document_review':
      return { tone: 'y', title: 'Review the certificate', text: 'Confirm the COES against the installation details.' };
    case 'location_flag':
      return { tone: 'r', title: 'Location flagged', text: locationLine(i) ?? 'The capture location needs a decision.' };
    case 'duplicate_serial':
      return { tone: 'r', title: 'Duplicate serial', text: 'This serial was recorded on another unit. Check the label before accepting it.' };
    case 'restricted_review':
      return { tone: 'r', title: 'Restricted review', text: 'Release or return this capture before it can count toward approval.' };
    case 'signature_expired':
      return { tone: 'r', title: 'Signing link expired', text: 'Send a new single-use link to the customer.' };
    case 'signature_declined':
      return { tone: 'r', title: 'Change requested', text: 'The customer asked for a change. Correct the details, then send a new link.' };
    case 'signing_renewal':
      return { tone: 'y', title: 'New link requested', text: 'The customer asked for a new signing link.' };
    case 'compliance_hold':
      return { tone: 'r', title: 'Compliance hold', text: 'Assess the held records before the job can be approved.' };
    case 'field_submitted':
      return { tone: 'b', title: 'Field work submitted', text: 'Review the captured evidence for this job.' };
    case 'field_request':
      return { tone: 'y', title: 'Field request', text: 'The crew asked the office to check something on this job.' };
    case 'ready_for_approval':
      return { tone: 'g', title: 'Ready for approval', text: 'All items are verified.' };
    default:
      return { tone: 'b', title: 'Decision needed', text: i.subject };
  }
}

function readinessPill(r: JobReadiness) {
  if (r.overall === 'ready') return <StatusPill domain="reviewItem" value="ready_for_approval" />;
  if (r.holds > 0)
    return (
      <Pill tone="r" icon={AlertTriangle}>
        Blocked
      </Pill>
    );
  return <Pill tone="y">{`${plural(r.openItemCount, 'open item')}`}</Pill>;
}

function FinalChecks({ item }: { item: ReviewQueueItem }) {
  const readiness = useReadiness(item.jobId);
  const r = readiness.data;
  const alert = itemAlert(item);
  const withBattery = r ? r.serialCounts.battery.required > 0 : true;
  return (
    <Panel title={`${item.jobNumber} • Final checks`} actions={r ? readinessPill(r) : null}>
      {readiness.isPending ? (
        <Skeleton className="block h-40" />
      ) : readiness.isError ? (
        <ErrorState error={readiness.error} thing="the final checks" onRetry={() => void readiness.refetch()} retrying={readiness.isFetching} />
      ) : r ? (
        <div className="stack gap-4">
          <KeyValueList>
            <KeyValue label="Installer" value={r.installerName ?? 'Not assigned'} />
            <KeyValue
              label={withBattery ? 'PV / inverter / battery' : 'PV / inverter'}
              value={<span className="num">{[r.serialCounts.pv.required, r.serialCounts.inverter.required, ...(withBattery ? [r.serialCounts.battery.required] : [])].join(' / ')}</span>}
            />
            <KeyValue label="Signatures" value={`${r.signatures.signed} of ${r.signatures.required}`} />
            <KeyValue label="Certificates" value={<Pill tone={CERTIFICATE_LABELS[r.certificates]!.tone}>{CERTIFICATE_LABELS[r.certificates]!.label}</Pill>} />
            <KeyValue label="Product verification" value={<Pill tone={PRODUCT_LABELS[r.productVerification]!.tone}>{PRODUCT_LABELS[r.productVerification]!.label}</Pill>} />
            <KeyValue label="Installation verification" value={<Pill tone={INSTALLATION_LABELS[r.installationVerification]!.tone}>{INSTALLATION_LABELS[r.installationVerification]!.label}</Pill>} />
          </KeyValueList>
          {r.openItems.length ? (
            <div className="stack gap-1">
              <b className="text-caption">Open items</b>
              <OpenItems items={r.openItems} />
            </div>
          ) : null}
          <Alert tone={alert.tone} title={alert.title}>
            {alert.text}
          </Alert>
          <div>
            <ButtonLink to={item.target} variant="primary" iconAfter={ArrowRight}>
              {CTA_LABELS[item.itemType] ?? 'Open'}
            </ButtonLink>
          </div>
        </div>
      ) : null}
    </Panel>
  );
}

/**
 * C18 Review queue (company-admin-2; BRD p10, p12, p15): open decisions across jobs in scope on the left
 * ("Awaiting decision", blocking items first, then oldest waiting) and the selected item's job "Final
 * checks" on the right (GET /jobs/:jobId/readiness). Selection lives in ?item= (default: the ?jobId
 * match, else the first item); Enter or double-click opens the item's target. Search text is kept in
 * history state; filters, page and selection in the URL. Changing a filter clears the selection.
 */
export default function ReviewQueuePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const canReadActivity = useCan('activity.read');
  const [q, setQ] = useHistoryText();
  const page = Number(params.get('page') ?? '1') || 1;
  const state = params.get('state') ?? '';
  const reviewerId = params.get('reviewerId') ?? '';
  const from = params.get('installedFrom');
  const to = params.get('installedTo');
  const query = useMemo(
    () => ({ q: q || undefined, state: state || undefined, reviewerId: reviewerId || undefined, installedFrom: from ?? undefined, installedTo: to ?? undefined, page, pageSize: PAGE_SIZE }),
    [q, state, reviewerId, from, to, page],
  );
  const list = useReviewQueue(query);
  const data = list.data;
  const items = data?.items ?? [];
  const requestedItem = params.get('item');
  const jobId = params.get('jobId');
  const selected = items.find((i) => i.itemId === requestedItem) ?? (jobId ? items.find((i) => i.jobId === jobId) : undefined) ?? items[0] ?? null;
  const listRef = useRef<HTMLUListElement>(null);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in changes) && !('item' in changes)) next.delete('page');
    // Filters change the list: the selection no longer applies (BRD p12).
    if (!('item' in changes)) {
      next.delete('item');
      next.delete('jobId');
    }
    setParams(next, { replace: true });
  };

  // Typing a new search clears the selection too.
  const firstSearch = useRef(true);
  useEffect(() => {
    if (firstSearch.current) {
      firstSearch.current = false;
      return;
    }
    if (params.has('item') || params.has('jobId')) update({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const select = (item: ReviewQueueItem) => update({ item: item.itemId });
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!selected) return;
    const index = items.findIndex((i) => i.itemId === selected.itemId);
    if (event.key === 'Enter') {
      event.preventDefault();
      void navigate(selected.target);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = items[Math.min(items.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)))];
      if (next) select(next);
    }
  };

  const hasFilters = Boolean(q || state || reviewerId || from || to);
  return (
    <Page>
      <PageHeading
        title="Review queue"
        description="Resolve returned items and check job readiness before approval."
        actions={
          canReadActivity ? (
            <ButtonLink to="/activity" icon={History}>
              Activity log
            </ButtonLink>
          ) : null
        }
      />
      <div className="row mb-4 flex-wrap gap-2.5">
        <SearchInput label="Search the queue" placeholder="Search job, customer or reviewer" defaultValue={q} maxLength={100} onDebouncedChange={(v) => setQ(v.trim())} className="min-w-[260px] flex-1" />
        <FilterSelect label="State" value={state} onChange={(v) => update({ state: v || null })} options={QUEUE_STATE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} />
        <FilterSelect label="Reviewer" value={reviewerId} onChange={(v) => update({ reviewerId: v || null })} options={[{ value: '', label: 'All reviewers' }, ...(data?.reviewers ?? []).map((r) => ({ value: r.membershipId, label: r.name }))]} />
        <DateRangePicker label="Installation date" placeholder="Any date" value={{ from: from ?? null, to: to ?? null }} onChange={(r) => update({ installedFrom: r.from, installedTo: r.to })} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Panel title="Awaiting decision" flush>
          {list.isPending ? (
            <div className="p-4">
              <Skeleton className="block h-48" />
            </div>
          ) : list.isError ? (
            <div className="p-4">
              <ErrorState error={list.error} thing="the review queue" onRetry={() => void list.refetch()} retrying={list.isFetching} />
            </div>
          ) : items.length === 0 ? (
            <div className="p-4">
              {hasFilters ? (
                <NoResultsState
                  onClear={() => {
                    setQ('');
                    setParams(new URLSearchParams(), { replace: true });
                  }}
                />
              ) : (
                <EmptyState icon={ClipboardCheck} title="Nothing is waiting for a decision." description="Returned items, resubmissions and ready jobs appear here." compact />
              )}
            </div>
          ) : (
            <>
              <p className="sr-only" id="queue-help">
                Use the arrow keys to choose an item and Enter to open it.
              </p>
              <ul
                ref={listRef}
                role="listbox"
                aria-label="Awaiting decision"
                aria-describedby="queue-help"
                aria-activedescendant={selected ? `queue-${selected.itemId}` : undefined}
                tabIndex={0}
                onKeyDown={onKeyDown}
                className="outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                {items.map((i) => {
                  const mark = TYPE_MARKS[i.itemType] ?? { tone: 'n' as Tone, icon: ClipboardCheck };
                  const isSelected = selected?.itemId === i.itemId;
                  const extra = locationLine(i);
                  return (
                    <li
                      key={i.itemId}
                      id={`queue-${i.itemId}`}
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => select(i)}
                      onDoubleClick={() => void navigate(i.target)}
                      className={cn('item cursor-pointer', isSelected && 'bg-row-picked')}
                    >
                      <span className="row">
                        <Mark icon={mark.icon} tone={mark.tone} />
                        <span>
                          <b>
                            {i.jobNumber}
                            {i.suburb ? ` • ${i.suburb}` : ''}
                          </b>
                          <small>
                            {i.subject}
                            {extra ? ` • ${extra}` : ''}
                            {` • waiting since ${i.waitingLocal}`}
                            {i.blocking ? ' • blocks approval' : ''}
                          </small>
                        </span>
                      </span>
                      <StatusPill domain="reviewItem" value={i.itemType} />
                    </li>
                  );
                })}
              </ul>
              {data ? (
                <div className="p-4">
                  <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} noun="items" hideWhenSinglePage onPageChange={(p) => update({ page: String(p), item: null })} />
                </div>
              ) : null}
            </>
          )}
        </Panel>
        {selected ? <FinalChecks item={selected} /> : null}
      </div>
    </Page>
  );
}
