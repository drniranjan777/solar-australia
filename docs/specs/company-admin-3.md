# Company Admin — group 3 build specification (company-admin-3)

Billing and usage, export payments (quote, pending, confirmed, failed), invoices, prepaid credits, final pack preview, team members and invitations, roles and permissions, operations reports, company settings, account security, notifications and support-access approval.

- App: `company-admin` (React + Vite + TypeScript + Tailwind). API: NestJS REST under `/api/v1`; the tenant is resolved from the session, never from the URL or body. Every query is tenant-scoped in the service layer and again by PostgreSQL row-level security (BRD p.13–15).
- Visual source of truth: `docs/design/screens/<ID>.html` + `docs/design/prototype-style.css` (renders: `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/03_Screens/02_Company_Admin/<ID>_*.jpg`). The UI-folder JPEGs (`G:/Client-Project/Solar/Solara_Admin_UI_JPEG/01-Company-Admin/11–14`) add module coverage only; they are mapped in section 2.
- "BRD p.N" = page footer "FOR REVIEW / N" of `docs/reference/BRD_v3_text.txt`. Names, prices, serials, times and counts in the designs are illustrative. They come from the API and are listed under *Seed data*.
- Assigned v3 screens: C21, C22, C23, C24, C25, C26, C27, C28, C29, C35, C36, C37, C46, C47, C48, C49, C50, C51. Assigned UI-folder files: 11-Billing-Credits.jpg, 12-Reports.jpg, 13-Notifications.jpg, 14-Settings.jpg.

---

## 0. Group conventions

### 0.1 Screen index and flows

| ID | Title | Route | Active nav item | Gate (permission) |
|---|---|---|---|---|
| C21 | Billing and usage | `/billing` | Billing | `billing.view` |
| C22 | Review payment | `/billing/checkout/:billingEventId` | Billing | `billing.checkout` (read-only with `billing.view`) |
| C23 | Payment confirmed | `/billing/payments/:paymentId` (purpose `export_fee`, status `succeeded`) | Billing | `billing.view` |
| C24 | Team members | `/team` | Team members | `team.view` |
| C25 | Invite a team member | `/team/invite`; edit mode `/team/:memberId` (proposed) | Team members | `team.invite`; edit `team.manage` |
| C26 | Roles & permissions | `/roles`, `/roles/:roleId` | Roles & access | `roles.view`; edit `roles.manage` |
| C27 | Operations reports | `/reports` | Reports | `reports.view` |
| C28 | Company settings | `/settings` | Settings | `settings.view`; edit `settings.manage` |
| C29 | Notifications | `/notifications` | Notifications | any signed-in member (own feed) |
| C35 | Invoice INV-881 | `/billing/invoices/:invoiceId` | Billing | `billing.view` |
| C36 | Payment unsuccessful | `/billing/payments/:paymentId` (status `failed` / `cancelled` / `expired`) | Billing | `billing.view` |
| C37 | Account security | `/settings/security` | Settings | any signed-in member (own account) |
| C46 | Buy STC credits | `/billing/credits/buy` | Billing | `billing.purchase_credits` |
| C47 | Payment pending | `/billing/payments/:paymentId` (status `created` / `pending`) | Billing | `billing.view` |
| C48 | Final pack preview | `/jobs/:jobId/report/:packVersion` (proposed, e.g. `/jobs/…/report/2`) | STC jobs | `reports.download` + access to the job |
| C49 | Credit purchase receipt | `/billing/payments/:paymentId` (purpose `credit_purchase`, status `succeeded`) | Billing | `billing.view` |
| C50 | Create a custom role | `/roles/new` | Roles & access | `roles.manage` |
| C51 | Support request | `/support/:requestId` | Notifications | `support.approve` |

`/billing/payments/:paymentId` is one route. It renders C47, C23, C49 or C36 from `payment.purpose` + `payment.status`, and re-renders in place when polling detects a status change.

Flows (prototype hrefs in brackets):
- Export payment: C19 "Review payment" → C22 → provider-hosted checkout → return to C47 → C23 (verified) or C36 (failed) → C48 / C35. C36 "Try another method" → C22.
- Credit purchase: C21 "Buy credits" → C46 → provider → C47 → C49 or C36 (purchase variant) → C21.
- Access: C24 "Invite user" → C25 → C24; C24 row → C25 (edit mode); C24 "Manage roles" → C26 → "Create role" → C50 → C24.
- Settings: C28 "My security" → C37; sidebar user card → C37; C29 "Preferences" → C28; C29 support item → C51 → "Grant access" → C30 (job activity).

### 0.2 Shell assumed by these screens

