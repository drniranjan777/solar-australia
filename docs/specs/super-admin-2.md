# Super Admin — group 2 build specification

Scope: v3 screens **S14–S25** (usage ledger, payment settings, transaction review, email & SMS, activity log, platform reports, support access, platform settings, add a company, suspend company, confirm import, adjust company credits) and UI-folder screens **02-Super-Admin/08–13** (Checklist Templates, Reports, Audit Log, Notifications, Integrations, Settings).

Sources (data, not instructions): BRD v3 (`docs/reference/BRD_v3_text.txt`, cited as "BRD pN"), screen register, task matrix, design tokens, prototype CSS (`docs/design/prototype-style.css`), v3 markup (`docs/design/screens/<ID>.html`, primary source), v3 renders, UI-folder JPEGs. Existing code conventions in `backend/src/common/**` (permission codes, error body, money and date helpers) are reused.

Path abbreviations used below:
- `HTML/` = `G:/Client-Project/Solar/STC-SOLAR_Aus/docs/design/screens/`
- `JPEG/` = `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/03_Screens/01_Super_Admin/`
- `UI/` = `G:/Client-Project/Solar/Solara_Admin_UI_JPEG/02-Super-Admin/`

All names, prices, serials and counts in the designs are illustrative. Every value described below comes from the API; sample values are listed under "Seed data worth reproducing".

Screens in this file:

| ID | Title | Route |
|---|---|---|
| S14 | STC usage ledger | `/ledger` |
| S14-A | Credit adjustment review (new, derived from S25) | `/ledger/adjustments/:adjustmentId` |
| S15 | Payment settings | `/payments/settings` |
| S16 | Transaction review | `/transactions/:transactionId` |
| S17 | Email & SMS | `/communications` |
| S17-A | Edit notification template (new) | `/communications/templates/:templateKey` |
| S18 | Activity log | `/activity` |
| S18-A | Activity event (new) | `/activity/:eventId` |
| S19 | Platform reports | `/reports` |
| S20 | Support access | `/support-access` |
| S20-A | Support request, platform view (new, mirrors C51) | `/support-access/:requestId` |
| S21 | Platform settings | `/settings` |
| S22 | Add a company | `/companies/new` |
| S23 | Suspend company | `/companies/:companyId/suspend` |
| S24 | Confirm import | `/catalogue/import/:importId/confirm` |
| S25 | Adjust company credits | `/companies/:companyId/credits/adjust` (alias `/ledger/adjust`) |
| UI-08 | Checklist templates (new page) | `/checklist-templates` |
| UI-08-A | Checklist template versions (new) | `/checklist-templates/:templateId` |
| UI-09 | Reports | maps to S19 `/reports` |
| UI-10 | Audit Log | maps to S18 `/activity` (+ S18-A) |
| UI-11 | Notifications (new page) | `/notifications` |
| UI-12 | Integrations (new page) | `/integrations` |
| UI-12-A | Integration detail (new) | `/integrations/:integrationKey` |
| UI-13 | Settings | maps to S21 `/settings` |

---

## 0. Shared conventions

### 0.1 App shell (identical markup on every S screen — build once)
Source: lines 1–92 of every `HTML/S14.html`…`S25.html`.

**Sidebar** (`aside`, 233 px, background `#102d37`, padding 21/15):
- Logo row: Solara sun mark + "Solara" (26 px bold) → `/dashboard` (prototype `#home` is the prototype index; not built).
- Org card (`.org`): icon `layout` (yellow), **Super Admin**, small "Platform workspace".
- Eyebrow **Overview**: Dashboard (`layout-dashboard`) `/dashboard` · Companies (`building-2`) `/companies` · Plans & pricing (`wallet-cards`) `/plans` · STC rules (`calculator`) `/stc-rules`.
- Eyebrow **Configuration**: Equipment (`boxes`) `/catalogue` · Task library (`list-checks`) `/tasks` · Usage ledger (`book-open`) `/ledger` · Payments (`credit-card`) `/payments/settings` · Email & SMS (`send`) `/communications`.
- Eyebrow **Operations**: Reports (`chart-no-axes-combined`) `/reports` · Activity (`history`) `/activity` · Support access (`shield-check`) `/support-access` · Settings (`settings-2`) `/settings`.
- UI-folder modules added in the same `.nav` style (proposal; coordinate with group super-admin-1): Users & access (`users`) `/users` after Companies; Checklist templates (`clipboard-list`) `/checklist-templates` after Task library; Transactions (`arrow-left-right`) `/transactions` after Usage ledger; Integrations (`plug`) `/integrations` after Email & SMS; Notifications (`bell`) `/notifications` after Activity. UI-folder "Audit Log" = Activity, "Reports" = Reports, "Settings" = Settings (no duplicate items).
- Active item = `.nav.on` (background `#27505a`, inset 3 px `#ffdb70` bar, yellow icon). Active item per screen in this file: S14, S14-A, S25 → Usage ledger · S15 → Payments · S16 → Transactions when that item exists, else Payments (as drawn) · S17, S17-A → Email & SMS · S18, S18-A → Activity · S19 → Reports · S20, S20-A → Support access · S21 → Settings · S22, S23 → Companies · S24 → Equipment · UI-08 → Checklist templates · UI-11 → Notifications · UI-12 → Integrations.
- User block (`.user`, bottom): avatar initials `platform_user.initials` ("AC"), **`platform_user.full_name`** ("Ava Cooper"), small `platform_user.title` ("Administrator") → `/settings`.
- Non-production environments: show small eyebrow under the org card "TEST ENVIRONMENT · AU" (UI-folder shows "DEMO ENVIRONMENT · AU"); hidden in production.

**Header** (72 px, white, bottom border `#dfe7e9`, padding 0 34):
- Left: icon button `panel-left` (toggles sidebar collapse; persisted per user in local storage) · `.vert` divider · link "Super Admin" (`.mut`) → `/dashboard` · `chevron-right` · **{page title}** (S14 "STC usage ledger", S15 "Payment settings", S16 "Transaction review", S17 "Email & SMS", S18 "Activity log", S19 "Platform reports", S20 "Support access", S21 "Platform settings", S22 "Add a company", S23 "Suspend company", S24 "Confirm import", S25 "Adjust company credits").
- Right (`.action`): search slot (`.slot`) icon `search`, text "Find a company…", key hint **⌘ K** (render "Ctrl K" on Windows/Linux). Click or shortcut opens a company quick-search popover: `GET /api/v1/platform/companies?search={q}&limit=8` (matches trading/legal name, ABN, code); arrow keys + Enter → `/companies/:companyId`; footer link "See all results" → `/companies?search={q}`. Prototype href was `#S03`.
- Bell button (`.btn`, icon `bell-dot`; show the dot only when `unreadCount > 0`, else icon `bell`) → `/notifications` (UI-11). Prototype href was `#S18` because no inbox existed; see open questions.
- "All screens" link is prototype-only — do not build.

**Page** (`.page`: padding 29/34/38, gap 21, max-width 1600): `.heading` h1 29 px + p 14 px muted; right-aligned page actions in `.action`.

### 0.2 Formatting
- Locale en-AU, Australian English copy.
- Money stored as integer cents (`*_cents BIGINT`) with `currency CHAR(3) = 'AUD'`; never floats (see `backend/src/common/utils/money.ts`). Display "A$87.60"; thousands separators "A$1,296.00"; negatives use U+2212: "−A$42.00", "−120". KPI cards (`.panel.kpi .big`) show whole dollars ("A$32,416"); everything else shows two decimals.
- Rates: cents "40¢" (when < 100 cents) and dollars "A$0.40"; "40¢ per STC".
- Units: integers with separators ("82,640").
- Dates: table and key-value dates "31 Dec 2026" (two-digit day "01 Jan 2027"); inputs DD/MM/YYYY; ranges "01 – 17 Dec 2026"; compact timestamps "17 Dec • 14:12"; times "14:12 AEDT". The zone abbreviation is computed from `platform_settings.timezone` (AEDT in summer, AEST in winter). Instants stored UTC (`timestamptz`); date-only fields stay `date`.
- Pills: `.pill` + colour class `g` green / `y` amber / `r` red / `b` blue / `n` neutral / `v` violet, always icon + text (BRD p13).

### 0.3 API conventions (all screens)
- Platform endpoints live under `/api/v1/platform/...` and require a platform session (`surface = 'platform'`, DB scope `{ kind: 'platform' }`). Tenant evidence is never readable on a platform session except through an active support grant (S20).
- **Path shorthand:** in screen sections an API path without a prefix is relative to `/api/v1/platform` (e.g. `GET /ledger/entries` = `GET /api/v1/platform/ledger/entries`). Paths outside the platform surface (`/api/v1/auth/...`, `/api/v1/webhooks/...`, company-side `/api/v1/...`) are always written in full. The complete list is in "API endpoints".
- Permission codes are the existing `PLATFORM_PERMISSIONS` in `backend/src/common/auth/permissions.ts` (e.g. `platform.ledger.read`). Buttons are hidden when the user lacks the permission; the API enforces it again.
- Error body (existing `ErrorBody`): `{ statusCode, code, message, fieldErrors?, details?, requestId?, retryReference? }`. 400 `VALIDATION_FAILED` with `fieldErrors` keyed by field path; 403 `FORBIDDEN`; 404 `NOT_FOUND`; 409 `STALE_VERSION` or a named conflict; 422 named business rule; 503 `SERVICE_UNAVAILABLE` with `retryReference`; 429.
- Writes: `POST` accepts an `Idempotency-Key` header (replays return the original response). Updates send the record `version`; a stale version returns 409 (BRD p15).
- Lists return `{ items, page, pageSize, total }`; query params `page`, `pageSize` (default 20, max 100), `sort`.
- **[step-up]** marks actions that need a fresh MFA check: `POST /api/v1/auth/step-up { code }` must have succeeded in the last 5 minutes, else 403 `STEP_UP_REQUIRED` and the UI shows the modal "Confirm with your authenticator code" (6-digit field, buttons "Cancel" / "Confirm").
- Every write appends an `audit_event` (actor, module, action, reference, non-secret before/after, reason, correlation ID — BRD p5). Noted per action as `audit: <action_key>`.
- Side effects (emails, SMS, push, provider calls, PDF) go through a transactional outbox processed by workers (BRD p13).

### 0.4 Shared UI behaviour
- Lists paginate server-side; when total > page size show the S03 footer: small "Showing 1–20 of {total} {noun}" + `.btn` "Previous" / "Next" (disabled at the ends).
- Search slots become real inputs (placeholder = the design text), debounce 300 ms, minimum 2 characters.
- Filter chips (`span.filter` + `chevron-down`) open a single-select menu; the chip label shows the selection; the first option resets ("All …"). Changing search or a filter resets to page 1. Search, filters and page are mirrored in the URL query so Back restores them (BRD p13).
- Form fields: `.field` label + `.cell` control. Select-like cells show `chevron-down`; date cells show `calendar-days` and open a day-first date picker. Invalid: `aria-invalid="true"` (red outline from CSS) plus a red 12 px message under the cell; keep entered values; focus and announce the first error (BRD p13).
- Pending buttons are disabled with a spinner. Success and error toasts appear bottom-right (6 s).
- Prototype pattern "submit → `#S18`": after a successful submit, navigate to `/activity?ref={reference}` (activity log filtered to the new record) and show a success toast. On failure stay on the form.
- Forms with changes warn on navigation: "Discard unsaved changes?" ("Keep editing" / "Discard").
- Loading = skeletons sized like the final KPI cards and rows. Load failure = Alert r with the message, "Try again" button and `Reference {retryReference}` when present.
- Accessibility: tables use `th scope`; clickable rows are keyboard focusable (Enter opens); visible focus ring `#df9c0b`; 4.5:1 contrast (BRD p13).

---

## v3 screens

### S14 — STC usage ledger   (`/ledger`)

- **Sources:** `HTML/S14.html`; `JPEG/S14_STC_usage_ledger.jpg`. UI folder: no page of its own; the same payment rows are listed by `UI/05-Transactions.jpg` (other group).
- **Purpose / users:** Trace every paid unit, reservation, reversal and credit adjustment across all companies, then open a transaction or start a credit correction (BRD p2, p5, p12). View: `platform.ledger.read`. "Adjust credits": `platform.ledger.adjust`.

**Layout (top → bottom)**
1. PageHeading — h1 "STC usage ledger"; p "Trace every paid unit, reservation, reversal and credit adjustment."; right: Button primary icon `sliders-horizontal` "Adjust credits".
2. KPI row (grid, 4 columns, `.panel.kpi`):
   | Label (b) | Mark | Big | Small |
   |---|---|---|---|
   | Paid STCs | g `ticket` | 82,640 | All companies |
   | Reserved | b `clock-4` | 1,308 | Across 16 jobs |
   | Reversed | y `undo-2` | 1,600 | This period |
   | Active credits | n `wallet` | 9,460 | Available to use |
3. Toolbar (`.between`): search slot icon `search`, placeholder "Search reference or company"; filter chips "Event type", "Company", "This month".
4. Panel — header h2 "Ledger entries" + Button icon `download` "Export CSV". Table columns: **Entry | Company | Event | Units | Amount | Status**. Entry cell = bold reference + `small` timestamp. Rows are clickable (`data-go="S16"`).
5. Pagination footer (§0.4).

**Data shown**
- Paid STCs ← `summary.paidUnits` = Σ billable units of billing events settled (paid by checkout and/or prepaid credits) with settlement time in the period. Small = "All companies" or the selected company's trading name.
- Reserved ← `summary.reservedUnits` = Σ `credit_reservation.units` with status `active` now (not period-bound); small "Across {summary.reservedJobCount} jobs".
- Reversed ← `summary.reversedUnits` = Σ |units| of confirmed refund reversals in the period; small "This period".
- Active credits ← `summary.availableCredits` = Σ `credit_account.available_units` now (all or selected company); small "Available to use".
- Rows ← `GET /ledger/entries` (read model over `payment_transaction`, `credit_reservation`, `credit_adjustment`, `ledger_entry`):
  - Entry = `row.reference` (TX-3519, RES-0091, CS-1834, LE-000412) + small `row.occurredAt` as "17 Dec • 14:12" (platform time zone).
  - Company = `company.trading_name`.
  - Event / Status by kind:

    | Kind | Event label | Status → pill |
    |---|---|---|
    | `payment_transaction.kind = export_charge` | "Checkout" while not paid; "Export paid" when paid | Pending y `clock-3` · Failed r `alert-circle` · Cancelled n `minus` · Expired n `minus` · Paid g `circle-check` |
    | `payment_transaction.kind = credit_purchase` | "Credit purchase" | Pending · Paid · Failed (as above) |
    | `payment_transaction.kind = refund` | "Reversal" | Pending y `clock-3` · Refunded b `circle-dot` · Failed r `alert-circle` |
    | `credit_reservation` | "Reservation" | Reserved b `clock-4` · Used g `circle-check` · Released n `minus` |
    | `credit_adjustment` | "Credit adjustment" | Awaiting approval y `clock-3` · Approved g `circle-check` · Rejected r `alert-circle` · Withdrawn n `minus` |
    | `ledger_entry.kind = allowance_grant` | "Plan allowance" | Posted g `circle-check` |
    | `ledger_entry.kind = credit_expiry` | "Credit expiry" | Expired n `minus` |
  - Units = `row.units` signed (reversal "−120"; reservation shows reserved units; adjustment ±units).
  - Amount = `row.amountCents` → "A$87.60" / "−A$42.00"; "—" for unit-only rows (reservation, adjustment, allowance, expiry). For an export, Amount is the gateway amount and Units the billable units; credits applied appear on the linked reservation row.

**Inputs**
- Search: free text; matches reference prefix (TX-, RES-, CS-, LE-), company trading/legal name, company code (AU-042), job number (SL-1048), invoice (INV-881), quote (Q-1842), provider payment ID. Case-insensitive.
- Event type (chip label "Event type" = all): Checkout · Export paid · Credit purchase · Reversal · Reservation · Credit adjustment · Plan allowance · Credit expiry.
- Company (chip label "Company" = all): searchable single-select of all companies (code + trading name, including suspended and archived).
- Period (default "This month"): Today · This week · This month · Last month · This financial year (1 Jul – 30 Jun) · Custom range… (DD/MM/YYYY pair, maximum 24 months). KPIs Paid STCs and Reversed follow the period; Reserved and Active credits are point-in-time.

**Actions**
- "Adjust credits" → `/companies/:companyId/credits/adjust` when the Company filter is set, otherwise `/ledger/adjust` (S25 with Company empty).
- Row click / Enter: payment rows → `/transactions/:transactionId` (S16); reservation rows → their checkout transaction `/transactions/:transactionId`; credit adjustment rows → `/ledger/adjustments/:adjustmentId` (S14-A); allowance and expiry rows are not clickable (no hover style).
- "Export CSV" → `GET /api/v1/platform/ledger/entries/export.csv?{current filters}` streamed download `solara-usage-ledger_{from}_{to}.csv` (columns: reference, occurred_at_local, occurred_at_utc, company_code, company_name, event, status, units, amount_aud, currency, job_number, invoice_number, quote_reference, plan_version, rate_cents, provider_payment_id). More than 100,000 rows → 422 `EXPORT_TOO_LARGE` "Narrow the date range to export fewer than 100,000 rows." audit: `ledger.exported` (filters, row count).

