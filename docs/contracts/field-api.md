# Field app API contract (canonical)

Every `/field/*` endpoint the Solara Flutter app (Phase 4) calls, across the backend modules that own them: field
(jobs, package, check-ins, site reviews, hand-off), evidence (attempts, uploads, assets, serials), review (returned
items, holds), documents, signatures and notifications. Sign-in, refresh, devices and profile are in
[auth.md](auth.md). Where a screen spec (field-app-1.md, field-app-2.md) names a different path or field, **this
contract wins**; the screen behaviour, copy and states in the specs still apply. Swagger (`/api/docs`, tags
"Field jobs", "Field evidence", "Field issues", "Field documents", "Field signatures", "Field notifications") holds
the exact schemas.

Base path `/api/v1`. All bodies are JSON unless stated. Errors use the standard body
`{ statusCode, code, message, fieldErrors?, details?, requestId }`.

## 1. Sessions, headers and access

| Header | When | Notes |
| --- | --- | --- |
| `Authorization: Bearer <access JWT>` | every call | Field session from `POST /auth/login` with `surface: "field"` and a `device` (auth.md). The session carries the device id used on every record below. |
| `Idempotency-Key: <uuid>` | every `POST` marked *idem* | One key per user intent, reused on retry. Same key + same body replays the stored response; same key + different body is 409 `IDEMPOTENCY_KEY_REUSED`; a repeat while the first is running is 409 `IDEMPOTENCY_IN_PROGRESS`. Kept 24 h per actor. |
| `If-None-Match: "<etag>"` | `GET /field/jobs/:jobId/package` | 304 with the same `ETag` when the cached package is current. |

Access rules (field-app-1 §0.5):

- **Field sessions only.** A company (web) or platform session gets **403 `FIELD_SESSION_REQUIRED`** on every route
  in this contract, including routes whose permission is shared with the web (`jobs.read`, `documents.*`,
  `customers.contact_details`). App-only permissions (`evidence.capture`, `evidence.raise_issue`, ...) are refused by
  the guard with 403 `PERMISSION_DENIED` before that.
