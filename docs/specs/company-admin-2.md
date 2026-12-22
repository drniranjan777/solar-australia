# Company Admin — group 2: job workspace, review, signatures, documents and export

Build-ready specification • BRD v3.0 (17 Dec 2026) • en-AU • Company Admin web portal (React + Vite + TypeScript + Tailwind) • NestJS REST `/api/v1` • PostgreSQL.

Assigned v3 screens: C09, C10, C11, C12, C13, C14, C15, C16, C17, C18, C19, C20, C30, C34, C39, C40, C41, C42, C43, C44, C45.
Assigned UI-folder files: `01-Company-Admin/06-Evidence-Review.jpg`, `07-Signatures.jpg`, `08-Documents.jpg`, `09-Audit-Issues.jpg`, `10-STC-Calculator.jpg`; `03-Job-Workflow/02-Overview.jpg` … `10-Report.jpg`.

Source paths used below:
- HTML (primary): `G:/Client-Project/Solar/STC-SOLAR_Aus/docs/design/screens/<ID>.html`
- JPEG: `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/03_Screens/02_Company_Admin/<ID>_<Name>.jpg`
- UI folder: `G:/Client-Project/Solar/Solara_Admin_UI_JPEG/<folder>/<file>.jpg`

All names, prices, serials and times in the designs are sample data. Every value below is read from the API unless marked "static copy". Sample values are collected in "Seed data worth reproducing".

---

## 1. Shared conventions for this group

