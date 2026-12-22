# Company Admin — group 1: shell, dashboard, STC jobs, new-job wizard, schedule, customers and catalogue

Build-ready specification • BRD v3.0 (17 Dec 2026) • en-AU • Company Admin web portal `/company-admin` (React + Vite + TypeScript + Tailwind) • NestJS REST `/api/v1` • PostgreSQL (Drizzle schema in `backend/src/database/schema`).

- **Assigned v3 screens:** C01, C02, C03, C04, C05, C06, C07, C08, C31, C32, C33, C38.
- **Assigned UI-folder files:** `01-Company-Admin/01-Dashboard.jpg`, `02-STC-Jobs.jpg`, `03-Customers.jpg`, `04-Installation-Team.jpg`, `05-Equipment-Catalogue.jpg`; `03-Job-Workflow/01-Create-Job.jpg`.
- **Also owned here** (named by the sibling specs): the Company Admin app shell and sidebar (§0.1), global job/customer search (header ⌘K), and the company read-only Equipment catalogue `/catalogue` (UI-CA-05).
- **Not covered here:** job workspace C09–C20, C30, C34, C39–C45 (`company-admin-2.md`); billing, team, roles, reports, settings, notifications, support C21–C29, C35–C37, C46–C51 (`company-admin-3.md`). Links into them use the routes from the task brief.
- "BRD pN" = the page whose footer reads "FOR REVIEW / N" in `docs/reference/BRD_v3_text.txt`. "T0n" = `docs/reference/Acceptance_tests.csv`.

Source paths used below:
- HTML (primary visual and copy source): `G:/Client-Project/Solar/STC-SOLAR_Aus/docs/design/screens/<ID>.html`
- JPEG renders: `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/03_Screens/02_Company_Admin/<ID>_<Name>.jpg`
- UI folder: `G:/Client-Project/Solar/Solara_Admin_UI_JPEG/<folder>/<file>.jpg`
- Prototype behaviour: `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/02_Prototype/assets/demo.js`
- Styles and tokens: `docs/design/prototype-style.css`, `docs/reference/Design_tokens.json`; task codes: `docs/reference/Task_matrix.csv`
- Existing backend: `backend/src/common/auth/permissions.ts`, `backend/src/database/schema/{identity,master,work,evidence,commercial,outputs,platform}.ts`, `backend/src/common/errors/app-errors.ts`, `backend/src/common/utils/{dates,money,geo}.ts`

All names, addresses, phone numbers, prices, serials and counts in the designs are sample data served by the API. Nothing below is a constant unless it is marked "static copy". Useful samples are listed in "Seed data worth reproducing".

---

## 0. Shared foundations