- **Assigned work only.** A job is visible when the caller has an *active* `job_team` row (dispatched and not
  removed, for the caller's own membership) on a job that has left draft — the same rule on every module's field
  routes (`field-access.ts` `loadFieldJob` / `isActiveFieldMember`: jobs, documents, signatures, evidence, issues). Unknown ids, malformed ids, other companies' jobs and jobs the caller is not on are all **404** — the API
  never confirms that a job exists. A known job the caller may not act on is 403 with a stable code
  (`NOT_FIELD_LEAD`, `NOT_ASSIGNED_TASK`, ...).
- **Location reads are logged** (BRD p14-39): every response that carries coordinates, a map centre or a distance
  writes `location_access_log` with the endpoint, purpose and device (job detail, package, check-in, site review,
  evidence asset detail, signatures with a fix).

## 2. Offline synchronisation rules

1. **Client ids make every mutation idempotent.** Each queued mutation carries a UUID generated on the device
   when the user acted (`clientCheckInId`, `clientRequestId`, `clientSubmissionId`, `clientAttemptId`,
   `clientAssetId`, `clientSerialId`, `clientDocumentId`, `clientSignatureId`, `clientResubmissionId`). The database
   holds a unique index per company on each, so a replay after a lost response — even days later, after the
   `Idempotency-Key` expired — returns the original record (`replayed: true` where the response has it) and never
   creates a second one. Reusing a client id for a different job or user is 409 `CLIENT_ID_IN_USE`.
2. **Send `Idempotency-Key` too** (any UUID; reuse it on retry) so in-flight duplicates collapse at the edge.
3. **Server time is authoritative.** Device time, time-zone offset, GPS fix and connectivity are stored exactly as
   captured; distances and thresholds are recomputed on the server. Call `GET /field/time` before arrival and capture
   to measure drift; send `clockDriftS` when known. Drift beyond `field.clockDriftToleranceSeconds` is flagged, never
   blocking.
4. **Revisions.** `materialVersion` (send back as `jobVersion`) changes when the office changes material job data;
   `packageVersion` changes when anything in the offline package changes. Compare the list/detail values with the
   cached package; a mismatch means "Updated job details available" (§0.6). Actions recorded against an older
   revision are accepted and flagged (`job_version_changed`) for the office; they are not rejected.
5. **Order of a queued capture**: open attempt → start upload → PUT parts → complete upload → register asset (or
   serial) → submit attempt. Check-ins and site reviews are independent of uploads. The hand-off must be sent last:
   it re-validates against what the server holds, so the app should drain its queue first (`queueCount` in the device
   summary is stored for the office).
6. **Corrections create new records**; nothing the field app sent is ever overwritten (check-ins, site review
   requests, submissions and package downloads are append-only; a new submission supersedes the previous one).
7. **Upload retries** (BRD p2-46): send `clientAttemptCount` and `clientLastErrorCode` with
   `POST /field/uploads/:uploadId/complete`; they are stored on the upload session and reported separately from paid
   units.
8. **Expired uploads are not refusals.** An upload session lives for `uploads.sessionTtlHours`. After that, or once
   it was closed, `GET /field/uploads/:uploadId` and `…/complete` answer 409 `UPLOAD_EXPIRED` or `UPLOAD_CLOSED`, or
   a `status` of `expired`, `aborted` or `failed`. Forget the stored upload and its parts, and call
   `POST /field/uploads` again with the same `clientAssetId` and file: the session restarts from the first part
   (`resumed: true`, the same `uploadId`). The same person and the same file are still required. Never hold evidence
   for these codes.

## 3. Field jobs (module `field`)

### `GET /field/time` — authenticated field session
`{ serverTimeUtc }`. Used for the clock-drift check (§0.8). 403 `FIELD_SESSION_REQUIRED` for web sessions.

### `GET /field/me` — authenticated field session (M24, M02, M42)
`{ credentials[]{credentialId, type, typeLabel, number, scopeLabel, state, validTo (YYYY-MM-DD) | null, status},
credentialsRequired, credentialStatus, credentialExpiresOn, settings{offlineSessionMaxHours, localPurgeDays, upcomingDays,
completedDays, prepareOfflineMaxJobs, minAppVersion | null, documentMaxBytes, documentMimeTypes[]}, locationNotice{version} }`. Only the caller's own current
credentials (superseded and revoked ones are left out); `status` is `verified, expiring, expired, pending, rejected`, with
the "expiring" window of the company or platform. `credentialStatus` sums up the credentials the caller's roles need
(`verified, expiring, expired, pending, missing, not_applicable`). Name, roles and permissions come from `GET /auth/me`.
403 `FIELD_SESSION_REQUIRED` for web sessions.

### `GET /field/home` — `jobs.read` (M03)
`{ date, timezone, user{firstName, initials}, counts{jobsToday, openCorrections, unreadNotifications}, priority, upNext[] }`.
`priority` is today's first open job with `progress{complete, applicable, percent}`, `status` chip
`{code,label,tone,icon}`, `nextAction{type: check_in|resubmit|capture|handoff|none, label, taskId, issueId}` and the
caller's visit; `upNext` lists the next three upcoming jobs with `startLocal` ("17 Dec • 08:00 AEDT"). Dates and times
are in the company time zone.

### `GET /field/jobs?scope=today|upcoming|completed&q=&cursor=&limit=` — `jobs.read` (M22, M42, M43)
Assigned jobs only. `today`: booked visits today (visit members, or every visit without named members) or the
installation date when the job has no visits. `upcoming`: tomorrow to today + `field.upcomingDays` for jobs still in
field work. `completed`: submitted, in review, approved or exported in the last `field.completedDays`. `q` matches job
number, name, street, suburb or customer. Cursor paging (`limit` 1–50, default 20; `nextCursor` opaque).
Item: `{ jobId, jobNumber, name, visit, installationDate, address{line, full, street, suburb, state, postcode},
jobType, jobTypeLabel, customerName, status, fieldStatus, progress, packageVersion, materialVersion, submittedAt }`.

### `GET /field/jobs/:jobId` — `jobs.read` (M04)
Job detail: `site{siteId, address, pin{pinVersionId, versionNo, lat, lng} | null, timezone, accessNote}`, `system`
(kW, kWh, counts), `team[]{userId, memberId, name, initials, jobRoles, roleLabel, isLead}`,
`template{templateVersionId, code, label, versionNo}`, `visit`,
`customerName`, `notes`, `myRoles`, `isLead`, `readOnly`, `progress`, `nextAction`,
`permissions{canCheckIn, canCapture, canRaiseIssue, canSign, canSubmit, canSeeContacts}`. Location read logged.

### `GET /field/jobs/:jobId/package?trigger=assignment_push|job_opened|prepare_offline|app_start` — `jobs.read`
Offline job package (§0.6), `ETag: "p{packageVersion}-m{materialVersion}-{hash}"`, `Cache-Control: private,
no-cache`. Body: `{ schemaVersion: 1, packageVersion, materialVersion, etag, generatedAt, job (= job detail),
captureDefaults{radiusM, accuracyLimitM, maxFixAgeS, clockDriftToleranceS, distanceMismatchM}, equipment[],
tasks[], knownSerials[], myIssues[], signatures[] }`.

- `tasks[]`: every requirement with `code, label, stage, stageLabel, displayOrder, evidenceType, instruction,
  cameraDefault, correctionPolicy, timeSensitive, locationPolicy{required, radiusM, accuracyLimitM, maxFixAgeS}
  (task policy, else platform settings), acceptsBarcode, groupCode, groupLabel, handoffGroup,
  requiredBefore (field_submission|office_approval|final_export), applicability,
  notRequiredReason, requiredQuantity, received, acceptedQuantity, status, state, lockedReason, dependsOn[],
  assignee, subject, equipmentLineId, dueAt, stageClosedAt, isMine, canCapture, captureBlockedReason, openIssue,
  slots[]`. `captureBlockedReason`: `NOT_ASSIGNED_TASK, JOB_NOT_ACTIVE, TASK_NOT_REQUIRED, TASK_ACCEPTED, TASK_ON_HOLD,
  STAGE_CLOSED, DEPENDENCY_UNMET, NOT_CAPTURED_IN_APP`.
- `slots[]`: `{ slotId, slotNo, label, applicability, equipmentLineId, unitNo, moduleNo, subjectMemberId, state
  (missing|received|accepted|flagged|restricted|duplicate|not_required), assetId, serialId, serialValue }`.
- `knownSerials[]`: live serials on the job (normalised) for the offline duplicate pre-check (M12); the server check
  on registration is authoritative.
- `equipment[]`: `{ equipmentLineId, lineNo, category, brand, model, quantity, panelW, acKw, usableKwh, nominalKwh,
  moduleCount, serialUnit, serialPattern }` from the job's product snapshots.

A full download writes `job_package_downloads` (device, member, revisions, trigger) and the location access log; a 304
writes nothing.

### `GET /field/jobs/:jobId/checklist?view=mine|all` — `jobs.read` (M05, M34, M36)
`{ view, jobNumber, templateLabel, member, alertsCount, summary, groups[], nextAction }`. `mine` lists requirements
assigned to (or about) the caller plus the arrival check-in; `all` lists the job. Group: `{ key, label, stage, order,
taskIds, done, required, synced, held, state, tone, icon, timeSensitive, notRequiredReason, lockedReason, issueId }`.
Counts are server-acknowledged; the app overlays its own queue for "saved on this phone".

### `GET /field/tasks/:taskId` and `GET /field/tasks/:taskId/history` — `jobs.read` (M07, M10, M12, M49)
One requirement as in the package plus `jobId, jobNumber, equipmentLine, currentAttemptId`; history is
`attempts[]{attemptId, attemptNo, kind, label ("01 / original"), status, receivedAt, submittedAt, byName,
receivedCount, requiredCount, issueReference, issueReasonCode}`.

### `GET /field/jobs/:jobId/contacts` — `jobs.read` (M33)
`{ job, customer{name, phone, callable}, companyContact, team[] }`. Customer phone only with
`customers.contact_details`; team phones only when the company setting *Share team phone numbers* (C28
`fieldShareTeamPhone`) is on; the account manager's office number is shown to the crew. Phones are
`{ e164, display }` ("0491 570 006"). **404** once the job is approved, exported or cancelled: contact details
are for the crew while the work is open (M33, M43).

### `GET /field/jobs/:jobId/equipment/:lineId` — `jobs.read` (M50, M55)
`{ line, rows[]{key, label, taskId, slotIds, done, required, synced, state, serialValues, isMine, assigneeName} }`.

### `POST /field/jobs/:jobId/check-ins` — `evidence.capture`, *idem* (M06, CHK-01)
```jsonc
{
  "clientCheckInId": "uuid",
  "fix": { "lat": -37.909, "lng": 144.9924, "accuracyM": 6, "fixAt": "…", "fixAgeS": 2, "provider": "gps", "mock": false } | null,
  "locationPermission": "granted|denied|precise_off",   // optional, default granted
  "deviceTime": "2026-12-17T08:36:00+11:00",              // ISO 8601 with offset (required)
  "distanceMDevice": 11.4,                                // optional, device-computed
  "sitePinVersionId": "uuid",                             // pin version the device measured against (from the package)
  "jobVersion": 3,                                        // materialVersion the device held
  "connectivity": "online|offline",
  "clockDriftS": -4,                                      // optional
  "visitId": "uuid"                                       // optional
}
```
`fix.accuracyM` is required but may be `null`: the device had a position and no accuracy for it. It is stored as unknown
and evaluated as low accuracy (`low_accuracy` here, `poor_accuracy` on assets), never as 0 m. An invalid fix is sent as
`fix: null`.

201 `{ checkInId, status, accepted, flags[], distanceMServer, distanceMDevice, radiusM, accuracyLimitM, maxFixAgeS,
withinRadius, accuracyOk, sitePinVersionNo, serverReceivedAt, receivedLocal, jobStatus, replayed }`.

- `status`: `in_range`, `out_of_range`, `low_accuracy`, `stale_fix`, `no_fix`, `mock_location`, or
  `review_requested` (a failing arrival while the caller's site review request for this pin is open, or raised for
  this check-in — M06 Q3). `accepted` is true for `in_range` and `review_requested`.
- `flags`: `out_of_radius, low_accuracy, stale_fix, no_fix, mock_location, clock_drift, distance_mismatch
  (|device − server| > field.distanceMismatchMetres), job_version_changed (older jobVersion or pin version),
  assignment_removed, site_review_pending`.
- Thresholds: the CHK-01 task location policy, else `field.siteRadiusM`, `field.accuracyLimitM`,
  `field.maxFixAgeSeconds`. The distance is geodesic to the pin version the device used.
- A failing arrival is **still recorded (201)**; the app shows M06 "Check-in failed" and offers M09.
- An accepted arrival satisfies CHK-01 (task accepted when in range, submitted when relying on a site review), starts
  the caller's visit and moves an `assigned` job to `in_progress` (first field activity).
- A member removed from the job after the device recorded the arrival offline is accepted for the record with
  `assignment_removed` (never satisfies CHK-01).
- Errors: 400 `VALIDATION_FAILED`; 404; 409 `CLIENT_ID_IN_USE`; 422 `SITE_PIN_NOT_CONFIRMED`, `JOB_NOT_ACTIVE`.

### `POST /field/jobs/:jobId/site-review-requests` — `evidence.raise_issue`, *idem* (M09, M30 site_review)
```jsonc
{ "clientRequestId": "uuid", "reason": "pin_incorrect|gps_unreliable|other", "note": "10–500 characters",
  "fix": { … } , "distanceMDevice": 1101, "sitePinVersionId": "uuid", "deviceTime": "…+11:00",
  "checkInClientId": "uuid of the failed check-in", "connectivity": "online|offline" }
```
201 `{ requestId, issueId, reference ("REQ-07"), status, distanceMServer, serverReceivedAt, replayed }`. Creates the
site review request (append-only, linked to the check-in by `checkInClientId`), a `site_review` review issue with a
REQ- reference, a blocking `field_request` queue item, notifies reviewers (`evidence.review`) and audits
`site_review.requested`. The check-in row is updated with `siteReviewRequestId`. The office resolves it on C40 with
`POST /jobs/:jobId/issues/:issueId/decisions { action: 'resolve_site_review', reason, expectedVersion }`
(`evidence.review`; resolution `corrected` when the site pin version moved since the request, otherwise `no_change`),
which resolves the `field_request` queue items and notifies the raiser (`site_review.resolved`). Errors as for check-ins.

### `GET /field/jobs/:jobId/handoff` — `jobs.read` (M51)
`{ rows[]{key, label, captured, required, synced, heldCount, holdReferences}, otherIncomplete[], openCorrections[],
holds[], lead, isLead, checkedIn, canSubmit, blockedReasons[], submittedAt, review{status, reviewerName},
materialVersion }`. Rows follow the template's hand-off groups (installation stages, panel serials, inverter serials,
battery modules, other). `blockedReasons`: `NOT_FIELD_LEAD, ALREADY_SUBMITTED, JOB_NOT_ACTIVE, NOT_CHECKED_IN,
FIELD_WORK_INCOMPLETE, OPEN_CORRECTION`. Held items are listed and never block.

