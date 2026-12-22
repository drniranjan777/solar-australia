# Super Admin — group 1 build specification

**Group:** super-admin-1 • **Screens:** S01–S13 (v3) + UI-folder `02-Super-Admin/01…07` • **Prepared:** 17 Dec 2026
**App:** `/super-admin` (React + Vite + TypeScript + Tailwind). S01 is also the `/sign-in` page of `/company-admin`.
**API:** NestJS REST under `/api/v1`; platform endpoints under `/api/v1/platform/...`; shared auth under `/api/v1/auth/...`.
**Not covered here (other group specs):** S14–S25 (ledger, payment settings, transaction review, Email & SMS, activity, reports, support access, platform settings, add/suspend company, confirm import, adjust credits) and UI-folder 08–13. This spec only links to them.

All names, prices, serials and counts in the designs are illustrative **API data**, never constants. Useful sample values are collected in "Seed data worth reproducing".

---

## 0. Conventions used by every section

### 0.1 Source locations
- v3 markup (primary): `G:/Client-Project/Solar/STC-SOLAR_Aus/docs/design/screens/<ID>.html`
- v3 render: `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/03_Screens/01_Super_Admin/<ID>_<Name>.jpg`
- UI folder: `G:/Client-Project/Solar/Solara_Admin_UI_JPEG/02-Super-Admin/<NN>-<Name>.jpg`
- Styling: `docs/design/prototype-style.css` (use exact values), tokens `docs/reference/Design_tokens.json`, BRD `docs/reference/BRD_v3_text.txt` ("BRD p.N" = "FOR REVIEW / N").

### 0.2 Component vocabulary (maps 1:1 to prototype CSS classes)
| Component | CSS | Notes |
|---|---|---|
| Sidebar / NavItem / OrgCard / UserBlock | `aside`, `.nav`, `.nav.on`, `.org`, `.user` | 233 px, `#102d37`; active item `#27505a` + 3 px yellow inset bar, yellow icon |
| Header | `header` (72 px) | white, bottom border `#dfe7e9` |
| SearchSlot | `.slot` | grey pill-like input with leading `search` icon |
| PageHeading | `.heading` (h1 29 px + p) | actions right-aligned in `.action` |
| Btn | `.btn` + `primary` (teal) / `sun` (yellow) / `danger` / `link` | 13 px bold, radius 9 |
| Filter | `.filter` | text + `chevron-down`, opens Popover |
| Panel / DarkPanel | `.panel`, `.panel.dark` | radius 15, padding 23 |
| KPI card | `.panel.kpi` → `.stat` (label + Mark) + `.big` + `small` | |
| Mark | `.mark` + colour class | 40 px rounded square with icon (34 px in KPI) |
| Pill | `.pill` + colour class + icon + text | always icon **and** text (BRD p.13) |
| KeyValue | `.key` (span label, b value) | |
| Item | `.item` (row: Mark + b + small; right: Pill) | clickable rows of panels |
| Table | `table`, `th`, `tr[data-go]` | first column bold; clickable rows hover `#f1f9f7` |
| Tabs | `.tabs`, active `.on` | teal 3 px underline |
| Alert | `.alert` + colour class | icon + `<b>` title + text |
| Tile | `.tile`, `.tile.active` | selectable option card |
| Progress | `.progress > i` | width = percentage |
| Field | `.field` label + `.cell` input | invalid: `aria-invalid=true` → red outline |
| DropZone | `.drop` | dashed teal border |
| Photo | `.photo` | image container radius 11 |
| Modal (new) | Panel 560–720 px centred, overlay `rgba(16,45,55,.45)` | h2 title, body, footer `.between` (Btn left, primary right); Esc/overlay closes unless submitting |
| Toast (new) | compact Alert g, top-right, auto-dismiss 5 s | success confirmations |
| Popover (new) | white Panel radius 11, shadow | filter menus, date-range picker |

Colour classes: **y** amber, **r** red, **g** green, **b** blue, **n** neutral, **v** violet. Semantics (BRD p.13): green = complete/active; red = missing, rejected, blocked; amber/blue = queued, pending review, in progress; neutral = not required, future, locked.

### 0.3 Shell (every authenticated Super Admin page)
**Sidebar** (top → bottom)
1. Logo (sun mark `data-logo="solara-sun"` + "Solara") → `/dashboard` (v3 `#home` is the prototype index).
2. OrgCard: icon `layout`, **"Super Admin"**, small "Platform workspace". (UI folder shows a "Platform" dropdown; it is a static label here. See open questions.)
3. Nav groups — v3 items plus the UI-folder modules that v3 lacks. Hide items the user has no `view` permission for.

| Eyebrow | Label | Lucide icon | Route | Origin |
|---|---|---|---|---|
| Overview | Dashboard | `layout-dashboard` | `/dashboard` | v3 S02 / UI 01 |
| Overview | Companies | `building-2` | `/companies` | v3 S03 / UI 02 |
| Overview | Users & access | `users` | `/users` | **UI 03 (new page, §UI-03)** |
| Overview | Plans & pricing | `wallet-cards` | `/plans` | v3 S05 / UI 04 |
| Overview | STC rules | `calculator` | `/stc-rules` | v3 S07 / UI 07 |
| Configuration | Equipment | `boxes` | `/catalogue` | v3 S08 / UI 06 |
| Configuration | Task library | `list-checks` | `/tasks` | v3 S11 / UI 08 "Checklist Templates" |
| Configuration | Usage ledger | `book-open` | `/ledger` | v3 S14 |
| Configuration | Transactions | `receipt` | `/transactions` | **UI 05 (new page, §UI-05)** |
| Configuration | Payments | `credit-card` | `/payments/settings` | v3 S15 |
| Configuration | Integrations | `plug` | `/integrations` | UI 12 (other spec) |
| Configuration | Email & SMS | `send` | `/communications` | v3 S17 |
| Operations | Reports | `chart-no-axes-combined` | `/reports` | v3 S19 / UI 09 |
| Operations | Activity | `history` | `/activity` | v3 S18 / UI 10 "Audit Log" |
| Operations | Notifications | `bell` | `/notifications` | UI 11 (other spec) |
| Operations | Support access | `shield-check` | `/support-access` | v3 S20 |
| Operations | Settings | `settings-2` | `/settings` | v3 S21 / UI 13 |