**States**
- Loading: 4 KPI skeletons + 5 skeleton rows.
- Empty: one full-width row "No ledger entries match these filters." + link button "Clear filters".
- Error: Alert r **Ledger unavailable** "Try again. Reference {retryReference}." + Button "Try again". KPI failures are independent: the card shows "—" with small "Unavailable".
- No adjust permission: "Adjust credits" hidden.

**Business rules**
- Append-only: corrections are new rows (reversal, adjustment, release); the only mutable field is a payment attempt's status while it settles (BRD p11–12, p15).
- Paid units exclude pending and failed attempts (BRD p5 "What the reports count").
- Amount = units × rate snapshot taken at quote time (e.g. 58 × A$0.35 = A$20.30 on Scale); never recomputed from current prices (BRD p5 "New prices apply prospectively").
- Units are service units, not certificate estimates; an adjustment never changes evidence or the estimate (BRD p11).

---

### S14-A — Credit adjustment review   (`/ledger/adjustments/:adjustmentId`)

*New page in v3 style.*

- **Sources:** derived from `HTML/S25.html` (same grid and dark balance panel). Needed because S25 names a second reviewer and `HTML/S18.html` shows "Rory Bell — Approved credit request — CS-1799 — Approved", but no approval screen is drawn.
- **Purpose / users:** The named second reviewer approves or rejects a credit adjustment; the requester can follow or withdraw it. View: `platform.ledger.read`. Approve/reject: `platform.ledger.approve` and the user must be the named reviewer. Withdraw: the requester.

**Layout** — PageHeading h1 "Credit adjustment"; p "{reference} / {company} / {status label}" (e.g. "CS-1834 / Bayline Solar / Awaiting approval"). Grid `1.55fr 1fr`:
- Left Panel h2 "Adjustment request": KeyValue rows (`.key`) Company · Adjustment ("Add credit" / "Remove credit") · STC units · Reference · Reason · Requested by · Requested ("17 Dec 2026 at 13:05 AEDT") · Second reviewer. Reviewer only: field "Decision note" (text, ≤ 500; required to reject). Footer `.between`: Button `arrow-left` "Back to ledger" → `/ledger`; right side by role — reviewer: Button `.danger` "Reject" + Button primary `check` "Approve adjustment"; requester while pending: Button `.danger` "Withdraw request".
- Right Panel dark, eyebrow "Balance after approval": Available "{credit_account.available_units} units" (live) · Adjustment "+20 units" / "−20 units" · New balance "{available ± units} units" · Status "Awaiting approval" / "Approved" / "Rejected" / "Withdrawn". After a decision add rows "Decided by" and "Ledger entry" (LE-000412).
- Alert y `clock-3` (pending, reviewer view) **Second review required** "Approving posts a ledger entry. Certificate estimates and evidence stay unchanged."

**Actions**
- Approve → `POST /api/v1/platform/credit-adjustments/:id/approve { version, note? }` [step-up]. In one transaction: lock `credit_account`, re-check balance, post `ledger_entry` (`adjustment_add`/`adjustment_remove`), set status `approved`. Notify requester (inbox). audit: `ledger.adjustment_approved`. Toast "Adjustment approved. Bayline Solar now has 100 units." Stay on page (read-only).
- Reject → `POST …/reject { version, note }` → status `rejected`; notify requester. audit: `ledger.adjustment_rejected`.
- Withdraw → `POST …/withdraw { version }` → status `withdrawn`. audit: `ledger.adjustment_withdrawn`.

**States:** decided → read-only, no buttons; remove-credit no longer covered → 422 `INSUFFICIENT_CREDITS` "Only {n} units are available. Ask the requester to submit a new adjustment."; reviewer equals requester → 403 `SELF_APPROVAL_NOT_ALLOWED`; viewer not involved → read-only.

**Rules:** reason and second review required (BRD p5 STC controls, p11); balances never negative (BRD p12); evidence and estimates untouched (BRD p11).

---

### S15 — Payment settings   (`/payments/settings`)

- **Sources:** `HTML/S15.html`; `JPEG/S15_Payment_settings.jpg`. UI folder: the "Payment gateway" row of `UI/12-Integrations.jpg` links here.
- **Purpose / users:** Configure the hosted payment gateway per environment, test connectivity, watch webhook health and recent payment events (BRD p5 Gateway). View: `platform.payments.read`. Edit/test: `platform.payments.manage`.

**Layout**
1. PageHeading — h1 "Payment settings"; p "Configure the gateway and check payment notifications."
2. Grid `1.55fr 1fr`:
   - Left Panel h2 "Gateway connection": grid 2 columns — Provider (select) · Environment (select) · Merchant ID · Currency (select) · API key · Webhook signing key; full width — Callback path. Footer `.between`: Button "Test connection" (no icon) · Button primary `save` "Save settings".
   - Right stack: Panel h2 "Connection health" with KeyValues Environment · Webhook signature · Last test · Unmatched events; then Alert y `clock-3` **Live payments disabled** "Only test events can affect this environment."
3. Panel h2 "Payment events" + link button `arrow-right` "Review ledger". Table **Entry | Company | Event | Units | Amount | Status** (same cell formats and pills as S14); rows clickable.

**Data shown**
- Form ← `GET /payments/gateway/{environment}` (`payment_gateway_config`): provider label ("Hosted gateway"), environment ("Sandbox"), `merchant_id` ("demo_au_018"), currency ("AUD"), API key shown as "•••••••••• {api_key_last4}" ("5321"), webhook signing key "•••••••••• {webhook_secret_last4}" ("2026"), callback path "/webhooks/payment" (full URL `https://{api-host}/api/v1/webhooks/payment`).
- Connection health ← `GET /payments/health`: Environment = `payment_settings.active_environment` ("Sandbox"/"Live"); Webhook signature = last signature check ("Verified" / "Not received" / "Failing"); Last test = `last_test_at` as "14:12 AEDT" today, "16 Dec 2026, 14:12 AEDT" otherwise, "Never" when null; Unmatched events = count of open `reconciliation_item` of kind `unmatched_event` ("2"), rendered as a link → `/transactions?status=unmatched` when > 0.
- Payment events ← `GET /transactions?kind=export_charge,credit_purchase,refund&environment={active}&pageSize=10&sort=-occurredAt` (prototype shows 3 rows).

**Inputs**
| Field | Type | Required | Validation / options |
|---|---|---|---|
| Provider | select | yes | adapters implemented server-side (`GET /payments/providers`); seed "Hosted gateway" (sandbox simulator). Real gateway is a procurement decision (BRD p11). |
| Environment | select | yes | Sandbox · Live. Changing it loads that environment's saved config (unsaved-changes guard first). Edits apply only to the selected environment. |
| Merchant ID | text | yes | 3–64 chars `[A-Za-z0-9_.-]` |
| Currency | select | yes | AUD only (control disabled) |
| API key | secret | yes when none stored | Shows mask + last 4. Focus clears it for a new value; blank keeps the stored key. Never returned by the API. |
| Webhook signing key | secret | yes when none stored | Same pattern. |
| Callback path | read-only text + copy icon | — | System-defined; prototype showed it editable. |

**Actions**
- "Test connection" → `POST /payments/gateway/{environment}/test` (uses saved values; with unsaved edits show "Save settings before testing."). Calls the provider's authenticated test endpoint and requests a signed test webhook; updates Last test and Webhook signature. audit: `payments.gateway_tested` (result). Toast "Connection test passed" or Alert r (below) on failure; the toast has a link "View in activity log" → `/activity?module=payments` (prototype href `#S18`).
- "Save settings" → `PUT /payments/gateway/{environment} { providerKey, merchantId, currency, apiKey?, webhookSigningKey?, version }` — [step-up] when a secret changes or environment = Live. Secrets go to the secret manager; the DB keeps only `*_secret_ref` + `*_last4`. Config status becomes `untested` until a test passes. audit: `payments.gateway_updated` (non-secret before/after; secrets logged as "[changed]"). Stay on page (href `#S15`).
- Unmatched events link → `/transactions?status=unmatched`.
- "Review ledger" → `/ledger` (S14). Row click → `/transactions/:transactionId` (S16).
- Addition (gated): when Environment = Live is selected, the live config's last test passed and the user holds `platform.payments.manage`, the alert shows link button "Enable live payments" → modal "Enable live payments": Reason (text, required), checkbox "The release gate is approved: checklist, calculation tests, terms of use and evidence pack" (BRD p2, required), buttons "Cancel" / "Enable live payments" → `POST /payments/live-mode { enabled: true, reason }` [step-up]. Disabling uses the same endpoint with `enabled: false`.

**States**
- Not configured: empty fields; health rows "Not configured", "—", "Never", "0"; Alert r **Gateway not configured** "Companies cannot check out until a tested gateway is saved."
- Test failed: Last test "Failed • 14:12 AEDT" in red; Alert r **Connection failed** + redacted provider message + "Check the merchant ID and keys."
- Webhook signature failing: Alert r **Webhook signatures failing** "Events are being rejected. Check the webhook signing key."
- Live disabled (as drawn, Alert y). Live enabled: Alert g `circle-check` **Live payments enabled** "Charges use the live merchant account. Test events are ignored."
- View-only user: fields read-only, both buttons hidden.

**Business rules**
- Sandbox and live are separate configurations; only the active environment processes checkouts (BRD p5).
- Secrets are references to managed secrets; never displayed or logged (BRD p5, p13).
- Webhook `POST /api/v1/webhooks/payment` (public): verify signature, deduplicate by provider event ID, tolerate out-of-order events, match merchant + transaction + currency + amount before marking paid; anything unmatched goes to the reconciliation queue (BRD p12, p14). A browser return never marks a payment paid (BRD p12 Pending).

---

### S16 — Transaction review   (`/transactions/:transactionId`)

- **Sources:** `HTML/S16.html`; `JPEG/S16_Transaction_review.jpg`. UI folder: detail of a row in `UI/05-Transactions.jpg` (e.g. "DEMO-001 A$87.60 Paid").
- **Purpose / users:** Inspect one payment transaction, its provider and export timeline, and request (or approve) a refund (BRD p12). View: `platform.payments.read`. Request/approve refunds: `platform.payments.refund` (approver must be a different person).

**Layout**
1. PageHeading — h1 "Transaction review"; p "{reference} / {company} / {event label}" → "TX-3519 / Bayline Solar / Export paid".
2. Grid 2 columns:
   - Left stack:
     - Panel dark, eyebrow "Captured amount": KeyValues Units "219" · Rate "A$0.40" · Already refunded "A$0.00"; big "A$87.60".
     - Panel h2 "Event timeline": list of `.item` rows (mark + icon, bold title, small "time • reference", pill). Drawn rows: mark g `check` **Payment verified** small "14:12 • event 9832" pill g `circle-check` "Paid"; mark g `receipt` **Receipt generated** "14:12 • INV-881" pill g "Sent"; mark g `file-check` **Export released** "14:13 • report v2" pill g "Complete".
   - Right Panel h2 "Request a refund": grid 2 — Maximum amount · Amount to reverse · Reason (select) · Units concerned · Approver (select) · Reference; Alert y `clock-3` **Approval required** "A refund adds a reversing entry. The original payment will remain in the ledger."; footer `.between` Button `arrow-left` "Cancel" · Button primary `arrow-right` "Submit request".

**Data shown** (`GET /transactions/:id`)
- Heading: `payment_transaction.reference`, `company.trading_name`, event label (S14 mapping).
- Units = `units` (billable units; credit purchases = credits bought). Rate = `pv_rate_cents` as "A$0.40" when PV and battery rates are equal; otherwise two rows "PV rate" and "Battery rate". Already refunded = Σ refunded amounts ("A$0.00"). Big = captured `amount_cents` ("A$87.60"; stays the captured value after refunds). A pill n "Sandbox" appears in the dark panel header for sandbox transactions.
- Timeline ← `timeline[]` built from provider events, invoices, exports, reservations and refund requests; each `{ kind, title, occurredAt (HH:mm, or "16 Dec • 14:12" if not today), reference, status }`. Other kinds use the same pattern: "Checkout started" (b `credit-card`, "Q-1842", y Pending) · "Credits reserved" (b `clock-4`, "RES-0091 • 80 units", b Reserved) · "Payment declined" (r `alert-circle`, reason, r Failed) · "Reservation released" (n `undo-2`, n Released) · "Refund requested" (y `undo-2`, "CS-1942 • A$8.00", y "Awaiting approval") · "Refund confirmed" (b `circle-dot`, "TX-3520 • −A$8.00", b Refunded). Receipt pill: Sent g / Retry y `clock-3` / Failed r.
- Maximum amount (read-only) = captured − confirmed refunds − open refund requests ("A$87.60").

**Inputs** (refund request)
| Field | Type | Required | Validation / options |
|---|---|---|---|
| Maximum amount | read-only money | — | computed |
| Amount to reverse | money (AUD) | yes | > 0, ≤ Maximum amount, at most 2 decimals (`audToCents`). Defaults to Units concerned × rate until the user edits it ("A$8.00" for 20 × A$0.40). |
| Reason | select | yes | Incorrect quantity · Duplicate charge · Charged in error · Export not delivered · Goodwill · Other. "Other" shows "Reason details" (text, required, ≤ 500). |
| Units concerned | integer | yes (0 allowed) | 0 ≤ n ≤ units − units already reversed. When PV and battery rates differ it splits into "PV units" + "Battery units". For credit purchases, n ≤ the company's unused available credits. |
| Approver | select | yes | active platform users holding `platform.payments.refund`, excluding the current user ("Rory Bell") |
| Reference | text | yes | external case reference, pattern `^[A-Z]{2,5}-\d{1,8}$` ("CS-1942"), unique among refund requests |

**Actions**
- Timeline item click → `/activity/:eventId` (S18-A; prototype `#S18`).
- "Cancel" → `/ledger` (S14).
- "Submit request" → `POST /transactions/:id/refund-requests { amountCents, unitsConcerned | pvUnits+batteryUnits, reasonCode, reasonDetail?, approverId, reference }` → 201 status `awaiting_approval`; notifies approver (inbox + email). audit: `payments.refund_requested`. Navigate `/activity?ref=CS-1942` (prototype `#S18`) with toast "Refund request sent to Rory Bell".
- Approver view of an open request: the right panel becomes h2 "Refund request • CS-1942" with KeyValues Amount, Units concerned, Reason, Requested by, Approver, Status pill y "Awaiting approval"; field "Decision note"; buttons `.danger` "Reject" + primary `check` "Approve refund" → `POST /refund-requests/:id/approve` [step-up] / `…/reject { note }` (note required). Requester sees "Withdraw request" → `POST …/withdraw`.
- Approval effect: provider refund created with the refund request ID as idempotency key → status `processing` (pill b "Processing", text "Waiting for the payment provider to confirm the refund."). On verified provider confirmation: new `payment_transaction` kind `refund` (next TX number, negative amount and units), `ledger_entry` `refund_reversal`, credit note on the company's invoice history, email to the company billing contact. Failure → status `failed`, inbox alert to requester and approver. audit: `payments.refund_approved`, `payments.refund_confirmed` / `payments.refund_failed`.
- Pending checkout: right panel becomes h2 "Payment status" with KeyValues Quote, Job, Company, Status "Awaiting confirmation" and Button "Check with provider" → `POST /transactions/:id/verify` (authenticated provider lookup; BRD p12) → may settle as paid or failed.

**States**
- One open refund request per transaction (409 `REFUND_REQUEST_OPEN`).
- Fully refunded: form replaced by Alert n `minus` **Fully refunded** "No refundable balance remains."
- Not refundable — failed/cancelled checkout: Alert r **Payment was not completed** "{failure message}. No credits were used."; reversal transaction: Alert b "This is a reversal of {original TX}" + link; paid entirely with prepaid credits: Alert b **Paid with prepaid credits** "Correct units with a credit adjustment." + link "Adjust credits" → `/companies/:companyId/credits/adjust`.
- Amount over maximum: field error "Cannot exceed A$87.60."

**Business rules:** refund needs permission, original reference, reason, amount and approval; cumulative refunds capped at the captured amount; append a reversal and keep the original (BRD p12, T12); refunds count in net receipts on their own transaction date (BRD p5).

---

### S17 — Email & SMS   (`/communications`)

- **Sources:** `HTML/S17.html`; `JPEG/S17_Email_SMS.jpg`. UI folder: the "Email & SMS" row of `UI/12-Integrations.jpg` links here; messages listed in `UI/11-Notifications.jpg` are sent through these settings.
- **Purpose / users:** Set sender identity and mail/SMS providers, preview templates, set delivery rules and reminder timing, track delivery (BRD p5 Communication). Edit: `platform.communications.manage`. Users with only `platform.audit.read` see the page read-only.

**Layout**
1. PageHeading — h1 "Email & SMS"; p "Set up sender identities, reminders and delivery tracking."
2. Grid `1.45fr 1fr`:
   - Left Panel h2 "Provider settings": grid 2 — Mail host · Port · Sender name · Mail security (select) · From address · Provider key · SMS sender · SMS provider (select). Footer `.between`: Button `send` "Send test" · Button primary `check` "Save settings".
   - Right Panel h2 "Template preview" (addition: header link buttons `pencil` "Edit template" and `sliders-horizontal` "Edit rule"): eyebrow "Return for correction"; h2 "One battery serial is missing"; p "Hi Leo, job SL-1048 has five of six battery serials. Open the task to check module 06."; Button primary `arrow-right` "Review task"; small "App notification and email • no personal site data".