### `POST /field/jobs/:jobId/field-submissions` — `evidence.capture`, field lead, *idem* (M51 → M56, SYNC-01)
```jsonc
{ "clientSubmissionId": "uuid", "deviceTime": "…+11:00",
  "deviceSummary": { "rows": [{ "key": "panel_serials", "label": "Panel serials", "captured": 12, "required": 12, "synced": 12, "held": 0 }], "queueCount": 0 } }
```
201 `{ submissionId, submittedAt, submittedLocal ("17 Dec 2026 • 13:04 AEDT"), jobStatus, materialVersion, review,
suburb, heldReferences[], rows[], replayed }`. The server re-validates every required field capture against
acknowledged assets and serials, then: supersedes an earlier submission, moves the job to `field_submitted`
(status history, optimistic lock), closes outstanding time-sensitive stage requirements (`stageClosedReason
field_submitted`), marks SYNC-01 submitted (approval readiness counts a submitted SYNC-01 as complete), completes the started visit,
queues `field_submitted` for the reviewer, refreshes the ready-for-approval queue item,
notifies the reviewer (or `evidence.review` holders) and audits `field.submitted`. With `queueCount` above 0 the
notification and the audit summary say how many records on the phone were not received.
Errors: 403 `NOT_FIELD_LEAD`; 409 `FIELD_WORK_INCOMPLETE` (`details.rows`, `details.tasks`), `OPEN_CORRECTION`
(`details.issues`), `NOT_CHECKED_IN`, `ALREADY_SUBMITTED` (`details.submittedAt`), `CLIENT_ID_IN_USE`,
`STALE_VERSION`; 422 `JOB_NOT_ACTIVE`. After a correction the job is `correction` and the lead submits again.

