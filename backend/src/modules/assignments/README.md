# Assignments module

Crew and task assignment of a job: C07 Team and assignments, C08 Review and assign (dispatch),
reassignments, C10 Installation team and C12 Evidence requirements with the field view preview.

## Endpoints (`/api/v1/jobs/:jobId/...`)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `team-candidates?q=&jobRole=` | `jobs.assign` | Members holding a job role, with the per-job credential check (T04) and availability. |
| GET | `assignment-plan` | `jobs.read` | Crew, template groups, arrival, dispatch preview, merged validation and C08 checks. |
| PUT | `assignment-plan` | `jobs.assign` | Draft only (`PLAN_LOCKED` after assignment). Nobody is notified. Audit `job.assignment_plan_updated`. |
| POST | `assignments` | `jobs.assign` + Idempotency-Key | Pins the checklist version, materialises tasks and slots once, applies group assignees and due times, notifies the crew, books the installation visit, `draft → assigned`. Audit `job.assigned`. |
| POST | `reassignments` | `jobs.assign` + Idempotency-Key | Moves open tasks of a group or a single task, adds people (credential check) or takes them off, changes the lead. Notifies former and new owners. Audit `job.reassigned`. |
| GET | `team` | `jobs.read` | C10. Installer records only with `team.read`. |
| GET | `requirements?focus=` | `jobs.read` | C12 checklist groups and the focused task. Distance reads are recorded in the location access log. |
| GET | `tasks/:taskId` | `jobs.read` | One requirement with its slots. |
| GET | `field-preview?userId=` | `jobs.read` | Read-only checklist of one crew member (membership or user id). |

Reads honour the "assigned jobs" scope through `JobsService.loadForRead()`; other companies' ids are 404.
Restricted mode (suspended or expired company) blocks every `jobs.assign` route in the guard
(`COMPANY_RESTRICTED`).

## Rules

- Credential requirements per job role come from the platform setting
  `team.jobRoleCredentialRequirements`; a credential must be verified, in scope for the job type (and
  the site state where required) and valid on the installation date (`assignment-rules.ts`).
- Assignment groups and their default due times come from the checklist version
  (`task_assignment_groups`); the company only chooses assignees and due times.
- Default arrival and due fallbacks come from the company setting `businessHours`; without it the plan
  reports `team.arrival_required` until a time is chosen.
- Quantities follow `task-plan.ts` (one slot per unit, per installer, per model…); nothing to count
  gives a "Not required" task with a reason (never 0/0).
- Notifications use the `job_assignment` and `job_reassignment` templates with the channels of the
  notification rule and the company policy.

## Exports

`AssignmentPlanService` (plan state for other read models). Pure helpers in `assignment-rules.ts`
(`evaluateCredential`, `eligibleJobRoles`, `evaluateAvailability`, local-time helpers) and
`crew-data.ts` (`loadCrew`, `companyContext`) are used by the schedule module.