3. Panel h2 "Delivery rules" + link button `history` "Delivery logs". Table **Trigger | Channel | Timing | Last delivery**. Drawn rows: Job assignment · Push and email · Immediate · pill g `circle-check` "Sent"; Signature request · Email and SMS · After professionals sign · g "Sent"; Correction request · Push and email · Immediate · y `clock-3` "Retry".

**Data shown**
- Provider settings ← `GET /communications/settings` (`notification_channel_settings`): Mail host `email.smtp_host` ("smtp.example.test"); Port `email.smtp_port` (587); Sender name `email.sender_name_pattern` — stored as a pattern such as "{company} via Solara" and shown with helper "Example: Bayline via Solara" (the design shows the rendered example); Mail security `email.smtp_security` ("STARTTLS"); From address `email.from_address` ("jobs@example.test") with helper "Domain verified" / "Domain verification pending"; Provider key "•••••••• {email.api_key_last4}" ("4281"); SMS sender `sms.sender_id` ("Solara"); SMS provider `sms.provider_key` label ("Sandbox").
- Template preview ← `GET /communications/templates/{templateKey}/preview?sample=default` for the selected rule: eyebrow = `notification_template.name`; h2 = rendered title; p = rendered body; button = `cta_label`; small = channel names ("App notification and email") + " • no personal site data" when the template uses no personal variables.
- Delivery rules ← `GET /communications/rules`: Trigger = `notification_rule.name`; Channel = channels joined ("Push and email", "Email and SMS", "Push, email and SMS"); Timing = label of `timing` + reminder settings ("Immediate", "After professionals sign", "1 hour before due", "Every 24 hours until signed (max 3)"); Last delivery = latest `notification_message.status` for the trigger → Sent g `circle-check` (sent/delivered) · Retry y `clock-3` (retry scheduled) · Failed r `alert-circle` (retries exhausted) · Not sent yet n `minus` · Off n `minus` (rule disabled).

**Inputs**
| Field | Type | Required | Validation / options |
|---|---|---|---|
| Mail host | text | yes | hostname ≤ 253 chars |
| Port | integer | yes | 1–65535 (587 default) |
| Sender name | text | yes | 1–60 chars; optional token `{company}` (company trading name) |
| Mail security | select | yes | STARTTLS · TLS (no unencrypted option) |
| From address | email | yes | valid address; sending domain must pass SPF/DKIM verification before live use |
| Provider key | secret | yes when none stored | mask + last 4; focus clears; blank keeps stored |
| SMS sender | text | yes | 3–11 letters, digits or spaces (alphanumeric sender ID) or an E.164 number |
| SMS provider | select | yes | Sandbox · adapters implemented server-side |
| SMS provider key (addition, conditional) | secret | yes when SMS provider is not Sandbox and none stored | shown under SMS provider; mask + last 4; the design's single "Provider key" is taken as the mail key |

