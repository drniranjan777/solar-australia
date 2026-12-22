import { useMemo, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import {
  AlertCircle,
  CheckSquare,
  ClipboardList,
  Download,
  ImageOff,
  ListChecks,
  Maximize2,
  Square,
} from "lucide-react";
import { isApiError } from "@solara/api-client";
import { useCan } from "@solara/api-client/react";
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  ErrorState,
  FilterSelect,
  KeyValue,
  KeyValueList,
  Panel,
  Photo,
  Pill,
  SearchInput,
  Skeleton,
  StatusPill,
  useToast,
} from "@solara/ui";
import { useRouteExists } from "../jobs/workspace/useRouteExists";
import {
  useBulkAccept,
  useCreateExport,
  useDownloadExport,
  useExportStatus,
  useGallery,
  type GalleryItem,
  type GalleryQuery,
  type MissingSlot,
} from "./api";
import {
  metres,
  REVIEW_SUFFIX,
  SKIP_REASON_LABELS,
  STATUS_FILTER_OPTIONS,
  timePart,
} from "./labels";

const FILTER_KEYS = [
  "q",
  "stage",
  "installerId",
  "status",
  "taskId",
  "equipmentLineId",
] as const;
const MAX_MISSING_TILES = 6;

/**
 * C13 Photos and serials (company-admin-2; UI-JW-06): original evidence with capture time and server
 * distance, the serial register, missing slots, and bulk accept / originals export of a selection.
 */