### `GET /field/jobs/:jobId/field-submissions/latest` — `jobs.read` (M56)
The active submission (same shape, `replayed: false`); 404 before the first hand-off.

## 4. Evidence capture (module `evidence`)

All `evidence.capture`, assigned tasks only (403 `NOT_ASSIGNED_TASK`, 404 for jobs the caller is not on).

| Method and path | *idem* | Body / query | Screens |
| --- | --- | --- | --- |
| `POST /field/tasks/:taskId/attempts` | yes | `clientAttemptId, jobVersion?, templateVersionId?, appVersion?, issueId?, reasonText?` → 200 attempt | M07, M10, M16 |
| `POST /field/tasks/:taskId/attempts/:attemptId/submit` | yes | `deviceSubmittedAt?, note?, changeKind?` → 200 | M11, M13 |
| `POST /field/uploads` | yes | `clientAssetId, sha256, sizeBytes, mimeType, taskId?, recoveryGrantId?, deviceQueuedAt?` → 200 signed part URLs, or the asset when already registered. An expired, failed or aborted session of the same file restarts (§2.8) | M14, M45 |
| `GET /field/uploads/status?clientAssetIds=` | — | reconcile acknowledgements after a crash or reinstall | M14, M47 |
| `GET /field/uploads/:uploadId` | — | fresh URLs for missing parts (resume); 409 `UPLOAD_EXPIRED` → start again (§2.8) | M14 |
| `POST /field/uploads/:uploadId/complete` | — | `parts?, clientAttemptCount?, clientLastErrorCode?` → server SHA-256 (422 `CHECKSUM_MISMATCH`); 409 `UPLOAD_EXPIRED`, `UPLOAD_CLOSED` → start again (§2.8). When storage joined the parts but verification failed, calling it again verifies the joined file | M14 |
| `POST /field/uploads/:uploadId/abort` | — | — | M14 |
| `POST /field/tasks/:taskId/assets` | yes | `clientAssetId, clientAttemptId, slotId, kind, uploadId, captureSource (in_app_camera), sha256, deviceCapturedAt, siteTimezone?, fix?, locationPermission?, distanceMDevice?, sitePinVersion?, jobVersion?, connectivity, networkType?, cameraFacing?, width?, height?, mimeType?, clockDriftS?, advisory?, appVersion?` → 201 counted, 202 held for restricted review | M08, M10, M27–M29, M49 |
| `GET /field/assets/:assetId` | — | preview link (access logged) | M08, M11 |
| `POST /field/tasks/:taskId/capture-events` | yes | discarded capture metadata (`Retake`/`Rescan`) | M08, M12 |
| `GET /field/serials/duplicate-check?taskId=&value=&slotId=` | — | job / company / platform duplicate (platform scope carries no identifiers) | M12 |
| `POST /field/tasks/:taskId/serials` | yes | `clientSerialId, slotId, equipmentLineId?, value, decodedValue?, symbology?, decodeMethod, sourceClientAssetId, labelClientAssetId?, correctionReason?, note?, capturedAt` | M12, M50, M55 |
| | | Answer: `serialId, status, formatCheck, duplicateScope, restrictedReason, supersededSerialId, existing, duplicateOf`. `duplicateOf {jobNumber, slotLabel, capturedAtLocal, recordedByName, status}` names the earlier record of the **same company** (`duplicateScope: tenant`); it is null for another company's serial, where only the fact is disclosed. A duplicate on the same job is 409 `DUPLICATE_SERIAL` with `details.existing`. | |
| `GET /field/recovery-grants` | — | active recovery authorisations | M46 |

