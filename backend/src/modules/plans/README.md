# plans module (MODULES.md row 4)

Plans and rate versions for S05 Plans & pricing and S06 Set the STC fee (BRD p5 plan builder and unit
pricing, p12 prospective prices).

- `PlansService`: cards, history, draft create/autosave/discard, impact, fee preview, schedule (step-up,
  change note, notifications to affected primary admins), cancel, and `activateDue()`.
- `PlanActivationJob`: hourly sweep (`plans.activate_due_versions`) activating scheduled versions whose
  `effectiveFrom` has arrived in the platform time zone and archiving the previous active version.
- `fee-preview.ts`: pure integer-cent fee calculation (sample quantities and included-units allocation
  come from platform settings; the BRD worked example is only a test fixture).

Rules: non-draft versions are read-only (trigger `plan_versions_lock`); live periods never overlap
(`plan_versions_no_overlap`). **`effectiveTo` is inclusive**: scheduling a successor from D sets the
predecessor's `effectiveTo` to D − 1; cancelling restores it. Only `first_approved_export` is a billing
event; alternatives stay disabled until the release-readiness gate `billing_trigger_alternatives` has an
approved item (BRD p12-03) and the schema enum gains values.

Endpoints: `GET/POST /platform/plans`, `GET /platform/plans/options`, `GET /platform/plans/:planId`,
`GET/POST /platform/plans/:planId/versions`, `GET/PATCH/DELETE …/versions/:versionId`,
`GET …/impact`, `POST …/fee-preview`, `POST …/schedule`, `POST …/cancel`, `GET /platform/feature-flags`.
