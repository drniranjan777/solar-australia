# field module — field app job API (MODULES row 28)

Backend for the Flutter app's job screens. Contract: [docs/contracts/field-api.md](../../../../docs/contracts/field-api.md)
(also lists the `/field` routes owned by evidence, review, documents, signatures and notifications).

| File | Purpose |
| --- | --- |
| `field.controller.ts` | `/field/time`, `/field/home`, `/field/jobs` (list, detail, package, checklist, contacts, equipment line, check-ins, site review requests, hand-off, field submissions), `/field/tasks/:taskId` (+ history). |
| `field-access.ts` | Field-session guard (`FIELD_SESSION_REQUIRED`), assigned-job loader (active `job_team` row, else 404), member helpers. |
| `field-work.ts` | Read model of a job's requirements from server-acknowledged records: received/held counts, open issues, dependency locks, capture eligibility, next action. |
| `field-rules.ts` | Pure rules: status chips, requirement/group states, hand-off rows, check-in evaluation and flags, cursors, formatting. Unit tested in `field-rules.spec.ts`. |
| `field-jobs.service.ts` | Home, lists, detail, offline package (ETag, download records), checklist, task reads, contacts, equipment lines. |
| `field-checkins.service.ts` | Arrival check-ins (server distance, CHK-01, first field activity) and site review requests (REQ- issue, queue, notification). |
| `field-submissions.service.ts` | M51 hand-off readiness and the lead's submission (job → `field_submitted` via `JobsService.transition`). |

Rules worth knowing:

- Thresholds come from the CHK-01 task location policy or platform settings (`field.siteRadiusM`,
  `field.accuracyLimitM`, `field.maxFixAgeSeconds`, `field.clockDriftToleranceSeconds`, `field.distanceMismatchMetres`,
  `field.upcomingDays`, `field.completedDays`); nothing regulatory is hard-coded.
- Every mutation is idempotent on its client id (DB unique index) as well as `Idempotency-Key`.
- Every response with coordinates or distances writes `location_access_log` (BRD p14-39).
- Tests: `node scripts/jest.js src/modules/field`, `node scripts/jest.js -c jest.e2e.config.js --runInBand test/field.e2e-spec.ts`
  (fixtures in `test/support/field.ts`).
