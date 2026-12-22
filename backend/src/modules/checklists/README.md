# checklists

Global task library and versioned checklist templates (docs/MODULES.md row 7; BRD p6, p8-29, p9-35;
screens S11, S12, S13, UI-08, UI-08-A). Platform-only: every route requires a `platform.templates.*`
permission and a platform session, so company sessions get 403.

## Model

- One active `task_templates` row per job type (PV "PV installation", PVB "Solar and storage").
- `template_versions` move draft → in_review → scheduled → published → superseded → archived. Content
  (`task_definitions`, `task_dependencies`, `task_assignment_groups`) is copied on write into each new
  draft and is immutable outside draft (database triggers).
- Task codes belong to `task_library_items` and cannot change once first published.

## Endpoints (`/api/v1`)

| Method | Path | Permission |
| --- | --- | --- |
| GET | `/platform/checklist-templates` | read, manage or publish |
| GET | `/platform/checklist-templates/versions?status=all\|published\|drafts\|archived` | read, manage or publish |
| GET | `/platform/checklist-templates/approvers?versionId=` | manage |
| GET | `/platform/checklist-templates/versions/:versionId` | read, manage or publish |
| DELETE | `/platform/checklist-templates/versions/:versionId` (undecided draft) | manage |
| POST | `/platform/checklist-templates/versions/:versionId/preview` | read, manage or publish |
| GET | `/platform/checklist-templates/versions/:versionId/diff?against=` | read, manage or publish |
| POST | `/platform/checklist-templates/versions/:versionId/submit` | manage |
| POST | `/platform/checklist-templates/versions/:versionId/withdraw` | manage (author or submitter) |
| POST | `/platform/checklist-templates/versions/:versionId/return` | publish (not the author) |
| POST | `/platform/checklist-templates/versions/:versionId/publish` | publish + step-up (not the author) |
| POST | `/platform/checklist-templates/versions/:versionId/archive` | publish + step-up |
| POST/GET/PATCH/DELETE | `/platform/checklist-templates/versions/:versionId/definitions[/:definitionId]` | manage (GET: read) |
| GET | `/platform/checklist-templates/:templateId` | read, manage or publish |
| POST | `/platform/checklist-templates/:templateId/versions` (new draft) | manage |
| GET | `/platform/task-definitions?stage=&templateVersionId=` | read, manage or publish |

## Publication rules

- The publisher is the recorded approver and must differ from the author and the submitter
  (403 `SELF_APPROVAL_NOT_ALLOWED`); with a nominated approver only that person may decide
  (403 `NOT_NOMINATED_APPROVER`). The database also enforces approver ≠ author.
- `effectiveFrom` is a date in the platform time zone (today or later); the version takes effect at
  00:00 that day. Today → published immediately; later → scheduled and activated by the
  `checklists.publish_scheduled` job (every 5 minutes, recorded in job_runs).
- One scheduled version per template (409 `ALREADY_SCHEDULED`). Validation must pass (422 `TEMPLATE_INVALID`).
- Release readiness (422 `READINESS_APPROVAL_REQUIRED`): PV + battery checklists need an approved
  `battery_evidence` item in the readiness register linked to the template or version (BRD p8-29); when
  `readiness.enforcedGates` contains `template_publication`, every checklist needs an approved item for
  that gate. Location-tolerance items (BRD p9-35) are shown on S12/S13 but do not block.
- Company administrators get an in-app notification through the outbox topic `checklists.version_scheduled`.

## Cross-module service

`TemplateService.materialise(jobType, conditions, { at?, counts?, tx? })` returns the version in effect
at `at` (default now) for the job type with its definitions (each with `applicable`,
`notRequiredReason` and the required `quantity` when counts are given), dependencies and assignment
groups. Assignments pin `version.id` on the job.

## Tests

- `checklist-rules.spec.ts`: quantity rules, applicability, field rules, cycles, preview lines, diff.
- `test/checklists.e2e-spec.ts`: permissions, lifecycle, immutability, readiness, activation, materialise.