The shell/dashboard spec owns the shell. This group assumes:
- **Sidebar** (`aside`, 233 px, `#102d37`): logo "Solara" → `/dashboard`. Org card: `building-2` icon, **{company.tradingName}**, small "Company Admin" (viewer's primary role label). It becomes a company switcher when the user has more than one active membership; the UI folder shows a "Company" selector here. Eyebrow "Workspace": Dashboard, STC jobs, Schedule, Customers, Review queue, Notifications. Eyebrow "Management": Team members (`users`), Roles & access (`shield-check`), Billing (`wallet-cards`), Reports (`chart-no-axes-combined`), Activity (`history`), Settings (`settings-2`). The UI-folder-only modules (Evidence review, Signatures, Documents, Audit issues, Equipment catalogue, STC calculator) are added by the shell spec. Proposed label for Billing: "Billing & credits" (UI-folder wording, v3 casing). The footer user card (avatar initials, **name**, small role label, e.g. "Administrator") links to `/settings/security`. Items the member lacks permission for are hidden.
- **Header** (72 px, white): `panel-left` toggles the sidebar. Breadcrumb: `{company.tradingName}` (muted link to `/dashboard`) › `chevron-right` › **{page title}**. Search slot `search` "Search jobs or customers… ⌘ K" (Ctrl K on Windows) opens global search. Bell button: `bell-dot` when unread > 0, else `bell`; links to `/notifications`. The prototype's "All screens" link is not built.
- Restricted or suspended company: the shell shows a global red alert. Effects on individual screens are listed per screen.

### 0.3 Component vocabulary (classes in `prototype-style.css`)

- **PageHeading**: `.between > .heading` (h1 29 px + p). The optional right `.action` holds buttons.
- **Panel**: `.panel` (white, 15 px radius, 23 px padding). **Panel dark**: `.panel.dark` (navy, eyebrow `#9edbce`, keys on dark, CTA `.btn.sun`).
- **KeyValue**: `.key`, with a muted label `span` on the left and a bold value `b` on the right, separated by rules.
- **List item**: `.item`, with a mark, a title `b` and a `small` line, plus a trailing pill or `chevron-right`.
- **Pill**: `.pill.{y|r|g|b|n|v}` + a 13 px Lucide icon + label. y = amber, r = red, g = green, b = blue, n = neutral, v = violet. The BRD p.13 colour meanings apply.
- **Mark**: `.mark.{colour}` (40 px rounded icon tile).
- **Tile**: `.tile` (selectable option); `.tile.active` = selected (teal border, `#edf9f5`).
- **Field**: `.field` label + `.cell` control (min-height 44 px). Selects show a `chevron-down` icon and date fields show `calendar-days`. Invalid fields use `.cell[aria-invalid=true]`.
- **Alert**: `.alert.{b|y|r|g}`: icon, bold title, then text.
- **Table**: header `th` is 12 px on `#f3f7f8`. Clickable rows hover `#f1f9f7` (`tr[data-go]`). `.smalltable` is the compact variant.
- **KPI card**: `.panel.kpi`, made of `.stat` (bold label + mark), `.big` value and a `small` caption.
- **Progress**: `.progress > i` (teal on light panels, yellow on dark).
- **Drop zone**: `.drop`. **Sheet** (document preview): `.sheet`. **Photo**: `.photo`.
- **Tabs**: `.tabs`; the active tab is `.on` with a 3 px teal underline.
- **Buttons**: `.btn` (secondary), `.btn.primary` (teal), `.btn.sun` (yellow, on dark panels), `.btn.danger` (red outline), `.btn.link` (text). Icons are Lucide at 16 px.

### 0.4 Formatting

- **Money**: the API uses integer cents only (`*_cents`). Currency is AUD and fixed. Display `A$87.60` and `A$1,296.00`; negatives use U+2212 (`−A$42.00`). The same cents value renders as `A$0.40` in tables and keys, and as `40¢ per STC` / `40¢ per unit` in rate labels. Values of 100¢ or more render `A$1.20 per STC`. Fractional cents never exist (BRD p.5).
- **Counts**: thousands separators (`3,240`). Signed ledger units: `+500`, `−120`.
- **Dates**: keys `31 Dec 2026`; tables use a zero-padded day (`05 Jan 2027`). Subtitles and sentences use `31 December 2026`. Inputs use `DD/MM/YYYY`. Date-only values are stored as `date` (BRD p.15).
- **Times**: 24-hour `14:12 AEDT`. Company-level events use `company.timezone`, with the zone abbreviation computed for that instant (AEDT in summer, AEST in winter). Job evidence uses the site time zone (BRD p.13). Session and notification lists use `17 Dec • 14:32`.
- **Durations**: `2.4 days` (1 dp), `30 minutes`.
- **Energy**: `11 kW PV + 30 kWh storage` (DC kW, 1 dp with trailing zeros trimmed, plus battery kWh; see open questions).

### 0.5 Common states (every screen)

- **Loading**: skeletons at final panel sizes, actions disabled, `aria-busy=true`.
- **Load error**: Alert r `alert-triangle` **"We couldn’t load this page"** "Try again. Reference {correlationId}." plus a "Try again" button (BRD p.15 retry reference).
- **403**: Alert n `lock` **"You don’t have access"** "Ask a Company Admin to grant “{permission label}”." The nav item is hidden.
- **404 or another tenant's ID**: both return "We couldn’t find that record.", so other tenants' identifiers are never disclosed (BRD p.15).
- **409 stale record** (`If-Match` version mismatch): Alert y **"This record changed"** "Reload to see the latest version. Your edits are kept." plus a "Reload" button.
- **422 validation**: an inline message under each field plus an Alert r summary linking to the fields. Focus moves to the first error, the error is announced, and input is preserved (BRD p.13).
- **Toasts**: bottom-right, `role=status`, auto-dismiss after 5 s; success g, error r.
- **Demo copy**: prototype wording ("Sample …", "Simulated …", "Contains demonstration data", "Illustrative receipt") renders only when `environment = demo`. Production copy is given per screen.
- **Prototype-only controls** are not built: "All screens"; C22 "Preview declined payment"; C47 "Preview verified result" and "Preview failed result".

### 0.6 Permission catalogue used here

Permissions are platform-owned seed data. Companies grant subsets through roles, and anything not granted is denied (BRD p.4). Production role editors show one row per key, grouped by module. The C26 sample rows "Capture photos and serials" and "Approve jobs and pay" are each made of two keys.

| Key | Module | Row label | Channels it can be granted on |
|---|---|---|---|
| `jobs.read_assigned` | Jobs | Read assigned jobs | mobile, web |
| `jobs.read_all` | Jobs | Read all company jobs | mobile, web |
| `jobs.manage` | Jobs | Create and edit jobs | web |
| `jobs.assign` | Jobs | Assign team and tasks | web |
| `field.directions` | Field | View site directions | mobile |
| `evidence.capture_photos` | Field | Capture assigned photos | mobile only (camera-only, BRD p.8) |
| `evidence.scan_serials` | Field | Scan equipment serials | mobile only |
| `evidence.resubmit` | Field | Resubmit returned tasks (C50: "Submit corrected photos") | mobile only |
| `declarations.sign_installer` | Declarations | Sign installer declaration | mobile (regulated: installer credential) |
| `declarations.sign_designer` | Declarations | Sign designer declaration | mobile, web (regulated) |
| `declarations.sign_electrician` | Declarations | Sign electrical declaration | mobile, web (regulated) |
| `signatures.request` | Declarations | Send customer signing requests | mobile, web |
| `documents.upload` | Documents | Upload COES and forms | mobile, web |
| `evidence.review` | Review | Review evidence | web |
| `evidence.return` | Review | Request corrections | web |
| `review.approve` | Review | Approve jobs | web |
| `reports.download` | Review | Generate and download evidence packs | web |
| `billing.view` | Billing | View billing and invoices | web |
| `billing.checkout` | Billing | Pay for exports | web |
| `billing.purchase_credits` | Billing | Buy credits | web |
| `billing.invoices_download` | Billing | Download invoices and transactions | web |
| `team.view` / `team.invite` / `team.manage` | Team | View team / Invite users / Edit, suspend and remove users | web |
| `team.verify_credentials` | Team | Verify credentials | web |
| `roles.view` / `roles.manage` | Team | View roles / Create and edit roles | web |
| `reports.view` / `reports.export` | Reports | View operations reports / Export report CSVs | web |
| `settings.view` / `settings.manage` | Company | View / Manage company settings | web |
| `support.approve` | Company | Approve support access | web |
| `activity.view` | Company | View activity | web |

Platform-reserved permissions are never listed for companies and are rejected by the API and the database. They cover task-library authoring, equipment catalogue edits, plans, STC prices and rates, STC rule publication, company lifecycle, and gateway or communication configuration (BRD p.4; C26 alert "Protected permissions").

---

## 1. Screens

### C21 — Billing and usage   (`/billing`)

- **Sources**
  - `docs/design/screens/C21.html`; `…/02_Company_Admin/C21_Billing_and_usage.jpg`.
  - UI folder `01-Company-Admin/11-Billing-Credits.jpg`. That page shows only an estimator (see UI-11). Its content is identical to `10-STC-Calculator.jpg`, which is served by `/calculator`.
  - Counterparts: S05/S06 (plan and rate), S14 (ledger), S16 (transaction).
- **Purpose and users**: company plan, current-month usage, credit position and invoice history. Requires `billing.view` (Company Admin by default, plus finance roles). "Buy credits" requires `billing.purchase_credits` and "Export CSV" requires `billing.invoices_download`. Controls the member lacks are hidden.
- **Layout**
  1. Shell: nav **Billing** active. Breadcrumb: Bayline Solar › **Billing and usage**.
  2. PageHeading:
     - H1 "Billing and usage".
     - p "Bayline Solar / Growth plan / Valid until 31 December 2026".
     - Right: [addition for UI-11] Button `calculator` "Fee estimator" → `/calculator`; Button primary `plus` "Buy credits" → `/billing/credits/buy`.
  3. Grid `1.1fr 1fr`:
     - **Panel dark**: eyebrow "Current plan • Growth". KeyValue rows "Fee per STC" **A$0.40**, "Users" **18 of 25**, "Renewal" **31 Dec 2026**. Then a yellow Progress at 72% (= seats used ÷ user limit) with `aria-label` "18 of 25 user seats used".
     - **Panel**: H2 "December usage". KeyValue rows "Paid STCs" **3,240**, "Service fees" **A$1,296.00**, "Available credits" **80**, "Reserved credits" **0**, "Unpaid exports" **2**.
  4. **Panel "Invoices"**: header row with H2 "Invoices" and Button `download` "Export CSV".
     - Table columns **Invoice | Job | Units | Rate | Amount | Status**.
     - Sample row: INV-881 · SL-1048 · 219 · A$0.40 · A$87.60 · Pill g `circle-check` "Paid".
     - Clicking or pressing Enter on a row opens `/billing/invoices/:invoiceId` (C35).
  5. **[Addition, BRD p.12 "Reports" row] Panel "Credit ledger"**: header H2 "Credit ledger" + Pill n `calendar-days` "01 – 31 Dec" + Button `download` "Export CSV".
     - Table columns **Date | Entry | Reference | Units | Balance**, e.g. `17 Dec • 15:26` · Purchase · CR-301 · +500 · 580.
     - Below the table, a 4-column KeyValue grid for the month: Opening credits · Purchases · Grants · Holds · Used units · Reversals · Expired · Closing availability.
- **Data shown**
  - Subtitle: `company.tradingName` / `plan.name` + " plan" / "Valid until " + `subscription.endDate` (D MMMM YYYY).
  - Fee per STC: `rateVersion.pvRateCents`. If `batteryRateCents` differs, show two rows, "PV fee per STC" and "Battery fee per STC". If a newer published rate version is scheduled, add small text under the value: "A$0.45 from 01 Jan 2027" (BRD p.5, prices apply prospectively).
  - Users: `seats.used` ("of") `planVersion.userLimit`. `seats.used` counts memberships with status `active` or `invited`. Renewal: `subscription.endDate`.
  - Usage period: the current calendar month in `company.timezone`, filtered by transaction date (BRD p.5 cash rule). The heading is "{MonthName} usage".
    - Paid STCs = Σ `billingEvent.paidUnits` where `paidAt` falls in the period, less units reversed in the period.
    - Service fees = Σ `billingEvent.feeTotalCents` for events paid in the period, less refunds in the period. Fees settled by credits count at fee value. Pending and failed attempts are excluded, and tax is excluded until agreed.
    - Available credits = `creditAccount.available` now. Reserved credits = Σ active `creditReservation.units`.
    - Unpaid exports = count of billing events with status `awaiting_payment` or `checkout_pending`.
  - Invoices table:
    - Invoice = `invoice.number`.
    - Job = `job.number`; credit-purchase invoices show "Credits • CR-301".
    - Units = `invoice.totalUnits`.
    - Rate = unit price cents; shows "Mixed" when PV and battery rates differ.
    - Amount = `invoice.totalCents`.
    - Status: `paid` → g `circle-check` "Paid"; `partially_refunded` → b `circle-dot` "Part refunded"; `refunded` → b `circle-dot` "Refunded"; `void` → n `minus` "Void".
    - Sort is by issue date descending. Cursor pagination, 20 rows, with a "Show more" link button.
- **Inputs**: none apart from pagination.
- **Actions**
  - Load: `GET /api/v1/billing/summary`, `GET /api/v1/billing/invoices?limit=20`, `GET /api/v1/billing/credits/ledger?from&to`.
  - Buy credits → `/billing/credits/buy`. It is disabled, with the reason as a tooltip, when `summary.creditPurchase.blockers` is non-empty: company restricted, no published credit price, or credits not on this plan.
  - Fee estimator → `/calculator`.
  - Invoices "Export CSV" → `GET /api/v1/billing/invoices/export` (`text/csv`, file `invoices_{companyCode}_{YYYYMMDD}.csv`). Columns: number, issue date, kind, job, PV units, battery units, unit prices, credits applied, total, tax, status, payment reference. Audit event `billing.invoices.exported`.
  - Ledger "Export CSV" → `GET /api/v1/billing/credits/ledger/export?from&to`. Audit event `billing.ledger.exported`.
- **States**
  - No invoices: the table body is replaced by muted text "No invoices yet. A receipt is created after each paid export or credit purchase."
  - Renewal within `platformSettings.renewalWarningDays` (default 30): Alert y `clock-3` **"Plan renewal due"** "Your Growth plan ends on 31 December 2026. Contact the platform operator to renew." It sits above the grid (BRD p.5 advance warnings).
  - Restricted or suspended company: Alert r `alert-triangle` **"Account restricted"** "New assignments and exports are blocked. Contact the platform operator." "Buy credits" is disabled.
  - No published rate: "Fee per STC" shows muted "Not published" and "Buy credits" is disabled with the reason "No published price for your plan."
  - Included allowance > 0: an extra key "Included STCs" "{used} of {included}".
  - Seats at or over the limit: the progress bar is full (100%). The Team page carries the warning.
- **Rules**
  - BRD p.11: certificate value, certificate quantity and platform fee stay separate. Credits pay the platform fee only.
  - BRD p.12: charge once per first approved export, and repeat downloads are free. Never allow a negative balance. Export company-scoped transactions and invoice copies.
  - BRD p.5: group paid usage by rate version; show tax separately once agreed; exclude pending and failed attempts.

### C22 — Review payment   (`/billing/checkout/:billingEventId`)

- **Sources**: `docs/design/screens/C22.html`; `…/C22_Review_payment.jpg`. No UI-folder equivalent. Counterparts: C19 "First final export" panel (entry point), S06 (rate), S14/S16.
- **Purpose and users**: confirm the fee quote for a job's first approved export, choose how to pay and start provider-hosted checkout. Requires `billing.checkout`, which is separate from review and approval (BRD p.4). Members with only `billing.view` see the page read-only; the CTA is disabled with the reason "You need permission to pay for exports."
- **Layout**
  1. Nav **Billing** active. Breadcrumb: … › **Review payment**.
  2. PageHeading:
     - H1 "Review payment".
     - p "SL-1048 / First approved export / Quote valid until 14:30 AEDT" = `{job.number} / {billingEvent.triggerLabel} / Quote valid until {quote.expiresAt HH:mm zzz}`. Prefix the date when the expiry is not today ("18 Dec 2026, 14:30 AEDT").
     - Right: Button `arrow-left` "Back to report" → `/jobs/:jobId/report` (C19).
  3. Grid `1.35fr 1fr`:
     - **Panel H2 "Payment method"** (stack):
       - Tile radio group (`role=radiogroup`; the selected tile is `.tile.active` with a trailing `circle-check`):
         - Mark g `credit-card`, **"Hosted checkout"**, small "Pay in Australian dollars".
         - Mark n `wallet`, **"Use prepaid units"**, small "80 credits available • pay the balance".
       - Grid of 2 fields: "Billing company" = "Bayline Solar Pty Ltd"; "Receipt email" = "accounts@example.test".
       - Alert b `info` **"One charge per approved export"** "A verified payment unlocks the report. Re-downloading the same paid version is free."
     - **Panel dark**:
       - Eyebrow "Fee quote • Q-1842".
       - KeyValue rows: "PV • 65 units" **A$26.00**; "Battery • 154 units" **A$61.60**; [only when > 0] "Included units applied" **−n**; "Prepaid units applied" **0**; "Rate" **40¢ per STC**.
       - Big **A$87.60** (amount payable now).
       - Small "Tax treatment to be confirmed". The demo copy is "Sample amount • tax treatment to be confirmed".
       - Button sun `lock-keyhole` "Continue to checkout".
- **Data shown** (`GET /api/v1/billing/events/:billingEventId`)
  - Quote fields: `quote.number`, `quote.expiresAt`.
  - Lines: `quote.pvUnits` × `pvRateCents` = `pvAmountCents`; `quote.batteryUnits` × `batteryRateCents` = `batteryAmountCents`; `quote.includedUnitsApplied`.
  - Rate: one value when the rates are equal; otherwise "PV 40¢ • Battery 45¢".
  - With Hosted checkout selected, "Prepaid units applied" is 0 and the big amount is `quote.totalCents`.
  - With "Use prepaid units" selected, "Prepaid units applied" is `credits.applicableUnits` = min(available, billable units after allowance), and the big amount is `totalCents − credits.applicableValueCents`. Sample: 80 credits → A$32.00 off → **A$55.60**.
  - Tile subtitle: `credits.available`. Field defaults: `company.billingName` (fallback `legalName`) and `company.billingEmail`.
- **Inputs**
  - Payment method: radio, required. Values `hosted` | `credits` (credits first, then hosted checkout for any balance). "Use prepaid units" is disabled when `credits.available = 0`; its small text becomes "No prepaid credits •" followed by a "Buy credits" link to `/billing/credits/buy`.
  - Billing company: text, required, 2–200 chars. Snapshotted onto the payment and the invoice.
  - Receipt email: email, required, ≤ 254 chars, valid address. Snapshotted.
- **Actions**
  - On load:
    - If `paidPaymentId` is set, redirect to `/billing/payments/:paidPaymentId`.
    - If `pendingPaymentId` is set, redirect to `/billing/payments/:pendingPaymentId`. The server checks for a delayed success before allowing a new payment (BRD p.12).
    - If there is no active quote, or it has expired or been superseded, call `POST /api/v1/billing/events/:id/quotes` once and show the new quote.
  - Changing the payment method is client-side display only; no API call.
  - "Continue to checkout" → `POST /api/v1/billing/events/:id/checkout`.
    - Header `Idempotency-Key` = UUID per quote + method. Body `{quoteId, method, billingName, receiptEmail}`.
    - The server re-validates: quote active, job and report version unchanged, estimate verified, company not restricted, rate version unchanged.
    - It then locks the billing event and, when credits are chosen, reserves them atomically: one active reservation per event, and the balance never goes negative.
    - It creates a provider-hosted session for the shortfall only.
    - Response `{paymentId, status, redirectUrl|null}`:
      - With a `redirectUrl`, the browser goes to the provider. The provider's return URL is `/billing/payments/:paymentId`.
      - If credits cover the full amount, no provider session is created. The server consumes the reservation, marks the event paid, posts ledger entries, issues an A$0.00 invoice and starts pack generation. The client navigates to `/billing/payments/:paymentId` (C23 variant).
    - Audit events: `billing.checkout.started`, `billing.credits.reserved`.
  - While submitting, the button reads "Opening secure checkout…" and the form is locked.
- **States** (the server returns `blockers[]` with a code and message; the client renders them)
  - `quote_expired` (a client timer fires at `expiresAt`, or a 409): Alert y `clock-3` **"Quote expired"** "Quantities or prices may have changed. Refresh the quote to continue." plus Button "Refresh quote" (`POST …/quotes`). The CTA is disabled.
  - Quote changed after a refresh: Alert b **"Quote updated"** "The amount changed from A$87.60 to A${new}. Check the details before you continue."
  - `estimate_unavailable` (rule missing or unverified, BRD p.11): the big figure reads "Estimate unavailable". Alert r **"Estimate unavailable"** "The applicable STC rule is missing or unverified. Charging is blocked until the platform publishes a verified rule." The CTA is disabled.
  - `job_changed` (report version superseded): Alert r **"Job changed"** "This job was reopened for review. A new quote is created after approval." The CTA is disabled.
  - `company_restricted`: Alert r **"Exports are blocked"** "Your subscription is restricted. Contact the platform operator." The CTA is disabled (BRD p.5).
  - `gateway_unavailable`: Alert r **"Payment service unavailable"** "Try again shortly. Reference {correlationId}." Hosted checkout is disabled; paying fully with credits stays allowed.
  - 409 `credits_changed` at submit: Alert y "Your credit balance changed. The quote has been refreshed."
- **Rules**
  - BRD p.12 rows Quote, Reserve and Pending: snapshot units, rates, allowance, credit balance, fee in cents, tax policy and expiry; requote expired or changed jobs.
  - BRD p.15: `POST /billing/checkout` snapshots the rules and locks the billing event.
  - BRD p.11: a missing rule never charges zero.
  - Acceptance test T10.

### C23 — Payment confirmed   (`/billing/payments/:paymentId` · `export_fee` · `succeeded`)

- **Sources**: `docs/design/screens/C23.html`; `…/C23_Payment_confirmed.jpg`. No UI-folder equivalent. Counterparts: the S16 timeline ("Payment verified 14:12 • event 9832", "Receipt generated 14:12 • INV-881", "Export released 14:13 • report v2") and C30.
- **Purpose and users**: confirm a verified payment and present the final pack and payment record. Requires `billing.view`; the pack button requires `reports.download`.
- **Layout**
  1. Nav **Billing** active. Breadcrumb: … › **Payment confirmed**.
  2. PageHeading: H1 "Payment confirmed"; p "The payment provider has verified TX-3519. Your final pack is ready." Variants:
     - Credits only: "Prepaid credits covered this export. Your final pack is ready."
     - Pack still generating: "… Your final pack is being generated."
  3. Grid `1.2fr 1fr`:
     - **Panel H2 "Evidence pack • v2"**: a Sheet, then small text below it "Preview • Cover page only" (demo adds " • Contains demonstration data"). The Sheet contains:
       - A row with the logo "Solara" and Pill g `circle-check` "Approved".
       - Eyebrow "Installation report / SL-1048".
       - Big "Linden Road solar".
       - p "18 Linden Road, Brighton VIC 3186".
       - Photo (cover image, 154 px high).
       - KeyValue rows: "Installer" **Leo Chen**, "System" **11 kW PV + 30 kWh storage**, "Serials" **29 of 29**, "Signatures and COES" **Reviewed**, "Indicative STCs" **219**.
     - **Right stack**:
       - Alert g `circle-check` **"Export unlocked"** "A$87.60 received at 14:12 AEDT. A receipt has been sent."
       - Panel H2 "Payment record": KeyValue "Invoice" **INV-881**, "STC units" **219**, "Rate" **A$0.40**, "Amount" **A$87.60**, "Export version" **v2**.
       - Button primary `file-down` "Open final pack preview" → `/jobs/:jobId/report/2` (C48).
       - Button `receipt` "View receipt" → `/billing/invoices/:invoiceId` (C35).
- **Data shown**
  - From `GET /api/v1/billing/payments/:paymentId`:
    - `payment.reference`, `payment.amountCents`, `payment.verifiedAt`.
    - `invoice.number`, `invoice.delivery.status`.
    - `billingEvent.paidUnits`, rate cents.
  - From `reportVersion`:
    - `version`, `status`.
    - The cover snapshot: `jobName`, `siteAddress`, `leadInstallerName`, `dcKw`, `usableKwh`, `serialsCaptured` of `serialsRequired`, `signaturesDocsStatus`, `indicativeStcs`.
    - `coverAssetId`, rendered through a signed preview URL.
- **Inputs**: none.
- **Actions**: the two buttons above. Audit events `payment.succeeded`, `invoice.issued` and `report.generated` are written by the server when the payment is verified, not by this page.
- **States**
  - Pack generating (`reportVersion.status = generating`): Alert b `loader` **"Generating final pack"** "This usually takes under a minute." "Open final pack preview" is disabled. Poll `GET /api/v1/jobs/:jobId/reports/:version` every 5 s.
  - Generation failed: Alert r **"Pack generation failed"** "Your payment is recorded. Retry generation — you won’t be charged again." plus Button "Retry generation" → `POST /api/v1/jobs/:jobId/reports/:version/generate`. The retry uses the same billing event (BRD p.12 Success row).
  - Receipt delivery failed: the alert's second sentence becomes "We couldn’t send the receipt. Open the receipt to resend it."
  - Any other status renders the C47 or C36 variant.
- **Rules**
  - BRD p.12: a browser return alone never unlocks the report. Verification posts one immutable ledger entry, consumes the reservation once, marks the event paid and creates the receipt.
  - BRD p.10: pack contents.
  - Acceptance tests T10 and T11.

### C24 — Team members   (`/team`)

- **Sources**: `docs/design/screens/C24.html`; `…/C24_Team_members.jpg`. The UI-folder equivalent, `04-Installation-Team.jpg`, is covered by another group. Counterparts: M24 (credentials in the app), M32 (activation), C07/C10 (assignment checks).
- **Purpose and users**: directory of members with role, login channel, credential expiry, open work and status. Requires `team.view`. "Invite user" requires `team.invite`; "Manage roles" requires `roles.view`.
- **Layout**
  1. Nav **Team members** active. Breadcrumb: … › **Team members**.
  2. PageHeading: H1 "Team members"; p "Manage access, credentials and availability across your company." Right: Button `shield` "Manage roles" → `/roles`; Button primary `user-plus` "Invite user" → `/team/invite`.
  3. Toolbar (`.between`):
     - Search slot `search` "Search people or credentials". Matches name, email, mobile and accreditation number; debounced 300 ms.
     - Filter "All roles": All roles, then each company role.
     - Filter "Mobile access": Any access / Mobile / Web / Web and mobile.
     - Filter "Credential status": Any / Verified / Expiring / Expired / Pending verification / Missing / Not applicable.
     - Search and filters are kept in the URL (`?q=&role=&access=&credential=`) and restored on return (BRD p.13).
  4. **Panel**: H2 "Company directory" + Pill b `users` "18 / 25 seats".
     - Table columns **Name | Role | Access | Credential expiry | Open jobs | Status**.
     - Sample: **Leo Chen** with small "leo@example.test" · Installer · Mobile · 18 Sep 2027 · 3 · Pill g `circle-check` "Active".
     - Clicking a row opens `/team/:memberId` (C25 edit mode; the prototype target is C25).
  5. **Alert y `clock-3` "Expiry warning"**: "Check Jack’s renewal before assigning work scheduled after 5 January 2027."
- **Data shown**
  - Name: `user.firstName` + `lastName` (bold) with `user.email` (small).
  - Role: role names joined with " + ".
  - Access: `membership.loginAccess` → "Mobile" | "Web" | "Web and mobile".
  - Credential expiry: the earliest `credential.expiresOn` among the member's required credentials. Shows "Not applicable" when none of the member's permissions is regulated, and red "Missing" when a credential is required but none is verified.
  - Open jobs: count of distinct jobs that are not closed and have an active assignment for the member.
  - Status pill, by precedence:
    1. Suspended — n `minus` "Suspended".
    2. Invited — b `mail` "Invited", with small "Invited 16 Dec".
    3. Credential expired — r `alert-circle` "Expired".
    4. Credential expiring within `credentialExpiryWarningDays` (default 30) — y `clock-3` "Expiring".
    5. Otherwise — g `circle-check` "Active".
  - Seats pill: `meta.seats.used` / `meta.seats.limit`.
  - Alerts come from `meta.credentialAlerts[]`, one per member, at most 3, then "and {n} more".
    - Expiring: "Check {firstName}’s renewal before assigning work scheduled after {expiresOn D MMMM YYYY}."
    - Expired: Alert r `alert-circle` **"Credential expired"** "{firstName} can’t be assigned regulated tasks until a current credential is verified."
- **Inputs**: search, the three filters, and sorting (default last name ascending; Name, Credential expiry and Open jobs are sortable). Cursor pagination, 50 rows.
- **Actions**: `GET /api/v1/team/members?q&roleId&access&credentialStatus&sort&cursor`; the response includes `meta.seats` and `meta.credentialAlerts`. Buttons and row clicks as in the layout.
- **States**
  - No filter results: "No team members match these filters." plus a link button "Clear filters".
  - Seats at the limit: Pill y "25 / 25 seats". "Invite user" is disabled with the tooltip "Your plan allows 25 users. Remove a user or contact the platform operator."
  - Over the limit after a plan change: Pill r.
  - Suspended company: the page is read-only. In a restricted company, invitations are still allowed.
- **Rules**
  - BRD p.4: invite by verified email or mobile; record licence, accreditation, scope, expiry and evidence; require activation; revoke sessions on removal; reassign open work.
  - BRD p.5: revoke compromised users immediately.
  - BRD p.7: validate credentials and expiry before assignment.
  - Acceptance test T04.

### C25 — Invite a team member   (`/team/invite`; edit mode `/team/:memberId`)

- **Sources**: `docs/design/screens/C25.html`; `…/C25_Invite_a_team_member.jpg`. No assigned UI-folder equivalent. Counterparts: M32 "Verify your invitation" (6-digit "Code from your email", then set a password), M24.
- **Purpose and users**: invite a member with a role, login channel and credentials, or edit an existing member. The prototype reuses this layout for C24 rows, pre-filled with Leo Chen. Invite requires `team.invite`, edit requires `team.manage`, and setting "Verified" requires `team.verify_credentials`.
- **Layout**
  1. Nav **Team members** active. Breadcrumb: … › **Invite a team member** (edit mode: **{fullName}**).
  2. PageHeading: H1 "Invite a team member"; p "Grant a role, specify the permitted device and check credentials."
     - Edit mode: H1 "{fullName}", p "{role} • {status label}".
     - Edit-mode actions on the right: `mail` "Resend invitation" (invited members only); `.btn.danger` `user-x` "Suspend access", or `user-check` "Reactivate" when suspended; `.btn.danger` `trash-2` "Remove user".
  3. Grid `1.52fr 1fr`:
     - **Panel H2 "User details"** (stack):
       - Grid of 2 fields, in this order (sample values in brackets):
         - First name [Leo] · Last name [Chen]
         - Email [leo@example.test] · Mobile [0491 570 007]
         - Role [Installer ▾] · Login access [Mobile app ▾]
         - Accreditation [DEMO-0192] · Scope [PV and battery ▾]
         - Expiry [18/09/2027 📅] · Verification status [Verified ▾]
       - Drop zone `cloud-upload`, H2 "Credential document", small "Verified by Nina Patel • 15 Dec 2026". When empty, the small text reads "Drag a PDF or image here, or browse • Max 10 MB".
       - Footer (`.between`): Button `arrow-left` "Cancel" → `/team`; Button primary `arrow-right` "Send invitation" (edit mode: `save` "Save changes").
     - **Right stack**:
       - Panel H2 "Effective permissions". Each `.item` links to `/roles/:roleId`:
         - Mark g `briefcase` **Assigned jobs**, small "Read project details", Pill g `circle-check` "Allowed".
         - Mark g `camera` **Site photos**, small "Capture and resubmit", "Allowed".
         - Mark g `signature` **Installer declaration**, small "Sign as self", "Allowed".
         - Mark n `wallet` **Billing**, small "Company only", Pill n `minus` "Denied".
       - Alert b `info` **"Activation link"** "The new user will receive a one-time link to set up mobile login." The text says "web login" or "mobile and web login" to match Login access.
- **Data shown**
  - `GET /api/v1/team/invite-options` → `{roles:[{id,name,webAccess,mobileAccess,requiredCredentialTypes[]}], seats, canVerifyCredentials, blockers[]}`.
  - Edit mode: `GET /api/v1/team/members/:memberId` → member, roles, credential (with `verifiedBy.name` and `verifiedAt`), invitation status and `version`.
  - Effective permissions: `GET /api/v1/roles/:roleId/effective-permissions?channels=mobile,web`. It returns module groups `{group, summary, allowed}`; denied groups use the summary "Company only" or "Not granted".
- **Inputs**
  - First name and Last name: required, 1–60 chars; letters, spaces, `'` and `-`.
  - Email:
    - Required when login access includes web, and at least one of Email or Mobile is always required (BRD p.4).
    - Valid address, ≤ 254 chars, stored lower-case.
    - Must not match an active or invited member of this company: error "This person is already a member." Existing identities in other companies may be invited without disclosure.
  - Mobile: optional. AU mobile (`04xx xxx xxx` or `+61 4xx xxx xxx`), stored in E.164 (`+61491570007`) and shown as `0491 570 007`.
  - Role: required single select of company roles. Changing it refreshes Effective permissions and the credential requirement.
  - Login access: required. Options "Mobile app" | "Web portal" | "Web and mobile", limited to the channels the role enables (`role.webAccess` / `role.mobileAccess`).
  - Credential block (Accreditation, Scope, Expiry, Verification status, document):
    - Shown and required only when the role grants a regulated permission (`declarations.sign_*`).
    - Otherwise it is hidden and C24 shows "Not applicable".
    - The credential type is derived from the regulated permission (installer accreditation, designer accreditation, electrical licence), never from the role name (BRD p.4).
    - Accreditation: text, 2–40 chars; case and leading zeros preserved.
    - Scope: "PV" | "Battery" | "PV and battery".
    - Expiry: DD/MM/YYYY, required, and must be later than today for "Verified".
    - Verification status: "Pending verification" | "Verified" | "Rejected". "Verified" requires `team.verify_credentials` and an uploaded document that passed the malware scan; the verifier's name and the timestamp are recorded.
    - Document: PDF, JPG or PNG up to 10 MB. Scan state shows as "Scanning…", "Clean" or "Rejected".
- **Actions**
  - Upload: `POST /api/v1/files/uploads {purpose:"credential_document", fileName, contentType, sizeBytes}` → `{fileId, uploadUrl}`, then PUT to the signed URL, then `POST /api/v1/files/:fileId/complete`. The server scans the file and stores its hash.
  - "Send invitation" → `POST /api/v1/team/invitations` with an `Idempotency-Key` header.
    - Body: `{firstName,lastName,email,mobile,roleIds:[id],loginAccess,credential?:{type,number,scope,expiresOn,verificationStatus,fileId}}`.
    - The server creates the membership (`invited`), the credential and an invitation: a single-use link token plus a 6-digit code, expiring after 72 h. Email is queued through the outbox, plus SMS when a mobile number exists and the app channel is enabled. No password is ever sent.
    - The client shows the toast "Invitation sent to {email}" and navigates to `/team`.
    - Audit events: `team.invitation.sent`, `credential.created`, `credential.verified`.
  - "Save changes" → `PATCH /api/v1/team/members/:memberId` with `If-Match`; then the toast "Changes saved" and `/team`.
    - Removing a channel revokes that channel's sessions immediately.
    - Audit event `team.member.updated` with before and after values.
  - "Resend invitation" → `POST /api/v1/team/invitations/:invitationId/resend`. The previous token is invalidated. Limited to 5 resends a day.
  - "Suspend access": a modal asks "Suspend {name}?" with a required Reason → `POST /api/v1/team/members/:memberId/suspend {reason}`. Sessions are revoked at once and open assignments are flagged for reassignment. "Reactivate" → `POST …/reactivate`.
  - "Remove user":
    - A modal "Remove {name}" lists the member's open assignments (`GET /api/v1/team/members/:memberId/open-assignments`). Each needs a "Reassign to" choice from eligible members with valid credentials, and a reason is required.
    - Confirm → `POST /api/v1/team/members/:memberId/remove {reason, reassignments:[{assignmentId,toMemberId}]}`.
    - The server revokes sessions, reassigns the work and notifies the former and new owners (BRD p.7). Audit event `team.member.removed`.
- **States**
  - Seat limit reached: Alert y **"Seat limit reached"** "Your plan allows 25 users. Remove a user or contact the platform operator." Send is disabled.
  - 403 `grant_exceeds_own`: "You can’t grant permissions you don’t hold."
  - Removing or suspending yourself, or the last active Company Admin: 409 with the message "At least one active Company Admin is required."
  - Expired credential (edit mode): the status reads "Expired" and Alert r explains that regulated assignments are blocked.
  - Scan rejected: the drop zone shows "This file was rejected by the security scan."
  - Invitation bounced (async): the C24 status becomes r "Invitation failed" and a notification is sent.
- **Rules**
  - BRD p.4: verified email or mobile; credential record with evidence; activation required; never a reusable password; session revocation; reassignment.
  - BRD p.7: credential, expiry and scope are validated at assignment.
  - Acceptance test T04: an expired installer blocks dispatch.

### C26 — Roles & permissions   (`/roles`, `/roles/:roleId`)

- **Sources**: `docs/design/screens/C26.html`; `…/C26_Roles_permissions.jpg`. No assigned UI-folder equivalent. BRD p.4 ("Create a role and grant mobile access").
- **Purpose and users**: list company roles and edit a role's scope and per-channel permissions. Requires `roles.view`; editing requires `roles.manage`.
- **Layout**
  1. Nav **Roles & access** active. Breadcrumb: … › **Roles & permissions**.
  2. PageHeading: H1 "Roles & permissions"; p "Create custom roles within Bayline Solar. Platform settings remain restricted." Right: Button primary `plus` "Create role" → `/roles/new`.
  3. Grid `1fr 2fr`:
     - **Panel H2 "Company roles"**: `.item` links to `/roles/:roleId`, each with a mark, the **name** and a small "{n} people" ("1 person"). The trailing element is one of:
       - Pill n `minus` "System" for system roles.
       - Pill b `circle-dot` "Editing" for the selected role.
       - `chevron-right` otherwise.
       Mark colours: system n, selected b, others g. Sample:
       - Company Admin (`shield`, 2 people, System)
       - Installer (`hard-hat`, 7)
       - Technician (`wrench`, 4, Editing)
       - Designer (`pencil-ruler`, 2)
       - Electrician (`zap`, 2)
       - Reviewer (`clipboard-check`, 1 person)
     - **Panel H2 "Edit role"** (stack):
       - Grid of 2 fields: "Role name" [Technician]; "Access scope" [Assigned jobs ▾].
       - `.smalltable` with columns **Permission | Mobile app | Web portal**. Each cell is a toggle pill (`role=switch`): g `circle-check` "Allowed" or n `minus` "Off". Sample rows (Technician):

         | Permission | Mobile app | Web portal |
         |---|---|---|
         | Read assigned jobs | Allowed | Off |
         | Capture photos and serials | Allowed | Off |
         | Resubmit returned tasks | Allowed | Off |
         | Sign installer declaration | Off | Off |
         | Approve jobs and pay | Off | Off |

         Production lists every catalogue key (section 0.6) with module group header rows.
       - Alert b `info` **"Protected permissions"** "Only Super Admin can create global tasks, change equipment records or set STC prices."
       - Button primary `check` "Save role".
- **Data shown**
  - `GET /api/v1/roles` → `[{id,name,icon,isSystem,memberCount,scope,webAccess,mobileAccess}]`, in display order: system roles first, then by name.
  - `GET /api/v1/roles/:roleId` → `{…, grants:[{key,channel}], version}`.
  - `GET /api/v1/permissions` → catalogue `[{key,module,label,description,channels[],regulated,grantableByMe}]`.
  - `/roles` with no id selects the first non-system role (`aria-current`).
- **Inputs**
  - Role name: required, 2–60 chars, unique (case-insensitive) within the company.
  - Access scope: "Assigned jobs" | "All company jobs".
  - Matrix cells:
    - A channel the key does not support (for example web capture) shows a non-toggle n `lock` "Off" with the tooltip "Site capture is only available in the field app".
    - Keys where `grantableByMe=false` are disabled with the tooltip "You can’t grant a permission you don’t hold." (BRD p.4).
    - Turning on any web cell sets `role.webAccess=true`; any mobile cell sets `mobileAccess=true`.
- **Actions**
  - Selecting another role with unsaved changes opens a modal **"Discard changes?"** (Cancel / Discard).
  - "Save role" → `PUT /api/v1/roles/:roleId` with `If-Match` and body `{name,scope,webAccess,mobileAccess,grants:[{key,channel}]}`.
    - The server validates: catalogue keys only, platform keys rejected, channel support, own grant rights, name uniqueness, and the role is not a system role.
    - When the change removes permissions that open assignments rely on, the server returns 409 `impact_confirmation_required` with `{membersAffected, openAssignments}`. The client shows a modal **"Apply changes to {n} people?"** "{m} open assignments use these permissions. Reassign them from the job team tab if needed." (Cancel / Apply), and Apply retries with `?confirmImpact=true`.
    - On success, the toast "{name} role saved" appears and the user stays on `/roles/:roleId`. The prototype navigates to C24 instead.
    - Permission changes apply on the members' next request through the permission version check.
    - Audit event `role.updated` with before and after grants.
  - [Addition] For custom roles with 0 members, a `.btn.danger` `trash-2` "Delete role" opens a confirm modal → `DELETE /api/v1/roles/:roleId` → `/roles`. Audit event `role.deleted`.
- **States**
  - System role selected: all controls are disabled and every permission shows as "Allowed". Alert n `lock` **"System role"** "Company Admin permissions are fixed. At least one active Company Admin is required." "Save role" is hidden.
  - No `roles.manage`: the page is read-only and "Create role" is hidden.
  - 409 stale record: see section 0.5.
- **Rules**
  - BRD p.4: deny by default; choose actions by module, channel and scope; check against the administrator's own grant rights; platform permissions are reserved at the API and database layers; a role name alone never authorises a regulated action. Signing also requires the job assignment and a verified credential.
  - Independent review of a member's own submission is enforced at approval, not here (BRD p.4).
  - Acceptance test T01: company authoring of tasks fails.

### C27 — Operations reports   (`/reports`)

- **Sources**: `docs/design/screens/C27.html`; `…/C27_Operations_reports.jpg`. UI folder `12-Reports.jpg` adds a job report list (see UI-12; it is added here as the "Installation reports" panel). BRD p.2 pilot measures, BRD p.5.
- **Purpose and users**: track job progress, evidence completeness and rework by crew. Requires `reports.view`; the export requires `reports.export`. Data is company-wide.
- **Layout**
  1. Nav **Reports** active. Breadcrumb: … › **Operations reports**.
  2. PageHeading: H1 "Operations reports"; p "Track job progress, evidence completeness and rework by crew."
     - Right: Button `calendar-days` "01 – 17 Dec 2026" opens a date-range picker with presets This month, Last month, Last 30 days and Custom. The range is formatted "01 – 17 Dec 2026", "28 Nov – 17 Dec 2026" or "15 Dec 2026 – 05 Jan 2027".
     - Then Button `download` "Export CSV".
  3. KPI grid (4 columns), each `.panel.kpi`:
     - "First-pass approval", mark g `check`: **88%**, small "44 of 50 submissions".
     - "Returned jobs", mark r `rotate-ccw`: **6**, small "3 serial issues".
     - "Median export time", mark y `clock-4`: **2.4 days**, small "From assignment".
     - "Total STCs", mark b `ticket`: **4,862**, small "Indicative quantity".
  4. Grid `1.5fr 1fr`:
     - **Panel H2 "Jobs created"** + Pill n `calendar-days` "01 – 17 Dec"; p "Daily jobs across all crews".
       - SVG area/line chart: line `#00796a` 3.3 px; gradient fill `#42baa2` from 0.36 to 0.015 opacity; dashed gridlines `#d8e3e4`; a 6 px end-point dot.
       - The y-axis has 4 "nice" intervals (sample 0/25/50/75/100). X labels appear every ~4 days (01, 05, 09, 13, 17 Dec).
       - Hover or focus shows the tooltip "{D MMM}: {n} jobs".
     - **Panel H2 "Reasons for return"**: a donut (158 px, 116 px inner circle) with centre **6** and small "Total". Below it, a 2-column legend of dot + label + bold count: Serial 3 (`#08796a`), GPS 1 (`#fdc85c`), Photo 1 (`#6e94cc`), Document 1 (`#de6b6b`). Additional reasons use Signature `#9b7fd1` and Other `#9aaab0`. Zero-count reasons are hidden.
  5. **Panel H2 "Crew breakdown"**: Table **Lead installer | Submitted | First pass | Returned | Median time**. Sample: Leo Chen · 20 · 18 · 2 · 2.2 days.
  6. **[UI-12 addition] Panel H2 "Installation reports"** + Button `download` "Export CSV".
     - Table **Job | Customer / site | Type | PV capacity | Est. STCs | Status | (action)**.
     - Job is the teal bold `job.number`. Customer / site is the bold customer name with small "{suburb}, {state}". Type is "PV" or "PVB". PV capacity is e.g. "11 kW". Est. STCs is the indicative quantity, or "Unavailable".
     - Status pills follow C02: Assigned n `minus`; In progress b `circle-dot`; In review y `clock-3`; Correction r `alert-circle`; Approved g `circle-check`; Exported g `circle-check`.
     - The action is Button `arrow-right` "View" → `/jobs/:jobId/report` (C19), and the whole row is clickable.
- **Data shown** (`GET /api/v1/reports/operations?from&to`)
  - Jobs are included by installation date within the range (BRD p.5 operational rule). "Jobs created" is the exception and uses `job.createdAt` (local date).
  - First-pass approval = jobs whose first submission was approved without any return ÷ jobs with a first submission (BRD p.2). It shows "—" when the denominator is 0.
  - Returned jobs = jobs with at least one return decision. The caption is "{count} {top reason} issues".
  - Median export time = median of (`exportedAt` − `firstAssignedAt`) in days, 1 dp, over exported jobs.
  - Total STCs = Σ current indicative estimates. Jobs with an unavailable estimate are excluded and counted in the caption "+{n} unavailable".
  - Reasons = count of return issues by `returnIssue.reason`.
  - Crew rows are grouped by `job.leadInstallerId`: submitted, first pass, returned and the median time per installer.
  - The installation list comes from `GET /api/v1/reports/installations?from&to&cursor` (20 rows, installation date descending).
- **Inputs**: date range (required, at most 366 days, `from` ≤ `to`). It is kept in the URL (`?from=2026-12-01&to=2026-12-17`).
- **Actions**
  - Header "Export CSV" → `GET /api/v1/reports/operations/export?from&to`, file `operations_{from}_{to}.csv`, containing KPIs, the daily series, reasons and crew rows. Audit event `report.operations.exported`.
  - Panel "Export CSV" → `GET /api/v1/reports/installations/export?from&to`.
- **States**
  - No data in the range: KPIs show "—" with small "No submissions in this period". The chart shows a flat line, and the donut becomes a grey ring with "No returns in this period". The tables read "No submissions in this period."
  - Range over 12 months: the inline error "Choose a range of up to 12 months."
  - Export buttons are disabled while loading.
- **Rules**: BRD p.2 (first-pass ratio, returns by reason, median time from assignment to export) and BRD p.5 (installation date for operational reports).

### C28 — Company settings   (`/settings`)

- **Sources**: `docs/design/screens/C28.html`; `…/C28_Company_settings.jpg`. UI folder `14-Settings.jpg` adds "Currency" and an "Integration status" panel (see UI-14). Counterpart: S21 (platform defaults).
- **Purpose and users**: company profile, contacts, alert preferences and a subscription summary. `settings.view` gives read-only access; edits require `settings.manage`.
- **Layout**
  1. Nav **Settings** active. Breadcrumb: … › **Company settings**.
  2. PageHeading: H1 "Company settings"; p "Manage your company profile, contacts and alert preferences." Right: Button `lock-keyhole` "My security" → `/settings/security`.
  3. Grid `1.5fr 1fr`:
     - **Panel H2 "Business details"** (stack):
       - Grid of 2 fields:
         - Trading name [Bayline Solar] · State [Victoria ▾]
         - Office email [office@example.test] · Phone [(03) 5550 0100]
         - Retailer [Bayline Solar ▾] · Default partner [Southern Partners ▾]
         - Time zone [Australia/Melbourne ▾] · Customer updates [Email and SMS ▾]
       - Full-width field "Office address" [30 Bay Road, Brighton VIC 3186].
       - Button primary `save` "Save profile".
     - **Right stack**:
       - **Panel H2 "Notifications"** (`.item` rows, each opening an edit modal):
         - Mark g `bell` **New assignments**, small "Push and email", Pill g `circle-check` "Enabled".
         - Mark g `clock-4` **Due tasks**, small "One hour before", "Enabled".
         - Mark g `shield` **Security changes**, small "Email", "Enabled".
       - **Panel H2 "Subscription"**: KeyValue "Plan" **Growth**, "Valid to" **31 Dec 2026**, "Usage rate" **40¢ per STC**, and [UI-14] "Currency" **AUD**.
       - **[UI-14 addition] Panel H2 "Integration status"**: read-only `.item` rows, each with a mark icon, the name and a small "Checked {HH:mm zzz}" or provider message:
         - `map` Maps / geocoding
         - `mail` Email & SMS
         - `credit-card` Payment gateway
         - `hard-drive` Private file storage
         - `boxes` Approved equipment data
         Pills: Connected g `circle-check`; Degraded y `clock-3`; Outage r `alert-circle`; Not connected n `minus`.
- **Data shown**
  - `GET /api/v1/company/settings` → `{profile:{tradingName, state, officeEmail, phoneE164, retailerId, defaultPartnerId, timezone, customerUpdateChannels, officeAddress, legalName, abn, version}, subscription:{planName, endDate, rateCentsDisplay}, currency:"AUD"}`.
  - `GET /api/v1/company/notification-policies`.
  - `GET /api/v1/company/integration-status`.
  - Select options come from `GET /api/v1/retailers` and `GET /api/v1/partners` (owned by the job-creation spec).
- **Inputs**
  - Trading name: required, 2–120 chars. Legal name and ABN are platform-managed, read-only and not shown.
  - State: ACT | NSW | NT | QLD | SA | TAS | VIC | WA, shown as full names ("Victoria").
  - Office email: optional, valid address.
  - Phone: optional, AU landline or mobile, stored in E.164 and displayed in AU format.
  - Retailer and Default partner: optional selects.
  - Time zone: required. Australian IANA zones: Australia/Sydney, Melbourne, Brisbane, Adelaide, Darwin, Perth, Hobart, Lord_Howe, Broken_Hill, Eucla. Changing the State pre-selects that state's default zone.
  - Customer updates: "Email and SMS" | "Email only" | "SMS only" | "Off".
  - Office address: Australian address lookup with a manual fallback (unit, number, street, suburb, state, postcode), stored structured.
  - Notification modal **"{policy name}"** fields:
    - "Enabled" toggle.
    - "Channels": checkboxes Push / Email / SMS, limited to the channels the platform template supports.
    - "When" (Due tasks only): 15 minutes / 30 minutes / One hour / Two hours / One day before.
    - Buttons Cancel / Save.
    - **Security changes** is locked: always enabled with Email, and the note "Security alerts can’t be turned off."
- **Actions**
  - "Save profile" → `PATCH /api/v1/company/profile` with `If-Match`. On success: the toast "Company profile saved" and the user stays on `/settings` (the prototype navigates to C01). Audit event `company.profile.updated` with before and after values.
  - Notification modal Save → `PUT /api/v1/company/notification-policies/:eventKey {enabled, channels[], leadTimeMinutes}`. Audit event `notification_policy.updated`.
  - "My security" → `/settings/security`.
- **States**
  - Read-only (no `settings.manage`): fields are disabled and Save is hidden.
  - 409 stale record: see section 0.5.
  - Address lookup outage: Alert y "Address lookup is unavailable. Enter the address manually."
  - Integration outage: Pill r, with an item tooltip from `message` (BRD p.14, show outages).
- **Rules**
  - BRD p.5: legal name and ABN are recorded by the Super Admin; reminder schedules and templates are platform-owned, and companies only choose enabled channels and lead times.
  - BRD p.13: Australian English and local time zone.
  - Currency is fixed to AUD (BRD p.13; design tokens).

### C29 — Notifications   (`/notifications`)

- **Sources**: `docs/design/screens/C29.html`; `…/C29_Notifications.jpg`. UI folder `13-Notifications.jpg` (see UI-13). Counterparts: M23 (field alerts), S17 (delivery).
- **Purpose and users**: the member's own feed of updates and company approval requests. Any signed-in member sees it. Support items are delivered only to holders of `support.approve`.
- **Layout**
  1. Nav **Notifications** active. Breadcrumb: … › **Notifications**.
  2. PageHeading: H1 "Notifications"; p "Review updates and requests requiring company approval." Right: Button `settings-2` "Preferences" → `/settings#notifications` (C28).
  3. Tabs: **All activity** (active) | Job alerts | Signatures | Billing | Support.
     - The tabs filter the feed through `?category=all|job|signature|billing|support`. The prototype hrefs (C18, C16, C21, C51) are representative destinations, not tab targets.
     - [Addition] An unread count is shown after a tab label when it is above 0, e.g. "Job alerts 3".
  4. **Panel H2 "Today"**, repeated per day group ("Today", "Yesterday", then "15 Dec 2026"). Items are `.item` links:
     | Mark | Title | Small | Pill |
     |---|---|---|---|
     | y `shield` | Support access request • SUP-081 | One upload event for SL-1048 • 30 minutes | y `clock-3` "Review" |
     | b `scan-line` | Module 06 submitted | SL-1048 • 12:18 AEDT | b `circle-dot` "Review" |
     | r `map-pin` | Location exception | SL-1041 • 11:58 AEDT | r `alert-circle` "Flagged" |
     | g `file-text` | Safety certificate uploaded | SL-1046 • 10:10 AEDT | g `circle-check` "Received" |
     | y `signature` | Signature link expired | SL-1038 • 09:34 AEDT | y `clock-3` "Resend" |
     Unread items have a teal 8 px dot before the title.
  5. Alert b `info` **"Model not listed?"** "Email the platform operator with the manufacturer, model, rating and listing reference. Only the operator can publish a product." The words "Email the platform operator" are a `mailto:` link to `platform.supportEmail` from `/api/v1/me`, with the subject "Model request – {company}".
- **Data shown**
  - `GET /api/v1/notifications?category&cursor&limit=30` → `[{id, category, type, title, context, icon, severity, actionState, linkPath, createdAt, readAt}]`.
  - Group headers use `createdAt` in `company.timezone`. The small line is `{job.number} • {HH:mm zzz}` for job items, or the type-specific context.
  - Mark colour follows severity: info b, warning y, critical r, success g, neutral n.
  - Pills come from `actionState`:

    | actionState | Pill |
    |---|---|
    | `review` (approval) | y `clock-3` "Review" |
    | `review` (submitted work) | b `circle-dot` "Review" |
    | `flagged` | r `alert-circle` "Flagged" |
    | `received` | g `circle-check` "Received" |
    | `resend` | y `clock-3` "Resend" |
    | `pending` | y `clock-3` "Pending" |
    | `resolved` | n `minus` "Done" |

    The state is recomputed when the linked record changes; for example, a granted support request becomes g "Granted".
  - Category map: Job alerts = `evidence.*`, `serial.*`, `review.*`, `document.*`, `job.*`; Signatures = `signature.*`; Billing = `payment.*`, `invoice.*`, `credits.*`, `subscription.*`; Support = `support.*`. Team and security items (`credential.*`, `invitation.*`, `security.*`) appear only under All activity.
- **Inputs**: tab selection, and the "Load earlier" link button (cursor pagination).
- **Actions**
  - Clicking an item → `POST /api/v1/notifications/:id/read` (fire-and-forget), then navigate to `linkPath`. Prototype targets:
    - Support → `/support/:requestId` (C51)
    - Module submitted → C44 (resubmission review in the job workspace)
    - Location exception → `/jobs/:jobId/photos/:assetId` (C14)
    - Safety certificate → `/jobs/:jobId/documents` (C17)
    - Signature link expired → `/jobs/:jobId/signatures` (C16)
  - If the target is gone or now forbidden, the toast "This item is no longer available."
  - [Addition] A `.btn.link` "Mark all as read" next to Preferences → `POST /api/v1/notifications/read-all`.
  - The header bell calls `GET /api/v1/notifications/unread-count`, polled every 60 s.
- **States**
  - Empty: "You’re all caught up." with a muted `bell` icon. An empty tab reads "No {tab} notifications."
  - Loading: skeleton rows.
  - Items are never deleted by the user; retention is set by platform policy.
- **Rules**
  - BRD p.10: a notification for each return, signature request, expiry and decision.
  - BRD p.12: notification delivery is retried independently of payments.
  - BRD p.6: only the operator publishes products; a missing model becomes a request to the platform team.

### C35 — Invoice INV-881   (`/billing/invoices/:invoiceId`)

- **Sources**: `docs/design/screens/C35.html`; `…/C35_Invoice_INV_881.jpg`. No UI-folder equivalent. Counterparts: S14 and S16 (TX-3519 → INV-881).
- **Purpose and users**: view a platform service receipt. Requires `billing.view`; download and resend require `billing.invoices_download`.
- **Layout**
  1. Nav **Billing** active. Breadcrumb: … › **Invoice INV-881**.
  2. PageHeading: H1 "Invoice INV-881"; p "Bayline Solar / Platform service charge / Receipt". The demo copy ends with "Sample receipt"; credit purchases use "/ Prepaid credits".
     - Right: Button `arrow-left` "All invoices" → `/billing`.
     - [Addition, BRD p.4 invoice download and p.12 invoice copies] Button `download` "Download PDF".
  3. Grid `1.5fr 1fr`:
     - **Panel** (stack):
       - A `.between` row with the logo "Solara" and Pill g `circle-check` "Paid".
       - H2 "Payment receipt".
       - KeyValue: "Billed to" **Bayline Solar Pty Ltd**, "Issue date" **17 Dec 2026**, "Payment" **TX-3519**, "Job" **SL-1048** (link to `/jobs/:jobId`).
       - Table **Description | Units | Rate | Amount**: "PV service units" 65 A$0.40 A$26.00; "Battery service units" 154 A$0.40 A$61.60.
       - A `.between` row with H2 "Amount received" and big **A$87.60**.
       - Small "Tax fields depend on the agreed billing policy." The demo copy is "Illustrative receipt. Final tax fields depend on the agreed billing policy."
     - **Panel H2 "Receipt delivery"**: KeyValue "Recipient" **accounts@example.test**, "Channel" **Email**, "Sent" **14:12 AEDT**, "Balance" **A$0.00**. [Addition] Then `.btn.link` `send` "Resend receipt".
- **Data shown**
  - `GET /api/v1/billing/invoices/:invoiceId` → `{number, status, billedToName, issueDate, payment:{reference}|null, job:{id,number}|null, creditPurchase:{number}|null, lines:[{description, units, unitPriceCents, amountCents, component}], amountReceivedCents, refundedCents, taxCents, balanceCents, delivery:{recipient, channel, status, sentAt}}`.
  - Variable rows:
    - When credits were applied, a line "Prepaid units applied" −n with a negative amount.
    - Refunds add a line "Refund • {reference}" −units −amount, the pill becomes b "Part refunded" or "Refunded", and keys "Refunded" and "Net received" appear.
    - Credits-only invoices show "Payment" **Prepaid credits**.
    - Credit-purchase invoices replace the "Job" key with "Purchase" **CR-301** and show the line "Prepaid STC credits".
- **Inputs**: none.
- **Actions**
  - "Download PDF" → `POST /api/v1/billing/invoices/:invoiceId/download-url` → `{url, expiresAt}` (signed, about 5 min), then open the URL. Audit event `invoice.downloaded`.
  - "Resend receipt" → `POST /api/v1/billing/invoices/:invoiceId/resend {recipient?}`. Limited to 3 per hour; toast "Receipt sent to {recipient}". Audit event `receipt.resent`.
- **States**
  - Delivery `failed`: "Sent" shows a Pill r `alert-circle` "Failed" plus the reason.
  - Delivery `queued`: Pill y "Queued".
  - PDF still generating: Download is disabled with the tooltip "Preparing PDF…".
- **Rules**
  - BRD p.12: a receipt is created on success; refunds append reversals and the original is retained.
  - BRD p.5 and p.11: tax is shown separately once agreed; GST is still open.
  - Invoice records are immutable after issue; only delivery status and refund aggregates change.

### C36 — Payment unsuccessful   (`/billing/payments/:paymentId` · `failed` | `cancelled` | `expired`)

- **Sources**: `docs/design/screens/C36.html`; `…/C36_Payment_unsuccessful.jpg`. No UI-folder equivalent. Counterpart: S14 (TX-3516 "Failed").
- **Purpose and users**: explain a failed or cancelled payment and allow a retry. Requires `billing.view`; the retry requires `billing.checkout` (export) or `billing.purchase_credits` (purchase).
- **Layout**
  1. Nav **Billing** active. Breadcrumb: … › **Payment unsuccessful**.
  2. PageHeading: H1 "Payment unsuccessful"; p "The report remains approved and locked for export." The purchase variant reads "No credits were added."
  3. Grid of 2 columns:
     - **Panel H2 "Card declined"**. The title comes from `failureCategory`:

       | failureCategory | Panel title | "Payment status" value |
       |---|---|---|
       | `card_declined`, `insufficient_funds` | "Card declined" | Declined |
       | `authentication_failed` | "Verification failed" | Failed |
       | `cancelled_by_user` | "Payment cancelled" | Cancelled |
       | `session_expired` | "Checkout expired" | Expired |
       | other | "Payment failed" | Failed |

       Panel contents (stack):
       - Alert r `alert-triangle` **"Payment was not completed"** "No credits were used. Check your payment method and retry."
       - KeyValue "Reference" **Q-1842**, "Amount" **A$87.60**, "Payment status" **Declined**.
       - Button primary `credit-card` "Try another method" → `/billing/checkout/:billingEventId` (C22).
       - Button "Return to billing" → `/billing`.
     - **Panel H2 "Job status"**: KeyValue "Job" **SL-1048**, "Review" **Approved**, "Payment" **Required**, "Export" **Locked**.
     - Purchase variant: Panel H2 "Purchase status" with "Purchase" **CR-301**, "Units" **500**, "Credits" **Not added**, "Balance" **80**. "Try another method" → `/billing/credits/buy?units=500`.
- **Data shown**: `payment.status`, `payment.failureCategory`, `quote.number` (or `creditPurchase.number`), `payment.amountCents + creditsApplied value`, job review status, `billingEvent.status`, export lock, current credit balance.
- **Inputs**: none.
- **Actions**
  - "Try another method": C22 re-checks for a delayed success before creating a new session (BRD p.12) and requotes if the quote has expired.
  - When the payment failed, the server has already released the reservation, posted a `reservation_release` ledger entry, sent a billing notification ("Payment unsuccessful • SL-1048", r "Retry") and written the audit event `payment.failed`.
- **States**
  - A late success arriving through webhook or lookup re-renders the page as C23. Polling continues every 30 s for 10 min after a failure.
  - A duplicate success for an already-paid event goes to the platform reconciliation queue and is never applied twice (BRD p.12; acceptance test T10).
- **Rules**: BRD p.12 "Failure or cancellation" (preserve the approved job, release unused reservations, explain the failure, allow a retry) and acceptance test T10 (failure keeps the paid export locked).

### C37 — Account security   (`/settings/security`)

- **Sources**: `docs/design/screens/C37.html`; `…/C37_Account_security.jpg`. No assigned UI-folder equivalent. Counterparts: S01 ("Recover access", authenticator code), M24.
- **Purpose and users**: the signed-in member's sign-in method, recovery address and sessions. Every member can open it for their own account only.
- **Layout**
  1. Nav **Settings** active. Breadcrumb: … › **Account security**.
  2. PageHeading: H1 "Account security"; p "Review sign-in methods, active sessions and recovery options."
  3. Grid of 2 columns:
     - **Panel H2 "Nina Patel"** (stack):
       - Row: avatar "NP", **Company Admin**, small "nina@example.test".
       - Field "Multi-factor verification" [Authenticator app ▾].
       - Field "Recovery address" [n•••@example.test].
       - Button primary `mail` "Send recovery link".
       - Button `log-out` "Sign out".
     - **Panel H2 "Sessions"** (`.item` rows):
       - Mark g `monitor` **Melbourne • Desktop**, small "17 Dec • 14:32", Pill g `circle-check` "Current".
       - Mark n `smartphone` **iOS app**, small "15 Dec • 09:41", Pill n `minus` "Revoked".
       - [Addition] Other active sessions show Pill b `circle-dot` "Active" plus `.btn.link.danger` "Revoke".
- **Data shown**
  - `GET /api/v1/me/security` → `{user:{fullName, initials, email, primaryRoleName}, mfa:{method, required:true}, recoveryEmailMasked}`.
  - `GET /api/v1/me/sessions` → `[{id, client, deviceLabel, approxLocation, lastSeenAt, current, status}]`, covering the last 30 days, sorted by last activity.
  - Session title: "{approxLocation} • {Desktop|Mobile web}" for web sessions, "iOS app" or "Android app" for the app. The location is city-level only.
- **Inputs**
  - Multi-factor verification: "Authenticator app" | "SMS code" (SMS only when the platform enables SMS). There is no "Off": MFA is mandatory for web-portal users (BRD p.14, MFA for administrators).
    - Selecting a new method opens the modal **"Set up {method}"**. Authenticator: a QR code, a manual key and a 6-digit "Verification code". SMS: the mobile number plus a code.
    - The method switches only after verification. A recent sign-in is required; otherwise a step-up prompt asks for the current code.
  - Recovery address: click to edit → modal "Recovery address" (email; step-up required). The new address is verified with an emailed link before it replaces the old one.
- **Actions**
  - "Send recovery link" → `POST /api/v1/me/security/recovery-link`: a one-time link that expires after 30 min, sent to the recovery address. Toast "Recovery link sent to n•••@example.test". The user stays on the page; the prototype links to S01. Audit event `security.recovery_link.sent`. A security notification email is sent.
  - MFA change: `POST /api/v1/me/security/mfa/enrolments {method}` → `{enrolmentId, otpauthUri|maskedMobile}`, then `POST …/enrolments/:id/verify {code}`. Audit event `security.mfa.changed`; a "Security changes" email is sent.
  - "Revoke" → `POST /api/v1/me/sessions/:sessionId/revoke`.
    - A confirm modal first says: "This signs the device out. Unsynced field evidence stays encrypted on the device until you sign in again."
    - The app session is revoked, with device-aware handling of pending uploads (BRD p.5 and p.14).
    - Audit event `session.revoked`.
  - "Sign out" → `POST /api/v1/auth/logout`, then local state is cleared and the user goes to `/sign-in`.
- **States**
  - Wrong verification code: inline "That code didn’t match. Try again." After 5 attempts, the enrolment is locked for 15 min.
  - The current session has no Revoke action.
  - No other sessions: only the current row is shown.
- **Rules**
  - BRD p.14: MFA for administrators, device-aware session revocation, redacted logs.
  - BRD p.4: revoke sessions on removal.
  - Never display the full recovery address or any secret.

### C46 — Buy STC credits   (`/billing/credits/buy`)

- **Sources**: `docs/design/screens/C46.html`; `…/C46_Buy_STC_credits.jpg`. No UI-folder equivalent; 11-Billing-Credits has no purchase form. Counterpart: S14 (ledger).
- **Purpose and users**: buy prepaid service units that pay future export fees. Requires `billing.purchase_credits`.
- **Layout**
  1. Nav **Billing** active. Breadcrumb: … › **Buy STC credits**.
  2. PageHeading: H1 "Buy STC credits"; p "Purchase service units for future exports under the Growth plan."
  3. Grid of 2 columns:
     - **Panel H2 "Prepaid units"** (stack):
       - Grid of 2 fields: "Units to purchase" [500]; "Rate per unit" [A$0.40]. The rate is read-only (a `lock` icon replaces the editable look).
       - KeyValue "Current balance" **80**, "After payment" **580**, "Payment method" **Hosted checkout**.
       - [Conditional] KeyValue "Credits expire" **{date}**, shown when the plan defines expiry.
       - Alert b `info` **"Prepaid service only"** "Credits pay the platform fee. They carry no certificate ownership."
     - **Panel dark**:
       - Eyebrow "Purchase preview".
       - KeyValue "Quantity" **500**, "Service cost" **A$200.00**.
       - [Conditional] "Tax" row, once a tax policy is agreed.
       - Button sun `credit-card` "Continue to checkout". The demo label is "Preview credit receipt".
- **Data shown**
  - From `GET /api/v1/billing/summary` → `creditPurchase:{enabled, unitPriceCents, minUnits, maxUnits, pendingPaymentId, blockers[]}`, and `credits.available`.
  - Preview from `POST /api/v1/billing/credit-purchases/preview {units}` → `{unitPriceCents, amountCents, balanceBefore, balanceAfter, expiresOn?, taxPolicy}`, debounced 300 ms. No price is ever calculated client-side.
- **Inputs**
  - Units to purchase: required whole number, min `minUnits` (default 1), max `maxUnits` (default 100,000). Error messages: "Enter a whole number of units", "Enter between {min} and {max} units". When a platform minimum charge applies: "The minimum purchase is A${x}."
  - The field is prefilled from `?units=`.
- **Actions**
  - "Continue to checkout" → `POST /api/v1/billing/credit-purchases` with `Idempotency-Key` and body `{units}`.
    - Response `{creditPurchaseId, number:"CR-301", paymentId, redirectUrl}`; the browser goes to the provider, which returns to `/billing/payments/:paymentId`.
    - The receipt goes to `company.billingEmail`.
    - Audit event `credits.purchase.started`.
- **States**
  - `pendingPaymentId` set: Alert y **"A purchase is awaiting confirmation"** "Wait for the provider to confirm it before buying again." plus a link "View status" → `/billing/payments/:id`. The CTA is disabled, which prevents duplicate charges (BRD p.2, track duplicate charges).
  - Credits not on the plan: Alert n **"Prepaid credits aren’t available on your Growth plan."** The form is disabled.
  - Company restricted, or no published price: Alert r with the reason; the CTA is disabled.
  - Gateway outage: Alert r **"Payment service unavailable"**.
- **Rules**
  - BRD p.12: credits are reserved and consumed through ledger entries; no negative balances; prepaid expiry is a Finance decision.
  - BRD p.11: credits never change the evidence or the certificate estimate.

### C47 — Payment pending   (`/billing/payments/:paymentId` · `created` | `pending`)

- **Sources**: `docs/design/screens/C47.html`; `…/C47_Payment_pending.jpg`. No UI-folder equivalent. Counterpart: S14 (TX-3518 "Pending").
- **Purpose and users**: the landing page after provider return; it waits for verified confirmation. Requires `billing.view`.
- **Layout**
  1. Nav **Billing** active. Breadcrumb: … › **Payment pending**.
  2. PageHeading: H1 "Payment pending"; p "Waiting for the payment provider to confirm the transaction."
  3. Grid of 2 columns:
     - **Panel H2 "Verification in progress"** (stack):
       - Mark y `clock-4`.
       - Big **A$87.60**.
       - p "The export stays locked until the payment reference and amount match." The purchase variant reads "Credits are added after the payment reference and amount match."
       - Progress at 67% = step 2 of 3, with `aria-valuetext` "Step 2 of 3: waiting for verification". The steps are checkout started → provider response received → payment verified.
       - The prototype buttons "Preview verified result" and "Preview failed result" are replaced by:
         - Button `refresh-cw` "Check status".
         - Button "Return to billing" → `/billing`.
     - **Panel H2 "Checkout reference"**: KeyValue "Reference" **Q-1842**, "Company" **Bayline Solar**, "Job" **SL-1048**, "Currency" **AUD**, "Units" **219**, "Status" **Awaiting confirmation**. The purchase variant shows "Reference" **CR-301**, "Purchase" **Prepaid credits** in place of Job, and "Units" **500**.
- **Data shown**: `GET /api/v1/billing/payments/:paymentId` → `payment.amountCents`, `quote.number` or `creditPurchase.number`, `company.tradingName`, `job.number`, `currency`, units, `steps{checkoutStarted, providerResponded, verified}`, `status`.
- **Inputs**: none.
- **Actions**
  - Auto-poll the GET every 3 s for 2 min, then every 30 s. On a status change, re-render in place as C23, C49 or C36. Polling stops after 30 min.
  - "Check status" → `POST /api/v1/billing/payments/:paymentId/refresh`. This is an authenticated provider lookup, limited to once per 30 s; the button is disabled during the cooldown.
- **States**
  - Pending for more than 15 min: Alert y **"Still waiting for the provider"** "We’ll notify you when the payment is confirmed. Don’t start another payment — we check for a delayed success first."
  - Session expired without payment → C36 with category `session_expired`.
- **Rules**
  - BRD p.12 Pending: a signed webhook or an authenticated lookup must match the merchant, job, currency, payment ID and amount. A browser return alone never unlocks anything. Mismatched amounts are flagged for reconciliation.
  - BRD p.12: webhook IDs are processed once, out-of-order messages are handled, and unmatched payments go to the reconciliation queue.

### C48 — Final pack preview   (`/jobs/:jobId/report/:packVersion`)

- **Sources**: `docs/design/screens/C48.html`; `…/C48_Final_pack_preview.jpg`. No assigned UI-folder equivalent (03-Job-Workflow/10-Report.jpg belongs to the job-workspace group). Counterparts: C19, C23, C30 ("Generated report • Pack v2").
- **Purpose and users**: preview and download an exported, versioned evidence pack. Requires `reports.download` and access to the job: scope assigned jobs or all jobs.
- **Layout**
  1. Nav **STC jobs** active. Breadcrumb: … › **Final pack preview**.
  2. PageHeading: H1 "Final pack preview"; p "SL-1048 / v2 / Exported on 17 Dec 2026 at 14:13 AEDT".
     - Right: Button `arrow-left` "Back to jobs" → `/jobs`, restoring the saved filters (BRD p.13).
     - [Addition, BRD p.10 "Generate one versioned pack and log download"] Button primary `file-down` "Download pack".
  3. Grid `1.4fr 1fr`:
     - **Panel H2 "Evidence pack • v2"**: the same Sheet as C23 (logo, Pill g "Approved", eyebrow "Installation report / SL-1048", big "Linden Road solar", p "18 Linden Road, Brighton VIC 3186", Photo, keys Installer / System / Serials / Signatures and COES / Indicative STCs). Below it, small "Preview • Cover page only".
     - **Panel H2 "Report index"**: `.item` links, each with mark g, the title, a small line and `chevron-right`:
       | # | Title | Small | Icon | Target |
       |---|---|---|---|---|
       | 01 | Installation overview | Site and client | `home` | `/jobs/:jobId/overview` (C09) |
       | 02 | Team | Credentials | `users` | `/jobs/:jobId/team` (C10) |
       | 03 | System | Models and serials | `boxes` | `/jobs/:jobId/equipment` (C11) |
       | 04 | Site evidence | Photos with location and time | `images` | `/jobs/:jobId/photos` (C13) |
       | 05 | Forms | Signatures and COES | `file-check` | `/jobs/:jobId/documents` (C17) |
       | 06 | Estimates | PV and battery breakdown | `calculator` | `/jobs/:jobId/estimate` (C20) |
       The links open the live job workspace; the PDF holds the frozen content.
- **Data shown**: `GET /api/v1/jobs/:jobId/reports/:version` → `{version, status, generatedAt, approvedBy, approvedAt, cover{…}, sections[{no,title,subtitle,target}], isLatest, latestVersion, billing:{status, invoiceId}}`.
- **Inputs**: none.
- **Actions**
  - "Download pack" → `POST /api/v1/jobs/:jobId/reports/:version/download-url` → a signed URL valid for about 5 min, then open it. The server logs a `ReportDownload` and the audit event `report.downloaded`. Re-downloading a paid version is free and never creates a billing event (BRD p.12).
- **States**
  - Superseded version (`isLatest=false`): Pill n `minus` "Superseded" next to "Approved". Alert y **"A newer version exists"** "Version v{latest} replaced this pack after a material change." plus a link "Open v{latest}". The old pack stays downloadable for traceability (acceptance test T11).
  - Not yet paid or exported (direct URL): Alert r **"Export locked"** "Payment is required before this pack can be downloaded." plus a link "Review payment" → C22. The download is disabled.
  - Generation failed: as in C23.
- **Rules**
  - BRD p.10: pack contents (job, map, people and credentials, model snapshots, serial index, captioned evidence, signatures, documents, separate estimates, rule version, reviewer, timestamp); restricted access to original assets.
  - BRD p.10 Approved → Exported: an authorised material edit reopens checks and supersedes earlier packs.

### C49 — Credit purchase receipt   (`/billing/payments/:paymentId` · `credit_purchase` · `succeeded`)

- **Sources**: `docs/design/screens/C49.html`; `…/C49_Credit_purchase_receipt.jpg`. No UI-folder equivalent. Counterpart: S14.
- **Purpose and users**: confirm that verified credits were added and show the ledger effect. Requires `billing.view`.
- **Layout**
  1. Nav **Billing** active. Breadcrumb: … › **Credit purchase receipt**.
  2. PageHeading: H1 "Credit purchase receipt"; p "Verified purchase / CR-301". The demo copy is "Simulated verified purchase / CR-301".
  3. Grid of 2 columns:
     - **Panel H2 "Company ledger"** (stack):
       - Alert g `circle-check` **"500 credits added"** "Payment verified at 15:26 AEDT."
       - KeyValue "Opening credits" **80**, "Purchase" **+500**, "Closing credits" **580**, "Payment" **A$200.00**.
       - Button primary `wallet` "View billing" → `/billing`.
       - [Optional addition] Button `receipt` "View receipt" → `/billing/invoices/:invoiceId`.
     - **Panel H2 "Purchase details"**: KeyValue "Company" **Bayline Solar**, "Plan" **Growth**, "Rate" **40¢ per unit**, "Currency" **AUD**.
- **Data shown**: `creditPurchase.number`, `units`, `openingBalance` and `closingBalance` (balances at posting time, not the current balance), `payment.amountCents`, `payment.verifiedAt`, `company.tradingName`, `plan.name`, `unitPriceCents`, and the currency.
- **Inputs**: none.
- **Actions**: the buttons above. On verification the server has already posted the ledger entry `purchase` (+500), issued an invoice and receipt, and written the audit event `credits.purchased`.
- **States**: other statuses render C47 or C36. A duplicate webhook does not add credits twice; ledger entries are unique per payment.
- **Rules**: BRD p.12 Success (immutable ledger entry; receipt) and BRD p.11 (credits never alter evidence or estimates).

### C50 — Create a custom role   (`/roles/new`)

- **Sources**: `docs/design/screens/C50.html`; `…/C50_Create_a_custom_role.jpg`. No assigned UI-folder equivalent. BRD p.4.
- **Purpose and users**: create a least-privilege role. Requires `roles.manage`.
- **Layout**
  1. Nav **Roles & access** active. Breadcrumb: … › **Create a custom role**.
  2. PageHeading: H1 "Create a custom role"; p "Choose the minimum permissions needed by this team member."
  3. Grid `1.4fr 1fr`:
     - **Panel H2 "New role"** (stack):
       - Grid of 2 fields: "Role name" [Site photographer]; "Scope" [Assigned jobs ▾]; "Web access" [Disabled ▾]; "Mobile login" [Enabled ▾].
       - Table **Action | Access**. Toggle pills g `circle-check` "Allowed" or n `minus` "Denied". Sample: View site directions Allowed; Capture assigned photos Allowed; Submit corrected photos Allowed; Scan equipment serials Denied; Sign declarations Denied. Production lists every catalogue key that supports an enabled channel, grouped by module. "Sign declarations" expands to the three `declarations.sign_*` keys.
       - Footer: Button `arrow-left` "Cancel" → `/roles`; Button primary `arrow-right` "Create role".
     - **Panel H2 "Access summary"**: KeyValue "Scope" **Bayline Solar** (the tenant), "Channel" **Mobile only**, "Enabled actions" **3**, "Team members" **0**, "Platform privileges" **None**. The summary is computed live from the form.
- **Data shown**: `GET /api/v1/permissions` (catalogue with `grantableByMe`), and the company name. Channel = "Mobile only" | "Web only" | "Web and mobile" | "None".
- **Inputs**
  - Role name: required, 2–60 chars, unique in the company. Error "A role with this name already exists."
  - Scope: "Assigned jobs" | "All company jobs".
  - Web access and Mobile login: "Enabled" | "Disabled". At least one must be enabled ("Enable web access or mobile login."). Disabling a channel switches off that channel's grants.
  - Actions: every row starts at "Denied" (BRD p.4). Allowing a row grants the key on every enabled channel the key supports. Rows not grantable by the actor are disabled with the tooltip "You can’t grant a permission you don’t hold."
- **Actions**
  - "Create role" → `POST /api/v1/roles {name, scope, webAccess, mobileAccess, grants:[{key,channel}]}` → 201. Toast "Role created. Assign it from Team members." and navigate to `/team` (prototype target C24). Audit event `role.created`.
  - "Cancel": if the form has changes, the "Discard changes?" modal appears first.
- **States**
  - 422 errors from platform-reserved or unsupported keys: Alert r **"Some permissions can’t be granted"** with a list of the rejected keys.
  - Duplicate name: inline error.
- **Rules**: BRD p.4 (deny new permissions by default; check grant rights; reserve platform permissions at the API and DB layers; the Technician-type role cannot sign as installer without credential and assignment checks).

### C51 — Support request   (`/support/:requestId`)

- **Sources**: `docs/design/screens/C51.html`; `…/C51_Support_request.jpg`. No UI-folder equivalent. Counterpart: S20 (the platform side: Ticket SUP-081; Scope "One upload event"; Duration "30 minutes"; Reason "Investigate a stalled upload for SL-1048"; Approver "Company Admin"; File download "Disabled"; Auto-revoke "On expiry").
- **Purpose and users**: approve, decline or revoke temporary platform support access to tenant data. Requires `support.approve` (Company Admin by default).
- **Layout**
  1. Nav **Notifications** active. Breadcrumb: … › **Support request**.
  2. PageHeading: H1 "Support request"; p "SUP-081 / Bayline Solar / Awaiting company approval".
  3. Grid of 2 columns:
     - **Panel H2 "Requested scope"** (stack):
       - KeyValue "Requester" **Platform support**, "Reason" **Upload error investigation**, "Job" **SL-1048** (link `/jobs/:jobId`), "Scope" **One upload event**, "Evidence download" **Denied**, "Duration" **30 minutes**.
       - Alert y `clock-3` **"Temporary permission"** "You can revoke access early. All activity is recorded."
       - Footer: Button "Decline" → back to `/notifications`; Button primary `shield-check` "Grant access".
     - **Panel H2 "Access history"**: KeyValue "Prior request" **SUP-070**, "Purpose" **Invoice check**, "Duration" **20 minutes**, "Result" **Revoked**. This is the latest prior request for the company. [Addition] `.btn.link` "View all" → `/activity?type=support`.
- **Data shown**
  - `GET /api/v1/support-requests/:requestId` → `{number, status, requesterLabel, reasonLabel, reasonDetail, job:{id,number}|null, scopeLabel, evidenceDownloadAllowed, durationMinutes, requestExpiresAt, grantedUntil, decidedBy, priorRequest:{number, purpose, durationMinutes, result}}`.
  - Subtitle status labels:

    | Status | Subtitle label |
    |---|---|
    | `pending` | Awaiting company approval |
    | `granted` | Access active until {HH:mm zzz} |
    | `declined` | Declined |
    | `expired` | Expired |
    | `revoked` | Revoked |
    | `ended` | Ended |

  - The reason detail appears as the tooltip on Reason.
- **Inputs**: Decline opens an optional modal field "Reason (optional)", textarea up to 500 chars.
- **Actions**
  - "Grant access" → `POST /api/v1/support-requests/:id/grant`.
    - Sets `grantedFrom = now` and `grantedUntil = now + duration`.
    - Notifies the requester and writes the audit event `support.access.granted`.
    - Toast "Access granted until 14:45 AEDT", then navigate to `/jobs/:jobId/activity` (C30), or `/activity` when the request has no job.
  - "Decline" → `POST /api/v1/support-requests/:id/decline {reason?}` → `/notifications`. Audit event `support.access.declined`.
  - [State `granted`] `.btn.danger` `shield-off` "Revoke access now" → `POST /api/v1/support-requests/:id/revoke` (BRD p.5 early revocation). Audit event `support.access.revoked`.
  - Every resource the operator touches during the grant is logged (`SupportAccessLog`) and shown on the activity pages.
- **States**
  - `granted`: Alert g `shield-check` **"Access active"** "Platform support can access one upload event until 14:45 AEDT." with a live countdown. Decline and Grant are hidden; Revoke is shown.
  - `declined`, `expired`, `revoked`, `ended`: read-only, no actions.
  - Request expired before a decision (default 24 h): Alert n "This request expired before a decision."
  - No `support.approve`: 403 state.
- **Rules**
  - BRD p.4: there is no routine Super Admin access to customer evidence; a separate approved support grant is needed.
  - BRD p.5: record the request, scope, tenant approval, expiry and every file access; allow early revocation.
  - Acceptance test T04: unauthorised support access is denied.
  - Evidence download is allowed only when the request explicitly includes it.

---

## 2. UI-folder files assigned to this group

### UI-11 — Billing & Credits   (`01-Company-Admin/11-Billing-Credits.jpg` → `/billing` + `/calculator`)

- **Visible content**:
  - Header: "Company workspace / Billing & Credits", a "Notifications" text button, avatar "NK" with "Demo Admin". The sidebar has the "Company" selector, the "COMPLIANCE CLOUD" tagline and "DEMO ENVIRONMENT · AU".
  - H1 "Billing & Credits"; p "Illustrative certificate value and separate platform fees."
  - Info banner: "Enter externally verified certificate quantities. This is not an official STC eligibility calculator or payment service."
  - Panel "Estimate inputs": PV certificates [65], Battery certificates [154], External value per STC (AUD) [37], Platform fee per STC (AUD) [0.4].
  - Panel "Indicative estimate": "219 STCs", "External certificate value" A$8103.00, "Platform fee" A$87.60.
- **Differences from v3 C21**: there is no plan, usage, credits, invoices or "Buy credits". The page body is identical to `10-STC-Calculator.jpg`.
- **Build decision**:
  - Keep the module in the navigation as "Billing & credits" → `/billing`, built as C21 in v3 style.
  - The estimator content lives on `/calculator` (another group's spec). C21 links to it with "Fee estimator".
  - Semantics to keep wherever the estimator is built:
    - "Platform fee per STC" is read-only, from the company's current `rateVersion`; companies cannot change prices (BRD p.4).
    - "External value per STC" is a user-entered illustrative figure (A$, 2 dp, ≥ 0). It is never stored as a price and never used for billing.
    - PV and battery certificate counts are entered whole numbers ≥ 0. The estimator never derives them, so no regulatory formula is involved.
    - Results come from `POST /api/v1/billing/fee-estimate`, in integer cents. Show "A$8,103.00" with a thousands separator.
    - Keep the disclaimer banner text.

### UI-12 — Reports   (`01-Company-Admin/12-Reports.jpg` → `/reports`)

- **Visible content**:
  - H1 "Reports"; p "Open an installation to review its records."; Button "Export CSV".
  - Table: JOB ID | CUSTOMER / SITE | TYPE | PV CAPACITY | EST. STCS | STATUS | "View →". Rows:
    - STC-1048 · Alex Morgan, Doncaster, VIC · PVB · 11 kW · 219 · Review (amber)
    - STC-1047 · Jamie Taylor, Geelong, VIC · PV · 6.6 kW · 38 · Approved (green)
    - STC-1046 · Casey Lee, Ballarat, VIC · PVB · 9.9 kW · 164 · Audit (red)
    - STC-1045 · Jordan Smith, Berwick, VIC · PV · 5.5 kW · 32 · In progress (blue)
    - STC-1044 · Sam Wilson, Bendigo, VIC · PV · 8.8 kW · 51 · Assigned (amber)
- **Differences from v3 C27**: a job list instead of KPIs and charts.
- **Build decision**:
  - `/reports` keeps all of C27 and adds the panel "Installation reports" (C27 item 6).
  - Job numbers use the company's numbering (SL-…), and statuses use the C02 vocabulary. "Review" maps to In review, "Audit" to Correction, and "Assigned" is a neutral pill.
  - "View" opens `/jobs/:jobId/report`.

### UI-13 — Notifications   (`01-Company-Admin/13-Notifications.jpg` → `/notifications`)

- **Visible content**:
  - H1 "Notifications"; p "Manage and review workspace records."
  - Banner "Sample records for UI demonstration. Production management requires a backend."
  - Table SUBJECT | STATUS: "Evidence review required" — Pending; "Missing serial record" — Pending.
- **Differences from v3 C29**: no tabs, day groups, icons, deep links or info alert.
- **Build decision**:
  - Use the C29 layout. The banner is not built.
  - Add the notification types `evidence.review_required` (mark y `clipboard-check`, Pill y "Pending", link `/review-queue`) and `serial.missing` (mark r `scan-barcode`, Pill y "Pending", link to the job requirements tab `/jobs/:jobId/requirements`) to the catalogue and the seed.

### UI-14 — Settings   (`01-Company-Admin/14-Settings.jpg` → `/settings`)

- **Visible content**:
  - H1 "Settings"; p "Workspace preferences and integration readiness."
  - Panel "Configuration": Workspace name [Demo Solar], Timezone [Australia/Melbourne], Currency [AUD], and the green button "Save preferences".
  - "Integration status" rows, each with a neutral "Not connected" pill: Maps / geocoding; Email & SMS; Payment gateway; Private file storage; Approved equipment data.
- **Differences from v3 C28**: fewer profile fields, no notification preferences or subscription panel; adds Currency and integration readiness.
- **Build decision**:
  - "Workspace name" is C28 "Trading name", and "Timezone" is C28 "Time zone".
  - Currency appears as the read-only key "Currency AUD" in the Subscription panel (AUD only).
  - "Integration status" is added as a read-only panel in C28's right stack. Integrations are configured by the Super Admin (`/integrations`); companies see health only (BRD p.14: show outages).

---

## Entities and fields referenced

Types are PostgreSQL. Every tenant table has `company_id uuid not null` (RLS key), `created_at timestamptz` and `updated_at timestamptz`. Mutable aggregates also have `version int`, used for `If-Match`.

- **Company** (`companies`)
  - `id uuid`, `code text` ("AU-042"), `legal_name text`, `trading_name text`, `abn text?`
  - `state enum(ACT,NSW,NT,QLD,SA,TAS,VIC,WA)`, `office_email citext?`, `phone_e164 text?`
  - `office_address jsonb{unit,number,street,suburb,state,postcode,formatted,lat?,lng?}`
  - `timezone text` (IANA), `currency char(3) = 'AUD'`
  - `default_retailer_id uuid?`, `default_partner_id uuid?`
  - `customer_update_channels enum(email_sms,email,sms,off)`
  - `billing_name text`, `billing_email citext`
  - `status enum(invited,active,restricted,suspended,archived)`, `version int`
- **Subscription**: `id`, `company_id`, `plan_version_id`, `start_date date`, `end_date date`, `status enum(active,expired,cancelled)`.
- **PlanVersion** (platform)
  - `id`, `plan_id`, `plan_name text` ("Growth"), `version int`
  - `user_limit int`, `included_units int`, `validity_months int`
  - `billing_event enum(first_approved_export)`, `eligible_job_types text[] (pv,pvb)`
  - `feature_flags jsonb{prepaidCredits:boolean, creditExpiryMonths?:int}`
  - `effective_from date`, `effective_to date?`, `status enum(draft,published,superseded,retired)`
- **RateVersion** (platform): `id`, `plan_version_id`, `pv_rate_cents int ≥0`, `battery_rate_cents int ≥0`, `credit_unit_price_cents int ≥0`, `effective_from date`, `status enum(draft,published,superseded)`.
- **User** (global identity)
  - `id`, `first_name`, `last_name`, `email citext unique`, `mobile_e164?`
  - `recovery_email citext?`, `mfa_method enum(totp,sms)?`
  - `status enum(pending_activation,active,locked)`, `last_sign_in_at`
- **Membership**
  - `id`, `company_id`, `user_id`, `status enum(invited,active,suspended,removed)`
  - `login_access enum(web,mobile,web_mobile)`
  - `invited_by`, `invited_at`, `activated_at`, `suspended_at?`, `suspension_reason?`, `removed_at?`, `removal_reason?`
  - `version`
  - Unique (`company_id`, `user_id`).
- **MembershipRole**: `membership_id`, `role_id` (PK on both).
- **Credential**
  - `id`, `company_id`, `membership_id`
  - `type enum(installer_accreditation,designer_accreditation,electrical_licence,other)`, `number text`
  - `scope enum(pv,battery,pv_battery)`, `expires_on date`
  - `verification_status enum(pending,verified,rejected)`, `verified_by uuid?`, `verified_at?`
  - `document_file_id uuid?`, `superseded_by uuid?`
  - Derived display states: `expiring` (≤ `credentialExpiryWarningDays`) and `expired`.
- **Invitation**
  - `id`, `membership_id`, `channel enum(email,sms,email_sms)`
  - `token_hash`, `code_hash` (6 digits), `expires_at` (72 h), `sent_at`, `resend_count`
  - `status enum(pending,accepted,expired,revoked,bounced)`, `accepted_at?`
- **Role**
  - `id`, `company_id`, `name` (unique, case-insensitive, per company), `icon text` (Lucide name)
  - `is_system bool`, `scope enum(assigned_jobs,all_company_jobs)`, `web_access bool`, `mobile_access bool`
  - `created_by`, `updated_by`, `version`, `deleted_at?`
- **RoleGrant**: `role_id`, `permission_key`, `channel enum(web,mobile)` (PK on all three).
- **Permission** (platform seed): `key text PK`, `module text`, `label text`, `description text`, `channels enum(web,mobile)[]`, `regulated bool`, `credential_type?`, `platform_only bool`, `sort_order int`.
- **Session**
  - `id`, `user_id`, `membership_id?`, `client enum(web,ios_app,android_app)`, `device_label text`, `approx_location text?`
  - `created_at`, `last_seen_at`, `expires_at`
  - `revoked_at?`, `revoked_by?`, `revoke_reason enum(user,admin,removed,suspended,security)?`
- **MfaEnrolment**: `id`, `user_id`, `type enum(totp,sms)`, `status enum(pending,active,retired)`, `secret_ref`, `created_at`, `verified_at?`, `last_used_at?`.
- **BillingEvent**
  - `id`, `company_id`, `job_id`, `report_version_id`, `trigger enum(first_approved_export,change_delta)`
  - `status enum(awaiting_payment,checkout_pending,paid,partially_reversed,reversed,void)`
  - `pv_units int`, `battery_units int`, `fee_total_cents int`, `paid_units int`, `paid_at?`
  - `current_quote_id`, `version`
  - Unique (`job_id`, `trigger`) for `first_approved_export`.
- **FeeQuote**
  - `id`, `number text` ("Q-1842"), `company_id`, `billing_event_id`
  - `estimate_id`, `rule_version_id`, `rate_version_id`
  - `pv_units`, `battery_units`, `pv_rate_cents`, `battery_rate_cents`, `pv_amount_cents`, `battery_amount_cents`
  - `included_units_applied int`, `credits_available_snapshot int`, `total_cents int`
  - `tax_policy enum(to_be_confirmed,gst_inclusive,gst_exclusive,gst_free)`, `tax_cents int?`
  - `expires_at timestamptz`, `status enum(active,expired,superseded,used)`, `created_by`
- **CreditReservation**: `id`, `company_id`, `billing_event_id`, `units int > 0`, `status enum(active,consumed,released)`, `created_at`, `consumed_at?`, `released_at?`. Partial unique index: one active reservation per billing event.
- **CreditLedgerEntry** (append-only)
  - `id`, `company_id`
  - `entry_type enum(purchase,grant,adjustment,reservation,reservation_release,consumption,reversal,expiry)`
  - `units int` (signed), `available_after int ≥ 0` (CHECK), `reserved_after int ≥ 0`
  - `reference_type enum(credit_purchase,billing_event,adjustment,payment)`, `reference_id`, `reference_label text`
  - `reason text?`, `created_by?`, `approved_by?`, `created_at`
- **CreditPurchase**
  - `id`, `number text` ("CR-301"), `company_id`, `units int > 0`, `unit_price_cents`, `amount_cents`
  - `rate_version_id`, `payment_id`, `status enum(pending,paid,failed,cancelled)`
  - `opening_balance int?`, `closing_balance int?`, `created_by`, `paid_at?`
- **Payment**
  - `id`, `reference text` ("TX-3519"), `company_id`, `purpose enum(export_fee,credit_purchase)`
  - `billing_event_id?`, `quote_id?`, `credit_purchase_id?`
  - `method enum(hosted,credits,credits_and_hosted)`, `credits_applied int`
  - `amount_cents int` (provider-collected), `currency char(3)`
  - `provider text`, `provider_session_id`, `provider_payment_id`
  - `status enum(created,pending,succeeded,failed,cancelled,expired)`
  - `failure_category enum(card_declined,insufficient_funds,authentication_failed,cancelled_by_user,session_expired,processing_error,amount_mismatch)?`, `failure_message text?`
  - `billing_name`, `receipt_email`
  - `verified_at?`, `verified_via enum(webhook,provider_lookup,credits_only)?`
  - `refunded_cents int default 0`, `idempotency_key text unique`, `initiated_by`
- **PaymentProviderEvent**: `id`, `provider_event_id text unique`, `payment_id?`, `type`, `payload_sha256`, `signature_valid bool`, `received_at`, `processed_at?`, `outcome enum(applied,duplicate,out_of_order,unmatched)`.
- **Invoice**
  - `id`, `number text` ("INV-881"), `company_id`, `kind enum(export_fee,credit_purchase)`
  - `job_id?`, `billing_event_id?`, `credit_purchase_id?`, `payment_id?`
  - `billed_to_name`, `issue_date date`, `currency`
  - `subtotal_cents`, `credits_applied_units`, `tax_cents?`, `total_cents`
  - `amount_received_cents`, `refunded_cents`, `balance_cents`
  - `status enum(paid,partially_refunded,refunded,void)`, `pdf_file_id?`
- **InvoiceLine**: `id`, `invoice_id`, `description`, `component enum(pv,battery,credits_purchase,credits_applied,included_units,refund)`, `units int`, `unit_price_cents`, `amount_cents`, `sort int`.
- **ReceiptDelivery**: `id`, `invoice_id`, `recipient citext`, `channel enum(email)`, `status enum(queued,sent,failed)`, `attempts int`, `sent_at?`, `last_error?`.
- **ReportVersion** (evidence pack)
  - `id`, `company_id`, `job_id`, `version int`
  - `status enum(draft,approved,generating,generated,generation_failed,superseded)`
  - `approved_by`, `approved_at`, `billing_event_id?`, `generated_at?`
  - `file_id?`, `file_sha256?`, `superseded_by_version int?`
  - `cover jsonb{jobName,siteAddress,leadInstallerName,dcKw,usableKwh,serialsCaptured,serialsRequired,signaturesDocsStatus,indicativeStcs,coverAssetId}`
  - `sections jsonb[]`
  - Unique (`job_id`, `version`).
- **ReportDownload**: `id`, `report_version_id`, `user_id`, `downloaded_at`, `ip_hash`.
- **Notification**
  - `id`, `company_id`, `recipient_user_id`
  - `category enum(job,signature,billing,support,team,security,system)`, `type text` (for example `support.access_requested`)
  - `title`, `context`, `job_id?`, `entity_type`, `entity_id`, `link_path`
  - `severity enum(info,warning,critical,success,neutral)`, `icon text`
  - `action_state enum(review,flagged,received,resend,pending,resolved,none)`
  - `read_at?`
- **NotificationPolicy**: `company_id`, `event_key enum(new_assignment,task_due,security_change,…)`, `enabled bool`, `channels enum(push,email,sms)[]`, `lead_time_minutes int?`, `locked bool`, `updated_by`.
- **SupportAccessRequest**
  - `id`, `number text` ("SUP-081"), `company_id`, `requested_by_platform_user_id`, `requester_label`
  - `reason_label`, `reason_detail`, `job_id?`
  - `scope enum(upload_event,delivery_log,invoice_check,job_read_only)`, `scope_label`
  - `evidence_download_allowed bool`, `duration_minutes int`
  - `status enum(pending,granted,declined,expired,revoked,ended)`
  - `request_expires_at`, `decided_by?`, `decided_at?`, `decline_reason?`
  - `granted_from?`, `granted_until?`, `revoked_by?`, `revoked_at?`
- **SupportAccessLog**: `id`, `request_id`, `platform_user_id`, `action`, `resource_type`, `resource_id`, `at`.
- **AuditLog**
  - `id`, `company_id?`, `actor_type enum(user,platform_user,system,payment_service)`, `actor_id?`
  - `action text`, `entity_type`, `entity_id`
  - `before jsonb?`, `after jsonb?` (non-secret values only), `reason?`, `correlation_id`, `created_at`
- **IntegrationStatus** (platform): `key enum(maps_geocoding,email_sms,payment_gateway,file_storage,equipment_data)`, `status enum(connected,degraded,outage,not_connected)`, `message?`, `checked_at`.
- **Operations-report sources** (owned by the job and review specs)
  - **Job**: `number`, `name`, `job_type enum(pv,pvb)`, `status enum(draft,assigned,in_progress,in_review,correction,approved,exported)`, `installation_date date`, `created_at`, `first_assigned_at`, `exported_at`, `lead_installer_id`, `dc_kw numeric`, `usable_kwh numeric`, `indicative_stcs int?`, site `suburb` and `state`, customer `name`.
  - **Submission**: `job_id`, `attempt_no`, `submitted_at`.
  - **ReviewDecision**: `outcome enum(approved,returned)`.
  - **ReturnIssue**: `reason enum(serial,gps,photo,document,signature,other)`.
- **Retailer / Partner** (reference, owned elsewhere): `id`, `company_id`, `name`.

## API endpoints

All paths are under `/api/v1`. The tenant comes from the session. Mutations take `Idempotency-Key` where noted and `If-Match: "<version>"` for updates. Errors: 422 `{fieldErrors}`, 409 `{code, …}`, 403, 404, and 503 `{retryReference}`.

Shell and bootstrap
- `GET /me` — user, membership, roles, effective permission keys, company `{tradingName, timezone, status}`, `environment`, `platform.supportEmail` — any member.

Billing
- `GET /billing/summary` — plan, subscription, rate (current and upcoming), seats, month usage, credits `{available, reserved}`, `unpaidExports`, `creditPurchase{enabled, unitPriceCents, minUnits, maxUnits, pendingPaymentId, blockers[]}`, `taxPolicy` — `billing.view`.
- `GET /billing/invoices?cursor&limit&status` — invoice rows — `billing.view`.
- `GET /billing/invoices/export` — CSV — `billing.invoices_download`.
- `GET /billing/invoices/:invoiceId` — invoice with lines, refunds and delivery — `billing.view`.
- `POST /billing/invoices/:invoiceId/download-url` — `{url, expiresAt}`; logged — `billing.invoices_download`.
- `POST /billing/invoices/:invoiceId/resend` — `{recipient?}` → 202 — `billing.invoices_download`.
- `GET /billing/credits/ledger?from&to&cursor` — `{entries[], statement{opening,purchases,grants,holds,used,reversals,expired,closing}}` — `billing.view`.
- `GET /billing/credits/ledger/export?from&to` — CSV — `billing.invoices_download`.
- `POST /billing/fee-estimate` — `{pvUnits, batteryUnits, externalValuePerUnitCents?}` → `{rateVersionId, pvRateCents, batteryRateCents, pvFeeCents, batteryFeeCents, totalFeeCents, totalUnits, externalValueCents?}`; no persistence — `billing.view` (also used by `/calculator`).
- `GET /billing/events/:billingEventId` — `{event, job, reportVersion, quote, credits{available, applicableUnits, applicableValueCents}, defaults{billingName, receiptEmail}, pendingPaymentId?, paidPaymentId?, blockers[]}` — `billing.view`.
- `POST /billing/events/:billingEventId/quotes` — create or refresh the quote; snapshots the rule, rate, allowance, credits and tax policy → `FeeQuote`. Returns 422 `estimate_unavailable` when no verified rule exists — `billing.checkout`.
- `POST /billing/events/:billingEventId/checkout` — Idempotency-Key; `{quoteId, method: hosted|credits, billingName, receiptEmail}` → `{paymentId, status, redirectUrl|null}`. 409 codes: `quote_expired`, `credits_changed`, `payment_pending`, `already_paid`, `job_changed` — `billing.checkout`.
- `GET /billing/payments/:paymentId` — payment status view model `{payment, quote?, billingEvent?, job?, invoice?, report?, creditPurchase?, company, plan, steps}` — `billing.view`.
- `POST /billing/payments/:paymentId/refresh` — authenticated provider lookup, at most once per 30 s → updated payment — `billing.view`.
- `POST /billing/credit-purchases/preview` — `{units}` → `{unitPriceCents, amountCents, balanceBefore, balanceAfter, expiresOn?, taxPolicy}` — `billing.purchase_credits`.
- `POST /billing/credit-purchases` — Idempotency-Key; `{units}` → `{creditPurchaseId, number, paymentId, redirectUrl}`. 409 `purchase_pending` — `billing.purchase_credits`.
- `POST /webhooks/payment` — public, provider-signed. Verifies the signature, deduplicates `provider_event_id`, handles out-of-order events, matches merchant, payment, job, currency and amount, and applies success or failure in one transaction (ledger, reservation, invoice, report generation through the outbox). Unmatched events go to the platform reconciliation queue — no user.

Evidence packs
- `GET /jobs/:jobId/reports/:version` — pack metadata, cover, sections, `isLatest`, billing status — `reports.download` plus job access.
- `POST /jobs/:jobId/reports/:version/download-url` — signed URL; writes `ReportDownload` and an audit event; 409 `export_locked` when unpaid — `reports.download`.
- `POST /jobs/:jobId/reports/:version/generate` — retry a failed generation on the same billing event; never charges — `reports.download`.

Team
- `GET /team/members?q&roleId&access&credentialStatus&sort&cursor` — rows plus `meta{seats, credentialAlerts[]}` — `team.view`.
- `GET /team/invite-options` — roles with channels and credential needs, seats, `canVerifyCredentials`, `blockers[]` — `team.invite`.
- `GET /team/members/:memberId` — member, credential, invitation, `version` — `team.view`.
- `PATCH /team/members/:memberId` — If-Match; `{firstName, lastName, mobile, roleIds, loginAccess}` — `team.manage`.
- `POST /team/members/:memberId/suspend` — `{reason}`; revokes sessions — `team.manage`.
- `POST /team/members/:memberId/reactivate` — `team.manage`.
- `GET /team/members/:memberId/open-assignments` — `[{assignmentId, jobNumber, taskLabel, dueAt, eligibleAssignees[]}]` — `team.manage`.
- `POST /team/members/:memberId/remove` — `{reason, reassignments[{assignmentId, toMemberId}]}`; revokes sessions and notifies former and new owners. 409 `last_admin` / `open_assignments_unassigned` — `team.manage`.
- `POST /team/invitations` — Idempotency-Key; `{firstName, lastName, email?, mobile?, roleIds, loginAccess, credential?}` → `{memberId, invitationId}`. 409 `seat_limit`, `already_member`; 403 `grant_exceeds_own` — `team.invite`.
- `POST /team/invitations/:invitationId/resend` — invalidates the previous token — `team.invite`.
- `DELETE /team/invitations/:invitationId` — revoke a pending invitation — `team.invite`.
- `POST /team/members/:memberId/credentials` — add a credential version — `team.manage`.
- `PATCH /team/members/:memberId/credentials/:credentialId` — update or verify; `verificationStatus=verified` needs `team.verify_credentials` and a clean document.
- `POST /files/uploads` — `{purpose, fileName, contentType, sizeBytes}` → `{fileId, uploadUrl, expiresAt}` — per-purpose permission.
- `POST /files/:fileId/complete` — triggers the malware scan and hash → `{scanStatus}` — uploader.

Roles
- `GET /roles` — list with `memberCount` and `isSystem` — `roles.view`.
- `GET /roles/:roleId` — role with grants and `version` — `roles.view`.
- `GET /permissions` — company-grantable catalogue with `grantableByMe` — `roles.view`.
- `POST /roles` — `{name, scope, webAccess, mobileAccess, grants[{key, channel}]}` → 201 role. 422 `platform_permission`, `unsupported_channel`, `duplicate_name`; 403 `grant_exceeds_own` — `roles.manage`.
- `PUT /roles/:roleId` — If-Match; same body; `?confirmImpact=true`; 409 `impact_confirmation_required{membersAffected, openAssignments}`; 409 `system_role` — `roles.manage`.
- `DELETE /roles/:roleId` — custom roles with 0 members only; otherwise 409 `role_in_use` — `roles.manage`.
- `GET /roles/:roleId/effective-permissions?channels=web,mobile` — `[{group, summary, allowed}]` — `team.invite`.

Operations reports
- `GET /reports/operations?from&to` — `{kpis{firstPass{rate,approved,submissions}, returnedJobs{count, topReason, topReasonCount}, medianExportDays, totalStcs, unavailableEstimates}, jobsCreated[{date, count}], returnReasons[{reason, count}], crew[{leadInstallerId, name, submitted, firstPass, returned, medianDays}]}` — `reports.view`.
- `GET /reports/operations/export?from&to` — CSV — `reports.export`.
- `GET /reports/installations?from&to&cursor` — `[{jobId, number, customerName, suburb, state, jobType, dcKw, indicativeStcs|null, status}]` — `reports.view`.
- `GET /reports/installations/export?from&to` — CSV — `reports.export`.

Company settings
- `GET /company/settings` — profile, subscription summary, currency — `settings.view`.
- `PATCH /company/profile` — If-Match; profile fields from C28 — `settings.manage`.
- `GET /company/notification-policies` — `[{eventKey, label, enabled, channels, availableChannels, leadTimeMinutes, locked}]` — `settings.view`.
- `PUT /company/notification-policies/:eventKey` — `{enabled, channels, leadTimeMinutes?}`; 409 `locked` — `settings.manage`.
- `GET /company/integration-status` — `[{key, label, status, message, checkedAt}]` — `settings.view`.
- `GET /retailers`, `GET /partners` — select options (defined by the job-creation spec) — `settings.view` or `jobs.manage`.

Account security
- `GET /me/security` — `{user, mfa{method, required}, recoveryEmailMasked}` — self.
- `POST /me/security/mfa/enrolments` — `{method}` → `{enrolmentId, otpauthUri|maskedMobile}`; step-up required — self.
- `POST /me/security/mfa/enrolments/:enrolmentId/verify` — `{code}` → switches the method — self.
- `PUT /me/security/recovery-email` — `{email}` → sends a verification link; step-up required — self.
- `POST /me/security/recovery-link` — 202 — self.
- `GET /me/sessions` — self.
- `POST /me/sessions/:sessionId/revoke` — 409 `current_session` — self.
- `POST /auth/logout` — self.

Notifications
- `GET /notifications?category&cursor&limit` — own feed.
- `GET /notifications/unread-count` — `{total, byCategory}`.
- `POST /notifications/:notificationId/read` — own.
- `POST /notifications/read-all` — `{category?}` — own.

Support access (company side)
- `GET /support-requests?status&cursor` — history — `support.approve`.
- `GET /support-requests/:requestId` — `support.approve`.
- `POST /support-requests/:requestId/grant` — 409 `not_pending`/`expired` — `support.approve`.
- `POST /support-requests/:requestId/decline` — `{reason?}` — `support.approve`.
- `POST /support-requests/:requestId/revoke` — 409 `not_active` — `support.approve`.

Background workers (outbox-driven)
- Quote expiry; reservation release on failure or expiry; daily gateway reconciliation.
- Receipt and invoice PDF generation; report pack generation and retry.
- Notification fan-out and retries.
- Invitation expiry; daily credential-expiry scanner (emits `credential.expiring` notifications).
- Support grant auto-revoke at `granted_until`, and pending-request expiry.

## Seed data worth reproducing

Values are from the designs. Keep them consistent across screens; treat serials, references and postcodes as text.

- **Company**
  - Bayline Solar (legal name "Bayline Solar Pty Ltd"), code AU-042, VIC, active since 01 Jan 2026.
  - Office email office@example.test; phone (03) 5550 0100 (`+61355500100`); address 30 Bay Road, Brighton VIC 3186; time zone Australia/Melbourne.
  - Retailer Bayline Solar; default partner Southern Partners; customer updates Email and SMS; billing email accounts@example.test.
- **Plans**
  - Growth: v3 published from 01 Jul 2026 at A$0.40 (PV 40¢, battery 40¢, credit price 40¢); v4 draft from 01 Jan 2027 at A$0.40; v2 superseded, 01 Jan 2026 at A$0.45.
  - Growth settings: 25 users, annual, PV + PVB, 0 included STCs, billing event "First approved export".
  - Starter 50¢ (5 users, PV, monthly) and Scale 35¢ (100 users, annual) for context.
  - Bayline's subscription to Growth runs until 31 Dec 2026.
- **Usage, December 2026**: Paid STCs 3,240; Service fees A$1,296.00; Available credits 80; Reserved 0; Unpaid exports 2.
- **Invoices** (all Paid, A$0.40): INV-881 SL-1048 219 A$87.60; INV-880 SL-1046 143 A$57.20; INV-879 SL-1045 59 A$23.60; INV-878 SL-1044 29 A$11.60.
- **Payment TX-3519**: 219 units, A$87.60, verified 17 Dec 2026 14:12 AEDT through provider event 9832; receipt INV-881 sent 14:12 to accounts@example.test (Email; balance A$0.00); export released 14:13, report v2. TX-3515: 17 Dec 11:41, 143 units, A$57.20, paid.
- **Quote Q-1842**: SL-1048, First approved export, PV 65 × 40¢ = A$26.00, Battery 154 × 40¢ = A$61.60, total A$87.60, prepaid applied 0, valid until 14:30 AEDT 17 Dec 2026. Failed-payment fixture: Declined, "Card declined".
- **Job SL-1048** "Linden Road solar"
  - 18 Linden Road, Brighton VIC 3186; PV + battery; installation 17 Dec 2026; customer Amelia Park; lead installer Leo Chen.
  - System 11 kW PV + 30 kWh storage: 22 × 500 W panels, one inverter, 6 × BC-5 modules (5 kWh usable each).
  - Serials 29 of 29; indicative STCs 219 (65 PV + 154 battery).
  - Report v2 approved and exported 17 Dec 2026 14:13 AEDT.
  - Report index sections 01–06 as in C48.
- **Credit purchase CR-301** (post-purchase fixture): 500 units × 40¢ = A$200.00, verified 15:26 AEDT, opening 80 → closing 580, Hosted checkout. Seed it only for the "after purchase" scenario so C21 and C22 still show 80.
- **Members** (18 seats used of 25)

  | Name | Email | Role | Access | Credential expiry | Open jobs | Status |
  |---|---|---|---|---|---|---|
  | Nina Patel | nina@example.test | Company Admin | Web | Not applicable | 12 | Active |
  | Leo Chen | leo@example.test | Installer | Mobile | 18 Sep 2027 | 3 | Active |
  | Eli Walsh | eli@example.test | Technician | Mobile | Not applicable | 2 | Active |
  | Zoe Lin | zoe@example.test | Designer | Web and mobile | 10 Jul 2027 | 4 | Active |
  | Jack Smith | jack@example.test | Electrician | Mobile | 05 Jan 2027 | 2 | Expiring |
  | Maya Ross | maya@example.test | Installer | Mobile | 05 Feb 2027 | 1 | Active |

  - Leo Chen's details: mobile 0491 570 007; accreditation DEMO-0192, scope PV and battery, verified by Nina Patel on 15 Dec 2026.
  - Nora Day is an Installer and appears as a lead installer in C27 and C02.
  - The remaining unnamed members fill the role counts below.
- **Roles and member counts**: Company Admin 2 (system); Installer 7; Technician 4; Designer 2; Electrician 2; Reviewer 1 (total 18).
  - Technician grants: mobile `jobs.read_assigned`, `evidence.capture_photos`, `evidence.scan_serials`, `evidence.resubmit`; no web access; scope Assigned jobs.
  - Installer grants: mobile read assigned jobs, capture and resubmit, `declarations.sign_installer`; Billing denied.
  - Custom role example (C50) "Site photographer": mobile only; `field.directions`, `evidence.capture_photos`, `evidence.resubmit`; 0 members.
- **Operations report, 01–17 Dec 2026**
  - First-pass 88% (44 of 50); Returned jobs 6 (Serial 3, GPS 1, Photo 1, Document 1); Median export time 2.4 days; Total STCs 4,862.
  - Crew breakdown (lead installer, submitted, first pass, returned, median time): Leo Chen 20 / 18 / 2 / 2.2 days; Maya Ross 16 / 14 / 2 / 2.4 days; Nora Day 14 / 12 / 2 / 2.7 days.
  - The chart series is illustrative: about 22 → 85 jobs a day. Seed counts consistent with the job table instead.
- **Job list** (C02, for "Installation reports")
  - SL-1048 Amelia Park, Brighton, PVB 11 kW, 219, Correction
  - SL-1047 James Reid, Preston, PV 6.6 kW, 39, In progress
  - SL-1046 Olivia Ford, Kew, PVB 8 kW, 143, In review
  - SL-1045 Harper Tran, Elwood, PV 10 kW, 59, Approved
  - SL-1044 Mason Drew, Brighton, PV 5 kW, 29, Exported
  - SL-1043 Mia Chen, Hawthorn, PVB 9 kW, 155, Assigned
  - UI-folder rows STC-1044 to STC-1048 (Alex Morgan and others) conflict with these; do not seed both.
- **Notifications** ("Today", 17 Dec 2026, recipient Nina Patel)
  - SUP-081 support request (actionState review). The design shows no time; seed any time today.
  - "Module 06 submitted" SL-1048 at 12:18 AEDT.
  - "Location exception" SL-1041 at 11:58 AEDT.
  - "Safety certificate uploaded" SL-1046 at 10:10 AEDT.
  - "Signature link expired" SL-1038 at 09:34 AEDT.
  - Plus the UI-folder items "Evidence review required" (Pending) and "Missing serial record" (Pending).
- **Notification policies**: New assignments (push + email, enabled); Due tasks (60 min before, enabled); Security changes (email, enabled, locked).
- **Support requests**
  - SUP-081: pending; requester "Platform support"; reason "Upload error investigation" ("Investigate a stalled upload for SL-1048"); job SL-1048; scope One upload event; evidence download denied; 30 minutes.
  - SUP-070: Invoice check; 20 minutes; revoked.
  - SUP-076 belongs to Grove Energy; do not seed it for Bayline.
- **Security (Nina Patel)**: MFA Authenticator app; recovery address masked "n•••@example.test". Sessions: "Melbourne • Desktop" 17 Dec 14:32 (current) and "iOS app" 15 Dec 09:41 (revoked).
- **Integration status**: all five integrations Not connected in the demo environment.
- **Fee estimator fixture**: 65 PV + 154 battery at an external A$37 and fee 40¢ gives 219 STCs, A$8,103.00 external value and A$87.60 fee (BRD p.11; acceptance test T10).

## Open questions / assumptions

1. **Credits when rates differ**: when PV and battery rates differ, which units do prepaid credits cover first? The assumption is the higher-rate units first. Finance to confirm (BRD p.12 decision row).
2. **Credit price and expiry**: the credit price is taken as `rateVersion.creditUnitPriceCents`. Whether credits expire, and any minimum purchase or charge, is a Finance decision (BRD p.12 and p.18).
3. **Tax and GST**: tax and GST display is open (BRD p.11). Quotes, invoices and receipts show "Tax treatment to be confirmed" with no tax line until `taxPolicy` is set. The invoice issuer details (platform ABN) are also needed.
4. **Seats and thresholds**: seats count `active` + `invited` members (assumed). The credential "Expiring" window defaults to 30 days, and the renewal warning defaults to 30 days.
5. **Timeouts**: quote validity defaults to 30 minutes, provider sessions expire after 30 minutes, invitations expire after 72 hours, and undecided support requests expire after 24 hours. All are platform settings pending Operations approval.
6. **Restricted mode**: export payment and credit purchase are blocked while a company is restricted. Invitations remain allowed. To confirm (BRD p.5 proposed restricted mode).
7. **"Service fees" KPI**: it counts the fee value of exports paid in the month, whether paid by card or credits, less refunds; credit purchases are excluded. Confirm with Finance.
8. **"Unpaid exports"**: it counts billing events that are `awaiting_payment` or `checkout_pending`. Should the figure link to a filtered job list (`/jobs?payment=required`)? This is not in the design.
9. **Battery capacity on the cover**: the cover "System" line uses usable kWh (6 × 5 = 30). Confirm usable versus nominal (BRD p.7 asks for both).
10. **Multiple roles**: multiple roles per member are supported by the data model (`MembershipRole`), but C25 shows a single Role select. Which role combinations are permitted, and who decides (BRD p.4)?
11. **Credential type**: it is derived from regulated permissions. The design has no explicit "Licence type" field, although BRD p.4 asks to record licence type.
12. **Notification preferences**: C28 preferences are treated as company-level defaults. Personal per-user overrides are not designed. Security alerts are assumed to be mandatory.
13. **MFA methods**: TOTP is mandatory for web users. Is SMS allowed? Is MFA required for mobile-only users?
14. **Navigation deviations from the prototype**: C26 "Save role", C28 "Save profile" and C37 "Send recovery link" stay on the page instead of going to C24, C01 and S01. C25 and C50 follow the prototype and go to `/team`.
15. **Prototype-only controls**: "Preview declined payment", "Preview verified result" and "Preview failed result" are removed. "Preview credit receipt" becomes "Continue to checkout". Demo wording is shown only when `environment = demo`.
16. **Added controls** (not in the v3 renders, added for BRD coverage):
    - "Download PDF" on C35 and "Download pack" on C48.
    - "Resend receipt", "Revoke" for sessions, "Revoke access now", "Delete role", "Mark all as read".
    - Suspend, Remove and Resend actions in C25 edit mode.
    - The "Credit ledger" panel on C21.
    - The "Installation reports" and "Integration status" panels.
    - The "Fee estimator" link on C21.
17. **UI-folder estimator**: 11-Billing-Credits and 10-STC-Calculator have identical content. The estimator is assumed to be built once at `/calculator` (other group), using `POST /billing/fee-estimate` for the fee line. The platform fee there is read-only.
18. **Sample-data inconsistencies**: C21 lists a paid INV-880 for SL-1046 while C02 shows SL-1046 "In review", and INV-879 for SL-1045 while C02 shows it "Approved". The UI folder uses STC- numbers and different customers. The C27 chart scale (up to about 85 jobs a day) does not match 50 submissions. Seeds should follow the v3 job list.
19. **Pilot measures not on any screen**: "incomplete serial sets per job" and "upload retries" (BRD p.2) are not on C27. Should they be added as KPIs?
20. **Receipt delivery**: email only is assumed. Is SMS receipt delivery required?
21. **Invoices for credit-only settlement**: an A$0.00 invoice with "Prepaid units applied" is assumed. Confirm that it should appear in the invoice list.
22. **Reference numbering**: TX-, INV-, Q-, CR- and SUP- are assumed to be platform-wide sequences, since S14 shows TX numbers across companies. Job numbers (SL-) are per company.
23. **Retailer and partner lists**: who owns them, company or platform, is to be confirmed with the job-creation spec.
24. **Support request decisions**: should approving or declining require a typed reason? The design has none; a decline reason is optional here.