Camera-only: `captureSource` other than the in-app camera is refused. GPS at capture is evaluated server-side with the
task's policy and never blocks the capture (flags for the office).

## 5. Returned items and holds (module `review`)

| Method and path | Permission | *idem* | Body | Screens |
| --- | --- | --- | --- | --- |
| `GET /field/issues?status=` | any of `evidence.correct`, `evidence.raise_issue`, `evidence.capture` | — | — | M15, M48 list |
| `GET /field/issues/:issueId` | same | — | — (the answer includes `reviewer{name, firstName}?`, `resolvedBy{name}?` and `resolvedAt?`) | M15, M35, M48 |
| `POST /field/issues/:issueId/resubmissions` | `evidence.correct` | yes | `clientResubmissionId, items[], note?` | M16 |
| `POST /field/issues/:issueId/escalations` | `evidence.raise_issue` | yes | `clientRequestId, reasonCode, details` | M15 "No original available" |
| `POST /field/tasks/:taskId/compliance-holds` | `evidence.raise_issue` | yes | `clientRequestId, reasonCode, details, slotIds?, deviceTime?, localSearch?` | M30 |

Site review requests (M09/M30 site review) use §3 above; both produce REQ-/HOLD- issues the office sees in C18.

## 6. Documents (module `documents`)