**Actions**
- "Send test" → modal "Send a test message": Channel radio Email (default) · SMS · Push (my devices); Recipient read-only = the signed-in admin's verified email or masked mobile; buttons "Cancel" / "Send test". With unsaved edits the modal shows "Save settings before sending a test." → `POST /communications/test { channel }` → 202 `{ messageReference: "MSG-922" }`. audit: `communications.test_sent`. Navigate `/activity?ref=MSG-922` (prototype `#S18`), toast "Test email queued • MSG-922".
- "Save settings" → `PUT /communications/settings { email{…}, sms{…}, version }` ([step-up] when a key changes). audit: `communications.settings_updated` (secrets "[changed]"). Toast "Email and SMS settings saved"; stay (href `#S17`).
- Delivery rule row click → selects the row (`tr.picked` style) and loads its template into the preview. Default selection: first rule whose last delivery is Retry or Failed, else the first row.
- "Edit template" → `/communications/templates/:templateKey` (S17-A).
- "Edit rule" → modal "Delivery rule • {trigger}": Channels checkboxes Push · Email · SMS (at least one); Timing select Immediate · After professionals sign (signature request only) · Before due time (+ hours 1–48) · Reminder until done; "Remind every" hours (1–72) and "Maximum reminders" (0–5) when the timing supports reminders; toggle "Enabled" (locked on for correction request, signature request, user invitation and payment receipt). Buttons "Cancel" / "Save rule" → `PUT /communications/rules/:triggerKey`. audit: `communications.rule_updated`.
- "Review task" in the preview is inert (preview of the recipient's button; `aria-disabled`; tooltip "Opens the task in the field app"). Prototype linked M15 to show the deep-link target.
- "Delivery logs" → `/activity?module=notifications` (prototype `#S18`). Message-level history and retries live at `/notifications?tab=messages` (UI-11).

**States**
- Email not configured: Alert r **Email not configured** "Invitations and job notifications cannot be sent."
- SMS in sandbox: helper under SMS provider "Sandbox delivers to the test inbox only."
- Test failed: error toast + Alert r **Test message failed** + redacted provider error.
- Read-only users: inputs disabled, buttons hidden.

**Business rules**
- Notify on every assignment and reassignment, return, signature request, expiry and decision (BRD p7, p9, p10).
- Retry delivery independently of payments; retries never resend a used or expired signing token (BRD p10, p12).
- Logs are redacted: masked recipients, no signing links or tokens, no personal site data (BRD p5, p13).
- Seed trigger catalogue (`notification_rule.trigger_key`, default channels / timing): `job_assignment` (push+email, immediate) · `job_reassignment` (push+email, immediate; former and new owner) · `task_due` (push, 1 hour before due) · `correction_request` (push+email, immediate) · `resubmission_received` (email to reviewer, immediate) · `signature_request` (email+SMS, after professionals sign) · `signature_reminder` (email+SMS, every 24 h, max 3) · `signature_link_expired` (email to requester) · `job_decision` (email, immediate) · `payment_receipt` (email) · `payment_failed` (email) · `credit_purchase_receipt` (email) · `plan_expiry_warning` (email, 30/14/7 days before) · `company_suspended` (email) · `user_invitation` (email or SMS) · `credential_expiry` (email, 30 days before) · `support_access_request` (email + company inbox) · `support_access_decision` (platform inbox).

---

### S17-A — Edit notification template   (`/communications/templates/:templateKey`)

*New page in v3 style.*

- **Sources:** none drawn; required by BRD p5 ("templates. Preview variables, test delivery"). Reuses the S17 preview panel and S09 form layout.
- **Users:** `platform.communications.manage`.

**Layout** — PageHeading h1 "Edit template"; p "{template name} / {Draft v3 | Published v2} / All companies". Grid `1.55fr 1fr`:
- Left Panel h2 "Message content": Title (email subject and push title) · Body (multi-line) · SMS text (only when the rule includes SMS; counter "{n}/320 • {parts} SMS parts") · Push text (≤ 178) · Button label (when the template has a call to action) · Variables row: pills n for each allowed variable (`{recipient.first_name}` …), click inserts at the cursor · Change note. Footer: Button `arrow-left` "Cancel" → `/communications`; Button "Save draft"; Button primary `check` "Publish template".
- Right stack: Panel h2 "Template preview" (same component as S17, rendered from the draft); Panel h2 "Sample values" KeyValues (variable → sample): `recipient.first_name` Leo · `job.number` SL-1048 · `issue.title` One battery serial is missing · `issue.summary` five of six battery serials · `issue.item` module 06; Alert b `info` **No personal site data** "Customer names, site addresses and signing links cannot be added to staff notifications."

**Inputs:** Title text required ≤ 120; Body required ≤ 1,000; SMS text ≤ 320; Push text ≤ 178; Button label ≤ 24; Change note required to publish (≤ 500). Unknown variable → "Unknown variable {name}"; variable not allowed for this trigger → "{name} is not allowed in this template". `{signing.link}` is allowed only in customer signature templates; it is rendered into the outgoing message and never stored in logs.

**Actions:** edits refresh the preview (debounced 500 ms) via `POST /communications/templates/:key/preview { draft }`; "Save draft" → `PUT /communications/templates/:key/draft { …, version }`; "Publish template" → `POST /communications/templates/:key/publish { changeNote }` → new published version; messages already queued keep their version. audit: `communications.template_saved`, `communications.template_published`.

**States:** published version shown read-only until "Save draft" creates a draft; 409 stale draft; preview error shows Alert r with the variable problem.

---

### S18 — Activity log   (`/activity`)

- **Sources:** `HTML/S18.html`; `JPEG/S18_Activity_log.jpg`; UI folder `UI/10-Audit-Log.jpg` — see UI-10 for differences.
- **Purpose / users:** Immutable history of administrative changes and redacted provider/system events (BRD p5 Support and audit). View and export: `platform.audit.read`.

**Layout**
1. PageHeading — h1 "Activity log"; p "Administrative changes and redacted provider events for 17 December." (date phrase follows the period: "for 17 December" for one day, "for 01 – 17 Dec 2026" for a range); right Button primary `settings` "Delivery settings".
2. Toolbar: search slot placeholder "Search actor or reference"; chips "All modules", "All outcomes", "Today".
3. Panel h2 "Event history" + Button `download` "Export CSV". Table **Time (AEDT) | Actor | Action | Reference | Result**.
4. Alert y `clock-3` **Delivery failed • MSG-921** "Confirm the recipient channel before retrying the SMS. No signature link appears in this log." (addition: link "Open message" → `/notifications?tab=messages&ref=MSG-921`).

**Data shown** (`GET /audit-events`)
- Time = `occurred_at` "14:12" for a single-day period, "17 Dec • 14:12" otherwise; header abbreviation follows the platform time zone.
- Actor = `actor_display`: platform user name ("Ava Cooper", "Rory Bell"), system actor label ("Payment service", "Delivery service", "Support team", "Catalogue service"), or company user name with small company name for tenant-originated security events.
- Action = `action_label` ("Verified webhook", "Revised battery template", "SMS reminder", "Approved credit request", "Imported catalogue", "Expired temporary access").
- Reference = `reference_display` ("TX-3519", "PVB v5", "MSG-921", "CS-1799", "EQ-103", "SUP-076"); rendered as a teal link (`td a`) when the user may open the target: TX → `/transactions/:id` · checklist version → `/checklist-templates/:templateId` · MSG → `/notifications?tab=messages&ref=…` · credit adjustment → `/ledger/adjustments/:id` · EQ batch → `/catalogue/import/:importId/confirm` · SUP → `/support-access/:id` · company → `/companies/:id` · plan version → `/plans/:planId/fee`.
- Result pill = `result`: Processed / Published / Approved / Saved / Sent → g `circle-check`; Draft / Pending → y `clock-3`; Failed / Rejected / Denied → r `alert-circle`; Closed / Revoked / Expired → n `minus`.
- Delivery alert: one per unresolved failed `notification_message` in the period (max 2, then small link "+{n} more failed deliveries" → `/notifications?tab=messages&status=failed`); the channel word follows the message ("SMS", "email", "push notification").

**Inputs**
- Search: actor, reference or action text (case-insensitive).
- All modules: Companies · Users & access · Plans & pricing · STC rules · Equipment · Task library · Checklist templates · Usage ledger · Payments · Email & SMS · Notifications · Support access · Integrations · Settings · Sign-in & security · Reports & exports.
- All outcomes: Processed · Published · Approved · Saved · Sent · Draft · Pending · Failed · Rejected · Denied · Closed · Revoked · Expired.
- Period (default "Today"): Today · Yesterday · Last 7 days · This month · Custom range…
- URL-only filters: `ref` (exact reference; used by the submit → activity pattern), `module`, `correlationId`.

**Actions**
- Row click / Enter → `/activity/:eventId` (S18-A). Reference links open their target and do not trigger the row.
- "Export CSV" → `GET /audit-events/export.csv?{filters}` (columns occurred_at_local, occurred_at_utc, actor, actor_type, module, action, reference, company_code, result, reason, source, correlation_id, changes_json with non-secret before/after); max 100,000 rows. audit: `audit.exported`.
- "Delivery settings" → `/communications` (S17).

**States:** loading skeleton; empty "No activity matches these filters." + "Clear filters"; error alert with retry reference.

**Business rules**
- Append-only: no edit or delete in UI or API; the application DB role has INSERT/SELECT only on `audit_event`; each row stores `prev_hash` + `hash` for tamper evidence.
- Log before and after values for non-secret changes, actor, reason, time and correlation ID; secrets show "[changed]" (BRD p5).
- Provider payloads are redacted; recipient addresses masked; signing links and tokens never logged (BRD p13, S18 alert copy).
- Scope: every platform-session action (writes, exports, sign-ins, failed sign-ins, step-up), system and provider events (webhooks, deliveries, imports, expiries, reconciliation), and tenant events that concern the platform (support grant decisions, company activation). Tenant job and evidence history stays in the company activity log (C30), not here (BRD p4).

---

### S18-A — Activity event   (`/activity/:eventId`)

*New page in v3 style.*

- **Sources:** none drawn; covers BRD p5 audit detail and the UI-folder "Source" column. Reuses the S24 Previous/New table and KeyValue panels.
- **Users:** `platform.audit.read`; retry button needs `platform.communications.manage`.

**Layout** — PageHeading h1 "Activity event"; p "{14:12 AEDT, 17 Dec 2026} / {actor} / {action}"; right Button `arrow-left` "Back to activity" → `/activity` (filters restored). Grid `1.55fr 1fr`:
- Left Panel h2 "Changes": table **Field | Previous | New** from `before`/`after`; secret fields show "Changed (hidden)"; no changes → p "No field changes were recorded for this event."
- Right Panel h2 "Event details": KeyValues Time ("17 Dec 2026 at 14:12 AEDT") · UTC ("17 Dec 2026, 03:12 UTC") · Actor · Actor type (Platform user / Company user / System service / Payment provider) · Module · Action · Reference (link) · Company (when set) · Result (pill) · Reason · Source (Super Admin web / Company Admin web / Field app / Signing page / API / Background worker / Provider webhook) · Correlation ID (monospace, copy icon) · Request ID · IP address (platform-user events only).
- Provider events add Panel h2 "Provider event (redacted)": Provider event "9832" · Type "payment.succeeded" · Amount "A$87.60" · Currency "AUD" · Merchant "demo_au_018" · Signature "Verified" · Matched transaction "TX-3519" (link) · Processing "Processed".
- Failed deliveries add Alert y **Delivery failed • MSG-921** "Confirm the recipient channel before retrying the SMS. No signature link appears in this log." + checkbox "I have confirmed the recipient channel with the company" + Button primary `rotate-cw` "Retry delivery" (disabled until checked) → `POST /notification-messages/:messageId/retry { channelConfirmed: true }`; toast "Retry queued • MSG-921". audit: `notifications.retry_requested`.
- Link button `list` "View related events" → `/activity?correlationId={id}`.

**States:** 404 "This event does not exist or is outside your access."

---

### S19 — Platform reports   (`/reports`)

- **Sources:** `HTML/S19.html`; `JPEG/S19_Platform_reports.jpg`; UI folder `UI/09-Reports.jpg` (see UI-09).
- **Purpose / users:** Paid volume, net receipts, failures and adjustments by period, company and rate version (BRD p5 "What the reports count", p12 Reports). View and export: `platform.reports.read`.

**Layout**
1. PageHeading — h1 "Platform reports"; p "Review paid volume, net receipts and adjustments by rate version."; right `.action`: `span.btn` `calendar-days` "01 – 17 Dec 2026" (date range control) · (addition) Button `list-filter` "Filters" · Button `download` "Export CSV".
2. KPI row (4):
   | Label | Mark | Big | Small |
   |---|---|---|---|
   | Active companies | g `building-2` | 48 | Across 5 regions |
   | Paid STCs | b `ticket-check` | 82,640 | Includes PV and battery |
   | Net receipts | y `wallet` | A$32,416 | After A$640 in refunds |
   | Failed payments | r `alert-circle` | 6 | 2 need investigation |
3. Grid `1.55fr 1fr`: Panel h2 "Paid STCs" + pill n `calendar-days` "01 – 17 Dec"; p "Daily service units across all companies"; area chart. Panel dark, eyebrow "Revenue reconciliation": KeyValues Captured "A$33,056.00" · Refunds "−A$640.00" · Net receipts "A$32,416.00" · Failed checkouts "6" · Open discrepancies "2"; Button `.sun` `arrow-right` "Review payments".
4. Panel h2 "Company breakdown": table **Company | Plan | Valid until | Paid STCs | Service fees | Status**; Company cell = bold trading name + small "{State} • {code}" ("Victoria • AU-042"); rows clickable (`data-go="S04"`).
5. Addition (BRD p5 "Group paid usage by rate version"): Panel h2 "Paid usage by rate version": table **Rate version | Rate | Paid STCs | Captured | Refunds | Net receipts** (e.g. "Growth • v3 | A$0.40 | 3,240 | A$1,296.00 | A$0.00 | A$1,296.00").

**Data shown** (`GET /reports/summary`, `/reports/paid-units/daily`, `/reports/companies`, `/reports/rate-versions`, all with `from`, `to`, `basis`, `companyId?`, `planId?`, `jobType?`)
- Active companies = companies with lifecycle status `active` at range end (Expiring included); small "Across {distinct company.state} regions".
- Paid STCs = Σ billable units of billing events settled in range; small "Includes PV and battery" (all job types) / "PV only" / "PV + battery only".
- Net receipts = captured − refunds (cash basis); small "After A${refunds, whole dollars} in refunds".
- Failed payments = payment attempts with status `failed` in range; small "{n} need investigation" (failed attempts linked to an open `reconciliation_item`).
- Chart = `[{ date, units }]` per day in the platform time zone. Y axis: dashed gridlines (`#d8e3e4`, dash 4 4) at 0 and four equal steps to a rounded maximum, labels "0k", "2k", "4k", "6k", "8k"; x labels every fourth day ("01 Dec", "05 Dec", "09 Dec", "13 Dec", "17 Dec"); area gradient `#42baa2` 36 % → 1.5 %; line `#00796a` 3.3 px round joins; final point circle r 6 with 2 px white stroke. Ranges over 62 days aggregate weekly, over one year monthly. Hover tooltip "05 Dec 2026 • 2,264 STCs"; screen-reader table alternative. Pill repeats the range ("01 – 17 Dec").
- Captured = Σ captured payment amounts (export charges + credit purchases) by capture date · Refunds = Σ confirmed refunds by refund date (shown negative) · Net receipts · Failed checkouts (= KPI) · Open discrepancies = open `reconciliation_item` count (not range-bound). When a tax policy is configured (BRD p11, open), add "Tax collected" between Refunds and Net receipts.
- Company breakdown per company: current plan name; subscription `valid_until` ("31 Dec 2026"); paid STCs in range; service fees = captured − refunds in range; status pill Active g `circle-check` · Expiring y `clock-3` · Suspended r `alert-circle` · Invited b `circle-dot` · Expired n `minus` · Archived n `minus`. Default sort company code descending (as drawn); sortable headers; 10 rows per page.
- Rate versions: grouped by the plan version snapshotted in each quote.

**Inputs**
- Date range popover: presets This month (default; 1st → today) · Last month · Last 7 days · Last 30 days · This financial year · Custom (DD/MM/YYYY – DD/MM/YYYY, max 3 years). Radio "Basis": "Transaction date (cash)" (default) · "Installation date (operational)". With the operational basis, unit figures (Paid STCs KPI, chart, unit columns) use job installation dates; money stays on the cash basis and its small text gains " • cash basis" (BRD p5).
- Filters popover: Company (searchable) · Plan (Starter, Growth, Scale, Trial) · Job type (PV, PV + battery). Active filters show as the button label count "Filters (2)".

**Actions**
- "Export CSV" → menu: Company breakdown · Daily paid STCs · Rate versions · Reconciliation summary → `GET /reports/export.csv?section={…}&{filters}`. audit: `reports.exported`.
- "Review payments" → `/ledger` (prototype `#S14`).
- Company row → `/companies/:companyId` (S04). Rate version row → `/plans/:planId/fee` (S06) for that version.

**States:** loading per panel; empty range: chart replaced by p "No paid units in this period."; KPI and table errors are independent (Alert r per panel with retry).

**Business rules:** exclude pending and failed attempts; net = captured − refunds; tax shown separately once agreed; cash reports by transaction date, operational reports by installation date; certificate estimates never counted as paid usage (BRD p5). Duplicate charges surface as reconciliation items and are tracked separately (BRD p2 Pilot measures, p12 daily reconciliation).

---

### S20 — Support access   (`/support-access`)

- **Sources:** `HTML/S20.html`; `JPEG/S20_Support_access.jpg`. Company counterpart: C51 / C29 (other group).
- **Purpose / users:** Request time-limited, company-approved access to one tenant record for a support case, and see request history (BRD p4 boundary, p5 Support and audit, p14 support grants). Request: `platform.support.request`. Use an approved grant: `platform.support.access`.

**Layout**
1. PageHeading — h1 "Support access"; p "Tenant evidence remains private unless the company grants temporary access."
2. Grid `1.5fr 1fr`:
   - Left Panel h2 "Request access": grid 2 — Company (select) · Ticket · Scope (select) · Duration (select); full width — Reason; Button primary `shield-check` "Request company approval".
   - Right Panel h2 "Access limits": KeyValues Approver "Company Admin" · Current access "None" · File download "Disabled" · All actions "Logged" · Auto-revoke "On expiry".
3. Panel h2 "Recent requests": table **Request | Company | Scope | Duration | Status**.

**Data shown**
- Access limits ← `GET /companies/:companyId/support-access/summary` for the selected company (before a company is chosen, Current access shows "—"): Approver = company roles holding `support.approve` ("Company Admin"); Current access = "None" / "Pending • SUP-081" / "Active until 14:42 AEDT"; File download = "Disabled" (fixed policy); All actions = "Logged"; Auto-revoke = "On expiry".
- Recent requests ← `GET /support-access/requests?pageSize=10`: `reference`, company trading name, scope short label (Upload event · Delivery log · Invoice check · Job record · User access), "{duration} min", status pill Pending y `clock-3` · Active g `circle-check` · Expired n `minus` · Revoked n `minus` · Declined r `alert-circle` · Withdrawn n `minus` · Not answered n `minus` (lapsed).

**Inputs**
| Field | Type | Required | Validation / options |
|---|---|---|---|
| Company | searchable select | yes | active or suspended companies (archived excluded) |
| Ticket | text | yes | support ticket reference, becomes the request reference; `^[A-Z]{2,5}-\d{1,8}$` ("SUP-081"); unique |
| Scope | select | yes | One upload event · Delivery log · Invoice check · Job record (read-only) · User access check |
| Job reference (addition, conditional) | text | yes for "One upload event" and "Job record" | job number in that company ("SL-1048"); server answers only valid/invalid |
| Upload reference (addition, conditional) | text | optional, "One upload event" only | asset/upload ID quoted in the ticket; blank = the job's latest failed upload event |
| Duration | select | yes | 15 minutes · 20 minutes · 30 minutes · 45 minutes · 60 minutes (capped by `platform_settings.support_access_max_minutes`, default 60) |
| Reason | text | yes | 10–500 chars ("Investigate a stalled upload for SL-1048"); shown to the company approver |

**Actions**
- "Request company approval" → `POST /support-access/requests { companyId, ticketRef, scopeType, jobRef?, uploadRef?, durationMinutes, reason }` → 201 status `pending`. Notifies company users holding `support.approve` (C29 item "Support access request • SUP-081" + email). audit: `support.requested`. Navigate `/activity?ref=SUP-081` (prototype `#S18`), toast "Approval requested from Bayline Solar".
- Recent request row click (addition) → `/support-access/:requestId` (S20-A).

**States:** duplicate pending/active request for the same company + scope + job → 409 `DUPLICATE_SUPPORT_REQUEST` "SUP-081 is already pending for this job."; invalid job → field error "No job with this number in Bayline Solar."; no history → "No support requests yet."; user without request permission → form hidden.

**Business rules**
- No routine access to tenant evidence; access exists only after the company grants it (BRD p4, T04).
- Record request, scope, tenant approval, expiry and every access; early revocation by either side; automatic revocation at expiry (BRD p5).
- Duration starts when the company grants access (`expires_at = granted_at + duration`). Pending requests lapse after 24 hours (assumption).
- Support grants never allow file download (C51 "Evidence download: Denied").
- Enforcement: each read checks an active grant for company, scope and object (`Actor.supportGrantId`), RLS as second layer, and writes `support_access_log` + `audit_event`.

---

### S20-A — Support request, platform view   (`/support-access/:requestId`)

*New page in v3 style, mirroring C51.*

- **Users:** view: `platform.support.request` or `platform.support.access`; open scoped view: the requester holding `platform.support.access`.

**Layout** — PageHeading h1 "Support request"; p "SUP-081 / Bayline Solar / Awaiting company approval" (status phrase: Awaiting company approval · Access active until 14:42 AEDT · Expired · Revoked · Declined · Withdrawn · Not answered). Grid 2:
- Left Panel h2 "Requested scope": KeyValues Requester · Reason · Job ("SL-1048") · Scope ("One upload event") · Evidence download ("Denied") · Duration ("30 minutes") · Requested ("17 Dec 2026 at 09:58 AEDT") · Decision ("Granted by Nina Patel at 14:12 AEDT" / "Declined by Nina Patel: {reason}"). Alert by status — pending y `clock-3` **Awaiting company approval** "Nothing in this company is visible until an administrator grants access."; active g `circle-check` **Temporary access active** "Access ends at 14:42 AEDT. All activity is recorded."; ended n `minus` **Access ended** "Expired at 14:42 AEDT" / "Revoked by …". Buttons: pending → `.danger` "Withdraw request"; active → primary `eye` "Open scoped view" + `.danger` "End access now".
- Right Panel h2 "Access log": table **Time | Actor | Action | Object | Result** (e.g. "14:15 | Ava Cooper | Viewed upload event | Asset 7f3c… | Allowed"; "14:16 | Ava Cooper | Download attempt | Original image | Denied").
- After "Open scoped view" (active only): Panel h2 "Scoped record" under the grid, showing only the scoped object. Upload event → KeyValues Job · Task ("BAT-03 Battery serials") · Attempt · Asset ID · Device reference · Queue state · Parts received ("4 of 6") · Checksum ("Mismatch") · Last error code · Device time · Server receipt time; no image, no download, no navigation beyond the scope. Delivery log → that company's redacted `notification_message` rows. Invoice check → invoice and payment KeyValues.

**Actions:** "Withdraw request" → `POST /support-access/requests/:id/withdraw`; "End access now" → `POST …/end { reason? }` (status `revoked`); "Open scoped view" → `GET …/resource` (403 `GRANT_NOT_ACTIVE` once expired). The alert countdown refreshes every minute; at expiry the scoped panel closes. audit: `support.withdrawn`, `support.ended`, `support.resource_viewed`.

---

### S21 — Platform settings   (`/settings`)

- **Sources:** `HTML/S21.html`; `JPEG/S21_Platform_settings.jpg`; UI folder `UI/13-Settings.jpg` (see UI-13).
- **Purpose / users:** Business defaults, localisation, administrator access policy, enabled job types and links to security controls. View: any platform user (read-only). Edit: `platform.settings.manage`.

**Layout**
1. PageHeading — h1 "Platform settings"; p "Control business defaults, localisation and administrator access."; right Button `log-out` "Sign out".
2. Grid `1.55fr 1fr`:
   - Left Panel h2 "Workspace defaults": grid 2 — Display name · Market (select) · Time zone (select) · Currency (select) · Default date format (select) · Language (select) · Session timeout (select) · Admin MFA (select); Alert b `info` **Restricted modules** "Battery-only, hot water, PRC and external trading remain disabled for the pilot."; Button primary `save` "Save defaults".
   - Right stack:
     - Panel h2 "Enabled job types": items mark g `sun` **Solar PV** small "Panels and inverter" pill g `circle-check` "Active"; mark g `battery` **PV + battery** small "Linked storage" pill g "Active".
     - Panel h2 "Security": items mark g `shield-check` **Support access** small "Time-limited grants" + `chevron-right`; mark g `history` **Admin audit** small "Change history" + `chevron-right`.
     - Addition (UI-folder Settings shows integration status): Panel h2 "Connections": item mark g `plug` (y when any service is not connected) **Integrations** small "{n} of 6 services connected" + `chevron-right`.

**Data shown** (`GET /settings`, `GET /job-types?enabled=true`, `GET /integrations` for the Connections count)
- `display_name` "Solara" · `market` "AU" → "Australia" · `timezone` "Australia/Melbourne" · `currency` "AUD" · `date_format` "DD/MM/YYYY" · `language` "en-AU" → "English (AU)" · `session_timeout_minutes` 30 → "30 minutes" · `admin_mfa` "required" → "Required".
- Job types: `job_type.label`, `description`, status pill (Active g; the pilot lists only enabled types). Restricted modules alert = fixed copy driven by `platform_settings.restricted_modules`.

**Inputs**
| Field | Type | Required | Options / validation |
|---|---|---|---|
| Display name | text | yes | 2–40 chars; product name used in emails, sign-in and PDF packs |
| Market | select | yes | Australia (only option) |
| Time zone | select | yes | Australia/Melbourne · Australia/Sydney · Australia/Brisbane · Australia/Adelaide · Australia/Darwin · Australia/Perth · Australia/Hobart (platform reporting zone) |
| Currency | select | yes | AUD (only option) |
| Default date format | select | yes | DD/MM/YYYY (default) · D MMM YYYY — day-first only (BRD p13); used in exports and PDFs |
| Language | select | yes | English (AU) (only option) |
| Session timeout | select | yes | 15 minutes · 30 minutes · 60 minutes (idle timeout for both web portals) |
| Admin MFA | select | yes | Required · Required — passkey or security key only (no "Off": BRD p13 "MFA for administrators") |

**Actions**
- "Save defaults" → `PUT /settings { …, version }` ([step-up] when Session timeout or Admin MFA changes). A time-zone change first shows confirm modal "Change the platform time zone? Daily reports and activity dates will be grouped by {zone} from now on." ("Cancel" / "Change time zone"). audit: `settings.updated`. Toast "Platform defaults saved", navigate `/dashboard` (prototype `#S02`).
- "Sign out" → `POST /api/v1/auth/sign-out` (server revokes the session) → `/sign-in` (S01).
- Job type item → `/tasks?jobType=PV` or `PVB` (S11 filtered; prototype `#S11`).
- Support access → `/support-access`; Admin audit → `/activity`; Integrations → `/integrations`.

**States:** read-only (no edit permission: controls disabled, Save hidden); validation errors; 409 stale.

**Business rules:** Australian English, day-first dates, AUD, local time with zone (BRD p13); battery-only, SWH, PRC and external trading stay disabled — no UI can enable them in the pilot (BRD p2); MFA policy changes apply to other admins at their next sign-in; timeout changes apply at the next token refresh.

---

### S22 — Add a company   (`/companies/new`)

- **Sources:** `HTML/S22.html`; `JPEG/S22_Add_a_company.jpg`. Reached from S02/S03 "Add company". UI folder `02-Companies.jpg` (other group) has no add form.
- **Purpose / users:** Onboard a new organisation and invite its primary administrator (BRD p5 Company lifecycle). Permission: `platform.companies.manage`.

**Layout**
1. PageHeading — h1 "Add a company"; p "Onboard a new organisation and invite its primary administrator."
2. Grid `1.65fr 1fr`:
   - Left Panel h2 "Company details": grid 2 — Legal name · Trading name · ABN · State (select) · Administrator · Work email · Subscription (select) · Company time zone (select) · Valid from (date) · Valid until (date). Footer `.between`: Button `arrow-left` "Cancel" · Button primary `arrow-right` "Create and invite".
   - Right stack: Panel h2 "Plan preview": KeyValues Plan "Growth" · Seat limit "25" · Billing "Per export" · Service fee "40¢ per STC" · Job types "PV and PVB"; Alert g `circle-check` **One-time invitation** "The new administrator sets a password and enrols in multi-factor authentication."

**Data shown** — Plan preview ← `GET /plans?status=active&effectiveOn={validFrom}` (plan version effective on Valid from, including a scheduled version that starts by then): `plan.name`; `plan_version.user_limit`; `billing_event` label (`first_approved_export` → "Per export"); fee "{pv}¢ per STC" when PV and battery rates match, otherwise "PV {a}¢ • Battery {b}¢ per STC"; job types `[PV]` → "PV", `[PV, PVB]` → "PV and PVB". Before a plan is chosen all values show "—".

**Inputs**
| Field | Type | Required | Validation / options |
|---|---|---|---|
| Legal name | text | yes | 2–160 chars |
| Trading name | text | yes | 2–80 chars |
| ABN | text | no ("where applicable", BRD p5) | 11 digits (spaces ignored); ATO check: subtract 1 from the first digit, multiply digits by 10,1,3,5,7,9,11,13,15,17,19, sum mod 89 = 0; on blur shown masked as drawn ("•• ••• ••• 042"), focus reveals "NN NNN NNN NNN"; unique among non-archived companies |
| State | select | yes | Victoria · New South Wales · Queensland · South Australia · Western Australia · Tasmania · Northern Territory · Australian Capital Territory |
| Administrator | text | yes | full name 2–120 chars |
| Work email | email | yes | valid, stored lower-case, must not belong to a platform user |
| Subscription | select | yes | active plans (Starter · Growth · Scale · Trial) |
| Company time zone | select | yes | defaults from State (VIC → Australia/Melbourne · NSW/ACT → Australia/Sydney · QLD → Australia/Brisbane · SA → Australia/Adelaide · WA → Australia/Perth · TAS → Australia/Hobart · NT → Australia/Darwin); editable |
| Valid from | date | yes | DD/MM/YYYY; at most 12 months ahead |
| Valid until | date | yes | ≥ Valid from ("Valid until must be on or after valid from."); defaults to Valid from + plan validity − 1 day (01/01/2026 → 31/12/2026 for 12 months) |

**Actions**
- "Cancel" → `/companies` (S03).
- "Create and invite" → `POST /companies { legalName, tradingName, abn?, state, timezone, admin: { fullName, email }, planId, validFrom, validUntil, confirmDuplicate? }` (Idempotency-Key) → 201 `{ id, code: "AU-043", status: "invited" }`. One transaction: company (status `invited`), subscription (plan version effective at Valid from), seeded company system roles, admin membership with role Company Admin (status `invited`), `credit_account` (0), single-use invitation (token hash, expires in 7 days), outbox email (`user_invitation`). audit: `companies.created`, `companies.invitation_sent`. Navigate `/companies/:companyId` (S04), toast "Bayline Solar created. Invitation sent to nina@example.test."
- Same ABN on another company → 409 `ABN_IN_USE`, field error "AU-042 Bayline Solar already uses this ABN." Similar name → 409 `POSSIBLE_DUPLICATE`: Alert y **Possible duplicate** "AU-042 Bayline Solar has a similar name." + Button "Create anyway" (resubmits with `confirmDuplicate: true`).

**States:** plan preview loading skeleton; invitation email failure after creation → company exists, warning toast "Company created, but the invitation could not be sent. Resend it from the company page."

**Business rules:** record legal and trading names, ABN where applicable, contact, initial admin, time zone, plan, start and end dates (BRD p5); one-time invitation, never a reusable password; activation requires password + MFA enrolment (BRD p4); status `invited` → `active` on activation; job creation stays blocked until Valid from (assumption); seat limit from the plan version enforced on invitations; company code `AU-###` assigned server-side and never reused.

---

### S23 — Suspend company   (`/companies/:companyId/suspend`)

- **Sources:** `HTML/S23.html`; `JPEG/S23_Suspend_company.jpg`. Reached from S04 "Suspend access".
- **Purpose / users:** Review impact, then put a company into restricted mode with a reason (BRD p5 Company lifecycle, Expiry and suspension; T12). Permission: `platform.companies.manage`.

**Layout**
1. PageHeading — h1 "Suspend company"; p "Review how this change affects {Bayline Solar}."
2. Grid 2:
   - Left Panel h2 "Access change": Alert r `alert-triangle` **18 active users** "New assignments and paid exports will be paused."; fields (1 column) Reason (select) · Internal note · Review on (date); footer Button `arrow-left` "Keep active" · Button primary `arrow-right` "Confirm suspension".
   - Right Panel h2 "Recovery plan": KeyValues Open jobs "12" · Unsynced devices "2" · Queued work "Preserve" · Recovery contact "Nina Patel" · Reactivation "Admin review".

**Data shown** (`GET /companies/:id/suspension-impact`): `activeUsers` (active memberships) → "{n} active users"; `openJobs` (jobs not exported, cancelled or archived); `unsyncedDevices` (field devices with unacknowledged queued items); Queued work = policy label "Preserve"; `recoveryContact.name` (company recovery contact, default primary admin); Reactivation = policy label "Admin review".

**Inputs**
| Field | Type | Required | Options / validation |
|---|---|---|---|
| Reason | select | yes | Subscription review · Payment overdue · Security incident · Company request · Compliance review · Contract ended · Other |
| Internal note | text | when Reason = Other | ≤ 500 chars; platform-internal, never sent to the company |
| Review on | date | no | DD/MM/YYYY, after today; creates an inbox reminder on that date |
| Sign out all company users now (addition) | checkbox | shown only for Security incident; default on | revokes all sessions and device tokens immediately (BRD p5 "Revoke compromised users immediately") |

**Actions**
- "Keep active" → `/companies/:companyId` (S04).
- "Confirm suspension" → `POST /companies/:id/suspend { reasonCode, internalNote?, reviewOn?, revokeSessions, version }` [step-up] → status `suspended`; `company_access_change` row with the impact snapshot; email to company admins (`company_suspended`, reason category only); reminder if Review on is set; audit: `companies.suspended`. Navigate `/companies` (S03), toast "Bayline Solar suspended. Queued field work will still sync."

**States:** already suspended → Alert n "Bayline Solar is already suspended (since 03 Dec 2026)."; Confirm hidden; "Keep active" reads "Back to company". Archived → 422 `COMPANY_ARCHIVED`. Impact loading skeletons.

**Business rules — restricted mode (BRD p5):** blocks new assignments and reassignments, checkout, credit purchases, new paid exports and new invitations; company users keep sign-in and read access; field devices keep syncing queued captures and may finish capture on jobs already In progress (protect pending uploads; avoid losing contemporaneous evidence); pending payments still reconcile; support grants unaffected; reactivation only by a Super Admin with a reason (from S04).

---

### S24 — Confirm import   (`/catalogue/import/:importId/confirm`)

- **Sources:** `HTML/S24.html`; `JPEG/S24_Confirm_import.jpg`. Follows S10 "Upload corrected CSV".
- **Purpose / users:** Final review of a validated equipment import, then publish it to all companies (BRD p6 Import/export, Revision, Source control; p14; T02). Permission: `platform.catalogue.manage`.

**Layout**
1. PageHeading — h1 "Confirm import"; p "The corrected file has passed validation." (first upload without corrections: "The file has passed validation.")
2. Grid `1.5fr 1fr`:
   - Left Panel h2 "Batch EQ-104": Alert g `circle-check` **104 rows checked** "84 new products, 16 revisions and 4 unchanged rows."; table **Product | Column | Previous | New** (BC-5 · usable_kwh · 5.5 · 5.0 / KP10 · Status · Pending · Active / AX-500 · Listing ID · — · DEMO-AX-500); footer Button `arrow-left` "Go back" · Button primary `arrow-right` "Publish batch".
   - Right Panel h2 "Publication": KeyValues Blocked rows "0" · Imported by "Ava Cooper" · Scope "All companies" · Prior jobs "Preserve snapshot".

**Data shown** — `GET /catalogue/imports/:importId` (`catalogue_import_batch`): reference, `row_count`, `new_count`, `revision_count`, `unchanged_count`, `blocked_count`, uploader name, scope label, prior-jobs policy label, status. Changes ← `GET /catalogue/imports/:importId/changes?page=` (`catalogue_import_change`): Product = model code; Column = CSV column name (`usable_kwh`) or field label (Status, Listing ID); Previous = value currently published in the catalogue, "—" when the product or field is new; New = value in this file. Revisions contribute one row per changed field (KP10 Status Pending → Active; BC-5 usable_kwh 5.5 → 5.0); new products contribute one row for their Listing ID (AX-500 — → DEMO-AX-500); unchanged rows contribute nothing. Sorted new-first, then by product; 20 per page ("Showing 1–20 of {n} changes").

**Actions**
- "Go back" → `/catalogue/import?importId=:importId` (S10 for this batch).
- "Publish batch" → `POST /catalogue/imports/:importId/publish { version }` (Idempotency-Key). One transaction: insert new products with version 1; insert a new `product_version` (version + 1) for each revision; skip unchanged rows; mark the batch `published` (publisher, time); keep source hash and change log. Existing jobs keep their equipment snapshots. audit: `catalogue.import_published`. Navigate `/catalogue` (S08), toast "EQ-104 published: 84 new products and 16 revisions."

**States**
- Validating: Alert b "Checking {n} rows…" + Progress; Publish disabled; poll every 2 s.
- Blocked rows > 0: Alert r **{n} rows blocked** "Resolve them before publishing." + link "Review rows" (S10); Publish disabled.
- Replay (same SHA-256 already published): Alert r **File already published** "This file was published as EQ-103 on 17 Dec 2026." Publish disabled (T02).
- Already published: Alert n "Published by Ava Cooper at 10:10 AEDT."; only "Back to catalogue".
- Catalogue changed since validation → 409 `IMPORT_STALE` "The catalogue changed after this file was checked. Validate it again." + Button "Validate again" (`POST /catalogue/imports/:id/revalidate`).

**Business rules:** candidate key category + manufacturer + model + variant, conflicts resolved by listing ID; retire rather than delete; commit once; keep source hash and change log; preserve spelling and leading zeros (text columns); an imported row is a catalogue entry — listing and date confirmed before it counts as eligible; source outages recorded as pending verification (BRD p6).

---

### S25 — Adjust company credits   (`/companies/:companyId/credits/adjust`)

*Alias route `/ledger/adjust` opens the same form with Company empty.*

- **Sources:** `HTML/S25.html`; `JPEG/S25_Adjust_company_credits.jpg`. Reached from S14 "Adjust credits" (and S16 credits-only alert).
- **Purpose / users:** Create a traceable credit correction that needs a second review (BRD p5 STC controls, p11). Permission: `platform.ledger.adjust`.

**Layout**
1. PageHeading — h1 "Adjust company credits"; p "Create a traceable correction. Certificate estimates remain unchanged."
2. Grid `1.55fr 1fr`:
   - Left Panel h2 "Adjustment request": grid 2 — Company (select) · Adjustment (select) · STC units · Reference; grid 1 — Reason · Second reviewer (select); footer Button `arrow-left` "Cancel" · Button primary `arrow-right` "Request approval".
   - Right Panel dark, eyebrow "Balance after approval": KeyValues Available "80 units" · Adjustment "+20 units" · New balance "100 units" · Status "Awaiting approval".

**Data shown** — Available ← `GET /companies/:companyId/credits` (`availableUnits`, excludes reserved). Adjustment = "+{units} units" / "−{units} units". New balance = available ± units, recalculated as the user types. Status = "Awaiting approval" (the state every request enters). Before a company is chosen, values show "—".

**Inputs**
| Field | Type | Required | Validation / options |
|---|---|---|---|
| Company | searchable select | yes | non-archived companies; prefilled from the route; changing it replaces the route company |
| Adjustment | select | yes | Add credit · Remove credit |
| STC units | integer | yes | 1–100,000; Remove credit ≤ available ("Cannot remove more than 80 available units.") |
| Reference | text | yes | external case reference `^[A-Z]{2,5}-\d{1,8}$` ("CS-1834"); unique among adjustments |
| Reason | text | yes | 10–500 chars ("Duplicate reservation released after reconciliation") |
| Second reviewer | select | yes | active platform users holding `platform.ledger.approve`, excluding the current user ("Rory Bell") |

**Actions**
- "Cancel" → `/ledger` (S14).
- "Request approval" → `POST /companies/:companyId/credit-adjustments { direction, units, reference, reason, secondReviewerId }` (Idempotency-Key) → 201 `{ id, status: "awaiting_approval" }`; inbox item + email to the reviewer; audit: `ledger.adjustment_requested`. Navigate `/activity?ref=CS-1834` (prototype `#S18`), toast "Adjustment sent to Rory Bell for approval". The balance changes only when approved (S14-A).

**States:** no eligible reviewer → Alert r **No second reviewer available** "Another Super Admin with approval rights must review adjustments." and submit disabled; another pending adjustment for the company → Alert y "CS-1830 is still awaiting approval for this company." (submission still allowed).

**Business rules:** reason and approval required (BRD p5); second review (BRD p11); never changes evidence or certificate estimates (BRD p11); no negative balance at approval (BRD p12); credits are platform service units only and carry no certificate ownership (C46 copy).

---

## UI-folder screens

### UI-08 — Checklist templates   (`/checklist-templates`)

*New page in v3 style.*

- **Sources:** `UI/08-Checklist-Templates.jpg` — title "Checklist Templates", subtitle "Manage and review workspace records.", info banner "Sample records for UI demonstration. Production management requires a backend." (not built), table TEMPLATE | ITEMS | STATUS with rows "PV · 8 · Draft" and "PVB · 10 · Draft". v3 relatives: "Checklist templates" panel in `HTML/S11.html`, S12 (task definition), S13 (preview and "Publish version 5") — owned by group super-admin-1.
- **Differences from the UI folder:** v3 styling; v3 template names ("PV installation", "Solar and storage") with job type; Items = number of task definitions in the version (derived — the Task matrix gives 21 PV and 25 PV + battery tasks, not the demo 8 and 10); adds Version, Stages, Effective from, Last change; full status set.
- **Purpose / users:** Register of versioned global checklists: create drafts, route for approval, schedule publication, archive and compare (BRD p6 Template publication; T01). View: `platform.templates.manage` or `platform.templates.publish`. Create/submit drafts: `platform.templates.manage`. Approve/publish/archive: `platform.templates.publish`, approver ≠ author.

**Layout**
1. PageHeading — h1 "Checklist templates"; p "Versioned checklists published to every company. Jobs keep the version they started with."; right Button primary `plus` "New draft version".
2. Tabs (S08 pattern with counts): "All versions 4" · "Published 2" · "Drafts 1" · "Archived 1" (Drafts includes In review; Scheduled appears under All and Published).
3. Panel h2 "Template versions" + link button `eye` "Preview checklist" (newest draft). Table **Template | Items | Stages | Version | Effective from | Last change | Status**; Template cell = bold name + small job type ("PV" / "PV + battery"). Rows clickable.
4. Alert b `info` **Version control** "Publication affects new jobs only. Existing evidence stays on its original checklist." (S12 copy).

**Data shown** (`GET /checklist-templates?status=`): `checklist_template.name`, job type label, `items_count`, `stages_count`, "v{version_no}", `effective_from` ("01 Jan 2027", "—" for unscheduled drafts), `updated_at` date, status pill Draft y `clock-3` · In review b `circle-dot` · Scheduled b `calendar-clock` · Published g `circle-check` · Archived n `minus`.

**Actions**
- "New draft version" → modal "New draft version": Template (select; templates of enabled job types), Start from (select version; default current published), Change note (text, required, ≤ 500); buttons "Cancel" / "Create draft" → `POST /checklist-templates/:templateId/versions { fromVersionId, changeNote }` → navigate `/checklist-templates/:templateId?version={newVersionId}`. A second open draft → 409 `DRAFT_EXISTS` "Solar and storage already has draft v5." + link "Open draft". audit: `templates.draft_created`.
- Row click → `/checklist-templates/:templateId?version=:versionId` (UI-08-A).
- "Preview checklist" → `/tasks/:templateId/preview` for the newest draft (S13; here `:templateId` is the template version ID — see open questions).
- Tab click filters by status (`?status=`).

**States:** loading; empty "No checklist versions yet."; error alert.

### UI-08-A — Checklist template versions   (`/checklist-templates/:templateId`)

**Layout** — PageHeading h1 "{template name}" ("Solar and storage"); p "{job type} / Published v4 / Shared across all companies"; right Button primary `plus` "New draft version" (hidden while a draft exists). Grid `1.55fr 1fr`:
- Left Panel h2 "Versions": table **Version | Status | Effective from | Items | Author | Approver | Change note | (actions)**; selected row uses `tr.picked`; action links "Preview" → `/tasks/:versionId/preview` (S13) and "Tasks" → `/tasks?version=:versionId` (S11/S12).
- Right stack:
  - Panel h2 "Publication" (selected version): KeyValues Scope "All companies" · Effective from "01 Jan 2027" · Open jobs "Unchanged" · Jobs on this version "{n}" · Dependencies "Passed" / "{n} problems" · Author · Approver ("—" until approved).
  - Draft, author view: fields Change note (text, required) · Approver (select of `platform.templates.publish` holders ≠ author); Button primary "Submit for approval" → `POST …/versions/:versionId/submit { changeNote, approverId }` (status `in_review`; approver notified).
  - In review, approver view: field Effective from (date after today; must not overlap another scheduled version); Buttons `.danger` "Return to draft" (reason required → `POST …/return { reason }`) + primary `check` "Approve and publish" [step-up] → `POST …/publish { effectiveFrom }` (status `scheduled`; a worker flips it to `published` at 00:00 platform time on that date and archives the previous published version).
  - Superseded published or scheduled versions: Button "Archive version" → `POST …/archive` (never deletes; existing jobs keep referencing it).
  - Link button `git-compare` "Compare with v{n}" → Panel h2 "Changes from v{n}" under the grid: table **Task code | Change | Field | Previous | New** (Change = Added / Removed / Changed) from `GET …/versions/:versionId/diff?against=:otherVersionId`.
  - Validation failed: Alert r **Checklist has problems** "{n} task definitions have cycles or impossible counts." + link "Open task library".
- audit: `templates.submitted`, `templates.returned`, `templates.published`, `templates.archived`.

**Business rules:** preview PV and PVB with realistic quantities, publish one effective version for all companies, record author, approver and change note; existing jobs keep their version unless a reviewed migration records the difference (BRD p6); reject cycles and impossible counts (BRD p6); company attempts to author return 403 (BRD p4 control test, T01); approver ≠ author (403 `SELF_APPROVAL_NOT_ALLOWED`). S13's "Publish version 5" must call the same publish endpoint and rule.

### UI-09 — Reports   (`/reports`)

*Maps to S19; no separate page.*

- **Source:** `UI/09-Reports.jpg` — title "Reports", subtitle "Illustrative platform reporting.", Panel "Sample usage report", table METRIC | VALUE: "Paid certificates · 1,250", "Gross fees · A$500", "Refunds · Not configured".
- **Mapping:** build S19 only; nav label "Reports" in both. Paid certificates → Paid STCs (KPI and company table); Gross fees → Revenue reconciliation "Captured"; Refunds → "Refunds" (always shown, "A$0.00" when none — never "Not configured"). The UI-folder subtitle and metric/value table are not built.

### UI-10 — Audit Log   (`/activity`)

*Maps to S18 and S18-A; no separate page.*

- **Source:** `UI/10-Audit-Log.jpg` — title "Audit Log", subtitle "Manage and review workspace records.", table EVENT | ACTOR | SOURCE with row "Demo workspace opened · Demo Admin · Sample event".
- **Mapping:** S18 Activity log (nav "Activity", page title "Activity log"). EVENT → Action; ACTOR → Actor; SOURCE → `audit_event.source`, shown on S18-A ("Source" row) and exported in CSV; not an S18 column (v3 columns win). Platform sign-ins (the UI-folder "workspace opened") are logged under module "Sign-in & security".

### UI-11 — Notifications   (`/notifications`)

*New page in v3 style.*

- **Source:** `UI/11-Notifications.jpg` — title "Notifications", subtitle "Manage and review workspace records.", table SUBJECT | STATUS with rows "Evidence review required · Pending" and "Missing serial record · Pending". v3 pattern: C29 (tabs + item list) and S18 tables.
- **Mapping:** the UI-folder rows are outbound message subjects with delivery status → "Message log" tab (Subject and Status columns kept). The page also hosts the Super Admin's inbox (target of the header bell).
- **Users:** inbox — any platform user (own items); Message log — `platform.communications.manage` or `platform.audit.read`; Retry — `platform.communications.manage`.

**Layout**
1. PageHeading — h1 "Notifications"; p "Platform alerts, approvals and message delivery."; right Button `check-check` "Mark all as read" · Button `settings-2` "Delivery settings" → `/communications`.
2. Tabs: "All activity" · "Approvals" · "Payments" · "Support" · "Delivery" · "Message log" (unread counts appended, e.g. "Approvals 2").
3. Inbox tabs: Panel h2 "Today" and Panel h2 "Earlier" (button "Load more"). `.item` rows: unread `.dot` + mark (colour by severity) with category icon, bold title, small "{reference or company} • {HH:mm AEDT}" ("16 Dec • 14:12" for earlier days), right pill. Item catalogue (title — small — target — pill):
   - Approvals: "Credit adjustment awaiting your review • CS-1834" — "Bayline Solar • +20 units" — `/ledger/adjustments/:id` — y `clock-3` "Review" · "Refund awaiting approval • CS-1942" — "TX-3519 • A$8.00" — `/transactions/:id` — y "Review" · "Checklist version awaiting approval • Solar and storage v5" — `/checklist-templates/:id` — y "Review" · "Fee version needs review • Growth v4" — `/plans/:planId/fee` — y "Review" · "STC rule needs second verification • Battery v4" — `/stc-rules` — y "Review".
   - Payments: "Unmatched payment events" — "2 events • Sandbox" — `/transactions?status=unmatched` — r `alert-circle` "Flagged" · "Payment needs investigation • TX-3516" — `/transactions/:id` — r "Flagged" · "Daily reconciliation found a difference" — `/reports` — r "Flagged" · "Refund confirmed • TX-3520" — `/transactions/:id` — b `circle-dot` "Refunded".
   - Support: "Support access granted • SUP-081" — "Bayline Solar • until 14:42 AEDT" — `/support-access/:id` — g `circle-check` "Active" · "Support access declined • SUP-082" — r "Declined" · "Support access expired • SUP-076" — n `minus` "Closed".
   - Delivery: "Delivery failed • MSG-921" — "SMS reminder • Grove Energy" — `/notifications?tab=messages&ref=MSG-921` — r "Failed" · "Service outage • Maps / geocoding" — `/integrations/maps` — r "Outage".
   - All activity also includes companies and catalogue: "Subscription expiring • Coastal Grid" — "AU-040 • 21 Dec 2026" — `/companies/:id` — y "4 days" · "Company activated • {name}" — g "Active" · "Suspension review due • Cedar Electric" — y "Review" · "Model request • {manufacturer} {model}" — "{company}" — `/catalogue?request=:id` — b "New" · "Import ready to publish • EQ-104" — "104 rows • 0 blocked" — `/catalogue/import/:id/confirm` — b "Ready" · "Listing expiring • AX-460" — "20 Jan 2027" — `/catalogue/:productId` — y "Expiring".
4. Message log tab: toolbar search "Search message, subject or company"; chips "All statuses" (Pending · Sending · Sent · Delivered · Retry · Failed · Cancelled), "All channels" (Email · SMS · Push), "All companies", "Today" (period). Panel h2 "Messages" + Button `download` "Export CSV". Table **Message | Subject | Company | Channel | Recipient | Attempts | Status**: Message = bold "MSG-921" + small "17 Dec • 12:36"; Subject = redacted rendered subject ("Evidence review required", "Missing serial record", "One battery serial is missing"); Recipient masked ("+61 4•• ••• 821", "l•••@example.test"); Status pill Pending y `clock-3` · Sending b `circle-dot` · Sent / Delivered g `circle-check` · Retry y `clock-3` · Failed r `alert-circle` · Cancelled n `minus`; Failed rows add a teal link "Retry" after the pill.

**Actions**
- Inbox item → `POST /notifications/:id/read`, then navigate to its target. "Mark all as read" → `POST /notifications/read-all`.
- Message row → `/activity/:eventId` of its latest delivery event.
- "Retry" → modal "Retry {SMS} • MSG-921": text "Confirm the recipient channel before retrying the SMS. No signature link appears in this log."; checkbox "I have confirmed the recipient channel with the company" (required); buttons "Cancel" / "Retry delivery" → `POST /notification-messages/:id/retry { channelConfirmed: true }`. A signature-request message whose token has expired or been used → 422 `SIGNING_LINK_EXPIRED` "This signing link is no longer valid. The company must send a new request." audit: `notifications.retry_requested`.
- "Export CSV" (message log) → `GET /notification-messages/export.csv?{filters}` (redacted columns only).

**States:** inbox empty → mark g `check-check` + "You're all caught up." small "New approvals and alerts appear here."; message log empty → "No messages match these filters."; loading; error.

**Business rules:** inbox items are addressed to one user or to holders of a permission; approval items go only to the named approver; deduplicated by `dedupe_key`; read state per user. Message log is redacted (BRD p5 "show redacted logs and retry failed notifications safely", p13). Automatic retries: max 5 attempts with back-off 1, 5, 15, 60, 240 minutes; manual retries are idempotent per message ID and never duplicate a delivered message.

### UI-12 — Integrations   (`/integrations`)

*New page in v3 style.*

- **Source:** `UI/12-Integrations.jpg` — title "Integrations", subtitle "Workspace preferences and integration readiness."; Panel "Configuration" (Workspace name "Demo Solar", Timezone "Australia/Melbourne", Currency "AUD", Button "Save preferences"); "Integration status" rows Maps / geocoding · Email & SMS · Payment gateway · Private file storage · Approved equipment data, each pill "Not connected".
- **Differences:** the Configuration block duplicates S21 (Display name, Time zone, Currency) and is not repeated; statuses are derived from real configuration and health checks; adds Push notifications (BRD p13 lists push); v3 item list style.
- **Purpose / users:** One place to see readiness and health of external services and open their settings (BRD p13 Integration boundaries). View: `platform.integrations.manage`, `platform.payments.read` or `platform.communications.manage`; editing happens on each service page.

**Layout**
1. PageHeading — h1 "Integrations"; p "Connect the services the platform depends on and check their health."
2. Conditional alert: y `clock-3` **{n} services not connected** + consequence copy (e.g. "Address search falls back to manual pin confirmation until maps and geocoding are connected.") or r `alert-circle` **{service} outage** "Since 13:40 AEDT. Checks retry automatically."
3. Panel h2 "Integration status": `.item` rows (S21 item pattern) mark + icon, bold name, small description, pill, `chevron-right`:
   | Service | Icon | Description | Target |
   |---|---|---|---|
   | Maps / geocoding | `map-pin` | Address search, site pins and satellite view | `/integrations/maps` |
   | Email & SMS | `send` | Sender identity, templates and delivery | `/communications` |
   | Push notifications | `bell-ring` | Field app alerts on iOS and Android | `/integrations/push` |
   | Payment gateway | `credit-card` | Hosted checkout and payment webhooks | `/payments/settings` |
   | Private file storage | `hard-drive` | Original evidence, previews and documents | `/integrations/file-storage` |
   | Approved equipment data | `boxes` | Product listing source for the catalogue | `/integrations/equipment-data` |
   Pills: Not connected n `minus` · Sandbox b `circle-dot` · Connected g `circle-check` · Degraded y `clock-3` · Outage r `alert-circle`.
4. Panel h2 "Recent service events" + link button `history` "All activity" → `/activity?module=integrations`: table **Time (AEDT) | Service | Event | Result** (e.g. "14:12 · Payment gateway · Connection test · Processed").

**Data:** `GET /integrations` → `[{ key, name, status, environment, lastCheckAt, lastError }]`; events from `GET /audit-events?module=integrations&pageSize=5`.

**Business rules:** a worker checks configured services every 5 minutes; 3 consecutive failures = Outage; error rate > 5 % over 15 minutes = Degraded; show outages and retry options (BRD p13); manual site-pin confirmation stays available when address lookup fails (BRD p13); an equipment-data source outage marks affected rows "Pending verification" (BRD p6).

### UI-12-A — Integration detail   (`/integrations/:integrationKey`)

*New page in v3 style, reusing the S15 layout.*

- Keys: `maps`, `push`, `file-storage`, `equipment-data` (`email-sms` and `payments` redirect to `/communications` and `/payments/settings`). Edit: `platform.integrations.manage`.
- **Layout:** PageHeading h1 "{service name}"; p "{description}". Grid `1.55fr 1fr`: Left Panel h2 "Connection" with the fields below; footer Button "Test connection" · Button primary `save` "Save settings" ([step-up] when a secret changes). Right stack: Panel h2 "Connection health" KeyValues Status (pill) · Environment · Last check ("14:12 AEDT") · Last error (redacted, "—"); status alert. Panel h2 "Service events": table **Time | Event | Result**.
- **Fields by key**
  - Maps / geocoding: Provider (select of adapters) · Environment (Sandbox / Live) · API key (secret) · Address country "Australia" (fixed) · Map layers checkboxes Map + Satellite · Manual pin confirmation "Always available" (read-only). Test geocodes and reverse-geocodes a fixed sample address.
  - Push notifications: Provider (select) · Android credentials (secret JSON upload) · iOS key (secret .p8 upload) · Key ID · Team ID · App bundle ID. Test sends a push to the admin's registered device.
  - Private file storage: Provider "Amazon S3" (fixed) · Region (Sydney ap-southeast-2 · Melbourne ap-southeast-4; Australian region per BRD p13) · Bucket · Encryption key alias · Signed URL lifetime (1–15 minutes, default 5) · Malware scanning "On" (read-only) · Access role reference (secret ref). Test writes, reads and deletes a probe object and checks encryption.
  - Approved equipment data: Source name ("Product register") · Sync mode (Manual CSV import · Scheduled feed) · Feed URL + Credentials (secret) + Daily run time (Scheduled only) · Outage handling "Mark affected rows Pending verification" (read-only); link button "Import CSV" → `/catalogue/import`. Test fetches the feed header and sample rows.
- **Actions:** `PUT /integrations/:key { settings, secrets?, version }`; `POST /integrations/:key/test`. audit: `integrations.updated`, `integrations.tested`.

### UI-13 — Settings   (`/settings`)

*Maps to S21; no separate page.*

- **Source:** `UI/13-Settings.jpg` — same body as `12-Integrations.jpg` (title "Settings", subtitle "Workspace preferences and integration readiness.", Configuration: Workspace name "Demo Solar", Timezone "Australia/Melbourne", Currency "AUD", "Save preferences"; Integration status list, all "Not connected").
- **Mapping:** build S21. Workspace name → Display name ("Solara"); Timezone → Time zone; Currency → Currency; "Save preferences" → "Save defaults". The integration status list becomes the S21 "Connections" panel linking to UI-12. v3 adds Market, Default date format, Language, Session timeout, Admin MFA, restricted modules, enabled job types and security links.
- Shared UI-folder chrome not adopted: "COMPLIANCE CLOUD" tagline, "Platform" workspace select, top-right "Notifications" text button and "Demo Admin (NK)" user chip — v3 sidebar/header (§0.1) replace them; the bell covers Notifications.

---

## Entities and fields referenced

Conventions: `id uuid` primary key; `created_at`/`updated_at timestamptz`; mutable records carry `version int` for optimistic concurrency; money is `*_cents bigint` with `currency char(3) = 'AUD'`; human references (`TX-3519`) are unique text from per-type sequences and never reused. Tenant-owned rows carry `company_id` and are protected by RLS. Entities marked *(shared)* are defined with another spec group; only the fields used here are listed.

**Platform and settings**
- `platform_user` *(shared, Users & access)*: `full_name` text · `initials` derived · `title` text ("Administrator") · `email` citext unique · `mobile_e164` text null · `status` enum `invited|active|disabled` · `platform_role` enum `platform_owner|platform_admin|platform_finance|platform_compliance|platform_support|platform_viewer` (permissions from role mapping) · `mfa_method` enum `totp|passkey` · `mfa_enrolled_at` · `last_sign_in_at` · `version`.
- `platform_session`: `user_id` · `created_at` · `last_seen_at` · `expires_at` · `step_up_at` timestamptz null (step-up valid 5 min) · `revoked_at` · `ip` inet · `user_agent`.
- `platform_settings` (single row): `display_name` text 2–40 · `market` enum `AU` · `timezone` text (IANA `Australia/*`) · `currency` enum `AUD` · `date_format` enum `DD/MM/YYYY|D MMM YYYY` · `language` enum `en-AU` · `session_timeout_minutes` smallint `15|30|60` · `admin_mfa` enum `required|required_phishing_resistant` · `restricted_modules` text[] (`battery_only, hot_water, prc, external_trading`) · `support_access_max_minutes` smallint (60) · `support_request_lapse_hours` smallint (24) · `expiring_threshold_days` smallint (7) · `version` · `updated_by`.
- `job_type`: `code` text pk `PV|PVB|BAT|SWH|PRC` · `label` · `description` · `icon` · `enabled` bool · `restricted` bool (pilot-locked) · `sort_order`.

**Companies**
- `company` *(shared, S03/S04)*: `code` text unique `AU-###` · `legal_name` · `trading_name` · `abn` char(11) null (checksum-valid; unique among non-archived) · `state` enum `VIC|NSW|QLD|SA|WA|TAS|NT|ACT` · `timezone` · `status` enum `invited|active|suspended|expired|archived` (UI "Expiring" is derived: active and current subscription ends within `expiring_threshold_days`) · `primary_admin_user_id` · `recovery_contact_user_id` · `activated_at` · `suspended_at` · `suspension_reason_code` · `review_on` date null · `created_by` · `version`.
- `company_subscription`: `company_id` · `plan_id` · `plan_version_id` (effective at `valid_from`) · `valid_from` date · `valid_until` date · `seat_limit` int (snapshot) · `status` enum `scheduled|active|ended|cancelled` · `created_by` · `version`.
- `company_access_change`: `company_id` · `from_status` · `to_status` · `reason_code` enum `subscription_review|payment_overdue|security_incident|company_request|compliance_review|contract_ended|other` · `internal_note` text null · `review_on` date null · `revoke_sessions` bool · `impact` jsonb `{activeUsers, openJobs, unsyncedDevices}` · `actor_id` · `created_at` · `correlation_id`.
- `invitation` *(shared)*: `company_id` · `user_id` · `email` · `token_hash` bytea · `expires_at` (+7 days) · `accepted_at` · `revoked_at` · `sent_count` · `last_sent_at` · `created_by`.
- `plan` / `plan_version` *(shared, S05/S06)*: `plan.name` · `plan_version.version_no` · `pv_rate_cents` int · `battery_rate_cents` int · `user_limit` int · `job_types` text[] · `billing_frequency` enum `monthly|annual` · `billing_event` enum `first_approved_export` · `validity_months` int · `effective_from` date · `status` enum `draft|scheduled|active|archived`.

**Credits, ledger and payments**
- `credit_account`: `company_id` pk · `available_units` int CHECK ≥ 0 · `reserved_units` int CHECK ≥ 0 · `version`. Changed only together with a `ledger_entry` in the same transaction (row lock).
- `ledger_entry` (append-only; app role has INSERT/SELECT only): `reference` `LE-######` · `company_id` · `kind` enum `credit_purchase|plan_allowance|reservation_hold|reservation_release|reservation_consume|adjustment_add|adjustment_remove|refund_reversal|credit_expiry` · `units` int signed · `amount_cents` bigint null signed · `balance_after` int · `source_type` enum `payment_transaction|credit_reservation|credit_adjustment|refund_request|system` · `source_id` · `occurred_at` · `created_by` (user or system actor) · `correlation_id`.
- `credit_reservation`: `reference` `RES-####` · `company_id` · `job_id` · `quote_id` · `payment_transaction_id` null · `units` int > 0 · `status` enum `active|consumed|released` · `reserved_at` · `consumed_at` · `released_at` · `release_reason` enum `checkout_failed|checkout_expired|job_changed|manual`.
- `payment_transaction`: `reference` `TX-####` · `company_id` · `kind` enum `export_charge|credit_purchase|refund` · `environment` enum `sandbox|live` · `status` enum `pending|succeeded|failed|cancelled|expired` (UI: succeeded → "Paid", or "Refunded" for kind refund) · `settlement` enum `gateway|prepaid_credits|mixed` · `units` int signed (billable units; negative for refunds) · `pv_units` · `battery_units` · `pv_rate_cents` · `battery_rate_cents` · `credits_applied_units` · `amount_cents` bigint signed (gateway amount; A$0.00 when settled by credits only) · `currency` · `plan_version_id` · `quote_id` / `quote_reference` (`Q-1842`) · `job_id` / `job_number` (`SL-1048`) · `invoice_id` / `invoice_number` (`INV-881`) · `original_transaction_id` null · `refund_request_id` null · `provider_key` · `provider_checkout_id` · `provider_payment_id` · `failure_code` · `failure_message` (redacted) · `occurred_at` · `settled_at` · `version`.
- `payment_event`: `provider_key` · `environment` · `provider_event_id` (unique per provider + environment) · `event_type` · `signature_status` enum `verified|invalid` · `amount_cents` · `currency` · `merchant_id` · `provider_payment_id` · `payload_redacted` jsonb · `received_at` · `processed_at` · `processing_status` enum `processed|duplicate|unmatched|rejected|failed` · `matched_transaction_id` null · `correlation_id`.
- `reconciliation_item`: `reference` `REC-####` · `kind` enum `unmatched_event|amount_mismatch|missing_confirmation|duplicate_charge|daily_difference` · `environment` · `payment_event_id` null · `transaction_id` null · `company_id` null · `status` enum `open|resolved|dismissed` · `opened_at` · `resolution_note` · `resolved_by` · `second_reviewer_id` (manual reconciliation needs second review, BRD p11) · `resolved_at`.
- `refund_request`: `reference` unique (case ref `CS-1942`) · `transaction_id` · `company_id` · `amount_cents` > 0 · `units_concerned` int ≥ 0 · `pv_units` · `battery_units` · `reason_code` enum `incorrect_quantity|duplicate_charge|charged_in_error|export_not_delivered|goodwill|other` · `reason_detail` · `requested_by` · `approver_id` (≠ requester) · `status` enum `awaiting_approval|rejected|withdrawn|processing|succeeded|failed` · `decision_note` · `decided_at` · `provider_refund_id` · `refund_transaction_id` · `version`.
- `credit_adjustment`: `reference` unique (case ref `CS-1834`) · `company_id` · `direction` enum `add|remove` · `units` int > 0 · `reason` text · `requested_by` · `second_reviewer_id` (≠ requester) · `status` enum `awaiting_approval|approved|rejected|withdrawn` · `decision_note` · `decided_at` · `available_before` · `available_after` · `ledger_entry_id` · `version`.
- `payment_settings` (single row): `active_environment` enum `sandbox|live` · `live_enabled_at` · `live_enabled_by` · `live_enable_reason` · `version`.
- `payment_gateway_config` (one row per environment): `environment` pk · `provider_key` · `merchant_id` · `currency` `AUD` · `api_key_secret_ref` · `api_key_last4` char(4) · `webhook_secret_ref` · `webhook_secret_last4` · `config_status` enum `not_configured|untested|passed|failed` · `last_test_at` · `last_test_message` (redacted) · `webhook_signature_status` enum `verified|not_received|failing` · `last_webhook_at` · `version` · `updated_by`.

**Communications and notifications**
- `notification_channel_settings` (single row): `email_smtp_host` · `email_smtp_port` int · `email_smtp_security` enum `starttls|tls` · `email_sender_name_pattern` (`{company} via Solara`) · `email_from_address` · `email_domain_status` enum `verified|pending|failed` · `email_api_key_secret_ref` · `email_api_key_last4` · `sms_provider_key` · `sms_sender_id` · `sms_api_key_secret_ref` · `sms_api_key_last4` · `version`.
- `notification_rule`: `trigger_key` text pk · `name` · `channels` text[] (`push|email|sms`) · `timing` enum `immediate|after_professionals_sign|before_due|reminder_until_done|before_expiry` · `timing_hours` int null · `remind_every_hours` int null · `max_reminders` smallint null · `days_before` int[] null · `enabled` bool · `locked` bool · `template_key` · `version`.
- `notification_template`: `key` pk · `name` · `trigger_key` · `allowed_variables` text[] · `allows_signing_link` bool · `has_cta` bool · `published_version_id` · `draft_version_id`. `notification_template_version`: `template_key` · `version_no` · `status` enum `draft|published|archived` · `title` · `body` · `sms_text` · `push_text` · `cta_label` · `change_note` · `author_id` · `published_by` · `published_at`.
- `notification_message`: `reference` `MSG-###` · `company_id` null · `trigger_key` · `template_version_id` · `channel` enum `email|sms|push` · `recipient_type` enum `platform_user|company_user|field_user|customer` · `recipient_id` null · `recipient_masked` · `recipient_hash` · `subject_redacted` · `status` enum `pending|sending|sent|delivered|retry|failed|cancelled` · `attempts` smallint · `next_attempt_at` · `last_error_code` · `last_error_redacted` · `provider_message_id` · `signing_token_id` null · `sent_at` · `delivered_at` · `correlation_id`. Rendered bodies and links are never stored.
- `inbox_notification`: `audience_type` enum `user|permission` · `recipient_user_id` null · `recipient_permission` null · `category` enum `approvals|payments|support|delivery|companies|catalogue|templates|system` · `severity` enum `info|success|warning|critical` · `title` · `detail` · `reference` · `target_route` · `pill_label` · `pill_tone` enum `g|y|r|b|n|v` · `dedupe_key` unique · `created_at` · `resolved_at`. `inbox_notification_read`: `notification_id` · `user_id` · `read_at`.

**Audit and support**
- `audit_event` (append-only, hash-chained): `occurred_at` · `actor_type` enum `platform_user|company_user|field_user|signer|system|provider` · `actor_id` null · `actor_display` · `company_id` null · `module` enum `companies|users|plans|stc_rules|equipment|tasks|checklist_templates|ledger|payments|communications|notifications|support|integrations|settings|security|reports` · `action_key` (`ledger.adjustment_requested`) · `action_label` · `reference_type` · `reference_id` · `reference_display` · `result` enum `processed|published|approved|saved|sent|draft|pending|failed|rejected|denied|closed|revoked|expired` · `reason` null · `before` jsonb · `after` jsonb (secrets "[changed]") · `source` enum `super_admin_web|company_admin_web|field_app|signing_page|api|worker|provider_webhook` · `correlation_id` · `request_id` · `ip` null · `user_agent` null · `support_grant_id` null · `prev_hash` · `hash`.
- `support_access_request`: `reference` unique `SUP-###` (= ticket) · `company_id` · `requested_by` · `scope_type` enum `upload_event|delivery_log|invoice_check|job_record|user_access` · `job_id` null · `upload_ref` null · `duration_minutes` smallint `15|20|30|45|60` · `reason` · `status` enum `pending|active|expired|revoked|declined|withdrawn|lapsed` · `requested_at` · `lapse_at` · `decided_by` · `decided_at` · `decline_reason` · `granted_at` · `expires_at` · `ended_by` · `ended_at` · `end_reason` · `download_allowed` bool CHECK = false · `version`.
- `support_access_log`: `request_id` · `actor_id` · `action` enum `resource_viewed|list_viewed|download_attempt` · `object_type` · `object_id` · `result` enum `allowed|denied` · `occurred_at` · `correlation_id`.

**Catalogue import and checklist templates**
- `catalogue_import_batch`: `reference` `EQ-###` · `file_name` · `file_object_key` · `source_sha256` char(64) (unique among published batches) · `row_count` · `new_count` · `revision_count` · `unchanged_count` · `blocked_count` · `status` enum `uploaded|validating|validated|blocked|published|failed|superseded` · `uploaded_by` · `validated_at` · `catalogue_revision_at_validation` bigint · `published_by` · `published_at` · `supersedes_batch_id` · `version`.
- `catalogue_import_row`: `batch_id` · `row_number` · `raw` jsonb (text values, leading zeros kept) · `candidate_key` (category + manufacturer + model + variant) · `outcome` enum `new|revision|unchanged|blocked` · `product_id` null · `errors` jsonb `[{column, message}]`.
- `catalogue_import_change`: `batch_id` · `row_id` · `product_label` · `column_name` · `previous_value` text null · `new_value` text null.
- `product` / `product_version` *(shared, S08/S09)*: `category` · `manufacturer` · `model` · `variant` · `listing_id` · `status` enum `active|pending_verification|retired` · `version_no` · `attributes` jsonb · `source_batch_id`.
- `checklist_template` *(shared with S11–S13)*: `name` · `job_type_code` · `current_published_version_id`. `checklist_template_version`: `template_id` · `version_no` · `status` enum `draft|in_review|scheduled|published|archived` · `stages_count` · `items_count` (derived from task definitions) · `effective_from` date null · `based_on_version_id` · `change_note` · `author_id` · `approver_id` · `submitted_at` · `approved_at` · `published_at` · `archived_at` · `validation_status` enum `passed|failed` · `validation_errors` jsonb · `version`.

**Integrations**
- `integration`: `key` pk enum `maps|email_sms|push|payments|file_storage|equipment_data` · `name` · `description` · `icon` · `status` enum `not_connected|sandbox|connected|degraded|outage` · `environment` · `last_check_at` · `last_error_redacted` · `consecutive_failures` · `outage_since`.
- `integration_config`: `integration_key` · `settings` jsonb (non-secret) · `secret_refs` jsonb · `secret_last4` jsonb · `version` · `updated_by`.

**Read models (views, not tables):** `ledger_row_view` (S14 union of transactions, reservations, adjustments and system ledger entries) · `report_daily_paid_units` · `report_company_period` · `report_rate_version` (S19).

**Referenced from other groups:** `job` (`number` SL-####, `installation_date`, status) · `quote` (Q-####) · `invoice` (INV-###, credit notes) · `company_membership` (role, status) · `field_device` (queued item count) · `upload_event` / `asset` (S20 scoped view) · `task_definition` (checklist items).

---

## API endpoints

All JSON; errors use the shared `ErrorBody`. "[step-up]" = recent MFA required. Lists return `{ items, page, pageSize, total }`.

**Session and shared lookups**
- `POST /api/v1/auth/step-up` — confirm MFA for a sensitive action — platform session — `{ code }` → `{ stepUpUntil }`.
- `POST /api/v1/auth/sign-out` — revoke the current session — any session → 204.
- `GET /api/v1/platform/companies?search=&status=&limit=` — company lookup for quick search, filters and selects (shared with super-admin-1) — `platform.companies.read` → `[{ id, code, tradingName, legalName, state, status }]`.
- `GET /api/v1/platform/users/approvers?permission=` — eligible second reviewers/approvers (active, hold the permission, exclude caller) — caller holds the matching request permission → `[{ id, fullName }]`.
- `GET /api/v1/platform/notifications/unread-count` — header bell — any platform user → `{ count }`.

**Usage ledger and credits (S14, S14-A, S25)**
- `GET /api/v1/platform/ledger/summary?companyId=&from=&to=` — KPIs — `platform.ledger.read` → `{ paidUnits, reservedUnits, reservedJobCount, reversedUnits, availableCredits }`.
- `GET /api/v1/platform/ledger/entries?search=&eventType=&companyId=&from=&to=&page=` — ledger rows — `platform.ledger.read` → items `{ rowType, id, reference, occurredAt, company{id,code,tradingName}, eventType, eventLabel, units, amountCents|null, status, statusLabel, target{type,id}|null }`.
- `GET /api/v1/platform/ledger/entries/export.csv?{filters}` — CSV export — `platform.ledger.read` → text/csv; 422 `EXPORT_TOO_LARGE`.
- `GET /api/v1/platform/companies/:companyId/credits` — balance — `platform.ledger.read` → `{ availableUnits, reservedUnits, pendingAdjustments[{id, reference}] }`.
- `POST /api/v1/platform/companies/:companyId/credit-adjustments` — request adjustment — `platform.ledger.adjust` — `{ direction, units, reference, reason, secondReviewerId }` → 201 `{ id, reference, status }`; 422 `INSUFFICIENT_CREDITS`; 409 `REFERENCE_IN_USE`.
- `GET /api/v1/platform/credit-adjustments/:adjustmentId` — detail — `platform.ledger.read`.
- `POST /api/v1/platform/credit-adjustments/:adjustmentId/approve` — [step-up] post the ledger entry — `platform.ledger.approve`, named reviewer only — `{ version, note? }` → `{ status, availableAfter, ledgerEntryReference }`; 403 `SELF_APPROVAL_NOT_ALLOWED`; 422 `INSUFFICIENT_CREDITS`.
- `POST /api/v1/platform/credit-adjustments/:adjustmentId/reject` — named reviewer — `{ version, note }`.
- `POST /api/v1/platform/credit-adjustments/:adjustmentId/withdraw` — requester — `{ version }`.

**Payments (S15, S16)**
- `GET /api/v1/platform/payments/providers` — adapters — `platform.payments.read` → `[{ key, label, supportsLive }]`.
- `GET /api/v1/platform/payments/gateway/:environment` — masked config — `platform.payments.read` → `{ providerKey, merchantId, currency, apiKeyLast4, webhookSecretLast4, callbackUrl, configStatus, lastTestAt, version }`.
- `PUT /api/v1/platform/payments/gateway/:environment` — save (secrets write-only) — `platform.payments.manage`, [step-up] for secrets or live — `{ providerKey, merchantId, currency, apiKey?, webhookSigningKey?, version }`.
- `POST /api/v1/platform/payments/gateway/:environment/test` — connectivity + signed test webhook — `platform.payments.manage` → `{ result: passed|failed, message, testedAt }`.
- `GET /api/v1/platform/payments/health` — health panel — `platform.payments.read` → `{ activeEnvironment, webhookSignature, lastTestAt, lastTestResult, unmatchedEvents, liveEnabled }`.
- `POST /api/v1/platform/payments/live-mode` — [step-up] enable/disable live — `platform.payments.manage` — `{ enabled, reason, releaseGateConfirmed }`; 422 `LIVE_CONFIG_NOT_TESTED`.
- `POST /api/v1/webhooks/payment` — provider webhook — public, signature verified — provider body → 200 after durable insert (duplicates 200, invalid signature 401 + audit).
- `GET /api/v1/platform/transactions?kind=&status=&environment=&companyId=&search=&from=&to=&page=` — transaction list (S15 table, `/transactions`; `status=unmatched` lists reconciliation items) — `platform.payments.read`.
- `GET /api/v1/platform/transactions/:transactionId` — detail, timeline, refundable summary, open refund request — `platform.payments.read` → `{ …, timeline[], refundable{ maximumCents, unitsRemaining }, openRefundRequest? }`.
- `POST /api/v1/platform/transactions/:transactionId/verify` — authenticated provider lookup for a pending payment — `platform.payments.manage`.
- `POST /api/v1/platform/transactions/:transactionId/refund-requests` — request refund — `platform.payments.refund` — `{ amountCents, unitsConcerned | pvUnits+batteryUnits, reasonCode, reasonDetail?, approverId, reference }` → 201; 409 `REFUND_REQUEST_OPEN`; 422 `REFUND_EXCEEDS_CAPTURED` / `NOT_REFUNDABLE`.
- `POST /api/v1/platform/refund-requests/:refundRequestId/approve` — [step-up] start provider refund — `platform.payments.refund`, named approver — `{ version, note? }` → `{ status: processing }`.
- `POST /api/v1/platform/refund-requests/:refundRequestId/reject` — named approver — `{ version, note }`.
- `POST /api/v1/platform/refund-requests/:refundRequestId/withdraw` — requester — `{ version }`.

**Email & SMS (S17, S17-A)**
- `GET /api/v1/platform/communications/settings` — masked settings — `platform.communications.manage` or `platform.audit.read`.
- `PUT /api/v1/platform/communications/settings` — save — `platform.communications.manage`, [step-up] when a key changes — `{ email{…}, sms{…}, version }`.
- `POST /api/v1/platform/communications/test` — test to own verified contact — `platform.communications.manage` — `{ channel }` → 202 `{ messageReference }`.
- `GET /api/v1/platform/communications/rules` — delivery rules + last delivery — `platform.communications.manage` or `platform.audit.read`.
- `PUT /api/v1/platform/communications/rules/:triggerKey` — edit rule — `platform.communications.manage` — `{ channels, timing, timingHours?, remindEveryHours?, maxReminders?, enabled, version }`; 422 `RULE_LOCKED`.
- `GET /api/v1/platform/communications/templates/:templateKey` — published + draft + allowed variables + sample values — `platform.communications.manage`.
- `GET /api/v1/platform/communications/templates/:templateKey/preview?sample=default` — rendered preview — same → `{ eyebrow, title, body, ctaLabel, channelsLabel, personalData }`.
- `POST /api/v1/platform/communications/templates/:templateKey/preview` — render unsaved draft — same — `{ draft }`; 400 variable errors.
- `PUT /api/v1/platform/communications/templates/:templateKey/draft` — save draft — same — `{ title, body, smsText?, pushText?, ctaLabel?, version }`.
- `POST /api/v1/platform/communications/templates/:templateKey/publish` — publish — same — `{ changeNote }`.

**Notifications (UI-11, S18-A)**
- `GET /api/v1/platform/notifications?category=&cursor=` — own inbox — any platform user → `{ items, nextCursor, unreadByCategory }`.
- `POST /api/v1/platform/notifications/:notificationId/read` — mark read → 204.
- `POST /api/v1/platform/notifications/read-all` — `{ category? }` → 204.
- `GET /api/v1/platform/notification-messages?search=&status=&channel=&companyId=&from=&to=&ref=&page=` — redacted message log — `platform.communications.manage` or `platform.audit.read`.
- `GET /api/v1/platform/notification-messages/export.csv` — same permission.
- `POST /api/v1/platform/notification-messages/:messageId/retry` — safe manual retry — `platform.communications.manage` — `{ channelConfirmed: true }` → 202; 422 `SIGNING_LINK_EXPIRED` / `MESSAGE_ALREADY_DELIVERED`.

**Activity log (S18, S18-A)**
- `GET /api/v1/platform/audit-events?search=&module=&result=&from=&to=&ref=&correlationId=&page=` — `platform.audit.read`.
- `GET /api/v1/platform/audit-events/:eventId` — detail with `changes[{ field, previous, new }]`, `providerEvent?`, `message?` — `platform.audit.read`.
- `GET /api/v1/platform/audit-events/export.csv` — `platform.audit.read`.

**Reports (S19)** — all `platform.reports.read`, query `from, to, basis (transaction|installation), companyId?, planId?, jobType?`
- `GET /api/v1/platform/reports/summary` → `{ activeCompanies, regions, paidUnits, capturedCents, refundsCents, netCents, taxCents?, failedPayments, failedNeedingInvestigation, openDiscrepancies }`.
- `GET /api/v1/platform/reports/paid-units/daily` → `{ granularity: day|week|month, points[{ date, units }] }`.
- `GET /api/v1/platform/reports/companies?page=&sort=` → items `{ company, plan, validUntil, paidUnits, serviceFeesCents, status }`.
- `GET /api/v1/platform/reports/rate-versions` → items `{ planVersionId, label, rateCents, paidUnits, capturedCents, refundsCents, netCents }`.
- `GET /api/v1/platform/reports/export.csv?section=companies|daily|rate-versions|reconciliation`.

**Support access (S20, S20-A)**
- `GET /api/v1/platform/support-access/requests?companyId=&status=&page=` — `platform.support.request` or `platform.support.access`.
- `POST /api/v1/platform/support-access/requests` — `platform.support.request` — `{ companyId, ticketRef, scopeType, jobRef?, uploadRef?, durationMinutes, reason }` → 201; 409 `DUPLICATE_SUPPORT_REQUEST`; 400 unknown job.
- `GET /api/v1/platform/support-access/requests/:requestId` — detail + access log.
- `POST /api/v1/platform/support-access/requests/:requestId/withdraw` — requester.
- `POST /api/v1/platform/support-access/requests/:requestId/end` — requester or `platform.support.access` — `{ reason? }`.
- `GET /api/v1/platform/support-access/requests/:requestId/resource` — scoped read (no file URLs) — `platform.support.access` + active grant; 403 `GRANT_NOT_ACTIVE`.
- `GET /api/v1/platform/companies/:companyId/support-access/summary` — Access limits panel — `platform.support.request`.
- Company side (company-admin spec): `GET /api/v1/support-access/requests`, `POST /api/v1/support-access/requests/:id/grant`, `/decline { reason }`, `/revoke` — `support.approve`.

**Settings, job types, integrations (S21, UI-12)**
- `GET /api/v1/platform/settings` — any platform user. `PUT /api/v1/platform/settings` — `platform.settings.manage`, [step-up] for timeout/MFA — `{ …, version }`.
- `GET /api/v1/platform/job-types?enabled=` — any platform user.
- `GET /api/v1/platform/integrations` — `platform.integrations.manage`, `platform.payments.read` or `platform.communications.manage`.
- `GET /api/v1/platform/integrations/:integrationKey` · `PUT /api/v1/platform/integrations/:integrationKey` ([step-up] for secrets) · `POST /api/v1/platform/integrations/:integrationKey/test` — `platform.integrations.manage`.

**Companies (S22, S23)**
- `POST /api/v1/platform/companies` — create and invite — `platform.companies.manage` → 201 `{ id, code, status: invited }`; 409 `ABN_IN_USE` / `POSSIBLE_DUPLICATE`.
- `GET /api/v1/platform/plans?status=active&effectiveOn=` — plan preview (shared, super-admin-1) — `platform.companies.manage` or `platform.plans.manage`.
- `GET /api/v1/platform/companies/:companyId/suspension-impact` — `platform.companies.manage` → `{ activeUsers, openJobs, unsyncedDevices, recoveryContact{ id, name }, currentStatus, suspendedAt? }`.
- `POST /api/v1/platform/companies/:companyId/suspend` — [step-up] — `platform.companies.manage` — `{ reasonCode, internalNote?, reviewOn?, revokeSessions, version }`; 409 `ALREADY_SUSPENDED`; 422 `COMPANY_ARCHIVED`.

**Catalogue import (S24)** — `platform.catalogue.manage`
- `GET /api/v1/platform/catalogue/imports/:importId` · `GET /api/v1/platform/catalogue/imports/:importId/changes?page=`.
- `POST /api/v1/platform/catalogue/imports/:importId/publish` — `{ version }` → `{ publishedAt, newProducts, revisions }`; 409 `IMPORT_STALE`; 422 `IMPORT_BLOCKED` / `IMPORT_ALREADY_PUBLISHED`.
- `POST /api/v1/platform/catalogue/imports/:importId/revalidate` → 202.

**Checklist templates (UI-08)**
- `GET /api/v1/platform/checklist-templates?status=` · `GET /api/v1/platform/checklist-templates/:templateId` — `platform.templates.manage` or `platform.templates.publish`.
- `POST /api/v1/platform/checklist-templates/:templateId/versions` — `platform.templates.manage` — `{ fromVersionId, changeNote }`; 409 `DRAFT_EXISTS`.
- `POST …/versions/:versionId/submit` — `platform.templates.manage` — `{ changeNote, approverId }`.
- `POST …/versions/:versionId/return` — named approver — `{ reason }`.
- `POST …/versions/:versionId/publish` — [step-up] — `platform.templates.publish`, approver ≠ author — `{ effectiveFrom }`; 422 `TEMPLATE_INVALID` / `EFFECTIVE_DATE_CONFLICT`.
- `POST …/versions/:versionId/archive` — `platform.templates.publish`.
- `GET …/versions/:versionId/diff?against=` — task-level differences.

**Background workers (no HTTP):** payment event processor · daily reconciliation 02:00 platform time · refund confirmation · support grant expiry (every minute) and pending-request lapse · subscription expiry warnings and status changes (daily) · scheduled template/plan publication 00:00 · notification sender with retries · integration health checks (5 min) · catalogue import validation.

---

## Seed data worth reproducing

Dates are relative to the design date, 17 Dec 2026 (AEDT). Test credentials belong in the seed configuration, not in this spec.

- **Platform users:** Ava Cooper, "Administrator" (platform_owner; initials AC). Rory Bell (platform_finance with `platform.ledger.approve` and `platform.payments.refund`; second reviewer in samples). The UI folder's "Demo Admin (NK)" is not seeded.
- **Platform settings:** Solara · Australia · Australia/Melbourne · AUD · DD/MM/YYYY · English (AU) · 30 minutes · Required. Restricted: battery-only, hot water, PRC, external trading.
- **Job types:** PV "Solar PV" / "Panels and inverter" (`sun`) and PVB "PV + battery" / "Linked storage" (`battery`) enabled; BAT, SWH, PRC disabled and restricted.
- **Plans (super-admin-1 seed, needed here):** Starter 50¢, 5 users, PV, monthly · Growth 40¢, 25 users, PV + PVB, annual (v2 A$0.45 from 01 Jan 2026 archived, Rory Bell; v3 A$0.40 from 01 Jul 2026 active; v4 A$0.40 from 01 Jan 2027 scheduled, Ava Cooper) · Scale 35¢, 100 users, PV + PVB, annual · Trial. Billing event "first approved export", validity 12 months.
- **Companies:** Bayline Solar AU-042 VIC Growth to 31 Dec 2026, 3,240 STCs, A$1,296.00, Active · Westhaven Energy AU-041 WA Scale to 31 Mar 2027, 4,605, A$1,611.75, Active · Coastal Grid AU-040 VIC Starter to 21 Dec 2026, 1,234, A$617.00, Expiring · Pacific Rooftops AU-039 NSW Growth to 31 Jan 2027, 2,015, A$806.00, Active · Cedar Electric AU-038 QLD Growth to 30 Nov 2026, 0, A$0.00, Suspended · Grove Energy AU-037 VIC Scale to 31 May 2027, 827, A$289.45, Active. Add filler companies to total 52 (48 active across 5 states). Bayline detail: legal name "Bayline Solar Pty Ltd", admin Nina Patel (nina@example.test, also recovery contact), Australia/Melbourne, 01/01/2026–31/12/2026, 18 active users of 25 seats, 12 open jobs, 2 unsynced devices, 80 available credits; generate a checksum-valid test ABN.
- **Transactions (17 Dec):** TX-3519 14:12 Bayline Solar, export paid, 219 units (65 PV + 154 battery) at A$0.40 = A$87.60, quote Q-1842, provider event 9832, receipt INV-881, export "report v2" · TX-3518 13:51 Grove Energy, checkout, 58 × A$0.35 = A$20.30, Pending · TX-3517 13:23 Westhaven Energy, reversal, −120 = −A$42.00, Refunded (seed the original Scale charge and its approved refund request) · TX-3516 12:10 Pacific Rooftops, checkout, 65 × A$0.40 = A$26.00, Failed · TX-3515 11:41 Bayline Solar, export paid, 143 × A$0.40 = A$57.20, INV-880, job SL-1046.
- **Ledger KPIs to aim for (This month):** 82,640 paid · 1,308 reserved across 16 jobs · 1,600 reversed · 9,460 available credits. Generate history so these values are derived, never stored.
- **Credit adjustments:** CS-1834 Bayline Solar +20 units, reason "Duplicate reservation released after reconciliation", reviewer Rory Bell, awaiting approval (80 → 100) · CS-1799 approved by Rory Bell at 11:52.
- **Refund example (optional):** CS-1942 on TX-3519, A$8.00, 20 units, Incorrect quantity, approver Rory Bell. Leave TX-3519 with no open request if the seed should match the drawn S16 state (Already refunded A$0.00).
- **Gateway (sandbox):** "Hosted gateway" sandbox simulator adapter, merchant demo_au_018, AUD, API key ending 5321, webhook signing key ending 2026 (test values generated into the secret store), callback /webhooks/payment, last test 14:12 passed, signature Verified, 2 unmatched events, live disabled.
- **Email & SMS:** smtp.example.test, port 587, STARTTLS, sender pattern "{company} via Solara" (renders "Bayline via Solara"), jobs@example.test, provider key ending 4281, SMS sender "Solara", SMS provider Sandbox. Rules: Job assignment (push and email, immediate, Sent) · Signature request (email and SMS, after professionals sign, Sent) · Correction request (push and email, immediate, Retry), plus the trigger catalogue in S17. Template `correction_request`: eyebrow "Return for correction", title "One battery serial is missing", body "Hi {recipient.first_name}, job {job.number} has {issue.summary}. Open the task to check {issue.item}." with samples Leo / SL-1048 / five of six battery serials / module 06; CTA "Review task".
- **Messages:** MSG-921 SMS reminder, failed 12:36 (the design does not name its company). UI-folder log rows "Evidence review required" and "Missing serial record", both Pending.
- **Activity (17 Dec):** 14:12 Payment service, Verified webhook, TX-3519, Processed · 13:45 Ava Cooper, Revised battery template, PVB v5, Draft · 12:36 Delivery service, SMS reminder, MSG-921, Failed · 11:52 Rory Bell, Approved credit request, CS-1799, Approved · 10:10 Ava Cooper, Imported catalogue, EQ-103, Published · 09:32 Support team, Expired temporary access, SUP-076, Closed.
- **Reports (01–17 Dec 2026):** 48 active companies across 5 regions · 82,640 paid STCs · captured A$33,056.00 · refunds A$640.00 · net A$32,416.00 · 6 failed checkouts (2 need investigation) · 2 open discrepancies.
- **Support access:** SUP-081 Bayline Solar, one upload event (job SL-1048), 30 min, Pending, reason "Investigate a stalled upload for SL-1048" · SUP-076 Grove Energy, delivery log, 15 min, Expired · SUP-070 Bayline Solar, invoice check, 20 min, Revoked.
- **Catalogue import:** EQ-103 published 10:10 by Ava Cooper. EQ-104 (corrected `equipment-december.csv`): 104 rows = 84 new, 16 revisions, 4 unchanged, 0 blocked. Changes: BC-5 usable_kwh 5.5 → 5.0 · KP10 Status Pending → Active · AX-500 Listing ID — → DEMO-AX-500. The first upload (S10) had 82 new and 2 blocked rows (row 17 AX-500 listing_id "Duplicate entry"; row 89 BC-5 usable_kwh "Value exceeds nominal").
- **Checklist templates:** PV installation (PV, 5 stages): v6 published 12 Dec 2026, v5 archived (01 Jul 2026). Solar and storage (PVB, 6 stages): v4 published 12 Dec 2026, v5 draft 17 Dec 2026 by Ava Cooper (proposed effective 01 Jan 2027). Item counts come from task definitions: PV 21, PVB 25 (Task matrix).
- **Integrations (dev seed):** payments Sandbox, email & SMS Sandbox, maps / push / file storage / equipment data Not connected (the UI folder shows all five as "Not connected").
- **Inbox:** for Rory Bell, "Credit adjustment awaiting your review • CS-1834". For finance users, "Unmatched payment events" (2). For all users, "Subscription expiring • Coastal Grid" (4 days).

---

## Open questions / assumptions

1. **Payment gateway:** the provider is a procurement decision (BRD p11, p13). Build an adapter interface plus a sandbox simulator. "Hosted gateway" is a placeholder label.
2. **GST/tax:** treatment of service fees is undecided (BRD p5, p11). Tax rows ("Tax collected", invoice tax lines) stay hidden until a tax policy is configured. Amounts are treated as the full charge.
3. **Refund approval permissions:** assumed that requester and approver both hold `platform.payments.refund` and must be different people. Confirm whether a separate approve permission is needed.
4. **Sender name:** S17 is platform-wide but shows "Bayline via Solara". Assumed it is a pattern, "{company} via Solara". Can companies override it?
5. **Restricted mode:** can suspended companies download export packs they have already paid for? Assumed yes (read access is kept); new paid exports are blocked. Can they finish capture on In-progress jobs? Assumed yes, so evidence is not lost.
6. **Expired subscriptions:** assumed a lapsed subscription automatically becomes `expired` with the same restricted mode as suspension, after warnings at 30, 14 and 7 days.
7. **"Expiring" threshold:** assumed 7 days, configurable. This matches the samples: Coastal Grid at 4 days shows Expiring, Bayline at 14 days shows Active.
8. **S13 "Publish version 5" vs approval:** BRD p6 needs an author, an approver and a change note. Assumed S13 publish goes through the UI-08-A submit-and-approve flow (approver ≠ author). Coordinate with super-admin-1.
9. **`:templateId` in `/tasks/:templateId/...`:** assumed to be a checklist template version ID. Coordinate.
10. **Navigation:** UI-folder modules are added to the v3 sidebar (Users & access, Checklist templates, Transactions, Integrations, Notifications). v3 labels "Activity" and "Settings" are kept rather than "Audit Log". The header bell moves from S18 to the new Notifications page. Confirm item order and labels with super-admin-1.
11. **ABN:** assumed checksum validation only, no live ABN Lookup. ABN Lookup is not in the BRD p13 integration list.
12. **Support access:** assumed values — pending requests lapse after 24 h; maximum duration 60 min; no extensions (raise a new request); the timer starts at grant. Can platform staff view masked tenant delivery logs (message log, S18 alert) without a grant? Assumed yes, because they are redacted operational data. Confirm.
13. **Catalogue publication:** assumed one publisher holding `platform.catalogue.manage`, with no second approval (BRD p6 asks only to "commit once"). Confirm whether to match the two-person rule used for STC rules and templates.
14. **Plan allowances and credit expiry:** both exist as ledger kinds, but the BRD gives no source for them. Confirm whether plans include allowances or credits expire. Until then they are never posted.
15. **Refunds on credit purchases:** assumed allowed, limited to credits the company has not used.
16. **Enabling live payments:** assumed `platform.payments.manage` plus step-up plus release-gate confirmation. Should it be restricted to `platform_owner`?
17. **Session timeout scope:** assumed to cover both web portals only. The field app follows its own device policy (offline capture).
18. **Case references (CS-####, SUP-###):** assumed typed by staff from an external ticket system, with no integration. Confirm whether a ticketing system should be connected.
19. **Daily reconciliation:** run time (assumed 02:00 platform time) and report format depend on the chosen gateway.
20. **Inconsistent sample data:** derive everything from data, not from the drawings.
    - The S19 chart's daily points sum to about 73.7k, but the KPI is 82,640.
    - UI-folder checklist item counts are 8 and 10; the Task matrix gives 21 and 25.
    - The S20 reason "Investigate a stalled upload for SL-1048" differs from C51's "Upload error investigation". The company should see exactly what the platform entered.
21. **"Regions" in "Across 5 regions":** assumed to mean Australian states and territories.