export default function GalleryTab() {
  const { jobId = "" } = useParams();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const routeExists = useRouteExists();
  const canReview = useCan("evidence.review");
  const canOriginal = useCan("evidence.view_original");
  const filters = useMemo<GalleryQuery>(
    () =>
      Object.fromEntries(
        FILTER_KEYS.map((k) => [k, params.get(k) || undefined]).filter(
          ([, v]) => v,
        ),
      ),
    [params],
  );
  // C13 sections: equipment and site tiles in the main grid; ARR-01 / MID-01 / END-02 selfies under "Installer attendance".
  const gallery = useGallery(jobId, { ...filters, section: "equipment" });
  const attendanceGallery = useGallery(jobId, {
    ...filters,
    section: "attendance",
  });
  const first = gallery.data?.pages[0];
  const attendanceFirst = attendanceGallery.data?.pages[0];
  const equipmentItems = useMemo(
    () => gallery.data?.pages.flatMap((p) => p.items) ?? [],
    [gallery.data],
  );
  const attendanceItems = useMemo(
    () => attendanceGallery.data?.pages.flatMap((p) => p.items) ?? [],
    [attendanceGallery.data],
  );
  /** Every loaded tile (both sections): selection and bulk actions cover them all. */
  const items = useMemo(
    () => [...equipmentItems, ...attendanceItems],
    [equipmentItems, attendanceItems],
  );
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exportId, setExportId] = useState<string | null>(null);
  const bulk = useBulkAccept(jobId);
  const createExport = useCreateExport(jobId);
  const exportStatus = useExportStatus(jobId, exportId);
  const download = useDownloadExport(jobId);

  const update = (key: (typeof FILTER_KEYS)[number], value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setSelected(new Set());
  };
  const hasFilters = FILTER_KEYS.some((k) => params.get(k));

  if (gallery.isError && !first)
    return (
      <ErrorState
        error={gallery.error}
        thing="evidence"
        onRetry={() => void gallery.refetch()}
        retrying={gallery.isFetching}
      />
    );

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectedItems = items.filter((i) => selected.has(i.assetId));
  // "Accept selected" is offered only when every selected item could be accepted without a note.
  const acceptable =
    selectedItems.length > 0 &&
    selectedItems.every(
      (i) =>
        i.reviewStatus === "pending" &&
        i.overlayState === "synced" &&
        i.locationStatus === "ok" &&
        i.integrityOk,
    );

  const acceptSelected = async () => {
    try {
      const result = await bulk.mutateAsync([...selected]);
      const skipped = result.skipped.map(
        (s) =>
          `${items.find((i) => i.assetId === s.assetId)?.reference ?? "Item"}: ${SKIP_REASON_LABELS[s.reason] ?? s.reason}`,
      );
      if (result.accepted.length)
        toast.success(
          `${result.accepted.length} ${result.accepted.length === 1 ? "item" : "items"} accepted`,
        );
      if (skipped.length) toast.error(`Not accepted — ${skipped.join("; ")}`);
      setSelected(new Set());
    } catch (e) {
      toast.error(
        isApiError(e)
          ? e.message
          : "The selection couldn’t be accepted. Check your connection and try again.",
      );
    }
  };
  const exportSelected = async () => {
    try {
      const created = await createExport.mutateAsync([...selected]);
      setExportId(created.exportId);
      toast.success(
        "Preparing the originals. The download appears here when it is ready.",
      );
    } catch (e) {
      toast.error(
        isApiError(e)
          ? e.message
          : "The export couldn’t be started. Try again.",
      );
    }
  };

  const serialLines = first?.serialRegister.lines ?? [];
  const missing = first?.missingSlots ?? [];
  const attendanceMissing = attendanceFirst?.missingSlots ?? [];
  // "• {installer name}" is added to attendance captions only when more than one installer appears.
  const multipleInstallers =
    new Set(attendanceItems.map((i) => i.capturedByName ?? "")).size > 1 ||
    (first?.filters.installers.length ?? 0) > 1;
  const tileFrom = `${location.pathname}${location.search}`;
  const exportJob = exportStatus.data;

  return (
    <div className="stack gap-4">
      {first && !first.sitePinConfirmed ? (
        <Alert tone="y" title="Site pin not confirmed">
          Distances can’t be checked until the site pin is confirmed on the job.
        </Alert>
      ) : null}
      <Panel
        title="Evidence gallery"
        actions={
          <span className="row flex-wrap gap-2">
            {canReview || canOriginal ? (
              <Button
                icon={selecting ? CheckSquare : Square}
                onClick={() => {
                  if (selecting && selected.size === items.length) {
                    setSelected(new Set());
                    setSelecting(false);
                  } else {
                    setSelecting(true);
                    setSelected(new Set(items.map((i) => i.assetId)));
                  }
                }}
                disabled={!items.length}
              >
                {selecting && selected.size === items.length && items.length
                  ? "Clear selection"
                  : "Select all"}
              </Button>
            ) : null}
            {routeExists(`/jobs/${jobId}/equipment`) ? (
              <ButtonLink
                to={`/jobs/${jobId}/equipment`}
                variant="link"
                icon={ListChecks}
              >
                Serial register
              </ButtonLink>
            ) : null}
            {routeExists(`/jobs/${jobId}/requirements`) ? (
              <ButtonLink
                to={`/jobs/${jobId}/requirements`}
                variant="primary"
                icon={ClipboardList}
              >
                Review requirements
              </ButtonLink>
            ) : null}
          </span>
        }
      >
        <div className="stack gap-4">
          <div className="row flex-wrap gap-2.5">
            <SearchInput
              label="Search evidence"
              placeholder="Search task, label or serial"
              defaultValue={params.get("q") ?? ""}
              maxLength={100}
              onDebouncedChange={(v) => update("q", v.trim())}
              className="min-w-[240px] flex-1"
            />
            <FilterSelect
              label="Stage"
              value={params.get("stage") ?? ""}
              onChange={(v) => update("stage", v)}
              options={[
                { value: "", label: "All stages" },
                ...(first?.filters.stages ?? []),
              ]}
            />
            <FilterSelect
              label="Installer"
              value={params.get("installerId") ?? ""}
              onChange={(v) => update("installerId", v)}
              options={[
                { value: "", label: "All installers" },
                ...(first?.filters.installers ?? []),
              ]}
            />
            <FilterSelect
              label="Status"
              value={params.get("status") ?? ""}
              onChange={(v) => update("status", v)}
              options={STATUS_FILTER_OPTIONS}
            />
            {first?.filters.tasks.length ? (
              <FilterSelect
                label="Task"
                value={params.get("taskId") ?? ""}
                onChange={(v) => update("taskId", v)}
                options={[
                  { value: "", label: "All tasks" },
                  ...first.filters.tasks,
                ]}
              />
            ) : null}
          </div>

          {selected.size ? (
            <div
              className="row flex-wrap items-center gap-2 rounded-lg border border-border p-3"
              role="region"
              aria-label="Selection actions"
            >
              <Pill
                tone="g"
                icon={CheckSquare}
              >{`${selected.size} selected`}</Pill>
              {canReview ? (
                <Button
                  variant="primary"
                  onClick={() => void acceptSelected()}
                  disabled={!acceptable}
                  pending={bulk.isPending}
                  pendingLabel="Accepting…"
                  aria-describedby={
                    !acceptable ? "bulk-accept-hint" : undefined
                  }
                >
                  Accept selected
                </Button>
              ) : null}
              {canOriginal ? (
                <Button
                  icon={Download}
                  onClick={() => void exportSelected()}
                  pending={createExport.isPending}
                  pendingLabel="Starting…"
                >
                  Download originals
                </Button>
              ) : null}
              <Button variant="link" onClick={() => setSelected(new Set())}>
                Clear selection
              </Button>
              {canReview && !acceptable ? (
                <span id="bulk-accept-hint" className="text-caption text-muted">
                  Accept selected works when every item is synced, pending,
                  inside the radius and within accuracy. Open the others to
                  review them one by one.
                </span>
              ) : null}
            </div>
          ) : null}

          {exportJob ? (
            <ExportStatus
              job={exportJob}
              onDownload={() =>
                download.mutate(exportJob.exportId, {
                  onError: (e) =>
                    toast.error(
                      isApiError(e)
                        ? e.message
                        : "The download couldn’t be opened.",
                    ),
                })
              }
              downloading={download.isPending}
            />
          ) : null}

          {gallery.isPending ? (
            <div
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              aria-busy="true"
              aria-label="Loading evidence"
            >
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} style={{ height: 200 }} />
              ))}
            </div>
          ) : equipmentItems.length === 0 && attendanceItems.length === 0 ? (
            hasFilters ? (
              <div className="stack items-center gap-2 p-6 text-center">
                <p>No evidence matches these filters.</p>
                <Button
                  variant="link"
                  onClick={() =>
                    setParams(new URLSearchParams(), { replace: true })
                  }
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="drop stack items-center gap-1 p-6 text-center">
                <ImageOff aria-hidden className="size-6" />
                <h2 className="text-body font-bold">
                  No evidence received yet
                </h2>
                <small className="text-muted">
                  Items appear here after the field app syncs them.
                </small>
              </div>
            )
          ) : equipmentItems.length ? (
            <ul
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              aria-label="Evidence"
            >
              {equipmentItems.map((item) => (
                <EvidenceTile
                  key={item.assetId}
                  item={item}
                  href={`/jobs/${jobId}/photos/${item.assetId}`}
                  from={tileFrom}
                  selecting={selecting || selected.size > 0}
                  selected={selected.has(item.assetId)}
                  onToggle={() => toggle(item.assetId)}
                />
              ))}
            </ul>
          ) : (
            <p className="text-muted">
              No equipment or site evidence{" "}
              {hasFilters ? "matches these filters" : "received yet"}.
            </p>
          )}
          {gallery.hasNextPage ? (
            <div className="row justify-center">
              <Button
                onClick={() => void gallery.fetchNextPage()}
                pending={gallery.isFetchingNextPage}
                pendingLabel="Loading…"
              >
                Load more
              </Button>
            </div>
          ) : null}
        </div>
      </Panel>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Panel title="Serial register">
          {serialLines.length ? (
            <KeyValueList>
              {serialLines.map((l) => (
                <KeyValue
                  key={l.equipmentLineId}
                  label={
                    l.productLabel
                      ? `${l.taskLabel} • ${l.productLabel}`
                      : l.taskLabel
                  }
                  value={
                    <span
                      className={l.captured < l.required ? "red" : undefined}
                    >
                      {`${l.captured} / ${l.required}`}
                      {l.duplicates
                        ? ` • ${l.duplicates} duplicate${l.duplicates === 1 ? "" : "s"}`
                        : ""}
                    </span>
                  }
                />
              ))}
            </KeyValueList>
          ) : (
            <p className="text-muted">
              {gallery.isPending
                ? "Loading…"
                : "No serials are required on this job."}
            </p>
          )}
        </Panel>
        <MissingTiles
          jobId={jobId}
          missing={missing}
          auditAvailable={routeExists(`/jobs/${jobId}/audit`)}
          requirementsAvailable={routeExists(`/jobs/${jobId}/requirements`)}
        />
      </div>

      {attendanceItems.length || attendanceMissing.length ? (
        <section className="stack gap-3" aria-labelledby="attendance-heading">
          <h2 id="attendance-heading" className="text-h2">
            Installer attendance
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ul className="contents" aria-label="Installer attendance">
              {attendanceItems.map((item) => (
                <EvidenceTile
                  key={item.assetId}
                  item={item}
                  href={`/jobs/${jobId}/photos/${item.assetId}`}
                  from={tileFrom}
                  selecting={selecting || selected.size > 0}
                  selected={selected.has(item.assetId)}
                  onToggle={() => toggle(item.assetId)}
                  installerName={
                    multipleInstallers ? item.capturedByName : null
                  }
                />
              ))}
            </ul>
            <MissingTiles
              jobId={jobId}
              missing={attendanceMissing}
              auditAvailable={routeExists(`/jobs/${jobId}/audit`)}
              requirementsAvailable={routeExists(`/jobs/${jobId}/requirements`)}
              attendance
              label="Missing attendance"
            />
          </div>
          {attendanceGallery.hasNextPage ? (
            <div className="row justify-center">
              <Button
                onClick={() => void attendanceGallery.fetchNextPage()}
                pending={attendanceGallery.isFetchingNextPage}
                pendingLabel="Loading…"
              >
                Load more attendance
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function EvidenceTile({
  item,
  href,
  from,
  selecting,
  selected,
  onToggle,
  installerName = null,
}: {
  item: GalleryItem;
  href: string;
  from: string;
  selecting: boolean;
  selected: boolean;
  onToggle: () => void;
  /** Attendance tiles on jobs with more than one installer append "• {installer name}". */
  installerName?: string | null;
}) {
  const suffix = REVIEW_SUFFIX[item.reviewStatus];
  const distance =
    item.distanceM === null ? "No distance" : metres(item.distanceM);
  const overlay = item.integrityOk ? (
    <StatusPill
      domain="location"
      value={item.overlayState}
      params={item.radiusM !== null ? { radius: item.radiusM } : undefined}
    />
  ) : (
    <Pill tone="r" icon={AlertCircle}>
      Integrity check failed
    </Pill>
  );
  return (
    <li className="stack gap-2">
      <div className="relative">
        <Link
          to={href}
          state={{ from }}
          aria-label={`Open ${item.caption}`}
          className="block"
        >
          <Photo
            src={item.previewUrl}
            alt={item.caption}
            height={152}
            overlay={overlay}
            unavailableText={
              item.previewUrl ? "Photo unavailable" : "Preview being prepared"
            }
          />
        </Link>
        {selecting ? (
          <span className="absolute right-2 top-2 rounded bg-surface p-1">
            <Checkbox
              aria-label={`Select ${item.caption}`}
              checked={selected}
              onChange={onToggle}
            />
          </span>
        ) : null}
      </div>
      <div className="between gap-2">
        <span className="stack gap-0">
          <b>{item.caption}</b>
          <small className="text-muted">
            {`${timePart(item.capturedAtLocal)} • ${distance}`}
            {suffix ? ` • ${suffix}` : ""}
            {installerName ? ` • ${installerName}` : ""}
          </small>
        </span>
        <Link
          to={href}
          state={{ from }}
          className="icon-link"
          aria-label={`Open ${item.caption} in the viewer`}
        >
          <Maximize2 aria-hidden className="size-4" />
        </Link>
      </div>
    </li>
  );
}

function MissingTiles({
  jobId,
  missing,
  auditAvailable,
  requirementsAvailable,
  attendance = false,
  label = "Missing evidence",
}: {
  jobId: string;
  missing: MissingSlot[];
  auditAvailable: boolean;
  requirementsAvailable: boolean;
  /** Attendance tiles are time-sensitive: a missing selfie is held for compliance review, never re-requested (C13). */
  attendance?: boolean;
  label?: string;
}) {
  if (!missing.length) return null;
  const tile = (
    key: string,
    title: string,
    note: string,
    to: string | null,
  ) => (
    <li key={key} className="drop stack items-center gap-1 p-4 text-center">
      <AlertCircle aria-hidden className="size-5 text-red" />
      <h2 className="text-body font-bold">{title}</h2>
      {to ? (
        <Link to={to} className="link text-caption">
          {note}
        </Link>
      ) : (
        <small className="text-muted">{note}</small>
      )}
    </li>
  );
  const slotTitle = (m: MissingSlot) =>
    m.slotLabel ?? `${m.taskLabel} ${String(m.slotNo).padStart(2, "0")}`;
  if (missing.length > MAX_MISSING_TILES) {
    return (
      <ul className="contents" aria-label={label}>
        {tile(
          "many",
          `${missing.length} items missing`,
          "Review requirements",
          requirementsAvailable ? `/jobs/${jobId}/requirements` : null,
        )}
      </ul>
    );
  }
  return (
    <ul className="contents" aria-label={label}>
      {missing.map((m) =>
        m.historic || attendance
          ? tile(
              `${m.taskId}:${m.slotNo}`,
              m.stageLabel,
              "Held for compliance review",
              auditAvailable
                ? `/jobs/${jobId}/audit?taskId=${m.taskId}&mode=escalate`
                : null,
            )
          : tile(
              `${m.taskId}:${m.slotNo}`,
              slotTitle(m),
              "Request missing evidence",
              auditAvailable
                ? `/jobs/${jobId}/audit?taskId=${m.taskId}&slots=${String(m.slotNo).padStart(2, "0")}`
                : null,
            ),
      )}
    </ul>
  );
}

function ExportStatus({
  job,
  onDownload,
  downloading,
}: {
  job: {
    exportId: string;
    status: string;
    assetCount: number;
    failureReason: string | null;
    expiresAt: string | null;
  };
  onDownload: () => void;
  downloading: boolean;
}) {
  if (job.status === "ready") {
    return (
      <Alert
        tone="g"
        title="Originals ready"
        actions={
          <Button icon={Download} onClick={onDownload} pending={downloading}>
            Download ZIP
          </Button>
        }
      >
        {`${job.assetCount} original${job.assetCount === 1 ? "" : "s"} with metadata. Each download is logged and the link expires.`}
      </Alert>
    );
  }
  if (job.status === "failed" || job.status === "expired") {
    return (
      <Alert
        tone="r"
        title={job.status === "failed" ? "Export failed" : "Export expired"}
      >
        {job.failureReason ?? "Select the items again and start a new export."}
      </Alert>
    );
  }
  return (
    <Alert tone="b" title="Preparing originals" live="polite">
      {`Packing ${job.assetCount} original${job.assetCount === 1 ? "" : "s"}…`}
    </Alert>
  );
}
