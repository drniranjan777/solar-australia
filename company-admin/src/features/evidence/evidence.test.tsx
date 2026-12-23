import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { createApiClient } from "@solara/api-client";
import { ApiProvider, AuthProvider } from "@solara/api-client/react";
import { ToastProvider } from "@solara/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  EvidenceReviewPage,
  EvidenceViewerResponse,
  GalleryItem,
  GalleryResponse,
} from "./api";
import evidence from "./index";

vi.mock("@solara/web-auth", () => ({
  useStepUp:
    () =>
    <T,>(action: () => Promise<T>) =>
      action(),
  isStepUpCancelled: () => false,
  StepUpProvider: ({ children }: { children: ReactNode }) => children,
}));
// The workspace header is the jobs feature's; the tab content renders in its outlet.
vi.mock("../jobs/workspace/WorkspaceLayout", () => ({
  default: () => <Outlet />,
}));
vi.mock("../maps/CaptureMap", () => ({
  default: ({ label }: { label: string }) => (
    <div role="img" aria-label={label} />
  ),
  SITE_COLOUR: "#fe9110",
  CAMERA_COLOUR: "#326af1",
}));

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
  headers: Headers;
}
const calls: Call[] = [];
const state = {
  permissions: ["jobs.read", "evidence.review", "evidence.view_original"],
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const me = () => ({
  user: {
    id: "u-nina",
    email: "nina@example.test",
    firstName: "Nina",
    lastName: "Patel",
    initials: "NP",
    mobile: null,
    mfaEnabled: true,
  },
  surface: "company",
  company: {
    id: "c-1",
    code: "AU-042",
    tradingName: "Bayline Solar",
    status: "active",
    restricted: false,
    timezone: "Australia/Melbourne",
  },
  membership: { id: "m-nina", roles: [] },
  platformRole: null,
  permissions: state.permissions.map((code) => ({ code, scope: "company" })),
  companies: [],
  session: {
    id: "s1",
    expiresAt: "2099-12-18T10:00:00Z",
    stepUpUntil: null,
    idleMinutes: 30,
    webMfaEnabled: true,
  },
  environment: "staging",
  timezone: "Australia/Melbourne",
});

function item(overrides: Partial<GalleryItem> = {}): GalleryItem {
  return {
    assetId: "a-1",
    reference: "IMG-1001-01",
    caption: "Module 05 • 250384761029",
    kind: "photo",
    taskId: "t-1",
    taskCode: "BAT-02",
    taskLabel: "Battery module serials",
    stage: "equipment",
    stageLabel: "Equipment",
    slotNo: 5,
    slotLabel: "Module 05",
    capturedAt: "2026-12-17T23:42:00Z",
    capturedAtLocal: "18 Dec 2026, 10:42 AEDT",
    capturedByName: "Leo Chen",
    distanceM: 17.6,
    radiusM: 50,
    locationStatus: "ok",
    overlayState: "synced",
    reviewStatus: "pending",
    restrictedReason: null,
    flags: [],
    integrityOk: true,
    serial: "250384761029",
    previewUrl: null,
    rowVersion: 1,
    ...overrides,
  };
}

const serialRegister = {
  lines: [
    {
      equipmentLineId: "e-1",
      category: "battery",
      productLabel: "Alpha BAT 5",
      taskId: "t-1",
      taskLabel: "Battery modules",
      required: 6,
      captured: 5,
      accepted: 4,
      missing: 1,
      duplicates: 0,
      serials: [],
    },
  ],
  required: 6,
  captured: 5,
  accepted: 4,
  timezone: "Australia/Melbourne",
};

function gallery(overrides: Partial<GalleryResponse> = {}): GalleryResponse {
  return {
    items: [
      item(),
      item({
        assetId: "a-2",
        reference: "IMG-1001-02",
        caption: "Property overview",
        overlayState: "out_of_range",
        locationStatus: "out_of_range",
        distanceM: 1200,
        serial: null,
      }),
    ],
    nextCursor: null,
    counts: {
      total: 2,
      pendingReview: 2,
      accepted: 0,
      flagged: 0,
      restricted: 0,
      locationAttention: 1,
    },
    missingSlots: [
      {
        taskId: "t-1",
        taskCode: "BAT-02",
        taskLabel: "Battery modules",
        slotNo: 6,
        slotLabel: "Module 06",
        stageLabel: "Equipment",
        historic: false,
      },
    ],
    serialRegister,
    filters: {
      stages: [{ value: "equipment", label: "Equipment" }],
      installers: [{ value: "u-leo", label: "Leo Chen" }],
      tasks: [],
      equipmentLines: [],
    },
    timezone: "Australia/Melbourne",
    sitePinConfirmed: true,
    canReview: true,
    canViewOriginal: true,
    jobVersion: 3,
    ...overrides,
  };
}

const allowed = { allowed: true, reason: null };
function viewer(
  overrides: Partial<EvidenceViewerResponse> = {},
): EvidenceViewerResponse {
  return {
    assetId: "a-1",
    reference: "IMG-1001-01",
    title: "Battery module 05",
    caption: "Module 05 • 250384761029",
    kind: "photo",
    job: {
      id: "j-1",
      jobNumber: "SL-1048",
      status: "in_review",
      version: 3,
      locked: false,
    },
    task: {
      id: "t-1",
      code: "BAT-02",
      label: "Battery modules",
      stage: "equipment",
      stageLabel: "Equipment",
      groupLabel: null,
      evidenceType: "serial",
      status: "submitted",
      requiredQuantity: 6,
      acceptedQuantity: 4,
    },
    slot: { slotNo: 5, label: "Module 05" },
    capture: {
      captureSource: "in_app_camera",
      methodLabel: "In-app camera",
      deviceCapturedAt: "2026-12-17T23:42:00Z",
      deviceLocalTime: "2026-12-18T10:42:00+11:00",
      capturedAtLocal: "18 Dec 2026, 10:42 AEDT",
      serverReceivedAt: "2026-12-17T23:42:05Z",
      serverReceivedAtLocal: "18 Dec 2026, 10:42 AEDT",
      clockDriftS: 5,
      capturedByName: "Leo Chen",
      deviceLabel: "Pixel 8",
      appVersion: "1.0.0",
      connectivity: "online",
      cameraFacing: "rear",
      widthPx: 4000,
      heightPx: 3000,
      contentType: "image/jpeg",
      byteSize: 2_100_000,
    },
    location: {
      status: "ok",
      reason: null,
      latitude: -37.90923,
      longitude: 144.99252,
      accuracyM: 6,
      fixAgeS: 2,
      fixAt: null,
      provider: "gps",
      mock: false,
      siteLatitude: -37.9091,
      siteLongitude: 144.9924,
      sitePinVersion: 1,
      distanceM: 17.6,
      deviceDistanceM: 17.4,
      radiusM: 50,
      accuracyLimitM: 20,
      maxFixAgeS: 30,
      withinRadius: true,
      exceptionAccepted: false,
    },
    integrity: { sha256: "ab", deviceSha256: "ab", matches: true },
    serial: null,
    attempts: [
      {
        attemptId: "at-1",
        attemptNo: 1,
        label: "01 / original",
        status: "submitted",
        assetId: "a-1",
        assetReference: "IMG-1001-01",
        reviewStatus: "pending",
        capturedAt: null,
        capturedAtLocal: "18 Dec 2026, 10:42 AEDT",
        current: true,
      },
    ],
    decisions: [],
    reviewStatus: "pending",
    reviewNote: null,
    reviewedByName: null,
    reviewedAt: null,
    overlayState: "synced",
    restrictedReason: null,
    restrictedReasonLabel: null,
    restrictedReleased: false,
    flags: [],
    supersededByAssetId: null,
    previewUrl: null,
    previewExpiresAt: null,
    previousAssetId: null,
    nextAssetId: "a-2",
    allowed: {
      accept: allowed,
      flag: allowed,
      release: { allowed: false, reason: "Not held for restricted review." },
      viewOriginal: allowed,
      export: allowed,
    },
    rowVersion: 4,
    timezone: "Australia/Melbourne",
    ...overrides,
  };
}

const reviewPage: EvidenceReviewPage = {
  items: [
    {
      jobId: "j-1",
      jobNumber: "SL-1048",
      reference: "BL-2041",
      customerName: "Amelia Park",
      siteAddress: "18 Linden Rd, Brighton",
      jobType: "PVB",
      pvCapacityKw: 11,
      estimatedStcs: null,
      required: 10,
      received: 9,
      accepted: 8,
      pendingReview: 1,
      flagged: 1,
      restricted: 0,
      locationFlags: 0,
      duplicateSerials: 0,
      status: "in_review",
      installationDate: "2026-12-18",
      installerNames: "Leo Chen",
    },
  ],
  page: 1,
  pageSize: 25,
  total: 1,
  counts: { needs_review: 1, flagged: 1, missing: 1, complete: 0, all: 3 },
  installers: [{ value: "u-leo", label: "Leo Chen" }],
  timezone: "Australia/Melbourne",
};

let currentGallery = gallery();
let currentAttendance = gallery({ items: [], missingSlots: [] });
let currentViewer = viewer();

const fakeFetch: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, "");
  const text =
    request.method === "GET" || request.method === "DELETE"
      ? ""
      : await request.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({
    method: request.method,
    path,
    query: url.searchParams,
    body,
    headers: request.headers,
  });
  const m = request.method;
  if (path === "/auth/refresh")
    return json({ accessToken: "access-token", expiresIn: 900 });
  if (path === "/auth/me") return json(me());
  if (path === "/jobs/j-1/evidence" && m === "GET")
    return json(
      url.searchParams.get("section") === "attendance"
        ? currentAttendance
        : currentGallery,
    );
  if (path === "/jobs/j-1/evidence/bulk-decisions" && m === "POST")
    return json({
      bulkDecisionId: "b-1",
      accepted: [body.assetIds[0]],
      skipped: body.assetIds
        .slice(1)
        .map((id: string) => ({ assetId: id, reason: "location_exception" })),
    });
  if (path === "/jobs/j-1/evidence/exports" && m === "POST") {
    return json(
      {
        exportId: "x-1",
        status: "queued",
        assetCount: body.assetIds.length,
        includeMetadata: true,
        byteSize: null,
        sha256: null,
        expiresAt: null,
        failureReason: null,
        downloadCount: 0,
        createdAt: "2026-12-19T00:00:00Z",
      },
      202,
    );
  }
  if (path === "/jobs/j-1/evidence/exports/x-1") {
    return json({
      exportId: "x-1",
      status: "ready",
      assetCount: 2,
      includeMetadata: true,
      byteSize: 1000,
      sha256: "ff",
      expiresAt: "2026-12-22T00:00:00Z",
      failureReason: null,
      downloadCount: 0,
      createdAt: "2026-12-19T00:00:00Z",
    });
  }
  if (path === "/jobs/j-1/evidence/a-1" && m === "GET")
    return json(currentViewer);
  if (path === "/jobs/j-1/evidence/a-1/decisions" && m === "POST") {
    currentViewer = viewer({
      reviewStatus: body.decision === "accept" ? "accepted" : "flagged",
      rowVersion: 5,
    });
    return json({
      assetId: "a-1",
      reviewStatus: currentViewer.reviewStatus,
      rowVersion: 5,
      restrictedReason: null,
      restrictedReleased: false,
      task: {
        id: "t-1",
        status: "submitted",
        acceptedQuantity: 5,
        requiredQuantity: 6,
      },
    });
  }
  if (path === "/jobs/j-1/evidence/other")
    return json(
      {
        statusCode: 404,
        code: "NOT_FOUND",
        message: "Evidence not found.",
        requestId: "req-x",
      },
      404,
    );
  if (path === "/evidence-review") return json(reviewPage);
  return json(
    {
      statusCode: 404,
      code: "NOT_FOUND",
      message: "Not found",
      requestId: "req-x",
    },
    404,
  );
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [...evidence.routes, { path: "*", element: <p>Elsewhere</p> }],
    { initialEntries: [path] },
  );
  const client = createApiClient({
    surface: "company",
    clientApp: "company-admin",
    fetch: fakeFetch,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    createElement(
      ApiProvider,
      { client, queryClient },
      createElement(
        AuthProvider,
        null,
        createElement(
          ToastProvider,
          null,
          createElement(RouterProvider, { router }),
        ),
      ),
    ),
  );
  return router;
}
const last = (method: string, path: string) =>
  calls
    .filter(
      (c) =>
        c.method === method &&
        c.path === path &&
        c.query.get("section") !== "attendance",
    )
    .at(-1);