4. UserBlock (bottom, `margin-top:auto`): Avatar (initials, e.g. "AC"), **name** ("Ava Cooper"), small platform role label ("Administrator") → `/settings`. Data: `GET /api/v1/platform/me`.
5. Non-production only: small eyebrow text "{Environment} environment · AU" under the nav (from the UI folder's "DEMO ENVIRONMENT · AU"). Never rendered in production.

Active item: detail pages highlight their parent (S04 → Companies; S06 → Plans & pricing; S09/S10 → Equipment; S12/S13 → Task library).

**Header** (left → right)
- Icon button `panel-left` (aria-label "Toggle navigation"): collapses the sidebar to icons; state stored in `localStorage`.
- Divider `.vert`; Breadcrumb: link "Super Admin" (muted) → `/dashboard`; `chevron-right`; **current page title** (exact titles given per screen).
- SearchSlot `search` "Find a company…" + key hint "⌘ K" (show "Ctrl K" on Windows). Click or ⌘/Ctrl+K opens **Company quick-find** Modal: input "Find a company…", up to 8 results (Mark `building-2`, **trading name**, small "{State} • {code}", status Pill); ↑/↓ + Enter opens `/companies/:companyId`. API `GET /api/v1/platform/companies?q=&pageSize=8`. (v3 href → S03.)
- Btn icon `bell-dot` when unread > 0, else `bell` → `/notifications` (v3 linked S18 Activity; the routes list has a Notifications page). Unread count `GET /api/v1/platform/notifications/unread-count`.
- v3 "All screens" link (`grid-2-x-2`) is a prototype index: **omit**. UI-folder header avatar/name: not used (v3 shows the user in the sidebar).

**Page container**: `.page` padding 29/34/38, max-width 1600, gap 21. PageHeading left, actions right.

**Removed prototype copy**: S01 alert "Design preview…", UI-folder banners "Interactive demo · All figures and records are illustrative…" and "Sample records for UI demonstration. Production management requires a backend." Replace with the environment badge only (non-production).

### 0.4 Formatting (BRD p.13: Australian English, day-first dates, AUD, local time with zone, metric units)
- **Money** stored as integer cents (`bigint`), currency `AUD`. Tables/details: "A$1,296.00". KPI big numbers: whole dollars, half-up ("A$32,416"; small "After A$640 in refunds"). Rates: cents "40¢" and AUD "A$0.40". Negative: true minus "−A$42.00".
- **Counts** with thousands separators: "82,640"; STC units are integers; negative units "−120".
- **Dates**: tables "03 Jun 2025" (2-digit day, short month); prose/subtitles "1 January 2026", "31 December 2026"; inputs `DD/MM/YYYY` with `calendar-days` icon; date-only fields stored as SQL `date` (no time zone).
- **Times**: platform views use the platform time zone setting (seed `Australia/Melbourne`) with abbreviation: "14:12 AEDT"; combined "17 Dec • 14:12". Instants stored UTC (`timestamptz`).
- **Ranges**: same month "01 – 17 Dec 2026" (button) / "01 – 17 Dec" (pill); across months "28 Nov – 17 Dec 2026"; across years "28 Dec 2026 – 03 Jan 2027".
- **Units**: "500 W", "10 kW AC", "5 kWh usable", "11 kW DC", inputs "50 metres", compact "50 m". Trim trailing zeros (5 kWh, 5.2 kWh).
- **Small numbers in prose** (1–9) may be words: "one inverter and six battery modules" (helper `toWords`).

### 0.5 Status pill dictionary (label • colour • icon)
| Domain | Values |
|---|---|
| Company display status | Active • g • `circle-check`; Expiring • y • `clock-3`; Invited • b • `circle-dot` (UI folder "Pending"); Suspended • r • `alert-circle`; Expired • r • `alert-circle`; Archived • n • `minus` |
| Renewal countdown (S04) | "{n} days" • y • `clock-3` when n ≤ `renewalWarningDays` (default 30); "{n} days" • g • `circle-check` otherwise; "Expired" • r • `alert-circle` |
| Plan (no active rate) | Pending • y • `clock-3` (fee shows "To be confirmed") |
| Plan version | Draft • y • `clock-3`; Scheduled • b • `circle-dot`; Active • g • `circle-check`; Archived • n • `minus`; Cancelled • n • `minus` |
| STC rule version | Draft • y • `clock-3`; In review • b • `circle-dot`; Scheduled • b • `circle-dot`; Active • g • `circle-check`; Archived • n • `minus` (superseded, still used for its period); Pending • y • `clock-3` ("Not configured") |
| Boundary / fixture test | Matched • g • `circle-check`; Review • y • `clock-3`; Mismatch • r • `alert-circle`; Not run • n • `minus` |
| Catalogue listing | Active • g • `circle-check`; Expiring • y • `clock-3`; Unverified • y • `alert-triangle`; Pending verification • y • `clock-3`; Draft • y • `clock-3`; Expired • r • `alert-circle`; Retired • n • `minus` |
| Template version | Published • g • `circle-check`; Scheduled • b • `circle-dot`; Draft • y • `clock-3`; Archived • n • `minus` |
| Dependency | Required • g • `circle-check`; Optional • n • `minus` |
| Generated requirement | "{qty} {noun}" • b • `circle-dot`; Not required • n • `minus` |
| Payment transaction | Paid • g • `circle-check`; Pending • y • `clock-3`; Failed • r • `alert-circle`; Refunded • b • `circle-dot`; Part refunded • b • `circle-dot`; Cancelled • n • `minus`; Unmatched • r • `alert-triangle` |
| User / membership | Active • g • `circle-check`; Invited • b • `circle-dot`; Suspended • r • `alert-circle`; MFA "Enrolled" • g • `shield-check`; MFA "Not enrolled" • r • `alert-circle` |
| Job state (aggregate only) | Assigned • y • `clock-3`; In progress • b • `circle-dot`; In review • y • `clock-3`; Rework • r • `alert-circle`; Approved • g • `circle-check`; Exported • g • `file-check` |

### 0.6 Common behaviour (applies to every section unless overridden)
- **Loading**: KPI cards show grey bars; tables show 6 skeleton rows; buttons show a spinner and are disabled while their request runs.
- **Errors**: API returns `application/problem+json` `{type,title,status,code,detail,errors:[{field,code,message}],correlationId,retryAfter?}`. Panel-level Alert r `alert-circle` **"We couldn't load {thing}."** + small "Reference {correlationId}" + Btn "Try again". 503 → "Service temporarily unavailable. Try again shortly." with the retry reference (BRD p.15). One failing panel never blanks the page.
- **401** → `/sign-in?reason=expired&next=…`. **403** → page-level Mark n `lock` + **"You don't have access to this page"** + Btn "Back to dashboard". **404** → "We can't find this record." + Btn back to the list.
- **Forms**: client validation (zod) mirrors server validation; field error text (12 px, red) under the `.cell`; `aria-invalid=true`; top-of-form Alert r **"Fix {n} fields before continuing"** with anchor links to each field (BRD p.7 "Link errors to their fields"); errors announced via `aria-live`; input preserved on failure (BRD p.13).
- **Stale data**: versioned records return `version` (+ `ETag`); writes send `If-Match`. 409 `version_conflict` → Alert y **"Updated by someone else"** "{name} saved a newer version at {time}. Reload to continue." + Btn "Reload" (local edits stay visible until reload) (BRD p.15).
- **Idempotency**: create/schedule/publish/commit POSTs send `Idempotency-Key` (UUID per user action); replay returns the original response.
- **Unsaved changes guard**: Modal **"Discard unsaved changes?"** "Your changes on this page haven't been saved." Btn "Keep editing" / Btn danger "Discard".
- **Audit**: every mutation, export and download writes `audit_log` (actor, action, entity, before/after for non-secret fields, reason, correlationId, IP hash, user agent) (BRD p.5). Audit action names are given per action as `audit:` codes.
- **URL state**: list search, filters, tab, sort and page live in the query string; returning from a detail page restores them (BRD p.13).
- **Accessibility**: table `caption` (visually hidden) = panel title; clickable rows are focusable (`role="link"`, Enter opens); icon-only buttons have aria-labels and 48 px targets; focus ring 3 px `#df9c0b`.
- **Tenant boundary**: platform pages never show customer names, addresses, photos, serials or signatures (BRD p.4: "No routine access to customer evidence"). Cross-tenant figures are aggregates or company-level metadata only.

### 0.7 Platform permissions used in this spec
`platform.dashboard.view`; `platform.companies.view|manage|lifecycle`; `platform.users.view|manage`; `platform.plans.view|manage`; `platform.stc_rules.view|edit|approve`; `platform.catalogue.view|manage|import`; `platform.tasks.view|edit|publish`; `platform.transactions.view`; `platform.reconciliation.manage`; `platform.ledger.view`; `platform.credits.adjust`; `platform.activity.view`.
Seed platform role **"Platform administrator"** holds all. `platform.*` permissions are reserved: tenant roles can never hold them (API guard + DB CHECK on tenant role grants) (BRD p.4 "Reserve platform permissions at the API and database layers"). Every platform endpoint also requires a session whose workspace is `platform`.

---

## 1. Screens

### S01 — Admin sign in   (`/sign-in` in both apps; proposed `/recover-access`)
- **Sources:** `docs/design/screens/S01.html`; `Solar_STC_UI_UX_BRD_v3/03_Screens/01_Super_Admin/S01_Admin_sign_in.jpg`; UI folder: no equivalent.
- **Purpose / users:** public page. Authenticates Super Admin (platform team) and Company Admin web users with email + password + authenticator code, then opens the chosen workspace. Register: "Shared web access for both portals" (BRD p.4, p.13 "MFA for administrators").

**Layout** — two-column grid `1.08fr | 1fr`, min-height 944 px.
- Left (DarkPanel, padding 65, `space-between`): Logo (sun mark + "Solara"); stack: Photo (height 365 px; static marketing asset bundled with the app, not tenant data); big **"Every installation, documented."**; p "Plan the work, verify site evidence and prepare the final pack."; footer small "Solar operations / Australia".
- Right (white, padding 65, vertically centred stack): eyebrow **"Secure workspace"**; big **"Welcome back"**; p "Choose an administrator workspace to continue."; Fields (1 column): "Work email", "Password", "Authenticator code"; Btn primary `building-2` **"Open Company Admin"**; Btn `shield-check` **"Open Super Admin"**; Btn link **"Recover access"**. v3 Alert b "Design preview — Use the sample details only. No credentials are collected." → omitted in production; non-production shows Alert b `info` **"{Environment} environment"** "Use test accounts only."

**Inputs**
| Field | Type | Rules |
|---|---|---|
| Work email | `email`, autocomplete `username` | required; trimmed; ≤ 254; lookup case-insensitive. Error "Enter a valid email address." |
| Password | `password`, autocomplete `current-password` | required; ≤ 128; optional show/hide toggle (`eye`/`eye-off`) |
| Authenticator code | text, `inputmode=numeric`, autocomplete `one-time-code` | required for every admin account (platform setting "Admin MFA: Required", S21); 6 digits, spaces ignored ("184 062" valid). Error "Enter the 6-digit code from your authenticator app." |

**Actions**
- **Open Company Admin** → `POST /api/v1/auth/sessions` `{email,password,otp,workspace:"company"}` → 200 `{user,workspace:{type:"company",tenantId,tenantName},redirectUrl}`. If the user belongs to several companies the response carries `workspaceChoices[]` → Modal **"Choose a company"** (Items: company name + small role) → `POST /api/v1/auth/sessions/workspace {tenantId}`. Then open company-admin `/dashboard` (v3 href C01).
- **Open Super Admin** → same call with `workspace:"platform"` → super-admin `/dashboard` (v3 href S02).
- Cross-app handoff: when the chosen workspace belongs to the other app origin, the API returns `redirectUrl = {APP_URL}/auth/handoff?code=…` (single-use code, 60 s TTL, bound to the new session); the target app exchanges it `POST /api/v1/auth/handoff {code}` and sets its own session cookie.
- Enter in any field submits with the current app's own workspace (super-admin → platform; company-admin → company).
- **Recover access** → `/recover-access` (v3 href C37 requires a session, so production uses a public page): Field "Work email" + Btn primary "Send recovery link" → `POST /api/v1/auth/recovery {email}` → always 202 and Alert g "If an account exists for this email, we've sent recovery instructions." Static text: "Lost your authenticator? Ask your company administrator to reset multi-factor authentication. Platform administrators contact another platform administrator." Link "Back to sign in".
- Audit: `auth.sign_in.succeeded`, `auth.sign_in.failed` (email hash + reason code), `auth.workspace.denied`, `auth.recovery.requested`.

**States**
- Submitting: both workspace buttons disabled; the clicked one shows spinner + "Signing in…".
- 401 → Alert r `alert-circle` **"Sign-in failed"** "The email, password or authenticator code is incorrect." Keep email; clear password and code. Never reveal which factor failed.
- 423 → Alert r **"Account temporarily locked"** "Too many attempts. Try again in 15 minutes or recover access."
- 403 `workspace_denied` (after full authentication) → Alert y `alert-triangle` **"No access to this workspace"** "Your account can't open Super Admin." / "…can't open Company Admin."
- 403 `user_suspended` → Alert r **"Access suspended"** "Contact your administrator." 403 `company_suspended` → "Your company's access is suspended. Contact Solara support." (company workspace only; BRD p.5 restricted mode).
- 409 `mfa_enrolment_required` → Alert b **"Finish setting up your account"** "Use the link in your invitation email to set a password and multi-factor authentication."
- `?reason=expired` → Alert b "Your session ended. Sign in again."
- Already signed in to this app's workspace → redirect to `/dashboard`.

**Business rules**
- Sessions are workspace-bound: a platform session cannot call tenant endpoints and vice versa; switching workspace = new sign-in (BRD p.4, p.15 "Resolve tenant identity from the session").
- Session cookie: `httpOnly`, `Secure`, `SameSite=Lax`, CSRF token header for state-changing requests; idle timeout = platform setting (seed 30 minutes, S21) → redirect with `reason=expired`.
- Lockout after 5 consecutive failures for 15 minutes (settings); rate limit 10 attempts/min per IP. Generic errors prevent account enumeration.
- Invitations are one-time links; a reusable password is never emailed (BRD p.4). Suspension/removal revokes all sessions immediately (BRD p.4, p.5).

---

### S02 — Platform overview   (`/dashboard`; `/` redirects here)
- **Sources:** `docs/design/screens/S02.html`; `…/01_Super_Admin/S02_Platform_overview.jpg`; UI folder `02-Super-Admin/01-Dashboard.jpg`.
- **UI-folder differences:** greeting "Good afternoon, Admin" / "Here is your solar compliance workspace overview."; KPIs "Demo companies 3", "Paid certificates 1250", "Platform revenue A$500 (Illustrative gross fees)", "Active plans 2"; weekly bar chart "Installation activity · Sample weekly trend"; panel **"Job status"** (Assigned 1, In progress 1, Review 1, Audit 1, Approved 1); table **"Recent installation jobs"** (Job ID, Customer / Site, Type, PV capacity, Est. STCs, Status, "View →") listing customer names and suburbs; Btn "Manage companies". **Decision:** build the v3 layout; add a **"Jobs by status"** aggregate panel (counts only) to cover the UI-folder "Job status"; do **not** show customer names/sites (BRD p.4 boundary) — the v3 "Company activity" table replaces "Recent installation jobs"; revenue is shown **net** (BRD p.5) not gross; "Manage companies" is covered by "All companies" and the sidebar.
- **Purpose / users:** platform usage and exceptions at a glance (BRD p.5, p.13 "Lead with usage and exceptions"). Permission `platform.dashboard.view`.

**Layout**
1. PageHeading: h1 **"Platform overview"**; p "{Month} performance across all Australian companies." (month of the selected range, e.g. "December"; multi-month → "Performance across all Australian companies for the selected period."). Actions: Filter **"All plans"** and Filter **"All job types"** (BRD p.5 drill-down additions), Btn `calendar-days` **"01 – 17 Dec 2026"** (date-range Popover), Btn primary `plus` **"Add company"** → `/companies/new` (S22).
2. KPI grid (4 columns):
   | Label | Mark | Big | Small | Click → |
   |---|---|---|---|---|
   | "Active companies" | g `building-2` | 48 | "Across {n} regions" | `/companies?status=active` |
   | "Paid STCs" | b `ticket-check` | 82,640 | "Includes PV and battery" | `/ledger?event=export_paid&from&to` |
   | "Net receipts" | y `wallet` | A$32,416 | "After A$640 in refunds" | `/reports?view=receipts&from&to` |
   | "Failed payments" | r `alert-circle` | 6 | "{n} need investigation" | `/transactions?status=failed&from&to` |
3. Grid `1.6fr | 1fr`:
   - Panel h2 **"Paid STCs"** + Pill n `calendar-days` "01 – 17 Dec"; p "Daily service units across all companies"; area line chart: line `#00796a` 3.3 px, gradient fill `#42baa2` 36%→1.5%, dashed gridlines `#d8e3e4`, y ticks auto ("0k … 8k"), x ticks ≈ every 4 days ("01 Dec", "05 Dec" …), marker on the last point. Tooltip: "17 Dec 2026 • 5,120 paid STCs (PV 1,900 • Battery 3,220)". **BRD p.5 addition:** legend under the chart "● Paid  ┄ Estimated (not billed)"; clicking "Estimated" toggles a dashed neutral series of certificate estimates, which are never added to paid totals.
   - Panel h2 **"Companies by plan"**: donut 158 px (conic gradient by share) with centre big total ("48") + small "Total"; legend grid (2 columns): dot + plan name + **count** ("Growth 27", "Scale 9", "Starter 8", "Trial 4"). Colours assigned by descending count from palette `#08796a, #fdc85c, #6e94cc, #de6b6b, #63479b, #59707a` (not by plan name). Segment/legend click → `/companies?planId=`.
4. **UI-folder addition** — Panel h2 **"Jobs by status"** + Pill n `circle-dot` "Current • all companies": grid of 6 Tiles; each Tile = Mark (colour/icon per §0.5 job states) + **count** + small label: "Assigned", "In progress", "In review", "Rework", "Approved", "Exported". Tile click → `/reports?view=operations&state={state}`. Counts only — no job list.
5. Panel h2 **"Company activity"** + Btn link `arrow-up-right` **"All companies"** → `/companies`. Table columns: **Company** (bold trading name; small "{State full name} • {code}", e.g. "Victoria • AU-042") | **Plan** | **Valid until** | **Paid STCs** | **Service fees** | **Status** (Pill). Up to 5 rows, companies with the most recent billable activity in the range first. Row click → `/companies/:companyId` (v3 `data-go="S04"`).

**Data**
- `activeCompanies` = tenants whose display status is Active or Expiring at range end; `regions` = distinct `tenant.state` among them.
- `paidStcs` = Σ units on **captured** export charges with transaction date in range (gross; reversals are reported in S14). PV/battery split kept for tooltips.
- `netReceiptsCents` = Σ captured amounts − Σ refunded amounts, by transaction date; pending and failed excluded; tax shown separately once agreed (BRD p.5). `refundsCents` drives the small text.
- `failedPayments` = payment attempts with status failed in range; `needInvestigation` = failed attempts whose billing event has no later captured payment and is not cancelled, plus attempts flagged by reconciliation.
- Series: `platform_usage_daily(date,tenant_id,plan_id,job_type,paid_units,pv_units,battery_units,estimated_units,captured_cents,refunded_cents,failed_count)` grouped by day in platform time zone.
- Companies by plan: current subscription plan of non-archived, non-invited tenants (includes Trial).
- Company activity row: `tenant.tradingName`, `tenant.state`, `tenant.code`, `subscription.plan.name`, `subscription.validUntil` ("31 Dec 2026"), paid units and captured fees in range ("3,240", "A$1,296.00"), display status.
- Jobs by status: `count(*) group by job.state` across tenants for open jobs (no PII), filtered by plan/job type.

**Inputs**: date range (default month-to-date in platform time zone; presets "This month", "Last month", "Last 30 days", "Quarter to date", "Custom"; custom via two `DD/MM/YYYY` inputs; max 24 months; interval day ≤ 62 days, week ≤ 6 months, else month); plan filter (all or one plan); job type filter ("All job types", "PV", "PV + battery"). Filters apply to KPIs (Active companies uses plan only), chart, jobs by status and company activity; they persist in the URL.

**API**: `GET /api/v1/platform/dashboard/summary`, `…/paid-units-series`, `…/companies-by-plan`, `…/jobs-by-status`, `…/company-activity` (all accept `from,to,planId,jobType`).

**States**: loading skeletons per panel; no data in range → chart empty text "No paid STCs in this period." and Company activity "No company activity in this period."; no companies at all → KPIs show 0 and Company activity shows Btn primary "Add company"; per-panel error Alert with retry.

**Business rules**: BRD p.5 (overview shows active companies, paid STC units, net service revenue and failures; drill down by date, company, job type and plan; count certificate estimates separately from paid usage); p.5 report counting (captured less refunds; exclude pending/failed; transaction date for cash figures); p.4 no customer evidence. Service fees shown are amounts actually captured, not recomputed from current prices.

---

### S03 — Companies   (`/companies`)
- **Sources:** `docs/design/screens/S03.html`; `…/S03_Companies.jpg`; UI folder `02-Super-Admin/02-Companies.jpg`.
- **UI-folder differences:** three columns only (Company, Plan, Status) with rows "Demo Solar Victoria — Usage based — Active", "Demo Energy North — Usage based — Active", "Demo Renewables — Pilot — Pending"; subtitle "Manage and review workspace records." **Decision:** v3 table; the UI-folder "Pending" status becomes **Invited** (company created, primary administrator not yet activated).
- **Purpose / users:** directory of all tenants with subscription validity and month-to-date usage. Permission `platform.companies.view`; "Add company" needs `platform.companies.manage`.

**Layout**
1. PageHeading h1 **"Companies"**; p "Manage company access, subscription validity and usage."; actions Btn `download` **"Export CSV"**, Btn primary `plus` **"Add company"** → `/companies/new` (S22).
2. Toolbar (`.between`): SearchSlot `search` placeholder **"Search name, ABN or ID"**; Filters **"All plans"**, **"All states"**, **"All statuses"**.
3. Panel h2 **"Company directory"** + Pill g `circle-check` **"{n} active"**. Table: **Company** (bold trading name; small "{State full name} • {code}") | **Plan** | **Valid until** | **Paid STCs** | **Service fees** | **Status**. Headers Company, Valid until, Paid STCs, Service fees are sortable (default: newest company first, i.e. code descending). Row click → `/companies/:companyId`.
4. Footer `.between`: small **"Showing {from}–{to} of {total} companies"**; Btn "Previous", Btn "Next" (disabled at bounds). Page size 25 (options 25/50/100).

**Data**: `tenant.tradingName`, `tenant.state` (full name), `tenant.code` ("AU-042"), `subscription.plan.name`, `subscription.validUntil` ("31 Dec 2026"), month-to-date paid units ("3,240") and captured fees ("A$1,296.00") in platform time zone, display status. Active pill count ignores filters (status Active or Expiring). Archived companies are excluded unless the status filter selects "Archived".

**Display status derivation** (first match wins): `archived` → Archived; `suspended` → Suspended; subscription `validUntil < today` → Expired (restricted mode); primary admin not yet activated → Invited; `validUntil − today ≤ expiringStatusDays` (setting, default 7) → Expiring; else Active.

**Inputs**: search (debounce 300 ms, ≥ 2 chars; matches legal/trading name substring, ABN digits ignoring spaces, code "AU-042" or "042"); Plans filter (multi, from `GET /api/v1/platform/plans`); States filter (Victoria, New South Wales, Queensland, Western Australia, South Australia, Tasmania, Australian Capital Territory, Northern Territory); Statuses filter (Active, Expiring, Invited, Suspended, Expired, Archived). Changing search/filters resets to page 1.

**Actions**: Export CSV → `GET /api/v1/platform/companies/export.csv?{filters}` (columns: code, legal_name, trading_name, abn_last3, state, plan, valid_from, valid_until, paid_stcs_mtd, service_fees_mtd_aud, status; audit `company.exported`); Add company → `/companies/new`; row → detail.

**States**: loading; no results → "No companies match these filters." + Btn link "Clear filters"; no companies → "No companies yet" + Btn primary "Add company"; error.

**Business rules**: BRD p.5 company lifecycle and advance warnings; p.13 keep search and filters when returning from a record.

---

### S04 — Company detail ("Bayline Solar")   (`/companies/:companyId`)
- **Sources:** `docs/design/screens/S04.html`; `…/S04_Bayline_Solar.jpg`; UI folder: no equivalent.
- **Purpose / users:** maintain one tenant's legal identity, primary administrator, time zone and subscription; see this month's usage; start lifecycle actions. View `platform.companies.view`; edit `platform.companies.manage`; lifecycle buttons `platform.companies.lifecycle`.
- **Breadcrumb title:** trading name ("Bayline Solar"). Sidebar active: Companies.

**Layout**
1. PageHeading h1 **"{tradingName}"**; p **"{code} / {State full name} / {Status label} since {statusSince, long date}"** ("AU-042 / Victoria / Active since 1 January 2026"; "Suspended since 30 November 2026"; "Invited on 15 December 2026").
2. Status Alert (above the grid, only when relevant): suspended → Alert r **"Access suspended"** "New assignments and paid exports are paused since {date}. Reason: {reason}."; expired → Alert r **"Subscription expired"** "Restricted mode: new assignments and exports are blocked until the subscription is renewed."; invited → Alert b **"Invitation pending"** "{email} hasn't activated their account. Sent {date}."; archived → Alert n **"Archived company"** "Records are read-only."
3. Grid `1.65fr | 1fr`.
   - **Left Panel** h2 **"Company and subscription"** + status Pill. Field grid (2 columns): "Legal name", "Trading name", "ABN", "State" (select), "Administrator", "Work email", "Subscription" (select), "Company time zone" (select), "Valid from" (date), "Valid until" (date). Footer `.between`: left lifecycle Btn (default **"Suspend access"** → `/companies/:companyId/suspend`, S23); right Btn primary `check` **"Save changes"**.
   - **Right stack**
     - DarkPanel: eyebrow **"{Month} usage"** ("December usage"); KeyValues **"Paid STCs"** 3,240; **"Usage rate"** A$0.40; **"Service fees"** A$1,296.00; **"Active seats"** "18 of 25"; Progress = activeSeats ÷ userLimit (72%); Btn sun `book-open` **"Open ledger"** → `/ledger?companyId=:companyId` (S14). Proposed (route exists): Btn link `sliders-horizontal` **"Adjust credits"** → `/companies/:companyId/credits/adjust` (S25), shown with `platform.credits.adjust`.
     - Panel h2 **"Company access"**: Item 1 — Mark g `user-2`, **{admin name}** ("Nina Patel"), small "Primary administrator", Pill (Active g / Invited b / Suspended r) → `/support-access?companyId=:companyId` (v3 href S20; support grants for this company are approved by this administrator). Item 2 — Mark y `calendar-clock`, **"Plan renewal"**, small "{validUntil long}" ("31 December 2026"), renewal countdown Pill ("14 days", §0.5) → `/plans?planId={planId}` (v3 href S05).

**Data**: `tenant.legalName`, `tenant.tradingName`, `tenant.abn` (shown masked "•• ••• ••• 042"), `tenant.state`, `primaryAdmin.fullName`, `primaryAdmin.email`, `subscription.planId`, `tenant.timezone`, `subscription.validFrom/validUntil` (`DD/MM/YYYY`), `tenant.status/statusSince`. Usage (`GET …/companies/:id/usage?month=YYYY-MM`): paid units and captured fees for the current month (platform time zone); usage rate = PV rate of the plan version active today (if PV ≠ battery: "PV A$0.40 • Battery A$0.35"); active seats = tenant users with active status; user limit = active plan version `userLimit`.

**Inputs**
| Field | Type | Validation / behaviour |
|---|---|---|
| Legal name | text | required, 2–160 |
| Trading name | text | required, 2–80; unique (case-insensitive) among non-archived tenants → "Another company already uses this trading name." |
| ABN | text, digits | optional ("where applicable", BRD p.5). Displays masked last 3 digits; focusing clears it to an empty input with placeholder "Enter all 11 digits to replace"; untouched = unchanged. 11 digits + ABN checksum → "Enter a valid 11-digit ABN." |
| State | select | required; 8 states/territories |
| Administrator | text | required 2–80; editable only while the admin is Invited (an active user owns their name) |
| Work email | email | required; changing it = change of primary administrator: sends a one-time invitation to the new address; the current administrator stays primary until the new one activates |
| Subscription | select (plans with an active or scheduled version) | required. Blocked if active seats exceed the new plan's user limit → "Bayline Solar has 18 active users; Starter allows 5." Plan change applies to quotes created after saving (no proration) |
| Company time zone | select | required; IANA Australian zones (Australia/Melbourne, Sydney, Brisbane, Adelaide, Darwin, Perth, Hobart, Broken_Hill, Lord_Howe, Eucla) |
| Valid from / Valid until | date `DD/MM/YYYY` | required; until ≥ from; until < today triggers confirm "Access will be restricted immediately." |

**Actions**
- **Save changes** → if Administrator/Work email, Subscription, Valid from or Valid until changed, Modal **"Reason for change"**: select (Renewal, Plan change, Correction, Customer request, Security, Other) + note (required for Other, ≤ 500) — BRD p.5 "Require a reason for access changes". Then `PATCH /api/v1/platform/companies/:companyId` (`If-Match`) `{company:{legalName,tradingName,abn?,state,timezone}, subscription?:{planId,validFrom,validUntil}, primaryAdmin?:{fullName,email}, reason?}` — one transaction. Success → Toast "{tradingName} updated" and navigate `/companies` (v3 href S03). Audit `company.updated`, `company.subscription.changed`, `company.primary_admin.changed`. Notification (outbox): email to the primary administrator when plan or validity changes; invitation email to a new administrator.
- **Lifecycle Btn** (left of footer, by display status; BRD p.5 "Invite, activate, suspend, renew, reactivate or archive"):
  - Active / Expiring → **"Suspend access"** → `/companies/:companyId/suspend` (S23).
  - Invited → **"Resend invitation"** → `POST …/companies/:id/invitations/resend` (previous link invalidated). Audit `company.invitation.resent`.
  - Suspended → **"Reactivate"** → Modal (reason required) → `POST …/companies/:id/reactivate`. Audit `company.reactivated`.
  - Expired or Expiring → additional Btn **"Renew"** → Modal (Plan, Valid until, reason) → `POST …/companies/:id/renew`. Audit `company.renewed`.
  - Suspended or Expired with no open jobs and no pending payments → Btn danger **"Archive company"** → Modal (reason; "Archived companies become read-only. Evidence and financial records are retained.") → `POST …/companies/:id/archive`; otherwise disabled with tooltip "Close open jobs and pending payments first."
- Open ledger / Adjust credits / Company access items → as in Layout.

**States**: loading; 404; 409 conflict; read-only for users without manage permission or archived tenants (inputs disabled, Save hidden); saving spinner; validation errors.

**Business rules**: BRD p.5 company lifecycle (legal and trading names, ABN where applicable, contact, initial admin, time zone, plan, start and end dates), expiry/suspension (advance warnings, restricted mode blocks new assignments and exports, pending uploads protected), "Revoke compromised users immediately"; p.4 no tenant evidence shown; prices apply prospectively (subscription change never re-prices existing quotes).

---
### S05 — Plans & pricing   (`/plans`, optional `?planId=`)
- **Sources:** `docs/design/screens/S05.html`; `…/S05_Plans_pricing.jpg`; UI folder `02-Super-Admin/04-Plans-Pricing.jpg`.
- **UI-folder differences:** table Plan | Fee per STC | Status with "Usage based — A$0.40 (proposed) — Active" and "Pilot — To be confirmed — Pending". **Decision:** v3 cards + price history; a plan with no active rate version shows fee **"To be confirmed"** and Pill y **"Pending"**; "(proposed)" corresponds to a Draft or Scheduled version in Price history.
- **Purpose / users:** compare subscription plans and their per-STC service fee; open fee editing. View `platform.plans.view`; Create/Edit `platform.plans.manage`.

**Layout**
1. PageHeading h1 **"Plans & pricing"**; p "Configure access, validity and charges for each subscription."; Btn primary `plus` **"Create plan"** → `/plans/new`.
2. Grid of plan cards (3 columns, wraps; one card per non-archived plan, ordered by `plan.displayOrder`). Card = Panel stack:
   - `.between`: h2 plan name ("Starter") + Pill n `building-2` **"{n} companies"**; when the plan has no active version also Pill y `clock-3` "Pending".
   - big rate in cents **"50¢"**; p **"per STC • A$0.50"**. If PV ≠ battery: big "40¢ / 35¢", p "PV / battery per STC • A$0.40 / A$0.35". No active version: big "—", p "To be confirmed".
   - KeyValues **"Users"** {userLimit}; **"Job types"** {"PV" | "PV + PVB"}; **"Renewal"** {"Monthly" | "Annual"}.
   - Btn `pencil` **"Edit pricing"** → `/plans/:planId/fee`. The **selected** plan's button uses primary style (design: Growth). Selection: click on the card body (not the button) sets `?planId=`; default = plan with the most companies.
3. Panel h2 **"Price history"** (small under heading: selected plan name). Table: **Plan version** ("Growth • v4") | **Effective from** ("01 Jan 2027") | **Rate per unit** ("A$0.40"; differing rates "PV A$0.40 • Battery A$0.35") | **Updated by** ("Ava Cooper") | **Status** (Scheduled b / Active g / Archived n / Draft y / Cancelled n). Sorted by version number descending. Row click → `/plans/:planId/fee?versionId=:versionId` (v3 `data-go="S06"`).

**Data**: `plan.name`, `plan.displayOrder`, companies = tenants whose current subscription is on the plan (excluding archived); active version (version effective today): `pvRateCents`, `batteryRateCents`, `userLimit`, `eligibleJobTypes` (`["pv"]` → "PV"; `["pv","pvb"]` → "PV + PVB"), `billingCycle`; history rows from `plan_versions` (`versionNo`, `effectiveFrom`, rates, `updatedBy.fullName`, status).

**API**: `GET /api/v1/platform/plans` (cards incl. counts and active/draft/scheduled version summaries); `GET /api/v1/platform/plans/:planId/versions`.

**States**: loading; no plans → Panel "No plans yet" p "Create the first plan before onboarding companies." + Btn primary "Create plan"; error; plan with no history → Price history "No price versions yet."

**Business rules**: BRD p.5 plan builder and unit pricing; p.12 (PV and battery rates may differ — pending decision, UI supports both); exactly one active version per plan on any date; versions are immutable once scheduled.

---

### S06 — Set the STC fee   (`/plans/:planId/fee`, `?versionId=`; create: `/plans/new`)
- **Sources:** `docs/design/screens/S06.html`; `…/S06_Set_the_STC_fee.jpg`; UI folder `04-Plans-Pricing.jpg` (fee shown as "A$0.40 (proposed)").
- **Purpose / users:** edit a plan's draft **rate version** (plan settings + PV and battery price per certificate), preview the fee, and schedule it. Permission `platform.plans.manage` (read-only with `view`). Breadcrumb "Set the STC fee"; sidebar Plans & pricing.
- **Which version is shown:** without `versionId`, the plan's open Draft; if none exists, the form is pre-filled from the active version and the first edit creates Draft v{next}. With `versionId`, that version (editable only when Draft). `/plans/new` shows the same layout for a new plan (Draft v1).

**Layout**
1. PageHeading h1 **"Set the STC fee"**; p **"{Plan name} / {Status} version {n} / AUD"** ("Growth / Draft version 4 / AUD"; "Growth / Scheduled version 4 / AUD"; new plan "New plan / Draft version 1 / AUD"). After autosave a Pill n `cloud-check` "Draft saved" appears beside the subtitle (same pattern as the job wizard).
2. Grid `1.55fr | 1fr`.
   - **Left Panel** h2 **"Plan settings"**. Field grid (2 columns): "Plan name"; "Validity" (select); "User limit"; "Included STCs"; "Effective from" (date); "Billing event" (select). **BRD p.5 additions** (same grid, after Billing event): "Renewal" (select); "Eligible job types" (multi-select); "Overage" (select); "Feature flags" (multi-select).
     h2 **"Price per certificate"**; Tile grid (2): Tile **"Cents"** (Mark g `coins`, small = PV rate in cents "40¢", trailing `circle-check` when selected) | Tile **"Australian dollars"** (Mark n `dollar-sign`, small "A$0.40"). Selected tile = `.tile.active` with Mark g; the other Mark n.
     Field grid (2): **"PV rate in cents"** | **"Battery rate in cents"** (labels become "PV rate in AUD" / "Battery rate in AUD" when the AUD tile is selected).
     Alert b `info` **"Preview before publishing"** "Only new quotes from the effective date use this version."
     Footer `.between`: Btn `arrow-left` **"Discard"**; Btn primary `arrow-right` **"Schedule rate"**.
   - **Right stack**
     - DarkPanel: eyebrow **"Fee preview • {pv + battery} STCs"** ("Fee preview • 219 STCs"); KeyValue **"{pv} PV × {pvRate}"** → amount ("65 PV × 40¢" → "A$26.00"); KeyValue **"{battery} battery × {batteryRate}"** → amount ("154 battery × 40¢" → "A$61.60"); KeyValue **"Included units"** → {includedUnits} ("0"); big total **"A$87.60"**; p "Illustrative fee before any separate tax." (Rates shown in the selected unit: "40¢" or "A$0.40".)
     - Panel h2 **"Publication impact"**: KeyValues **"Companies"** {n} (link → Modal "Affected companies"); **"Currency"** "AUD"; **"Existing payments"** "Unchanged"; **"Draft status"** ("Review needed" while any validation fails or the draft is unsaved; "Ready to schedule" when valid; "Scheduled" / "Active" / "Archived" for non-drafts).

**Inputs**
| Field | Type | Validation / options |
|---|---|---|
| Plan name | text | required, 2–40, unique among non-archived plans (case-insensitive). Stored on the version; becomes `plan.name` when the version activates |
| Validity | select | 1, 3, 6, **12**, 24 months (default subscription length for companies on this plan) |
| User limit | integer | required, 1–10,000. Non-blocking warning in Publication impact: "{n} companies exceed this limit" |
| Included STCs | integer | required, ≥ 0 (units included per subscription period) |
| Effective from | date `DD/MM/YYYY` | required; ≥ today (platform time zone) — prices apply prospectively; must not start on or inside another scheduled/active period of the same plan → 409 "Version 4 already starts on 01/01/2027." |
| Billing event | select | "First approved export" (only enabled option in the pilot); other options shown disabled with reason "Needs finance approval" (BRD p.12) |
| Renewal *(addition)* | select | Monthly, Annual |
| Eligible job types *(addition)* | multi-select | "PV", "PV + battery" (≥ 1). "Battery only", "Solar water heater" shown disabled: "Outside the pilot" (BRD p.2) |
| Overage *(addition)* | select | "Charge the plan rate per STC" (default), "Block exports until credits are purchased" |
| Feature flags *(addition)* | multi-select | options from `GET /api/v1/platform/feature-flags` (data-driven) |
| Price unit | Tile radio group | Cents (default) / Australian dollars. Switching converts displayed values; the stored value is always integer cents |
| PV rate / Battery rate | number | required, ≥ 0. Cents mode: whole number ≤ 100,000 → "Enter a whole number of cents". AUD mode: ≤ 2 decimals, ≤ 1,000.00 → "Fractional cents are not allowed". Negative → "Rate can't be negative" (BRD p.5 "Store whole cents and echo both units. Reject fractional cents") |

**Fee preview calculation** (client mirrors server, integer cents): sample quantities from platform setting `feePreviewSample` (seed PV 65, battery 154); included units reduce PV units first, then battery (proposed, see open questions); `fee = billablePv × pvRateCents + billableBattery × batteryRateCents`; 219 × 40¢ = 8,760¢ = **A$87.60** (BRD p.11, T10).

**Actions**
- **Autosave** (Draft only): field blur → `PATCH /api/v1/platform/plans/:planId/versions/:versionId` (`If-Match`). If no draft exists yet, the first change calls `POST /api/v1/platform/plans/:planId/versions {basedOnVersionId}` (creates Draft v{next}) and adds `?versionId=` to the URL. `/plans/new`: first save `POST /api/v1/platform/plans {name, …}` creates the plan (status draft) + Draft v1, URL → `/plans/:planId/fee`. Audit `plan.version.updated` / `plan.created`.
- **Discard** → no saved draft: navigate `/plans`. Saved draft: Modal **"Discard draft version {n}?"** "Saved changes to this draft will be deleted. Active and scheduled versions are not affected." Btn "Keep editing" / Btn danger "Discard draft" → `DELETE /api/v1/platform/plans/:planId/versions/:versionId` (Draft only) → `/plans`. Audit `plan.version.discarded`.
- **Schedule rate** → validate → Modal **"Schedule {Plan} version {n}"**: KeyValues Effective from, PV rate ("40¢ • A$0.40"), Battery rate, Included units; Table **"Affected companies ({n})"** (Company | State | Valid until) from `GET …/versions/:versionId/impact`; Textarea **"Change note"** (required, ≤ 500); Btn "Back" / Btn primary "Schedule rate" → `POST /api/v1/platform/plans/:planId/versions/:versionId/schedule {changeNote}` (`Idempotency-Key`) → status Scheduled → navigate `/plans` (v3 href S05), Toast "{Plan} version {n} scheduled for {effectiveFrom}". Audit `plan.version.scheduled` (before/after). Notification (outbox) to each affected company's primary administrator: "{Plan} plan price changes on {date}". (BRD p.5 "Preview affected companies before publication"; p.13 "Require a preview for changes affecting multiple companies".)
- **Companies** link → Modal **"Affected companies"** (same table, read-only).
- Non-draft version: inputs disabled; Alert n `lock` **"Version {n} is {status}"** "Published versions can't be edited. Create a new version to change prices." Footer: Btn `arrow-left` "Back" → `/plans`; Scheduled → Btn danger **"Cancel schedule"** → Modal (reason required) → `POST …/versions/:versionId/cancel` (audit `plan.version.cancelled`); Active/Archived → Btn primary `plus` **"Create new version"** → `POST …/versions {basedOnVersionId}`.

**States**: loading; validation errors (Draft status "Review needed"); overlap conflict shown as Alert r in Publication impact "Effective date overlaps version {n} ({date})"; read-only; saving; success.

**Business rules**: BRD p.5 plan builder (name the version, billing cycle, validity, user limit, included units, overage, feature flags, eligible job types; preview affected companies; prevent overlapping effective periods) and unit pricing (non-negative, cents or AUD, whole cents, echo both units, preview PV/battery/blended totals, prospective); p.12 a quote snapshots the rate version (existing quotes and payments unchanged). A scheduler job at 00:00 platform time activates Scheduled versions on their effective date and archives the superseded one.

---

### S07 — STC calculation rules   (`/stc-rules`; proposed deep link `/stc-rules/:ruleVersionId`)
- **Sources:** `docs/design/screens/S07.html`; `…/S07_STC_calculation_rules.jpg`; UI folder `02-Super-Admin/07-STC-Rules.jpg`.
- **UI-folder differences:** table Scheme | Version | Status with "PV — Not configured — Pending" and "Battery — Not configured — Pending". **Decision:** this is the **empty state** of the Rule library (no verified version for a technology).
- **Purpose / users:** author, test, review and publish versioned STC estimation rule parameters for PV and battery. View `platform.stc_rules.view`; edit `platform.stc_rules.edit`; approve `platform.stc_rules.approve`. Default selection on `/stc-rules`: newest Draft, else newest Active PV version.

**Layout**
1. PageHeading h1 **"STC calculation rules"**; p "Publish verified methods for estimating PV and battery quantities."; Btn primary `history` **"Review history"** → `/activity?module=stc_rules` (+ `&entityId=` for the selected version) (v3 href S18).
2. Tabs: **"Rule versions"** (on, `/stc-rules`) | **"Usage ledger"** (`/ledger`) | **"Fee settings"** (`/plans`; v3 pointed at S06, but fees are per plan).
3. Grid `1.55fr | 1fr`.
   - **Left Panel** h2 **"{Technology} rule • {status}"** ("Battery rule • draft"; "PV rule • v6 active").
     - Field grid (2): **"Technology"** (select: "Solar PV", "Solar battery"), **"Region"** (select: "Australia", or a state), **"Effective date"** (date), **"Reference"** (select reference source, "CER entitlements"). **BRD p.5/p.11 additions** in the same grid: **"Effective to"** (optional date), **"Rounding"** (select), **"Revision reason"** (select), checkbox **"Rounding confirmed against the reference"**.
     - Parameter tables (rendered generically from the method schema; editable inline in Draft; Btn link `plus` "Add row"; row remove icon `trash-2`):
       - Battery method "Capacity bands": Table **Usable capacity band** | **Factor share** | **Boundary test** — rows "0 to 14 kWh" 100% Matched; "Above 14 to 28 kWh" 60% Matched; "Above 28 to 50 kWh" 15% Review. The band label is generated from its bounds ("0 to {u} kWh" for the first, "Above {l} to {u} kWh" after). *(Addition, BRD p.11 "date band")*: Table **Installed from** | **Installed to** | **Factor** (unit label from the method schema) | **Boundary test**.
       - PV method "Postcode and date": Tables **Postcode zones** (Postcode from | Postcode to | Zone | Boundary test), **Zone ratings** (Zone | Rating | Boundary test), **Deeming period** (Installed from | Installed to | Years | Boundary test); valid input **"Maximum eligible capacity (kW)"**. Large tables paginate and accept "Import table CSV" (same validation as manual edits).
     - Alert (one of): y `clock-3` **"Publication locked"** "Confirm rule factors, rounding and all calculator fixtures." | g `circle-check` **"Ready for review"** "All calculator fixtures match. {n} reviewers required." | b `circle-dot` **"Awaiting review"** "{a} of {n} approvals recorded." | n `lock` **"Version {n} is {status}"** "Published versions are read-only. Create a new version to change this rule."
     - Footer `.between`: Btn **"View test results"**; Btn primary `save` **"Save draft"** (Draft only). When unlocked also Btn primary `send` **"Submit for review"**. A reviewer (not the author) viewing an In review version: Btn danger **"Return"**, Btn primary `check` **"Approve"**. Non-draft: Btn primary `plus` **"Create new version"**.
   - **Right stack**
     - Panel h2 **"Rule library"** (+ Btn link `plus` **"New version"**, addition): Items — Mark (PV g `sun`; battery y `battery`; superseded n `history`), **"{Technology} • v{n}"** ("PV • v6"), small method summary ("Postcode and date", "Capacity bands") or "Prior period" for superseded, status Pill (Active g / Draft y / In review b / Scheduled b / Archived n). Item click → `/stc-rules/:ruleVersionId` (loads it into the left panel; read-only unless Draft). Empty technology row (UI folder): Mark n, **"{Technology}"**, small "Not configured", Pill y "Pending".
     - Panel h2 **"Control checks"**: KeyValues **"Reviewers"** "{n} required" (setting `stcRuleRequiredReviewers`, seed 2); **"Missing rule"** "Block estimate" (fixed behaviour, display only); **"Revision reason"** {draft revision reason label, e.g. "Date change"}.

**Data**: `stc_rule_versions` (technology, versionNo, status, region, effectiveFrom/To, referenceSource.name, rounding, roundingConfirmed, revisionReason, methodCode), parameter child tables (`stc_rule_bands`, `stc_rule_date_bands`, `stc_pv_postcode_zones`, `stc_pv_zone_ratings`, `stc_pv_deeming_periods`), fixture results per boundary (`stc_rule_fixtures.lastStatus`), approvals.

**Inputs / validation**
- Technology: required; fixed after creation. Region: required. Effective date: required; for the same technology + region, effective periods `[from, to)` may not overlap a Scheduled/Active version → "Overlaps PV v6 (from 01/07/2026)". Effective to: optional, > from. Reference: required (managed list `GET /api/v1/platform/stc-rules/reference-sources`). Rounding: required — "Round down to whole STCs", "Round to nearest (half up)", "Round half to even". Revision reason: required — "Date change", "Factor change", "Boundary change", "Correction", "New region", "Other" (+ note).
- Capacity bands: first lower bound 0 inclusive; each lower = previous upper (exclusive); upper `numeric(7,2)` > lower; last upper = maximum eligible usable capacity; factor share 0–100% with ≤ 2 decimals; no gaps or overlaps; ≥ 1 band.
- Date bands: contiguous, inside the effective period; factor ≥ 0, ≤ 4 decimals.
- PV: postcodes are 4-character **text** (keep leading zeros, "0800"); ranges non-overlapping; zone integer; rating ≥ 0, ≤ 4 decimals; deeming years integer 1–15.
- Any parameter edit resets the affected fixture results to "Not run".

**Actions**
- **Save draft** → `PATCH /api/v1/platform/stc-rules/versions/:id` (`If-Match`) `{region,effectiveFrom,effectiveTo,referenceSourceId,rounding,roundingConfirmed,revisionReason,revisionNote,parameters}` → stay (v3 href S07), Toast "Draft saved". Audit `stc_rule.version.updated` (before/after parameters).
- **View test results** → Modal **"Calculator fixtures"**: Table **Name** | **Inputs** ("Usable 14.00 kWh • installed 01/05/2026") | **Expected** (reference result) | **Result** | **Status** (Matched / Mismatch / Not run). Footer: Btn link `plus` "Add fixture" (inline form: name, installation date, postcode (PV), capacity kW (PV) or usable kWh + configuration (battery), expected STCs, reference captured on, evidence note) → `POST …/versions/:id/fixtures`; Btn primary `play` **"Run tests"** → `POST …/versions/:id/test-runs` → refresh. A band's "Boundary test" = worst status of the fixtures at or adjacent to its bounds, and at the effective-date boundary (e.g. 30 Apr / 1 May 2026). (v3 href pointed at S19 reports.)
- **Submit for review** → `POST …/versions/:id/submit` → In review; notify users holding the approve permission. Audit `stc_rule.version.submitted`.
- **Approve** → `POST …/versions/:id/approvals {decision:"approve",comment?}`; **Return** → same with `decision:"return"`, comment required → back to Draft. The author cannot approve their own version (403 "You authored this version. Another reviewer must approve it."). When distinct approvals reach the setting, status → Scheduled (future effective date) or Active. Audit `stc_rule.version.approved|returned|published`.
- **New version** / **Create new version** → Modal **"New rule version"**: Technology, Based on (version select or "Blank"), Revision reason → `POST /api/v1/platform/stc-rules/versions` → `/stc-rules/:newId`.

**States**: loading; empty per technology (UI folder) → left panel Alert y **"No verified rule"** "Estimates for {technology} show "Estimate unavailable" and charging is blocked." + Btn primary "Create draft"; locked; ready; in review; read-only; error; conflict.

**Business rules**
- No regulatory value is hard-coded. The method code (calculation shape) is versioned code covered by fixtures; every factor, boundary, zone, deeming period and rounding mode is a published, versioned parameter entered from the reference source. Design values (100% / 60% / 15%, 14 / 28 / 50 kWh, 01/05/2026) are draft seed data, **unverified** until fixtures match (BRD p.11, p.18 scheme specialist).
- Unlock conditions: Draft; no validation errors; ≥ 1 fixture per band/date boundary and all Matched; rounding confirmed.
- The estimation service resolves the version by technology, region/postcode and **installation date** (active or superseded periods). No version, or an unverified one → **"Estimate unavailable"**, quote and checkout blocked (`422 estimate_unavailable`); never zero (BRD p.11). Superseded versions stay readable and keep serving installations inside their period ("Old calculations remain readable", T09).
- Each calculation stores inputs, reference source, rule version id + parameter hash, result per component, rounding detail, user and timestamp; a material job edit recalculates and stores a comparison with the old result (BRD p.11).

---

### S08 — Equipment catalogue   (`/catalogue`)
- **Sources:** `docs/design/screens/S08.html`; `…/S08_Equipment_catalogue.jpg`; UI folder `02-Super-Admin/06-Equipment-Catalogue.jpg`.
- **UI-folder differences:** columns Category | Manufacturer | Model | Rating | Approval, rows "Panel — Demo Solar — PV-500 — 500 W — Unverified", "Inverter — Demo Energy — INV-10 — 10 kW — Unverified", "Battery — Demo Storage — BAT-5 — 5 kWh — Unverified". **Decision:** v3 table; the UI-folder "Approval" value is the record's **verification status**, surfaced as Unverified / Pending verification in the Status column and the "Listing status" filter (BRD p.6 "Record source outages as pending verification").
- **Purpose / users:** the single platform catalogue that every company searches read-only when creating jobs. View `platform.catalogue.view`; Add/Edit `platform.catalogue.manage`; Import `platform.catalogue.import`.

**Layout**
1. PageHeading h1 **"Equipment catalogue"**; p "Manage the models that every company can select when creating a job."; actions Btn `download` **"Export CSV"**, Btn `upload` **"Import"** → `/catalogue/import`, Btn primary `plus` **"Add product"** → `/catalogue/new`.
2. Tabs with counts: **"All products {n}"** | **"Panels {n}"** | **"Inverters {n}"** | **"Batteries {n}"** (`?category=`). Counts reflect current search/filters except category.
3. Toolbar: SearchSlot **"Search manufacturer, brand, model or series"**; Filters **"Manufacturer"** (multi), **"Listing status"**, **"Expiry date"**.
4. Panel h2 **"Product listings"** + Btn link `history` **"Import history"** → `/activity?module=catalogue&action=import` (v3 href S18). Proposed addition (BRD p.6 "A missing model creates a request to the platform team"): Btn link `inbox` **"Model requests {n}"** → Modal (below).
   Table: **Manufacturer and model** (bold "{manufacturer} · {model}" e.g. "Aurora Works · AX-500"; small "{series} • {variant}") | **Category** | **Rating** | **Approved** | **Expires** | **Status** | **Action** (Btn link "Edit" → `/catalogue/:productId`). Row click → `/catalogue/:productId`.
5. Footer: small **"Showing {from}–{to} of {total} models"**; Btn "Previous" / "Next". Page size 25.

**Data**: current revision of each product: `manufacturer`, `model`, `series`, `variant`, `category` ("Panel" / "Inverter" / "Battery"); rating = Panel "{panelW} W" | Inverter "{nominalAcKw} kW AC" | Battery "{usableKwh} kWh usable"; `approvedOn`, `expiresOn` ("03 Jun 2028"); status.
**Status precedence**: Retired → Draft → Expired (`expiresOn < today`) → Unverified / Pending verification (`verificationStatus`) → Expiring (`expiresOn − today ≤ catalogueExpiringDays`, setting, default 90) → Active.

**Inputs**: search (debounce 300 ms; manufacturer, brand, model, series, listing ID); Manufacturer options `GET /api/v1/platform/catalogue/manufacturers`; Listing status: Active, Expiring, Expired, Unverified, Pending verification, Draft, Retired; Expiry date: "Any", "Expired", "Within 30 days", "Within 90 days", "Custom range" (two dates).

**Actions**
- Export CSV → `GET /api/v1/platform/catalogue/products/export.csv?{filters}` — UTF-8, the import template's columns, identifiers quoted as text (leading zeros kept). Audit `catalogue.exported`.
- Model requests Modal **"Model requests"**: Table Company | Requested model | Category | Requested | Status; row actions Btn link "Create product" (→ `/catalogue/new?requestId=`, prefilled) and Btn link danger "Decline" (reason required) → `POST /api/v1/platform/catalogue/model-requests/:id/decline`; resolving notifies the requesting company.

**States**: loading; no products → "No products yet" p "Import the CSV template or add a product." + Btn "Import" + Btn primary "Add product"; no results → "No models match your search." + Btn link "Clear filters"; error.

**Business rules**: BRD p.6 (create, edit, search, filter, export and retire models; all companies search the same published versions; a missing model cannot be typed into a live job as an approved item). The company job wizard reads `GET /api/v1/catalogue/products` (tenant, read-only: Active and not Retired; expired or unverified at the installation date show warnings) (C05 "Read-only catalogue — Maintained by Super Admin").

---

### S09 — Product details   (`/catalogue/:productId`; create `/catalogue/new`)
- **Sources:** `docs/design/screens/S09.html`; `…/S09_Product_details.jpg`; UI folder: no equivalent.
- **Purpose / users:** view and revise one catalogue record; each save creates a new immutable revision. View `platform.catalogue.view`; save `platform.catalogue.manage`.

**Layout**
1. PageHeading h1 **"Product details"**; p **"{Category} / {Model} / Catalogue record v{revisionNo}"** ("Panel / AX-500 / Catalogue record v3"; new: "New product / Draft").
2. Grid `1.6fr | 1fr`.
   - **Left Panel** h2 **"Identity and rating"**. Field grid (2): "Product type" (select), "Manufacturer", "Brand", "Series", "Model code", "Variant", type-specific rating fields, "Listing ID", "Approved on" (date), "Expiry date" (date), "Data source" (select), "Publication" (select). Footer `.between`: Btn `arrow-left` **"Cancel"** → `/catalogue`; Btn primary `arrow-right` **"Save revision"** (new record: **"Create product"**).
     Type-specific fields: Panel → **"Panel output (W)"**; Inverter → **"Nominal AC output (kW)"**, **"MPPT count"**, **"Permitted DC loading (%)"** (optional, verified sources only); Battery → **"Nominal capacity (kWh)"**, **"Usable capacity (kWh)"**, **"Module count"**, **"Supported configuration"**, **"Serial unit"** (Module / System).
   - **Right stack**
     - Photo (height 207 px): product image of the revision if present (signed URL); otherwise a neutral placeholder (Mark n `image`, small "No product image"). Optional Btn link "Replace image" (PNG/JPEG ≤ 5 MB).
     - Panel h2 **"Revision history"**: KeyValues **"Last verified"** ("15 Dec 2026"; none → red text "Not verified"); **"Used on"** ("81 jobs" = job equipment snapshots across all tenants, count only); **"Revision"** ("3"). Additions: Btn link "View revisions" → Modal Table Revision | Saved | By | Change note | Changed fields; Btn link `badge-check` "Mark verified" → Modal (Verified on, source reference) → `POST …/products/:id/verify`.
     - Alert y `clock-3` **"Protect existing jobs"** "Saving creates a new version. Retire this record to stop new selections."

**Inputs**
| Field | Rules |
|---|---|
| Product type | required; Panel, Inverter, Battery; locked once used on a job (tooltip "Used on {n} jobs") |
| Manufacturer, Brand | required, 1–80; stored exactly as typed |
| Series / Variant | optional, ≤ 40 |
| Model code | required, ≤ 60; exact text (leading zeros, hyphens, case preserved — BRD p.6) |
| Candidate key | (type, manufacturer, model, variant) unique using a normalised comparison (trim, case-insensitive) → "A {type} with this manufacturer, model and variant already exists." + link |
| Listing ID | required when Publication = Active; unique across products → "Listing ID {id} is already used by {manufacturer} {model}." |
| Panel output (W) | > 0, ≤ 1,000, ≤ 1 decimal |
| Nominal AC output (kW) | > 0, ≤ 200, ≤ 3 decimals; MPPT count integer 1–12; Permitted DC loading 100–200% (optional) |
| Nominal / Usable capacity (kWh) | > 0, ≤ 1,000, ≤ 2 decimals; usable ≤ nominal → "Usable capacity can't exceed nominal capacity."; Module count integer ≥ 1; Supported configuration ≤ 120; Serial unit required |
| Approved on / Expiry date | `DD/MM/YYYY`; required for Active; expiry > approved |
| Data source | Product register, Manufacturer datasheet, CSV import, Manual entry, Demo only |
| Publication | Draft, Active, Retired. Active with expiry < today → "This listing has expired. Retire it or update the expiry date." Retired → Modal reason (required) |

**Actions**
- **Save revision** → `POST /api/v1/platform/catalogue/products/:productId/revisions` (`If-Match: {revisionNo}`) `{fields…, changeNote?}` → 201 `{revisionNo}` → navigate `/catalogue` (v3 href S08), Toast "{model} saved as revision {n}". Retire via Publication = Retired → `POST …/products/:productId/retire {reason}`. Audit `catalogue.product.revised` (diff), `catalogue.product.retired`.
- **Create product** → `POST /api/v1/platform/catalogue/products` → `/catalogue`. Audit `catalogue.product.created`. When opened from a model request, the request is linked (status created) and the company notified.
- **Cancel** → `/catalogue` (unsaved-changes guard).

**States**: loading; 404; read-only without manage permission; retired → Alert n **"Retired on {date}"** "Companies can no longer select this model. Existing jobs keep their snapshot."; 409 stale revision → Alert y "This product was updated (revision {n}) after you opened it."; validation; success.

**Business rules**: BRD p.6 product identity (category, manufacturer, brand, series, exact model and variant, listing ID, source, approval and expiry dates, status, effective version, last verification), technical fields with units, revision (candidate key; conflicts resolved by listing ID; retire instead of deleting used records; revalidate at the actual installation date and flag stale snapshots), source control (an imported row is not eligible until listing and date are confirmed). Job equipment lines store the `productRevisionId` snapshot; new revisions never change existing jobs.

---

### S10 — Import equipment   (`/catalogue/import`, `/catalogue/import/:importId`; next `/catalogue/import/:importId/confirm` = S24)
- **Sources:** `docs/design/screens/S10.html`; `…/S10_Import_equipment.jpg`; UI folder: no equivalent.
- **Purpose / users:** upload a CSV, map columns, preview inserts / revisions / unchanged / blocked rows, export row errors, then continue to confirmation. Permission `platform.catalogue.import`.

**Layout** (designed state = validated batch with blocked rows)
1. PageHeading h1 **"Import equipment"**; p "Upload a CSV file, resolve conflicts and confirm what will be published."; Btn `file-down` **"CSV template"**.
2. DropZone: icon `cloud-upload`; h2 **"{fileName}"** ("equipment-december.csv"); small **"{rows} rows • {n} product types • columns matched"** ("104 rows • 3 product types • columns matched"). Empty state: h2 "Drop a CSV file here or browse", small "UTF-8 CSV • up to 5,000 rows • template columns". Click or drop accepts a file.
3. KPI grid (4): **"New products"** (Mark g `plus`) big 82, small "Ready to insert" | **"Revisions"** (Mark b `history`) 16, "Same listing ID" | **"Unchanged"** (Mark n `copy`) 4, "No action needed" | **"Blocked"** (Mark r `alert-circle`) 2, "Resolve before import".
4. Panel h2 **"Rows needing attention"** + Btn `download` **"Export errors"**. Table **Row** | **Model** | **Column** | **Problem** | **Correction** — e.g. "17 | AX-500 | listing_id | Duplicate entry | Keep one approved row"; "89 | BC-5 | usable_kwh | Value exceeds nominal | Check data source". Paginated (25).
5. Footer `.between`: Btn **"Cancel"**; Btn primary `upload` **"Upload corrected CSV"** (blocked > 0) or Btn primary `arrow-right` **"Continue to confirmation"** (blocked = 0).

**Column mapping state** (headers differ from the template): Alert y **"Match the columns"** "{n} columns weren't recognised." + Table **File column** | **Sample value** | **Catalogue field** (select of template fields or "Ignore"); Btn primary "Apply mapping" → `PUT /api/v1/platform/catalogue/imports/:importId/mapping {columns}` → revalidate.

**Template columns** (`docs/reference/Equipment_template.csv`): `category, manufacturer, brand, series, model, variant, listing_id, panel_w, nominal_ac_kw, mppt_count, nominal_kwh, usable_kwh, serial_unit, approved_on, expires_on, source, verified_on, status, version`. Every value is parsed as text first; dates ISO `YYYY-MM-DD`.

**Row validation** (server; one outcome per row)
- Match an existing product by `listing_id`, else by candidate key. No match → **insert**; match with changed fields → **revision**; identical → **unchanged**.
- **Blocked** when: a required column is missing for the category; wrong type/unit or bad date ("Use YYYY-MM-DD"); duplicate `listing_id` or candidate key inside the file ("Duplicate entry" / "Keep one approved row"); `listing_id` belongs to a different candidate key ("Listing ID belongs to another model"); `usable_kwh > nominal_kwh` ("Value exceeds nominal" / "Check data source"); `expires_on ≤ approved_on`; status Active with `expires_on < today` ("Listing expired" / "Import as Retired or update the expiry date"); `version` given and ≠ current revision ("Based on revision {x}; current is {y}" / "Export the latest catalogue and reapply your changes").
- Rows whose `source` is "Demo only" or without `verified_on` import as **Unverified**.

**Actions**
- Choose/drop file → `POST /api/v1/platform/catalogue/imports` (multipart `file`) → 201 `{importId:"EQ-104",status:"validating"}` → navigate `/catalogue/import/EQ-104`; poll `GET …/imports/:importId` every 2 s until not `validating` (DropZone shows Progress + small "Checking {n} rows…"). Audit `catalogue.import.uploaded` (file name, SHA-256 source hash, counts).
- **CSV template** → `GET /api/v1/platform/catalogue/imports/template.csv`.
- **Export errors** → `GET …/imports/:importId/errors.csv` (row, model, column, problem, correction, original value). Audit `catalogue.import.errors_exported`.
- **Upload corrected CSV** → file picker → `POST /api/v1/platform/catalogue/imports {file, supersedesImportId}` → previous batch becomes `superseded`; if the new batch has 0 blocked rows → `/catalogue/import/:newId/confirm` (v3 href S24), else show the new batch here.
- **Continue to confirmation** → `/catalogue/import/:importId/confirm` (S24 commits with `POST …/imports/:importId/commit`, once, idempotent).
- **Cancel** → `DELETE /api/v1/platform/catalogue/imports/:importId` (status cancelled; file kept for audit) → `/catalogue`. Audit `catalogue.import.cancelled`.

**States**: empty; uploading/validating; mapping required; blocked (design); ready (Blocked 0 → panel shows Alert g `circle-check` **"All rows passed validation"** "{n} new, {r} revisions and {u} unchanged rows are ready to confirm."); already imported (same source hash as a committed batch) → Alert r **"Already imported"** "This file matches batch {id} published on {date}. Nothing new to import." (T02 replay); unreadable file → Alert r **"We couldn't read this file"** "Save it as a UTF-8 CSV with a header row."; > 5 MB or > 5,000 rows → Alert r "Split the file into batches of up to 5,000 rows."; error.

**Business rules**: BRD p.6 import/export (download the template, map columns, check types, dates and duplicate identities, show inserts, revisions, unchanged and blocked rows, export row errors, commit once, retain source hash and change log), revision and source control; p.15 `POST /catalogue/imports` "Preview before commit. Unique source hash and version."; T02 (only the approved batch is published; replay does not duplicate models).

---

### S11 — Task library   (`/tasks`, optional `?stage=`)
- **Sources:** `docs/design/screens/S11.html`; `…/S11_Task_library.jpg`; UI folder: `02-Super-Admin/08-Checklist-Templates.jpg` is assigned to another group but maps here — its table Template | Items | Status ("PV — 8 — Draft", "PVB — 10 — Draft") is covered by the "Checklist templates" panel (item counts appear in S13 and in the templates API).
- **Purpose / users:** the global library of checklist templates (one per job type, versioned) and the task definitions they contain. Only Super Admin can edit (BRD p.1 core decision, p.4). View `platform.tasks.view`; Create/Edit `platform.tasks.edit`. Company sessions calling any `/platform/...` task endpoint get 403 (BRD p.4 control test, T01).

**Model used by S11–S13** (see Entities): `checklist_templates` (e.g. "PV installation" → job type PV; "Solar and storage" → PVB) → `checklist_template_versions` (v4 published, v5 draft…) → items referencing **task definition versions**. Task definitions have a stable code (e.g. `BAT-03`) and immutable published versions; editing inside a draft template creates/edits a **draft definition version** used by that draft only. Route param `:templateId` = **checklist template version id** (each row of "Checklist templates" is a version).

**Layout**
1. PageHeading h1 **"Task library"**; p "Publish standard tasks for all companies. Only Super Admin can edit this library."; Btn primary `plus` **"Create task"**.
2. Panel h2 **"Checklist templates"** + Btn link `eye` **"Preview checklist"** → `/tasks/:templateId/preview` of the newest Draft (else newest Published). Table: **Template** ("Solar and storage") | **Applies to** ("PV" / "PVB") | **Stages** (count of distinct capture stages: Arrival, Baseline, Equipment, Installation, Storage, Completion → PV 5, PVB 6) | **Version** ("v5") | **Last change** ("17 Dec 2026") | **Status** (Published g / Scheduled b / Draft y / Archived n). Sorted by template then version desc. Row click → `/tasks/:templateId/preview` (v3 `data-go="S13"`).
3. Panel h2 **"Task definitions"** + Btn `list-filter` **"All stages"** (Popover: All stages, Arrival, Baseline, Equipment, Installation, Storage, Completion, Field handoff, Correction, Signatures, Documents, Office review, Export). Table: **Task code** ("ARR-01") | **Task name** ("Selfie with letterbox") | **Stage** ("Arrival") | **Assigned role** (first allowed role; tooltip lists all) | **Required quantity** ("1 per installer", "1 per panel", "1 per module") | **Action** (Btn link "Edit"). Row/Edit → `/tasks/:draftTemplateId/definitions/:definitionId` (v3 `data-go="S12"`). Shows the latest version of each definition (draft if one exists, else published), ordered by display order.

**Actions**
- **Create task** → exactly one Draft template version exists → `/tasks/:draftId/definitions/new`; several → Modal **"Add a task to which draft?"** (radio list "Solar and storage • v5 draft") → continue; none → Modal **"Start a new draft"** (select template; "Based on the latest published version") → `POST /api/v1/platform/checklist-templates/:templateFamilyId/versions {basedOnVersionId}` → `/tasks/:newDraftId/definitions/new`. Audit `task_template.version.created`.
- **Edit** → if a Draft template version contains the definition → open there; otherwise Modal **"Start a new draft to edit {code}"** (choose among templates that include it) → create draft → open.
- Stage filter → `GET /api/v1/platform/task-definitions?stage=` (URL `?stage=`).

**States**: loading; no templates (fresh install) → "No checklist templates yet" + Btn primary "Create task" (starts Draft v1 of a seeded template family); no definitions for the stage → "No tasks in this stage."; error; 403 for tenant sessions.

**Business rules**: BRD p.6 task definition, template publication and instantiation (companies select assignees and due times only; they cannot add, remove, rename, waive or reorder global requirements); p.15 `POST /templates/{id}/publish`.

---

### S12 — Task definition   (`/tasks/:templateId/definitions/:definitionId`; create `/tasks/:templateId/definitions/new`)
- **Sources:** `docs/design/screens/S12.html`; `…/S12_Task_definition.jpg`; UI folder: no equivalent.
- **Purpose / users:** edit one task definition inside a Draft template version (capture rules, quantity rule, location and correction policy, dependencies). Permission `platform.tasks.edit`; read-only when the template version is not Draft.

**Layout**
1. PageHeading h1 **"Task definition"**; p **"{Template name} / {Status} v{n} / Shared across all companies"** ("Solar and storage / Draft v5 / Shared across all companies").
2. Grid `1.6fr | 1fr`.
   - **Left Panel** h2 **"Capture rules"**. Field grid (2): "Task name" ("Battery serials"), "Task code" ("BAT-03"), "Job type" (select, "PV + battery"), "Stage" (select, "Storage"), "Allowed role" (multi-select shown joined, "Technician / Installer"), "Evidence" (select, "Barcode or QR + photo"), "Quantity rule" (select, "One per module"; + number "Minimum count" when "Fixed minimum"), "Required before" (select, "Field submission"), "Site radius" ("50 metres"), "GPS accuracy limit" ("20 metres"). **BRD p.6 addition:** "Display order" (integer). Field grid (1): "On-screen instruction" (textarea, "Scan every module label while the serial is visible."), "Correction policy" (select, "Keep original image and require reason"). Footer `.between`: Btn `arrow-left` **"Cancel"** → `/tasks`; Btn primary `arrow-right` **"Preview task"**.
   - **Right stack**
     - DarkPanel: eyebrow **"Example • {n} {unit plural}"** ("Example • 6 modules"; n from the template's preview sample for the quantity basis; fixed rules → "Example • 1 photo"); KeyValues **"Captured"** "{n−1} of {n}" ("5 of 6"; fixed 1 → "0 of 1"), **"Missing"** "1", **"Stage"** {stage}; Progress (n−1)/n (83%); Btn sun `smartphone` **"View mobile task"** → Modal **"Mobile preview"**: 390 px phone frame rendering the field-app task card (title, "{n−1} of {n} synced", slot list "Module 01 … 06" with the last row red "Missing", instruction text) — the same component as M10. (v3 href M10.) Illustration only; computed client-side from the definition.
     - Panel h2 **"Dependencies"**: Items — task dependency: Mark g `scan`, **{dependency name}** ("Module label"), small {code} ("BAT-02"), Pill g `circle-check` "Required" (or n "Optional") → `/tasks/:templateId/definitions/:depDefinitionId`; check dependency: Mark g `shield`, **"Serial check"**, small "Exact match", Pill g "Required". **Addition (BRD p.6 "dependencies"):** Btn link `plus` **"Add dependency"** → Modal: Type (Task | Check), Task (select from the same template version, excluding itself) or Check ("Exact serial match", "Unique within model scope", "Readable label"), Required (toggle) → saved with the definition; each Item has a "Remove" link (draft only).
     - Alert b `info` **"Version control"** "Publication affects new jobs only. Existing evidence stays on its original checklist."

**Inputs**
| Field | Options / validation |
|---|---|
| Task name | required, ≤ 60 |
| Task code | required, `^[A-Z]{2,4}-\d{2}$`, unique across the library; immutable after first publication (disabled, tooltip "Codes can't change after publication") |
| Job type | "PV", "PV + battery", "PV and PV + battery"; must include the template's job type → "This template is for PV + battery jobs." |
| Stage | Arrival, Baseline, Equipment, Installation, Storage, Completion, Field handoff, Correction, Signatures, Documents, Office review, Export; Storage requires PV + battery |
| Allowed role | ≥ 1 of Any assigned field user, Installer, Technician, Designer, Electrician, Field lead, Reviewer, Authorised company user, Customer (platform role types, not company custom roles; company roles map onto these types). *Addition:* checkbox **"Requires an authorised person"** (Task matrix "Authorised installer or electrician") — assignment then checks the person's recorded accreditation |
| Evidence | Photo, Selfie with property identifier, Barcode or QR + photo, Location check, Document upload, Signature and consent, Review decision |
| Quantity rule | One per job, One per installer, One per panel, One per inverter, One per battery system, One per module, One per distinct model, One per required board, Fixed minimum (1–50), When separately required. "Impossible counts" rejected: per module / per battery system need PV + battery; per installer needs Installer among allowed roles; per required board needs Photo or Document upload evidence |
| Required before | Field submission, Office approval, Final export |
| Site radius | integer metres 10–1,000 (default = platform setting, seed 50); shown only for location-bearing evidence (photo, selfie, scan, location check) |
| GPS accuracy limit | integer metres 1–200 (default seed 20), ≤ site radius → "Accuracy limit can't exceed the site radius." |
| Display order | integer ≥ 1; unique within the template version (server re-sequences on save) |
| On-screen instruction | required, ≤ 280 |
| Correction policy | Keep original image and require reason; Retake only while the stage is underway; No retake — escalate to compliance review; Replace document and keep previous versions |
| Dependencies | target must be in the same template version and applicable to its job type; no cycles (server DAG check over the whole version) → Alert r "Dependency cycle: BAT-03 → BAT-02 → BAT-03" |

**Actions**
- **Preview task** → existing: `PATCH /api/v1/platform/checklist-templates/versions/:templateId/definitions/:definitionId` (`If-Match`); new: `POST …/versions/:templateId/definitions` → on success navigate `/tasks/:templateId/preview` (v3 href S13); on 422 stay with field errors. First edit of a published definition inside this draft creates its draft definition version (copy-on-write). Audit `task_definition.version.updated|created` (before/after).
- **Cancel** → `/tasks` (unsaved-changes guard).

**States**: loading; read-only (template version not Draft) → inputs disabled + Alert n `lock` **"{Status} v{n} is locked"** "Start a new draft to change this task." + Btn primary "Start draft v{next}"; 404; validation; conflict.

**Business rules**: BRD p.6 task definition (code, label, instructions, display order, job type, stage, evidence type, role, minimum or per-unit count, dependencies, location policy, correction policy; reject cycles and impossible counts) and quantity rule (six modules → six distinct serial slots; five scans leave one red alert; inapplicable rows show "Not required" with a reason; 0/0 never looks successful); p.9 the 50 m radius and 20 m accuracy are configurable pilot values; p.8 camera-only site evidence (no gallery import); p.4 only Super Admin authors tasks.

---

### S13 — Preview checklist   (`/tasks/:templateId/preview`, optional `?panels=&inverters=&modules=&installers=`)
- **Sources:** `docs/design/screens/S13.html`; `…/S13_Preview_checklist.jpg`; UI folder: none (08 "Items" count = generated requirement count here).
- **Purpose / users:** show the requirements a template version generates for a realistic sample job, validate it, and publish it to all companies. View `platform.tasks.view`; publish `platform.tasks.publish`.

**Layout**
1. PageHeading h1 **"Preview checklist"**; p **"{Template name} / v{n} {status} / {panels} panels, {inverters in words} inverter(s) and {modules in words} battery modules"** ("Solar and storage / v5 draft / 22 panels, one inverter and six battery modules"; PV templates omit the battery part). Sample defaults come from `templateVersion.previewDefaults` (seed 22 / 1 / 6, installers 1). **BRD p.6 addition** ("Preview PV and PVB with realistic quantities"): Btn link `sliders-horizontal` **"Change sample"** → Modal with integers Panels (1–200), Inverters (1–10), Battery modules (0–50, PVB only), Installers (1–5) → updates the query string.
2. Grid `1.6fr | 1fr`.
   - **Left Panel** h2 **"Generated requirements"**: one Item per generated requirement in display order — Mark b with the definition's preview icon (seed: `camera`, `scan`, `zap`, `battery`, `images`, `user-check`, `signature`), **label**, small role text, Pill b `circle-dot` **"{qty} {noun}"**. Design rows: "Arrival • property and installer" — Installer — "3 photos"; "Panel serials" — Technician — "22 scans"; "Mid-stage • racking selfie" — Installer — "1 photo"; "Inverter label and serial" — Installer — "1 scan"; "Module serials" — Technician — "6 scans"; "Installed system and labels" — Installer — "4 photos"; "Completion selfie" — Installer — "1 photo"; "Declarations" — "Professionals, then customer" — "4 signers". Definitions sharing an optional `previewGroup` label are merged into one line (quantities summed); otherwise one line per definition. Inapplicable lines: Pill n `minus` "Not required" + small reason. Item click → `/tasks/:templateId/definitions/:definitionId` (first definition of the group).
   - **Right stack**
     - Panel h2 **"Publication"**: KeyValues **"Scope"** "All companies"; **"Start date"** {effectiveFrom, "01 Jan 2027"}; **"Open jobs"** "Unchanged"; **"Dependencies"** "Passed" (or red "{n} problems").
     - Alert g `circle-check` **"Checklist validated"** "All required roles, dependencies and quantities are defined." — or Alert r `alert-circle` **"Checklist can't be published"** with a linked list of problems ("BAT-03 depends on BAT-02, which isn't in this version").
     - Btn primary `check` **"Publish version {n}"** (Draft only; disabled when validation fails); Btn `pencil` **"Edit task"** → the definition the user came from (router state), else the first definition with a problem, else `/tasks` (v3 href S12).
     - Published (latest) version: replace both with Btn primary `plus` **"Create draft v{next}"** → `POST …/checklist-templates/:templateFamilyId/versions {basedOnVersionId}` → `/tasks/:newId/preview`. Archived/Scheduled: read-only, Btn "Back to library".

**Data**: `POST /api/v1/platform/checklist-templates/versions/:templateId/preview {panels,inverters,batteryModules,installers}` → `{requirements:[{definitionIds,label,roleLabel,quantity,noun,icon,applicable,reason}], validation:{passed,problems:[{definitionId,code,message}]}, itemCount, stageCount}`. Quantity per rule: per panel × panels, per inverter × inverters, per module × modules, per installer × installers, per job = 1 (each signature definition SIG-01…04 is one per job; grouped as "Declarations" they show "4 signers").

**Actions**
- **Publish version {n}** → Modal **"Publish {template} version {n}"**: KeyValues Scope "All companies", Open jobs "Unchanged — existing jobs keep v{published}"; Field **"Effective from"** (date ≥ today, default the version's start date); Textarea **"Change note"** (required, ≤ 500); summary **"Changes since v{n−1}: {a} added, {c} changed, {r} removed"** (expandable list); Btn "Back" / Btn primary "Publish version {n}" → `POST /api/v1/platform/checklist-templates/versions/:templateId/publish {effectiveFrom,changeNote}` (`Idempotency-Key`) → navigate `/tasks` (v3 href S11), Toast "{template} v{n} published for all companies from {date}". Status = Scheduled until the effective date, then Published; the previous version becomes Archived at that moment. Audit `task_template.version.published` (author, approver, change note). Notification (outbox) to every company's administrators: "New {template} checklist from {date}".
- Approver rule: the publisher is the recorded **approver** and must differ from the draft's author → 403 `approver_is_author`; the button then shows disabled with reason "You authored this draft. Another Super Admin must publish it." and Btn link "Request approval" → `POST …/versions/:templateId/approval-requests` (notifies other platform admins).
- **Change sample** / item clicks / **Edit task** → as above.

**States**: loading; validation failed; read-only; another version already scheduled for this template → 409 "v{n} is already scheduled from {date}."; success.

**Business rules**: BRD p.6 template publication (preview PV and PVB with realistic quantities; publish an effective version for all companies; record author, approver and change note; existing jobs retain their version unless a reviewed migration records the difference) and instantiation (tasks are materialised once from the version effective when the job is assigned, `POST /jobs/{id}/assignments`, BRD p.15); p.10 professional signatures first, then the customer; T01 (both companies get the same version for new jobs; earlier jobs keep theirs; company authoring fails).

---

### UI-03 — Users & access   (`/users`, `?tab=platform|company-admins`)  *(UI-folder page, no v3 screen)*
- **Sources:** UI folder `02-Super-Admin/03-Users-Access.jpg` — table User | Role | Status with "Demo Admin — Platform administrator — Active" and "Company Admin — Tenant administrator — Active". No v3 HTML/JPEG; built with v3 patterns from S03 (directory table), C24 (people table, seat pill) and S22 (one-time invitation copy).
- **Purpose / users:** manage platform team accounts (invite, platform role, MFA reset, sessions, suspension) and review company administrators across tenants (status, MFA, last sign-in; emergency suspension/session revocation). Super Admin does **not** manage company custom roles or ordinary company users (Company Admin owns them; BRD p.4). View `platform.users.view`; actions `platform.users.manage`. Breadcrumb "Users & access"; sidebar Users & access.

**Layout**
1. PageHeading h1 **"Users & access"**; p "Manage platform administrators and review company administrator access."; Btn primary `user-plus` **"Invite administrator"** (platform tab only).
2. Tabs: **"Platform team {n}"** | **"Company administrators {n}"**.
3. Toolbar: SearchSlot "Search name or email" (company tab: "Search name, email or company"); Filters "All roles" (platform tab) / "All companies" (company tab), "All statuses", "MFA".
4. **Platform team** Panel h2 **"Platform team"** + Pill g `circle-check` "{n} active". Table: **Name** (bold full name; small email) | **Role** ("Platform administrator") | **MFA** (Pill "Enrolled" g `shield-check` / "Not enrolled" r `alert-circle`) | **Last sign-in** ("17 Dec • 09:12 AEDT"; never → "—") | **Status** (Active g / Invited b / Suspended r) | **Action** (Btn link "Manage"). Row → Modal **"Manage access"**.
5. **Company administrators** Panel h2 **"Company administrators"**. Table: **Name** (bold; small email) | **Company** (trading name; small code) | **Role** ("Company Admin"; small "Primary administrator" when primary) | **MFA** | **Last sign-in** | **Status** | **Action** (Btn link "View"). Row → Modal **"Company administrator"**.
6. Footer: small "Showing {from}–{to} of {total} users"; Previous / Next.

**Modals**
- **Invite administrator**: Fields "Full name" (required 2–80), "Work email" (required, unique among users with platform membership), "Platform role" (select from `GET /api/v1/platform/roles`), "Message" (optional ≤ 300); Alert b `info` **"One-time invitation"** "The new administrator sets a password and enrols in multi-factor authentication."; Btn "Cancel" / Btn primary `send` **"Send invitation"** → `POST /api/v1/platform/users/invitations` → row appears as Invited; Toast "Invitation sent to {email}". Audit `platform_user.invited`.
- **Manage access** (platform user): KeyValues Email, Role (select when permitted), MFA ("Enrolled since 02 Feb 2026"), Last sign-in, Active sessions ({n}), Invited by / on. Buttons: Btn primary "Save role" (reason required) → `PATCH /api/v1/platform/users/:userId {platformRoleId, reason}`; Btn "Resend invitation" (Invited) → `POST …/users/:userId/invitations/resend`; Btn "Reset MFA" (reason) → `POST …/users/:userId/mfa/reset` (user must re-enrol at next sign-in; sessions revoked); Btn "Revoke sessions" → `POST …/users/:userId/sessions/revoke {reason}`; Btn danger "Suspend access" / "Reactivate" (reason required) → `POST …/users/:userId/suspend|reactivate`. Audit `platform_user.role_changed|mfa_reset|sessions_revoked|suspended|reactivated`.
- **Company administrator**: KeyValues Company (link → `/companies/:companyId`), Role, Primary administrator (Yes/No), MFA, Last sign-in, Status. Buttons: "Resend invitation" (Invited primary admin) → `POST /api/v1/platform/companies/:companyId/invitations/resend`; Btn danger "Revoke sessions" and Btn danger "Suspend user" (security use only; reason required; Alert y "Use this only for a compromised account. The company's other administrators are notified.") → `POST /api/v1/platform/users/:userId/sessions/revoke` / `…/suspend`. No role editing, no view of the company's other users or jobs.

**States**: loading; empty platform tab impossible (at least the signed-in user); company tab empty → "No company administrators yet."; no results; error; 409 `last_platform_admin` → Alert r "At least one active platform administrator is required."; self-protection → own row cannot be suspended or demoted (buttons disabled, tooltip "You can't change your own access").

**Business rules**: BRD p.4 (invite by verified email; activation required; never send a reusable password; session revocation on removal; MFA for administrators p.13); p.5 "Revoke compromised users immediately"; tenant data minimisation (only administrator rows are visible cross-tenant).

---

### UI-05 — Transactions   (`/transactions`, `?tab=all|attention&status=&companyId=&type=&from=&to=`)  *(UI-folder page, no v3 list screen; detail = S16 `/transactions/:transactionId`)*
- **Sources:** UI folder `02-Super-Admin/05-Transactions.jpg` — table Reference | Amount | Status with "DEMO-001 — A$87.60 — Paid" and "DEMO-002 — A$65.60 — Pending". Built with v3 patterns from S14 (ledger table, KPI row, filters) and S15 ("Payment events", "Unmatched events"); rows open S16.
- **Purpose / users:** cross-tenant list of payment attempts, captured charges, credit purchases and refunds, plus the reconciliation queue for failed and unmatched provider events (BRD p.5 gateway "inspect event history and reconcile charges and refunds"; p.12 "route unmatched payments to a reconciliation queue"). View `platform.transactions.view`; reconciliation actions `platform.reconciliation.manage`. Breadcrumb "Transactions"; sidebar Transactions.

**Layout**
1. PageHeading h1 **"Transactions"**; p "Review payments, refunds and failed attempts across all companies."; actions Btn `calendar-days` "{range}" (date-range Popover, default month-to-date), Btn `download` **"Export CSV"**.
2. KPI grid (4): **"Captured"** (Mark g `wallet`) "A$33,056" small "{n} payments"; **"Refunded"** (Mark b `undo-2`) "A$640" small "{n} refunds"; **"Net receipts"** (Mark y `wallet`) "A$32,416" small "Captured less refunds"; **"Needs attention"** (Mark r `alert-circle`) {n} small "{f} failed • {u} unmatched".
3. Tabs: **"All transactions {n}"** | **"Needs attention {n}"**.
4. Toolbar: SearchSlot "Search reference, company or provider ID"; Filters "All companies", "All types" (Export payment, Credit purchase, Refund), "All statuses".
5. **All transactions** Panel h2 **"Payment transactions"**. Table: **Reference** (bold "TX-3519"; small "17 Dec • 14:12") | **Company** | **Type** ("Export payment", "Credit purchase", "Refund" — same values as the filter; the ledger S14 uses its own event names) | **Job / purchase** ("SL-1048 • report v2" or "CR-301") | **Units** ("219"; refunds "−120") | **Amount** ("A$87.60"; refunds "−A$42.00") | **Status** (§0.5). Row → `/transactions/:transactionId` (S16).
6. **Needs attention** Panel h2 **"Reconciliation queue"**. Table: **Received** ("17 Dec • 12:10") | **Source** ("Failed payment TX-3516" or "Provider event evt_…9832", truncated) | **Company** (or "Unmatched") | **Amount** | **Reason** ("Card declined", "No matching billing event", "Amount mismatch", "Refund awaiting approval") | **Action** (Btn link "Review"). Review → Modal **"Resolve payment event"**: KeyValues provider reference, amount, received, signature "Verified"; select **"Resolution"**: "Match to billing event" (search company + billing event; server re-verifies merchant, job, currency, payment ID and amount), "Mark for refund", "No action — duplicate", "Investigated — no action"; Textarea "Reason" (required) → `POST /api/v1/platform/payment-events/:eventId/resolve`. Audit `payment_event.resolved`. Refund approvals open S16.
7. Footer pagination "Showing {from}–{to} of {total} transactions".

**Data**: `payment_transactions` (id "TX-3519", tenant trading name, type, billing event / credit purchase reference, units, `amountCents`, status, `createdAt`/`capturedAt` in platform time zone) and `payment_events` where `matchStatus = unmatched` or transactions with `investigationStatus = open`. KPI totals by transaction date (cash basis), pending and failed excluded from Captured/Net (BRD p.5).

**Actions**: Export CSV → `GET /api/v1/platform/transactions/export.csv?{filters}` (no card data ever stored or exported; provider references only). Audit `transactions.exported`.

**States**: loading; no transactions in range → "No transactions in this period."; queue empty → Alert g `circle-check` "Nothing needs attention. All provider events are matched."; error.

**Business rules**: BRD p.12 (one charge per billing event; webhook IDs processed once; out-of-order events handled; unmatched payments to a queue; refunds capped at the captured amount, appended as reversals; original records retained); p.5 gateway reconciliation; T10 (one A$87.60 charge after fail/retry/duplicate success), T12 (net totals reconcile after reversal).

---

## 2. UI-folder coverage (assigned files)
| UI-folder file | Built as | Visible differences and how they are handled |
|---|---|---|
| `01-Dashboard.jpg` | S02 `/dashboard` | v3 layout wins. Added "Jobs by status" aggregate panel (UI "Job status"). Customer-named "Recent installation jobs" not built (BRD p.4) — replaced by "Company activity". Gross "Platform revenue" → "Net receipts". Greeting, "Manage companies" and demo banner dropped. |
| `02-Companies.jpg` | S03 `/companies` | v3 columns (Plan, Valid until, Paid STCs, Service fees, Status) supersede the 3-column table; UI "Pending" → status **Invited**. |
| `03-Users-Access.jpg` | **New** UI-03 `/users` | Built in v3 style: Platform team + Company administrators tabs, MFA, last sign-in, invite/suspend/revoke. "Tenant administrator" labelled "Company Admin". |
| `04-Plans-Pricing.jpg` | S05 `/plans` + S06 | "To be confirmed" fee + "Pending" for plans without an active rate version; "(proposed)" = Draft/Scheduled version. |
| `05-Transactions.jpg` | **New** UI-05 `/transactions` | Built in v3 style (KPI row, filters, table, reconciliation queue); rows open S16. DEMO-001/002 kept as seed. |
| `06-Equipment-Catalogue.jpg` | S08 `/catalogue` | "Approval: Unverified" → verification status in Status column and Listing status filter. |
| `07-STC-Rules.jpg` | S07 `/stc-rules` | "Not configured / Pending" = Rule library empty state; estimates unavailable and charging blocked. |
| Sidebar of all UI-folder pages | §0.3 merged sidebar | Users & access, Transactions, Integrations, Notifications added to v3 nav; "Checklist Templates" = Task library `/tasks`; "Audit Log" = Activity `/activity`; "Platform" workspace dropdown = static OrgCard; header "Notifications" button = bell icon. |

---

## Entities and fields referenced
Types: `uuid`, `text`, `citext`, `int`, `bigint` (cents), `numeric(p,s)`, `date` (date-only), `timestamptz` (UTC instant), `jsonb`, enums in `( )`. Every tenant-owned table has `tenant_id` + row-level security; platform master tables have none. All mutable records carry `version int` for optimistic locking.

**Identity and access**
- `users`: id uuid; email citext unique; full_name text; phone text?; password_hash text? (argon2id; null until activation); status (invited, active, suspended, deactivated); mfa_enrolled_at timestamptz?; mfa_secret_ref text (KMS reference, never returned); failed_sign_in_count int; locked_until timestamptz?; last_sign_in_at timestamptz?; created_at; updated_at; version.
- `platform_roles`: id; code text unique (`platform_admin`); name ("Platform administrator"); permissions text[] (`platform.*` only); is_system bool.
- `platform_memberships`: id; user_id unique; platform_role_id; status (invited, active, suspended); invited_by; invited_at; activated_at; suspended_reason text.
- `invitations`: id; kind (platform_admin, company_primary_admin, company_user); email citext; tenant_id?; role_ref uuid; token_hash text unique; expires_at; used_at?; revoked_at?; sent_count int; created_by.
- `sessions`: id; user_id; workspace (platform, company); tenant_id?; created_at; last_seen_at; idle_expires_at; absolute_expires_at; revoked_at?; revoked_reason?; ip_hash; user_agent.
- `auth_handoff_codes`: code_hash pk; session_id; target_app (super_admin, company_admin); expires_at (+60 s); used_at?.
- `tenant_memberships` (owned by company specs; read here): tenant_id; user_id; is_primary_admin bool; status; role ids.

**Tenancy and subscriptions**
- `tenants`: id uuid; code text unique ("AU-042"); legal_name; trading_name (unique, case-insensitive, among non-archived); abn char(11)? (ABN checksum); state (VIC, NSW, QLD, WA, SA, TAS, ACT, NT); timezone text (IANA); status (invited, active, suspended, archived); status_since date; suspended_at?; suspension_reason?; review_on date?; archived_at?; primary_admin_user_id; created_by; created_at; version. Derived `display_status` (§S03).
- `tenant_subscriptions`: id; tenant_id; plan_id; valid_from date; valid_until date; status (scheduled, active, ended, cancelled); change_reason text; created_by; created_at. Exclusion constraint: no overlapping `daterange` per tenant.

**Plans and pricing**
- `plans`: id; code text unique; name; status (draft, active, archived); display_order int; created_at.
- `plan_versions` (BRD "rate version"): id; plan_id; version_no int (unique per plan); status (draft, scheduled, active, archived, cancelled); name; effective_from date; effective_to date? (derived from next version); validity_months smallint; billing_cycle (monthly, annual); user_limit int; included_units int; billing_event (first_approved_export); overage_policy (charge_per_unit, block_until_credits); eligible_job_types job_type[] (pv, pvb); feature_flags text[]; pv_rate_cents int ≥ 0; battery_rate_cents int ≥ 0; currency char(3) = AUD; entry_unit (cents, aud); change_note; created_by; updated_by; scheduled_by?; scheduled_at?; cancelled_reason?; version. Exclusion constraint on effective `daterange` for status in (scheduled, active, archived) per plan.
- `feature_flags`: code text pk; label; description; active bool.

**STC rules**
- `stc_reference_sources`: id; name ("CER entitlements"); url; notes; active.
- `stc_rule_versions`: id; technology (pv, battery); version_no int (unique per technology); status (draft, in_review, scheduled, active, superseded); method_code (pv_postcode_zone_deeming, battery_capacity_band_taper); region text ("AU" or state); effective_from date; effective_to date?; reference_source_id; rounding (floor, half_up, half_even); rounding_confirmed bool; valid_inputs jsonb (e.g. max eligible kW, min/max usable kWh); revision_reason (date_change, factor_change, boundary_change, correction, new_region, other); revision_note; parameters_hash char(64); author_id; based_on_version_id?; submitted_at?; published_at?; version.
- `stc_rule_bands`: id; rule_version_id; ordinal smallint; lower_kwh numeric(7,2); lower_inclusive bool; upper_kwh numeric(7,2); factor_share numeric(7,4) (0–1).
- `stc_rule_date_bands`: id; rule_version_id; installed_from date; installed_to date; factor numeric(12,4); factor_unit text.
- `stc_pv_postcode_zones`: rule_version_id; postcode_from char(4); postcode_to char(4); zone smallint.
- `stc_pv_zone_ratings`: rule_version_id; zone smallint; rating numeric(10,4); rating_unit text.
- `stc_pv_deeming_periods`: rule_version_id; installed_from date; installed_to date; years smallint.
- `stc_rule_fixtures`: id; rule_version_id; name; inputs jsonb {installationDate, postcode?, capacityKw?, usableKwh?, configuration?}; expected_stcs numeric(12,2); reference_source_id; reference_captured_on date; evidence_note; last_result numeric(12,2)?; last_status (not_run, matched, mismatch, error); last_run_at?; created_by.
- `stc_rule_approvals`: id; rule_version_id; reviewer_id; decision (approved, returned); comment; decided_at.
- `stc_calculations` (company specs; linkage only): job_id; rule_version_ids; inputs jsonb; result_by_component jsonb; rounding_detail jsonb; status (calculated, unavailable); created_by; created_at.

**Catalogue**
- `products`: id; category (panel, inverter, battery); candidate_key text unique (normalised category|manufacturer|model|variant); current_revision_id; retired_at?; created_at.
- `product_revisions`: id; product_id; revision_no int (unique per product); manufacturer; brand; series; model; variant; listing_id text (unique across products); panel_w numeric(7,1)?; nominal_ac_kw numeric(8,3)?; mppt_count smallint?; permitted_dc_loading_pct numeric(5,1)?; nominal_kwh numeric(8,2)?; usable_kwh numeric(8,2)? (≤ nominal); module_count smallint?; supported_configuration text?; serial_unit (panel, inverter, module, system); approved_on date; expires_on date; source (product_register, manufacturer_datasheet, csv_import, manual, demo_only); verified_on date?; verification_status (verified, pending_verification, unverified); publication (draft, active, retired); retired_reason?; change_note?; import_batch_id?; image_key?; created_by; created_at. Job equipment snapshots reference `product_revisions.id`.
- `catalogue_import_batches`: id text ("EQ-104"); file_name; file_key (private S3); source_hash char(64) (partial unique where committed); row_count; product_type_count; column_mapping jsonb; status (validating, mapping_required, blocked, ready, committed, cancelled, superseded, failed); new_count; revision_count; unchanged_count; blocked_count; supersedes_import_id?; uploaded_by; uploaded_at; committed_by?; committed_at?; change_log jsonb.
- `catalogue_import_rows`: id; import_id; row_number int; raw jsonb; parsed jsonb; outcome (insert, revision, unchanged, blocked); matched_product_id?; issues jsonb [{column, code, problem, correction}].
- `model_requests`: id; tenant_id; requested_by; category; manufacturer; model; note; status (open, created, declined); resolved_product_id?; resolved_by?; resolution_reason?; created_at.

**Task library**
- `checklist_templates`: id; code ("PV", "PVB"); name ("PV installation", "Solar and storage"); job_type (pv, pvb).
- `checklist_template_versions`: id; template_id; version_no (unique per template); status (draft, scheduled, published, archived); effective_from date?; author_id; approver_id?; change_note?; based_on_version_id?; preview_defaults jsonb {panels, inverters, batteryModules, installers}; published_at?; last_changed_at; version. At most one draft per template.
- `task_definitions`: id; code text unique (`^[A-Z]{2,4}-\d{2}$`); created_at; retired_at?.
- `task_definition_versions`: id; task_definition_id; version_no; status (draft, published); name; instruction; display_order int; job_types job_type[]; stage (arrival, baseline, equipment, installation, storage, completion, field_handoff, correction, signatures, documents, office_review, export); evidence_type (photo, selfie, barcode_photo, location_check, document_upload, signature, review_decision); allowed_role_types[] (assigned_field_user, installer, technician, designer, electrician, field_lead, reviewer, company_user, customer); requires_accreditation bool (Task matrix "Authorised installer/electrician"); quantity_basis (per_job, per_installer, per_panel, per_inverter, per_battery_system, per_module, per_distinct_model, per_required_board, fixed_minimum, conditional); quantity_count int?; required_before (field_submission, office_approval, final_export); site_radius_m int?; gps_accuracy_limit_m int?; correction_policy (keep_original_require_reason, retake_current_stage_only, escalate_no_retake, replace_document_keep_versions); preview_icon text; preview_group text?; created_by; updated_at; version.
- `checklist_template_items`: template_version_id; task_definition_version_id; display_order (pk on the first two).
- `task_dependencies`: id; task_definition_version_id; kind (task, check); depends_on_task_definition_id?; check_code (serial_exact_match, serial_unique_in_model, label_readable)?; required bool.

**Payments (listed and reconciled here; owned by billing specs)**
- `payment_transactions`: id text ("TX-3519"); tenant_id; type (export_payment, credit_purchase, refund); billing_event_id?; credit_purchase_id?; plan_version_id; units int; amount_cents bigint (refunds negative); currency; status (pending, paid, failed, cancelled, refunded, partially_refunded); provider; provider_payment_ref; failure_code?; refunded_cents bigint; investigation_status (none, open, resolved); created_at; captured_at?.
- `payment_events`: id; provider; provider_event_id unique; event_type; received_at; signature_verified bool; payload_hash; amount_cents; matched_transaction_id?; match_status (matched, unmatched, duplicate, ignored); resolution (matched_manually, refund_required, duplicate, no_action)?; resolved_by?; resolved_at?; resolution_reason?.

**Cross-cutting**
- `platform_settings` (UI in S21): time_zone; expiring_status_days (7); renewal_warning_days (30); catalogue_expiring_days (90); fee_preview_sample {pvUnits 65, batteryUnits 154}; default_site_radius_m (50); default_gps_accuracy_limit_m (20); stc_rule_required_reviewers (2); admin_mfa_required (true); session_timeout_minutes (30); sign_in_lockout {attempts 5, minutes 15}.
- `audit_log`: id; occurred_at; actor_user_id?; actor_type (user, service); workspace; tenant_id?; action; entity_type; entity_id; before jsonb; after jsonb; reason; correlation_id uuid; ip_hash; user_agent. Append-only.
- `outbox_events`: id; type; payload jsonb; created_at; processed_at? (emails, notifications).
- `platform_usage_daily` (materialised view): date; tenant_id; plan_id; job_type; paid_units; pv_units; battery_units; estimated_units; captured_cents; refunded_cents; failed_count.

---

## API endpoints
Format: `METHOD path` — purpose — permission — request → response. All platform routes need a platform-workspace session; errors use problem+json (§0.6).

**Auth (shared)**
- `POST /api/v1/auth/sessions` — sign in to a workspace — public — `{email,password,otp,workspace}` → 200 `{user,workspace,workspaceChoices?,redirectUrl}` | 401 `invalid_credentials` | 403 `workspace_denied|user_suspended|company_suspended` | 409 `mfa_enrolment_required` | 423 `locked` | 429.
- `POST /api/v1/auth/sessions/workspace` — choose company when several — pending session — `{tenantId}` → 200 `{workspace,redirectUrl}`.
- `POST /api/v1/auth/handoff` — exchange cross-app code — public — `{code}` → 204 + session cookie.
- `DELETE /api/v1/auth/sessions/current` — sign out — session → 204.
- `POST /api/v1/auth/recovery` — recovery email — public — `{email}` → 202 (always).
- `GET /api/v1/platform/me` — current user — any platform session → `{id,fullName,initials,roleName,permissions[]}`.
- `GET /api/v1/platform/notifications/unread-count` — header bell → `{count}`.

**Dashboard** (`platform.dashboard.view`; query `from,to,planId?,jobType?`)
- `GET /api/v1/platform/dashboard/summary` → `{activeCompanies,regions,paidStcs,pvStcs,batteryStcs,estimatedStcs,capturedCents,refundsCents,netReceiptsCents,failedPayments,needInvestigation}`.
- `GET /api/v1/platform/dashboard/paid-units-series?interval=day|week|month` → `[{date,paidUnits,pvUnits,batteryUnits,estimatedUnits}]`.
- `GET /api/v1/platform/dashboard/companies-by-plan` → `{total,items:[{planId,planName,companies}]}`.
- `GET /api/v1/platform/dashboard/jobs-by-status` → `[{state,count}]` (no PII).
- `GET /api/v1/platform/dashboard/company-activity?limit=5` → `[{companyId,tradingName,state,code,planName,validUntil,paidStcs,serviceFeesCents,displayStatus}]`.

**Companies**
- `GET /api/v1/platform/companies?q&planId[]&state[]&status[]&page&pageSize&sort` — directory/quick-find — `companies.view` → `{items:[…S03 row…],total,activeCount}`.
- `GET /api/v1/platform/companies/export.csv?…` — export — `companies.view` → `text/csv`.
- `GET /api/v1/platform/companies/:companyId` — detail — `companies.view` → `{…company,abnLast3,primaryAdmin{userId,fullName,email,status},subscription{planId,planName,validFrom,validUntil},displayStatus,statusSince,version}`.
- `PATCH /api/v1/platform/companies/:companyId` (`If-Match`) — update company, subscription, primary admin in one transaction — `companies.manage` — `{company,subscription?,primaryAdmin?,reason?}` → 200 | 409 | 422 (`reason_required`, `seat_limit_exceeded`).
- `GET /api/v1/platform/companies/:companyId/usage?month=YYYY-MM` — usage panel — `companies.view` → `{paidStcs,serviceFeesCents,usageRate{pvCents,batteryCents},activeSeats,userLimit}`.
- `POST /api/v1/platform/companies/:companyId/invitations/resend` — `companies.lifecycle` → 202.
- `POST /api/v1/platform/companies/:companyId/reactivate` `{reason,note?}` / `…/renew` `{planId,validUntil,reason}` / `…/archive` `{reason}` — `companies.lifecycle` → 200 | 409 `open_work`.
- (S22 `POST /api/v1/platform/companies`, S23 `POST …/:companyId/suspend` — other spec.)

**Users & access**
- `GET /api/v1/platform/users?tab=platform|company-admins&q&roleId&companyId&status&mfa&page` — `users.view` → `{items:[{userId,fullName,email,roleName,companyId?,companyName?,isPrimaryAdmin?,mfaEnrolled,lastSignInAt,status}],total,counts}`.
- `POST /api/v1/platform/users/invitations` — `users.manage` — `{fullName,email,platformRoleId,message?}` → 201 `{userId,status:"invited"}` | 409 `email_in_use`.
- `PATCH /api/v1/platform/users/:userId` (`If-Match`) — change platform role — `{platformRoleId,reason}` → 200 | 409 `last_platform_admin` | 403 `self_change`.
- `POST /api/v1/platform/users/:userId/invitations/resend` → 202; `…/mfa/reset` `{reason}` → 200; `…/sessions/revoke` `{reason}` → 200 `{revoked}`; `…/suspend` `{reason}` / `…/reactivate` `{reason}` → 200 — `users.manage`.
- `GET /api/v1/platform/roles` — `users.view` → `[{id,code,name,permissions[]}]`.

**Plans** (`plans.view` for GET, `plans.manage` otherwise)
- `GET /api/v1/platform/plans` → `[{id,name,status,displayOrder,companiesCount,activeVersion?{versionNo,pvRateCents,batteryRateCents,userLimit,eligibleJobTypes,billingCycle},draftVersionId?,scheduledVersion?{versionNo,effectiveFrom}}]`.
- `POST /api/v1/platform/plans` — create plan + Draft v1 — `{name,…version fields}` → 201 `{planId,versionId}`.
- `GET /api/v1/platform/plans/:planId/versions` → price history rows.
- `POST /api/v1/platform/plans/:planId/versions` — new draft — `{basedOnVersionId}` → 201 | 409 `draft_exists`.
- `GET|PATCH|DELETE /api/v1/platform/plans/:planId/versions/:versionId` — read / autosave (`If-Match`, draft only) / discard (draft only).
- `GET /api/v1/platform/plans/:planId/versions/:versionId/impact` → `{count,companies[],currency,existingPayments:"unchanged",seatWarnings[],overlaps[]}`.
- `POST /api/v1/platform/plans/:planId/versions/:versionId/fee-preview` — `{pvUnits,batteryUnits}` → `{billablePv,billableBattery,pvFeeCents,batteryFeeCents,includedApplied,totalCents}`.
- `POST /api/v1/platform/plans/:planId/versions/:versionId/schedule` (`Idempotency-Key`) — `{changeNote}` → 200 | 409 `overlap` | 422.
- `POST /api/v1/platform/plans/:planId/versions/:versionId/cancel` — `{reason}` → 200.
- `GET /api/v1/platform/feature-flags` → `[{code,label}]`.

**STC rules** (`stc_rules.view` / `.edit` / `.approve`)
- `GET /api/v1/platform/stc-rules/versions?technology` → `{items:[{id,technology,versionNo,status,methodSummary,effectiveFrom,effectiveTo}],notConfigured:["pv"|"battery"]}`.
- `GET /api/v1/platform/stc-rules/versions/:id` → `{…fields,parameters{bands[],dateBands[],postcodeZones(paged),zoneRatings[],deemingPeriods[]},fixturesSummary,approvals[],lockReasons[]}`.
- `POST /api/v1/platform/stc-rules/versions` — `{technology,basedOnVersionId?,revisionReason}` → 201 draft.
- `PATCH /api/v1/platform/stc-rules/versions/:id` (`If-Match`, draft) → 200 | 409 `overlap` | 422.
- `GET|POST /api/v1/platform/stc-rules/versions/:id/fixtures`; `DELETE …/fixtures/:fixtureId`.
- `POST /api/v1/platform/stc-rules/versions/:id/test-runs` → `{results:[{fixtureId,result,status}],summary}`.
- `POST /api/v1/platform/stc-rules/versions/:id/submit` → 200 | 422 `publication_locked`.
- `POST /api/v1/platform/stc-rules/versions/:id/approvals` — `{decision,comment}` → 200 | 403 `author_cannot_approve`.
- `GET /api/v1/platform/stc-rules/reference-sources`; `GET /api/v1/platform/stc-rules/controls` → `{requiredReviewers,missingRuleBehaviour:"block_estimate"}`.
- Consumer (company spec): `POST /api/v1/jobs/:jobId/estimates` → 422 `estimate_unavailable` when no verified rule applies.

**Catalogue** (`catalogue.view` / `.manage` / `.import`)
- `GET /api/v1/platform/catalogue/products?category&q&manufacturer[]&listingStatus[]&expiry&expiryFrom&expiryTo&page` → `{items,total,counts{all,panel,inverter,battery}}`.
- `GET /api/v1/platform/catalogue/products/export.csv`; `GET /api/v1/platform/catalogue/manufacturers`.
- `GET /api/v1/platform/catalogue/products/:productId` → `{product,currentRevision,usedOnJobs,lastVerifiedOn}`; `GET …/:productId/revisions`.
- `POST /api/v1/platform/catalogue/products` → 201; `POST …/:productId/revisions` (`If-Match`) → 201 `{revisionNo}` | 409 | 422 (`candidate_key_exists`, `listing_id_in_use`, `usable_exceeds_nominal`).
- `POST …/:productId/retire` `{reason}`; `POST …/:productId/verify` `{verifiedOn,sourceReference}`; `POST …/:productId/image` (multipart, optional).
- `GET /api/v1/platform/catalogue/model-requests?status=open`; `POST …/model-requests/:id/decline` `{reason}`.
- `GET /api/v1/platform/catalogue/imports/template.csv`.
- `POST /api/v1/platform/catalogue/imports` (multipart `file`, `supersedesImportId?`) → 201 `{importId,status}` | 409 `duplicate_source{importId,committedAt}` | 413 | 415.
- `GET /api/v1/platform/catalogue/imports/:importId` → `{status,fileName,rowCount,productTypeCount,columnsMatched,counts{new,revisions,unchanged,blocked}}`; `GET …/:importId/issues?page`; `PUT …/:importId/mapping` `{columns}`; `GET …/:importId/errors.csv`; `DELETE …/:importId`; `GET /api/v1/platform/catalogue/imports` (history).
- S24 (other spec): `POST /api/v1/platform/catalogue/imports/:importId/commit` (`Idempotency-Key`).
- Consumers: `GET /api/v1/catalogue/products` (tenant read-only); `POST /api/v1/catalogue/model-requests`.

**Task library** (`tasks.view` / `.edit` / `.publish`)
- `GET /api/v1/platform/checklist-templates` → `[{templateId,name,jobType,versions:[{id,versionNo,status,stageCount,itemCount,lastChangedAt,effectiveFrom}]}]`.
- `POST /api/v1/platform/checklist-templates/:templateFamilyId/versions` — `{basedOnVersionId}` → 201 draft | 409 `draft_exists`.
- `GET /api/v1/platform/checklist-templates/versions/:tvId`.
- `GET /api/v1/platform/task-definitions?stage&templateVersionId` → `[{definitionId,code,name,stage,primaryRole,allowedRoles,quantityLabel,latestStatus,draftTemplateVersionIds[]}]`.
- `GET|PATCH|DELETE /api/v1/platform/checklist-templates/versions/:tvId/definitions/:definitionId`; `POST …/versions/:tvId/definitions` — draft only; 422 `dependency_cycle|impossible_count|job_type_mismatch`.
- `POST /api/v1/platform/checklist-templates/versions/:tvId/preview` — `{panels,inverters,batteryModules,installers}` → requirements + validation.
- `POST /api/v1/platform/checklist-templates/versions/:tvId/publish` (`Idempotency-Key`) — `{effectiveFrom,changeNote}` → 200 | 403 `approver_is_author` | 409 `already_scheduled` | 422.
- `POST /api/v1/platform/checklist-templates/versions/:tvId/approval-requests` → 202.
- Control test: any company-session call that creates/edits a task definition → 403.

**Transactions** (`transactions.view`; resolve needs `reconciliation.manage`)
- `GET /api/v1/platform/transactions?q&companyId&type&status&from&to&page` → `{items:[{id,createdAt,companyName,type,reference,units,amountCents,status}],total,totals{capturedCents,refundedCents,netCents,needsAttention}}`.
- `GET /api/v1/platform/transactions/attention?page` → failed-needing-investigation + unmatched events + refunds awaiting approval.
- `GET /api/v1/platform/transactions/export.csv`.
- `POST /api/v1/platform/payment-events/:eventId/resolve` — `{resolution,billingEventId?,reason}` → 200 | 409 `already_resolved` | 422 `mismatch`.
- S16 (other spec): `GET /api/v1/platform/transactions/:transactionId`.

**Settings (read)**: `GET /api/v1/platform/settings` → time zone, thresholds, `feePreviewSample`, location defaults (S21 edits).

---

## Seed data worth reproducing
(Illustrative records from the designs; load via seed scripts, never as constants. Email domains use `example.test`.)

**Platform users**: Ava Cooper — Administrator (author of most changes); Rory Bell — Administrator/approver (S05 Growth v2, S16 approver, S25 second reviewer); UI folder "Demo Admin" — Platform administrator — Active (avatar "NK").

**Companies** (December 2026 month-to-date usage)
| Code | Trading / legal name | State | Plan | Valid until | Paid STCs | Service fees | Status |
|---|---|---|---|---|---|---|---|
| AU-042 | Bayline Solar / Bayline Solar Pty Ltd | VIC | Growth | 31 Dec 2026 (from 01 Jan 2026) | 3,240 | A$1,296.00 | Active (renewal 14 days) |
| AU-041 | Westhaven Energy | WA | Scale | 31 Mar 2027 | 4,605 | A$1,611.75 | Active |
| AU-040 | Coastal Grid | VIC | Starter | 21 Dec 2026 | 1,234 | A$617.00 | Expiring |
| AU-039 | Pacific Rooftops | NSW | Growth | 31 Jan 2027 | 2,015 | A$806.00 | Active |
| AU-038 | Cedar Electric | QLD | Growth | 30 Nov 2026 | 0 | A$0.00 | Suspended |
| AU-037 | Grove Energy | VIC | Scale | 31 May 2027 | 827 | A$289.45 | Active |
Bayline: ABN ending "042" (synthetic, checksum-valid), primary admin Nina Patel `nina@example.test`, time zone Australia/Melbourne, 18 of 25 seats. Totals: 52 companies, 48 active across 5 regions; by plan Growth 27, Scale 9, Starter 8, Trial 4. UI folder extras: Demo Solar Victoria (Usage based, Active), Demo Energy North (Usage based, Active), Demo Renewables (Pilot, Invited). Service fees = paid STCs × plan rate (all rows reconcile).

**Dashboard (01–17 Dec 2026)**: Paid STCs 82,640; captured A$33,056; refunds A$640; net receipts A$32,416; failed payments 6 (2 need investigation). UI-folder job-state sample: one each of Assigned, In progress, Review, Audit(Rework), Approved.

**Plans**: Starter 50¢ (A$0.50), 5 users, PV, Monthly, 8 companies; Growth 40¢, 25 users, PV + PVB, Annual, 27 companies; Scale 35¢, 100 users, PV + PVB, Annual, 9 companies; Trial — rate "To be confirmed", 4 companies. Growth versions: v2 01 Jan 2026 A$0.45 Rory Bell Archived; v3 01 Jul 2026 A$0.40 Ava Cooper Active; v4 01 Jan 2027 A$0.40 Ava Cooper Scheduled (S06 shows it as Draft v4: validity 12 months, user limit 25, included 0, billing event "First approved export", PV 40¢, battery 40¢). UI folder: "Usage based" A$0.40 (proposed), "Pilot" To be confirmed. Fee preview sample: 65 PV + 154 battery = 219 STCs → A$26.00 + A$61.60 = **A$87.60**.

**STC rules**: PV v6 Active ("Postcode and date"); Battery v4 Draft ("Capacity bands"; region Australia; effective 01/05/2026; reference "CER entitlements"; bands 0–14 kWh 100% Matched, >14–28 kWh 60% Matched, >28–50 kWh 15% Review; revision reason Date change); Battery v3 Archived ("Prior period"). Control checks: 2 reviewers, missing rule → block estimate. Factor values are **unverified draft data** — no battery rule is active from 1 May 2026 in the seed, which demonstrates "Estimate unavailable".

**Catalogue** (`Equipment_template.csv` + S08)
| Model | Manufacturer / brand | Category | Series • variant | Rating | Listing ID | Approved → Expires | Status |
|---|---|---|---|---|---|---|---|
| AX-500 | Aurora Works | Panel | AX • AX5 | 500 W | DEMO-AX-500 | 03 Jun 2025 → 03 Jun 2028 | Active, record v3, verified 15 Dec 2026, used on 81 jobs |
| KP10 | Kindred Power | Inverter | Hybrid • KP | 10 kW AC, MPPT 2 | DEMO-KP10 | 12 Apr 2025 → 12 Apr 2028 | Active (v1) |
| BC-5 | Baycell | Battery | Stack • BC05 | 5.2 kWh nominal / 5 kWh usable, serial unit module | DEMO-BC-5 | 21 Jun 2025 → 21 Jun 2028 | Active (v1) |
| AX-460 | Aurora Works | Panel | AX • AX4 | 460 W | — | 20 Jan 2024 → 20 Jan 2027 | Expiring |
| KP6 | Kindred Power | Inverter | Hybrid • KP | 6 kW AC | — | 12 Apr 2025 → 12 Apr 2028 | Active |
| BC-4 | Baycell | Battery | Stack • BC04 | 4 kWh usable | — | 10 May 2023 → 10 May 2026 | Retired |
Counts: 643 models (316 panels, 214 inverters, 113 batteries). Seed the S08 rows with source "Product register" and verified 15 Dec 2026 so they show Active as in v3. `Equipment_template.csv` rows (same three models, source "Demo only", status Draft, verified 2026-12-15, versions 3/1/1, serial units panel/inverter/module) are the downloadable template example and an import test file. UI folder: Demo Solar PV-500 500 W, Demo Energy INV-10 10 kW, Demo Storage BAT-5 5 kWh — all Unverified.
**Import**: `equipment-december.csv`, 104 rows, 3 product types → 82 new, 16 revisions, 4 unchanged, 2 blocked (row 17 AX-500 `listing_id` "Duplicate entry" → "Keep one approved row"; row 89 BC-5 `usable_kwh` "Value exceeds nominal" → "Check data source"). Corrected batch EQ-104 → 84 new, 16 revisions, 4 unchanged (S24); previous batch EQ-103 imported by Ava Cooper 17 Dec 10:10 (S18).

**Task library**: templates PV installation (PV, 5 stages) v6 Published 12 Dec 2026, v5 Archived 01 Jul 2026; Solar and storage (PVB, 6 stages) v4 Published 12 Dec 2026, v5 Draft 17 Dec 2026 (start 01 Jan 2027). UI folder: PV 8 items, PVB 10 items. Definitions: all 25 codes of `docs/reference/Task_matrix.csv` (CHK-01 … EXP-01 with stage, PV/PVB applicability, eligible assignee, quantity, evidence, prerequisite, correction rule). S11 labels: ARR-01 "Selfie with letterbox" (Arrival, Installer, 1 per installer); PV-04 "Panel serials" (Equipment, Technician, 1 per panel); BAT-03 "Battery serials" (Storage, Technician / Installer, 1 per module, Barcode or QR + photo, required before Field submission, 50 m radius, 20 m accuracy, instruction "Scan every module label while the serial is visible.", correction "Keep original image and require reason", dependencies BAT-02 Module label + Serial check Exact match); END-02 "Commissioning selfie" (Completion, Installer, 1 per installer). Preview sample 22 panels / 1 inverter / 6 modules → 3 photos, 22 scans, 1 photo, 1 scan, 6 scans, 4 photos, 1 photo, 4 signers.

**Transactions** (17 Dec 2026): TX-3519 Bayline Solar export 219 units A$87.60 Paid 14:12 (receipt INV-881, report v2, event 9832); TX-3518 Grove Energy checkout 58 A$20.30 Pending 13:51; TX-3517 Westhaven Energy refund −120 −A$42.00 Refunded 13:23; TX-3516 Pacific Rooftops checkout 65 A$26.00 Failed 12:10; TX-3515 Bayline Solar export 143 A$57.20 Paid 11:41. UI folder: DEMO-001 A$87.60 Paid; DEMO-002 A$65.60 Pending (164 × 40¢). S15: 2 unmatched events.

---

## Open questions / assumptions
1. **Shared sign-in**: assumed one S01 component in both apps with workspace-bound sessions and a 60-second cross-app handoff code. Confirm app domains and whether one person may hold both platform and company access (UI-folder "Platform" dropdown suggests a workspace switcher; built as a static label).
2. **Recovery**: v3 "Recover access" links to C37 (signed-in page); a public `/recover-access` page is proposed. Confirm MFA-reset path for platform admins.
3. **Thresholds**: company "Expiring" ≤ 7 days, renewal warning ≤ 30 days, catalogue "Expiring" ≤ 90 days — inferred from samples (Coastal Grid 4 days = Expiring, Bayline 14 days = Active with amber renewal pill, AX-460 34 days = Expiring). Confirm values.
4. **Paid STCs** on S02/S03 assumed gross units on captured charges (reversals reported in S14); net receipts = captured − refunds by transaction date; GST on service fees still open (BRD p.11).
5. **Included units**: period (per subscription period assumed) and allocation order (PV first, then battery, assumed). Overage options and feature-flag list need Finance/Product sign-off. Only "First approved export" billing event enabled (BRD p.12 decision pending). Whether PV and battery rates may differ is open (BRD p.12); UI supports both.
6. **Plan name** is stored per version and applied when the version activates (assumed). Plan change on a company applies to new quotes immediately with no proration (assumed).
7. **STC method structure**: the generic parameter tables (capacity bands, date bands, postcode zones, zone ratings, deeming periods) must be confirmed by the scheme specialist with CER reference fixtures (BRD p.18). The S07 factor shares are illustrative. "Reviewers: 2 required" interpreted as two distinct people where the author cannot approve (author + one independent approver for count 2?) — confirm whether the author counts.
8. **Template model**: assumed global task definitions with job-type applicability, versioned copy-on-write inside draft template versions; tasks materialised once at job assignment from the version effective at that moment. Confirm, and confirm that the template publisher must differ from the author (two-person rule assumed, mirroring STC rules).
9. **Task labels**: Task_matrix vs S11 differ (ARR-01 "Installer at property" vs "Selfie with letterbox"; END-02 "Completion selfie" vs "Commissioning selfie"; PV-04 role "Technician or installer" vs "Technician"). Which wording is canonical for seed data?
10. **Preview grouping**: S13 lines such as "Arrival • property and installer — 3 photos" aggregate several definitions; implemented via optional `previewGroup`. Confirm grouping for seed definitions.
11. **Dashboard boundary**: UI-folder "Recent installation jobs" shows customer names and suburbs; omitted per BRD p.4 and replaced with aggregate "Jobs by status" + "Company activity". Confirm the client accepts this.
12. **S04 "Company access" admin item** links to Support access (v3 href S20) — kept; alternative would be `/users`. Confirm.
13. **ABN**: optional and masked to last 3 digits in the UI; ABR lookup integration not assumed. Confirm whether ABN is mandatory for live companies.
14. **Catalogue display**: S08 shows "AX series • AX5" while stored series is "AX"; spec renders stored values ("AX • AX5"). Confirm. Product image source/licensing for S09 is unknown (optional upload proposed).
15. **Import limits**: 5 MB / 5,000 rows, ISO dates, UTF-8 — assumed. Expired Active rows are blocked (could alternatively import as Retired automatically).
16. **Model requests** handling on the platform side (S08 modal + notifications) is proposed; no v3 screen exists.
17. **Platform roles** beyond "Platform administrator" (e.g. finance approver, catalogue editor, support agent) and whether platform roles are editable in the UI.
18. **Trial plan** appears in S02 (4 companies) but has no S05 card in the design; assumed it renders as a normal card with "To be confirmed" pricing.
19. **Companies total** "52" assumed to exclude archived companies unless filtered.
20. **Reconciliation actions** on the Transactions "Needs attention" tab are proposed (no v3 design); confirm with Finance which resolutions are allowed and who may approve them.
21. **"Authorised" assignees** in the Task matrix (ARR-03, ARR-04, BAT-04, DOC-01, REV-02) are modelled as allowed role + `requires_accreditation` on the definition (checked against the person's recorded accreditation at assignment). Confirm which accreditations apply to each task.
22. **Catalogue seed status**: v3 shows AX-500/KP10/BC-5 as Active with source "Product register"; the CSV template marks them Draft / "Demo only"; the UI folder marks demo models Unverified. Seeds follow v3; confirm before any production data load.