| Method and path | Permission | *idem* | Body | Screens |
| --- | --- | --- | --- | --- |
| `GET /field/jobs/:jobId/documents?group=` | `documents.read` | — | — | M36 |
| `POST /field/jobs/:jobId/documents/uploads` | `documents.upload` | key resumes | upload metadata + `clientDocumentId` | M52 |
| `POST /field/jobs/:jobId/documents/uploads/:uploadId/resume` | `documents.upload` | — | — | M52 |
| `POST /field/jobs/:jobId/documents` | `documents.upload` | yes | document metadata + `clientDocumentId, taskId?` | M52 |
| `GET /field/documents/:documentId/download-url` | `documents.read` | — | — | M36 viewer |

## 7. Signatures (module `signatures`)

| Method and path | Permission | Body | Screens |
| --- | --- | --- | --- |
| `GET /field/jobs/:jobId/signatures` | any signing permission | — | M17, M37 |
| `GET /field/signature-requests/:requestId` | any signing permission | — (the answer includes `jobId`, `timezone` and `minInk{minStrokes, minPathPx, minBoxWidthPx, minBoxHeightPx}`) | M18, M38, M44, M53 |
| `POST /field/signature-requests/:requestId/signatures` | `signatures.sign_installer` / `_designer` / `_electrician` | signature payload + `clientSignatureId, signedAtDevice?, clientTimezone?, latitude?, longitude?, accuracyM?` | M18, M19 |
| `GET /field/jobs/:jobId/customer-signing/link-options` | `signatures.request` | — (email and mobile are masked without `customers.contact_details`) | M37 |
| `POST /field/jobs/:jobId/customer-signing/links` | `signatures.request` | `clientRequestId?, signatureRequestId?, channel, ttlHours` | M37 |
| `POST /field/jobs/:jobId/customer-signing/handover` | `signatures.request` | `signatureRequestId?` | M17 → M19 (on-device customer signing) |
| `POST /field/signature-requests/:requestId/issues` *idem* | `evidence.raise_issue` or the signing permission of the request's role; signer = caller | `clientRequestId, type: declaration_issue \| design_mismatch, reason?, fields[]?, note (10–500), deviceTime?` → 201 `{issueId, reference (REQ-…), status, requestStatus, serverReceivedAt, replayed}`. `declaration_issue` reasons by role: installer `equipment_details, customer_details, evidence_attribution, other`; designer `equipment_details, design_revision, other`; electrician `electrical_details, equipment_details, other`. `design_mismatch` is the designer's, with `fields` ⊆ `panels, inverter, battery, other`. The request stays pending; reviewers get `signature.issue_reported`; the office answers with `resolve_field_request` (C40). 409 `ALREADY_SIGNED` / `REQUEST_CLOSED` / `CLIENT_ID_IN_USE` | M18, M44, M53, M25 → M30 |
| `GET /field/jobs/:jobId/design-review` | any signing permission; the caller is the job's designer (else 403 `NOT_JOB_DESIGNER`) | → `{jobId, jobNumber, designer{userId, name}, panelLines[{qty, w}], dcKw, inverterAcKw, hasStorage, batteryUsableKwh, jobVersion, designDocument{id, fileName, versionLabel, uploadedAt, sizeBytes}?, signatureRequestId, status, reSignRequired, openMismatchReference}`; declarations are synchronised first, so the request is always the one of `jobVersion`; `reSignRequired` = the caller signed an earlier revision that a job change invalidated and the current one is unsigned → "Re-sign required"; a total is null when any of its lines has no rating, never a partial sum; `designDocument` null → "No design document yet" and the declaration stays disabled | M25 |