beforeEach(() => {
  calls.length = 0;
  currentGallery = gallery();
  currentAttendance = gallery({ items: [], missingSlots: [] });
  currentViewer = viewer();
  state.permissions = [
    "jobs.read",
    "evidence.review",
    "evidence.view_original",
  ];
});

describe("C13 gallery", () => {
  it("shows tiles with time and rounded distance, the location pill, serial register and missing slots", async () => {
    renderAt("/jobs/j-1/photos?stage=equipment");
    expect(
      await screen.findByText("Module 05 • 250384761029"),
    ).toBeInTheDocument();
    expect(screen.getByText("10:42 AEDT • 18 m")).toBeInTheDocument();
    expect(screen.getByText("Outside 50 m")).toBeInTheDocument();
    expect(screen.getByText("Synced")).toBeInTheDocument();
    expect(screen.getByText("5 / 6")).toHaveClass("red");
    expect(
      screen.getByRole("heading", { name: "Module 06" }),
    ).toBeInTheDocument();
    expect(last("GET", "/jobs/j-1/evidence")!.query.get("stage")).toBe(
      "equipment",
    );
    expect(last("GET", "/jobs/j-1/evidence")!.query.get("limit")).toBe("24");
    expect(
      screen.getByRole("link", { name: "Open Module 05 • 250384761029" }),
    ).toHaveAttribute("href", "/jobs/j-1/photos/a-1");
  });

  it("accepts a selection in bulk only when every item is green and reports skipped ones", async () => {
    const user = userEvent.setup();
    renderAt("/jobs/j-1/photos");
    await user.click(await screen.findByRole("button", { name: "Select all" }));
    const accept = screen.getByRole("button", { name: "Accept selected" });
    expect(accept).toBeDisabled();
    await user.click(
      screen.getByRole("checkbox", { name: "Select Property overview" }),
    );
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Accept selected" }));
    await waitFor(() =>
      expect(last("POST", "/jobs/j-1/evidence/bulk-decisions")).toBeDefined(),
    );
    const call = last("POST", "/jobs/j-1/evidence/bulk-decisions")!;
    expect(call.body).toEqual({ assetIds: ["a-1"], decision: "accept" });
    expect(call.headers.get("Idempotency-Key")).toBeTruthy();
    expect(await screen.findByText("1 item accepted")).toBeInTheDocument();
  });

  it("exports originals and offers the download when ready", async () => {
    const user = userEvent.setup();
    renderAt("/jobs/j-1/photos");
    await user.click(await screen.findByRole("button", { name: "Select all" }));
    await user.click(
      screen.getByRole("button", { name: "Download originals" }),
    );
    await waitFor(() =>
      expect(last("POST", "/jobs/j-1/evidence/exports")!.body).toEqual({
        assetIds: ["a-1", "a-2"],
        includeMetadata: true,
      }),
    );
    expect(
      await screen.findByRole("button", { name: "Download ZIP" }),
    ).toBeInTheDocument();
  });

  it("hides selection without review or original permissions", async () => {
    state.permissions = ["jobs.read", "evidence.return"];
    renderAt("/jobs/j-1/photos");
    expect(await screen.findByText("Property overview")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Select all" }),
    ).not.toBeInTheDocument();
  });

  it("splits installer attendance selfies into their own section with installer names and held tiles", async () => {
    currentGallery = gallery({
      filters: {
        stages: [],
        installers: [
          { value: "u-leo", label: "Leo Chen" },
          { value: "u-mia", label: "Mia Patel" },
        ],
        tasks: [],
        equipmentLines: [],
      },
    });
    currentAttendance = gallery({
      items: [
        item({
          assetId: "a-9",
          reference: "IMG-1001-09",
          caption: "Installer at property",
          kind: "selfie",
          taskCode: "ARR-01",
          stage: "arrival",
          serial: null,
          capturedAtLocal: "18 Dec 2026, 08:37 AEDT",
        }),
      ],
      missingSlots: [
        {
          taskId: "t-mid",
          taskCode: "MID-01",
          taskLabel: "Mid-stage selfie",
          slotNo: 2,
          slotLabel: null,
          stageLabel: "Mid-stage • rails",
          historic: false,
        },
      ],
    });
    renderAt("/jobs/j-1/photos");
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Installer attendance",
      }),
    ).toBeInTheDocument();
    const section = screen.getByRole("list", { name: "Installer attendance" });
    expect(
      within(section).getByText("Installer at property"),
    ).toBeInTheDocument();
    expect(
      within(section).getByText("08:37 AEDT • 18 m • Leo Chen"),
    ).toBeInTheDocument();
    const held = screen.getByRole("list", { name: "Missing attendance" });
    expect(
      within(held).getByRole("heading", { name: "Mid-stage • rails" }),
    ).toBeInTheDocument();
    expect(
      within(held).getByText("Held for compliance review"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Evidence" })).queryByText(
        "Installer at property",
      ),
    ).not.toBeInTheDocument();
    expect(
      calls.some(
        (c) =>
          c.path === "/jobs/j-1/evidence" &&
          c.query.get("section") === "equipment",
      ),
    ).toBe(true);
  });

  it("shows the empty state and the no-results state", async () => {
    currentGallery = gallery({ items: [], missingSlots: [] });
    renderAt("/jobs/j-1/photos");
    expect(
      await screen.findByText("No evidence received yet"),
    ).toBeInTheDocument();
  });

  it("shows the no-results state with filters", async () => {
    currentGallery = gallery({ items: [], missingSlots: [] });
    renderAt("/jobs/j-1/photos?status=flagged");
    expect(
      await screen.findByText("No evidence matches these filters."),
    ).toBeInTheDocument();
  });
});