### 1.1 App shell (every screen in this file)
- **Sidebar** (`aside`, 233 px, bg `#102d37`): Logo "Solara" (`data-logo="solara-sun"`) → `/dashboard`. Org card (`.org`, icon `building-2`): company trading name (bold, from session tenant) + small membership role label ("Company Admin"). Eyebrow "Workspace": Dashboard (`layout-dashboard`) `/dashboard`; STC jobs (`briefcase-business`) `/jobs`; Schedule (`calendar-days`) `/schedule`; Customers (`contact-round`) `/customers`; Review queue (`clipboard-check`) `/review-queue`; Notifications (`bell`) `/notifications`. Eyebrow "Management": Team members (`users`) `/team`; Roles & access (`shield-check`) `/roles`; Billing (`wallet-cards`) `/billing`; Reports (`chart-no-axes-combined`) `/reports`; Activity (`history`) `/activity`; Settings (`settings-2`) `/settings`. User block (avatar initials, name, small title "Administrator") → `/settings/security`.
- **UI-folder modules that must also appear in navigation** (v3 `.nav` style; hidden when the user lacks the module's view permission): Evidence review (`images`) `/evidence`; Signatures (`signature`) `/signatures`; Documents (`files`) `/documents`; Audit issues (`flag`) `/audit-issues`; STC calculator (`calculator`) `/calculator`; Equipment catalogue (`boxes`) `/catalogue` (owned by another group). Proposed order — Workspace: Dashboard, STC jobs, Schedule, Customers, Review queue, Evidence review, Signatures, Documents, Audit issues, Notifications. Management: Team members, Roles & access, Equipment catalogue, STC calculator, Billing, Reports, Activity, Settings.
- **Active item** (`.nav.on`): "STC jobs" on every `/jobs/:jobId/*` route; "Review queue" on `/review-queue` (C18); "Activity" on `/activity` and on the job-scoped C30 route (as in v3); the matching UI-folder item on its own page.
- **Header** (72 px, white): `panel-left` icon button (collapses sidebar) • vertical divider • breadcrumb: company name (muted link → `/dashboard`) `chevron-right` current page title (bold). Right: search slot "Search jobs or customers…" + kbd "⌘ K" (show "Ctrl K" on Windows) → global job/customer search (owned by the C02 group); bell button (`bell-dot` when unread exist, else `bell`) → `/notifications`. The prototype "All screens" link is not built.

### 1.2 Job workspace frame (C09–C17, C19, C20, C34, C39–C45)
- **PageHeading**: h1 = screen title (Overview uses `job.name`); p = `"{jobNumber} / {job.name} / {jobTypeLabel} / {installationDate:D MMM YYYY}"` → "SL-1048 / Linden Road solar / PV + battery / 17 Dec 2026". `jobTypeLabel`: `pv` → "PV", `pvb` → "PV + battery".
- **Job state always visible** (BRD p13 "Keep the job ID, type and state visible"): render `JobStatusPill` on every job route. C09 shows it before "Review job"; on other tabs place it immediately left of the screen's header button (or alone if the screen has none). This is a BRD-driven addition to the v3 markup for tabs other than Overview.
- **Tabs** (`.tabs`, no counts, labels exact): Overview `/jobs/:jobId` • Team `/jobs/:jobId/team` • Equipment `/jobs/:jobId/equipment` • Requirements `/jobs/:jobId/requirements` • Photos & serials `/jobs/:jobId/photos` • Signatures `/jobs/:jobId/signatures` • Documents `/jobs/:jobId/documents` • Audit `/jobs/:jobId/audit` • Report `/jobs/:jobId/report`. Highlight rules: `/estimate` → Equipment; `/photos/:assetId` → Photos & serials; `/documents/*` → Documents; `/signatures/*` → Signatures; `/audit/*` → Audit. `/jobs/:jobId/activity` (C30) renders without the tab bar (as v3). A tab whose view permission is missing is hidden; a deep link to it shows the 403 page.
- **Route guard**: every job route first calls `GET /api/v1/jobs/{jobId}`. Unknown or other-tenant job → 404 page "Job not found" (never reveal that it exists elsewhere — BRD p15).
- **JobStatusPill map** (`job.status` → class/icon/label): `draft` b `circle-dot` "Draft" • `assigned` n `minus` "Assigned" • `in_progress` b `circle-dot` "In progress" • `in_review` y `clock-3` "In review" • `correction_needed` r `alert-circle` "Correction needed" (list views say "Correction") • `on_hold` r `alert-circle` "On hold" • `approved` g `circle-check` "Approved" • `exported` g `circle-check` "Exported" • `cancelled` n `minus` "Cancelled".
- **Preserve context** (BRD p13): list filters, search text, tab and scroll position live in the URL query and are restored on Back (gallery ↔ viewer, queue ↔ job, list pages ↔ job).

### 1.3 Formatting (BRD p13)
- Dates: headings/keys "17 Dec 2026"; compact table/timestamp "17 Dec • 13:38"; date inputs DD/MM/YYYY; date-only fields are never shifted by timezone.
- Times: 24 h "10:42" + zone abbreviation of the **site** timezone at that instant ("AEDT"/"AEST", from `job.siteTimezone`, IANA e.g. `Australia/Melbourne`). Compact table cells may omit the zone; key rows include it. Company-wide lists use the company timezone.
- Money: stored as integer cents; shown "A$2,405.00", negative "−A$8,103.00" (U+2212), rates under A$1 as cents "40¢". Never show fractional cents.
- Capacity: "11 kW DC", "10 kW AC", "6.6 kW" (≤ 2 dp, trailing zeros trimmed); energy "31.2 kWh"; ratio 2 dp "1.10".
- Location: distance whole metres "18 m" (stored unrounded); accuracy "±6 m"; coordinates 6 dp with U+2212 minus "−37.909230, 144.992520".
- Files: "1.4 MB", "860 KB". Serials: text, tabular numerals, leading zeros preserved.
- Counts: pills "5 / 6"; prose "5 of 6"; numbers one to ten in words inside sentences ("One missing serial", "Four unique labels", "Five distinct serials were received", "Four signers"); ordinals in words ("sixth module").

### 1.4 State colours (BRD p13; Design_tokens.json)
g = complete and synced / accepted • r = missing, overdue, rejected or blocked (always with reason and next permitted action) • y = queued, pending review, waiting • b = in progress or informative • n = not required, future stage or locked (always with a reason) • v = reserved. Every pill pairs colour + Lucide icon + text. A requirement with zero required items is shown as "Not required" + reason, never "0 / 0" with a check (BRD p6).

### 1.5 API conventions (BRD p14–15)
- Tenant resolved from the session; no tenant ID in paths. UUIDs in URLs; display numbers (SL-1048, AUD-79, TX-3519) are labels only.
- Job reads return `version` (optimistic lock), `revision` (material version, e.g. 2 → "v2") and `allowedActions: { [action]: { allowed: boolean, reason?: string } }` computed server-side from permission + scope + assignment + job state + locks. The UI hides an action when the permission is absent and disables it with the returned `reason` (shown as small text under/next to the button and as `aria-describedby`) when blocked by state.
- Mutations send `expectedVersion`. 409 → banner (alert y) "This record changed. Reload to see the latest version." while keeping form input. 422 → `fieldErrors` shown inline and announced (`aria-live="polite"`). 5xx/timeout → alert r "Something went wrong" + "Try again" + small "Reference {retryRef}".
- Create calls carry `Idempotency-Key`. Error body: `{ error: { code, message, fieldErrors?, correlationId, retryRef? } }`.
- Files are never public: endpoints return signed URLs (≤ 5 min) after per-object authorisation; every original-file view/download writes `file_access_log` (BRD p13 "restrict access to original assets").
- Every state change writes `activity_event` (actor, time, correlation ID, before/after for non-secret fields, reason) and, where people must act, a notification via the transactional outbox (BRD p5, p10, p13).

### 1.6 Permissions referenced (company custom roles; scope "All company jobs" or "Assigned jobs")
`jobs.view`, `jobs.edit`, `jobs.assign`, `team.view_credentials`, `evidence.view`, `evidence.view_original`, `evidence.review` (accept/flag), `corrections.request`, `corrections.decide`, `compliance.escalate`, `jobs.approve`, `signatures.view`, `signatures.request`, `documents.view`, `documents.upload`, `documents.review`, `estimates.view`, `estimates.recalculate`, `estimates.edit_external_values`, `reports.view`, `reports.export`, `billing.checkout`, `activity.view`, `activity.export`, `calculator.use`. Company roles can never hold platform permissions (task authoring, catalogue edits, prices, rules) — enforced at API and DB (BRD p4).

---

## 2. Job workspace screens

### C09 — Job overview "Linden Road solar"   (`/jobs/:jobId`, alias `/jobs/:jobId/overview`)
- **Sources**: `screens/C09.html`; `02_Company_Admin/C09_Linden_Road_solar.jpg`; UI folder `03-Job-Workflow/02-Overview.jpg` (see UI-JW-02 for differences).
- **Purpose / users**: job home that leads with blockers (BRD p12). Company Admin, reviewers, office staff with `jobs.view` (scope all or assigned).
- **Layout**
  - Header actions: `JobStatusPill` (sample r `alert-circle` "Correction needed"); primary btn `clipboard-list` "Review job".
  - Tabs (Overview on).
  - Grid `1.5fr 1fr`.
  - Left — Panel h2 "Installation overview" + link btn `pencil` "Edit draft". Photo 225 px with overlay Pill n `map-pin` "{suburb}, {state}" ("Brighton, VIC"). KeyValue rows: "Customer", "Installation address", "Mobile", "Email", "Reference", "Grid"; plus "NMI" (UI-folder parity, shown only when grid-connected).
  - Right stack:
    1. Panel dark: eyebrow "Field requirements"; key "Completed groups" → "9 of 10"; Progress (width = completed/total, 90%); btn sun `arrow-right` "Check missing evidence".
    2. Alert r `alert-triangle` (top blocker): b "Battery serial missing" + "Only 5 of 6 battery modules have been scanned. Leo Chen has been notified."
    3. Panel h2 "System overview": keys "Solar capacity" "11 kW DC"; "Inverter output" "10 kW AC"; "DC to AC ratio" "1.10"; "Storage nominal" "31.2 kWh"; "Storage usable" "30 kWh"; Item: mark g `calculator`, b "219 estimated STCs", small "PV and battery", link btn "View".
- **Data**
  - Header: `job.name`, `job.jobNumber`, `job.jobType`, `job.installationDate`, `job.status`.
  - Photo: `overview.coverAsset.previewUrl` (accepted/synced ARR-02 site photo); fallback = static map of `site.pin`; overlay `site.suburb`, `site.state`.
  - Customer `customer.displayName`; Installation address `site.formattedAddress` ("18 Linden Road, Brighton VIC 3186"); Mobile `customer.mobile` (AU spacing "0491 570 006"); Email `customer.email`; Reference `job.companyReference`; Grid `job.gridConnection` (`grid_no_storage` "Connected without storage", `grid_with_storage` "Connected with storage", `stand_alone` "Stand-alone"); NMI `job.nmi`. Missing contact value → muted "Not recorded" + small `customer.missingContactReason` (BRD p7 "Explain any missing contact channel").
  - Field requirements: `requirements.completedGroups`, `requirements.totalGroups` (groups complete = every task in the group has required quantity received and synced, or is Not required).
  - Alert: `overview.blockers[0]` `{type, severity, title, message, targetRoute}`; message template for serial gaps: "Only {received} of {required} {unitPlural} have been scanned. {assigneeName} has been notified." (if no correction sent yet: "… Request a correction to notify the assignee."). If more than one blocker, append link "+{n} more" → `/jobs/:jobId/requirements`.
  - System: `equipment.totals` — solar = Σ(panel qty × W) ÷ 1000; inverter = Σ nominal AC kW; ratio = DC ÷ AC; storage nominal/usable = Σ(qty × kWh) (BRD p7). Hide storage rows for `pv`; hide ratio when AC = 0.
  - Estimate item: `estimate.totalQuantity` + components label ("PV and battery" / "PV").
- **Actions**
  - "Review job" → `/review-queue?jobId=:jobId` (C18 with this job's item selected).
  - "Edit draft" (only label when `status=draft`; otherwise label "Edit job"; needs `jobs.edit`) → `/jobs/:jobId/edit/customer` (C03). For non-draft jobs show confirm modal "Edit this job?" — "Material changes reopen checks, invalidate the STC estimate and require new declarations. Accepted evidence is kept." + required "Reason" textarea → Cancel / "Continue" (BRD p10–11). Exported jobs add: "Pack v{revision} will be marked superseded."
  - "Check missing evidence" → `/jobs/:jobId/requirements` (label "View requirements" when all groups complete).
  - Alert "+n more" → requirements. Estimate "View" → `/jobs/:jobId/estimate`.
- **States**: loading skeleton panels; error alert r + retry; draft (no team) → dark panel "Completed groups 0 of {n}", no alert, "Edit draft" visible; no blockers → alert hidden (optional g alert "Ready for approval — All requirements are complete." with link → `/jobs/:jobId/report` when readiness passes); estimate unavailable → mark r `alert-circle`, b "Estimate unavailable", small reason ("No verified battery rule for 17 Dec 2026"); estimate invalidated → mark y `clock-3`, b "Estimate out of date", link "Recalculate" → C20; locked (approved/exported) → "Edit job" shows reason "Version v2 is approved and locked. Editing reopens review."
- **Rules**: BRD p7 (job fields, capacity check), p10 (state machine Draft → Assigned → In progress → Checks → Approved → Exported; record who changed each state), p11 (three figures kept separate), p12–13 (lead with blockers; red = missing/overdue with next action).
- **API**: `GET /api/v1/jobs/{jobId}`, `GET /api/v1/jobs/{jobId}/overview`.

### C10 — Installation team   (`/jobs/:jobId/team`)
- **Sources**: `screens/C10.html`; `C10_Installation_team.jpg`; UI folder `03-Job-Workflow/03-Installation-Team.jpg` (UI-JW-03).
- **Purpose / users**: who is assigned, credential validity, assignment due times and notifications. `jobs.view`; credential details need `team.view_credentials`.
- **Layout**
  - Header: `JobStatusPill`; primary btn `users` "Manage team".
  - Tabs (Team on).
  - Panel h2 "Assigned people" + link btn `users` "Reassign tasks". Table columns: "Team member" | "Role" | "Credentials" | "Assignment" | "Due". Rows clickable (`data-go`).
  - Grid 2 cols: Panel h2 "Installer record" (keys "Name", "Accreditation", "Scope", "Valid until"); Panel h2 "Assignment history" (List items: mark + b title + small time + right pill).
- **Data**
  - Row: `assignment.user.name` (bold) | `assignment.jobRole` label ("Installer", "Technician", "Designer", "Electrician") | credential pill | `assignment.assignmentSummary` (derived from assigned task groups, e.g. "Stage photos", "PV and inverter scans", "Design sign-off", "Electrical checks") | `assignment.dueAt` "17 Dec • 15:00".
  - Credential pill: `verified` g `circle-check` "Verified"; `active` g `circle-check` "Active" (roles with no accreditation requirement, e.g. Technician); `expiring` y `clock-3` "Expiring" (≤ 30 days, company setting); `unverified` y `clock-3` "Unverified"; `expired` r `alert-circle` "Expired"; `removed` n `minus` "Removed".
  - Installer record (one panel per installer, stacked, lead first): Name; Accreditation `credential.display` ("Demo • 0192" = issuer • number); Scope `credential.scope` ("PV and storage"); Valid until `credential.validUntil` "18 Sep 2027".
  - Assignment history (from activity events `assignment.*`, `issue.assigned`): "Crew notified" small "17 Dec • 07:42" mark g `users`, pill g `circle-check` "Sent"; "Correction assigned" "17 Dec • 11:14" mark y `bell`, pill y `clock-3` "Pending". Other types: "Task reassigned" (mark b `users`, pill b `circle-dot` "Reassigned"); "Notification failed" (mark r `alert-triangle`, pill r `alert-circle` "Failed").
- **Actions**
  - "Manage team" → `/team` (C24). "Reassign tasks" (`jobs.assign`) → `/jobs/:jobId/edit/team` (C07); reassignment is logged and notifies former and new owners (BRD p7).
  - Row → `/team/:userId` (member record with access and credentials; proposed route, team group). The v3 prototype links these rows to C25 "Invite a team member" (`/team/invite`); assume the C25 layout is reused in edit mode for an existing member.
  - History "Crew notified" → `/jobs/:jobId/activity?eventType=assignment` (C30); "Correction assigned" → `/jobs/:jobId/audit/:issueId` (C40; v3 href C15); "Notification failed" → `POST /api/v1/jobs/{jobId}/notifications/{notificationId}/retry`.
- **States**: no team → table empty row "No one is assigned yet." + btn "Assign team" → `/jobs/:jobId/edit/team`; expired/expiring credential → alert r above table "{name}'s accreditation expired on {date}. Reassign their tasks before dispatch." (blocks assignment/dispatch — BRD p7, T04); no `team.view_credentials` → Installer record panel hidden, pills still shown; loading/error standard.
- **Rules**: BRD p4 (installer must hold verified credentials; technician cannot sign as accredited installer), p7 (validate role, access, credentials, expiry, schedule and stage ownership), p14 (credential history linked to assignment).
- **API**: `GET /api/v1/jobs/{jobId}/team`.

### C11 — Equipment and serials   (`/jobs/:jobId/equipment`)
- **Sources**: `screens/C11.html`; `C11_Equipment_and_serials.jpg`; UI folder `03-Job-Workflow/04-Equipment.jpg` (UI-JW-04).
- **Purpose / users**: equipment snapshot, system totals and serial reconciliation. `jobs.view`.
- **Layout**
  - Header: `JobStatusPill`; primary btn `images` "Review photos".
  - Tabs (Equipment on).
  - Panel h2 "Installed equipment" + link btn `pencil` "Change selection". Table columns "Model" | "Type" | "Unit rating" | "Qty" | "Total"; rows clickable.
  - Grid 2 cols: Panel dark eyebrow "System totals" (keys "Solar capacity", "Inverter output", "DC to AC ratio", "Storage nominal", "Storage usable"); Panel h2 "Serial reconciliation" (items: mark + b + small + pill).
- **Data**
  - Row: b `"{brand} {model}"` ("Aurora Works AX-500") + small "Listing to {snapshot.expiresOn:DD MMM YYYY}" ("Listing to 03 Jun 2028") | category label ("Panel", "Inverter", "Battery") | unit rating ("500 W", "10 kW", "5 kWh usable") | `quantity` | line total ("11 kW DC", "10 kW AC", "30 kWh"). Values come from the dated job snapshot, not the live catalogue (BRD p3, p6).
  - Verification (UI-folder parity, shown only when not verified): pill in the Model cell after the small text — `pending_verification` y `clock-3` "Pending verification"; `expired_at_installation` r `alert-circle` "Listing expired"; `stale_snapshot` y `clock-3` "Revalidate"; `retired` n `minus` "Retired".
  - System totals as C09.
  - Serial reconciliation per category: "PV panels" small "22 distinct serials" pill g "22 / 22" (mark g `sun`); "Inverter" small "Model and serial" pill g "1 / 1" (mark g `zap`); "Battery modules" small "One missing serial" pill r `alert-circle` "5 / 6" (mark r `battery`). Small text rules: complete → "{n} distinct serials" (inverter qty 1 → "Model and serial"); missing → "{n words} missing serial(s)"; duplicates → "{n} duplicate serial(s)" (r).
- **Actions**
  - "Review photos" → `/jobs/:jobId/photos`. Row → `/jobs/:jobId/photos?equipmentLineId=` (C13 filtered).
  - "Change selection" (`jobs.edit`) → `/jobs/:jobId/edit/equipment` (C05); non-draft jobs show the C09 material-change modal (reason required; serial slots, estimate, declarations recalculated; accepted evidence kept; BRD p10–11, T11).
  - PV/Inverter items → `/jobs/:jobId/photos?category=`; Battery (incomplete) item → `/jobs/:jobId/requirements?focus={taskId}` (v3 href C12).
- **States**: draft with incomplete lines → Model cell "Model to confirm" / "Not recorded" (muted) + link "Choose model" → C05; PV-only → no battery row/storage keys; no serials yet → pills n `minus` "0 / 22" with small "Not started" (future stage) — not red until the stage is due; duplicate serial → pill r + small "One duplicate serial" (T06).
- **Rules**: BRD p6 (one slot per unit; five unique of six = one red alert; retire not delete; revalidate at installation date; flag stale snapshots), p7 (capacity sums, separate AC, nominal vs usable kWh), p8 (count distinct accepted units against each model and quantity).
- **API**: `GET /api/v1/jobs/{jobId}/equipment`.

### C20 — Indicative STC estimate   (`/jobs/:jobId/estimate`, tab highlight Equipment)
- **Sources**: `screens/C20.html`; `C20_Indicative_STC_estimate.jpg`; related UI folder `01-Company-Admin/10-STC-Calculator.jpg` (UI-CA-10).
- **Purpose / users**: shows the three separate figures — indicative certificate quantity, optional external value, platform service fee (BRD p11). `estimates.view`.
- **Layout**
  - Header: `JobStatusPill`; btn `history` "Calculation log".
  - Tabs (Equipment on).
  - Alert b `info` full width (basis alert — see States).
  - Grid `1.4fr 1fr`. Left stack: Panel h2 "Certificate quantity" — Table "Source" | "Quantity" | "Reference rate" | "External value"; Panel h2 "External proposal example" — keys "Installation price incl. GST", "Less illustrative value", "Customer balance". Right stack: Panel dark eyebrow "Platform service fee" — keys "Billable units", "{planName} plan"; `.big` amount; btn sun `arrow-right` "View export"; Panel h2 "Estimate history" — keys "Date", "Basis", "Calculation".
- **Data**
  - Rows: "Solar PV" | `component[pv].quantity` 65 | `referenceRateCents` "A$37.00" | `externalValueCents` "A$2,405.00"; "Battery" | 154 | "A$37.00" | "A$5,698.00" (battery row only for `pvb`); "Total" | 219 | "—" | "A$8,103.00". No reference rate entered → rate and value cells "—".
  - External proposal (panel shown only when `installationPriceInclGstCents` set): "A$22,450.00"; "−A$8,103.00"; balance "A$14,347.00" (= price − external value).
  - Fee: Billable units `fee.billableUnits` 219; "{plan.name} plan" → "40¢ per STC" (if PV and battery rates differ: "PV 40¢ • Battery 45¢"); big `fee.amountCents` "A$87.60" (before any separate tax). Rates come from the company's current plan rate version; not editable here.
  - History: Date `snapshot.calculatedAt` "17 Dec 2026"; Basis `snapshot.basis` (`verified_rule` "Verified rule", `example_only` "Example only", `manual_reconciliation` "Manual reconciliation"); Calculation "Snapshot v{snapshotNo}" ("Snapshot v2"). Proposed extra key "Rules" → "PV v6 • Battery v4"; earlier snapshots listed as items "Snapshot v1 • 16 Dec 2026 • 212 STCs" with pill n `minus` "Superseded" and link "Compare".
- **Inputs** (proposal, `estimates.edit_external_values`): link btn `pencil` "Edit values" in the External proposal panel header opens Modal "External values" — "Reference rate per STC (AUD)" decimal ≥ 0, 2 dp, optional; "Installation price incl. GST (AUD)" ≥ 0, optional; "Source" text ≤ 120 chars (required when a rate is entered). Save → `PATCH /api/v1/jobs/{jobId}/estimate/external-values`. These figures never affect quantity or fee.
- **Actions**: "Calculation log" → `/jobs/:jobId/activity?eventType=estimate`; "View export" → `/jobs/:jobId/report`; "Recalculate" (when invalidated; `estimates.recalculate`) → `POST /api/v1/jobs/{jobId}/estimates` → new snapshot, comparison shown; "Compare" → Modal with old vs new per component (`GET /api/v1/jobs/{jobId}/estimates/{snapshotId}/comparison?against={id}`).
- **States** (alert b at top)
  - `example_only` (seed/demo): b "Discussion example" + "The quantities below illustrate the commercial workflow. Verify entitlement against the applicable rule version before billing." (exact v3 copy).
  - `verified_rule`: b "Indicative estimate" + "Calculated with {PV rule label} and {battery rule label} for {installation date}. This is not a certificate entitlement."
  - `unavailable`: alert r `alert-triangle` "Estimate unavailable" + "No verified rule applies to {component} on {date}. Charging is blocked until a verified rule is published." Quantity cells show "Estimate unavailable"; never 0; fee big text "—"; "View export" still navigates (C19 shows blocked state) (BRD p11, T09).
  - `invalidated`: alert y `clock-3` "Estimate out of date" + "{reason, e.g. Equipment changed on 17 Dec}. Recalculate to compare with snapshot v{n}." + btn "Recalculate".
- **Rules**: BRD p11 (three figures separate, each with inputs/source/version; record inputs, rule version, result by component, rounding, user, timestamp; material edit invalidates and compares; manual reconciliation needs reason + second review; credit adjustments never change the estimate), p5 (Super Admin alone publishes rules and prices). Never derive entitlement from the sales proposal.
- **API**: `GET /api/v1/jobs/{jobId}/estimate`, `POST /api/v1/jobs/{jobId}/estimates`, `PATCH /api/v1/jobs/{jobId}/estimate/external-values`, `GET /api/v1/jobs/{jobId}/estimates/{snapshotId}/comparison`.

### C12 — Evidence requirements   (`/jobs/:jobId/requirements`, query `?focus={taskId}`)
- **Sources**: `screens/C12.html`; `C12_Evidence_requirements.jpg`; UI folder `03-Job-Workflow/05-Requirements.jpg` (UI-JW-05).
- **Purpose / users**: checklist generated from the job's template version beside the detail of the focused requirement (BRD p13 "Show the task list beside the gallery"). `evidence.view`.
- **Layout**
  - Header: `JobStatusPill`; btn `smartphone` "Open field view".
  - Tabs (Requirements on).
  - Grid `1fr 1.68fr`.
  - Left Panel h2 "{jobTypeShort} checklist" ("PVB checklist" / "PV checklist") + pill y `clock-3` "9 of 10" (g `circle-check` when all complete). List of `.item` links: left `.row` icon + label, right bold count.
  - Right Panel (focused requirement) h2 = group label ("Battery serials") + count pill (r `alert-circle` "5 / 6"). Stack: Alert r `alert-triangle` b "1 module outstanding" + "Five distinct serials were received. Review module 06 before approving."; Photo 205 px (crew style) overlay Pill n `scan-line` "Module 05"; row: b serial "250384761029" + small "Leo Chen • 10:42 AEDT • 18 m from site" and link btn `map-pin` "View GPS"; smalltable "Modules" | "Record" | "State"; footer row: btn `images` "All photos" and primary btn `send` "Request correction".
- **Data**
  - Checklist items = template checklist groups of this job (`job_task.checklistGroupLabel`, ordered by `displayOrder`). Sample: "Start • letterbox" 1 / 1; "Front of property" 1 / 1; "Switchboard" 1 / 1; "Back panel label" 1 / 1; "PV serials" 22 / 22; "Mid-stage • rails" 1 / 1; "Inverter label and serial" 1 / 1; "Battery serials" 5 / 6 (red); "Battery hazard labels" 1 / 1; "Completion evidence" 3 / 3. Count = distinct valid items received and synced / calculated required quantity.
  - Item states: complete → `.item.teal` + `circle-check`; missing/returned/overdue/blocked → `.item.red` + `alert-circle`; in progress (stage underway, not overdue) → ink text + `circle-dot` (b); pending review hold → ink + `clock-3` (y); not required → muted + `minus` + right text "Not required" + small reason; future stage/locked → muted + `lock` + right text "Not started".
  - Focus requirement: `?focus` task, else first red group, else first in-progress group. Alert title "{missing} {unit} outstanding"; body "{received words} distinct serials were received. Review {unit} {slot list} before approving." Photo = most recent asset of the group, overlay `"{Unit} {slot}"`. Latest record row: `serial.value` + `"{capturedBy} • {time} AEDT • {distance} m from site"`.
  - Slot table (header = serial unit plural from the equipment snapshot: "Modules", "Panels", "Inverters"; photo-only tasks use "Photos"): consecutive complete slots collapse into a range row ("01–04" | "Four unique labels" | pill g "Complete"); the slot shown in the photo gets its own row ("05" | "250384761029" | g "Complete"); every missing/flagged slot gets its own row ("06" | "No serial received" | r `alert-circle` "Missing"; duplicates r "Duplicate"; flagged r "Flagged"; resubmitted b `circle-dot` "Resubmitted").
- **Actions**
  - Complete item → `/jobs/:jobId/photos?taskId={taskId}` (C13 filtered); red item → `/jobs/:jobId/audit?taskId={taskId}` (C15 prefilled); other items → `?focus={taskId}` (stay).
  - "View GPS" and slot rows → `/jobs/:jobId/photos/:assetId` (C14). "All photos" → `/jobs/:jobId/photos?taskId=`. "Request correction" (`corrections.request`) → `/jobs/:jobId/audit?taskId={taskId}&slots=06`.
  - "Open field view" → Drawer "Field view" (read-only M05-style checklist) with select "View as" (assigned field users) and small "Read-only preview of what this person sees in the field app." → `GET /api/v1/jobs/{jobId}/field-preview?userId=`.
- **States**: all complete → right panel h2 "All requirements complete" + pill g "10 of 10" + alert g `circle-check` "Field evidence complete" "All required items are received and synced. Accept or flag items before approval."; nothing received yet → photo area replaced by Drop-style empty box `image` "No evidence received yet" + small "Capture time, location, accuracy and distance appear here once the field app syncs." (UI-folder copy adapted); historic stage missing (time-sensitive task whose stage has passed) → alert r "Historic stage evidence missing" "This stage has passed. Retakes and backdating are blocked. Escalate for compliance assessment." and the primary button becomes `shield-alert` "Escalate to compliance" (→ C15 in escalation mode) (BRD p9, T07); locked version → "Request correction" disabled, reason "Version v2 is approved and locked."
- **Rules**: BRD p6 (instantiated from the published template; staff cannot add, remove, rename, waive or reorder requirements — no manual completion checkboxes; quantity rule six modules = six slots; "Not required" with reason; no 0/0 success), p8 (separate missing captures from files waiting to upload; hold missing time-sensitive evidence), p9, p10 (office staff may review items early; unresolved alerts stay visible), T03 (battery tasks only for PVB), T06.
- **API**: `GET /api/v1/jobs/{jobId}/requirements?focus=`, `GET /api/v1/jobs/{jobId}/tasks/{taskId}`, `GET /api/v1/jobs/{jobId}/field-preview?userId=`.

### C13 — Photos and serials (evidence gallery)   (`/jobs/:jobId/photos`, query `?q=&stage=&installerId=&status=&taskId=&equipmentLineId=`)
- **Sources**: `screens/C13.html`; `C13_Photos_and_serials.jpg`; UI folder `03-Job-Workflow/06-Photos-Serials.jpg` (UI-JW-06).
- **Purpose / users**: browse original evidence with time and distance; jump to the viewer; see serial counts and missing slots. `evidence.view`.
- **Layout**
  - Header: `JobStatusPill`; primary btn `clipboard-list` "Review requirements".
  - Tabs (Photos & serials on).
  - Panel h2 "Evidence gallery" + actions: btn `square` "Select all"; link btn `list-checks` "Serial register".
  - Toolbar: search slot `search` "Search task, label or serial"; filters "All stages", "All installers", "All statuses" (`chevron-down`).
  - Grid 3 cols: photo tiles (Photo 152 px, overlay pill; caption b title + small "{time} AEDT • {distance} m"; icon `maximize-2`), then a Panel h2 "Serial register" (keys "PV panels" "22 / 22", "Inverters" "1 / 1", "Battery modules" "5 / 6"), then one Drop-style tile per missing slot (`alert-circle`, h2 "Module 06", small "Request missing evidence").
  - h2 "Installer attendance" + Grid 3 cols of selfie tiles (crew photos): "Start • property" "08:37 AEDT • 18 m", "Mid-stage • rails" "09:38 AEDT • 18 m", "Completion • system" "11:06 AEDT • 18 m".
- **Data**
  - Equipment/site tiles (`section=equipment`): caption `asset.caption` ("Property overview" 08:42 • 14 m; "Installed array" 11:02 • 16 m; "Inverter and battery" 10:48 • 19 m; "Module 05 • 250384761029" 10:42 • 18 m — serial appended when the asset is a serial label). Time = device capture time in site TZ; distance = server distance rounded.
  - Overlay pill (sync/location state, priority order): r `alert-circle` "Restricted review" (sync conflict) → r `alert-circle` "Outside {radius} m" → y `clock-3` "Low accuracy" → r `alert-circle` "No GPS fix" → g `circle-check` "Synced". Review state is labelled separately: append " • Accepted" / " • Flagged" to the small caption once decided (BRD p13 "Keep review and approval states separately labelled").
  - Serial register counts = distinct accepted-or-received serials / expected per category (same source as C11). Incomplete values use `.red` text.
  - Missing-slot tiles: one per missing slot (max 6; beyond that one tile "{n} items missing" → C12).
  - Attendance tiles (`section=attendance`): ARR-01, MID-01, END-02 assets per required installer; when more than one installer, caption small adds "• {installer name}". Missing attendance tile: Drop-style `alert-circle` h2 "{stage label}" small "Held for compliance review" (never "Request missing evidence" for a passed stage).
- **Inputs**: search (debounce 300 ms; task label, caption, serial); Stage (`arrival|baseline|equipment|installation|storage|completion`); Installer (assigned field users); Status (`synced|pending_review|accepted|flagged|restricted`). All in URL query.
- **Actions**
  - Tile → `/jobs/:jobId/photos/:assetId` (C14/C39/C41/C42 viewer); attendance tiles → same viewer (v3 hrefs M45/M46/M47 are the field-app equivalents).
  - Missing-slot tile → `/jobs/:jobId/audit?taskId=&slots=06` (C15). Missing attendance tile → `/jobs/:jobId/audit?taskId=&mode=escalate`.
  - "Serial register" → `/jobs/:jobId/equipment` (C11). "Review requirements" → `/jobs/:jobId/requirements`.
  - "Select all" (proposal): toggles selection checkboxes on visible tiles; a bar appears with pill g `square-check` "{n} selected", btn "Accept selected" (`evidence.review`; enabled only when every selected asset is synced, pending, inside radius and within accuracy) → `POST /api/v1/jobs/{jobId}/evidence/bulk-decisions {assetIds, decision:"accept"}`; btn `download` "Download originals" (`evidence.view_original`) → `POST /api/v1/jobs/{jobId}/evidence/exports` (async zip; access logged); link "Clear selection".
- **States**: loading tiles skeleton; empty (no assets) → Drop-style box "No evidence received yet" + small "Items appear here after the field app syncs them."; no filter results → "No evidence matches these filters." + link "Clear filters"; error alert r; pagination "Load more" after 24 tiles.
- **Rules**: BRD p2 (show capture time, location, GPS accuracy, distance; preserve originals), p8 (in-app camera only; no gallery import), p9 (conflict assets in restricted review, never merged silently), p13 (preserve context on return), T05.
- **API**: `GET /api/v1/jobs/{jobId}/evidence?section=&q=&stage=&installerId=&status=&taskId=&equipmentLineId=&cursor=`.

### C14 — Battery module 05 (evidence viewer)   (`/jobs/:jobId/photos/:assetId`)
- **Sources**: `screens/C14.html`; `C14_Battery_module_05.jpg`. Same component renders C39, C41, C42. No UI-folder equivalent (UI-folder shows only a placeholder "Evidence preview").
- **Purpose / users**: review one original capture beside its map, distance and accuracy; accept or flag. `evidence.view` (+ `evidence.review` for actions).
- **Layout**
  - Header: `JobStatusPill`; btn `history` "Evidence history".
  - Tabs (Photos & serials on).
  - Grid `1.43fr 1fr`.
  - Left Panel h2 "Original capture" + link btn `arrow-left` "Back to gallery". Photo 352 px, overlay pill g `shield-check` "Original file". Row: b title "Battery module 05" + small "Leo Chen • 10:42 AEDT • 17 Dec 2026"; right pill g `circle-check` "Synced". Keys "Capture method" "In-app camera"; "Server receipt" "10:42 AEDT"; "Attempt" "01 / original"; (proposal) "Serial" "250384761029" for serial-label assets.
  - Right Panel h2 "Capture location". Map 232 px (site pin teal `#006e61` with dashed radius circle, camera point blue `#326af1`, dashed connector; overlay toggle pill "Map / Satellite"). Legend row: dot teal "Site pin", dot blue "Camera"; right location pill g `circle-check` "Inside 50 m". Keys "Distance to site" "18 m"; "GPS accuracy" "±6 m"; "Captured at" "10:42 AEDT"; "Coordinates" "−37.909230, 144.992520". Footer: btn `flag` "Flag issue"; primary btn `check` "Accept photo".
- **Data**: h1/title = task-defined viewer title + slot ("Battery module 05"); `capturedBy.name`; `capturedAtLocal` + date; sync state; `captureMethod` (`in_app_camera` "In-app camera", `barcode_frame` "Barcode scan frame", `authorised_recovery` "Authorised recovery"); `serverReceivedAt` (show date too if different day); attempt `"{attemptNo:00} / original"` (attempt 1) or `"{attemptNo:00} / resubmission"`; site pin (`site_pin_version` used at capture) and capture point (`lat`, `lng`); `distanceServerM` (unrounded stored, rounded shown); `accuracyM`; radius from `radiusPolicyM` (pilot 50) and accuracy limit `accuracyLimitM` (pilot 20) — both configuration, never constants (BRD p9).
- **Location pill**: inside radius and accuracy ≤ limit → g "Inside {radius} m"; outside radius → r `alert-circle` "Outside {radius} m"; accuracy > limit → y `clock-3` "Low accuracy" (accuracy value in `.red`); no/stale fix → r `alert-circle` "No GPS fix" with keys showing "Not recorded" + small reason ("Fix older than 120 s", "Location permission denied"). Poor accuracy and outside-radius are always distinguished; the job pin is never substituted for a measurement.
- **Actions**
  - "Accept photo" (`evidence.review`) → `POST /api/v1/jobs/{jobId}/evidence/{assetId}/decisions {decision:"accept", note?, expectedVersion}` → asset `reviewStatus=accepted`, activity "Accepted photo" → navigate `/jobs/:jobId/requirements` (v3 href C12) with toast "Photo accepted". If location pill is not green, a Modal requires "Reviewer note" (10–500 chars) before accepting.
  - "Flag issue" → `/jobs/:jobId/audit?taskId=&attemptId=&assetId=` (C15 prefilled). The asset becomes `flagged` when the correction is sent.
  - "Back to gallery" → `/jobs/:jobId/photos` restoring filters and scroll. "Evidence history" → `/jobs/:jobId/activity?assetId=` (C30).
  - "Map / Satellite" toggles basemap. Photo click → full-screen lightbox of the preview; link "Open original" inside lightbox (`evidence.view_original`, logged) → `GET /api/v1/jobs/{jobId}/evidence/{assetId}/file?variant=original`.
- **States**: accepted → buttons replaced by pill g `circle-check` "Accepted" + small "by {reviewer} • {time}"; flagged → pill r "Flagged" + link to the issue; locked version → buttons hidden, small "Version v2 is approved and locked."; restricted review → alert r `alert-triangle` "Restricted review" "This item was captured while job details changed offline. It is held for review and was not merged automatically." and Accept disabled; clock drift → alert y `clock-3` "Device clock differed from server receipt by {n} min." ; integrity mismatch → overlay r "Integrity check failed" and Accept disabled; map provider outage → map replaced by muted box "Map unavailable" + "Retry" (keys still shown); loading/error standard.
- **Rules**: BRD p2, p9 (at-capture metadata; geodesic distance on device and server, unrounded; display "18 m from site, accuracy ±6 m, 10:42 AEDT"; map both markers; location supports review but cannot establish identity), p13 (originals restricted; previews separate), p14 (per-object authorisation; record access), T04 (another company's photo URL → 404), T05.
- **API**: `GET /api/v1/jobs/{jobId}/evidence/{assetId}`, `GET /api/v1/jobs/{jobId}/evidence/{assetId}/file?variant=preview|original`, `POST /api/v1/jobs/{jobId}/evidence/{assetId}/decisions`.

### C39 — Site overview (evidence viewer)   (`/jobs/:jobId/photos/:assetId`)
- **Sources**: `screens/C39.html`; `C39_Site_overview.jpg`. Component identical to C14.
- **Purpose / users**: review the ARR-02 property view (Task matrix "Check readability and site match"). `evidence.view`; Accept and Flag need `evidence.review`.
- **Data (sample values; fields as C14)**: title "Site overview" + small "Leo Chen • 08:42 AEDT • 17 Dec 2026"; Server receipt "08:42 AEDT"; Attempt "01 / original"; Distance "14 m"; accuracy "±6 m"; Captured at "08:42 AEDT"; Coordinates "−37.909230, 144.992474"; pill "Inside 50 m"; no Serial key. Gallery caption for the same asset is "Property overview" and the checklist group is "Front of property" — all three labels come from the template (viewer title, gallery caption, checklist group).
- **Layout**: identical to C14 (Original capture panel; Capture location panel with map, legend, keys and footer buttons); no Serial key.
- **Actions**: "Accept photo" → `POST /api/v1/jobs/{jobId}/evidence/{assetId}/decisions {decision:"accept"}` → `/jobs/:jobId/requirements`; "Flag issue" → `/jobs/:jobId/audit?taskId={ARR-02 task}&assetId=` (C15 prefilled); "Back to gallery" → `/jobs/:jobId/photos`; "Evidence history" → `/jobs/:jobId/activity?assetId=`.
- **States**: as C14 — location pill variants (inside radius, outside radius, low accuracy, no GPS fix), accepted, flagged, locked version, restricted review, clock drift, integrity mismatch, map unavailable, loading and error.
- **Rules**: BRD p9 (at-capture metadata; distance, accuracy and local time shown together), Task matrix ARR-02 (one property view; if missing or returned, check readability and site match).
- **API**: as C14.

### C41 — Installed array (evidence viewer)   (`/jobs/:jobId/photos/:assetId`)
- **Sources**: `screens/C41.html`; `C41_Installed_array.jpg`. Component identical to C14.
- **Purpose / users**: review the END-01 completion view of the array (Task matrix "Verify coverage and flag missing components"). `evidence.view`; Accept and Flag need `evidence.review`.
- **Data (sample values; fields as C14)**: title "Installed array" + small "Leo Chen • 11:02 AEDT • 17 Dec 2026"; Server receipt "11:02 AEDT"; Distance "16 m"; accuracy "±6 m"; Captured at "11:02 AEDT"; Coordinates "−37.909230, 144.992497"; pill "Inside 50 m".
- **Layout**: identical to C14; no Serial key.
- **Actions**: "Accept photo" → `POST /api/v1/jobs/{jobId}/evidence/{assetId}/decisions {decision:"accept"}` → `/jobs/:jobId/requirements`; "Flag issue" → `/jobs/:jobId/audit?taskId={END-01 task}&assetId=` (C15 prefilled, reason default "Missing photo" when a component is not covered); "Back to gallery" → `/jobs/:jobId/photos`; "Evidence history" → `/jobs/:jobId/activity?assetId=`.
- **States**: as C14 — location pill variants (inside radius, outside radius, low accuracy, no GPS fix), accepted, flagged, locked version, restricted review, clock drift, integrity mismatch, map unavailable, loading and error.
- **Rules**: BRD p8–9, Task matrix END-01 (array, each inverter and battery where applicable; if missing or returned, verify coverage and flag missing components).
- **API**: as C14.

### C42 — Inverter and battery (evidence viewer)   (`/jobs/:jobId/photos/:assetId`)
- **Sources**: `screens/C42.html`; `C42_Inverter_and_battery.jpg`. Component identical to C14.
- **Purpose / users**: review the END-01 installed inverter and battery view. `evidence.view`; Accept and Flag need `evidence.review`.
- **Data (sample values; fields as C14)**: title "Inverter and battery" + small "Leo Chen • 10:48 AEDT • 17 Dec 2026"; Server receipt "10:48 AEDT"; Distance "19 m"; accuracy "±6 m"; Captured at "10:48 AEDT"; Coordinates "−37.909230, 144.992531"; pill "Inside 50 m".
- **Layout**: identical to C14; no Serial key.
- **Actions**: as C41 (task END-01).
- **States**: as C14 — location pill variants (inside radius, outside radius, low accuracy, no GPS fix), accepted, flagged, locked version, restricted review, clock drift, integrity mismatch, map unavailable, loading and error.
- **Rules**: as C41, plus BRD p8: never instruct energising equipment for a photograph — viewer copy and flag reasons must not ask for a "powered" re-shoot.
- **API**: as C14.

### C15 — Request a correction (Audit tab landing)   (`/jobs/:jobId/audit`, query `?taskId=&attemptId=&assetId=&slots=&mode=return|escalate&returnIssueId=`)
- **Sources**: `screens/C15.html`; `C15_Request_a_correction.jpg`; UI folder `03-Job-Workflow/09-Audit.jpg` (UI-JW-09).
- **Purpose / users**: return one precise requirement/attempt with reason, instructions, owner and deadline while protecting accepted work (BRD p9). `corrections.request`; view needs `evidence.view`.
- **Layout**
  - Header: `JobStatusPill`; btn `smartphone` "View mobile request".
  - Tabs (Audit on).
  - Grid `1.5fr 1fr`.
  - Left Panel h2 "Return one task". Stack:
    1. Target selector (shown only when no `taskId` given and the job has no single open gap): field "Requirement" select (task label + count, e.g. "Battery serials • 5 / 6") and, for unit tasks, multi-select "Items" (slots). Proposal; v3 always arrives prefilled.
    2. Alert r `alert-triangle`: b "{task label} • {accepted} of {required}" ("Battery serials • 5 of 6") + "Preserve the five accepted records. Only module 06 requires action."
    3. Grid 2 cols fields: "Reason" (select, `chevron-down`), "Assign to" (select), "Due date" (date, `calendar-days`), "Due time" (time + zone suffix "AEDT").
    4. Grid 1 col: "Instructions" (multiline), "Notification" (select).
    5. Alert y `clock-3`: b "Stage evidence is protected" + "Never restage a past installation photo. Escalate missing historical proof to compliance."
    6. Footer: btn `arrow-left` "Cancel"; primary btn `arrow-right` "Send request".
  - Right stack: Panel h2 "Activity" (items: mark + b + small "{time} • {actor}" + pill) then Photo 180 px of the target task's most relevant asset.
  - Proposed addition below the grid (UI-folder parity, tab landing): Panel h2 "Issues" — Table "Issue" | "Requirement" | "Reason" | "Assigned to" | "Due" | "Status"; rows → `/jobs/:jobId/audit/:issueId`; empty → "No issues raised for this job."
- **Inputs**
  - Reason (required) enum `reasonCode`: "Missing serial", "Invalid serial", "Duplicate serial", "Unreadable label", "Wrong equipment", "Location outside radius", "Poor GPS accuracy", "Missing photo", "Incorrect document", "Other". Default from the gap type (serial gap → "Missing serial"). List configurable, approved by the compliance lead.
  - Assign to (required): eligible people = active members assigned to the job whose role is eligible for the task (Task matrix "Eligible assignee") and whose credential is valid; default = current task assignee ("Leo Chen"). Ineligible → 422 "{name} can't take this task: {reason}".
  - Due date (required, DD/MM/YYYY, ≥ today in site TZ) default today; Due time (required, HH:mm, shown with site zone "14:30 AEDT"), default = now + 3 h rounded up to the next 30 min; combined `dueAt` must be in the future → 422 "Choose a due time in the future."
  - Instructions (required, 10–1000 chars), prefilled from template correction policy: "Check the original label for module 06 and submit its serial."
  - Notification (required): "In-app only", "In-app and email" (default), "In-app and SMS", "In-app, email and SMS" (SMS only when the assignee has a verified mobile).
  - Hidden: `taskId`, `attemptId` ("Attempt 01"), `slots` ([6]), `assetId`, `returnIssueId`.
- **Data**: alert from `task.acceptedCount`, `task.requiredQuantity`, accepted vs requested slots; Activity panel from activity events for the task: "Five serials received" small "10:42 • Leo Chen" mark g `scan-barcode` pill g "Synced"; "Gap detected" "11:10 • Reconciliation" mark r `alert-triangle` pill r `alert-circle` "1 missing"; "Reviewer note" "11:14 • Nina Patel" mark b `message-square` pill b `circle-dot` "Draft" (the unsent form, persisted as a draft issue). Photo = `task.contextAsset.previewUrl`.
- **Actions**
  - "Send request" → `POST /api/v1/jobs/{jobId}/issues {taskId, attemptId, assetId?, slots, reasonCode, instructions, assigneeUserId, dueAt, notifyChannels, send:true}` (Idempotency-Key) → 201 `{issueId, issueNumber:"AUD-79"}` → navigate `/jobs/:jobId/audit/:issueId` (C40). Server effects in one transaction: issue `waiting_for_assignee`; only the named slots/attempt move to `returned` (accepted slots untouched); job → `correction_needed`; outbox notifications to assignee per channel; activity "Requested correction" (subject "Attempt 01", result r "5 of 6") and "Correction assigned"; flagged asset `reviewStatus=flagged`. Signatures/reports reopen only if their content changed (BRD p9).
  - Return-again mode (`returnIssueId`, from C44 "Return task" / C45 "Report a mismatch"): same form, title unchanged, alert names the new attempt ("Battery serials • attempt 02"); submit → `POST /api/v1/jobs/{jobId}/issues/{issueId}/decisions {action:"return"|"report_mismatch", reasonCode, instructions, assigneeUserId, dueAt, notifyChannels}` → issue back to `waiting_for_assignee` (round + 1) → C40.
  - Escalation mode (`mode=escalate`, or target is a time-sensitive stage whose stage has passed with no original available): Reason options "Original unavailable", "Original pending upload"; extra field "Details" (required); alert r `alert-triangle` "Do not recreate a past stage" "The original installation stage has passed. Retakes and backdating are blocked."; primary btn `shield-alert` "Escalate to compliance" (`compliance.escalate`) → `POST /api/v1/jobs/{jobId}/issues {kind:"compliance_hold", …}` → issue `compliance_hold`, job flag `on_hold`, approval blocked (BRD p9, T07; field equivalent M30).
  - "Cancel" → back to referrer or `/jobs/:jobId/requirements`; unsent draft kept (Activity shows "Draft"); a "Discard draft" link appears when a draft exists → `DELETE /api/v1/jobs/{jobId}/issues/{issueId}` (draft only).
  - Form autosave every 10 s while dirty → `POST /issues {send:false}` then `PATCH /api/v1/jobs/{jobId}/issues/{issueId}`.
  - "View mobile request" → Modal "Field preview" rendering the M15 card from current form values (title "Correction request", pill r "Action required", job number, "{slot}" big title, "Requested by {me} at {time}", Reviewer note, Assigned to, Due today, Accepted serials, Attempt) → `GET /api/v1/jobs/{jobId}/issues/{issueId}/field-preview` once saved.
  - Activity items: "Five serials received" → `/jobs/:jobId/photos/:assetId`; "Gap detected" → `/jobs/:jobId/equipment`; "Reviewer note" → `/jobs/:jobId/activity?taskId=`.
- **States**: no open gaps and no target → form hidden; Panel shows alert g "No open gaps" "All required items are received. Use Flag issue on a photo to return a specific item." + Issues list; locked version → form disabled with reason "Version v2 is approved and locked. A material change reopens review."; open issue already exists for the same slots → alert y "AUD-79 is already open for module 06." + link "Open issue"; submit error keeps all field values.
- **Rules**: BRD p9 (select precise requirement and attempt, reason, instructions, owner, deadline; notify; retain accepted unrelated work; reopen dependent signatures and reports only if content changed; never backdate; a reviewer cannot fabricate a pass), p10 (Review → Rework records reason and owner; red items open the correction flow; resubmission updates only affected tasks), Task matrix REV-01, T07.
- **API**: `GET /api/v1/jobs/{jobId}/issues`, `POST /api/v1/jobs/{jobId}/issues`, `PATCH /api/v1/jobs/{jobId}/issues/{issueId}`, `DELETE /api/v1/jobs/{jobId}/issues/{issueId}`, `POST /api/v1/jobs/{jobId}/issues/{issueId}/decisions`, `GET /api/v1/jobs/{jobId}/issues/{issueId}/field-preview`, `GET /api/v1/jobs/{jobId}/tasks/{taskId}`.

### C40 — Correction sent (issue detail)   (`/jobs/:jobId/audit/:issueId`)
- **Sources**: `screens/C40.html`; `C40_Correction_sent.jpg`. No UI-folder equivalent.
- **Purpose / users**: confirmation after sending and the permanent issue page. `evidence.view`.
- **Layout**
  - Header: `JobStatusPill` (no other button).
  - Tabs (Audit on).
  - Alert (status-driven) full width: sample g `circle-check` b "Leo Chen has been notified" + "Module 06 is due by 14:30 AEDT. The five original serials are preserved."
  - Grid 2 cols: Panel h2 "Issue {issueNumber}" ("Issue AUD-79") keys "Stage" "Storage", "Task" "Battery serials", "Status" "Waiting for assignee", "Due" "17 Dec • 14:30"; Panel h2 "Next actions" with three link items (mark g + b + small + `chevron-right`): "Installer notification" / "Preview the correction flow"; "Audit history" / "See the decision trail"; "Review queue" / "Check other jobs".
- **Data**: `issue.issueNumber`, `task.stage` label, `task.label`, `issue.status` label (`waiting_for_assignee` "Waiting for assignee", `resubmitted` "Resubmitted", `closed` "Closed", `compliance_hold` "Held for compliance", `cancelled` "Cancelled"), `issue.dueAt` (`.red` + " • Overdue" when past), assignee name, preserved count. Proposed extra keys: "Reason", "Assigned to", "Raised by" ("Nina Patel • 11:14").
- **Alert by status**: waiting → g as sample ("{assignee} has been notified"; body "{slot} is due by {time} AEDT. The {n words} original {unitPlural} are preserved."); delivery failed on any channel → r `alert-triangle` "Notification not delivered" "{channel} failed at {time}. In-app notification was sent." + btn "Retry notification"; resubmitted → b `circle-dot` "{assignee} resubmitted {slot}" "Received at {time} AEDT. Review the new attempt before approving." + primary btn "Review submission" → C44; closed → g "Correction closed" "{reviewer} accepted attempt {nn} at {time} AEDT."; compliance hold → r "Held for compliance review" "Approval is blocked until the issue is resolved."; cancelled → n `minus` "Issue cancelled".
- **Actions**: "Installer notification" (label uses assignee role: "{Role} notification") → Modal "Field preview" (as C15); "Audit history" → `/jobs/:jobId/activity?issueId=`; "Review queue" → `/review-queue`; "Retry notification" → `POST /api/v1/jobs/{jobId}/issues/{issueId}/notifications/retry`; proposed link btn "Cancel issue" (`corrections.request`, only while waiting) → Modal with required reason → `POST /api/v1/jobs/{jobId}/issues/{issueId}/decisions {action:"cancel", reason}`.
- **States**: loading/error; 404 for an issue of another job/tenant.
- **Rules**: BRD p10 (notification for each return), p12 (retry notifications independently), p9.
- **API**: `GET /api/v1/jobs/{jobId}/issues/{issueId}`, `POST …/notifications/retry`, `POST …/decisions`.

### C44 — Review resubmission   (`/jobs/:jobId/audit/:issueId/review`)
- **Sources**: `screens/C44.html`; `C44_Review_resubmission.jpg`. No UI-folder equivalent.
- **Purpose / users**: compare the new attempt with the returned one before accepting. `corrections.decide`.
- **Layout**
  - Header: `JobStatusPill`.
  - Tabs (Audit on).
  - Grid `1.45fr 1fr`.
  - Left Panel h2 "{slot} • corrected serial" ("Module 06 • corrected serial") + pill g `circle-check` "6 of 6". Photo 225 px overlay Pill n `battery` "System overview". Keys "Submitted serial" "250384761036"; "Evidence reference" "IMG-1048-06"; "Capture time" "10:43 AEDT"; "Location" "18 m from site • ±6 m"; "Submitted by" "Leo Chen"; proposed "Assignee note" "Original scan uploaded after reconnecting." (from M16).
  - Right stack: Panel h2 "Attempt history" — items "Attempt 1 • incomplete" small "11:14 • Returned by Nina Patel" mark r `alert-circle` pill r "5 / 6"; "Attempt 2 • original synced" small "12:18 • Leo Chen" mark g `refresh-cw` pill g "6 / 6". Alert y `clock-3` b "Compare the source label" + "Open the sixth module label and confirm it matches. The system overview alone is insufficient." Primary btn `scan-line` "Inspect original label"; btn `undo-2` "Return task".
- **Data**: `issue.resubmission` {serialValue, evidenceRef, capturedAtLocal (original device time — may predate upload), distanceM, accuracyM, submittedBy, assigneeNote, contextAsset, labelAssetId, serialId}; `attempts[]` {attemptNo, outcomeLabel ("incomplete", "original synced"), at, actor ("Returned by Nina Patel"), resultCount, tone}. Title for non-serial tasks: "{task label} • resubmission".
- **Actions**: "Inspect original label" → `/jobs/:jobId/audit/:issueId/verify` (C45); "Return task" → `/jobs/:jobId/audit?returnIssueId=:issueId&attemptId={attempt 2}` (C15 return-again mode); Attempt 1 item → `/jobs/:jobId/audit/:issueId` (C40; v3 href C15); Attempt 2 item → `/jobs/:jobId/activity?attemptId=`; photo → lightbox.
- **States**: issue not `resubmitted` → read-only with alert n "No resubmission to review" (or g "Closed by {name}" when closed; then buttons hidden); duplicate serial detected on the new attempt → pill r "Duplicate" next to Submitted serial + alert r "Serial already used in {jobNumber within company}" (cross-company: "Possible duplicate outside your company" without identifiers) and primary button disabled; locked → read-only.
- **Rules**: BRD p9 (resubmit records a new attempt; original attempt retained; corrected serial linked to its source image), p10 (track every version and decision), T06–T07.
- **API**: `GET /api/v1/jobs/{jobId}/issues/{issueId}`.

### C45 — Verify module 06   (`/jobs/:jobId/audit/:issueId/verify`)
- **Sources**: `screens/C45.html`; `C45_Verify_module_06.jpg`. No UI-folder equivalent.
- **Purpose / users**: confirm the serial against the original label, then close the correction and (when every gate passes) approve and lock the version. `corrections.decide`; approval additionally `jobs.approve`.
- **Layout**
  - Header: `JobStatusPill`. Tabs (Audit on). Grid `1.45fr 1fr`.
  - Left Panel h2 "Source label" (v3 prototype shows "Source label • illustrative preview"). Framed box (Drop style): eyebrow "{model} / {slot}" ("BC-5 / module 06"), the original label image (zoom, pan, rotate; v3 shows barcode artwork), `.big` decoded serial "250384761036". Keys "Original capture" "17 Dec 2026 • 10:43 AEDT"; "Received" "17 Dec 2026 • 12:18 AEDT"; "Serial register" "250384761036"; "Duplicate check" "Clear"; proposed "Capture method" ("Barcode scan" / "Manual correction — {reason}").
  - Right stack: Panel h2 "Final approval" keys "Product checks" "Passed"; "Serial counts" "Complete"; "GPS exceptions" "None"; "Signatures" "4 of 4"; "COES" "Reviewed"; "Other issues" "0". Alert g `circle-check` b "Reviewer confirmation" + "Approving closes the correction and locks this version." Primary btn `shield-check` "Confirm match and approve"; btn `flag` "Report a mismatch".
  - Prototype-only small text "Sample label artwork for layout review. Live review requires the original photo." is not built.
- **Data**: `GET /api/v1/jobs/{jobId}/serials/{serialId}/verification` → model, slot label, label asset (preview URL; original via `evidence.view_original`), decoded value, register value, originalCaptureAt, receivedAt, duplicateCheck (`clear` "Clear" g text; `duplicate_in_job`/`duplicate_in_company` r "Duplicate in {jobNumber}"; `possible_duplicate_external` r "Possible duplicate outside your company"), captureMode + manual reason. Final approval panel from `GET /api/v1/jobs/{jobId}/readiness` (values: Passed/Pending/Failed; Complete/Incomplete; None/{n}; "{signed} of {required}"; Reviewed/Pending/Missing/Not required; integer).
- **Actions**
  - "Confirm match and approve" (all other gates pass and user may approve) → `POST /api/v1/jobs/{jobId}/reviews {decision:"approve", resolveIssueId, serialId, confirmation:"label_matches_register", expectedVersion}` → atomically: serial + attempt 02 accepted, issue `closed` (resolution accepted), job `approved`, revision locked, approving reviewer recorded, activity "Approved resubmission" (subject "AUD-79", result g "Closed") and "Approved job" → navigate `/jobs/:jobId/report` (C19), toast "SL-1048 approved. Version v2 is locked."
  - When other gates are open: alert y `clock-3` "Approval not yet available" "{n} items remain open. Confirming the match closes this correction only." and primary label becomes `shield-check` "Confirm match" → `POST /api/v1/jobs/{jobId}/issues/{issueId}/decisions {action:"accept_resubmission"}` → C40 (closed).
  - "Report a mismatch" → `/jobs/:jobId/audit?returnIssueId=:issueId&reason=invalid_serial` (C15 return-again).
- **States**: decoded ≠ register → alert r "Serial mismatch" "The label reads {x}; the register holds {y}." and primary disabled; duplicate → primary disabled; independent review: if the current user captured or resubmitted the work → primary disabled with "You submitted this work. Another reviewer must approve it." (company setting, default on; BRD p4); missing `jobs.approve` → label "Confirm match"; estimate unavailable → readiness shows "Estimate unavailable" and approval blocked; 409 on stale version → reload banner.
- **Rules**: BRD p10 Review → Approved gates (all applicable items accepted, verified equipment and installation checks, correct serial counts, current signatures, applicable certificates, no unresolved holds, current estimate; record approving reviewer), p8 (manual corrections need a reason and the original label), p6, T06.
- **API**: `GET /api/v1/jobs/{jobId}/serials/{serialId}/verification`, `GET /api/v1/jobs/{jobId}/readiness`, `POST /api/v1/jobs/{jobId}/reviews`, `POST /api/v1/jobs/{jobId}/issues/{issueId}/decisions`.

### C16 — Signatures   (`/jobs/:jobId/signatures`)
- **Sources**: `screens/C16.html`; `C16_Signatures.jpg`; UI folder `03-Job-Workflow/07-Signatures.jpg` (UI-JW-07).
- **Purpose / users**: role-based declaration cards (installer, designer, electrician, customer) with channel, time, expiry and resend. `signatures.view`; actions `signatures.request`.
- **Layout**
  - Header: `JobStatusPill`; btn `signature` "In-person signing".
  - Tabs (Signatures on).
  - Grid 2 cols of four Panels. Each: h2 role ("Installer", "Designer", "Electrician", "Customer") + status pill; stack: row avatar (initials) + b name + small "Declaration v{n} • {jobNumber}"; keys "Channel" and "Signed" (or "Link expires"); action link/button.
  - Alert below (status-driven): sample g `circle-check` b "Professional signatures received" + "The customer can now sign in person or use the secure link. A new link cancels the old one."
- **Data** (sample): Installer — pill g "Signed", LC "Leo Chen", "Declaration v2 • SL-1048", Channel "In app", Signed "13:04 AEDT", link `file-text` "View declaration"; Designer — Zoe Lin, In app, 13:18 AEDT; Electrician — Jack Smith, In app, 13:35 AEDT; Customer — pill y `clock-3` "Awaiting customer", AP "Amelia Park", Channel "Email and SMS", "Link expires" "18 Dec • 13:40", primary `send` "Resend secure link".
  - Status pills: `signed` g `circle-check` "Signed"; `awaiting` y `clock-3` "Awaiting {role lower}" ("Awaiting customer"); `not_requested` n `minus` "Not requested"; `expired` r `alert-circle` "Link expired"; `declined` r `alert-circle` "Change requested"; `invalidated` r `alert-circle` "Re-sign required"; `not_required` n `minus` "Not required" + reason.
  - Channel labels: `in_app` "In app", `in_person` "In person", `email` "Email", `sms` "SMS", `email_and_sms` "Email and SMS". "Signed" shows time today, else "17 Dec • 13:04".
- **Actions**
  - "View declaration" → Modal "Declaration v2" (PDF preview via signed URL) with keys Wording version, Consent version, Signed at, Channel, Document hash (first 12 hex) → `GET /api/v1/jobs/{jobId}/declarations/{declarationId}`.
  - Professional card `not_requested` → btn "Request signature" (UI-folder parity) → `POST /api/v1/jobs/{jobId}/signature-requests {role, channel:"in_app"}` (push + in-app to the assigned professional); `awaiting` → link `bell` "Send reminder" (same call; no token change for in-app).
  - Customer card → primary "Resend secure link" (or "Send secure link" when none sent) → `/jobs/:jobId/signatures/customer/send` (C43). `declined` → link "View change request" (Modal with the customer's reason, M39) + "Resend secure link" after correction.
  - "In-person signing" → `POST /api/v1/jobs/{jobId}/signing-sessions {role:"customer", mode:"in_person"}` → opens `/sign/:token?mode=handover` in a new full-screen window (restricted session: no admin navigation, ends with confirmation and session closed; field app M19–M21 remains the primary in-person path).
- **States**: professional signatures incomplete → customer actions and "In-person signing" disabled with small "Available after the installer, designer and electrician sign." unless an approved documented exception exists (then pill b `circle-dot` "Exception approved"); bottom alert y `clock-3` "Professional signatures outstanding" "Collect the installer, designer and electrician declarations before the customer signs."; all four signed → alert g "All declarations signed" "Declaration v2 is signed by every required party."; material change → affected cards r "Re-sign required" + alert r "Job details changed" "Declaration v2 is no longer current. Request new signatures for v3." (T08); locked → actions hidden; loading/error.
- **Rules**: BRD p10 (cards for installer, designer, electrician, customer; required wording, job version, role; professionals first then customer unless documented exception; in-person private handover or email/SMS link; check signer, expiry, job, role; log consent version, time, document hash; invalidate tokens on resend, use or material change; notify each request, expiry and decision), p4 (designer/electrician sign only their own role and version; customer sees no internal navigation), Task matrix SIG-01…04, T08.
- **API**: `GET /api/v1/jobs/{jobId}/signatures`, `GET /api/v1/jobs/{jobId}/declarations/{declarationId}`, `POST /api/v1/jobs/{jobId}/signature-requests`, `POST /api/v1/jobs/{jobId}/signing-sessions`.

### C43 — Send a signing link   (`/jobs/:jobId/signatures/customer/send`)
- **Sources**: `screens/C43.html`; `C43_Send_a_signing_link.jpg`. No UI-folder equivalent (UI folder only has "Request signature").
- **Purpose / users**: create a new single-use customer link and cancel the previous one. `signatures.request`.
- **Layout**
  - Header: `JobStatusPill`. Tabs (Signatures on). Grid 2 cols.
  - Left Panel h2 "Customer invitation": Grid 2 cols fields "Recipient", "Contact email", "Channel" (select), "Valid for" (select); proposed "Contact mobile" (shown when channel includes SMS). Alert y `clock-3` b "Cancel the previous link" + "This action creates a new single-use link for declaration v2." Footer btn `arrow-left` "Cancel"; primary btn `arrow-right` "Resend now".
  - Right Panel h2 "Message preview": eyebrow company trading name ("Bayline Solar"); h2 "Your installation is ready to review"; p "Hello Amelia, please review the installation summary and the declaration for SL-1048. Contact your installer if any details are incorrect."; primary btn `arrow-right` "Preview signing page"; small "The recipient will verify their identity before signing."
- **Inputs**: Recipient (required, 2–120 chars; default `customer.displayName`; may be an approved representative — change is logged); Contact email (required if channel includes email; RFC email; default `customer.email`); Contact mobile (required if channel includes SMS; AU mobile `04xx xxx xxx`; default `customer.mobile`); Channel (required): "Email and SMS" (default when both exist), "Email", "SMS"; Valid for (required): "24 hours" (default), "48 hours", "72 hours", "7 days" (options capped by platform policy).
- **Data**: message preview rendered server-side from the platform template (variables {customerFirstName}, {jobNumber}, {companyTradingName}); refreshes on field change (debounce 500 ms) via `POST /api/v1/jobs/{jobId}/signature-requests/preview`. Declaration version from `declaration.version`.
- **Actions**: "Resend now" (label "Send now" when no active link) → `POST /api/v1/jobs/{jobId}/signature-requests {role:"customer", channel, recipient:{name,email,mobile}, validForHours}` (Idempotency-Key) → previous tokens revoked (`revoked_reason=resend`), new token hashed and sent via outbox → navigate `/jobs/:jobId/signatures` with toast "Secure link sent to Amelia Park. The previous link no longer works."; "Cancel" → C16 (no change); "Preview signing page" → new tab `/sign/preview?requestPreviewId=` rendering the M19 page with a "Preview" watermark and no signing.
- **States**: no active link → alert b `info` "Single-use link" "The link works once for declaration v2 and expires after {valid for}."; professional signatures incomplete → page shows alert y and "Resend now" disabled (same reason as C16); delivery provider outage → alert r "Email service unavailable" + "Try again" (other channel may still be used); 422 inline.
- **Rules**: BRD p10 (single-use links; invalidate previous on resend/use/material change; app link with browser fallback), p12 (customer link: expired link offers a new-request path without private data — M54), p5 (templates and providers set by Super Admin), T08.
- **API**: `POST /api/v1/jobs/{jobId}/signature-requests/preview`, `POST /api/v1/jobs/{jobId}/signature-requests`, `POST /api/v1/jobs/{jobId}/signature-requests/{requestId}/revoke` (used by "Cancel link" on C16 overflow, proposal).

### C17 — Job documents   (`/jobs/:jobId/documents`, query `?group=all|coes|stc_form|other&highlight={documentId}`)
- **Sources**: `screens/C17.html`; `C17_Job_documents.jpg`; UI folder `03-Job-Workflow/08-Documents.jpg` (UI-JW-08).
- **Purpose / users**: external COES, STC form and other files with versions, default and review status. `documents.view`; upload `documents.upload`; review `documents.review`.
- **Layout**
  - Header: `JobStatusPill`; primary btn `upload` "Upload certificate".
  - Tabs (Documents on).
  - Panel h2 "Files and versions" + link btn `arrow-right` "Review certificate". Sub-tabs (`.tabs`): "All files" | "CES form" | "STC form" | "Other". Table: "Document" | "Group" | "Uploaded by" | "Created" | "Default" | "Review".
  - Grid 2 cols: Drop zone `cloud-upload` h2 "Add a supporting document" + small "PDF or image • Original field photos must use the mobile camera"; Alert b `info` b "External safety documentation" + "Upload the issued Victorian Certificate of Electrical Safety. The platform records and reviews documents only."
- **Data** (sample rows): "COES-1048.pdf" small "v2 • 1.4 MB" | "CES form" | "Jack Smith" | "17 Dec • 13:38" | "Yes" | g "Reviewed"; "STC-1048.pdf" "v2 • 860 KB" | "STC form" | "Nina Patel" | "17 Dec • 13:42" | "Yes" | y `clock-3` "Pending"; "Design-1048.pdf" "v1 • 2.7 MB" | "Other" | "Zoe Lin" | "16 Dec • 09:15" | "Yes" | g "Reviewed"; "COES-1048-v1.pdf" "v1 • 1.2 MB" | "CES form" | "Jack Smith" | "16 Dec • 12:02" | "No" | n `minus` "Superseded". Group enum `coes` "CES form", `stc_form` "STC form", `other` "Other". Review pill: `reviewed` g "Reviewed"; `pending` y "Pending"; `returned` r `alert-circle` "Returned"; `superseded` n "Superseded"; scan pending y `clock-3` "Scanning"; scan failed r `alert-circle` "Blocked". Order: current versions by created desc, superseded last. The alert copy's state adjective comes from `site.state` ("Victorian" for VIC).
- **Actions**: row → `/jobs/:jobId/documents/:documentId` (C34); "Upload certificate" → `/jobs/:jobId/documents/new?group=coes` (C34 upload mode); "Review certificate" → C34 for the current default COES (hidden when none); sub-tab → `?group=` (filters table; v3 prototype linked "CES form" to C34); drop zone click/drag → upload flow: client SHA-256 → `POST /api/v1/jobs/{jobId}/documents/uploads` → PUT to signed S3 URL (progress bar) → `POST /api/v1/jobs/{jobId}/documents {uploadId, group:"other"}` → navigate to C34 to complete metadata.
- **States**: empty → table row "No documents yet." and drop zone; upload errors: type not allowed "Upload a PDF, JPG or PNG file.", too large "Files must be 25 MB or smaller." (limit configurable), network → "Upload interrupted. Try again." (resume allowed); required document missing (DOC-01 applicable) → alert r "COES required" "Upload the issued certificate before approval." above the table; locked → upload disabled with reason.
- **Rules**: BRD p10 (group COES/STC form/other; record type, issuer reference, upload date, uploader, scan result, version, default and review status; issue no statutory certificate), p8 (file upload only for documents and authorised recovery; field photos use the camera), p13 (scan documents, verify hashes), Task matrix DOC-01, DOC-02.
- **API**: `GET /api/v1/jobs/{jobId}/documents?group=`, `POST /api/v1/jobs/{jobId}/documents/uploads`, `POST /api/v1/jobs/{jobId}/documents`.

### C34 — Safety certificate (document review)   (`/jobs/:jobId/documents/:documentId`; upload mode `/jobs/:jobId/documents/new?group=coes`)
- **Sources**: `screens/C34.html`; `C34_Safety_certificate.jpg`; UI folder `03-Job-Workflow/08-Documents.jpg` (UI-JW-08).
- **Purpose / users**: record and review the externally issued COES (or any job document). `documents.review` (edit), `documents.view` (read).
- **Layout**
  - Header: `JobStatusPill`. Tabs (Documents on). Grid `1.55fr 1fr`.
  - Left Panel h2 "External COES record" (title for other groups: "STC form record" / "Document record"). Drop-style tile: `cloud-upload`, h2 file name "COES-1048.pdf", small "PDF • 1.4 MB • file safety check passed". Grid 2 cols fields "Document group", "Certificate reference", "Issue date", "Submitted by", "Default version", "Review outcome". Footer btn `arrow-left` "Back"; primary btn `arrow-right` "Save review".
  - Right stack: Panel h2 "Version history" keys "Current" "v2"; "Previous" "v1 • superseded"; "Uploaded" "13:38 AEDT"; "Reviewer" "Nina Patel". Alert y `clock-3` b "External document only" + "Confirm the document against the installation details. Solara cannot issue or alter a safety certificate."
- **Inputs**
  - Document group (required select): "CES form", "STC form", "Other".
  - Certificate reference (text; required for CES form; 3–60 chars, letters/digits/`-`/`/`); sample "DEMO-COES-1048".
  - Issue date (date DD/MM/YYYY; required for CES form; not in the future; warning if before installation date: "Issue date is before the installation date.").
  - Submitted by (select: job team members + "External issuer" with free-text name); default uploader ("Jack Smith").
  - Default version (select "Yes"/"No"): Yes makes this the group default and marks the previous default "Superseded".
  - Review outcome (select): "Pending", "Accepted", "Returned". "Returned" reveals required "Reason for return" (10–500 chars) and "Notify" (uploader, default on).
  - Upload mode: tile becomes drop zone h2 "Drop the issued certificate here" + small "PDF or image"; Save label "Save document".
- **Actions**: tile click → open file (signed URL, new tab, logged) via `GET /api/v1/jobs/{jobId}/documents/{documentId}/file`; "Save review" → `PATCH /api/v1/jobs/{jobId}/documents/{documentId}/review {group, certificateReference, issueDate, submittedBy, isDefault, reviewOutcome, returnReason?, expectedVersion}` → navigate C17, toast "Review saved"; "Returned" also creates an issue on DOC-01/DOC-02 assigned to the uploader and notifies them; "Back" → C17 (unsaved-changes prompt when dirty).
- **Version history**: list all versions newest first; older ones open read-only.
- **States**: scan pending → small "file safety check pending" (y) and Save disabled "Wait for the file safety check to finish."; scan failed → small r "file safety check failed — file blocked", file cannot be opened, actions "Upload again"; locked version → all fields read-only "Version v2 is approved and locked."; no `documents.review` → read-only; 422 inline.
- **Rules**: BRD p10 (external COES, issuer reference, versioning, default, review status; issue no statutory certificate), p16 [3] (follow ESV process; never authority to connect), DOC-01 ("Request valid file and retain previous versions").
- **API**: `GET /api/v1/jobs/{jobId}/documents/{documentId}`, `GET …/file`, `PATCH …/review`, `POST /api/v1/jobs/{jobId}/documents/uploads`, `POST /api/v1/jobs/{jobId}/documents`.

### C19 — Report and export   (`/jobs/:jobId/report`)
- **Sources**: `screens/C19.html`; `C19_Report_and_export.jpg`; UI folder `03-Job-Workflow/10-Report.jpg` (UI-JW-10).
- **Purpose / users**: preview the evidence pack, confirm contents, approve (when ready) and start the first paid export. `reports.view`; approve `jobs.approve`; pay `billing.checkout`; download `reports.export`.
- **Layout**
  - Header: `JobStatusPill`; btn `calculator` "STC breakdown".
  - Tabs (Report on). Grid `1.35fr 1fr`.
  - Left Panel h2 "Evidence pack • v{revision}" ("Evidence pack • v2"). Sheet (`.sheet`): row Logo "Solara" + pill g `circle-check` "Approved"; gap; eyebrow "Installation report / {jobNumber}"; `.big` job name "Linden Road solar"; p address "18 Linden Road, Brighton VIC 3186"; Photo 154 px; keys "Installer" "Leo Chen"; "System" "11 kW PV + 30 kWh storage"; "Serials" "29 of 29"; "Signatures and COES" "Reviewed"; "Indicative STCs" "219". Small below sheet: "Preview • Cover page only" (prototype adds "• Contains demonstration data" — not built).
  - Right stack: Panel h2 "Pack contents" (items mark g + b + small + pill g `circle-check` "Ready"): "Customer, site and team" / "Credentials and assignments"; "Evidence and serials" / "Original metadata and map"; "Signed declarations" / "Four signers"; "COES and forms" / "Reviewed versions". Panel dark eyebrow "First final export": keys "Fee quote" "219 × A$0.40", "Amount due" "A$87.60"; btn sun `credit-card` "Review payment".
- **Data**: `GET /api/v1/jobs/{jobId}/report` → `{pack:{revision, status, coverAssetUrl, installer, systemLabel, serialsAccepted, serialsRequired, signaturesAndCoes, indicativeStcs}, contents:[{key, title, subtitle, state, targetRoute}], fee:{billableUnits, pvUnits, batteryUnits, pvRateCents, batteryRateCents, amountCents, planName, rateVersionId, creditsAvailable}, billingEvent?, exports:[…]}`. System label "{solarKwDc} kW PV + {usableKwh} kWh storage" (PV only: "6.6 kW PV"). Serials = Σ accepted serial slots / Σ required across lines (22 + 1 + 6 = 29). Sheet pill: approved/exported → g "Approved"; otherwise y `clock-3` "Draft" and the preview carries a diagonal "DRAFT" watermark (BRD p10). Fee quote text "{units} × A${rate}" (rates differ → "65 × A$0.40 + 154 × A$0.45"); amount before any separate tax. Contents pills: g "Ready" / y `clock-3` "Pending" / r `alert-circle` "Missing" / n `minus` "Not required"; signer subtitle "{n words} signers".
- **Actions**
  - Sheet click → `GET /api/v1/jobs/{jobId}/report/preview` (signed URL to watermarked PDF preview; opens new tab).
  - Contents items → `/jobs/:jobId/team`, `/jobs/:jobId/photos`, `/jobs/:jobId/signatures`, `/jobs/:jobId/documents`.
  - "STC breakdown" → `/jobs/:jobId/estimate` (C20).
  - "Approve report" (shown only when `status=in_review` and readiness passes; sun btn `shield-check` in the dark panel, eyebrow "Approval") → `POST /api/v1/jobs/{jobId}/reviews {decision:"approve", expectedVersion}` → status approved; panel switches to the v3 state.
  - "Review payment" (`billing.checkout`) → `POST /api/v1/jobs/{jobId}/billing-events` (idempotent; reuses an open or paid event for this revision; snapshots units, rates, credits, expiry) → navigate `/billing/checkout/:billingEventId` (C22, billing group).
  - Exported state: sun btn `file-down` "Download pack" → `GET /api/v1/jobs/{jobId}/reports/{reportId}/file` (logged; repeat downloads of the paid version are free); link "Open final pack preview" → `/jobs/:jobId/report/packs/:reportId` (C48, other group).
  - "Retry export" (failed generation) → `POST /api/v1/jobs/{jobId}/reports {billingEventId}` — same billing event, no new charge.
- **States (dark panel)**
  - Not ready: eyebrow "First final export"; "Fee quote" "Available after approval"; "Amount due" "—"; "Review payment" disabled + small "Approve the job before export." Contents show real pills.
  - Ready for approval: eyebrow "Approval"; small "All checks passed."; sun "Approve report"; independent-review rule as C45.
  - Approved, unpaid: v3 sample.
  - Covered by prepaid/included units: "Amount due" "A$0.00" + small "{n} prepaid units will be used"; button label "Review payment" unchanged.
  - Payment pending: pill y `clock-3` "Payment pending" + btn "View payment" → `/billing/payments/:paymentId` (C47). A browser return never unlocks the pack (BRD p12).
  - Paid, generating: pill b `circle-dot` "Generating pack"; poll `GET /report` every 5 s (max 2 min, then show "Still generating. We'll notify you.").
  - Exported: eyebrow "Final export • v2"; keys "Exported" "17 Dec 2026 • 14:13 AEDT", "Payment" "TX-3519 • A$87.60"; "Download pack" + "Open final pack preview".
  - Generation failed: alert r "Pack generation failed" "Retry uses the same paid event." + "Retry export".
  - Superseded after material edit: alert y "Pack v2 is superseded" "Review the changes and approve version v3. The paid v2 pack stays available." ; Panel "Previous exports" list (v2, 17 Dec 2026, Superseded, Download).
  - Estimate unavailable: "Amount due" "Estimate unavailable"; button disabled + "Charging is blocked until a verified STC rule applies." (BRD p11, T09).
  - Payment failed (C36 path): alert r "Payment unsuccessful" "The report remains approved and locked for export." + "Try again" → C22.
- **Rules**: BRD p10 (Approved → Exported: confirm payment; one versioned pack; log download; material edit reopens and supersedes; pack contents list; watermark drafts; restrict originals), p12 (bill at first approved final export; quotes/previews/repeat downloads don't charge; same event for retries; changed job → delta not full re-bill), p11 (fee separate from external value), T10, T11.
- **API**: `GET /api/v1/jobs/{jobId}/report`, `GET /api/v1/jobs/{jobId}/report/preview`, `POST /api/v1/jobs/{jobId}/reviews`, `POST /api/v1/jobs/{jobId}/billing-events`, `POST /api/v1/jobs/{jobId}/reports`, `GET /api/v1/jobs/{jobId}/reports/{reportId}/file`.

### C30 — Job activity   (job scope `/jobs/:jobId/activity`; company scope `/activity`)
- **Sources**: `screens/C30.html`; `C30_Job_activity.jpg`. Related UI folder: none (job "Audit" tab is UI-JW-09).
- **Purpose / users**: immutable event history: original records, corrections, signatures, payments, exports. `activity.view`; export `activity.export`.
- **Layout**
  - Sidebar active "Activity"; no job tabs (as v3).
  - PageHeading h1 "Job activity" (company scope: "Activity"); p "{jobNumber} / Original records, corrections and export history" (company scope: "Original records, corrections and export history across all jobs"). Header btn `download` "Export CSV".
  - Toolbar: search slot `search` "Search by job, person or action"; filters "Event type", "Date", "Team" (`chevron-down`).
  - Panel h2 "Event history". Table "Time • {D MMM}" | "Actor" | "Event" | "Subject" | "Result". Rows clickable.
  - Footer "Showing 1–{n} of {total} events" + btn "Previous" / "Next".
- **Data** (sample rows, newest first, all 17 Dec): 14:13 Nina Patel "Generated report" "Pack v2" g "Exported"; 14:12 "Payment service" "Verified payment" "TX-3519" g "Paid"; 14:05 Nina Patel "Approved resubmission" "AUD-79" g "Closed"; 13:49 Amelia Park "Customer signed" "Declaration v2" g "Signed"; 12:18 Leo Chen "Synced original evidence" "Attempt 02" b `circle-dot` "6 of 6"; 11:14 Nina Patel "Requested correction" "Attempt 01" r `alert-circle` "5 of 6"; 10:42 Leo Chen "Captured battery label" "Module 05" g "Synced"; 08:36 Leo Chen "Checked in at site" "18 Linden Road" g "Started". Fields: `occurredAt` (site TZ), `actorLabel` (user name, "Payment service", "Reconciliation", customer name), `eventLabel`, `subjectLabel`, `resultLabel` + `resultTone`. Header shows "Time • 17 Dec" when the Date filter is a single day; otherwise header "Time" and cells "17 Dec • 14:13". Company scope adds a "Job" column after Time.
- **Inputs**: search (job number, person, action; debounce 300 ms); Event type multi-select groups: "Field capture", "Corrections", "Reviews and approvals", "Signatures", "Documents", "Estimates", "Billing", "Exports", "Assignments", "Access"; Date (single day or range; default all dates for job scope, today for company scope); Team (team members + system actors). Deep-link filters: `assetId`, `issueId`, `attemptId`, `taskId`, `eventType`.
- **Actions**: row → subject target: report → `/jobs/:jobId/report/packs/:reportId` (C48); payment → `/billing/payments/:paymentId` (C23); issue closed / attempt synced → `/jobs/:jobId/audit/:issueId/review` (C44); signature → `/jobs/:jobId/signatures`; correction requested → `/jobs/:jobId/audit/:issueId` (C40; v3 href C15); evidence → `/jobs/:jobId/photos/:assetId`; check-in → `/jobs/:jobId`. "Export CSV" → `GET /api/v1/activity/export?{same filters}` → CSV download (≤ 10,000 rows synchronous; larger → 202 + notification with signed link). Columns: occurred_at_local, timezone, occurred_at_utc, job_number, actor, event, subject, result, correlation_id. No customer contact details or secrets. Export itself is logged.
- **States**: empty "No activity matches these filters." + "Clear filters"; loading; error; events the user may not open render without row link.
- **Rules**: BRD p5 (log before/after for non-secret changes, actor, reason, time, correlation ID), p10 (record who changed each state), p14 (immutable history), T11 (prior pack remains traceable).
- **API**: `GET /api/v1/activity?jobId=&assetId=&issueId=&attemptId=&taskId=&eventType=&from=&to=&actorId=&q=&cursor=`, `GET /api/v1/activity/export`.

### C18 — Review queue   (`/review-queue`, query `?q=&reviewerId=&state=&installedFrom=&installedTo=&jobId=&item=`)
- **Sources**: `screens/C18.html`; `C18_Review_queue.jpg`. Related UI folder: `01-Company-Admin/06-Evidence-Review.jpg` (separate page UI-CA-06).
- **Purpose / users**: company-wide decision queue — returned items, resubmissions, document reviews, GPS flags, expired links and jobs ready for approval. Reviewers with `corrections.decide` or `jobs.approve`; read with `jobs.view`.
- **Layout**
  - Sidebar active "Review queue". PageHeading h1 "Review queue"; p "Resolve returned items and check job readiness before approval." Header btn `history` "Activity log".
  - Toolbar: search slot "Search job, customer or reviewer"; filters "All reviewers", "All states", "Installation date".
  - Grid `1.1fr 1fr`.
  - Left Panel h2 "Awaiting decision": items (mark coloured by state + type icon; b "{jobNumber} • {suburb}"; small subject; right pill).
  - Right Panel h2 "{jobNumber} • Final checks" + pill (y `clock-3` "1 open item"). Keys "Installer"; "PV / inverter / battery"; "Signatures"; "Certificates"; "Product verification"; "Installation verification". Alert (type-driven). Primary CTA.
- **Data** (sample items): "SL-1048 • Brighton" / "Module 06 received" mark b `battery` pill b `circle-dot` "Resubmitted"; "SL-1046 • Kew" / "Safety certificate" mark y `file-text` pill y `clock-3` "Pending"; "SL-1041 • Richmond" / "GPS accuracy" mark r `map-pin` pill r `alert-circle` "Flagged"; "SL-1038 • Hawthorn" / "Link expired" mark r `signature` pill r "Expired"; "SL-1033 • Elwood" / "All items verified" mark g `check` pill g `circle-check` "Ready". Final checks (SL-1048): Installer "Leo Chen"; "22 / 1 / 6" (PV only: label "PV / inverter", "22 / 1"); Signatures "4 of 4"; Certificates "Reviewed"; Product verification "Passed"; Installation verification "Awaiting decision". Pill "{n} open item(s)" (y) / g "Ready" / r "Blocked".
  - Item types: `resubmission` (b, "Resubmitted"), `document_review` (y, "Pending"), `location_flag` (r, "Flagged"), `duplicate_serial` (r, "Flagged"), `signature_expired` (r, "Expired"), `signature_declined` (r, "Change requested"), `compliance_hold` (r, "On hold"), `field_submitted` (b, "Submitted"), `ready_for_approval` (g, "Ready"). Sorted: blocking (r) first, then oldest waiting.
- **Actions**
  - Item click selects it (row highlight `#eff9f6`, URL `?item=`) and loads its Final checks; Enter or double-click opens its target directly. Default selection: `?jobId` match, else first item.
  - CTA by type (opens the v3 href target): resubmission → `arrow-right` "Review submission" → `/jobs/:jobId/audit/:issueId/review` (C44); document → "Review document" → `/jobs/:jobId/documents?highlight={documentId}` (C17); location/duplicate flag → "Review evidence" → `/jobs/:jobId/photos/:assetId` (C14); signature expired/declined → "Open signatures" → `/jobs/:jobId/signatures` (C16); compliance hold → "Review hold" → `/jobs/:jobId/audit/:issueId`; ready → "Open report" → `/jobs/:jobId/report` (C19).
  - Alert copy by type: resubmission y "Review the correction" "Compare the new serial with the {ordinal} module label before approving."; document y "Review the certificate" "Confirm the COES against the installation details."; location r "Location flagged" "Accuracy ±{n} m exceeds the {limit} m limit." (or "Captured {n} m from the site, outside {radius} m."); expired r "Signing link expired" "Send a new single-use link to the customer."; ready g "Ready for approval" "All items are verified."
  - Filters "All reviewers" (assigned reviewer = issue creator or designated reviewer), "All states" (types above), "Installation date" (range) — use the shared filter popover (C33 pattern). "Activity log" → `/activity`.
- **States**: empty "Nothing is waiting for a decision." + small "Returned items, resubmissions and ready jobs appear here."; filters with no results; loading; error. Selection clears when filters change (BRD p12).
- **Rules**: BRD p10 (keep unresolved alerts visible in the review queue; gates before approval), p4 (reviewers have no pricing rights; independent review for own work), p12.
- **API**: `GET /api/v1/review-queue?q=&reviewerId=&state=&installedFrom=&installedTo=&cursor=`, `GET /api/v1/jobs/{jobId}/readiness`.

---

## 3. UI-folder company pages (no v3 equivalent — build in v3 style)

Common to UI-CA-06…09: the UI folder shows the same job table on every page (breadcrumb "Company workspace / {Page}", h1 "{Page}", p "Open an installation to review its records.", columns "JOB ID", "CUSTOMER / SITE", "TYPE", "PV CAPACITY", "EST. STCS", "STATUS", button "View →"; sample rows STC-1048 Alex Morgan Doncaster VIC PVB 11 kW 219 "Review"; STC-1047 Jamie Taylor Geelong VIC PV 6.6 kW 38 "Approved"; STC-1046 Casey Lee Ballarat VIC PVB 9.9 kW 164 "Audit"; STC-1045 Jordan Smith Berwick VIC PV 5.5 kW 32 "In progress"; STC-1044 Sam Wilson Bendigo VIC PV 8.8 kW 51 "Assigned"). Its shell differs from v3 (logo subtitle "COMPLIANCE CLOUD", "Company" switcher dropdown, header "Notifications" button with "NK Demo Admin", footer "DEMO ENVIRONMENT · AU", pill-button tabs, uppercase column headers). Build with the v3 shell, sentence-case labels, `SL-` job numbers and v3 status pills; give each page content specific to its module, reusing v3 patterns (PageHeading, `.tabs` with counts as in C02, search slot + `.filter` buttons, `.smalltable`, pills, footer pagination as in C02). A company switcher is not built (one tenant per session; BRD p4, p15).

### UI-CA-06 — Evidence review   (`/evidence`)
- **Sources**: `Solara_Admin_UI_JPEG/01-Company-Admin/06-Evidence-Review.jpg` (no v3 HTML). Patterns from C02, C12, C18.
- **Purpose / users**: list of jobs whose field evidence needs office checks; entry to the job Requirements tab. `evidence.view` (scope all or assigned).
- **Layout**: PageHeading h1 "Evidence review"; p "Open an installation to review its photos, serials and location records." Header btn `clipboard-check` "Review queue". Tabs with counts: "Needs review {n}" | "Flagged {n}" | "Missing evidence {n}" | "Complete {n}" | "All jobs {n}". Toolbar: search slot "Job ID, reference, customer or site"; filters "All job types", "Installer", "Installation date". Panel → `.smalltable` columns "Job / reference" | "Customer & site" | "Type" | "PV capacity" | "Est. STCs" | "Evidence" | "Flags" | "Status" | (action). Footer "Showing 1–{n} of {total} jobs" + "Previous" / "Next".
- **Data per row**: `jobNumber` + small `companyReference`; `customer.displayName` + small short address ("18 Linden Rd, Brighton"); type "PVB"/"PV"; `solarKwDc` "11 kW"; `estimate.totalQuantity` (or pill n `minus` "Unavailable"); evidence "{completedGroups} of {totalGroups}" + mini Progress (80 px); flags pill — r `alert-circle` "{n} missing" / r "{n} flagged" / y `clock-3` "{n} pending" / n `minus` "None"; job status pill (§1.2); btn `arrow-right` "View".
- **Tab definitions**: Needs review = ≥1 synced asset/serial pending review or a resubmitted issue; Flagged = ≥1 asset outside radius, low accuracy, no fix, duplicate serial or restricted review; Missing evidence = ≥1 group incomplete past its due/stage; Complete = all groups complete and no flags; All jobs = every non-draft job.
- **Actions**: row or "View" → `/jobs/:jobId/requirements` (Flagged tab → `/jobs/:jobId/photos?status=flagged`). Filters/tab/page in URL; restored on Back.
- **States**: per-tab empty copy ("No jobs need evidence review.", "No flagged evidence.", "No missing evidence.", "No complete jobs yet."); loading rows; error alert r.
- **Rules**: BRD p9–10, p12 (keep filters on return), p15 (tenant-scoped counts).
- **API**: `GET /api/v1/evidence-review?tab=&q=&jobType=&installerId=&installedFrom=&installedTo=&page=&pageSize=`.

### UI-CA-07 — Signatures   (`/signatures`)
- **Sources**: `Solara_Admin_UI_JPEG/01-Company-Admin/07-Signatures.jpg`. Patterns from C02, C16.
- **Purpose / users**: track declarations and customer links across jobs; chase expiring links. `signatures.view`; resend `signatures.request`.
- **Layout**: h1 "Signatures"; p "Track declarations and customer signing links across jobs." Tabs: "Awaiting signature {n}" | "Links expiring {n}" | "Expired or declined {n}" | "Complete {n}" | "All jobs {n}". Toolbar: search "Job ID, customer or signer"; filters "All roles", "Channel", "Installation date". `.smalltable` columns "Job / reference" | "Customer & site" | "Installer" | "Designer" | "Electrician" | "Customer" | "Link expires" | (action).
- **Data**: each role cell = pill per C16 status map (g "Signed", y "Awaiting", r "Expired", r "Change requested", r "Re-sign", n "Not requested", n "Not required") — with tooltip "{signer name} • {time}"; "Link expires" `customerRequest.linkExpiresAt` "18 Dec • 13:40" (`.red` when < 2 h) or "—". "Links expiring" = active customer link expiring within 24 h.
- **Actions**: row → `/jobs/:jobId/signatures` (C16); row action link `send` "Resend link" (customer expired/declined/expiring; `signatures.request`) → `/jobs/:jobId/signatures/customer/send` (C43).
- **States**: empty per tab ("No signatures are waiting." …); loading; error.
- **Rules**: BRD p10 (signature order, expiry notifications, token invalidation), T08.
- **API**: `GET /api/v1/signatures?tab=&q=&role=&channel=&installedFrom=&installedTo=&page=`.

### UI-CA-08 — Documents   (`/documents`)
- **Sources**: `Solara_Admin_UI_JPEG/01-Company-Admin/08-Documents.jpg`. Patterns from C17.
- **Purpose / users**: review external certificates, STC forms and supporting files across jobs; find jobs missing required documents. `documents.view`; review `documents.review`.
- **Layout**: h1 "Documents"; p "Review external certificates, STC forms and supporting files across jobs." Tabs: "All files {n}" | "CES form {n}" | "STC form {n}" | "Other {n}" | "Missing {n}". Toolbar: search "File name, job or certificate reference"; filters "All review states", "Uploaded by", "Created". Table (files tabs): "Document" | "Job / site" | "Group" | "Uploaded by" | "Created" | "Default" | "Review". Table (Missing tab): "Job / reference" | "Customer & site" | "Missing document" | "Required for" | "Status" | (action).
- **Data**: as C17 rows plus `jobNumber` + small suburb. Superseded versions hidden unless "All review states" includes Superseded. Missing tab = jobs where DOC-01/DOC-02 is applicable and no reviewed default exists: "Missing document" "CES form", "Required for" "Approval", pill r `alert-circle` "Missing" or y "Pending review".
- **Actions**: file row → `/jobs/:jobId/documents/:documentId` (C34); Missing row action btn `upload` "Upload" (`documents.upload`) → `/jobs/:jobId/documents/new?group=coes`.
- **States**: empty ("No documents uploaded yet.", "No missing documents."); loading; error.
- **Rules**: BRD p10 (document record fields; issue no statutory certificate), DOC-01/DOC-02.
- **API**: `GET /api/v1/documents?group=&reviewStatus=&uploadedBy=&from=&to=&q=&missing=&page=`.

### UI-CA-09 — Audit issues   (`/audit-issues`)
- **Sources**: `Solara_Admin_UI_JPEG/01-Company-Admin/09-Audit-Issues.jpg` (shows one job, STC-1046 Casey Lee, status "Audit"). Patterns from C40, C02.
- **Purpose / users**: every correction issue and compliance hold across jobs, with owner and deadline. `evidence.view`; actions per C40/C44.
- **Layout**: h1 "Audit issues"; p "Track returned items, compliance holds and corrections across jobs." Header btn `clipboard-check` "Review queue". Tabs: "Open {n}" | "Resubmitted {n}" | "Compliance hold {n}" | "Overdue {n}" | "Closed {n}". Toolbar: search "Issue, job, task or assignee"; filters "All reasons", "Assignee", "Due date". `.smalltable`: "Issue" | "Job / site" | "Task" | "Reason" | "Assigned to" | "Due" | "Status".
- **Data** (sample from v3): "AUD-79" small "17 Dec • 11:14" | "SL-1048" small "Brighton" | "Battery serials" small "Storage" | "Missing serial" | "Leo Chen" | "17 Dec • 14:30" (`.red` + "Overdue" when past) | status pill (`waiting_for_assignee` y `clock-3` "Waiting for assignee"; `resubmitted` b `circle-dot` "Resubmitted"; `compliance_hold` r `alert-circle` "Compliance hold"; `closed` g `circle-check` "Closed"; `cancelled` n `minus` "Cancelled"). Overdue = open and `dueAt` < now.
- **Actions**: row → `/jobs/:jobId/audit/:issueId` (C40); resubmitted rows → `/jobs/:jobId/audit/:issueId/review` (C44).
- **States**: empty ("No open issues." …); loading; error.
- **Rules**: BRD p9 (return/resubmit/missing historic proof), p10, T07.
- **API**: `GET /api/v1/issues?tab=&q=&reasonCode=&assigneeId=&dueFrom=&dueTo=&page=`.

### UI-CA-10 — STC calculator   (`/calculator`)
- **Sources**: `Solara_Admin_UI_JPEG/01-Company-Admin/10-STC-Calculator.jpg`. Patterns from C20 (dark fee panel), S07 (rule labels), C22/S06 (`.tile` selector).
- **UI-folder visible content**: h1 "STC Calculator"; p "Illustrative certificate value and separate platform fees."; info banner "Enter externally verified certificate quantities. This is not an official STC eligibility calculator or payment service."; panel "Estimate inputs" fields "PV certificates" 65, "Battery certificates" 154, "External value per STC (AUD)" 37, "Platform fee per STC (AUD)" 0.4; panel "Indicative estimate" "219 STCs", "External certificate value" "A$8103.00", "Platform fee" "A$87.60". Differences adopted: fee per STC becomes read-only from the company's plan (companies cannot change prices — BRD p4); money uses thousands separators ("A$8,103.00"); rule-based mode added so quantities come from published rule versions (BRD p11).
- **Purpose / users**: standalone what-if estimate for sales/office staff; never attached to a job, never billed. `calculator.use`.
- **Layout**: h1 "STC calculator"; p "Illustrative certificate value and separate platform fees." Alert b `info` b "Indicative only" + "This is not an official STC eligibility calculator or payment service. Quantities come from published rule versions or externally verified figures." Grid `1.4fr 1fr`. Left Panel h2 "Estimate inputs": two `.tile` options — `sun` "From system details" small "Uses the published PV and battery rules"; `list-ordered` "Verified quantities" small "Enter externally verified certificate counts". Field grid (per mode, below). Footer primary btn `calculator` "Calculate". Right stack: Panel dark eyebrow "Indicative estimate": `.big` "219 STCs"; keys "Solar PV" "65", "Battery" "154", "External certificate value" "A$8,103.00". Panel h2 "Platform service fee": keys "Billable units" "219", "{planName} plan" "40¢ per STC"; `.big` "A$87.60"; small "Before any separate tax. Charged only at a job's first approved export." Panel h2 "Rule basis": keys "PV rule" "PV • v6", "Battery rule" "Battery • v4" (or "Not applied").
- **Inputs**
  - From system details: "Installation date" (DD/MM/YYYY, required); "Postcode" (4 digits, required); "Job type" (select "PV" / "PV + battery"); "PV capacity (kW DC)" (decimal > 0, ≤ 3 dp; or pick panel model + quantity from the read-only catalogue — proposal); "Deeming period" (select; options from the PV rule version valid on the date); "Battery usable capacity (kWh)" (PVB only, > 0); further fields rendered from the rule version's published input schema (S07 "valid inputs"). Server validates every input against the rule.
  - Verified quantities: "PV certificates" (integer ≥ 0, required); "Battery certificates" (integer ≥ 0; required when job type PVB).
  - Both: "External value per STC (AUD)" (optional decimal ≥ 0, 2 dp). Platform fee per STC: read-only display.
- **Actions**: "Calculate" → `POST /api/v1/calculator/estimates {mode, inputs, referenceRateCents?}` → `{pvQuantity, batteryQuantity, totalQuantity, ruleVersions[], externalValueCents, fee:{billableUnits, pvRateCents, batteryRateCents, amountCents, planName, rateVersionId}, status, reasons[]}`; result stored as `calculator_run` (traceability) and shown. Page load → `GET /api/v1/calculator/context` (plan name, rates, active rule labels, deeming options).
- **States**: before calculating → right panels show "—" and small "Enter inputs to see an estimate."; no verified rule for the date/region (rules mode) → alert r `alert-triangle` "Estimate unavailable" "No verified rule covers {date} in {postcode}." and quantities "Estimate unavailable" (never 0); plan has no published rate → fee panel "Fee unavailable" + small "Your plan has no published rate."; 422 inline; loading spinner in button.
- **Rules**: BRD p11 (three separate figures; never hardcode or silently use zero; validate against CER references), p5 (rates and rules owned by Super Admin), p2 (no trading/registry submission).
- **API**: `GET /api/v1/calculator/context`, `POST /api/v1/calculator/estimates`.

---

## 4. UI-folder job-workflow screens → v3 implementation

All nine share the UI-folder shell (see §3) with title "STC-1048 · Alex Morgan", subtitle "Doncaster, VIC", a "← All jobs" button and pill-button tabs "Overview", "Installation Team", "Equipment", "Requirements", "Photos & Serials", "Signatures", "Documents", "Audit", "Report". v3 keeps the same nine tabs with underline style and shorter labels ("Team", "Photos & serials"); "← All jobs" is provided by the breadcrumb plus restored list filters (BRD p12). Sample identities (STC-1048, Alex Morgan, Doncaster, date "2026-12-16") are superseded by v3 seed data and DD/MM/YYYY / "17 Dec 2026" formats.

### UI-JW-02 — Overview → C09   (`/jobs/:jobId`)
- **Source**: `03-Job-Workflow/02-Overview.jpg`.
- **Visible**: four KPI cards — "PV capacity" "11 kW" small "System rating"; "Estimated STCs" "219" small "Unverified estimate"; "Evidence checked" "0/10" small "Demo checklist"; "Status" pill "Review" small "Job workflow". Panel "Customer & property" keys "Customer" "Alex Morgan", "Address" "Doncaster, VIC", "Email" "Not recorded", "NMI" "Not recorded", "Date" "2026-12-16", "Type" "PVB". Panel "Next action": "Review equipment and complete evidence checklist." + btn "Open requirements →".
- **Adopt**: "NMI" key row; "Not recorded" empty value; "Next action" intent is covered by the C09 dark "Field requirements" panel + blocker alert. **Reject**: KPI-card layout (same data already in C09 panels), ISO date, "Demo checklist".

### UI-JW-03 — Installation Team → C10   (`/jobs/:jobId/team`; edit via C07 `/jobs/:jobId/edit/team`)
- **Source**: `03-Job-Workflow/03-Installation-Team.jpg`.
- **Visible**: panel "Assigned professionals" with free-text inputs "Installer" ("Taylor Green"), "Designer" (empty), "Electrician" (empty) and primary "Save team".
- **Adopt**: none beyond C10's "Reassign tasks". **Reject**: inline free-text team entry — people must be selected from validated members with role, credential, expiry and schedule checks, and technicians/due times are required (BRD p7, T04).

### UI-JW-04 — Equipment → C11   (`/jobs/:jobId/equipment`)
- **Source**: `03-Job-Workflow/04-Equipment.jpg`.
- **Visible**: panel "System equipment"; columns "EQUIPMENT", "QUANTITY / CAPACITY", "VERIFICATION"; rows "Solar panels" "22" y "Pending"; "Inverter" "Model to confirm" y "Pending"; "Battery" "Not recorded" y "Pending".
- **Adopt**: per-line verification state (pill in the Model cell when not verified) and placeholders "Model to confirm" / "Not recorded" for incomplete draft lines. **Reject**: generic category names instead of exact model snapshots.

### UI-JW-05 — Requirements → C12   (`/jobs/:jobId/requirements`)
- **Source**: `03-Job-Workflow/05-Requirements.jpg`.
- **Visible**: banner "Demo review controls only. No actual photo capture, GPS verification or serial validation."; panel "Evidence checklist" with a checkbox and r "Missing" pill per item: "Start selfie with letterbox", "Property front view", "Existing switchboard", "Panel serial records", "Installed panel photos", "Inverter label and serial", "Mid-installation selfie", "End selfie with powered inverter", "Battery label and serial", "Installed battery photos"; panel "Evidence preview" placeholder "No actual evidence uploaded", copy "Capture coordinates, accuracy, timestamp and distance will appear here when connected to the mobile API.", btn "Request correction".
- **Adopt**: empty-state copy (adapted in C12/C13); "Request correction" (C12 primary). **Reject**: manual checkboxes (completion derives from synced evidence; staff cannot waive requirements — BRD p6); demo banner; "End selfie with powered inverter" (conflicts with BRD p8 "Do not instruct anyone to energise equipment for a photograph" — use template label "Completion evidence"/"Completion • system"). Item labels come from the published template.

### UI-JW-06 — Photos & Serials → C13 (+ viewers C14, C39, C41, C42)   (`/jobs/:jobId/photos`; viewer `/jobs/:jobId/photos/:assetId`)
- **Source**: `03-Job-Workflow/06-Photos-Serials.jpg` — identical content to UI-JW-05 (checklist + empty preview).
- **Adopt**: empty state only. v3 gallery, serial register and attendance sections are the build target.

### UI-JW-07 — Signatures → C16 (+ C43)   (`/jobs/:jobId/signatures`; `/jobs/:jobId/signatures/customer/send`)
- **Source**: `03-Job-Workflow/07-Signatures.jpg`.
- **Visible**: banner "Signature requests are simulated; no email or SMS is sent."; four cards "Installer", "Designer", "Electrician", "Customer", each y "Pending", "Signature not collected", btn "Request signature".
- **Adopt**: "Request signature" on cards in `not_requested` state (C16). **Reject**: demo banner; customer request before professional signatures (BRD p10).

### UI-JW-08 — Documents → C17 (+ C34)   (`/jobs/:jobId/documents`; `/jobs/:jobId/documents/:documentId`)
- **Source**: `03-Job-Workflow/08-Documents.jpg`.
- **Visible**: panel "Certificate of Electrical Safety", note "Local file name preview only; document is not uploaded.", native file input "Choose File" / "No file chosen".
- **Adopt**: none (v3 drop zone, versioned list and C34 review form). Uploads are real (signed S3 upload, scan, hash).

### UI-JW-09 — Audit → C15 (+ C40, C44, C45)   (`/jobs/:jobId/audit`; `/jobs/:jobId/audit/:issueId`)
- **Source**: `03-Job-Workflow/09-Audit.jpg`.
- **Visible**: panel "Audit correction", textarea placeholder "Describe missing evidence or discrepancy", primary "Flag for correction".
- **Adopt**: free text = C15 "Instructions"; tab landing lists the job's issues (C15 proposed "Issues" panel). **Reject**: correction without requirement, attempt, reason, owner and deadline (BRD p9).

### UI-JW-10 — Report → C19   (`/jobs/:jobId/report`)
- **Source**: `03-Job-Workflow/10-Report.jpg`.
- **Visible**: panel "Draft evidence report", copy "Final approval and regulator-ready export require verified evidence and backend validation.", btn "Print draft workspace".
- **Adopt**: draft state with watermarked preview (sheet click / `GET …/report/preview`). **Reject**: "regulator-ready" wording (no government submission — BRD p2) and printing the workspace instead of the generated pack.

---

## Entities and fields referenced

All tenant tables carry `tenant_id uuid` (RLS second layer), `created_at timestamptz`, and where editable `version int` (optimistic lock). Instants are UTC `timestamptz`; date-only fields are `date`; money is integer cents; published rules, evidence and financial history are immutable (new rows, never updates).

- **job**: `id uuid`; `job_number text` (unique per tenant, "SL-1048", issued once); `name text`; `company_reference text`; `job_type enum(pv, pvb)`; `status enum(draft, assigned, in_progress, in_review, correction_needed, on_hold, approved, exported, cancelled)`; `installation_date date`; `customer_id`; `site_id`; `grid_connection enum(grid_no_storage, grid_with_storage, stand_alone)`; `nmi text?`; `meter_number text?`; `grid_application_ref text?`; `template_version_id` (published checklist version, fixed for the job); `revision int` (material version → "v2"); `site_timezone text` (IANA); `lead_installer_user_id?`; `approved_revision int?`; `approved_by?`; `approved_at?`.
- **customer** (owned by customer group): `display_name`, `first_name`, `type enum(individual, organisation)`, `mobile`, `phone`, `email`, `missing_contact_reason text?`.
- **site**: `street_number`, `street_name`, `street_type`, `unit_type?`, `unit_number?`, `suburb`, `state enum(ACT, NSW, NT, QLD, SA, TAS, VIC, WA)`, `postcode char(4)`, `formatted_address`, `current_pin_version_id`.
- **site_pin_version**: `site_id`, `version int`, `lat numeric(9,6)`, `lng numeric(9,6)`, `source enum(geocoded, manual, adjusted)`, `confirmed_by`, `confirmed_at`.
- **job_equipment_line** (dated snapshot): `job_id`, `line_no`, `category enum(panel, inverter, battery)`, `catalogue_product_id`, `listing_version_id`, `snapshot jsonb {manufacturer, brand, series, model, variant, listingId, approvedOn, expiresOn, panelW, nominalAcKw, mpptCount, nominalKwh, usableKwh, serialUnit enum(panel, inverter, module, system), catalogueVersion}`, `quantity int > 0`, `snapshot_taken_at`, `verification_status enum(verified, pending_verification, expired_at_installation, stale_snapshot, retired)`, `verified_at?`.
- **job_assignment**: `job_id`, `user_id`, `job_role enum(installer, technician, designer, electrician)`, `is_lead bool`, `assignment_summary text`, `due_at timestamptz`, `status enum(active, reassigned, removed)`, `credential_status enum(verified, active, expiring, expired, unverified, not_required)`, `checked_at`, `notified_at?`.
- **member_credential** (team group): `membership_id`, `credential_type enum(installer_accreditation, designer_accreditation, electrical_licence, other)`, `issuer`, `number`, `scope`, `valid_until date`, `verification_status enum(pending, verified, rejected, expired)`, `evidence_document_id?`, `verified_by?`, `verified_at?`.
- **job_task**: `job_id`, `task_definition_version_id`, `code` ("BAT-03"), `label`, `viewer_title`, `gallery_caption`, `checklist_group_label`, `display_order int`, `stage enum(arrival, baseline, equipment, installation, storage, completion, field_handoff, signatures, documents, office_review, export)`, `evidence_type enum(location_check, selfie, photo, label_photo, serial_scan, document, signature, review)`, `section enum(equipment, attendance, none)`, `required_quantity int`, `equipment_line_id?`, `assignee_user_id`, `due_at`, `applicability enum(required, not_required)`, `not_required_reason?`, `field_status enum(locked, not_started, in_progress, complete, returned, on_hold, not_required)`, `received_count int`, `accepted_count int`, `current_attempt_no int`, `time_sensitive bool`, `stage_passed_at?`.
- **task_attempt**: `job_task_id`, `attempt_no int` (1 = original), `kind enum(original, resubmission)`, `submitted_by`, `submitted_at`, `server_received_at`, `status enum(in_progress, submitted, accepted, returned, superseded)`, `assignee_note?`, `responds_to_issue_id?`.
- **evidence_asset**: `evidence_ref` ("IMG-1048-06"), `job_id`, `job_task_id`, `attempt_id`, `slot_no int?`, `caption`, `captured_by_user_id`, `device_ref`, `capture_method enum(in_app_camera, barcode_frame, authorised_recovery)`, `original_object_key`, `original_sha256 char(64)`, `preview_object_key`, `mime_type`, `size_bytes bigint`, `device_captured_at timestamp` + `device_utc_offset_min int`, `captured_at_utc timestamptz`, `server_received_at timestamptz`, `lat numeric(9,6)?`, `lng numeric(9,6)?`, `accuracy_m numeric(7,2)?`, `fix_age_s int?`, `site_pin_version_id`, `distance_device_m numeric(12,3)?`, `distance_server_m numeric(12,3)?`, `radius_policy_m int`, `accuracy_limit_m int`, `location_status enum(inside_radius, outside_radius, low_accuracy, no_fix, stale_fix, anomaly)`, `clock_drift_s int?`, `connectivity_at_capture enum(online, offline)`, `integrity_status enum(verified, mismatch)`, `review_status enum(pending, accepted, flagged, rejected, superseded)`, `restricted_review bool`, `restricted_reason?`, `reviewed_by?`, `reviewed_at?`, `review_note?`.
- **serial_record**: `job_id`, `job_task_id`, `equipment_line_id`, `slot_no int`, `serial_value text` (leading zeros kept), `capture_mode enum(barcode, qr, manual_correction)`, `manual_reason?`, `source_asset_id` (label image), `attempt_id`, `duplicate_check enum(clear, duplicate_in_job, duplicate_in_company, possible_duplicate_external)`, `status enum(pending, accepted, rejected, superseded)`, `accepted_by?`, `accepted_at?`. Unique active slot per (job, line, slot_no).
- **review_issue**: `issue_number` ("AUD-79", per-tenant sequence), `job_id`, `kind enum(correction, compliance_hold)`, `job_task_id`, `target_attempt_id`, `asset_id?`, `slot_nos int[]`, `reason_code enum(missing_serial, invalid_serial, duplicate_serial, unreadable_label, wrong_equipment, outside_radius, low_gps_accuracy, missing_photo, document_incorrect, original_unavailable, original_pending_upload, other)`, `instructions text`, `details text?`, `assignee_user_id`, `due_at`, `notify_channels text[] (in_app, email, sms)`, `status enum(draft, waiting_for_assignee, resubmitted, closed, compliance_hold, cancelled)`, `round int`, `created_by`, `sent_at?`, `resubmitted_attempt_id?`, `closed_by?`, `closed_at?`, `resolution enum(accepted, cancelled, escalated)?`, `cancel_reason?`.
- **review_decision**: `job_id`, `target_type enum(asset, serial, attempt, issue, document, job)`, `target_id`, `decision enum(accept, flag, return, report_mismatch, accept_resubmission, approve, escalate, cancel)`, `reason_code?`, `note?`, `reviewer_user_id`, `job_revision int`, `decided_at`.
- **job_readiness** (computed): `productVerification enum(passed, pending, failed)`, `installationVerification enum(passed, awaiting_decision, open_issues)`, `serialCounts {pv, inverter, battery: {accepted, received, required}}`, `gpsExceptions int`, `signatures {signed, required}`, `certificates enum(reviewed, pending, missing, not_required)`, `holds int`, `otherIssues int`, `estimateStatus enum(current, invalidated, unavailable)`, `openItemCount int`, `overall enum(ready, blocked)`.
- **declaration_document**: `job_id`, `role`, `version int` (= job revision → "Declaration v2"), `wording_version_id`, `consent_version`, `content_sha256`, `object_key`, `generated_at`, `status enum(current, superseded)`.
- **signature_request**: `job_id`, `role enum(installer, designer, electrician, customer)`, `signer_user_id?`, `signer_customer_id?`, `signer_name`, `declaration_document_id`, `channel enum(in_app, in_person, email, sms, email_and_sms)`, `status enum(not_requested, awaiting, signed, declined, expired, invalidated, cancelled, not_required)`, `requested_by`, `requested_at`, `link_expires_at?`, `signed_at?`, `signature_object_key?`, `consent_version?`, `document_sha256?`, `decline_reason?`, `exception_approval_id?`.
- **signing_token**: `signature_request_id`, `token_hash`, `mode enum(remote, handover, preview)`, `recipient_name`, `recipient_email?`, `recipient_mobile?`, `valid_for_hours int`, `expires_at`, `sent_at`, `used_at?`, `revoked_at?`, `revoked_reason enum(resend, used, material_change, manual)?`.
- **job_document**: `job_id`, `series_id`, `group enum(coes, stc_form, other)`, `file_name`, `version int`, `size_bytes`, `mime_type`, `object_key`, `sha256`, `scan_status enum(pending, passed, failed)`, `uploaded_by`, `is_default bool` (one default per job+group), `certificate_reference?`, `issue_date date?`, `submitted_by_user_id?`, `submitted_by_external?`, `review_status enum(pending, reviewed, returned, superseded)`, `review_outcome enum(accepted, returned)?`, `return_reason?`, `reviewed_by?`, `reviewed_at?`, `supersedes_document_id?`.
- **stc_estimate_snapshot**: `job_id`, `snapshot_no int` ("Snapshot v2"), `status enum(current, superseded, invalidated, unavailable)`, `basis enum(verified_rule, example_only, manual_reconciliation)`, `total_quantity int?`, `reference_rate_cents int?`, `reference_source text?`, `installation_price_incl_gst_cents bigint?`, `inputs jsonb`, `calculated_by`, `calculated_at`, `invalidated_at?`, `invalidated_reason?`, `previous_snapshot_id?`, `second_reviewer_id?`.
- **stc_estimate_component**: `snapshot_id`, `component enum(pv, battery)`, `quantity int?`, `rule_version_id`, `rule_label` ("PV • v6"), `inputs jsonb`, `rounding jsonb`, `status enum(ok, unavailable)`, `unavailable_reason?`.
- **billing_event / fee_quote** (billing group; read here): `job_id`, `job_revision`, `status enum(quoted, reserved, pending, paid, failed, cancelled, refunded)`, `quote_number` ("Q-1842"), `billable_units`, `pv_units`, `battery_units`, `pv_rate_cents`, `battery_rate_cents`, `included_units_applied`, `credits_applied`, `amount_cents`, `rate_version_id`, `plan_name`, `expires_at`, `payment_id?`.
- **evidence_pack**: `job_id`, `revision int` ("v2"), `status enum(preview, generating, generated, failed, superseded)`, `billing_event_id?`, `generated_by`, `generated_at`, `object_key`, `sha256`, `watermark bool`, `rule_version_ids uuid[]`, `estimate_snapshot_id`, `superseded_at?`, `download_count int`.
- **activity_event**: `job_id?`, `occurred_at`, `actor_type enum(user, system, customer, payment_service, reconciliation)`, `actor_user_id?`, `actor_label`, `event_type text`, `event_label`, `subject_type`, `subject_id`, `subject_label`, `result_label`, `result_tone enum(g, r, y, b, n)`, `reason?`, `before jsonb?`, `after jsonb?`, `correlation_id`.
- **file_access_log**: `object_type enum(evidence_original, evidence_preview, document, pack, declaration, activity_export)`, `object_id`, `user_id`, `purpose`, `accessed_at`, `ip_hash`.
- **notification** (shared): `recipient`, `channel enum(in_app, email, sms, push)`, `template_key`, `status enum(queued, sent, delivered, failed)`, `attempts`, `related_type`, `related_id`.
- **calculator_run**: `user_id`, `mode enum(rules, quantities)`, `inputs jsonb`, `pv_quantity?`, `battery_quantity?`, `total_quantity?`, `reference_rate_cents?`, `external_value_cents?`, `rate_version_id`, `fee_cents?`, `rule_version_ids uuid[]`, `status enum(ok, unavailable)`.
- **review_queue_item** (view): `job_id`, `job_number`, `suburb`, `item_type enum(resubmission, document_review, location_flag, duplicate_serial, signature_expired, signature_declined, compliance_hold, field_submitted, ready_for_approval)`, `subject_label`, `state_label`, `tone`, `icon`, `reviewer_id?`, `installation_date`, `waiting_since`, `target {route, issueId?, assetId?, documentId?}`.

---

## API endpoints

Company scope, tenant from session. Every response for a job includes only that tenant's data; foreign IDs → 404.

**Job workspace**
- `GET /api/v1/jobs/{jobId}` — header + `allowedActions` — `jobs.view` — → `{id, jobNumber, name, jobType, status, installationDate, siteTimezone, revision, version, allowedActions}`.
- `GET /api/v1/jobs/{jobId}/overview` — C09 panels — `jobs.view` — → `{customer, site, coverAsset?, requirements:{completedGroups,totalGroups}, blockers[], system{solarKwDc, inverterKwAc, dcAcRatio, storageNominalKwh?, storageUsableKwh?}, estimate{status,totalQuantity,componentsLabel}}`.
- `GET /api/v1/jobs/{jobId}/team` — C10 — `jobs.view` (+ `team.view_credentials` for records) — → `{assignments[], installerRecords[], history[]}`.
- `GET /api/v1/jobs/{jobId}/equipment` — C11 — `jobs.view` — → `{lines[{snapshot, quantity, unitRatingLabel, totalLabel, verificationStatus}], totals, reconciliation[{category, received, expected, duplicates, missingSlots[]}]}`.
- `GET /api/v1/jobs/{jobId}/requirements?focus=` — C12 — `evidence.view` — → `{title, completedGroups, totalGroups, groups[{taskIds, label, state, received, required, notRequiredReason?}], focus{taskId, label, state, received, required, alert, photo, latestRecord, slotRows[]}}`.
- `GET /api/v1/jobs/{jobId}/tasks/{taskId}` — task, slots, attempts, issues — `evidence.view`.
- `GET /api/v1/jobs/{jobId}/field-preview?userId=` — read-only field checklist as that user sees it — `evidence.view`.
- `GET /api/v1/jobs/{jobId}/evidence?section=&q=&stage=&installerId=&status=&taskId=&equipmentLineId=&cursor=` — C13 tiles — `evidence.view` — → `{items[{assetId, caption, capturedAtLocal, distanceM, overlayState, reviewStatus, previewUrl}], serialRegister, missingSlots[], nextCursor}`.
- `GET /api/v1/jobs/{jobId}/evidence/{assetId}` — viewer metadata — `evidence.view`.
- `GET /api/v1/jobs/{jobId}/evidence/{assetId}/file?variant=preview|original` — signed URL (original logged) — `evidence.view` / `evidence.view_original` — → `{url, expiresAt}`.
- `POST /api/v1/jobs/{jobId}/evidence/{assetId}/decisions` — accept/flag one asset — `evidence.review` — `{decision:"accept"|"flag", note?, expectedVersion}` → asset.
- `POST /api/v1/jobs/{jobId}/evidence/bulk-decisions` — accept selected (proposal) — `evidence.review` — `{assetIds[], decision:"accept"}` → `{accepted[], skipped[{assetId, reason}]}`.
- `POST /api/v1/jobs/{jobId}/evidence/exports` — zip of originals (async, proposal) — `evidence.view_original` — `{assetIds[]}` → 202 `{exportId}`.
- `GET /api/v1/jobs/{jobId}/readiness` — approval gates — `jobs.view` — → `job_readiness`.
- `POST /api/v1/jobs/{jobId}/reviews` — approve the current revision (optionally resolving an issue) — `jobs.approve` (+ `corrections.decide` when resolving) — `{decision:"approve", resolveIssueId?, serialId?, confirmation?, expectedVersion}` → `{status:"approved", approvedRevision}`; 409 `GATES_NOT_MET {openItems[]}`, 403 `INDEPENDENT_REVIEW_REQUIRED`.
- `POST /api/v1/jobs/{jobId}/notifications/{notificationId}/retry` — retry a failed delivery — `jobs.assign`.

**Corrections and verification**
- `GET /api/v1/jobs/{jobId}/issues` — job issue list — `evidence.view`.
- `POST /api/v1/jobs/{jobId}/issues` — create correction or compliance hold (draft or send) — `corrections.request` / `compliance.escalate` — `{kind, taskId, attemptId, assetId?, slots[], reasonCode, instructions, details?, assigneeUserId, dueAt, notifyChannels[], send}` → 201 `{issueId, issueNumber, status}`.
- `PATCH /api/v1/jobs/{jobId}/issues/{issueId}` — update draft — `corrections.request`.
- `DELETE /api/v1/jobs/{jobId}/issues/{issueId}` — discard draft only — `corrections.request`.
- `GET /api/v1/jobs/{jobId}/issues/{issueId}` — C40/C44 detail incl. attempts and resubmission — `evidence.view`.
- `POST /api/v1/jobs/{jobId}/issues/{issueId}/decisions` — `accept_resubmission | return | report_mismatch | cancel` — `corrections.decide` (cancel: `corrections.request`) — `{action, reasonCode?, instructions?, assigneeUserId?, dueAt?, notifyChannels?, reason?, expectedVersion}`.
- `POST /api/v1/jobs/{jobId}/issues/{issueId}/notifications/retry` — `corrections.request`.
- `GET /api/v1/jobs/{jobId}/issues/{issueId}/field-preview` — M15 preview payload — `evidence.view`.
- `GET /api/v1/jobs/{jobId}/serials/{serialId}/verification` — C45 — `corrections.decide`.

**Signatures**
- `GET /api/v1/jobs/{jobId}/signatures` — cards + `professionalComplete`, `customerUnlocked`, `exception?` — `signatures.view`.
- `GET /api/v1/jobs/{jobId}/declarations/{declarationId}` — metadata + signed PDF URL — `signatures.view`.
- `POST /api/v1/jobs/{jobId}/signature-requests` — request/remind/resend; revokes earlier customer tokens — `signatures.request` — `{role, channel, recipient{name,email?,mobile?}?, validForHours?}` → `{requestId, linkExpiresAt?}`; 409 `PROFESSIONAL_SIGNATURES_OUTSTANDING`.
- `POST /api/v1/jobs/{jobId}/signature-requests/preview` — rendered message + preview link — `signatures.request`.
- `POST /api/v1/jobs/{jobId}/signature-requests/{requestId}/revoke` — cancel an active link — `signatures.request`.
- `POST /api/v1/jobs/{jobId}/signing-sessions` — in-person handover token — `signatures.request` — `{role:"customer", mode:"in_person"}` → `{handoverUrl, expiresAt}`.

**Documents**
- `GET /api/v1/jobs/{jobId}/documents?group=` — C17 — `documents.view`.
- `POST /api/v1/jobs/{jobId}/documents/uploads` — signed upload URL — `documents.upload` — `{fileName, mimeType, sizeBytes, sha256, group}` → `{uploadId, putUrl, headers, expiresAt}`.
- `POST /api/v1/jobs/{jobId}/documents` — register uploaded version (scan queued) — `documents.upload` — `{uploadId, group, certificateReference?, issueDate?, submittedBy?, makeDefault}`.
- `GET /api/v1/jobs/{jobId}/documents/{documentId}` — C34 + version history — `documents.view`.
- `GET /api/v1/jobs/{jobId}/documents/{documentId}/file` — signed URL (logged; blocked unless scan passed) — `documents.view`.
- `PATCH /api/v1/jobs/{jobId}/documents/{documentId}/review` — save review — `documents.review` — `{group, certificateReference, issueDate, submittedBy, isDefault, reviewOutcome, returnReason?, expectedVersion}`.

**Estimate, report, export**
- `GET /api/v1/jobs/{jobId}/estimate` — current snapshot, fee preview, history — `estimates.view`.
- `POST /api/v1/jobs/{jobId}/estimates` — recalculate with published rules (snapshot) — `estimates.recalculate` — `{reason?}` → snapshot (status `unavailable` when no verified rule).
- `PATCH /api/v1/jobs/{jobId}/estimate/external-values` — reference rate / installation price — `estimates.edit_external_values`.
- `GET /api/v1/jobs/{jobId}/estimates/{snapshotId}/comparison?against=` — old vs new per component — `estimates.view`.
- `GET /api/v1/jobs/{jobId}/report` — C19 data — `reports.view`.
- `GET /api/v1/jobs/{jobId}/report/preview` — watermarked preview URL — `reports.view`.
- `POST /api/v1/jobs/{jobId}/billing-events` — create/reuse billing event + quote for the approved revision — `billing.checkout` — → `{billingEventId, quote}`; 409 when not approved or estimate unavailable.
- `POST /api/v1/jobs/{jobId}/reports` — generate final pack against a paid/entitled event (retry-safe) — `reports.export` — `{billingEventId}` → 202 `{reportId}`.
- `GET /api/v1/jobs/{jobId}/reports/{reportId}/file` — signed URL, logs download, no charge — `reports.export`.

**Activity and company-wide lists**
- `GET /api/v1/activity?jobId=&assetId=&issueId=&attemptId=&taskId=&eventType=&from=&to=&actorId=&q=&cursor=` — C30 — `activity.view`.
- `GET /api/v1/activity/export?…` — CSV (sync ≤ 10,000 rows, else 202) — `activity.export`.
- `GET /api/v1/review-queue?q=&reviewerId=&state=&installedFrom=&installedTo=&cursor=` — C18 — `corrections.decide` or `jobs.approve` (read `jobs.view`).
- `GET /api/v1/evidence-review?tab=&q=&jobType=&installerId=&installedFrom=&installedTo=&page=` — UI-CA-06 — `evidence.view`.
- `GET /api/v1/signatures?tab=&q=&role=&channel=&installedFrom=&installedTo=&page=` — UI-CA-07 — `signatures.view`.
- `GET /api/v1/documents?group=&reviewStatus=&uploadedBy=&from=&to=&q=&missing=&page=` — UI-CA-08 — `documents.view`.
- `GET /api/v1/issues?tab=&q=&reasonCode=&assigneeId=&dueFrom=&dueTo=&page=` — UI-CA-09 — `evidence.view`.
- `GET /api/v1/calculator/context` — plan rates, rule labels, deeming options — `calculator.use`.
- `POST /api/v1/calculator/estimates` — standalone estimate (stored as `calculator_run`) — `calculator.use` — `{mode, inputs, referenceRateCents?}` → `{pvQuantity, batteryQuantity, totalQuantity, ruleVersions[], externalValueCents, fee, status, reasons[]}`.

**Referenced, owned elsewhere**: `/billing/checkout/:billingEventId` (C22), `/billing/payments/:paymentId` (C23/C47), `/jobs/:jobId/report/packs/:reportId` (C48), `/jobs/:jobId/edit/:step` (C03–C08), `/team/:userId` (proposed member record; C24 list, C25 invite layout), `/sign/:token` + `GET /api/v1/signing/{token}` (M19–M21, M54), field resubmission `POST /api/v1/field/tasks/{taskId}/attempts` (M15–M16, M35).

**Notification events emitted (outbox)**: `correction.requested` (assignee), `correction.resubmitted` (issue creator), `correction.closed` (assignee), `compliance.hold_raised` (company admins), `signature.requested` (signer), `signature.link_expired` (company), `signature.declined` (company), `document.returned` (uploader), `job.approved` (team), `report.generated` (requester).

---

## Seed data worth reproducing

- **Company**: Bayline Solar (code AU-042, Victoria), Growth plan valid until 31 Dec 2026; billing company "Bayline Solar Pty Ltd", receipt email accounts@example.test. Admin user Nina Patel (Administrator, initials NP).
- **Job SL-1048** "Linden Road solar", PV + battery, installation 17/12/2026, reference BL-2041, status Correction needed (sample state; later Approved → Exported), revision 2, template "Solar and storage" (S12/S13 show v5 as a draft; the job uses the latest published version), site timezone Australia/Melbourne.
- **Customer / site**: Amelia Park, mobile 0491 570 006, amelia@example.test; 18 Linden Road, Brighton VIC 3186; grid "Connected with storage". Site pin derived so sample distances reproduce: −37.909230, 144.992315 (all sample captures share latitude −37.909230).
- **Team**: Leo Chen — Installer, Verified, accreditation "Demo • 0192", scope "PV and storage", valid until 18 Sep 2027, "Stage photos", due 17 Dec 15:00 (lead). Eli Walsh — Technician, Active, "PV and inverter scans", 14:00. Zoe Lin — Designer, Verified, "Design sign-off", 16:00. Jack Smith — Electrician, Verified, "Electrical checks", 16:00. History: Crew notified 17 Dec 07:42 (Sent); Correction assigned 11:14 (Pending).
- **Equipment** (Equipment_template.csv): Aurora Works AX-500 (variant AX5, DEMO-AX-500, 500 W, approved 2025-06-03, expires 2028-06-03) × 22 = 11 kW DC; Kindred Power KP10 (DEMO-KP10, 10 kW AC, 2 MPPT, expires 2028-04-12) × 1; Baycell BC-5 (BC05, DEMO-BC-5, 5.2 kWh nominal / 5 kWh usable, serial unit module, expires 2028-06-21) × 6 = 31.2 / 30 kWh. DC:AC 1.10.
- **Checklist groups (PVB)**: Start • letterbox 1/1; Front of property 1/1; Switchboard 1/1; Back panel label 1/1; PV serials 22/22; Mid-stage • rails 1/1; Inverter label and serial 1/1; Battery serials 5/6; Battery hazard labels 1/1; Completion evidence 3/3 (task codes from Task_matrix.csv: ARR-01, ARR-02, ARR-03, PV-01, PV-04, MID-01, INV-01, BAT-03, BAT-04, END-01/END-02).
- **Evidence** (all by Leo Chen, 17 Dec, accuracy ±6 m, radius 50 m, accuracy limit 20 m, in-app camera, attempt 01): Property overview / "Site overview" 08:42, 14 m, 144.992474; Installed array 11:02, 16 m, 144.992497; Inverter and battery 10:48, 19 m, 144.992531; Battery module 05 serial 250384761029, 10:42, 18 m, 144.992520; attendance Start • property 08:37 18 m, Mid-stage • rails 09:38 18 m, Completion • system 11:06 18 m. Check-in 08:36 "18 Linden Road".
- **Correction**: gap detected 11:10 (Reconciliation, 1 missing); AUD-79, stage Storage, task Battery serials, reason Missing serial, assigned Leo Chen, due 17/12/2026 14:30 AEDT, instructions "Check the original label for module 06 and submit its serial.", notification In-app and email, raised 11:14 by Nina Patel. Module 06 serial 250384761036, captured 10:43, received 12:18 (attempt 02, evidence IMG-1048-06, 18 m, ±6 m, note "Original scan uploaded after reconnecting."); approved 14:05 (Closed).
- **Signatures** (Declaration v2): Leo Chen in app 13:04; Zoe Lin 13:18; Jack Smith 13:35; Amelia Park email and SMS, link expires 18 Dec 13:40, signed 13:49.
- **Documents**: COES-1048.pdf v2 1.4 MB CES form, Jack Smith, 17 Dec 13:38, default, Reviewed (ref DEMO-COES-1048, issue date 17/12/2026, reviewer Nina Patel); STC-1048.pdf v2 860 KB STC form, Nina Patel, 17 Dec 13:42, default, Pending; Design-1048.pdf v1 2.7 MB Other, Zoe Lin, 16 Dec 09:15, default, Reviewed; COES-1048-v1.pdf v1 1.2 MB CES form, Jack Smith, 16 Dec 12:02, not default, Superseded.
- **Estimate** snapshot v2 (basis example_only): PV 65 + battery 154 = 219; reference rate A$37.00 → A$2,405.00 / A$5,698.00 / A$8,103.00; installation price incl. GST A$22,450.00 → balance A$14,347.00. Rule labels PV • v6 (active), Battery • v4 (draft), Battery • v3 (archived).
- **Fee / payment / export**: Growth 40¢ per STC (PV 40, battery 40) → PV A$26.00 + battery A$61.60 = A$87.60 (8,760 cents); quote Q-1842 valid until 14:30 AEDT; 80 prepaid credits available; TX-3519 verified 14:12; invoice INV-881; pack v2 generated 14:13.
- **Review queue**: SL-1048 Brighton "Module 06 received" Resubmitted; SL-1046 Kew "Safety certificate" Pending; SL-1041 Richmond "GPS accuracy" Flagged; SL-1038 Hawthorn "Link expired" Expired; SL-1033 Elwood "All items verified" Ready.
- **Other jobs (C02)**: SL-1047 James Reid, 8 Hill St, Preston, PV 6.6 kW, 39 STCs, Maya Ross, In progress; SL-1046 Olivia Ford, 7 Cypress Rd, Kew, PVB 8 kW, 143, Leo Chen, In review; SL-1045 Harper Tran, 45 River St, Elwood, PV 10 kW, 59, Nora Day, Approved; SL-1044 Mason Drew, 2 Fleet Rd, Brighton, PV 5 kW, 29, Maya Ross, Exported; SL-1043 Mia Chen, 9 Oak St, Hawthorn, PVB 9 kW, 155, Nora Day, Assigned.
- **UI-folder sample** (not to be seeded alongside v3; conflicting identities): STC-1048 Alex Morgan Doncaster PVB 11 kW 219; STC-1047 Jamie Taylor Geelong PV 6.6 kW 38; STC-1046 Casey Lee Ballarat PVB 9.9 kW 164; STC-1045 Jordan Smith Berwick PV 5.5 kW 32; STC-1044 Sam Wilson Bendigo PV 8.8 kW 51; installer Taylor Green.

---

## Open questions / assumptions

1. **Editing non-draft jobs** — C09 shows "Edit draft" on a job in correction. Assumed: label "Edit job" for non-draft jobs with a material-change modal (reason required) that reopens checks, invalidates estimate/declarations and supersedes exported packs. Confirm which fields count as material.
2. **Job state on every tab** — BRD p13 requires state visible; v3 shows it only on Overview. Assumed: status pill added to every job tab header.
3. **Audit tab landing** — v3 links "Audit" to C15 (a prefilled form). Assumed: C15 is the landing with an optional target selector and an "Issues" list (UI-folder parity). Confirm.
4. **Review queue interaction** — v3 rows link straight to targets while the right panel shows one job's final checks. Assumed: click selects and shows checks; the CTA (and Enter/double-click) opens the v3 target.
5. **Approval entry points** — C45 approves on the last correction; jobs with no corrections need an approve action. Assumed: "Approve report" on C19 when readiness passes. Confirm the approver must differ from the submitter (default on).
6. **Accept every photo?** — BRD p10 requires "all applicable items accepted". Confirm whether each asset needs an explicit accept or whether synced, unflagged items are accepted by the approval decision; bulk accept on C13 is a proposal.
7. **Correction reasons, default due time (+3 h), notification channels** — proposed lists; compliance lead to approve; SMS cost/consent for field staff.
8. **Signing link validity** — options 24/48/72 h/7 days and platform maximum; identity verification method behind "The recipient will verify their identity before signing" (OTP to email/SMS?).
9. **C43 mobile field** — v3 shows only email while the channel is "Email and SMS". Assumed: show "Contact mobile" when SMS is selected.
10. **In-person signing on web** — v3 links to the field app (M19). Assumed: optional handover window on the admin device; confirm whether web in-person signing is allowed.
11. **Cross-company duplicate serials** — whether to check across tenants and how to show it without disclosing identifiers (proposed "Possible duplicate outside your company").
12. **External values on C20** — who may enter reference rate and installation price, whether they belong in the pack, and the source requirement; the v3 sample basis is "Example only".
13. **Document limits** — accepted types (PDF, JPG, PNG; HEIC?) and maximum size (25 MB assumed); whether "Other" uploads need review before approval.
14. **Evidence review page granularity** — UI folder lists jobs; assumed job-level with evidence columns (item-level flags live in C18/C13).
15. **Calculator "from system details"** — the input schema depends on S07 rule versions (postcode zone, deeming period, battery configuration); confirm fields and whether panel-model selection is wanted. Platform fee is read-only (UI folder showed it editable).
16. **Pack branding** — sheet shows the Solara logo; confirm whether the company's logo should appear.
17. **GST on service fees** — still open (BRD p11–12); amounts shown "before any separate tax".
18. **Template label variants** — "Front of property" / "Property overview" / "Site overview" refer to one task; assumed separate template fields (checklist group, gallery caption, viewer title).
19. **Activity export size** — sync limit 10,000 rows assumed; retention of exported CSVs.
20. **Sample-data inconsistencies** — C18 places SL-1033 in Elwood while C02 lists SL-1045 in Elwood; C02 shows SL-1047 at 39 STCs vs UI folder 38. Treated as illustrative.
21. **C10 row target** — v3 links assigned-member rows to C25 "Invite a team member". Assumed a member record route `/team/:userId` that reuses the C25 layout in edit mode; confirm with the team-module owner.