The public signing answer (`GET /signing/:token`, M19) carries `hasSolar` and `hasStorage`. When a flag is true and
`solarKw` or `storageKwh` is null, the capacity was not entered and the screen says so.

### What the app may queue offline

Typed in the app as `FieldAction` (`mobile-app/lib/core/sync/field_actions.dart`).

| Queued with the client UUID | Needs a connection |
| --- | --- |
| check-in, site review, photos, serials, attempts | resubmission of a correction (M16) |
| compliance hold, escalation (M30) | professional signature (M18, M44, M53) |
| declaration issue, design mismatch (M18, M25, M44, M53) | secure link (M37), handover and everything in Customer mode (M17, M19–M21) |
| document upload and registration (M52) | field submission (M51) |

Actions that need a connection are never queued. Their client UUID is stored until the API answers, so a repeat after a
lost answer returns the first result. Departure has no endpoint: the server records it with the field submission.

Evidence of an open correction is captured and queued as usual in an attempt that names `issueId`. The app does not submit
that attempt; `POST /field/issues/:issueId/resubmissions` does. If that attempt was closed meanwhile, the app opens a new one
with the same `issueId` before it registers the photo.
A repeat with the same items by the same person returns the first resubmission, also with another `clientResubmissionId`.

## 8. Notifications (module `notifications`)

`GET /field/notifications?category=&unread=&page=&pageSize=`, `GET /field/notifications/unread-count`,
`POST /field/notifications/read-all` (`{ category? }`), `POST /field/notifications/:notificationId/read` — any
authenticated field session (M20, M21, home badge). Field notifications raised by this API: `site_review.requested`
(to reviewers), `signature.issue_reported` (to reviewers), `field.submitted` (to the reviewer); `signature.issue_resolved` (to the signer) and `site_review.resolved` (to the field member who raised the
request) are raised by the office decision. Customer signing codes use the `signing.verification_code` message template.

