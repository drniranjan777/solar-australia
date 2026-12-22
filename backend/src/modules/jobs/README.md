# Jobs module

Job list (C02, C33), job wizard (C03–C06, C38), workspace overview (C09), equipment (C11), status
history and the external registry status.

## Lifecycle rules

- `POST /jobs` issues the job number from `job_number_sequences` (company prefix or the
  `jobs.defaultNumberPrefix` setting); numbers are never reused, and the request is idempotent.
- Drafts autosave through `PATCH /jobs/:jobId` with `expectedVersion` (stale → 409 `STALE_VERSION`).
- After assignment every edit needs a `reason`. Material fields (installation date, grid, NMI,
  equipment, site, property and deeming answers…) bump the job revision and package version, invalidate
  a current STC estimate and, from `approved` / `exported`, reopen the job to `in_review`
  (`job_material_changes`, `job_state_history`, audits `job.material_changed`, `job.reopened`).
- Status changes go through `JobsService.transition()`; the database trigger
  `jobs_status_transition_ck` is the final guard (422).
- Validation (§0.9) is a pure function (`job-validation.ts`) recomputed after every change and stored
  on the job (`validationStatus`, `missingRequiredCount`, `beforeApprovalCount`, `completedSteps`).
- Duplicates (reference reuse, same site and installation date window, similar equipment within the
  tolerance) are stored in `job_duplicate_warnings`.

## Settings used

`jobs.serviceAreaStates`, `jobs.pinAddressWarningMetres`, `jobs.defaultNumberPrefix`, `jobs.firstNumber`,
`jobs.installationDateWarnPastDays`, `jobs.installationDateWarnFutureDays`,
`jobs.duplicateDateWindowDays`, `jobs.duplicateEquipmentTolerancePercent`, `jobs.minPanelCountWarning`,
`jobs.externalStatusOptions`. Regulatory values (deeming periods, panel minimums, system classes) come
from the STC rule version via `StcEngineService.ruleOptions()`.

## Exports for other modules

- `JobsService`: `loadForRead`, `loadForEdit`, `loadForAssignment`, `canTransition`, `transition`,
  `readiness`, `validationFor`, `afterChange`, `applyChanges`, `storeTotals`, `activeLines`.
- `JobListService`: `scopeSql(actor, alias)` (company or assigned-jobs scope), `currentPlan(tx, companyId)`.
- `JobEquipmentService`.
- `job-totals.ts`: `ratedTotal` is the one rule for capacity totals. A total is null as soon as one active line of
  the category has no positive rating, so a partial sum never reaches a declaration, an estimate or a fee. Portals
  use the counts to tell "Not entered" from "no equipment".

## Demo data

`seed/demo.ts` adds a partner, a retailer and three drafts for Bayline Solar (AU-042).
