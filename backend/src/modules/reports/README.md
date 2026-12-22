# Reports module (report and export)

MODULES row 30; company-admin-2 C19 and UI-JW-10; company-admin-3 C48; BRD p10, p12 and p14; T10 and T11.

| Route (prefix `/api/v1`) | Access | Purpose |
| --- | --- | --- |
| `GET /jobs/:jobId/report` | any of reports.generate, reports.download, jobs.approve, estimates.read, billing.read | C19: cover (draft or approved), pack contents, readiness, fee or export state, pack versions |
| `GET /jobs/:jobId/report/preview` | any of reports.generate, reports.download, jobs.approve | UI-JW-10: signed URL of a DRAFT-watermarked PDF of the current revision. Reused while the inputs are unchanged. Never billed. |
| `POST /jobs/:jobId/billing-events` | billing.checkout, Idempotency-Key | Creates or reuses the export or delta event via `BillingGateService.ensureExportEvent` and returns the gate with `checkoutPath` |
| `POST /jobs/:jobId/reports` | reports.generate, Idempotency-Key, 202 | Generates the pack of a paid or covered export. Reuses the live pack; never charges. |
| `GET /jobs/:jobId/reports` | any of reports.generate, reports.download | Pack versions, newest first |
| `GET /jobs/:jobId/reports/:version` | reports.download | C48: frozen cover, report index, latest version, billing state |
| `POST /jobs/:jobId/reports/:version/download-url` | reports.download | Signed URL (`reports.downloadUrlMinutes`), logged in file_access_log and location_access_log, audited |
| `POST /jobs/:jobId/reports/:version/generate` | any of reports.generate, reports.download, 202 | Retries a failed pack on the same row and billing event |

Jobs are scoped like `jobs.read` (`JobsService.loadForRead`), so another company's job or pack returns 404.

## Generation

1. Billing settles an export. `BillingGateService.registerSettledListener` runs inside the settling transaction, in a savepoint so it can never roll back the payment. It inserts a queued `report_exports` row and enqueues `reports.pack.generate`. The row has `version_no` = the approved job revision and `max_attempts` = `reports.generationMaxAttempts`.
2. The outbox worker:
   - supersedes the row if the job changed;
   - checks that the event is `paid`, `covered` or `partially_refunded`;
   - loads only the approved, non-superseded records of that revision for the company (`pack-data.ts`);
   - builds the spec (`pack-document.ts`);
   - renders it with `PdfService.renderToStorage`. Missing images fail the attempt so it is retried.
3. When the pack is ready, the worker:
   - stores the SHA-256, manifest hash, cover, sections and contents;
   - supersedes earlier packs (they stay downloadable);
   - moves the job approved → exported, with `job_state_history` actor `system`;
   - audits, notifies the requester and records the coordinates disclosed in `location_access_log`.
4. After the last attempt the pack is `failed`. A retry reuses the same row and billing event.

Material changes do not yet notify this module. Older packs are superseded when the next pack is ready, or when `billing-events` or `generate` runs. `isLatest` is computed on read.

Restricted companies (BRD p5 "blocks new assignments and exports"; product decision recorded in wave 3c review fixes):
a suspended or expired company cannot generate or retry packs; those routes return 403 `COMPANY_RESTRICTED`.
It can still download packs that are already generated and paid for (product decision, 20 Dec 2026). A payment that settles while the company is
restricted does not queue the pack. After renewal, `POST /jobs/:jobId/reports` generates it on request.