## 9. Error codes used by the field API

| Code | HTTP | Meaning |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | Body or query invalid (`fieldErrors`). |
| `FIELD_SESSION_REQUIRED` | 403 | Web or platform session on a field route. |
| `PERMISSION_DENIED` | 403 | Role lacks the route permission. |
| `NOT_FIELD_LEAD` | 403 | Only the lead installer may hand off. |
| `NOT_ASSIGNED_TASK` | 403 | Capture on a task assigned to someone else. |
| *(not found)* | 404 | Unknown, other company's or unassigned job, task, line, issue or submission. |
| `CLIENT_ID_IN_USE` | 409 | Client id already used for another record. |
| `ALREADY_SIGNED`, `REQUEST_CLOSED` | 409 | The declaration request is signed or closed (correction requests, signing). |
| `NOT_JOB_DESIGNER` | 403 | Designer review opened by a team member in another role. |
| `COMPANY_SESSION_REQUIRED` | 403 | A field session on a company route (for example the company document routes: use §6). |
| `IDEMPOTENCY_KEY_REUSED`, `IDEMPOTENCY_IN_PROGRESS` | 409 | Idempotency-Key misuse / in flight. |
| `FIELD_WORK_INCOMPLETE` | 409 | Required field captures not on the server (`details.rows`, `details.tasks`). |
| `OPEN_CORRECTION` | 409 | A returned item must be resubmitted first (`details.issues`). |
| `NOT_CHECKED_IN` | 409 | No accepted arrival on the job. |
| `ALREADY_SUBMITTED` | 409 | This job revision was already handed off. |
| `STALE_VERSION` | 409 | The job changed while the hand-off was being written; retry. |
| `UPLOAD_EXPIRED`, `UPLOAD_CLOSED` | 409 | The upload session is past its lifetime or closed; start the upload again (§2.8). |
| `SITE_PIN_NOT_CONFIRMED` | 422 | The site has no confirmed pin (or the pin version is not the site's). |
| `JOB_NOT_ACTIVE` | 422 | The job is not open for field work (cancelled, approved, exported, draft). |
| `CHECKSUM_MISMATCH` | 422 | Uploaded bytes do not match the declared SHA-256. |

## 10. Screen map

| Screen | Endpoints |
| --- | --- |
| M03 Today | `GET /field/home`, `GET /field/notifications/unread-count` |
| M04 Job detail | `GET /field/jobs/:jobId`, `GET /field/jobs/:jobId/package` |
| M24 My profile | `GET /field/me`, `GET /auth/me` |
| M05 / M34 / M36 Checklist | `GET /field/jobs/:jobId/checklist`, `GET /field/jobs/:jobId/documents` |
| M06 Check-in | `GET /field/time`, `POST /field/jobs/:jobId/check-ins` |
| M07–M14, M27–M29, M45–M47, M49 Capture and uploads | §4, `GET /field/tasks/:taskId`, `GET /field/tasks/:taskId/history` |
| M09 / M30 Site review | `POST /field/jobs/:jobId/site-review-requests` |
| M15, M16, M48 Returned items and holds | §5 |
| M17–M19, M37–M39 Signatures | §7 |
| M25 Designer review | `GET /field/jobs/:jobId/design-review`, `GET /field/documents/:documentId/download-url`, `POST /field/signature-requests/:requestId/issues` (`design_mismatch`) |
| M44 / M53 Request a correction, M18 Report incorrect details | `POST /field/signature-requests/:requestId/issues` (`declaration_issue`) |
| M20, M21 Notifications | §8 |
| M22 Jobs list, M42 Upcoming, M43 Completed | `GET /field/jobs?scope=…` |
| M33 Site contacts | `GET /field/jobs/:jobId/contacts` |
| M50, M55 Equipment lines | `GET /field/jobs/:jobId/equipment/:lineId`, §4 serials |
| M51 Hand-off | `GET /field/jobs/:jobId/handoff`, `POST /field/jobs/:jobId/field-submissions` |
| M52 Document upload | §6 |
| M56 Sent to the office | `GET /field/jobs/:jobId/field-submissions/latest` |
| Offline preparation (§0.6) | `GET /field/jobs/:jobId/package?trigger=prepare_offline` with `If-None-Match` |