### 0.1 App shell, navigation and global search (owned by this group)
- **Frame.** `AppShell` = sidebar (`aside`, 233 px, bg `#102d37`) + main area (header 72 px white; page bg `#f2f6f7`). From 1024 px up, the header `panel-left` button toggles a 72 px icon rail (state kept in `localStorage`). Below 1024 px the sidebar becomes an off-canvas drawer that the same button opens.
- **Sidebar** (v3 items plus the UI-folder modules that v3 lacks; same order as `company-admin-2.md` §1.1):
  - Logo "Solara" (`data-logo="solara-sun"`) → `/dashboard`.
  - Org card (`building-2`): `company.tradingName` bold ("Bayline Solar") + small role label ("Company Admin" = the membership's primary role name). It becomes a company switcher only when the user has more than one active membership (see UI-CA-01).
  - Eyebrow "Workspace":
    - Dashboard (`layout-dashboard`) `/dashboard`
    - STC jobs (`briefcase-business`) `/jobs`
    - Schedule (`calendar-days`) `/schedule`
    - Customers (`contact-round`) `/customers`
    - Review queue (`clipboard-check`) `/review-queue`
    - Evidence review (`images`) `/evidence`
    - Signatures (`signature`) `/signatures`
    - Documents (`files`) `/documents`
    - Audit issues (`flag`) `/audit-issues`
    - Notifications (`bell`) `/notifications`
  - Eyebrow "Management":
    - Team members (`users`) `/team`
    - Roles & access (`shield-check`) `/roles`
    - Equipment catalogue (`boxes`) `/catalogue`
    - STC calculator (`calculator`) `/calculator`
    - Billing (`wallet-cards`) `/billing`
    - Reports (`chart-no-axes-combined`) `/reports`
    - Activity (`history`) `/activity`
    - Settings (`settings-2`) `/settings`
  - User block: avatar initials ("NP"), name ("Nina Patel"), small "Administrator" (`membership.jobTitle`, falling back to the role name) → `/settings/security`.
  - Items are hidden, not disabled, when the user lacks the item's read permission (§0.4). The nav list scrolls; the user block stays pinned at the bottom.
  - Active item (`.nav.on`):
    - Dashboard on `/dashboard`.
    - **STC jobs** on `/jobs`, `/jobs/filters`, `/jobs/new` and every `/jobs/:jobId/edit/*` route (as v3 C03–C08, C33, C38), and on `/jobs/:jobId/*`.
    - Schedule on `/schedule`; Customers on `/customers*`; Equipment catalogue on `/catalogue*`.
  - Non-production builds show an environment badge under the nav, styled like the eyebrow: "TEST ENVIRONMENT • AU" (from `APP_ENV`). This replaces the UI-folder "DEMO ENVIRONMENT · AU". Production shows nothing.
- **Header.**
  - Left: `panel-left` icon button (aria-label "Collapse navigation") • vertical divider • breadcrumb: company trading name (muted link → `/dashboard`) `chevron-right` page title in bold. The page title equals the v3 header text ("Installation dashboard", "STC jobs", "Job and customer", …).
  - Right: search slot `search` "Search jobs or customers…" + kbd "⌘ K" (macOS) or "Ctrl K" (other systems); bell icon button → `/notifications` (`bell-dot` when `unreadCount > 0`, aria-label "Notifications, 3 unread").
  - The prototype "All screens" link (`grid-2-x-2`) is not built.
  - Restricted company (§0.6): a global alert r sits under the header on every page.
- **Global search** (command palette; opens on a slot click, ⌘K / Ctrl K, or `/` when focus is not in a field):
  - Modal 640 px wide. Input placeholder "Search jobs or customers…". Minimum 2 characters, debounce 300 ms → `GET /api/v1/search?q=&limit=5`.
  - Two result groups:
    - "Jobs": b `jobNumber` + `name` + small "{suburb} • {installationDate}" + JobStatusPill.
    - "Customers": b display name + small "{suburb} • latest {jobNumber}".
  - Keyboard: ↑ / ↓ move, Enter opens, Esc closes (`role="combobox"` + `listbox`).
  - Opening a job → `/jobs/:jobId` (a draft opens `/jobs/:jobId/edit/{wizardStep}`). Opening a customer → `/customers/:customerId`. Footer link "See all job results" → `/jobs` with the text placed in the list search.
  - Groups are filtered by permission (`jobs.read` scope; `customers.read`). Empty: "No jobs or customers match '{q}'." Error: "Search is unavailable. Try again."
  - Search text is never kept in a recent-search history. The API redacts `q` from request logs (BRD p14 "redacted logs").

### 0.2 Formatting (BRD p13, p15)
- **Dates.**
  - Tables and key rows: "17 Dec 2026" (day zero-padded as in v3: "03 Jun 2028", "01 – 17 Dec 2026").
  - Long form: "17 December 2026" (C08 key "Date"). Dashboard sub-heading: "Thursday, 17 December 2026". Schedule sub-heading: "Thursday 17 December".
  - Date inputs: DD/MM/YYYY with a `calendar-days` button. US order ("12/16/2026", UI folder) is never accepted.
  - Date-only fields (`installationDate`, listing dates, credential expiry) travel as `YYYY-MM-DD` and are never shifted by a time zone (existing `formatAuDate` / `formatLongDate` in `common/utils/dates.ts`).
- **Times.** 24 h with the site zone abbreviation at that instant: "08:30 AEDT". Compact due times "17 Dec • 15:00" (zone in the cell `title`). The site zone is the company time zone (`companies.timezone`, `Australia/Melbourne`) until sites carry their own zone.
- **Ranges.** Same month "01 – 17 Dec 2026"; across months "28 Nov – 17 Dec 2026"; across years "28 Dec 2026 – 03 Jan 2027". Chart pills drop the year: "01 – 17 Dec".
- **Numbers.** Thousands separators ("4,862"). Counts inside sentences use words for one to ten ("Two required items", "Complete two fields").
- **Money.** Integer cents → "A$103.20" (`formatAud`). Rates under A$1 → "40¢". GST is excluded unless labelled.
- **Capacity.**
  - kW with at most 2 dp, trailing zeros trimmed: "11 kW DC", "10 kW AC", "6.6 kW". The list column "System" reads "PVB • 11 kW" (DC kW).
  - Energy "31.2 kWh"; battery unit rating "5 kWh usable"; panel rating "500 W"; DC to AC ratio 2 dp "1.10".
- **Coordinates.** 6 dp with U+2212 minus: "−37.909100", "144.992400".
- **Phones.** Stored E.164 (`+61355500110`, `+61491570006`). Shown "(03) 5550 0110" (landline) and "0491 570 006" (mobile).
- **NMI.** Masked "••••••0182" (last four shown) whenever the input is not focused, and in every read-only view.
- **Addresses.**
  - Full: "18 Linden Road, Brighton VIC 3186".
  - Short (lists): "{streetNumber} {streetName} {abbreviated type}, {suburb}" → "18 Linden Rd, Brighton". Abbreviations: Road→Rd, Street→St, Avenue→Ave, Boulevard→Blvd, Court→Ct, Crescent→Cres, Drive→Dr, Highway→Hwy, Lane→Ln, Parade→Pde, Place→Pl, Terrace→Tce.
- **Job type labels.** `PV` → "Solar PV" (tiles), "PV" (tables), "New PV installation" (C38). `PVB` → "PV + battery" (tiles, keys), "PVB" (tables).

### 0.3 Status pills (colour + Lucide icon + text; never colour alone — BRD p13)
Pill classes (prototype CSS): g `#dff5ec`/`#00654b`, y `#fff2cd`/`#805000`, r `#fdebec`/`#b02731`, b `#e6effe`/`#27579d`, n `#eef2f4`/`#506670`. A mark (icon tile) uses the same colour as its pill.

| Domain | Value → pill |
|---|---|
| Job status (lists, this group) | `draft` b `circle-dot` "Draft" • `assigned` n `minus` "Assigned" • `in_progress` b `circle-dot` "In progress" • `field_submitted` y `clock-3` "In review" • `in_review` y `clock-3` "In review" • `correction` r `alert-circle` "Correction" • `on_hold` r `alert-circle` "On hold" • `approved` g `circle-check` "Approved" • `exported` g `circle-check` "Exported" • `cancelled` n `minus` "Cancelled" |
| Autosave (wizard) | saved g `cloud-check` "Draft saved" • saving b `loader-circle` (spinning) "Saving…" • failed r `cloud-off` "Not saved" + link "Retry" • nothing yet n `minus` "Not yet saved" |
| Credential check (C07, for this job's date and type) | `verified` g `circle-check` "Verified" (small muted "Expires {date}" when within `credentialExpiryWarningDays`) • `not_required` g `circle-check` "Active" • `pending` r `alert-circle` "Pending verification" • `expired` r `alert-circle` "Expired" • `missing` r `alert-circle` "Missing" • `out_of_scope` r `alert-circle` "Out of scope" • `no_app_access` r `alert-circle` "No app access" • `not_activated` r `alert-circle` "Not activated" • `suspended` n `minus` "Suspended". Every r or n value blocks assignment. |
| Catalogue listing (C05, `/catalogue`; evaluated for a "valid on" date) | Active g `circle-check` • Expiring y `clock-3` (expires within `listingExpiringDays`, platform setting, seed 90) • Pending verification y `clock-3` • Not yet listed r `alert-circle` • Expired r `alert-circle` • Retired n `minus` |
| Snapshot (equipment line) | `valid` (no pill) • `stale` y `refresh-ccw` "Newer record" • `expired` r `alert-circle` "Not listed on {date}" |
| Dispatch check (C08) | Ready g `circle-check` • Required r `alert-circle` • Review y `clock-3` • Later n `minus` |
| Pin status (C04) | Pin not confirmed y `clock-3` • Pin confirmed • v{n} g `circle-check` • Address changed y `clock-3` "Confirm the pin again" |
| Schedule cell (C31) | booked or working b `circle-dot` • open blocker r `alert-circle` • waiting y `clock-3` • done g `circle-check` (proposed) • free n `minus` "Available" • n `minus` "Leave" / "Unavailable" |
| Model request | Open b `circle-dot` • In review y `clock-3` • Added g `circle-check` • Rejected n `minus` |
| Attention item (C01) | "Missing" r `alert-circle` • "Flagged" r `alert-circle` • "Overdue" r `alert-circle` • "Waiting" y `clock-3` • "Resend" y `clock-3` |

### 0.4 Permissions used (existing codes in `backend/src/common/auth/permissions.ts`)
Scopes: `company` = every job in the tenant; `assigned` = only jobs where the user is on the active job team. Every API call checks session tenant + permission + scope + job state (BRD p4). Platform codes (`platform.*`) can never be granted to company roles (API check + DB trigger). This portal therefore has no catalogue, template, price or rule writes.

| Code | Used for |
|---|---|
| `dashboard.read` | C01. Counts honour the user's `jobs.read` scope. |
| `jobs.read` | C02, C33, global search (jobs), C08 read-only view, links to jobs |
| `jobs.create` | "New job", `/jobs/new`, the first save of a draft, "New customer", linking a customer to a new draft |
| `jobs.edit` | Editing an existing draft or job (C03–C06, C38) |
| `jobs.assign` | C07 changes, C08 "Assign job", reassignment |
| `jobs.cancel` | "Discard draft" |
| `customers.read` | C32, customer detail, "Find existing customer", global search (customers) |
| `customers.manage` | Editing a customer who is linked to non-draft jobs |
| `catalogue.read` | C05 search, `/catalogue` |
| `catalogue.request` | "Request a missing model", "Request a correction" |
| `schedule.read` | C31 |
| `team.read` | Team rows and credential pills in C07; UI-CA-04 |
| `estimates.read` | Estimate values in lists and C08 (otherwise "—") |
| `billing.read` | "Estimated fee" in the C02 selection bar (job count and STCs still show) |
| `reports.download` | C02 "Export CSV" (no dedicated export code exists — open question) |

- Drafts are company-private. Users whose `jobs.read` scope is `assigned` never see drafts, because drafts have no notified team.
- A draft is editable by its creator (`jobs.create`) or by anyone holding `jobs.edit` with company scope.
- The three sibling specs name permissions differently (`jobs.view`, `jobs.read_all`, `team.view`, …). This spec uses the codes that exist in the backend; see §0.10.

### 0.5 API, error, concurrency and audit conventions (BRD p13–p15)
- The tenant comes from the session, never from a path or body. URLs carry UUIDs. `SL-1048`, `BL-2041` and `MR-0042` are labels only. An unknown or other-tenant ID returns 404 `NOT_FOUND`, so existence never leaks (BRD p15).
- Lists return `{ items, page, pageSize, total }`; default `pageSize` 20, max 100.
- **Writes.**
  - Creating POSTs carry `Idempotency-Key` (a UUID per user action); a replay returns the first response.
  - Updates carry `expectedVersion` (= the row's `rowVersion`). A mismatch → 409 `STALE_VERSION` → alert y "This record changed. Reload to see the latest version." + btn "Reload". Local input stays on screen until the user reloads.
- **Errors** use the existing `ErrorBody` `{ statusCode, code, message, fieldErrors?, details?, requestId?, retryReference? }`:
  - 400 `VALIDATION_FAILED` with `fieldErrors` keyed by field path (`customer.mobile`, `site.postcode`).
  - 401 → `/sign-in?next=…`; 403 `FORBIDDEN`; 404 `NOT_FOUND`.
  - 409 `STALE_VERSION` and named conflicts (`TEMPLATE_CHANGED`, `PRODUCT_EXISTS`, `REQUEST_EXISTS`).
  - 422 named business rules (`ASSIGNMENT_BLOCKED`, `RESTRICTED_MODE`, `LISTING_NOT_VALID`, `CREDENTIAL_INVALID`, `PLAN_JOB_TYPE`) with `details.issues[]`.
  - 429 with `Retry-After`.
  - 503 with `retryReference` → alert r "Service temporarily unavailable. Try again shortly." + small "Reference {retryReference}".
- **Job reads** return `version` (row version), `revision` (`materialVersion`) and `allowedActions: { edit, assign, cancel, discardDraft, … : { allowed, reason? } }`. The UI hides an action without permission and disables a state-blocked one. The disabled control shows `reason` as small text, linked with `aria-describedby`.
- **Audit and side effects.** Every write inserts `audit_logs` in the same transaction: actor, action, entity, before/after of non-secret fields (NMI stored masked), reason, `correlationId`, IP, user agent. Notifications, job packages and other side effects are queued in `outbox_events` in that transaction (BRD p14).
- **Payload types.** Date-only values as `YYYY-MM-DD`; instants as ISO UTC; money as integer cents; capacities as decimal strings (`"11.000"`) formatted by the client.

### 0.6 Common states (apply unless a section overrides them)
- **Loading.** KPI values and panels show grey bars; tables show 6 skeleton rows; a button shows a spinner and is disabled while its request runs. Panels load independently: one failure never blanks the page.
- **Panel error.** Alert r `alert-circle` "We couldn't load {thing}." + btn "Try again" + small "Reference {requestId}".
- **403 page.** Mark n `lock` + "You don't have access to this page" + btn "Back to dashboard". **404 page.** "We can't find this record." + btn back to the list.
- **Forms.**
  - zod validation on the client mirrors the server rules.
  - Field errors appear as 12 px red text under the `.cell`, with `aria-invalid="true"` (red outline from the prototype CSS; the C38 render lacks the outline — add it).
  - Errors are announced through `aria-live="polite"`. Input is kept on failure (BRD p13).
- **Restricted mode** (company `suspended` or `expired`, or subscription `endsOn` before today — BRD p5):
  - Global alert r `lock` "Restricted mode" "Your subscription ended on 31 Dec 2026. You can view jobs and save drafts, but new assignments and exports are paused." + link "View billing" → `/billing`.
  - "Assign job" is disabled and shows this reason.
- **Unsaved-changes guard** (wizard edit mode, modals with input): modal "Discard unsaved changes?" "Your changes on this page haven't been saved." btn "Keep editing" / danger btn "Discard".

### 0.7 Job list query model (C01, C02, C33, counts and CSV export share it)

| Param | Values | UI source |
|---|---|---|
| `tab` | `all` (default) • `assigned` • `in_progress` • `review` (`field_submitted` + `in_review`) • `corrections` (`correction` + `on_hold`) • `approved` • `exported` • `drafts` | C02 tabs |
| `q` | Free text ≤ 100 characters. Sent to the API, kept in browser history state (restored on Back), never written to the address bar (it may hold names, emails or phone numbers). | C02 search |
| `jobType` | `PV` • `PVB` (absent = both) | "All job types" chip; C33 "Job type" |
| `installerIds` | membership UUIDs (any installer on the active team) | "Installer" chip; C33 "Installer" |
| `from`, `to` | `YYYY-MM-DD` installation-date bounds (inclusive) | "Date range" chip; C33 "Installation from/to"; C01 range |
| `partnerIds`, `retailerIds` | `company_partners` UUIDs | C33 |
| `clientType` | `individual` • `organisation` | C33 "Customer type" |
| `accountManagerIds` | membership UUIDs (needs the proposed `jobs.accountManagerMembershipId`) | C33 "Customer success manager" |
| `productVerified`, `installationVerified` | `true` • `false` (absent = either) | C33 |
| `status` | job status codes (multi). When present, C02 switches to tab "All jobs". | C33 "Job status" |
| `auditIssues` | `open` • `none` • `escalated` | C33 "Audit issues" |
| `sort` | `installationDate:desc` (default) • `jobNumber:asc|desc` • `estimatedStcs:desc|asc` | C02 column headers |
| `page`, `pageSize` | 1…, 20 (max 100) | pagination |

- "All jobs" = every job except `draft` and `cancelled`. The sample 84 = 16 + 26 + 12 + 4 + 10 + 16.
- `cancelled` is reachable only through C33 "Job status".
- Derived flags, computed by the server:
  - `productVerified` = every equipment line has `snapshotStatus = valid` and a listing that is valid on the installation date, no product is `pending_verification`, and no `review_issues` of kind `equipment` is open.
  - `installationVerified` = every applicable field-capture task (stages `arrival` → `field_handoff`) is `accepted` or `not_required`, and no `location` or `correction` issue is open.

### 0.8 New-job wizard frame (C03–C08 and C38)
- **Routes.** `/jobs/new` (C03 before a draft exists) → `/jobs/:jobId/edit/customer|site|equipment|details|team|review` (C03–C08) and `/jobs/:jobId/edit/validation` (C38, proposed). Step keys equal `WIZARD_STEPS` in `schema/work.ts`. An unknown step redirects to `/jobs/:jobId/edit/{job.wizardStep}`.
- **PageHeading.** h1 = step title: "Job and customer", "Installation site", "System equipment", "Installation details", "Team and assignments", "Review and assign". p = "New STC job / {jobNumber} / Step {n} of 6" ("New STC job / SL-1048 / Step 1 of 6"); before the first save, "New STC job / Step 1 of 6". The breadcrumb title equals the h1.
- **Header actions.**
  - AutosavePill (§0.3).
  - btn `save` "Save & exit": flushes pending saves → `/jobs?tab=drafts` + toast "Draft SL-1048 saved." On `/jobs/new` with nothing entered it simply goes to `/jobs`.
- **Steps bar** (`.steps`; `nav aria-label="Job steps"`): 1 Customer • 2 Site & grid • 3 Equipment • 4 Installation • 5 Team & tasks • 6 Review.
  - Complete: avatar teal on `#ccebe1` with `check`. Complete = the server's `validation.steps[step].complete` (no blocking issue left in that step).
  - Current: teal-filled number, `aria-current="step"`.
  - Not started: n grey number.
  - Visited and still missing required items: r number + screen-reader text "{n} items missing".
  - Every step is a link once the draft exists (free navigation — BRD p7 "save a partial draft and return"). Before the first save, steps 2–6 are disabled with the tooltip "Save the customer step first".
- **Footer** (`.foot`): btn `arrow-left` "Back" (C03 → `/jobs`; other steps → previous step) and primary `arrow-right` "Continue" (→ next step). C08's primary is "Assign job".
  - "Continue" flushes pending saves first.
  - It never blocks on missing required fields; those block assignment only (BRD p3, T03).
  - It does block on a format error that could not be saved: "Fix the highlighted field before continuing."
- **Autosave.**
  - Selects, tiles and toggles save on change; text fields save 800 ms after typing stops, or on blur → `PATCH /api/v1/jobs/{jobId}` (or the step's sub-resource) with `expectedVersion`. Each response returns the new `version` and `validation`.
  - Requests are serialised per job: one in flight, last value wins.
  - Format-invalid values are not sent; they stay in the field with the error.
  - On failure the pill shows "Not saved" + "Retry" and the input is kept. Leaving the page then asks "Leave without saving?" "Your latest changes haven't been saved." btn "Stay" / btn "Leave anyway".
- **First save.**
  - The first change on `/jobs/new` (a tile, a field, "Continue" or "Save & exit") calls `POST /api/v1/jobs` (Idempotency-Key) with the job type and the entered values.
  - The server issues the job number once from `job_number_sequences` (prefix from company settings, default "SL") and returns the draft.
  - The route is replaced, without a new history entry, by `/jobs/:jobId/edit/customer`.
  - Job numbers are never reused, even after a draft is discarded (BRD p7 "Issue a unique job number once").
- **Edit mode** (job status ≠ `draft`; reached from C09 "Edit job", C10 "Reassign tasks", C11 "Change selection"):
  - The same pages; p = "Edit job / {jobNumber} / Step {n} of 6".
  - The header shows JobStatusPill instead of the AutosavePill, and btn "Cancel" instead of "Save & exit".
  - No autosave. Each step's primary is "Save changes", which sends the step's PATCH with the reason captured by the `company-admin-2.md` C09 modal "Edit this job?" (kept in route state; asked again if missing).
  - Material changes bump `materialVersion`, insert `job_material_changes` and reopen checks (BRD p10). C07 uses its own reassignment flow.
  - Cancelled jobs open read-only with alert n "This job was cancelled on {date}. {reason}".
- **Discard draft** (drafts only, `jobs.cancel`): link btn danger "Discard draft" at the bottom of the C03 "Job record" panel.
  - Modal "Discard draft SL-1048?" "It is removed from your job lists. Its job number isn't reused." btn "Keep draft" / danger btn "Discard draft".
  - → `POST /api/v1/jobs/{jobId}/cancel` `{ reason: "draft_discarded", expectedVersion }` → `/jobs` + toast "Draft SL-1048 discarded."
  - Audit `job.cancelled`.

### 0.9 Wizard validation catalogue
Enforcement: **Save** = the value is rejected and not stored. **Assign** = stored, but blocks assignment (C08, C38). **Approve** = stored and listed in C08 "Before approval"; the review group blocks approval on it. **Warn** = non-blocking warning (some need an acknowledgement at C08).

| Step / field | Rule | Message | Enforced |
|---|---|---|---|
| C03 Job type | `PV` or `PVB`, and in the plan's `eligibleJobTypes` | "PV + battery isn't included in your plan." | Save |
| C03 Job name | 1–120 characters, trimmed | "Enter a job name." | Assign |
| C03 Reference number | 1–40 characters from `A–Z a–z 0–9 space - _ /` | "Enter your reference number." / "Use letters, numbers, spaces, hyphens, underscores or slashes." | Assign / Save |
| C03 Reference reused | Another non-cancelled job has the same reference (case-insensitive) | "BL-2041 is already used on SL-1031. Check this isn't a duplicate." | Warn |
| C03 Authorised partner, Solar retailer | Active `company_partners` row of the right kind | "Choose an authorised partner." / "Choose a solar retailer." | Assign |
| C03 Installation date | Real calendar date entered as DD/MM/YYYY | "Installation date is required." / "Enter the date as DD/MM/YYYY." | Assign / Save |
| C03 Installation date window | More than 90 days ago, or more than 365 days ahead | "This date is more than 90 days ago. Check it's the actual installation date." / "This date is more than a year away." | Warn |
| C03 Client type | `individual` or `organisation` | "Choose a client type." | Assign |
| C03 First name, Last name (individual) | 1–60 each | "Enter the customer's first name." / "Enter the customer's last name." | Assign |
| C03 Organisation name, Contact name (organisation) | 1–120 each | "Enter the organisation name." / "Enter a contact name." | Assign |
| C03 ABN (organisation, optional) | 11 digits passing the ABN check digit | "Enter a valid 11-digit ABN." | Save |
| C03 Phone | Australian phone number, or "Not available" + reason | "Enter a phone number or choose why there isn't one." / "Enter a valid Australian phone number." | Assign / Save |
| C03 Mobile | Australian mobile (04xx xxx xxx or +61 4…), or "Not available" + reason | "Enter a mobile number or choose why there isn't one." / "Enter a valid Australian mobile number." | Assign / Save |
| C03 Email (optional) | Valid address, ≤ 254 characters | "Enter a valid email address." | Save |
| C04 Street number | Required; pattern `18`, `18A`, `18-20` | "Enter the street number." / "Use a number such as 18, 18A or 18-20." | Assign / Save |
| C04 Unit number | Required when a unit type is chosen | "Enter the unit number." | Assign |
| C04 Street name, Street type, Suburb, State | Required | "Enter the street name." / "Choose the street type." / "Enter the suburb or town." / "Choose the state." | Assign |
| C04 Postcode | 4 digits | "Enter a 4-digit postcode." | Assign / Save |
| C04 Address match | The geocoder can't match suburb + state + postcode | "We couldn't match this suburb, state and postcode. Check the address." | Warn |
| C04 Service area | State not in platform setting `serviceAreaStates` (seed `["VIC"]`) | "This site is outside the pilot service area (Victoria)." | Warn (open question) |
| C04 Postal address (when added) | Line 1, suburb, state and postcode required | "Enter the postal address or remove it." | Assign |
| C04 Site pin | Confirmed for the current address | "Confirm the site pin." | Assign |
| C04 Pin location | Latitude −44 to −9 and longitude 112 to 154 | "Place the pin in Australia." | Save |
| C04 Pin distance | More than `pinAddressWarningMetres` (seed 200 m) from the address point | "The pin is 240 m from the address point. Check it's on the right property." | Warn |
| C04 Connection type | Required | "Choose the grid connection type." | Assign |
| C04 NMI | Required unless `stand_alone`; 10 or 11 letters and digits | "Enter the NMI." / "The NMI must be 10 or 11 letters and numbers." | Assign / Save |
| C04 Meter number (optional) | ≤ 20 characters from `A–Z 0–9 -` | "Use letters, numbers and hyphens only." | Save |
| C04 Grid application reference (optional) | ≤ 40 characters | "Keep the reference under 40 characters." | Save |
| C04 Grid conflict | `PV` + `grid_with_storage`, or `PVB` + `grid_connected` | "Grid with battery storage needs a PV + battery job." / "A PV + battery job can't use Grid connected (no battery)." | Assign |
| C05 Panel | At least one panel line | "Select at least one panel." | Assign |
| C05 Inverter | At least one inverter line | "Select at least one inverter." | Assign |
| C05 Battery (PVB) | At least one battery line | "Select at least one battery." | Assign |
| C05 Battery on a PV job | No battery lines allowed | "Remove the battery or switch the job to PV + battery." | Assign |
| C05 Quantity | Whole number 1–9,999 | "Enter a whole number from 1." | Save |
| C05 Listing date | `approvedOn ≤ installationDate ≤ expiresOn` and not retired | "Aurora Works AX-460 is listed until 20 Jan 2027, before the installation date." | Assign |
| C05 Pending verification | Product status `pending_verification` | "Kindred Power KP6 is waiting for listing verification. Approval is held until it's verified." | Warn (holds approval) |
| C05 Newer catalogue record | `snapshotStatus = stale` | "A newer catalogue record exists for Baycell BC-5. Review and update it." | Warn |
| C05 DC to AC loading | Ratio above the inverter version's `maxDcLoadingRatio`, only when that version is verified | "DC to AC ratio 1.45 is above the manufacturer limit of 1.33 for Kindred Power KP10." | Warn |
| C05 Aggregated battery control, Manufacturer defaults changed (PVB) | Yes or No required | "Answer the battery control question." / "Answer whether manufacturer defaults changed." | Assign |
| C05 Changed settings | Required when defaults changed = Yes; ≤ 1,000 characters | "Describe the changed settings." | Assign |
| C06 Classification | Required (default "New system") | — | Assign |
| C06 Previous system | Required for Replacement, Additional and Extension | "Add the previous system details." | Approve |
| C06 Property type, Building status, Storeys, Mounting | Required | "Choose the property type." (and the matching wording for each field) | Approve |
| C06 Deeming period | An option offered by the applicable published rule | "Choose a deeming period." | Approve |
| C06 Previous failed claim, Multiple units | Yes or No | "Answer the previous claim question." / "Answer the multiple units question." | Approve |
| C06 Previous claim details | Required when the previous failed claim answer is Yes | "Describe the previous claim." | Approve |
| C06 Additional details | ≤ 2,000 characters | "Keep this under 2,000 characters." | Save |
| C07 Installer | At least one, with a passing credential check | "Add at least one installer." | Assign |
| C07 Designer, Electrician | Exactly one each when the checklist has their declaration (SIG-02, SIG-03) | "Add a designer." / "Add an electrician." | Assign |
| C07 Credential | Verified; valid on the installation date; scope covers the job type; field roles have app access; membership active | "Leo Chen's accreditation expired on 05 Jan 2027." / "Leo Chen's accreditation doesn't cover batteries." | Assign |
| C07 Leave | Member on leave on the installation date | "Maya Ross is on leave on 17 Dec 2026." | Assign |
| C07 Booking overlap | Overlapping `job_visits` | "Eli Walsh is also booked 14:00–16:00 on SL-1052." | Warn |
| C07 Group assignee | Every applicable group has an eligible assignee | "Choose who completes Battery module serials." | Assign |
| C07 Arrival | Required; expected finish later than arrival | "Set the arrival time." / "Finish must be after arrival." | Assign / Save |
| C07 Due | On or after the arrival time | "Due time must be after the arrival time." | Save |
| C08 Possible duplicate | Another non-cancelled job at the same site on the same installation date | "SL-1031 is booked at 18 Linden Road on 17 Dec 2026." + checkbox "I've checked this isn't a duplicate" | Assign (acknowledgement) |
| C08 Restricted mode | Company or subscription not active | "Your subscription ended on 31 Dec 2026. Renew to assign new jobs." | Assign |
| C08 Template | A published checklist exists for the job type, and it hasn't changed since the plan was previewed | "No published checklist for PV + battery." / "The shared checklist changed to PVB v5. Check the task assignments." | Assign |

### 0.10 Naming alignment (existing schema wins; flagged for the sibling specs)
- **Job status.** DB `correction` (company-admin-2 says `correction_needed`). DB `field_submitted` (not in company-admin-2); lists show it as "In review".
- **Job type.** `PV` / `PVB` (company-admin-2 uses `pv` / `pvb`).
- **Grid connection.** `grid_connected` • `grid_with_storage` • `stand_alone` (company-admin-2 says `grid_no_storage`). Labels: "Grid connected (no battery)", "Grid with battery storage", "Stand-alone (off-grid)".
- **Credential status.** DB `pending` is shown as "Pending verification", as in company-admin-3 C24 and the UI folder (company-admin-2 C10 says "Unverified").
- **Permissions.** Backend codes are canonical. company-admin-2 uses `jobs.view`, `estimates.view`, `activity.view`, `calculator.use`; company-admin-3 uses `jobs.read_all`, `jobs.manage`, `team.view`, `billing.view`. Map them onto `jobs.read` (scope), `jobs.create` / `jobs.edit`, `team.read`, `billing.read`, `estimates.read`, `estimates.calculate`, `activity.read`.
- **Fields and settings.** `job.reference` (company-admin-2 says `companyReference`). The member route is `/team/:memberId` (company-admin-3). The setting `credentialExpiryWarningDays` (default 30) is shared with company-admin-3.

---

## 1. Dashboard and job lists

### C01 — Installation dashboard   (`/dashboard`)
- **Sources**: `screens/C01.html`; `02_Company_Admin/C01_Installation_dashboard.jpg`; UI folder `01-Company-Admin/01-Dashboard.jpg` (UI-CA-01). The UI folder has a greeting, different KPIs, a weekly bar chart, a "Job status" panel and "View →" buttons. The v3 layout wins; the differences are resolved in UI-CA-01.
- **Purpose / users**:
  - Company home. It leads with jobs, blockers and today's work (BRD p13).
  - Users with `dashboard.read` land here after sign-in. Users without it land on `/jobs` (or `/schedule` when they only hold `schedule.read`).
  - All counts follow the user's `jobs.read` scope.
- **Layout** (top → bottom):
  1. Shell (§0.1); breadcrumb "Bayline Solar › Installation dashboard".
  2. PageHeading:
     - h1 "Installation dashboard"; p "Thursday, 17 December 2026 • Melbourne, VIC".
     - Actions: btn `list-filter` "Filter"; btn `calendar-days` "01 – 17 Dec 2026" (date range; a static span in v3, built as a button); primary `plus` "New job".
  3. KPI grid (4 columns; 2 columns under 1280 px; 1 under 640 px). Each `panel kpi` has a b label + mark, a big number and a small line:
     - "Jobs in progress" — mark b `briefcase-business` — "26" — "Across 7 field teams"
     - "Ready for review" — mark y `clipboard-list` — "12" — "4 awaiting signatures"
     - "Action needed" — mark r `alert-circle` — "4" — "2 missing serials"
     - "Estimated STCs" — mark g `ticket-check` — "4,862" — "PV and battery combined"
  4. Grid `1.52fr 1fr`:
     - Left Panel:
       - h2 "Jobs created" + pill n `calendar-days` "01 – 17 Dec"; p "Daily jobs across all crews".
       - Area line chart: teal `#00796a` line 3.3 px, gradient fill `#42baa2` (36 % → 1.5 % opacity), dashed gridlines `#d8e3e4`, 5 y ticks ("0", "25", "50", "75", "100" in the sample), at most 5 x labels ("01 Dec", "05 Dec", "09 Dec", "13 Dec", "17 Dec"), and a dot on the last point.
     - Right Panel: h2 "Needs attention" + link btn "Review all"; up to 4 items (`a.item`: mark + b "{jobNumber} • {label}" + small detail + pill).
  5. Panel h2 "Recent installations" + link btn `arrow-up-right` "All jobs".
     - Table columns: "Job / reference" | "Customer & site" | "Installation" | "System" | "Est. STCs" | "Installer" | "Status".
- **Data**:
  - **Sub-heading:** today's date in the company time zone (long weekday) + "{tzCity}, {company.state}". tzCity is the city part of `companies.timezone`, so `Australia/Melbourne` → "Melbourne".
  - **Range:** `?from=&to=`, filtering on installation date (BRD p5: operational reports use the installation date). Default is month to date in the company time zone ("01 – 17 Dec 2026"). C33 filters, when applied, add to this.
  - **KPI 1 "Jobs in progress":** jobs with `status = in_progress` in range.
    - Small "Across {n} field teams" ("Across 1 field team"). n = distinct lead installers (`job_team.isPrimary`) on those jobs.
  - **KPI 2 "Ready for review":** jobs with `status in (field_submitted, in_review)` in range.
    - Small "{n} awaiting signatures" = those jobs with at least one `signature_requests.status in (pending, sent, viewed)` for the current job version. 0 → "No signatures outstanding".
  - **KPI 3 "Action needed":** jobs in range with `status in (correction, on_hold)` or any open/escalated blocker `review_issues`.
    - Small line names the largest category: "{n} missing serials" (kinds `missing_unit` + `duplicate_serial`), "{n} location flags" (`location`), "{n} document requests" (`document`), "{n} signature issues" (`signature`).
    - 0 → "No open blockers".
  - **KPI 4 "Estimated STCs":** Σ `stc_estimates.totalStcs` (status `current`) for non-draft, non-cancelled jobs in range.
    - Small "PV and battery combined". When some jobs have no current estimate, append " • {n} unavailable" (y text). They are never counted as zero (BRD p11).
    - Card tooltip: "Indicative estimate only. Not a certificate entitlement." (BRD p11; UI-folder "Indicative only").
  - **Chart:**
    - Series: jobs created per day (`jobs.createdAt` in the company time zone) within the range, excluding discarded drafts. Y-axis ticks are "nice" values from the data maximum.
    - Accessible name: "Jobs created per day, 01 to 17 Dec 2026, highest 87 on 16 Dec". A visually hidden data table backs it.
    - Hover/focus tooltip: "09 Dec • 48 jobs".
  - **Needs attention:** `GET /api/v1/dashboard/attention?limit=4`, ordered by severity (r before y), then oldest first. Item types:

    | Type | Mark | Title | Detail | Pill |
    |---|---|---|---|---|
    | `missing_unit` | r `scan-barcode` | "SL-1048 • Battery serial" | "5 of 6 modules recorded" | r "Missing" |
    | `location` | r `map-pin` | "SL-1041 • Location" | "112 m from confirmed site" | r "Flagged" |
    | `document` | y `file-text` | "SL-1039 • Safety certificate" | "External document required" | y `clock-3` "Waiting" |
    | `signature_expired` | y `signature` | "SL-1038 • Signature" | "Customer link has expired" | y `clock-3` "Resend" |
    | `overdue_task` | r `clock-3` | "{jobNumber} • {task label}" | "Due 17 Dec • 15:00" | r "Overdue" |

  - **Recent installations:** `GET /api/v1/jobs?tab=all&from&to&sort=installationDate:desc&pageSize=5`. Each row shows:
    - b `jobNumber` + small `reference` ("SL-1048" / "BL-2041");
    - `customer.displayName` + small short address ("Amelia Park" / "18 Linden Rd, Brighton");
    - `installationDate` ("17 Dec 2026");
    - "{PV|PVB} • {dcKw} kW" ("PVB • 11 kW");
    - `estimatedStcs` ("219"), or "—" with `title="Estimate unavailable"`;
    - lead installer name ("Leo Chen"), or muted "Unassigned";
    - JobStatusPill.
- **Inputs**:
  - Date range popover:
    - Presets "Today", "This week", "Month to date" (default), "Last 30 days", "Last month", "Custom".
    - Custom has From/To date inputs (DD/MM/YYYY). To must be on or after From: "End date must be on or after the start date." The span is at most 366 days: "Choose a range of up to 12 months."
    - btn "Cancel" / primary "Apply".
  - "Filter" opens C33 in dashboard mode.
- **Actions**:
  - **Filter** → `/jobs/filters?returnTo=dashboard&{current filters}`. C33's primary returns to `/dashboard?{filters}`, and the page shows a chip row "Filtered: {summary}" + link "Clear filters".
  - **Range Apply** → URL update; every panel refetches.
  - **New job** (`jobs.create`; hidden otherwise) → `/jobs/new`.
  - **KPI cards** are links:
    - 1 → `/jobs?tab=in_progress&from&to`
    - 2 → `/jobs?tab=review&from&to`
    - 3 → `/jobs?auditIssues=open&from&to`
    - 4 → `/jobs?from&to&sort=estimatedStcs:desc`
  - **"Review all"** → `/review-queue` (C18).
  - **Attention items** go to their job routes (v3 targets in brackets):
    - missing serial → `/jobs/:jobId/requirements` (C12)
    - location → `/jobs/:jobId/photos/:assetId` (C14)
    - document → `/jobs/:jobId/documents` (C17)
    - signature → `/jobs/:jobId/signatures` (C16)
    - overdue → `/jobs/:jobId/requirements`
  - **"All jobs"** → `/jobs?from&to`. **Row** click, or Enter on the job number link → `/jobs/:jobId` (C09).
  - Read-only page: no writes and no audit events.
- **States**:
  - Loading and per-panel errors as §0.6.
  - **No jobs at all:** KPIs "0"; the chart is replaced by mark n `briefcase-business` b "No jobs yet" small "Create your first job to see activity here." + primary "New job".
  - **Needs attention empty:** mark g `circle-check` b "Nothing needs attention" small "New blockers appear here as soon as they're raised."
  - **Recent installations empty:** "No installations in this date range." + link "Change dates".
  - **Restricted mode:** global alert (§0.6).
  - **Estimate unavailable:** "—" cells as above.
  - A user with `assigned` scope sees only their own jobs.
- **Rules**: BRD p13 (lead with jobs, blockers and today's crew; colour + icon + text; Australian formats), p5 (operational figures by installation date), p11 (estimates are indicative; a missing estimate is never zero), p4 (scope; no other tenant's data).
- **API**: `GET /api/v1/dashboard/summary`, `GET /api/v1/dashboard/jobs-created`, `GET /api/v1/dashboard/attention`, `GET /api/v1/jobs`.

### C02 — STC jobs   (`/jobs`)
- **Sources**: `screens/C02.html`; `C02_STC_jobs.jpg`; demo.js; UI folder `01-Company-Admin/02-STC-Jobs.jpg` (UI-CA-02).
  - demo.js behaviour: the first cell toggles selection; fee = STCs × 0.40; search and tab changes clear the selection; tabs filter in place.
  - The v3 tab hrefs (Review → C18, Corrections → C15, Approved/Exported → C19) are prototype shortcuts. The tabs filter in place.
- **Purpose / users**:
  - Find and filter jobs.
  - Select permitted rows to see the job count, STCs and estimated fee (BRD p13).
  - Export CSV; start a new job.
  - Requires `jobs.read` (company or assigned scope).
- **Layout**:
  1. PageHeading:
     - h1 "STC jobs"; p "View installations, check evidence status and prepare export packs."
     - Actions: btn `download` "Export CSV" (label "Export {n} selected" while rows are selected); primary `plus` "New job".
  2. Tabs (`.tabs`, `role="tablist"`, live counts): "All jobs 84" • "Assigned 16" • "In progress 26" • "Review 12" • "Corrections 4" • "Approved 10" • "Exported 16" • proposed "Drafts 3" (last, only for users who can see drafts).
  3. Toolbar (`.between`):
     - Left: search slot "Job ID, reference, customer or site".
     - Right: filter chips `.filter` "All job types" ▾, "Installer" ▾, "Date range" ▾, "All filters" ▾. The last chip reads "All filters • 3" when C33-only filters are active, followed by link "Clear filters".
  4. Panel:
     - Selection bar, shown when at least one row is selected: pill g `square-check` "2 selected" + b "258 STCs" + vertical divider + p "Estimated fee A$103.20"; right: link btn "Clear selection".
     - With nothing selected, the bar shows small muted "Select jobs to total their STCs and estimated fees."
     - `gap`, then table `smalltable`: "Select" | "Job / reference" | "Customer & site" | "Installation" | "System" | "Est. STCs" | "Installer" | "Status".
  5. Footer row: small "Showing 1–20 of 84 jobs" + btn "Previous" / btn "Next" (disabled at the ends).
- **Data**:
  - `GET /api/v1/jobs?{§0.7}` → `JobListItem[]`. Row values are the same as C01 "Recent installations".
  - **Draft rows** (Drafts tab):
    - Installation "Not set" (muted) when empty; System "PV • —" without panels; Est. STCs "—"; Installer "—".
    - Status pill b "Draft" + small r "{n} required items" when `missingCount > 0`.
  - **Counts:** `GET /api/v1/jobs/counts?{filters without tab}` → `{ all, assigned, inProgress, review, corrections, approved, exported, drafts }`.
  - **Selection totals:** `POST /api/v1/jobs/selection-summary { jobIds }` → `{ count, stcs, pvStcs, batteryStcs, unavailableCount, feeCents?, rate { pvRateCents, batteryRateCents, versionNo } }`.
    - Fee per selected job:
      - When its export `billing_events` row is `paid` or `covered` → the captured fee.
      - Otherwise → `pvStcs × pvRateCents + batteryStcs × batteryRateCents` from the company's current published `rate_versions` row.
    - Summed in integer cents; GST excluded. Sample: (219 + 39) STCs × 40¢ = 10,320 cents = "A$103.20".
    - Tooltip on the fee: "Excludes GST. Current rate 40¢ per STC."
- **Inputs**:
  - **Search:** ≤ 100 characters; minimum 2; debounce 300 ms.
    - Matches job number ("SL-1048" or "1048"), reference, job name, customer or organisation name, email, mobile digits, street, suburb and postcode.
    - Kept in history state only (§0.7).
  - **"All job types":** single select "All job types" | "Solar PV" | "PV + battery" → `jobType`.
  - **"Installer":** multi-select checklist of members with an installer job role (search box inside, link "Clear"). Chip label "Installer: Leo Chen" / "Installers: 2". Sends `installerIds`.
  - **"Date range":** installation-date presets + custom, same component as C01. Sends `from` / `to`.
  - **Row checkbox:** `aria-label "Select SL-1048"`.
    - Header checkbox "Select all on this page" is tri-state.
    - Drafts and cancelled rows are not selectable: disabled checkbox with title "Only submitted jobs can be selected".
  - **Sort buttons** on "Job / reference", "Installation" (default newest first) and "Est. STCs", with `aria-sort`.
- **Actions**:
  - **Tab click** → `?tab=`, page 1, selection cleared.
  - **Search or filter change** → page 1, selection cleared (BRD p13; C33 alert "Selection resets").
  - **Page or sort change** → selection kept.
  - **Selection change** → `POST /api/v1/jobs/selection-summary` (debounce 200 ms).
  - **Row click**, or Enter on the job number link:
    - → `/jobs/:jobId` (C09).
    - Drafts → `/jobs/:jobId/edit/{wizardStep}`; the "{n} required items" link → `/jobs/:jobId/edit/validation` (C38).
  - **Export CSV** (`jobs.read` + `reports.download`; hidden otherwise):
    - Exports the selected rows, or else every row matching the current tab, filters and search.
    - `GET /api/v1/jobs/export.csv?{query}&ids=` streams `jobs-2026-12-17.csv`.
    - Format: UTF-8 with BOM, DD/MM/YYYY dates, and a formula-injection guard (a cell starting with `= + - @` gets a leading `'`).
    - Columns: Job number, Reference, Job name, Type, Status, Installation date, Customer, Suburb, State, Postcode, DC kW, AC kW, Usable kWh, PV STCs, Battery STCs, Total STCs, Lead installer, Partner, Retailer. No NMI, phone or email.
    - Over 5,000 rows → 202 + toast "We're preparing your export. We'll notify you when it's ready." The file is then delivered through Reports and a notification.
    - Audit `jobs.exported_csv` `{ filters, count }`.
  - **New job** → `/jobs/new`. **"All filters"** → `/jobs/filters?{query}`.
  - Returning from a job restores the tab, filters, search text, page and scroll position (BRD p13).
- **States**:
  - **Loading:** skeleton rows; tab counts as grey bars.
  - **Empty tab:** "No jobs in this tab."
  - **No match:** "No jobs match your search or filters." + link "Clear filters".
  - **First use:** mark n `briefcase-business` "No jobs yet" + primary "New job".
  - **Selection with unavailable estimates:** b "258 STCs" + small y " • 1 job without an estimate". The fee covers only jobs with an estimate and its title says so; missing estimates are never shown as zero (BRD p11).
  - **No published rate:** "Estimated fee unavailable" (y). Without `billing.read`: the fee segment is hidden.
  - Restricted mode: the list still works.
  - Errors as §0.6.
- **Rules**: BRD p13 (keep search and filters when returning from a job; select permitted rows to show job count, STCs and estimated fees; date, type and installer filter; clear selection on filter changes), p11 (fee kept separate from the STC value; 40-cent example; "Estimate unavailable" is never zero), p12 (whole cents), p3 (25:10–37:48 job filters and selected totals), p4/p15 (scope; no other tenant's IDs).
- **API**: `GET /api/v1/jobs`, `GET /api/v1/jobs/counts`, `POST /api/v1/jobs/selection-summary`, `GET /api/v1/jobs/export.csv`, `GET /api/v1/jobs/filter-options`.

### C33 — Job filters   (`/jobs/filters`, proposed route)
- **Sources**: `screens/C33.html`; `C33_Job_filters.jpg`. The UI folder has no equivalent (UI-CA-02 has only a status select).
- **Purpose / users**:
  - Advanced filters by installation, team, review outcome and business partner, with live result counts (BRD p3 "keep useful filters").
  - Applies to C02, or to C01 when opened with `returnTo=dashboard`.
  - Requires `jobs.read`. Sidebar active item: "STC jobs".
- **Layout**:
  1. PageHeading: h1 "Job filters"; p "Search by installation, team, review outcome and business partner."
  2. Grid `1.55fr 1fr`.
  3. Left Panel h2 "Advanced filters":
     - Field grid, 2 columns: "Solar retailer", "Authorised partner", "Job type", "Customer type", "Installation from", "Installation to", "Installer", "Customer success manager", "Product verified", "Installation verified", "Job status", "Audit issues".
     - Row: btn `arrow-left` "Reset" + primary `arrow-right` "Show 84 jobs".
  4. Right stack:
     - Panel h2 "Current results": keys "Matching jobs" "84", "Assigned" "16", "In progress" "26", "In review" "12", "Corrections" "4", "Approved" "10", "Exported" "16".
     - Alert b `info` b "Selection resets" + "Applying a filter clears the previously selected jobs and totals." (static copy).
- **Data**:
  - Option lists: `GET /api/v1/jobs/filter-options` → `{ partners[], retailers[], installers[], accountManagers[] }` (active first; inactive entries marked "(inactive)").
  - Counts: `GET /api/v1/jobs/counts?{filters}`, debounced 300 ms after every change. The panel has `aria-live="polite"`.
  - "Matching jobs" = the sum of the six statuses, or of every selected status when "Job status" is set.
- **Inputs** (all optional; defaults are the v3 values except Solar retailer):

  | Field | Options | Param / notes |
  |---|---|---|
  | Solar retailer | "All" + retailers | `retailerIds`. The v3 sample shows "Bayline Solar" selected; the default is "All". |
  | Authorised partner | "All" + partners | `partnerIds` |
  | Job type | "PV and PVB" (default) \| "Solar PV" \| "PV + battery" | `jobType` |
  | Customer type | "All" \| "Individual" \| "Organisation" | `clientType` |
  | Installation from / Installation to | DD/MM/YYYY (v3 sample 01/12/2026 – 31/12/2026) | `from` / `to`. "End date must be on or after the start date." |
  | Installer | "All" + members with an installer job role (multi) | `installerIds`. Matches any installer on the job team, not only the lead. |
  | Customer success manager | "All" + company web users | `accountManagerIds`. Needs the proposed field `jobs.accountManagerMembershipId`; hidden until it exists (open question). |
  | Product verified | "Yes or no" (default) \| "Yes" \| "No" | `productVerified` (§0.7) |
  | Installation verified | "Yes or no" (default) \| "Yes" \| "No" | `installationVerified` (§0.7) |
  | Job status | "All" (default) + Draft, Assigned, In progress, In review, Correction, On hold, Approved, Exported, Cancelled (multi) | `status` |
  | Audit issues | "Any" (default) \| "Open issues" \| "No open issues" \| "Escalated" | `auditIssues` |

- **Actions**:
  - **"Show {n} jobs"** → `/jobs?{query}`, or `/dashboard?{query}` in dashboard mode. It also clears any C02 selection (alert).
  - **"Reset"** → every field back to its default; counts refresh; the page stays.
  - Browser Back leaves without applying anything. No writes, no audit.
- **States**:
  - Counts loading: grey bars in the values; the button reads "Show jobs".
  - Zero results: primary disabled, reading "No matching jobs", + small "Change a filter to see results."
  - Option lists fail: the selects are disabled + alert r "We couldn't load the filter options." + btn "Try again".
  - Date-order error inline.
- **Rules**: BRD p13 (date, type and installer filter; filters kept when returning; selection cleared on filter change), p3 (C02/C33 keep useful filters, including partner, retailer and external status fields), p4 (counts within the user's scope).
- **API**: `GET /api/v1/jobs/filter-options`, `GET /api/v1/jobs/counts`.

---

## 2. New-job wizard

### C03 — Job and customer   (`/jobs/new`, `/jobs/:jobId/edit/customer`)
- **Sources**: `screens/C03.html`; `C03_Job_and_customer.jpg`; UI folder `03-Job-Workflow/01-Create-Job.jpg` (UI-JW-01 — its single modal is replaced by this wizard).
- **Purpose / users**:
  - Step 1 records the job type, commercial parties, company reference, installation date and customer (BRD p7 step 1).
  - Requires `jobs.create` for a new draft and `jobs.edit` for an existing job.
  - The field team never sees drafts.
- **Layout**:
  1. Wizard frame (§0.8): h1 "Job and customer"; p "New STC job / SL-1048 / Step 1 of 6"; pill g `cloud-check` "Draft saved"; btn `save` "Save & exit"; steps bar with step 1 current.
  2. Grid `1.6fr 1fr`.
  3. Left Panel h2 "Installation overview":
     - Job-type tiles, 2 columns, `role="radiogroup"` aria-label "Job type":
       - mark n `sun`, b "Solar PV", small "Panels only";
       - mark g `battery-charging`, b "PV + battery", small "Combined job".
       - The selected tile is `.active`: mark g plus trailing `circle-check`.
     - Field grid, 2 columns: "Job name *", "Reference number *", "Authorised partner *" (select `chevron-down`), "Solar retailer *" (select), "Installation date *" (date input `calendar-days`), "Client type *" (select).
     - Row: h2 "Customer details" + link btn `search` "Find existing customer".
     - Field grid, 2 columns: "First name *", "Last name *", "Phone *", "Mobile *". Then a full-width grid with "Email".
  4. Right stack:
     - Decorative photo 211 px (`alt=""`, static brand image) with overlay pill g `sun` "{jobTypeLabel}" ("PV + battery").
     - Panel h2 "Job record": keys "Generated ID" "SL-1048", "Company" "Bayline Solar", "Currency" "AUD".
     - Alert b `info` b "Drafts are private" + "The field team receives the job only after you confirm the final step." (static copy).
     - For drafts with `jobs.cancel`: link btn danger "Discard draft" (§0.8).
  5. Footer: "Back" → `/jobs`; "Continue" → `/jobs/:jobId/edit/site`.
- **Data**:
  - Job fields: `job.jobType`, `job.name`, `job.reference`, `job.partnerId` / `job.retailerId` → `company_partners.name`, `job.installationDate`, `job.clientType`.
  - Customer (via `jobs.customerId`): `customer.firstName`, `lastName`, `organisationName`, `abn`, `contactName`, `phone`, `mobile`, `email`, `missingChannelReasons` (proposed jsonb).
  - Job record panel:
    - Generated ID = `job.jobNumber`; before the first save, muted "Issued on first save".
    - Company = `company.tradingName`.
    - Currency = "AUD" (static for Australian tenants).
  - Partner and retailer options come from `GET /api/v1/jobs/filter-options` (active entries only). An inactive current value shows "{name} (inactive)" and blocks assignment.
  - Tile availability comes from the active plan version's `eligibleJobTypes` (BRD p5).
- **Inputs** (validation in §0.9):
  - **Job type tiles:**
    - Required. On `/jobs/new` the default is the company setting `defaultJobType` (seed `PVB`).
    - A type outside the plan is disabled with small "Not included in your plan".
    - Switching from PVB to PV while battery lines exist opens modal "Switch to Solar PV?" "Battery equipment (6 × Baycell BC-5) and the battery questions will be removed from this draft." btn "Keep PV + battery" / primary "Switch to Solar PV" → `PATCH { jobType: "PV", removeBatteryLines: true }`.
    - A switch re-runs the grid conflict check and changes the applicable checklist (T03).
  - **Job name:** text, 1–120.
  - **Reference number:** text, 1–40.
    - After a save, a duplicate shows a y warning under the field: "BL-2041 is already used on SL-1031." + link "Open SL-1031" (from `GET /api/v1/jobs/{jobId}/duplicates`).
  - **Authorised partner / Solar retailer:** searchable selects.
    - With no list configured, the select is disabled with small "Your company has no authorised partners yet." + link "Open settings" (needs `settings.manage`).
  - **Installation date:** DD/MM/YYYY text input with mask `__/__/____` plus a calendar picker.
  - **Client type:** "Individual" | "Organisation".
    - Organisation swaps First/Last name for "Organisation name *", "ABN" and "Contact name *". The server stores only the selected type's fields.
  - **First name, Last name:** text, 1–60.
  - **Phone *, Mobile *:** tel inputs, formatted on blur.
    - Each has a trailing link "Not available". It replaces the input with select "Reason *": "Customer has no landline" (phone only), "Customer has no mobile" (mobile only), "Customer declined to provide", "Other" (+ text ≤ 200). Link "Enter a number" restores the input.
    - The reason is stored in `customer.missingChannelReasons.phone|mobile` (BRD p7 "Explain any missing contact channel").
  - **Email:** optional. When empty, show small muted "Without an email, signing links are sent by SMS only."
  - **"Find existing customer"** → `/customers?mode=select&jobId=:jobId` (C32). It first saves the draft if none exists.
    - On return, the customer block becomes read-only: b name + small "Existing customer • 1 job" + link "Change customer" (unlinks the customer and clears the fields) + link "Edit details".
    - "Edit details" edits inline and saves to the customer record. If that customer has non-draft jobs, this needs `customers.manage` and shows small y "Changes apply to Amelia Park's other jobs."
  - **Existing-customer match** (new customer only): on mobile or email blur, `POST /api/v1/customers/match` returns candidates. Shows alert b `user-search` b "Existing customer found" + "Amelia Park (0491 570 006) already has 1 job." btn "Use existing customer" / link "Keep as new".
- **Actions**:
  - **Autosave:**
    - First save: `POST /api/v1/jobs`.
    - Then `PATCH /api/v1/jobs/{jobId}` with `name`, `reference`, `jobType`, `partnerId`, `retailerId`, `installationDate`, `clientType`.
    - Customer: `PUT /api/v1/jobs/{jobId}/customer` with `{ customerId }` or `{ customer: {...} }`.
  - **Server side effects:**
    - A changed installation date makes the server re-check every equipment line's listing at that date (C05) and the deeming options (C06). The results return in `validation`.
    - The indicative estimate is re-run, or marked unavailable (§C05 Actions).
  - **Audit:** `job.created` (jobNumber, jobType), `job.updated` (field diffs), `customer.created` / `customer.updated`, `job.customer_linked`.
  - No notifications: drafts are private.
- **States**:
  - **New, no job yet:** pill n "Not yet saved"; Generated ID "Issued on first save"; steps 2–6 disabled.
  - Autosave saving, saved and failed states; 409 banner (§0.5).
  - **Field errors** appear after blur, or immediately when the page is opened with `?showErrors=1` (from C08 or C38).
  - **Restricted mode:** drafts can still be edited.
  - A job type missing from the plan shows a disabled tile.
- **Rules**: BRD p7 step 1 (fields, DD/MM/YYYY, individual or organisation, explain a missing contact channel; unique job number issued once; warn about duplicate references), p3 (00:18 — C03 and C04 save an incomplete draft and require the missing fields before assignment), p5 (plan-eligible job types), p13 (Australian English, day-first dates, AUD), T03.
- **API**: `POST /api/v1/jobs`, `GET` / `PATCH /api/v1/jobs/{jobId}`, `PUT /api/v1/jobs/{jobId}/customer`, `POST /api/v1/customers/match`, `GET /api/v1/jobs/filter-options`, `GET /api/v1/jobs/{jobId}/duplicates`, `POST /api/v1/jobs/{jobId}/cancel`.

### C04 — Installation site   (`/jobs/:jobId/edit/site`)
- **Sources**: `screens/C04.html`; `C04_Installation_site.jpg`. UI-JW-01 maps its fields "Installation address", "NMI", "Meter number" and "Grid connection" here.
- **Purpose / users**: step 2 records the Australian site address, an optional different postal address, the confirmed map pin and the grid branch (BRD p7 step 2 and grid branch). Requires `jobs.create` or `jobs.edit`.
- **Layout**:
  1. Frame: h1 "Installation site"; p "New STC job / SL-1048 / Step 2 of 6"; steps bar (1 complete, 2 current).
  2. Grid `1.65fr 1fr`.
  3. Left Panel h2 "Installation address":
     - Search slot (`search`) showing the chosen address ("18 Linden Road, Brighton VIC 3186") + trailing teal link "Enter manually".
     - Field grid, 4 columns: "Unit type" (select, placeholder "Select"), "Unit number" (placeholder "—"), "Street number *", "Street name *", "Street type *" (select), "Suburb *", "State *" (select), "Postcode *".
     - Link btn `plus` "Add a different postal address".
     - h2 "Grid connection". Field grid, 2 columns: "Connection type *" (select), "NMI *", "Meter number", "Grid application reference".
     - Small "Stand-alone systems skip grid-only identifiers." (static copy).
  4. Right Panel h2 "Confirm site pin":
     - Map 277 px: overlay segmented control "Map / Satellite" (top left); icon btn `maximize-2` "Full screen" (top right, BRD p7); the pin; a dashed circle for the arrival radius.
     - Keys "Latitude" "−37.909100", "Longitude" "144.992400".
     - Row: btn `locate-fixed` "Re-centre" + primary `map-pin` "Confirm pin".
     - Below them (proposed): pin status pill (§0.3) + small "Nina Patel • 17 Dec • 09:12".
  5. Footer: "Back" → customer; "Continue" → equipment.
- **Data**:
  - Site: `site.unitType`, `unitNumber`, `streetNumber`, `streetName`, `streetType`, `suburb`, `state`, `postcode`, `formattedAddress`, `latitude`, `longitude`, `pinVersion`, `pinSource`, `pinConfirmedBy/At`, `postalSameAsSite`, `postalAddress`.
  - Job: `job.gridConnection`, `job.nmi`, `job.meterNumber`, `job.gridApplicationRef`.
  - The arrival radius is `locationPolicy.radiusMetres` of task `CHK-01` in the currently published template for the job type. The circle is hidden when the template sets none.
  - **Site choice:** when the linked customer already has sites, a select "Site" above the search lists "{address}" entries + "New site" (BRD p7: one customer, many sites).
- **Inputs**:
  - **Address search** (combobox):
    - Minimum 3 characters, debounce 300 ms → `GET /api/v1/geo/address-suggestions?q=&sessionToken=`. Up to 6 Australian suggestions.
    - Choosing one → `GET /api/v1/geo/address-details/{placeId}` fills the structured fields and places an unconfirmed pin (`pinSource = geocoded`).
    - "Enter manually" focuses "Street number"; a manual address is geocoded on postcode blur (best effort).
  - **Unit type:** None, Apartment, Flat, Unit, Suite, Shop, Townhouse, Villa, Office, Factory, Warehouse (address reference list).
  - **Unit number:** ≤ 10 characters; required when a unit type is chosen.
  - **Street number:** text. **Street name:** ≤ 60.
  - **Street type:** Road, Street, Avenue, Boulevard, Close, Court, Crescent, Drive, Grove, Highway, Lane, Parade, Place, Terrace, Way, Other.
  - **Suburb:** ≤ 60.
  - **State:** VIC, NSW, QLD, WA, SA, TAS, ACT, NT.
  - **Postcode:** 4 digits.
  - **"Add a different postal address"** reveals h3 "Postal address" with "Address line 1 *", "Address line 2", "Suburb or town *", "State *", "Postcode *" + link "Remove postal address". Removing sets `postalSameAsSite = true` and clears the values.
  - **Connection type:** "Grid connected (no battery)" `grid_connected` | "Grid with battery storage" `grid_with_storage` | "Stand-alone (off-grid)" `stand_alone`.
    - Stand-alone disables NMI, Meter number and Grid application reference (`aria-disabled`). Their values are kept but not submitted (BRD p7 "Disable inapplicable grid identifiers").
  - **NMI:** uppercase text, masked when not focused ("••••••0182").
  - **Map:**
    - Drag the pin or click to move it (`pinSource = manual`). Keyboard: arrow keys move the focused pin 1 m (Shift: 10 m).
    - "Re-centre" returns the view to the address point; "Satellite" switches the imagery.
    - **Map outage:** alert y "Map unavailable" "Type the coordinates or try again later." + inputs "Latitude *" / "Longitude *" (decimal degrees, 6 dp) (BRD p14 manually confirmed pin).
- **Actions**:
  - **Autosave:**
    - Address fields → `PUT /api/v1/jobs/{jobId}/site` (`expectedVersion`). The first call creates the site under the job's customer.
    - Grid fields → `PATCH /api/v1/jobs/{jobId}`.
    - Changing the address after a pin is confirmed changes the pin status to "Address changed".
  - **"Confirm pin"** → `POST /api/v1/sites/{siteId}/pin` `{ latitude, longitude, source, expectedPinVersion, reason? }`.
    - The server increments `pinVersion`, inserts `site_pin_history` and sets `pinConfirmedBy/At`. Toast "Site pin confirmed."
    - Audit `site.pin_confirmed` (version, source, metres from the address point).
  - **Changing the pin after assignment** opens modal "Change the confirmed pin?" "Evidence distances use the pin version that was current at capture. Earlier captures keep their original version." + "Reason *" (≤ 500).
    - The assigned team is notified (outbox `site.pin_changed`); the job package is refreshed (BRD p9 site-pin version).
  - **Grid conflict** shows an inline alert r under Connection type (§0.9 message) + link "Switch job to PV + battery" (→ C03 tile with its modal). It never blocks saving.
  - **"Continue"** → `/jobs/:jobId/edit/equipment`.
- **States**:
  - **No customer yet:** alert b "Add the customer first" + link to C03; the fields stay editable.
  - **Geocoder outage:** alert y "Address lookup unavailable" "Enter the address manually. You can still confirm the pin on the map." (BRD p14).
  - **Outside the service area:** y warning.
  - **Pin not confirmed:** the step stays incomplete; the steps bar shows r after leaving.
  - **Stand-alone:** identifiers disabled.
  - 409 and autosave failures as §0.8.
- **Rules**: BRD p7 (step 2 fields; different postal details; map, satellite, recentre and full-screen controls; store coordinates and pin history; grid branch with NMI, meter and grid reference; disable inapplicable identifiers; flag a grid and equipment conflict), p3 (00:45 — conditional fields; grid status kept separate from the job type), p9 (each capture records the site-pin version), p14 (manual pin when lookup fails; location data privacy), p2 (Victorian pilot), T03 (NMI conditional).
- **API**: `GET /api/v1/geo/address-suggestions`, `GET /api/v1/geo/address-details/{placeId}`, `PUT /api/v1/jobs/{jobId}/site`, `POST /api/v1/sites/{siteId}/pin`, `GET /api/v1/sites/{siteId}/pin-history`, `PATCH /api/v1/jobs/{jobId}`.

### C05 — System equipment   (`/jobs/:jobId/edit/equipment`)
- **Sources**: `screens/C05.html`; `C05_System_equipment.jpg`; demo.js; UI-JW-01.
  - demo.js search samples: AX-500, KP10, BC-5, AX-460, KP6. Empty hint "Search by brand or model" / "Try AX-500, KP10 or BC-5". No-match text "No matching sample".
  - UI-JW-01's typed "Panel quantity", "Panel rating (W)" and "Battery capacity (kWh, 0 if none)" are replaced by catalogue lines.
- **Purpose / users**:
  - Step 3: choose listed models from the shared read-only catalogue, set quantities, answer the battery questions and see system totals (BRD p7 step 3 + capacity check; p6).
  - Requires `jobs.create` or `jobs.edit` plus `catalogue.read`.
- **Layout**:
  1. Frame: h1 "System equipment"; p "New STC job / SL-1048 / Step 3 of 6"; steps bar (1–2 complete, 3 current).
  2. Grid `1.8fr 1fr`.
  3. Left Panel h2 "Search the shared catalogue":
     - Search slot (`search`; placeholder "Search by brand, model or series"; trailing teal link "Clear" once text exists).
     - Result listbox under the slot. Each tile:
       - mark by category (`sun` panel, `zap` inverter, `battery` battery);
       - b "{brand} • {model}" ("Aurora Works • AX-500");
       - small "{Category} / {rating} / {series} series / listed to {expiresOn}" ("Panel / 500 W / AX series / listed to 03 Jun 2028");
       - trailing `circle-check` and `.active` when the model is already on the job.
     - Equipment table `smalltable`: "Model" | "Type" | "Unit rating" | "Qty" | "Total" + a trailing remove column (proposed).
     - Battery question grid, 2 columns (PVB with at least one battery line): "Aggregated battery control?" (select) and "Manufacturer defaults changed?" (select). When the second is "Yes", a full-width textarea "Describe the changed settings *" follows.
     - Row: link btn `plus` "Add model" (left) and link btn `send` "Request a missing model" (right).
  4. Right stack:
     - Panel dark, eyebrow "System totals": keys "Solar capacity" "11 kW DC", "Inverter output" "10 kW AC", "DC to AC ratio" "1.10", "Storage nominal" "31.2 kWh", "Storage usable" "30 kWh".
     - Alert g `circle-check` b "All three models selected" + "Check listing dates against the actual installation before submission."
     - Item: mark g `lock-keyhole`, b "Read-only catalogue", small "Maintained by Super Admin" (static; not a link).
  5. Footer: "Back" → site; "Continue" → details.
- **Data**:
  - **Search:** `GET /api/v1/catalogue/products?q=&validOn={installationDate or today}&jobType=&pageSize=8` returns, per product: `{ id, category, manufacturer, brand, series, model, variant, currentVersionId, rating { panelW | nominalAcKw | nominalKwh, usableKwh }, approvedOn, expiresOn, status, selectability { selectable, state, reason } }`.
    - `state` is one of `active`, `expiring`, `pending_verification`, `not_yet_listed`, `expired`, `retired`.
    - Battery models are hidden for PV jobs, with small "Battery models are hidden for Solar PV jobs."
  - **Lines:** `GET /api/v1/jobs/{jobId}/equipment` → `{ lines[], totals, battery, warnings[] }`.
    - Each line: `{ id, lineNo, category, productId, productVersionId, snapshot { brand, model, series, panelW, nominalAcKw, nominalKwh, usableKwh, listingId, approvedOn, expiresOn }, snapshotTakenAt, snapshotStatus, quantity, lineTotal }`.
    - `totals`: `{ dcKw, acKw, dcAcRatio, batteryNominalKwh, batteryUsableKwh, panelCount, inverterCount, batteryModuleCount }`.
    - `battery`: `{ aggregatedControl, defaultsChanged, settingsDescription }`.
  - **Row display:**
    - Model: b "{brand} {model}" ("Aurora Works AX-500") + small "Listing to {snapshot.expiresOn}" ("Listing to 03 Jun 2028") + a listing or snapshot pill when not plainly active (§0.3).
    - Type: "Panel" / "Inverter" / "Battery".
    - Unit rating: "500 W" / "10 kW" / "5 kWh usable".
    - Qty: number input.
    - Total: "11 kW DC" (qty × W ÷ 1,000) / "10 kW AC" (qty × kW) / "30 kWh" (qty × usable kWh).
    - All values come from the dated snapshot, not the live catalogue (BRD p3, p6).
  - **Totals** (computed by the server, BRD p7):
    - DC kW = Σ(panel qty × W) ÷ 1,000.
    - AC kW = Σ(inverter qty × nominal AC kW).
    - Ratio = DC ÷ AC; hidden when AC = 0.
    - Storage nominal = Σ(qty × nominal kWh); storage usable = Σ(qty × usable kWh). Both are hidden for PV.
    - Stored on `jobs.dcKw`, `acKw`, `batteryNominalKwh`, `batteryUsableKwh`, `panelCount`, `inverterCount`, `batteryModuleCount`.
    - The sample BC-5 has 5.2 kWh nominal and 5 kWh usable, so 6 modules give 31.2 kWh nominal and 30 kWh usable.
  - **Alert variants:**
    - Every required category present and no line issues → g "All three models selected" when there is exactly one panel, one inverter and one battery line; otherwise "All required equipment selected". The body is unchanged.
    - A category missing → r `alert-circle` "Select at least one panel." (or inverter or battery).
    - A listing problem → r "{model} isn't listed on {installationDate}", or y "{model} is waiting for listing verification".
    - Loading-limit warning → y (§0.9). It appears only against a verified manufacturer limit (BRD p7).
- **Inputs**:
  - **Search:**
    - Text 1–80, debounce 300 ms; ↑ / ↓ / Enter choose; Esc clears.
    - Results that can't be chosen (expired, retired, not yet listed) are greyed out with their reason.
    - Empty query hint "Search by brand, model or series". No match: "No listed model matches '{q}'." + link "Request a missing model".
  - **Choosing a result** → `POST /api/v1/jobs/{jobId}/equipment` `{ productId, quantity: 1 }`, then focus moves to that line's Qty.
    - If the model is already on the job, focus moves to the existing line instead, with small "Aurora Works AX-500 is already on this job."
    - A `pending_verification` model can be added with a y pill; approval is held (§0.9).
  - **Qty:** integer 1–9,999. Saves 800 ms after typing → `PATCH /api/v1/jobs/{jobId}/equipment/{lineId}` `{ quantity, expectedVersion }`.
  - **Remove:** icon btn `x` (aria-label "Remove Aurora Works AX-500") → `DELETE …/equipment/{lineId}`.
    - Toast "Removed Aurora Works AX-500." + "Undo" for 10 s; Undo re-adds the same product version.
  - **Battery questions:** selects with placeholder "Select", options "Yes" / "No". "Describe the changed settings *" is a textarea of at most 1,000 characters.
    - Saved through `PATCH /api/v1/jobs/{jobId}` `{ battery: {...} }`. The server writes `batteryAggregatedControl`, `batteryDefaultsChanged` and `batterySettings.description` to every battery line.
  - **"Add model"** focuses the search slot.
  - **"Request a missing model"** opens the request modal (defined in UI-CA-05), prefilled with the searched text, the category and `jobId`. The v3 link target C29 means the outcome later arrives as a notification.
  - **Newer catalogue record** (`stale`) → inline link "Use latest record". It opens modal "Update to catalogue record v4?", which lists the changed fields (e.g. "Usable capacity 5 → 5.1 kWh"), btn "Keep current" / primary "Update" → `PATCH …/equipment/{lineId}` `{ refreshSnapshot: true }`.
- **Actions**:
  - Each write returns the updated lines, totals and validation.
  - The server then re-runs the indicative estimate as a system action when a published, verified rule exists for the date and region. Otherwise the job estimate is marked `unavailable` with a reason (BRD p11).
  - Audit `job.equipment_added`, `job.equipment_updated`, `job.equipment_removed` (product version, quantity before and after).
  - "Continue" → `/jobs/:jobId/edit/details`. No notifications.
- **States**:
  - **No installation date:** alert b "Listing dates are checked against today until you set the installation date."
  - **Catalogue unavailable:** alert r "We couldn't search the catalogue." + btn "Try again".
  - **No lines:** table row "No equipment selected yet."; totals "0 kW".
  - **PV job:** no battery rows, storage keys or battery questions (T03).
  - **Listing no longer valid after a date change:** r line pill; the step becomes incomplete.
  - **Pending verification:** y pill + a C08 "Before approval" item.
  - 409 and autosave failures as §0.8.
- **Rules**: BRD p6 (read-only catalogue maintained by Super Admin; missing models are requested, never typed into a live job; dated copy; revalidate at the installation date; flag stale snapshots; source outages recorded as pending verification), p7 (find active models by brand, partial model or series; several lines with positive whole quantities; panel and inverter required for PV; linked battery data for PVB, including aggregated control and changed defaults; capacity check; loading warnings only against validated limits), p3 (01:20–02:10 — separate energy units), p4 (companies cannot edit the catalogue), T03.
- **API**: `GET /api/v1/catalogue/products`, `GET` / `POST /api/v1/jobs/{jobId}/equipment`, `PATCH` / `DELETE /api/v1/jobs/{jobId}/equipment/{lineId}`, `PATCH /api/v1/jobs/{jobId}`, `POST /api/v1/catalogue/model-requests`.

### C06 — Installation details   (`/jobs/:jobId/edit/details`)
- **Sources**: `screens/C06.html`; `C06_Installation_details.jpg`. UI-JW-01 "Property type" (its value "Single storey" is really the storeys) and "Installation classification" ("New system") map here.
- **Purpose / users**:
  - Step 4: classification, property and history questions, the deeming period and notes (BRD p7 step 4; p3 02:10–02:51).
  - Requires `jobs.create` or `jobs.edit`.
- **Layout**:
  1. Frame: h1 "Installation details"; p "New STC job / SL-1048 / Step 4 of 6"; steps bar (1–3 complete, 4 current).
  2. Grid `1.65fr 1fr`.
  3. Left Panel h2 "How is this system being installed?":
     - Tile radio group, 2 × 2:
       - "New system" / "First PV at this site" (`home`)
       - "Replacement" / "Prior system removed" (`refresh-ccw`)
       - "Additional" / "Separate new unit" (`copy-plus`)
       - "Extension" / "Add to existing array" (`expand`)
       - The selected tile is `.active` with mark g + `circle-check`; the others have mark n.
     - Field grid, 2 columns: "Property type", "Building status", "Storeys", "Mounting", "Deeming period", "Previous failed claim?", "Multiple units at this site?", "Previous system".
     - Conditional sub-panels (see Inputs).
     - Proposed "Checklist conditions" grid, 2 columns: "Separate meter box?" and "Certificate of Electrical Safety needed?".
     - Full-width textarea "Additional details".
  4. Right stack:
     - Decorative photo 219 px.
     - Panel h2 "Applicable checks": keys "Property" "Residential", "Storage" "Included", "History" "No prior system". Proposed extra keys: "Meter box" "Shared with switchboard" and "Safety certificate" "Required".
     - Alert b `info` b "Check previous installations" + "A replacement or extension requires the previous capacity and details of removed equipment." (static copy).
  5. Footer: "Back" → equipment; "Continue" → team.
- **Data**:
  - Job fields:
    - `job.classification` (`new`, `replacement`, `additional`, `extension`), `job.propertyUse`, `job.buildingStatus`, `job.storeys`, `job.mounting`;
    - `job.deemingPeriodMode` (proposed, `maximum` | `specified`) + `job.deemingPeriodYears`;
    - `job.previousFailedClaim` + `previousFailedClaimNotes`, `job.multipleSystemsAtAddress`;
    - `job.previousSystem` `{ installedYear, capacityKw, description, removedUnits[] }`;
    - `job.meterBoxSeparate`, `job.coesRequired`, `job.notes`.
  - **Applicable checks** values:
    - Property = property type label, or "Not set".
    - Storage = "Included" (PVB) or "Not included" (PV).
    - History = "No prior system" (New system), "Previous system recorded", or r "Details missing".
    - Meter box = "Separate" or "Shared with switchboard".
    - Safety certificate = "Required" or "Not required".
  - **Deeming options:** `GET /api/v1/jobs/{jobId}/rule-options` → `{ available, ruleVersion { id, name, versionNo }, deemingPeriods: [{ mode: "maximum", years, label: "Maximum eligible" }, { mode: "specified", years, label: "{n} years" }…], reason? }`.
    - The options come from the published, verified PV rule version effective on the installation date and region (BRD p3 "Restrict the period to approved options for the installation date").
    - The list is never hardcoded.
- **Inputs**:
  - **Classification:** required; default `new`.
  - **Property type:** "Residential" | "School" | "Commercial" | "Other".
  - **Building status:** "Existing" | "New build" | "Under construction".
  - **Storeys:** "Single storey" (1) | "Two storeys" (2) | "Three or more storeys" (3).
  - **Mounting:** "Building or structure" | "Ground mounted or free standing".
  - **Deeming period:**
    - Select from the rule options. "Maximum eligible" shows small "{n} years under {ruleVersion.name}".
    - With no installation date: disabled + small "Set the installation date to see the allowed periods."
    - With no verified rule: disabled + small y "No verified rule covers 17 Dec 2026. The estimate will show as unavailable." (BRD p11).
  - **Previous failed claim?:** "No" | "Yes". "Yes" reveals "Previous claim details *" (textarea ≤ 1,000).
  - **Multiple units at this site?:** "No" | "Yes". "Yes" shows small b "Describe the other systems in Additional details."
  - **Previous system:** "None" | "Previous system recorded".
    - New system forces "None" and disables the select with the reason "A new system has no previous installation."
    - Replacement, Additional and Extension default to "Previous system recorded", which reveals h3 "Previous system": "Installed year" (YYYY, 1990 to this year), "Previous capacity (kW)" (decimal ≥ 0, 2 dp) and "Description" (textarea ≤ 1,000).
    - For Replacement only, a table "Removed units" (Category select, Brand, Model, Quantity ≥ 1) + link btn `plus` "Add removed unit".
  - **Separate meter box?:** Yes / No (default No). **Certificate of Electrical Safety needed?:** Yes / No (default from company settings, seed Yes).
    - They decide the conditional tasks ARR-04 and DOC-01 (Task_matrix) when the job is assigned.
  - **Additional details:** textarea ≤ 2,000 with counter "48 / 2,000" + small muted "Shared with the field team." It is included in the job package.
- **Actions**:
  - Autosave → `PATCH /api/v1/jobs/{jobId}`.
  - Changing the classification, deeming period or installation date re-runs the estimate (system action) or marks it unavailable.
  - Audit `job.updated`. "Continue" → `/jobs/:jobId/edit/team`.
- **States**:
  - Only the classification is needed for assignment; the other questions are "Approve" items (§0.9). The step therefore shows complete once the classification is set and there are no format errors.
  - Missing approval details are listed in C08 "Before approval".
  - **Rule service unavailable:** deeming select disabled + link "Try again".
  - 409 and autosave failures as §0.8.
- **Rules**: BRD p7 step 4 (new, replacement, additional or extension; previous system and removed units; building status, use, storeys, mounting, allowed deeming period, previous failed claim, multiple units, notes), p3 (request relevant history; restrict the period to approved options for the installation date), p11 (deeming period is part of PV validation; missing or unverified rule → "Estimate unavailable"; nothing hardcoded), p6 (conditional tasks evaluated against the job), T03.
- **API**: `GET /api/v1/jobs/{jobId}/rule-options`, `PATCH /api/v1/jobs/{jobId}`.

### C07 — Team and assignments   (`/jobs/:jobId/edit/team`)
- **Sources**: `screens/C07.html`; `C07_Team_and_assignments.jpg`.
  - UI-JW-01 had a single free-text "Assigned installer" field; it maps here.
  - UI-CA-04 supplies the team records and accreditation states.
- **Purpose / users**: step 5 (BRD p7 step 5; p6 instantiation):
  - choose the crew;
  - check each person's role, access, credentials, expiry, schedule and stage ownership;
  - assign the template's standard task groups with due times;
  - preview the dispatch.
  - `jobs.assign` can change it. Users with only `jobs.read` see it read-only. Credential pills need `team.read`.
- **Layout**:
  1. Frame: h1 "Team and assignments"; p "New STC job / SL-1048 / Step 5 of 6"; steps bar (1–4 complete, 5 current).
  2. Panel h2 "Assign the installation team" + link btns `plus` "Add team member" (proposed; opens the picker) and `user-plus` "Invite team member" (v3).
     - Table: "Team member" | "Role" | "Credentials" | "Assignment" | "Due" + trailing remove column (proposed).
     - Sample rows:

       | Team member | Role | Credentials | Assignment | Due |
       |---|---|---|---|---|
       | Leo Chen | Installer | g "Verified" | "Stage photos" | "17 Dec • 15:00" |
       | Eli Walsh | Technician | g "Active" | "PV and inverter scans" | "17 Dec • 14:00" |
       | Zoe Lin | Designer | g "Verified" | "Design sign-off" | "17 Dec • 16:00" |
       | Jack Smith | Electrician | g "Verified" | "Electrical checks" | "17 Dec • 16:00" |

  3. Grid `1.55fr 1fr`:
     - Left Panel h2 "Assign standard tasks":
       - Field grid, 2 columns, one assignee select per field-capture group: "Start, mid and end selfies" → "Leo Chen"; "Panel and inverter labels" → "Eli Walsh"; "Battery module serials" → "Leo Chen"; "Switchboard and meter" → "Jack Smith".
       - Under each select, small link "Due 17 Dec • 15:00" (proposed).
       - Alert b `info` b "Shared checklist • PVB v4" + "You can change assignees and due dates. Super Admin maintains task definitions." (body is static copy).
     - Right Panel dark, eyebrow "Dispatch preview": keys "Crew" "4 people", "Arrival" "08:30 AEDT" (+ link "Change", proposed), "Panel scans" "22", "Battery scans" "6", "Signature roles" "4".
  4. Footer: "Back" → details; "Continue" → review.
- **Data**:
  - **Plan:** `GET /api/v1/jobs/{jobId}/assignment-plan` returns:
    - `templateVersion { id, label: "PVB v4", versionNo }`;
    - `team[]`, each `{ memberId, name, jobRole, isPrimary, credentialCheck { status, label, tone, reason?, expiresOn? }, availability { status: available|booked|leave|unavailable, conflicts: [{ jobNumber, startsAt, endsAt }] }, assignmentSummary, dueAt }`;
    - `groups[]`, each `{ code, label, shortLabel, kind: field|declaration, eligibleRoles, taskCodes, perInstaller, assigneeMemberId, dueAt, applicable, notRequiredReason? }`;
    - `arrival { scheduledStartAt, scheduledEndAt }`;
    - `preview { crewCount, panelScans, batteryScans, signatureRoles, tasks: [{ code, label, requiredQuantity, applicability, notRequiredReason }] }`;
    - `issues[]`.
  - **Template version:** the `template_versions` row currently published for the job type. It is pinned when the job is assigned (BRD p6, T01). The label is "{jobType} v{versionNo}".
  - **Assignment groups:** proposed platform-owned table `task_assignment_groups`, versioned with the template. Sample groups:

    | Group (label → short label) | Tasks | Kind |
    |---|---|---|
    | "Start, mid and end selfies" → "Stage photos" | ARR-01, MID-01, END-02 | field |
    | "Panel and inverter labels" → "PV and inverter scans" | PV-01, PV-04, INV-01 | field |
    | "Battery module serials" → "Battery scans" | BAT-01–BAT-04 | field, PVB only |
    | "Switchboard and meter" → "Electrical checks" | ARR-03, ARR-04 | field |
    | "Site arrival" | CHK-01, ARR-02 | field (proposed name) |
    | "Installed components" | END-01 | field (proposed name) |
    | "Installer declaration" | SIG-01 | declaration |
    | "Design sign-off" | SIG-02 | declaration |
    | "Electrical sign-off" | SIG-03, DOC-01 | declaration |

    - Field groups (stages `arrival` → `field_handoff`) appear in "Assign standard tasks".
    - Declaration groups are fixed to the holder of the matching job role and are not shown as selects (BRD p4 "Only their own role and version").
    - Office stages (`office_review`, `export`) are not field tasks and are not assigned here.
    - SYNC-01 "Check field evidence" goes to the lead installer.
  - **Assignment column** (`assignmentSummary`): the short label of the member's first field group + " +{n}" for any further groups; members without field groups show their declaration group's short label. With the sample groups Leo shows "Stage photos +1". The v3 sample shows only the first label.
  - **Due column:** the member's earliest group `dueAt`.
  - **Credential check** (server, per member, for this job; pill map in §0.3):
    - The credential each job role needs comes from the platform setting `jobRoleCredentialRequirements`. Seed: installer → `cec_installer` whose scope covers the job type; designer → `cec_designer`; electrician → `electrical_licence` for the site's state; technician → none.
    - The credential must be `verified` with `validFrom ≤ installationDate ≤ expiresOn`.
    - The membership must be `active`. Field roles (installer, technician, electrician) need `appAccess`.
  - **Dispatch preview:**
    - Crew = number of distinct members.
    - Arrival = `jobs.scheduledStartAt` in site time, or r "Not set".
    - Panel scans = PV-04 required quantity (Σ panel qty) "22".
    - Battery scans = BAT-03 required quantity (Σ battery modules whose `serialUnit` is `module`) "6", or "Not required" for PV — never "0" with a check (BRD p6).
    - Signature roles = applicable signer roles (installer, designer, electrician, customer) "4".
- **Inputs**:
  - **"Add team member"** opens modal "Add team member":
    - Search "Name or email"; role filter chips "Installer", "Designer", "Electrician", "Technician".
    - Each row: avatar, name, role, the credential pill for this job, and availability text ("Available", "Booked 10:00–12:00 on SL-1052", "On leave").
    - Choose a row → "Job role *" select (defaults to the member's role) → primary "Add to job".
    - Source: `GET /api/v1/jobs/{jobId}/team-candidates?q=&jobRole=`.
  - **Remove:** icon btn `x` (aria-label "Remove Leo Chen from this job"). Groups assigned to that person become unassigned, with r "Choose a team member".
  - **Lead installer:** the first installer added is the lead and shows a small n pill "Lead" after the name. Row menu "Make lead installer" changes it (`job_team.isPrimary`).
  - **Group select:**
    - Options are the team members whose job role is eligible for every task in the group (`task_definitions.eligibleRoles`). Ineligible members are listed disabled with a reason, e.g. "Technicians can't take installer selfies".
    - Placeholder "Choose a team member".
    - A per-installer group with more than one installer shows read-only "Each installer": a task is created for each installer (BRD p6 "Each required installer").
  - **Group due:** link "Due 17 Dec • 15:00" opens a popover with a date (DD/MM/YYYY) and a time (HH:mm, 15-minute steps) in site time.
    - Default = installation date at the group's `defaultDueTime`, else the company setting `businessHours.end`.
  - **Arrival "Change":** popover with "Arrival *" and "Expected finish *" times on the installation date. Defaults are `businessHours.start` and `businessHours.end`. Stored in `jobs.scheduledStartAt` / `scheduledEndAt`.
- **Actions**:
  - **Every change** → `PUT /api/v1/jobs/{jobId}/assignment-plan` (`expectedVersion`).
    - The plan is draft-only: `job_team` rows without `notifiedAt` + proposed `job_assignment_groups`.
    - Nobody is notified until assignment. Audit `job.assignment_plan_updated`.
  - **"Invite team member"** → `/team/invite?returnTo=/jobs/:jobId/edit/team` (C25; `team.manage`). The new member appears with r "Not activated" until they accept.
  - **Row click** → `/team/:memberId` (member profile, company-admin-3). The v3 `data-go` C10 is the job team tab, which exists only after assignment.
  - **"Continue"** → `/jobs/:jobId/edit/review`.
  - **Edit mode** (assigned job, from C10 "Reassign tasks"):
    - Changes are staged locally. Footer primary "Save changes" opens modal "Reassign tasks?", which lists each change (e.g. "Battery module serials: Leo Chen → Maya Ross") + "Reason *". It sends `POST /api/v1/jobs/{jobId}/reassignments`.
    - Only open task instances move; accepted evidence keeps its attribution.
    - Former and new owners are notified (outbox `job.reassigned`). Audit `job.reassigned` (BRD p7 "Log reassignment and notify the former and new owners").
- **States**:
  - **No team:** table row "No one is on this job yet." + btn "Add team member".
  - **Blocking credential:** alert r above the table, "{name}'s {credential label} expired on {date}. Choose another {role} before assigning." (or the matching reason), plus the r pill (T04).
  - **Booking overlap:** y small text under the name, "Also booked 14:00–16:00 on SL-1052".
  - **No published checklist for the job type:** alert r b "No published checklist for PV + battery" + "Assignment is blocked until the platform team publishes one."
  - **PV job:** no "Battery module serials" group; "Battery scans" reads "Not required".
  - **Without `jobs.assign`:** selects are disabled with the reason "You need permission to assign jobs".
- **Rules**: BRD p7 step 5 (choose one or more installers, a designer, an electrician and technicians; validate role, access, credentials, expiry, schedule and stage ownership; assign generated tasks with due dates; notify each recipient), p6 (companies choose assignees and due times only; they cannot add, remove, rename, waive or reorder requirements; quantity rules; "Not required" with a reason), p4 (installers hold verified credentials; a technician permission never signs as the installer; designer and electrician sign only their own role), p10 (professional signatures first), T01, T04.
- **API**: `GET` / `PUT /api/v1/jobs/{jobId}/assignment-plan`, `GET /api/v1/jobs/{jobId}/team-candidates`, `POST /api/v1/jobs/{jobId}/reassignments`.

### C08 — Review and assign   (`/jobs/:jobId/edit/review`)
- **Sources**: `screens/C08.html`; `C08_Review_and_assign.jpg`. UI-JW-01 had only "Save draft" and no assign step.
- **Purpose / users**: step 6 (BRD p7 step 6; p10 Draft → Assigned):
  - confirm the customer, site, equipment, checklist, estimate and team;
  - run the dispatch checks, with errors linked to their fields;
  - assign the job.
  - `jobs.read` can view; "Assign job" needs `jobs.assign`.
- **Layout**:
  1. Frame: h1 "Review and assign"; p "New STC job / SL-1048 / Step 6 of 6"; steps bar (1–5 complete, 6 current).
  2. Grid `1.5fr 1fr`.
  3. Left stack:
     - Panel h2 "{job.name}" ("Linden Road solar") + link btn `pencil` "Edit" (→ C03).
       - Keys: "Customer" "Amelia Park"; "Site" "18 Linden Road, Brighton VIC 3186"; "Date" "17 December 2026"; "Type" "PV + battery"; "Partner" "Southern Partners"; "Retailer" "Bayline Solar".
       - Added key, required by BRD p7: "Estimate" "219 STCs (indicative)".
     - Panel h2 "Equipment and crew":
       - The C05 table; rows → `/jobs/:jobId/edit/equipment`.
       - Item: mark g `users`, b "Leo Chen and 3 others", small "PVB v4 • standard checklist", link "Edit" (→ C07).
  4. Right stack:
     - Decorative photo 189 px.
     - Panel h2 "Dispatch checks", items are `a.item` links to steps:
       - mark g `map-pin`, b "Site confirmed", small "Pin and address", pill g "Ready" (→ C04)
       - mark g `boxes`, b "3 models", small "Quantities set", pill g "Ready" (→ C05)
       - mark g `users`, b "4 assignments", small "No conflicts", pill g "Ready" (→ C07)
     - Alert g `circle-check` b "Send assignment now" + "The assigned team will receive a notification and an offline job package."
  5. Footer: "Back" → team; primary `arrow-right` "Assign job".
- **Data**:
  - `GET /api/v1/jobs/{jobId}` + `GET /api/v1/jobs/{jobId}/validation` → `{ canAssign, checks[], beforeApproval[], duplicates[] }`.
    - Each check: `{ key, state, title, detail, targetRoute, issues: [{ code, field, step, message }] }`.
    - `key` is one of `site`, `equipment`, `team`, `details`, `duplicates`, `subscription`, `template`. `state` is one of `ready`, `required`, `review`, `later`.
  - **Summary title:** "{lead installer} and {n} others" ("and 1 other"; the name alone for a crew of one).
  - **Estimate key:** the current `stc_estimates` row → "219 STCs (indicative)".
    - Unavailable → r text "Estimate unavailable" + small reason "No verified battery rule for 17 Dec 2026".
    - An unavailable estimate does not block assignment; it blocks charging later (BRD p11).
  - **Check variants:**

    | Check | Ready (g) | Not ready |
    |---|---|---|
    | Site | "Site confirmed" / "Pin and address" | r "Site not confirmed" / "Confirm the map pin"; r "Address incomplete" / "{n} address fields missing" |
    | Equipment | "{n} models" / "Quantities set" | r "Equipment incomplete" / "Select at least one panel"; r "Listing not valid" / "AX-460 listing ends before 17 Dec 2026"; y "Listing pending verification" |
    | Team | "{n} assignments" / "No conflicts" | r "Team incomplete" / "Add an electrician"; r "Credential problem" / "Leo Chen's accreditation expired"; y "{n} schedule overlaps" |
    | Job details (shown only when failing) | — | r "Job details incomplete" / "Installation date is required" (→ C38) |
    | Possible duplicate (only when found) | — | y mark `copy`, "Possible duplicate" / "SL-1031 • same site and date" + checkbox "I've checked this isn't a duplicate" (must be ticked to assign) |
    | Before approval (only when items exist) | — | n mark `clock-3`, "{n} details needed before approval" / "Deeming period, previous system", pill n `minus` "Later" (→ C06); never blocks assignment |
    | Subscription or plan (only when failing) | — | r mark `lock`, "Assignment paused" / "Subscription ended 31 Dec 2026" (→ `/billing`) |

  - **Bottom alert:**
    - `canAssign` → the v3 g alert.
    - Otherwise → alert r `alert-triangle` b "Fix {n} items before assigning" + one link per field (BRD p7 "Link errors to their fields") + link btn "Show all required items" → C38.
- **Inputs**: the duplicate acknowledgement checkbox(es).
- **Actions**:
  - **"Assign job"** (`jobs.assign`; enabled when `canAssign` is true and every acknowledgement is ticked) → `POST /api/v1/jobs/{jobId}/assignments` `{ expectedVersion, acknowledgedDuplicateJobIds }` + Idempotency-Key.
  - The server runs one transaction (BRD p15 "Validate the job and materialise standard tasks once"):
    1. **Lock and re-validate** the job row.
       - Blocked → 422 `ASSIGNMENT_BLOCKED` with issues; the page re-renders the failing checks.
       - Template changed → 409 `TEMPLATE_CHANGED`; alert y "The shared checklist changed to PVB v5. Review the task assignments." + link to C07.
    2. **Pin** `jobs.templateVersionId` (the version published now).
    3. **Materialise `job_tasks` once.** Tasks are unique per job + definition + subject member + equipment line, so a replay returns the existing tasks.
       - Quantities come from the equipment and team: PV-04 = 22, INV-01 = 1, BAT-03 = 6, and one per-installer task per installer.
       - Conditional tasks are evaluated (`meterBoxSeparate`, `coesRequired`). An inapplicable one gets `applicability = not_required` + `notRequiredReason`, e.g. "Meter box is in the switchboard enclosure".
    4. **Apply** the group assignees and due times to the tasks.
    5. **Team and visit:** set `job_team.notifiedAt` and create the `job_visits` row (`scheduledStartAt` / `EndAt`).
    6. **Status** `draft → assigned`: set `assignedAt` and `assignedBy`, insert a `job_state_history` row, keep `materialVersion` 1.
    7. **Outbox:**
       - `job.assigned` for each member: in-app + push "New job SL-1048 • Brighton • 17 Dec 08:30", deep-linked to the field app job; email or SMS per preference.
       - `job.package_ready`, so the field app downloads the offline package (BRD p8).
    8. **Audit** `job.assigned` with team, groups, template version, task counts and acknowledgements.
  - **Success** → `/jobs/:jobId` (C09) + toast "SL-1048 assigned. 4 people notified."
  - **Failure:** 422 stays on the page and shows the issues; 503 shows alert r with the retry reference. Nothing is ever partly created.
  - **Other links:** "Edit" links and check items → their steps.
- **States**:
  - **Loading.**
  - **Blocked:** button disabled; `aria-describedby` reason "Fix the required items first."
  - **Restricted mode:** button disabled with the §0.6 reason.
  - **No `jobs.assign`:** button hidden + small "Ask an administrator to assign this job."
  - **Already assigned** (old link) → redirect to `/jobs/:jobId`.
  - **Assigned by someone else meanwhile:** 409 → banner + reload.
- **Rules**: BRD p7 step 6 (review customer, site, equipment, applicable checklist, estimate and team; link errors to their fields; prevent assignment until required details pass; log reassignment), p10 (the Company Admin confirms the validated job and team; record who changed each state and when), p6 (tasks instantiated once from the published template; "Not required" with a reason), p8 (offline job package), p5 (restricted mode blocks new assignments), p11 (unavailable estimate ≠ zero), p15 (`POST /jobs/{id}/assignments`), T01, T03, T04.
- **API**: `GET /api/v1/jobs/{jobId}`, `GET /api/v1/jobs/{jobId}/validation`, `POST /api/v1/jobs/{jobId}/assignments`, `GET /api/v1/jobs/{jobId}/estimate` (company-admin-2).

### C38 — PV job validation   (`/jobs/:jobId/edit/validation`, proposed route)
- **Sources**: `screens/C38.html`; `C38_PV_job_validation.jpg`.
  - The render shows the invalid field with red text only, no red outline. Add the `aria-invalid` outline.
  - In the prototype, the C03 "Solar PV" tile links here. Acceptance test T03.
- **Purpose / users**:
  - A focused "fix required items" view. It lists only the items that block assignment, each editable in place. It works for any job type; the title adapts.
  - Reached from:
    - C08 "Show all required items" or a failed assignment;
    - the C02 Drafts "{n} required items" link;
    - a red step in the steps bar.
  - Requires `jobs.create` or `jobs.edit`. Sidebar active item: "STC jobs". No steps bar (as v3).
- **Layout**:
  1. PageHeading:
     - h1 "PV job validation" ("PV + battery job validation" for PVB).
     - p "New PV installation / Draft SL-1050 / Two required items". Template: "New {Solar PV → PV | PV + battery} installation / Draft {jobNumber} / {count in words} required item(s)".
  2. Grid `1.55fr 1fr`.
  3. Left Panel h2 "Installation details":
     - Alert r `alert-triangle` b "Complete two fields" + "Installation date and at least one panel are required before assignment." The title reads "Complete {n words} field(s)"; the body joins the issue summaries.
     - Field grid, 2 columns: "Job name" ("Brighton rooftop", shown for context) and "Installation date *" (placeholder "DD/MM/YYYY"; red error "Installation date is required.").
     - h2 "Panel details"; search slot "Search by manufacturer or model" (adds a panel line, as in C05); red error "Select at least one panel."
     - Field grid, 2 columns: "Inverter" (select showing the current inverter line "Kindred Power KP6") and "Quantity" ("1").
     - Row: btn `arrow-left` "Save draft" + primary `arrow-right` "Choose equipment".
  4. Right stack:
     - Panel h2 "PV requirements" ("PV + battery requirements" for PVB):
       - "Panel capacity" "0 kW"
       - "Inverters" "1"
       - "Battery tasks" "Not required" (PVB: "{n} module scans", or "Select a battery")
       - "Assignment": rendered as pill r `alert-circle` "Blocked", or g `circle-check` "Ready". This is a small deviation from the v3 plain text: blocked states need an icon and colour (BRD p13).
     - Alert b `info` b "Solar PV only" + "Battery questions stay hidden unless the job is converted to PV + battery." (PV only).
- **Data**:
  - `GET /api/v1/jobs/{jobId}/validation`: blocking issues only, ordered by step. Capacity and counts come from the job totals.
  - One section per step with issues:
    - "Installation details" (C03 fields)
    - "Site & grid" (C04 fields)
    - "Panel details" / "Equipment" (C05)
    - "Team" (C07)
  - Complex items (site pin, team, battery questions) appear as a row with the issue text + link "Go to {step name}".
- **Inputs**:
  - Same controls and validation as the owning step. Inline edits autosave exactly as in the wizard (PATCH with `expectedVersion`).
  - A fixed item shows g `circle-check` "Done" for 3 s, then collapses. The count in the sub-heading updates live (`aria-live`).
- **Actions**:
  - **"Save draft"** → flush → `/jobs?tab=drafts` + toast "Draft SL-1050 saved."
  - **Primary** goes to the first step that still has issues: "Choose equipment" → `/jobs/:jobId/edit/equipment`, "Confirm site" → site, "Choose team" → team.
  - When nothing blocks, the primary is "Review and assign" → `/jobs/:jobId/edit/review`.
  - Audit as in the owning steps.
- **States**:
  - **Nothing blocking:** alert g "All required items are complete" + primary "Review and assign".
  - **Job not a draft** → redirect to `/jobs/:jobId`.
  - **PV job with battery lines:** item "Remove the battery or switch to PV + battery" + links to C05 and C03.
  - Autosave failures and 409 as §0.8.
- **Rules**: BRD p7 (save a partial draft; prevent assignment until required details pass; link errors to their fields), p3 (C03–04 save an incomplete draft and require the missing fields before assignment), p13 (announce errors; red alert with the next permitted action; give a reason for locked actions), T03 (the draft saves with a blank date; assignment names the missing fields; battery tasks only when applicable).
- **API**: `GET /api/v1/jobs/{jobId}/validation`, `PATCH /api/v1/jobs/{jobId}`, `POST /api/v1/jobs/{jobId}/equipment`, `GET /api/v1/catalogue/products`.

---

## 3. Schedule and customers

### C31 — Crew schedule   (`/schedule`)
- **Sources**: `screens/C31.html`; `C31_Crew_schedule.jpg`. There is no UI-folder equivalent; the UI-CA-04 team records supply the rows.
- **Purpose / users**:
  - See today's crew at a glance and plan dispatch (BRD p13 "Lead with … today's crew").
  - Requires `schedule.read`.
- **Layout**:
  1. PageHeading: h1 "Crew schedule"; p "Thursday 17 December / All installers / Melbourne local time"; primary `plus` "New job".
  2. Toolbar:
     - Tabs "Day" | "Week" | "List".
     - Right side: icon btns `chevron-left` "Previous day" and `chevron-right` "Next day" (proposed); btn `calendar` "17 Dec 2026" (date picker); link "Today" (proposed; hidden when the date is today); filter chip "All installers" ▾ (proposed; v3 shows this only in the sub-heading).
  3. Panel h2 "Today’s assignments" (another date: "Assignments for 18 Dec 2026").
     - Table: "Team member" | "08:00–10:00" | "10:00–12:00" | "12:00–14:00" | "14:00–16:00".
     - First cell: b name + small role. Slot cells hold one or more pills.
     - Sample grid:

       | Team member | 08:00–10:00 | 10:00–12:00 | 12:00–14:00 | 14:00–16:00 |
       |---|---|---|---|---|
       | Leo Chen (Installer) | b "SL-1048 • Arrival" | b "Installation" | r "Module check" | y "Sign-off" |
       | Eli Walsh (Technician) | b "Site checks" | b "PV scans" | n "Available" | b "SL-1052" |
       | Maya Ross (Installer) | b "SL-1047" | b "Installation" | y "Inspection" | n "Available" |
       | Zoe Lin (Designer) | n "Available" | b "Plan review" | y "Sign-off" | b "SL-1053" |
       | Jack Smith (Electrician) | b "SL-1048" | b "Site checks" | y "External COES" | n "Available" |

  4. Alert b `info` b "Dispatch check" + "Confirm accreditation and travel time before changing the assigned crew." (static copy).
- **Data**:
  - `GET /api/v1/schedule?view=day&date=2026-12-17&roles=&memberIds=` → `{ date, timezone, slots: [{ start: "08:00", end: "10:00" }], rows[] }`.
    - Each row: `{ memberId, name, role, cells: [{ slotIndex, state: available|leave|unavailable|booked, entries: [{ jobId, jobNumber?, label, tone, icon }] }] }`.
  - **Slots:** 2-hour columns across the company's `businessHours` (seed 08:00–16:00 gives 4 columns; 08:00–18:00 would give 5).
  - **Rows:** active members holding a field or sign-off job role (installer, technician, designer, electrician), ordered by role then name.
    - "All installers" (v3 wording) = every such member. The chip can narrow to a role or to people.
  - **Entries** come from `job_visits` (the scheduled window) joined to `job_team`, plus the member's `job_tasks` due in the slot:
    - The first slot of a visit shows "{jobNumber} • {stage}" ("SL-1048 • Arrival").
    - Later slots show the stage or group short label: "Installation", "PV scans", "Module check", "Sign-off", "Site checks", "Plan review", "Inspection", "External COES".
    - A slot with no specific task shows the job number ("SL-1052").
  - **Tone:**
    - r `alert-circle`: the member has an open blocker issue on that job or task ("Module check").
    - y `clock-3`: waiting — sign-off pending, external document, inspection.
    - b `circle-dot`: booked or working.
    - g `circle-check` "Done": completed tasks (proposed).
    - A free slot inside the member's availability → n `minus` "Available". Leave → n `minus` "Leave". Outside the working pattern → n `minus` "Unavailable".
  - **Week view:** rows = members; columns Monday–Sunday ("Mon 14"). Each cell holds job pills (job number) + small booked hours.
  - **List** → `/jobs?from={date}&to={date}` (v3 href C02).
- **Inputs**: view tabs (`?view=`); date (`?date=YYYY-MM-DD`, default today in the company time zone); member filter (`?roles=` or `?memberIds=`).
- **Actions**:
  - Pill click → `/jobs/:jobId/team` (C10; v3 rows use `data-go` C10).
  - Name cell → `/team/:memberId`.
  - "New job" (`jobs.create`) → `/jobs/new`.
  - No writes: crews are changed in C07 or C10 (hence the "Dispatch check" alert).
- **States**:
  - Loading: skeleton grid.
  - **No members:** "No field team members yet." + link "Invite team member" (`team.manage`).
  - **No bookings:** every slot "Available".
  - **Non-working day:** every slot "Unavailable" + small "Non-working day".
  - **More than 30 members:** virtualised rows with a sticky first column.
  - Errors as §0.6.
- **Rules**: BRD p13 (today's crew; colour + icon + text), p7 (schedule validated in step 5), p14 (no continuous location tracking: the schedule shows bookings only, never live positions).
- **API**: `GET /api/v1/schedule`.

### C32 — Customer directory   (`/customers`)
- **Sources**: `screens/C32.html`; `C32_Customer_directory.jpg`; demo.js (search filters the rows); UI folder `01-Company-Admin/03-Customers.jpg` (UI-CA-03).
- **Purpose / users**:
  - Find an existing customer and reuse their contact and site details.
  - Browse customers.
  - Requires `customers.read`. Selecting a customer into a job also needs `jobs.create` or `jobs.edit`.
- **Layout**:
  1. PageHeading: h1 "Customer directory"; p "Find an existing customer to reuse their contact and site details."; primary `user-plus` "New customer".
  2. Toolbar: search slot "Customer, email, mobile or address"; filter chips "Type" ▾, "Suburb" ▾, "Recent jobs" ▾.
  3. Panel h2 "Customer records".
     - Table: "Customer" | "Site" | "Email" | "Mobile" | "Latest job" | "Action" (link btn "Select").
     - Sample row: "Amelia Park" | "Brighton" | "amelia@example.test" | "0491 570 006" | "SL-1048" | "Select".
  4. Alert b `info` b "Confirm each installation site" + "One customer can have multiple sites. Verify the address and site pin for every new job." (static copy).
  5. Pagination (proposed; v3 shows five rows): "Showing 1–20 of 212 customers" + "Previous" / "Next".
- **Modes**:
  - **Select mode** (`?mode=select&jobId=`): alert b above the toolbar "Choose a customer for SL-1048" + link "Cancel" (→ back to C03). The action label is "Select".
  - **Browse mode:** the action label is "New job".
- **Data**:
  - `GET /api/v1/customers?q=&type=&suburbs=&recent=&page=` → each item `{ id, displayName, type, siteSummary { suburb, count }, email, mobile, latestJob { id, jobNumber, status } }`.
  - Site = "Brighton", or "Brighton +1" when the customer has several sites.
  - Email, or "—".
  - Mobile in AU format, or "—" (the missing reason is in the title).
  - Latest job = link "SL-1048".
- **Inputs**:
  - **Search:** at least 2 characters, debounce 300 ms. Matches name, organisation, email, mobile digits, street, suburb and postcode. Kept in history state only (§0.7).
  - **Type:** All | Individual | Organisation.
  - **Suburb:** multi-select with typeahead over the customers' distinct suburbs.
  - **Recent jobs:** Any time | Last 30 days | Last 90 days | Last 12 months | No jobs.
- **Actions**:
  - **Select** (select mode) → `PUT /api/v1/jobs/{jobId}/customer` `{ customerId, expectedVersion }`.
    - Then back to `/jobs/:jobId/edit/customer` + toast "Amelia Park added to SL-1048."
    - A customer with more than one site gets the C04 site chooser.
    - Audit `job.customer_linked`.
  - **New job** (browse mode) → `/jobs/new?customerId=`. C03 opens with the customer linked at the first save.
  - **Row click** → `/customers/:customerId` (detail in UI-CA-03). **Latest job link** → `/jobs/:jobId`.
  - **"New customer"** → `/jobs/new` (v3 href C03; customers are created through jobs). In select mode it returns to C03 with empty customer fields.
- **States**:
  - **Empty directory:** "No customers yet. Customers are added when you create a job." + primary "New job".
  - **No results:** "No customers match '{q}'." + link "Clear search".
  - Loading and errors as §0.6.
- **Rules**: BRD p7 (select a customer or add an individual or organisation; one customer, many sites; confirm each site), p13 (search and filters kept on return), p14 (privacy: search text kept out of URLs and logs).
- **API**: `GET /api/v1/customers`, `PUT /api/v1/jobs/{jobId}/customer`.

---

## 4. UI-folder screens

### UI-CA-01 — Dashboard   (`/dashboard`)
- **Sources**: UI folder `01-Company-Admin/01-Dashboard.jpg`. v3 equivalent: C01 (build C01; this section records the differences and the extras kept).
- **Visible UI-folder content**:
  - Sidebar: logo "Solara" + tagline "COMPLIANCE CLOUD"; a "Company" dropdown; items Dashboard, STC Jobs, Customers, Installation Team, Equipment Catalogue, Evidence Review, Signatures, Documents, Audit Issues, STC Calculator, Billing & Credits, Reports, Notifications, Settings; footer "DEMO ENVIRONMENT · AU".
  - Header: "Company workspace / Dashboard", text button "Notifications", avatar "NK" + "Demo Admin".
  - Heading "Good afternoon, Admin", "Here is your solar compliance workspace overview." and button "+ Create job".
  - Banner "Interactive demo · All figures and records are illustrative. No live regulatory or payment connection."
  - KPIs "Total jobs 5 · All installation jobs", "Awaiting review 1 · Requires attention", "Estimated STCs 504 · Indicative only", "Audit issues 1 · Correction required".
  - Chart "Installation activity · Sample weekly trend" (bars, Mon–Sun).
  - Panel "Job status": Assigned, In progress, Review, Audit, Approved — 1 each.
  - Table "Recent installation jobs": JOB ID ("STC-1048"), CUSTOMER / SITE ("Alex Morgan" / "Doncaster, VIC"), TYPE, PV CAPACITY, EST. STCS, STATUS, "View →".
- **Differences and decisions** (v3 wins unless stated):
  - **Tagline** dropped.
  - **Nav labels** use v3 sentence case: "STC jobs", "Team members", "Equipment catalogue", "Evidence review", "Audit issues", "STC calculator", "Billing". Every UI-folder module stays in the nav (§0.1).
  - **Header:** breadcrumb, bell icon and the sidebar user block, as in v3.
  - **Greeting** → "Installation dashboard" + the date and location line. "+ Create job" → "New job".
  - **Demo banner:** not shown in production. Non-production builds show a dismissible alert n `flask-conical` b "Test environment" + "Records are test data. No live regulatory or payment connection." (dismissed per session) and the sidebar environment badge.
  - **KPIs** → the v3 KPIs. "Indicative only" becomes the tooltip of the Estimated STCs card.
  - **Weekly bar chart** → the v3 "Jobs created" daily line chart.
  - **"Job status" panel:** not added. Status counts live in the C02 tabs and the C33 "Current results" panel. The UI-folder "Assigned" pill is amber; v3 uses n `minus`.
  - **Table** → the v3 "Recent installations" columns, with the tenant prefix ("SL-"). The job number is a keyboard-reachable link, which replaces "View →".
- **Company switcher** (from the UI-folder "Company" dropdown; proposed):
  - Shown only when `GET /api/v1/auth/memberships` returns more than one active company.
  - The org card becomes a button (`chevrons-up-down`) that opens a menu of trading names with the user's role in each.
  - Choosing one → `POST /api/v1/auth/switch-company { companyId }`. This issues a new session scoped to that tenant (audit `auth.company_switched`) → `/dashboard`.
  - Unsaved wizard changes trigger the unsaved-changes guard first.
  - Errors: 403 when the membership is no longer active → toast "You no longer have access to {company}."
- **States, data, inputs, actions, rules, API:** as C01, plus `GET /api/v1/auth/memberships` and `POST /api/v1/auth/switch-company` (shared auth module) for the switcher.

### UI-CA-02 — STC Jobs   (`/jobs`)
- **Sources**: UI folder `01-Company-Admin/02-STC-Jobs.jpg`. v3 equivalent: C02.
- **Visible UI-folder content**: title "STC jobs"; subtitle "Create, manage and review PV and PVB installations."; search "Search jobs, customers or address"; status select "All"; buttons "Export CSV" and "+ Create job"; table JOB ID / CUSTOMER / SITE / TYPE / PV CAPACITY / EST. STCS / STATUS + "View →" with job numbers "STC-1048…" and status labels "Review", "Audit", "Approved", "In progress", "Assigned". No tabs, selection or pagination.
- **Differences and decisions**:
  - Subtitle and search placeholder → v3 copy.
  - The single status select → v3 tabs + filter chips + C33.
  - "Export CSV" kept, with the C02 behaviour. "+ Create job" → "New job".
  - Columns → v3 columns: adds reference, installation date, installer and selection; PV capacity becomes "System" ("PVB • 11 kW").
  - Status labels "Review" / "Audit" → "In review" / "Correction".
  - v3 adds selection totals and pagination (BRD p13).
- **Everything else**: as C02 (layout, data, inputs, actions, states, rules, API).

### UI-CA-03 — Customers   (`/customers`; detail `/customers/:customerId`, proposed)
- **Sources**: UI folder `01-Company-Admin/03-Customers.jpg`. v3 equivalent: C32 (list). No v3 design exists for the detail page; it is specified below in v3 style.
- **Visible UI-folder content**: title "Customers"; subtitle "Customer directory derived from local jobs."; table CUSTOMER / SITE / EMAIL / JOB, with emails shown as "—".
- **Differences and decisions**:
  - Title and subtitle → v3 ("Customer directory"). Records are server-side, not derived from local jobs.
  - v3 adds the Mobile, Latest job and Action columns, the search, the filters and the site alert. The nav label "Customers" is unchanged.
- **Customer detail page** (`/customers/:customerId`; sidebar "Customers" active; breadcrumb "Bayline Solar › Amelia Park"):
  - **Purpose / users:** one customer's contact details, sites and jobs. `customers.read`; editing needs `customers.manage`.
  - **Layout:**
    1. PageHeading: h1 "{displayName}" ("Amelia Park"); p "{Individual | Organisation} • {n} jobs • customer since {createdAt}" ("Individual • 1 job • customer since 02 Dec 2026"). Actions: btn `pencil` "Edit details" (`customers.manage`); primary `plus` "New job" (`jobs.create` → `/jobs/new?customerId=`).
    2. Grid `1.6fr 1fr`.
    3. Left:
       - Panel h2 "Jobs": table "Job / reference" | "Installation" | "Site" | "System" | "Status"; rows → `/jobs/:jobId`.
       - Panel h2 "Sites": table "Address" | "Pin" (g "Confirmed • v1" / y "Not confirmed") | "Jobs"; a row → that site's latest job at `/jobs/:jobId/edit/site`, or C39 for non-draft jobs.
    4. Right: Panel h2 "Contact details" with keys "Phone", "Mobile", "Email", "Preferred channel", "Missing channel" (shown only when a reason exists); organisations add "ABN" and "Contact". Alert b `info` b "Contact changes apply to every job" + "New signing links use the current details."
  - **Data:** `GET /api/v1/customers/{customerId}` → `{ customer, sites[], jobs[] }`, scoped to the tenant.
  - **Inputs:** "Edit details" modal with the same fields and validation as the C03 customer block. btn "Cancel" / primary "Save changes".
  - **Actions:** Save → `PATCH /api/v1/customers/{customerId}` (`expectedVersion`) → toast "Customer details updated." Audit `customer.updated`. Open signature requests are not resent automatically; the signatures group owns resending.
  - **States:** loading or error (§0.6); 404 for an unknown or other-tenant ID; 409 banner; archived customer (`archivedAt`) → read-only + alert n "Archived customer".
  - **Rules:** BRD p7 (customer → sites → jobs), p14–p15 (record scope; privacy).
  - **API:** `GET /api/v1/customers/{customerId}`, `PATCH /api/v1/customers/{customerId}`.

### UI-CA-04 — Installation Team   (`/team`)
- **Sources**: UI folder `01-Company-Admin/04-Installation-Team.jpg`. v3 equivalent: C24 "Team members", fully specified in `company-admin-3.md`. This section fixes the UI-folder parity and the member and credential contract that C07 and C31 depend on.
- **Visible UI-folder content**:
  - Title "Installation Team"; subtitle "Manage and review workspace records."
  - Banner "Sample records for UI demonstration. Production management requires a backend."
  - Table NAME / ROLE / ACCREDITATION / STATUS: "Taylor Green" Installer "Pending verification" "Active"; "Robin Lane" Electrician "Pending verification" "Active"; "Drew Parker" Designer "Pending verification" "Active".
- **Differences and decisions**:
  - The nav label "Installation Team" becomes "Team members" at `/team` (C24).
  - The banner is dropped (real backend).
  - The UI-folder "Accreditation" status is covered by C24's "Credential expiry" column and its "Credential status" filter (Verified / Expiring / Expired / Pending verification / Missing / Not applicable). "Pending verification" = credential status `pending`, which blocks assignment in C07.
  - The UI folder shows member status and credential status as separate columns. C24 combines them in one status pill by precedence; that keeps parity.
- **Purpose / users** (for this group): C07 and C31 must show the same people and credential states as `/team`. Requires `team.read`; the job-specific check needs `jobs.assign`.
- **Data contract used here** (owned by this group; it extends the C24 list):
  - `GET /api/v1/jobs/{jobId}/team-candidates?q=&jobRole=` → items `{ memberId, userId, name, initials, jobRoles: [installer|designer|electrician|technician], membershipStatus, appAccess, webAccess, credentialCheck { status, label, tone, reason?, expiresOn? }, availability { status, conflicts[] } }`.
  - It is evaluated against the job's installation date, job type and site state. Credential numbers are never returned in full: last 4 characters only.
  - `GET /api/v1/schedule` uses the same members, filtered by role.
- **Actions**: row → `/team/:memberId`; "Invite team member" → `/team/invite` (both company-admin-3). Credentials are verified in C25 (company-admin-3).
- **States**: invited, not yet activated → C07 r "Not activated"; suspended or removed → not offered in C07; credential expiring within `credentialExpiryWarningDays` → C24 y "Expiring", while C07 keeps g "Verified" + small expiry date when the credential is still valid on the installation date.
- **Rules**: BRD p4 (record licence type, accreditation, scope, expiry and evidence; activation required; sessions revoked and open work reassigned on removal), p7 (credentials and expiry validated at assignment), T04.
- **API**: `GET /api/v1/jobs/{jobId}/team-candidates`; `GET /api/v1/team/members` (company-admin-3).

### UI-CA-05 — Equipment Catalogue   (`/catalogue`, `/catalogue/:productId`)
- **Sources**: UI folder `01-Company-Admin/05-Equipment-Catalogue.jpg`. There is no company-side v3 screen: v3 shows only the C05 item "Read-only catalogue — Maintained by Super Admin". The visual pattern comes from `screens/S08.html` and `screens/S09.html` with every edit control removed.
- **Visible UI-folder content**:
  - Title "Equipment Catalogue"; banner "Sample records for UI demonstration. Production management requires a backend."
  - Table CATEGORY / MANUFACTURER / MODEL / RATING / APPROVAL: Panel "Demo Solar" "PV-500" "500 W" "Unverified"; Inverter "Demo Energy" "INV-10" "10 kW" "Unverified"; Battery "Demo Storage" "BAT-5" "5 kWh" "Unverified".
- **Decisions**:
  - Built as a real read-only page in v3 style.
  - "Unverified" is shown to companies as "Pending verification".
  - No add, edit, import or export controls: catalogue writes are platform-only (BRD p4, p6).
- **Purpose / users**: company users browse the platform catalogue, check listing dates for an installation date, and request missing models or corrections. `catalogue.read`; requests need `catalogue.request`.
- **Layout (`/catalogue`)**:
  1. PageHeading: h1 "Equipment catalogue"; p "Approved models your team can select on jobs. Maintained by the Solara platform team."; action btn `send` "Request a missing model".
  2. Tabs: "All products 643" • "Panels 316" • "Inverters 214" • "Batteries 113" • "Your requests 2".
  3. Toolbar: search "Search manufacturer, brand, model or series"; chips "Manufacturer" ▾, "Listing status" ▾, "Expiry date" ▾, and "Valid on" (date DD/MM/YYYY, default today).
  4. Panel h2 "Product listings" + right-hand item: mark g `lock-keyhole` "Read-only • Maintained by Super Admin".
     - Table: "Manufacturer and model" (b "Aurora Works · AX-500" + small "AX series • AX5") | "Category" | "Rating" | "Approved" | "Expires" | "Status" | "Action" (link "View").
  5. Pagination: "Showing 1–20 of 643 models" + "Previous" / "Next".
  - "Your requests" tab: Panel h2 "Model requests"; table "Reference" | "Model" (b "{brand} {model}" + small category) | "Requested" (date + requester) | "Related job" | "Status" | "Outcome" (resolution note, or link to the added product).
- **Data**:
  - `GET /api/v1/catalogue/products?category=&q=&manufacturers=&statuses=&expiresWithinDays=&expiresBefore=&validOn=&page=`.
    - Companies see `active` and `pending_verification` products by default. Expired and retired ones appear only when the status filter asks for them. Draft products are never visible.
  - Tab counts: `GET /api/v1/catalogue/counts`.
  - Rating: "500 W" / "10 kW AC" / "5 kWh usable". Dates: "03 Jun 2025".
  - Status pill (§0.3) is evaluated for "Valid on".
  - Requests: `GET /api/v1/catalogue/model-requests` (this company only).
- **Inputs**:
  - **Search:** at least 2 characters, debounce 300 ms. Product search is not personal data, so `?q=` may stay in the URL.
  - **Manufacturer:** multi-select.
  - **Listing status:** multi — Active, Expiring, Pending verification, Expired, Retired. The first three are selected by default.
  - **Expiry date:** Any | Within 30 days | Within 90 days | Before a date.
  - **Valid on:** date.
- **Detail (`/catalogue/:productId`)**: breadcrumb "Bayline Solar › Product details".
  - h1 "Product details"; p "{Category} / {model} / Catalogue record v{versionNo}" ("Panel / AX-500 / Catalogue record v3").
  - Grid `1.6fr 1fr`.
  - Left Panel h2 "Identity and rating": read-only key grid, 2 columns (no inputs):
    - Always: "Product type" (Panel), "Manufacturer" (Aurora Works), "Brand" (Aurora Works), "Series" (AX), "Model code" (AX-500), "Variant" (AX5).
    - Panel: "Panel output (W)" (500).
    - Inverter: "Nominal AC output (kW)", "MPPT"; "Maximum DC loading ratio" only when verified.
    - Battery: "Nominal capacity (kWh)", "Usable capacity (kWh)", "Modules", "Supported configuration".
    - Then: "Listing ID" (DEMO-AX-500), "Approved on" (03 Jun 2025), "Expiry date" (03 Jun 2028), "Data source" (Product register), "Status" (pill).
    - Footer: btn `arrow-left` "Back to catalogue".
  - Right:
    - Decorative photo.
    - Panel h2 "Revision history": keys "Last verified" (15 Dec 2026), "Revision" (3), "Used on your jobs" ("{n} jobs" — this company's count only, never the platform-wide figure).
    - Alert b `lock-keyhole` b "Read-only record" + "Only the platform team can change catalogue records. Request a correction if something is wrong." + link btn "Request a correction".
- **Request modal** (shared with C05):
  - Title "Request a missing model", or "Request a correction" with the product prefilled.
  - Text: "The platform team checks the product listing before the model becomes selectable. We'll notify you when it's reviewed."
  - Fields: "Category *" (Panel / Inverter / Battery), "Brand *" (≤ 80), "Model *" (≤ 80), "Variant" (≤ 40), "Listing ID" (≤ 60), "Related job" (select from the company's drafts and open jobs; prefilled from C05), "Notes" (≤ 1,000).
  - btn "Cancel" / primary `send` "Send request" → `POST /api/v1/catalogue/model-requests` (Idempotency-Key) → toast "Request MR-0042 sent. We'll notify you when it's reviewed."
  - Conflicts:
    - 409 `PRODUCT_EXISTS` → inline "Aurora Works AX-500 is already in the catalogue." + link "View product".
    - 409 `REQUEST_EXISTS` → "Your team already requested this model (MR-0039)."
  - Audit `catalogue.model_requested`. The outbox notifies platform catalogue managers. When the request is resolved (super-admin group), the requester is notified with a link to the product or the request.
- **States**:
  - Loading and errors as §0.6.
  - No match: "No models match '{q}'." + link "Request a missing model".
  - A platform-flagged source outage shows the affected products as y "Pending verification" (BRD p6).
  - Without `catalogue.request` the request buttons are hidden.
- **Rules**: BRD p4 (Company Admin cannot edit the catalogue), p6 (read-only master data; a missing model is requested, never typed into a live job; category + manufacturer + model + variant candidate key; revalidate at the installation date; retire, never delete), p13 (state colours), p15 (platform writes on separate endpoints).
- **API**: `GET /api/v1/catalogue/products`, `GET /api/v1/catalogue/products/{productId}`, `GET /api/v1/catalogue/counts`, `GET` / `POST /api/v1/catalogue/model-requests`.

### UI-JW-01 — Create Job   (`/jobs/new`)
- **Sources**: UI folder `03-Job-Workflow/01-Create-Job.jpg`. v3 equivalent: the C03–C08 wizard, plus C38.
- **Visible UI-folder content**:
  - A modal "Create installation job" over "STC jobs", with helper text "Job number is generated automatically."
  - Fields: "Customer name", "Email", "Mobile", "Installation address", "NMI", "Meter number", "Installation date" (US format "12/16/2026"), "Job type" (PV), "Panel quantity" (22), "Panel rating (W)" (500), "Battery capacity (kWh, 0 if none)" (0), "Grid connection" ("Grid connected"), "Property type" ("Single storey"), "Installation classification" ("New system"), "Assigned installer" (free text).
  - Buttons "Cancel" / "Save draft".
- **Decision**:
  - No modal. "New job" opens the six-step wizard at `/jobs/new`.
  - "Job number is generated automatically" is honoured by issuing the number at the first save; it is shown in the C03 "Job record" panel as "Generated ID".
- **Field mapping**:

  | UI-folder field | Built as | Why |
  |---|---|---|
  | Customer name | C03 First name + Last name, or Organisation name + Contact name | Separate name parts; individual or organisation (BRD p7) |
  | Email, Mobile | C03 Email, Mobile (+ Phone and missing-channel reasons) | BRD p7 "Explain any missing contact channel" |
  | Installation address | C04 address search + structured fields + confirmed pin | Pin history (BRD p7, p9) |
  | NMI, Meter number | C04 grid block, conditional on the connection type | Disabled for stand-alone (BRD p7) |
  | Installation date (12/16/2026) | C03 DD/MM/YYYY | Day-first dates (BRD p13) |
  | Job type | C03 tiles "Solar PV" / "PV + battery" | Plan-eligible types (BRD p5) |
  | Panel quantity + Panel rating (W) | C05 catalogue panel line; rating comes from the listing snapshot | Ratings are never typed (BRD p6) |
  | Battery capacity (kWh, 0 if none) | C05 battery lines with nominal and usable kWh from the listing; "0 if none" = job type PV | Separate energy units (BRD p3) |
  | Grid connection | C04 "Connection type" (3 options) | Grid branch (BRD p7) |
  | Property type ("Single storey") | C06 "Storeys"; C06 "Property type" is Residential / School / Commercial | The UI-folder label mixes two fields |
  | Installation classification | C06 tiles | BRD p7 step 4 |
  | Assigned installer (free text) | C07 team picker with credential checks | Verified credentials (BRD p4, p7; T04) |
  | Cancel / Save draft | Wizard "Back" with leave guard / AutosavePill + "Save & exit" | Partial drafts (BRD p7) |

- **States, actions and rules**: as C03–C08 and C38; T03.

---

## Entities and fields referenced
Drizzle property names are used; the DB columns are their snake_case form. "(proposed)" marks an addition this spec needs; each one is also listed under Open questions.

- **companies**:
  - id, code, legalName, tradingName, timezone, state, suburb, status, startsOn, endsOn, rowVersion.
  - `settings`: `businessHours { start, end }`, `defaultJobPrefix`, `defaultJobType` (proposed), `credentialExpiryWarningDays` (proposed, shared with company-admin-3), `coesRequiredDefault` (proposed).
- **company_partners**: id, companyId, kind (`partner` | `retailer`), name, status.
- **Plans and subscriptions**:
  - company_subscriptions: status, startsOn, endsOn.
  - plan_versions: `eligibleJobTypes`.
  - rate_versions: pvRateCents, batteryRateCents, status, effectiveFrom, versionNo.
- **users**: id, firstName, lastName, email, mobile.
- **memberships**: id, companyId, userId, status, jobTitle, webAccess, appAccess, availability (weekly pattern and leave), lastActiveAt.
- **Roles**:
  - roles: name, code.
  - role_permissions: permission, scope.
  - membership_roles.
- **credentials**: membershipId, type (`cec_installer` | `cec_designer` | `electrical_licence` | …), label, number, issuer, state, scope, validFrom, expiresOn, status (`pending` | `verified` | `expired` | `rejected` | `revoked`), verifiedBy, verifiedAt.
- **customers**: id, companyId, type, firstName, lastName, organisationName, abn, contactName, email, phone, mobile, missingChannelReason, `missingChannelReasons` jsonb `{ phone?, mobile?, email?, note? }` (proposed), preferredChannel, notes, archivedAt, createdAt, rowVersion.
- **sites**: id, customerId, unitType, unitNumber, streetNumber, streetName, streetType, suburb, state, postcode, country, formattedAddress, latitude, longitude, pinVersion, pinSource, pinConfirmedBy, pinConfirmedAt, geocodeProvider, geocodeReference, postalSameAsSite, postalAddress, accessNotes, rowVersion.
- **site_pin_history**: siteId, versionNo, latitude, longitude, source, reason, changedBy, createdAt.
- **jobs**:
  - Identity and parties: id, companyId, jobNumber, reference, name, jobType, status, materialVersion, partnerId, retailerId, customerId, siteId, clientType.
  - Dates and schedule: installationDate, scheduledStartAt, scheduledEndAt.
  - Grid: gridConnection, nmi, meterNumber, gridApplicationRef.
  - Installation details: classification, previousSystem, buildingStatus, propertyUse, storeys, mounting, deemingPeriodYears, previousFailedClaim, previousFailedClaimNotes, multipleSystemsAtAddress, meterBoxSeparate, coesRequired, notes.
  - Wizard: templateVersionId, wizardStep, completedSteps.
  - Totals and estimate: dcKw, acKw, batteryNominalKwh, batteryUsableKwh, panelCount, inverterCount, batteryModuleCount, currentEstimateId, estimatedStcs.
  - Lifecycle: assignedAt, assignedBy, cancelledAt, cancelReason, createdBy, updatedBy, createdAt, rowVersion.
  - Proposed: `deemingPeriodMode` (`maximum` | `specified`), `accountManagerMembershipId`, `duplicateAcknowledgements` jsonb `[{ jobId, by, at }]`.
- **job_number_sequences**: companyId, prefix (default "SL"), nextValue.
- **job_equipment**: id, jobId, lineNo, category, productId, productVersionId, snapshot, snapshotTakenAt, snapshotStatus (`valid` | `stale` | `expired`), quantity, batteryAggregatedControl, batteryDefaultsChanged, batterySettings.
- **job_team**: jobId, membershipId, userId, jobRole, isPrimary, credentialCheck, assignedBy, assignedAt, notifiedAt, removedAt, removedBy, removalReason.
- **job_assignment_groups** (proposed; the plan before assignment): id, companyId, jobId, templateVersionId, groupCode, assigneeMembershipId, dueAt, rowVersion.
- **job_visits**: jobId, startsAt, endsAt, status.
- **job_tasks**: jobId, taskDefinitionId, templateVersionId, code, label, stage, displayOrder, evidenceType, subjectMembershipId, jobEquipmentId, requiredQuantity, applicability, notRequiredReason, assigneeMembershipId, assigneeRole, dueAt, status.
- **job_state_history**: jobId, fromStatus, toStatus, materialVersion, reason, actorUserId, createdAt.
- **job_material_changes**: jobId, fromVersion, toVersion, fields, summary, changedBy (edit mode).
- **products**: id, category, manufacturer, brand, series, model, variant, listingId, status, currentVersionId, currentVersionNo, approvedOn, expiresOn, lastVerifiedOn.
- **product_versions**: versionNo, panelW, nominalAcKw, mpptCount, maxDcLoadingRatio, nominalKwh, usableKwh, moduleCount, supportedConfiguration, serialUnit, source, verifiedOn.
- **model_requests**: reference, companyId, requestedBy, category, brand, model, variant, listingId, notes, jobId, status, resolutionNote, productId, resolvedAt, `kind` (`missing` | `correction`) (proposed).
- **Task library**:
  - task_templates: code, name, jobTypes.
  - template_versions: versionNo, status, publishedAt.
  - task_definitions: code, label, stage, jobTypes, applicability, conditionKey, evidenceType, eligibleRoles, quantityRule, quantityCategory, minCount, locationPolicy, `assignmentGroupCode` (proposed).
- **task_assignment_groups** (proposed; platform-owned and versioned with the template; authored in S12/S13 by the super-admin group): templateVersionId, code, label, shortLabel, kind (`field` | `declaration`), displayOrder, jobTypes, defaultDueTime.
- **stc_rule_versions**: status, effectiveFrom, effectiveTo, regions, `parameters.deemingPeriods`, isIllustrative.
- **stc_estimates**: jobId, jobVersion, status (`current` | `superseded` | `unavailable`), pvStcs, batteryStcs, totalStcs, unavailableReason, calculatedAt.
- **review_issues**: jobId, kind, severity, status, reasonText, raisedAt (C01 attention, KPI 3, C31 tone, C33 filters).
- **signature_requests**: jobId, jobVersion, signerRole, status, expiresAt (C01 KPI 2 and attention).
- **billing_events**: jobId, kind (`export`), status (`paid` | `covered`). Gives the captured fee in the C02 selection.
- **notifications, outbox_events, audit_logs**: as in §0.5.
- **platform_settings** keys (proposed): `serviceAreaStates` (seed `["VIC"]`), `listingExpiringDays` (90), `pinAddressWarningMetres` (200), `jobRoleCredentialRequirements`.

## API endpoints
All endpoints sit under `/api/v1`. The tenant comes from the session. Lists are paged `{ items, page, pageSize, total }`; errors use `ErrorBody` (§0.5).

**Search and options**
- `GET /api/v1/search?q=&limit=5` — global job and customer search — `jobs.read` and/or `customers.read` — → `{ jobs: [{ id, jobNumber, name, suburb, installationDate, status }], customers: [{ id, displayName, suburb, latestJobNumber }] }`; `q` redacted from logs.
- `GET /api/v1/jobs/filter-options` — partners, retailers, installers, account managers — `jobs.read` — → `{ partners: [{ id, name, status }], retailers: […], installers: [{ memberId, name }], accountManagers: […] }`.

**Dashboard**
- `GET /api/v1/dashboard/summary?from&to&{filters}` — C01 KPIs — `dashboard.read` — → `{ range, inProgress { count, fieldTeams }, readyForReview { count, awaitingSignatures }, actionNeeded { count, topCategory { kind, count } }, estimatedStcs { total, pv, battery, unavailableJobs } }`.
- `GET /api/v1/dashboard/jobs-created?from&to&{filters}` — chart series — `dashboard.read` — → `{ points: [{ date, count }] }`.
- `GET /api/v1/dashboard/attention?limit=4` — needs-attention items — `dashboard.read` — → `{ items: [{ type, jobId, jobNumber, title, detail, severity, pill, targetRoute }] }`.

**Job lists**
- `GET /api/v1/jobs?{§0.7}` — job list — `jobs.read` (scope applied) — → items of `JobListItem { id, jobNumber, reference, name, jobType, status, installationDate, customer { id, displayName }, site { shortAddress, suburb, state }, system { dcKw, acKw, batteryUsableKwh }, estimate { status, totalStcs, pvStcs, batteryStcs, reason? }, leadInstaller { memberId, name } | null, wizardStep?, missingCount?, selectable }`.
- `GET /api/v1/jobs/counts?{filters}` — tab and C33 counts — `jobs.read` — → `{ all, assigned, inProgress, review, corrections, approved, exported, drafts }`.
- `POST /api/v1/jobs/selection-summary` — selection totals — `jobs.read` (the fee needs `billing.read`) — `{ jobIds[] }` (max 500) → `{ count, stcs, pvStcs, batteryStcs, unavailableCount, feeCents?, feeAvailable, rate { pvRateCents, batteryRateCents, versionNo } }`.
- `GET /api/v1/jobs/export.csv?{filters}&ids=` — CSV export — `jobs.read` + `reports.download` — → `text/csv` stream, or 202 `{ reportExportId }` above 5,000 rows; audit `jobs.exported_csv`.

**Wizard and job core**
- `POST /api/v1/jobs` — create a draft and issue the job number — `jobs.create` — Idempotency-Key; `{ jobType, name?, reference?, partnerId?, retailerId?, installationDate?, clientType?, customerId? }` → 201 `{ job (incl. jobNumber, version, wizard), validation }`.
- `GET /api/v1/jobs/{jobId}` — job read model — `jobs.read` — → `{ …job fields, customer, site, totals, estimate, version, revision, wizard { step, completedSteps }, allowedActions }`. NMI is unmasked only for `jobs.edit`.
- `PATCH /api/v1/jobs/{jobId}` — autosave job fields (C03, C04 grid, C05 battery answers, C06; edit mode needs `reason`) — `jobs.create` (own draft) or `jobs.edit` — `{ expectedVersion, …fields, battery?, removeBatteryLines?, reason? }` → `{ job, validation }`; 400 / 409 / 422.
- `GET /api/v1/jobs/{jobId}/validation` — step completeness and blocking issues — `jobs.read` — → `{ canAssign, steps { customer|site|equipment|details|team|review: { complete, issueCount } }, issues: [{ code, step, field, severity: required|format|conflict|warning|before_approval, message }], checks[], beforeApproval[], duplicates[] }`.
- `GET /api/v1/jobs/{jobId}/duplicates` — reference and site/date duplicates — `jobs.read` — → `{ reference: [{ jobId, jobNumber }], siteDate: [{ jobId, jobNumber, installationDate }] }`.
- `POST /api/v1/jobs/{jobId}/cancel` — discard a draft (soft cancel) — `jobs.cancel` — `{ reason, expectedVersion }` → `{ job }`; audit `job.cancelled`.

**Customers**
- `GET /api/v1/customers?q=&type=&suburbs=&recent=&page=` — directory — `customers.read` — → items `{ id, displayName, type, siteSummary, email, mobile, latestJob }`.
- `GET /api/v1/customers/{customerId}` — detail — `customers.read` — → `{ customer, sites[], jobs[] }`.
- `POST /api/v1/customers/match` — duplicate-customer suggestions; POST keeps the values out of URLs — `jobs.create` or `customers.read` — `{ mobile?, email? }` → `{ matches: [{ id, displayName, mobileMasked, jobCount }] }`.
- `PUT /api/v1/jobs/{jobId}/customer` — link an existing customer, or create/update the draft's customer — `jobs.create` or `jobs.edit` (+ `customers.manage` to change a customer who has non-draft jobs) — `{ expectedVersion, customerId } | { expectedVersion, customer { type, firstName, lastName, organisationName, abn, contactName, phone, mobile, email, missingChannelReasons } }` → `{ job, customer, validation }`.
- `PATCH /api/v1/customers/{customerId}` — edit customer details — `customers.manage` — `{ expectedVersion, …fields }` → `{ customer }`.

**Site and map**
- `GET /api/v1/geo/address-suggestions?q=&sessionToken=` — address autocomplete proxy (provider to be decided) — `jobs.create` or `jobs.edit` — → `{ suggestions: [{ placeId, label }] }`; 503 when the provider is down.
- `GET /api/v1/geo/address-details/{placeId}?sessionToken=` — structured address and point — same permissions — → `{ unitType, unitNumber, streetNumber, streetName, streetType, suburb, state, postcode, formattedAddress, latitude, longitude, provider, reference }`.
- `PUT /api/v1/jobs/{jobId}/site` — create or update the job's site — `jobs.create` or `jobs.edit` — `{ expectedVersion, siteId? | new site fields, postalSameAsSite, postalAddress? }` → `{ site, job, validation }`.
- `POST /api/v1/sites/{siteId}/pin` — confirm or change the pin — `jobs.create` or `jobs.edit` — `{ latitude, longitude, source, expectedPinVersion, reason? }` (reason required after assignment) → `{ pinVersion, pinConfirmedAt, pinConfirmedBy, distanceFromAddressM }`.
- `GET /api/v1/sites/{siteId}/pin-history` — pin versions — `jobs.read` — → `{ items: [{ versionNo, latitude, longitude, source, reason, changedBy, createdAt }] }`.

**Equipment and catalogue**
- `GET /api/v1/catalogue/products?q=&category=&manufacturers=&statuses=&expiresWithinDays=&expiresBefore=&validOn=&jobType=&page=` — read-only catalogue and wizard search — `catalogue.read` — → items `{ id, category, manufacturer, brand, series, model, variant, rating, approvedOn, expiresOn, status, selectability { selectable, state, reason } }`.
- `GET /api/v1/catalogue/products/{productId}` — product detail (current version) — `catalogue.read` — → `{ product, version, usedOnCompanyJobs }`.
- `GET /api/v1/catalogue/counts?{filters}` — tab counts — `catalogue.read` — → `{ all, panel, inverter, battery, requests }`.
- `GET /api/v1/jobs/{jobId}/equipment` — lines + totals (shared with C11) — `jobs.read` — → `{ lines[], totals, battery, warnings[] }`.
- `POST /api/v1/jobs/{jobId}/equipment` — add a line with a snapshot of the current product version — `jobs.create` or `jobs.edit` — `{ productId, quantity, expectedVersion }` → `{ line, totals, validation }`; 422 `LISTING_NOT_VALID`.
- `PATCH /api/v1/jobs/{jobId}/equipment/{lineId}` — change the quantity or refresh the snapshot — same permissions — `{ expectedVersion, quantity?, refreshSnapshot? }` → `{ line, totals, validation }`.
- `DELETE /api/v1/jobs/{jobId}/equipment/{lineId}?expectedVersion=` — remove a line — same permissions — → `{ totals, validation }`.
- `GET /api/v1/catalogue/model-requests?status=&page=` — this company's requests — `catalogue.read` — → items `{ id, reference, kind, category, brand, model, jobNumber, status, resolutionNote, productId, createdAt, requestedBy }`.
- `POST /api/v1/catalogue/model-requests` — request a missing model or a correction — `catalogue.request` — Idempotency-Key; `{ kind, category, brand, model, variant?, listingId?, jobId?, productId?, notes? }` → 201 `{ id, reference }`; 409 `PRODUCT_EXISTS` / `REQUEST_EXISTS`.

**Installation rules**
- `GET /api/v1/jobs/{jobId}/rule-options` — deeming-period options from the applicable published, verified rule — `jobs.read` — → `{ available, ruleVersion?, deemingPeriods: [{ mode, years, label }], reason? }`.

**Team and assignment**
- `GET /api/v1/jobs/{jobId}/team-candidates?q=&jobRole=` — members with the job-specific credential and availability check — `jobs.assign` (+ `team.read` for credential detail) — → items as UI-CA-04.
- `GET /api/v1/jobs/{jobId}/assignment-plan` — draft team, groups, arrival and preview — `jobs.read` — → as C07 Data.
- `PUT /api/v1/jobs/{jobId}/assignment-plan` — save the draft plan — `jobs.assign` — `{ expectedVersion, team: [{ memberId, jobRole, isPrimary }], groups: [{ code, assigneeMemberId, dueAt }], scheduledStartAt, scheduledEndAt }` → `{ plan, validation }`.
- `POST /api/v1/jobs/{jobId}/assignments` — validate, pin the template, materialise tasks once, notify (Draft → Assigned) — `jobs.assign` — Idempotency-Key; `{ expectedVersion, acknowledgedDuplicateJobIds[] }` → 201 `{ job, tasksCreated, notified }`; 422 `ASSIGNMENT_BLOCKED` / `RESTRICTED_MODE` / `CREDENTIAL_INVALID`; 409 `TEMPLATE_CHANGED` / `STALE_VERSION`.
- `POST /api/v1/jobs/{jobId}/reassignments` — change assignees or due times after assignment — `jobs.assign` — `{ expectedVersion, changes: [{ groupCode | taskId, fromMemberId, toMemberId, dueAt? }], reason }` → `{ job, tasksMoved }`; notifies former and new owners.

**Schedule**
- `GET /api/v1/schedule?view=day|week&date=&roles=&memberIds=` — crew schedule grid — `schedule.read` — → as C31 Data.

**Shared auth** (company switcher)
- `GET /api/v1/auth/memberships` — the user's active company memberships — authenticated — → `{ items: [{ companyId, tradingName, roleName }] }`.
- `POST /api/v1/auth/switch-company` — new session for another membership — authenticated — `{ companyId }` → session tokens; audit `auth.company_switched`.

**Used from sibling specs**
- `GET /api/v1/jobs/{jobId}/estimate` (company-admin-2).
- `GET /api/v1/team/members` (company-admin-3).

## Seed data worth reproducing
Development and test seed only, deterministic. Mark rows illustrative where the model allows, and never load them into production.

- **Tenant "Bayline Solar":**
  - Code AU-042; time zone Australia/Melbourne; state VIC; office "30 Bay Road, Brighton VIC 3186".
  - Settings: `businessHours` 08:00–16:00 (gives the four C31 columns), `defaultJobPrefix` "SL", `defaultJobType` PVB, `credentialExpiryWarningDays` 30.
  - Growth plan: eligible job types PV and PVB; published rate 40¢ PV and 40¢ battery; subscription valid to 31 Dec 2026; 18 of 25 seats used.
  - `job_number_sequences.nextValue` = 1054.
- **Partners:** partner "Southern Partners"; retailer "Bayline Solar".
- **People:**

  | Name | Role and access | Credential |
  |---|---|---|
  | Nina Patel | Company Admin, web; job title "Administrator" | — |
  | Leo Chen | Installer, app | `cec_installer` "0192", issuer "Demo", scope "PV and battery", expires 18 Sep 2027, verified by Nina Patel on 15 Dec 2026 |
  | Eli Walsh | Technician, app | No credential required ("Active") |
  | Zoe Lin | Designer, web and app | `cec_designer`, expires 10 Jul 2027, verified |
  | Jack Smith | Electrician, app | `electrical_licence` VIC, expires 05 Jan 2027, verified (C24 "Expiring"; C07 "Verified" for 17 Dec 2026) |
  | Maya Ross | Installer, app | Expires 05 Feb 2027, verified |
  | Nora Day | Installer, app | Verified |
  | Taylor Green, Robin Lane, Drew Parker | Installer, Electrician, Designer (UI folder) | `pending` — appear as "Pending verification" |

- **Customers and sites** (emails at `example.test`; fictitious 0491 570 xxx and (03) 5550 xxxx numbers):
  - Amelia Park — (03) 5550 0110, 0491 570 006, amelia@example.test — 18 Linden Road, Brighton VIC 3186 — pin −37.909100, 144.992400, confirmed v1.
  - James Reid — 0491 570 008, james@example.test — 8 Hill St, Preston.
  - Olivia Ford — 0491 570 009, olivia@example.test — 7 Cypress Rd, Kew.
  - Harper Tran — 0491 570 010, harper@example.test — 45 River St, Elwood.
  - Mason Drew — 0491 570 011, mason@example.test — 2 Fleet Rd, Brighton.
  - Mia Chen — 9 Oak St, Hawthorn.
- **Job SL-1048 / BL-2041 "Linden Road solar"** (the wizard and dashboard sample):
  - PVB; 17 Dec 2026; customer Amelia Park; individual.
  - Grid: `grid_with_storage`; synthetic NMI "DEMO000182" (shows "••••••0182"); meter "VIC-3186-17"; grid reference "GA-20831".
  - Equipment: AX-500 × 22, KP10 × 1, BC-5 × 6; aggregated control Yes; defaults changed No.
  - Details: New system; Residential; Existing; Single storey; Building or structure; Maximum eligible; no failed claim; no multiple units; notes "Access via the side gate. Keep driveway clear."
  - Schedule and team: arrival 08:30 AEDT. Leo Chen (lead installer: "Start, mid and end selfies", "Battery module serials", due 15:00); Eli Walsh ("Panel and inverter labels", 14:00); Zoe Lin (Design sign-off, 16:00); Jack Smith ("Switchboard and meter", 16:00).
  - Template "PVB v4". Estimate 219 STCs (65 PV + 154 battery, illustrative). Status `correction`, with an open `missing_unit` issue "5 of 6 modules recorded".
- **Other jobs:**

  | Job | Customer and site | Type and size | Date | STCs | Lead installer | Status |
  |---|---|---|---|---|---|---|
  | SL-1047 / BL-2040 | James Reid, Preston | PV 6.6 kW | 17 Dec 2026 | 39 | Maya Ross | in_progress |
  | SL-1046 / BL-2039 | Olivia Ford, Kew | PVB 8 kW | 16 Dec 2026 | 143 | Leo Chen | in_review |
  | SL-1045 / BL-2038 | Harper Tran, Elwood | PV 10 kW | 16 Dec 2026 | 59 | Nora Day | approved |
  | SL-1044 / BL-2037 | Mason Drew, Brighton | PV 5 kW | 15 Dec 2026 | 29 | Maya Ross | exported |
  | SL-1043 / BL-2036 | Mia Chen, Hawthorn | PVB 9 kW | 19 Dec 2026 | 155 | Nora Day | assigned |

  - SL-1050: draft "Brighton rooftop", PV, no installation date, KP6 × 1, no panels (C38 "Two required items").
  - SL-1041: open `location` issue "112 m from confirmed site". SL-1039: COES document awaited. SL-1038: expired customer signing link.
  - SL-1052 (Eli Walsh) and SL-1053 (Zoe Lin): booked 14:00–16:00 on 17 Dec (C31).
  - Selecting SL-1048 + SL-1047 → "2 selected", "258 STCs", "Estimated fee A$103.20".
- **Volume:** generate enough jobs to reproduce:
  - tabs All 84 / Assigned 16 / In progress 26 / Review 12 / Corrections 4 / Approved 10 / Exported 16 / Drafts 3;
  - KPIs 26 (7 lead installers), 12 (4 awaiting signatures), 4 (2 missing serials) and 4,862 estimated STCs for 01–17 Dec 2026;
  - a daily "Jobs created" series; 212 customers.
- **Catalogue** (platform seed, illustrative):

  | Product | Type and rating | Series / variant | Approved | Expires | Status |
  |---|---|---|---|---|---|
  | Aurora Works AX-500 | Panel 500 W | AX / AX5; listing DEMO-AX-500; record v3, last verified 15 Dec 2026, source "Product register" | 03 Jun 2025 | 03 Jun 2028 | Active |
  | Kindred Power KP10 | Hybrid inverter 10 kW AC | Hybrid / KP | 12 Apr 2025 | 12 Apr 2028 | Active |
  | Baycell BC-5 | Battery 5.2 kWh nominal / 5 kWh usable, `serialUnit` module | Stack / BC05 | 21 Jun 2025 | 21 Jun 2028 | Active |
  | Aurora Works AX-460 | Panel 460 W | AX4 | 20 Jan 2024 | 20 Jan 2027 | Expiring |
  | Kindred Power KP6 | Inverter 6 kW AC | — | 12 Apr 2025 | 12 Apr 2028 | Active |
  | Baycell BC-4 | Battery 4 kWh usable | BC04 | 10 May 2023 | 10 May 2026 | Retired |
  | Demo Solar PV-500, Demo Energy INV-10, Demo Storage BAT-5 | UI-folder samples | — | — | — | Pending verification |

  - Padding rows to reach 643 products (316 panels, 214 inverters, 113 batteries).
- **Templates:** published "PVB v4" and a PV equivalent using the Task_matrix codes, with the C07 assignment groups and short labels.
- **Model requests:** MR-0041 "Kindred Power KP8" (open); MR-0039 (added).
- **STC rules:** PV and battery rule versions covering 17 Dec 2026, flagged `isIllustrative = true`, for development only. Without a verified published rule, C06 and C08 show "Estimate unavailable" — the correct production default (BRD p11).

## Open questions / assumptions
1. **Job number format.** v3 uses "SL-1048"; the UI folder uses "STC-1048". Assumed: a per-tenant prefix setting (default "SL"), starting at 1001, issued at the first save, with gaps allowed. Confirm whether the prefix is editable and when.
2. **Drafts tab.** Proposed for C02 (not in v3). Assumed: "All jobs" excludes drafts and cancelled jobs (84 = the six tabs). Confirm.
3. **Discard draft.** Assumed to be a soft cancel (`status cancelled`, reason `draft_discarded`). Confirm retention and whether discarded drafts appear anywhere.
4. **Arrival time and expected finish.** v3 shows "Arrival 08:30 AEDT" but has no input. Proposed in the C07 dispatch preview and required for assignment. Confirm.
5. **Customer success manager.** A C33 filter with no capture field. Proposed `jobs.accountManagerMembershipId`; where is it set (C03?) and who is eligible? The filter is hidden until decided.
6. **Partners and retailers.** Who maintains the lists (company settings?). Can the company itself be the retailer, as in the sample? (BRD p18 partner and retailer model.)
7. **Service area.** Addresses outside VIC: warn (assumed) or block (BRD p2, p18)?
8. **Assignment groups.** These are not in the schema. Proposed `task_assignment_groups` + `task_definitions.assignmentGroupCode`, authored with the template by Super Admin (affects S11–S13). Confirm the group list, the short labels and the field/declaration split.
9. **Template pinning.** Assumed at assignment, with 409 `TEMPLATE_CHANGED` if a new version is published between preview and assignment. Confirm against T01.
10. **Field lead.** The DB `field_lead` job role versus a lead installer (`isPrimary`). Assumed: the lead installer receives SYNC-01 and `field_lead` is not offered in C07.
11. **Job-role credential requirements** (`jobRoleCredentialRequirements`). Which credential types and scopes cover PV versus PVB, and is the electrician licence state-specific? Compliance and operations to confirm (BRD p18).
12. **Missing contact channel.** The reason list and its storage: proposed `missingChannelReasons` jsonb versus the existing single `missingChannelReason`.
13. **Postal address.** Stored on `sites` (existing schema); arguably it belongs to the customer. Confirm.
14. **C02 selection fee.** Captured fee for paid jobs, current rate for the rest; GST excluded. GST display is still open (BRD p11–12). Confirm the label "Estimated fee".
15. **"Field teams"** in C01 = distinct lead installers? Confirm the definition.
16. **Dashboard range.** KPIs and table by installation date, the chart by creation date, default month to date. Should current-state KPIs ignore the range?
17. **CSV export permission.** No `jobs.export` code exists; gated on `reports.download` for now. Confirm the columns and that NMI, phone and email stay out.
18. **Pending-verification products.** Assumed selectable with a warning, holding approval (BRD p6 "record source outages as pending verification"). Should they block assignment instead?
19. **Loading-limit verification.** There is no per-field verified flag. Assumed: `maxDcLoadingRatio` is used only when the product version has `verifiedOn` set.
20. **Map and geocoding provider, satellite imagery licensing** (BRD p14 procurement). The manual coordinate fallback is specified.
21. **Schedule.** 2-hour slots from business hours; cell labels derived from task stages and groups; the leave and working-pattern format in `memberships.availability`; whether drag-to-reschedule is wanted later.
22. **Company switcher.** For users with more than one membership (UI-folder "Company" dropdown). Confirm that multi-company users are allowed.
23. **Editing after assignment.** Per-step "Save changes" with a reason. Which fields are material (BRD p10)? Shared with company-admin-2.
24. **Customer detail page.** Proposed `/customers/:customerId`; no v3 design.
25. **CER enumerations.** Storeys (1 / 2 / 3+), mounting options, building status, property use and deeming options must be confirmed by the scheme specialist (BRD p18). Deeming options come only from rule versions.
26. **NMI validation.** Format only (10 or 11 letters and digits) is assumed. Add the AEMO checksum? Who may see the unmasked NMI?
27. **Installer filter.** Assumed to match any installer on the job team, while the "Installer" column shows the lead installer. Confirm.
28. **Naming alignment across sibling specs** (§0.10). Statuses `correction` / `field_submitted`, `PV`/`PVB`, `grid_connected`, permission codes, credential label "Pending verification", `job.reference`. One canonical set is needed before build.
29. **Search text location.** Kept in history state, not the URL, for privacy. This differs from company-admin-2 §1.2 ("search text in the URL query"). Agree one rule.
30. **Duplicate rules.** "Similar site, date and equipment" (BRD p7) is assumed to mean the same site and the same installation date, with an acknowledgement required at C08; equipment similarity is ignored. Confirm the thresholds.
31. **Meter box and COES questions** added to C06 to drive the conditional tasks ARR-04 and DOC-01. Confirm with the compliance lead, including the default for COES.
32. **"Maximum eligible" deeming.** Stored as `deemingPeriodMode = maximum`, with the years recomputed when the date changes (proposed column).
33. **C33 verification flags.** Definitions of "Product verified" and "Installation verified" (§0.7). Confirm with operations.
