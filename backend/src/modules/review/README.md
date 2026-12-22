# review module

Corrections, compliance holds, the review queue, approval gates and job approval (docs/MODULES.md row 24).

## Company endpoints (RLS tenant scope, jobs.read scope applies)

| Method | Path | Permission | Screen |
| --- | --- | --- | --- |
| GET | /jobs/:jobId/issues | any of evidence.review, evidence.return, jobs.approve, compliance.assess | C15 Issues panel, UI-JW-09 |
| GET | /jobs/:jobId/issues/form-options | evidence.return | C15 form |
| POST | /jobs/:jobId/issues | evidence.return (Idempotency-Key) | C15 Send request / Save draft / Escalate to compliance |
| GET | /jobs/:jobId/issues/:issueId | readers | C40, C44 |
| PATCH | /jobs/:jobId/issues/:issueId | evidence.return | C15 draft autosave / send |
| DELETE | /jobs/:jobId/issues/:issueId | evidence.return | C15 Discard draft |
| POST | /jobs/:jobId/issues/:issueId/decisions | evidence.review / evidence.return / compliance.assess by action | C44, C45, C40 |
| POST | /jobs/:jobId/issues/:issueId/notifications/retry | evidence.return | C40 Retry notification |
| GET | /jobs/:jobId/issues/:issueId/field-preview | readers | View mobile request |
| GET | /jobs/:jobId/serials/:serialId/verification | evidence.review | C45 source label |
| GET | /jobs/:jobId/readiness | jobs.read | approval gates |
| POST | /jobs/:jobId/reviews | jobs.approve + step-up (Idempotency-Key) | approve the current revision |
| GET | /review-queue | evidence.review, evidence.return or jobs.approve | C18 |
| GET | /issues | readers | UI-CA-09 |

`/evidence-review` belongs to the evidence module.

## Field endpoints

| Method | Path | Permission |
| --- | --- | --- |
| GET | /field/issues?status=open\|closed\|all | evidence.correct, evidence.raise_issue or evidence.capture |
| GET | /field/issues/:issueId | same (owner, raiser or job lead; 404 otherwise) |
| POST | /field/issues/:issueId/resubmissions | evidence.correct |
| POST | /field/issues/:issueId/escalations | evidence.raise_issue |
| POST | /field/tasks/:taskId/compliance-holds | evidence.raise_issue |

## Rules

- Display statuses: `waiting_for_assignee` (DB open), `resubmitted`, `compliance_hold` (active hold or a
  correction under assessment), `closed` (resolved), `cancelled`, `draft`.
- A correction returns only the named slots and attempt; accepted work is never returned
  (`ACCEPTED_WORK_PROTECTED`); overlapping active issues are refused (`ISSUE_EXISTS`).
- Resubmissions are new attempts linked to the issue (never overwrite); accepting one accepts that
  attempt's pending items. Independent review: whoever captured or resubmitted the work cannot accept or
  approve it (`companies.settings.independentReviewRequired`, `roles.separationOfDutiesPairs`).
- Compliance holds put the task and job on hold (`statusBeforeHold`); `accept_records` releases the hold
  and clears the gate; `mark_eligibility_unresolved` releases the job hold but keeps approval blocked.
- Reasons come from the `review.correctionReasonCodes` setting; due time defaults from
  `review.correctionDefaultDueHours`.
- Notifications: `correction_request` to the assignee (in-app + chosen channels), `resubmission_received`
  to the reviewer, `job_decision` to the team on approval; holds notify compliance assessors in-app.

## Extension

`ReadinessService.registerCheck(name, (tx, job) => Promise<ReadinessOpenItem[]>)` adds an approval gate
from another module (signatures, documents). A failing check blocks approval with "Approval check unavailable".
