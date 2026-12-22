# Billing (`src/modules/billing`, MODULES row 29)

Company billing for Company Admin (wave 3c): C21 Billing and usage, C22 Review payment, the payment status
pages (C23, C36, C47, C49), C35 Invoice, C46 Buy STC credits and the UI-11 fee estimator. It also exports
`BillingGateService`, which tells the reports module whether a job export is paid, covered or blocked.

## Rules

- Money is integer cents in AUD. Units are whole numbers. Every price comes from the company's plan
  version (`plan_versions` with status `active` for the subscription's plan). Tax comes from
  `billing.taxPolicy` / `billing.taxRateBp`, and issuer details from `billing.invoiceIssuer`.
  If something is not configured, the API returns a blocker or a 422; it never substitutes a value.
- A payment is marked paid only by the payments module, after a signed webhook or an authenticated
  provider look-up. Billing creates the payment row and calls `CheckoutService.openSession()` /
  `.verify()` in **system scope**, because gateway credentials are platform-only under RLS. The company
  transaction commits first: PGlite has one connection.
- Credits move only through `LedgerService`: reserve → consume, or release. The tenant guard lets
  company scope post `hold`, `release` and `usage`. Grants, such as an agreed delta credit, are posted by
  an outbox worker in system scope.
- A missing, removed or example-only STC rule never charges zero. The quote refuses with
  `ESTIMATE_UNAVAILABLE` (BRD p11).

## Flow

1. `POST /billing/jobs/:jobId/export-event` calls `BillingGateService.ensureExportEvent()` and creates
   the billing event of the approved revision:
   - `export` for the verified estimate's units;
   - `delta` for a changed job after a settled export (BRD-p12-20). Only the increase is charged; if
     units went down, the reduction becomes a credit that the company agrees with
     `POST /billing/events/:id/agreement`; if nothing changed, the event is settled at no charge.
   An unpaid event of an earlier revision is superseded, and its held credits are released.
2. `POST /billing/events/:id/quotes` writes a fee quote that snapshots the estimate, rule versions, plan
   version, included units (`billing.includedUnitsAllocation`), credit balance and credits applied
   (`billing.creditsAllocation`), and the tax policy. Validity is `billing.quoteValidityMinutes`. The
   number comes from counter `fee_quote` (Q-1000…).
3. `POST /billing/events/:id/checkout` requires step-up and an Idempotency-Key. It re-validates the quote,
   job revision, estimate, plan version, tax, included units and credit balance (409 `QUOTE_EXPIRED`,
   `CREDITS_CHANGED`, `PAYMENT_PENDING`, `ALREADY_PAID`, `JOB_CHANGED`). Then, depending on what is owed:
   - **Something to collect:** creates the TX payment (`hosted`, or `credits_and_hosted` with a
     reservation) and opens the hosted session. If the provider cannot open one, the attempt fails at
     once and the hold is released (503 `GATEWAY_UNAVAILABLE`).
   - **Nothing to collect:**
     - Credits cover the fee: a `credits` payment (verified via `credits_only`); the reservation is
       consumed and the event is `covered`.
     - Included units cover it: the event is `covered` with no payment.
     - A zero rate: settled at no charge.
4. Settlement hooks (`BillingSettlementService`, registered on `SettlementService`):
   - **Success** queues the receipt (`billing.invoice.issue`), counts included units, notifies the payer
     and runs the settled hooks of `BillingGateService`. Reports registers there to start pack generation.
   - **Failure** notifies "Payment unsuccessful • SL-…" in-app, and by email for real failures.
5. Receipts:
   - `billing.invoice.issue` (system scope) issues an invoice (INV-100…) with lines taken from the frozen
     quote or purchase, then emails the receipt (`payment_receipt` / `credit_purchase_receipt`).
   - `billing.invoice.pdf` renders the PDF with `PdfService` to `companies/<id>/invoices/<number>.pdf`.
   - If `billing.invoiceIssuer` is not configured, the issue job fails and is retried with back-off.
     C21 shows `invoicing.issuerConfigured = false` and the number of receipts waiting.
   - The hourly sweep (`billing.receipt_sweep`) re-queues receipts or PDFs that are still missing.

## Endpoints

| Route | Permission | Notes |
|---|---|---|
| `GET /billing/summary` | billing.read | plan, rate (current and upcoming), seats, month usage, credits, unpaid exports, purchase options, tax, invoicing |
| `POST /billing/fee-estimate` | billing.read | entered quantities × the published rates; nothing stored |
| `GET /billing/invoices` | billing.read | page/pageSize/status |
| `GET /billing/invoices/export` | billing.invoices | CSV, audited `billing.invoices.exported` |
| `GET /billing/invoices/:id` | billing.read | lines, refunds, delivery |
| `POST /billing/invoices/:id/download-url` | billing.invoices | signed URL, logged in `file_access_log`, audited `invoice.downloaded` |
| `POST /billing/invoices/:id/resend` | billing.invoices | 202; `billing.receiptResendPerHour`; audited `receipt.resent` |
| `GET /billing/jobs/:jobId/export-gate` | billing.read | export state for C19 / reports |
| `POST /billing/jobs/:jobId/export-event` | billing.checkout | creates the export or delta event |
| `GET /billing/events/:id` | billing.read | C22 view model with blockers |
| `POST /billing/events/:id/quotes` | billing.checkout | create or refresh the quote |
| `POST /billing/events/:id/checkout` | billing.checkout + step-up | Idempotency-Key required |
| `POST /billing/events/:id/agreement` | billing.checkout | agree a delta credit (`rowVersion`) |
| `GET /billing/payments/:id` | billing.read | C23 / C36 / C47 / C49 view model |
| `POST /billing/payments/:id/refresh` | billing.read | provider look-up; 429 within the cooldown |
| `POST /billing/credit-purchases/preview` | billing.credits | price, tax, balances, expiry |
| `POST /billing/credit-purchases` | billing.credits + step-up | Idempotency-Key required; 409 `PURCHASE_PENDING` |

The credit statement (`GET /billing/credits/ledger` and `/export`) belongs to the ledger module.

Restricted companies (status suspended or expired) are refused `billing.checkout` and `billing.credits`
routes by the permission guard (403 `COMPANY_RESTRICTED`); read routes stay available.

## For the reports module

```ts
constructor(private readonly billingGate: BillingGateService) {}            // import BillingModule

const gate = await this.billingGate.gate(companyId, jobId);                 // read-only
// gate.state: paid | covered | not_required | payment_required | pending_payment | agreement_required | blocked
const created = await this.billingGate.ensureExportEvent(companyId, jobId, userId); // creates the event
const settled = await this.billingGate.isExportSettled(companyId, jobId, jobVersion);
this.billingGate.registerSettledListener(async ({ companyId, billingEventId, jobId, jobVersion, paymentId, settlement, tx }) => {
  // queue pack generation in the same transaction (system scope for webhook settlements)
});
```

## Assumptions to confirm (Finance)

- Tax rounding is to the nearest cent, with halves rounding up. Exclusive: `fee × rate`. Inclusive:
  `fee × rate / (1 + rate)`. With "use prepaid units", tax is recalculated on the balance after credits.
- Credits cover the higher-rate component first (`billing.creditsAllocation`). The credits applied are
  valued at the quoted rates.
- A delta that both adds and removes units (for example more PV and less battery) charges the increase
  and does not credit the reduction automatically.
- A fully refunded export no longer counts as paid (wave 3c review fix). When the job is re-approved, the new
  revision is charged in full. Because the job keeps its one `export` event (`billing_events_one_export_per_job_uq`),
  this charge is a `delta` against nothing paid (`priorPaidUnits` 0, `previousEventId` = the refunded export).
  For a partial refund, the units refunded on revisions up to the last settled one are subtracted from the baseline.

## Included units and late outcomes (wave 3c review fixes)

- Included units are held from checkout start. A billing event in `pending_payment` with an open (created or
  pending) payment holds its `includedUnitsApplied` (`includedUnitsHeld` in `billing-context.ts`). Quotes subtract
  these held units. Checkout locks the `company_subscriptions` row and refuses with 409 `CREDITS_CHANGED` when too
  few units remain. A failure, expiry, cancellation or supersession frees the units automatically. Units move to
  `included_units_used` only when the payment is verified, and with no `least()` clamp.
- `SettlementService.applySuccess` asks listeners (`canApplySuccess`) before it applies a verified success. Billing
  refuses when the included units are no longer free. Settlement holds the prepaid credits again when an earlier
  failure released them, and refuses when those credits are gone. A refused capture is recorded as `orphaned`, so the
  webhook path or the provider look-up opens a `late_success` reconciliation item. An export is never marked paid
  with credits or included units it did not draw.
- In restricted companies (suspended or expired) `gateFor` returns `blocked` (`company_restricted`) for unsettled
  revisions. A settled revision keeps its `paid`, `covered` or `not_required` state with a `company_restricted` blocker.
  Packs are not queued when a payment settles while the company is restricted. The reports routes refuse generate
  and retry with 403 `COMPANY_RESTRICTED`; downloads of packs already paid for stay allowed.
