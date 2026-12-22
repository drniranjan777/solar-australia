# estimates

Indicative STC estimates for jobs and the STC calculator (docs/MODULES.md row 27; company-admin-2 C20 and UI-CA-10; BRD p11; T09).

## Where quantities come from

There are only two sources:
- `StcEngineService`, which uses the rule version published for the technology, state and installation date. Illustrative rule versions apply only outside production, and their snapshots get basis `example_only`.
- Figures a person entered and is accountable for. On a job, this is a manual reconciliation that a second reviewer approves. In the calculator, it is verified quantities.

When no rule applies, the snapshot is stored with status `unavailable` and the engine's message. The quantity is never `0`, there is no fallback constant, and the fee shows as unavailable. The BRD worked example (65 + 154 = 219) appears only as a test fixture (`test/estimates.e2e-spec.ts`).

Each snapshot (`stc_estimates` plus one `stc_estimate_components` row per component) stores:
- the inputs
- the rule version id, label, set code, effective date and parameters hash
- the rounding mode and the unrounded quantity
- the method trace
- the user and the time

The database trigger makes these immutable.

## Routes

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /jobs/:jobId/estimate` | estimates.read | Returns the live snapshot with its components, invalidation, plan fee (current plan version rates), history, pending reconciliation, missing inputs and actions |
| `POST /jobs/:jobId/estimates` (`@Idempotent`) | estimates.calculate | Calculates a new snapshot from the job: site state and postcode, installation date, `dc_kw`, deeming years, PV system class, panel count, battery usable kWh and the battery line's `supportedConfiguration` |
| `PATCH /jobs/:jobId/estimate/external-values` | estimates.external_values | Sets the reference rate, its source (required with a rate) and the installation price. Takes `expectedVersion` |
| `GET /jobs/:jobId/estimates/:snapshotId/comparison?against=` | estimates.read | Compares per component, plus totals and changed inputs |
| `POST /jobs/:jobId/estimates/reconciliations` | estimates.reconcile + step-up | Records verified quantities with a reason (10–1000 characters) and a source. Status becomes `pending_review` |
| `POST /jobs/:jobId/estimates/:estimateId/review` | estimates.reconcile + step-up | Approve makes the snapshot current. Reject needs a reason and is final. The reviewer must not be the person who recorded it |
| `GET /calculator/context?installationDate=&state=` | estimates.calculate | Returns the plan name and rates, and the PV and battery rule options (deeming years 1..max, classes, configurations) |
| `POST /calculator/estimates` | estimates.calculate | Modes `rules` or `quantities`. Stored as `kind = 'calculator'` with the plan fee snapshot. Never attached to a job |

## Behaviour

- **Recalculating**:
  - Supersedes the live snapshot. If that snapshot was stale, the supersession also records when and why it went stale, with the material change id.
  - Inserts the new snapshot with a `comparison` and carries the external values over.
  - Points `jobs.current_estimate_id`, `estimate_status` and `estimated_*` at the new snapshot. The job's `row_version` is not bumped.
- **Staleness**: the jobs module flags material changes by setting `jobs.estimate_status = 'invalidated'`. A current snapshot is reported as `invalidated` when that flag is set or the job revision is newer than the snapshot. The reason comes from the latest `job_material_changes` row.
- **Missing inputs**: return `422 ESTIMATE_INPUTS_MISSING` with `details.fields`, and no snapshot is created.
- **Locked jobs**: cancelled, approved and exported jobs refuse new snapshots (`422 JOB_CLOSED`).
- **Fee**: PV STCs × PV rate + battery STCs × battery rate, using the company's plan version in force. If a used rate is missing, the fee is "Your plan has no published rate."
- **Audit**: recorded actions are `estimate.calculated`, `estimate.unavailable`, `estimate.external_values_updated`, `estimate.reconciliation_requested`, `estimate.reconciliation_approved`, `estimate.reconciliation_rejected` and `estimate.calculator_run`.

## Tests

- `test/estimates.e2e-spec.ts`, with helpers in `test/support/estimates.ts`.
- `estimate-math.spec.ts` (unit).