describe("evidence viewer", () => {
  it("shows capture, location and attempt details", async () => {
    renderAt("/jobs/j-1/photos/a-1");
    expect(
      await screen.findByRole("heading", { name: "Battery module 05" }),
    ).toBeInTheDocument();
    expect(screen.getByText("In-app camera")).toBeInTheDocument();
    expect(screen.getByText("18 m")).toBeInTheDocument();
    expect(screen.getByText("±6 m")).toBeInTheDocument();
    expect(screen.getByText("−37.909230, 144.992520")).toBeInTheDocument();
    expect(screen.getAllByText("01 / original")).toHaveLength(2);
    expect(
      await screen.findByRole("img", {
        name: "Map: camera 18 m from the site pin",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/jobs/j-1/photos/a-2",
    );
    // The workspace owns the page h1; the viewer title is a section heading.
    expect(
      screen.getByRole("heading", { level: 2, name: "Battery module 05" }),
    ).toBeInTheDocument();
  });

  it("shows who accepted the item and opens the photo larger", async () => {
    currentViewer = viewer({
      reviewStatus: "accepted",
      reviewedByName: "Nina Patel",
      reviewedAt: "2026-12-18T01:00:00Z",
      previewUrl: "https://files.example.test/preview/a-1.jpg",
      decisions: [
        {
          decision: "accept",
          reviewerName: "Nina Patel",
          decidedAt: "2026-12-18T01:00:00Z",
          decidedAtLocal: "18 Dec 2026, 12:00 AEDT",
          reasonCode: null,
          note: null,
          bulk: false,
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/jobs/j-1/photos/a-1");
    expect(
      await screen.findByText(
        "Accepted by Nina Patel • 18 Dec 2026, 12:00 AEDT",
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View larger" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("img")).toHaveAttribute(
      "src",
      "https://files.example.test/preview/a-1.jpg",
    );
  });

  it("accepts a green capture with the row version", async () => {
    const user = userEvent.setup();
    renderAt("/jobs/j-1/photos/a-1");
    await user.click(
      await screen.findByRole("button", { name: "Accept photo" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Accept photo" }),
    );
    await waitFor(() =>
      expect(last("POST", "/jobs/j-1/evidence/a-1/decisions")).toBeDefined(),
    );
    expect(
      last("POST", "/jobs/j-1/evidence/a-1/decisions")!.body,
    ).toMatchObject({ decision: "accept", expectedVersion: 4 });
    expect(await screen.findByText("Photo accepted")).toBeInTheDocument();
  });

  it("requires a 10–500 character note to accept a capture outside the radius", async () => {
    currentViewer = viewer({
      location: {
        ...viewer().location,
        status: "out_of_range",
        withinRadius: false,
        distanceM: 1200,
      },
      allowed: {
        ...viewer().allowed,
        accept: { allowed: true, reason: null, noteRequired: true },
      },
    });
    const user = userEvent.setup();
    renderAt("/jobs/j-1/photos/a-1");
    expect(await screen.findByText("Outside 50 m")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Accept photo" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByRole("textbox", { name: /Reviewer note/ }),
      "short",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Accept photo" }),
    );
    expect(
      await within(dialog).findByText("Enter a note of 10–500 characters."),
    ).toBeInTheDocument();
    expect(last("POST", "/jobs/j-1/evidence/a-1/decisions")).toBeUndefined();
    await user.type(
      within(dialog).getByRole("textbox", { name: /Reviewer note/ }),
      " — installer was on the rear shed roof.",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Accept photo" }),
    );
    await waitFor(() =>
      expect(
        last("POST", "/jobs/j-1/evidence/a-1/decisions")!.body,
      ).toMatchObject({
        decision: "accept",
        confirmations: ["location_exception_reviewed"],
      }),
    );
  });

  it("flags with a reason", async () => {
    const user = userEvent.setup();
    renderAt("/jobs/j-1/photos/a-1");
    await user.click(await screen.findByRole("button", { name: "Flag issue" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(
      within(dialog).getByRole("combobox", { name: /Reason/ }),
      "blurred",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Flag issue" }),
    );
    await waitFor(() =>
      expect(
        last("POST", "/jobs/j-1/evidence/a-1/decisions")!.body,
      ).toMatchObject({ decision: "flag", reasonCode: "blurred" }),
    );
  });

  it("holds restricted captures with the reason and disables Accept", async () => {
    currentViewer = viewer({
      overlayState: "restricted_review",
      restrictedReason: "job_version_changed",
      restrictedReasonLabel: "Captured while job details changed offline",
      allowed: {
        ...viewer().allowed,
        accept: {
          allowed: false,
          reason: "Release it from restricted review first.",
        },
        release: allowed,
      },
    });
    renderAt("/jobs/j-1/photos/a-1");
    expect(
      await screen.findByText(
        "Captured while job details changed offline. It is held for review and was not merged automatically.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept photo" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Release for review" }),
    ).toBeInTheDocument();
  });

  it("hides decisions on a locked job and shows not found for another company’s id", async () => {
    currentViewer = viewer({ job: { ...viewer().job, locked: true } });
    renderAt("/jobs/j-1/photos/a-1");
    expect(
      await screen.findByText(
        "Job SL-1048 is approved and locked. Decisions are closed.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Accept photo" }),
    ).not.toBeInTheDocument();
  });

  it("shows not found for an unknown id", async () => {
    renderAt("/jobs/j-1/photos/other");
    expect(
      await screen.findByRole("link", { name: "Back to gallery" }),
    ).toBeInTheDocument();
  });
});

describe("UI-CA-06 evidence review", () => {
  it("lists jobs with evidence progress, flags and tab counts; links to the job", async () => {
    renderAt("/evidence?tab=flagged");
    expect(await screen.findByText("SL-1048")).toBeInTheDocument();
    expect(screen.getByText("8 of 10")).toBeInTheDocument();
    expect(screen.getByText("1 missing")).toBeInTheDocument();
    expect(screen.getByText("1 flagged")).toBeInTheDocument();
    expect(screen.getByText("1 pending")).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(last("GET", "/evidence-review")!.query.get("tab")).toBe("flagged");
    expect(
      screen.getByRole("link", { name: "View evidence for SL-1048" }),
    ).toHaveAttribute("href", "/jobs/j-1/photos?status=flagged");
    expect(screen.getByRole("link", { name: "Review queue" })).toHaveAttribute(
      "href",
      "/review-queue",
    );
  });
});
