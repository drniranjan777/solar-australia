# Evidence module (MODULES row 23)

This module captures and stores field evidence: attempts, original uploads, capture metadata, serials, review decisions, originals exports and recovery grants.

## Integrity rules

- **Server time is authoritative.** The device capture time, the GPS fix (lat/lng/accuracy/provider/age) and the device distance are stored exactly as captured.
- **Distance is computed on the server.** `capture-rules.ts#evaluateLocation` measures the geodesic distance to the site pin version that applied at capture. It uses `field.siteRadiusM`, `field.accuracyLimitM` and `field.maxFixAgeSeconds`, which `task_definitions.location_policy` can override. A location result never blocks a capture. A result other than `ok` queues a `location_flag` review item, and accepting that capture needs a reviewer note of 10–500 characters.
- **Camera only.** `captureSource` must be `in_app_camera`, or `recovery_upload` with an active recovery grant. Anything else is refused with 422 `CAMERA_ONLY`.
- **Content hashing.** Originals are SHA-256 hashed by the upload pipeline (`UploadSessionsService`). The server hash is stored as `sha256` and the device hash as `deviceSha256`. Originals are never changed. The metadata-free delivery copy (EXIF, APP13 and COM segments stripped by `media.ts`) is a separate object.
- **Corrections create new records.** Corrections, retakes and rescans create new assets and attempts. An accepted capture is superseded, never overwritten.
- **Offline conflicts.** A capture whose job version, template version, assignment or task state changed (and every recovery upload) gets 202 `restricted_review`. It is held out of acceptance until a reviewer releases it with a reason.

## Endpoints

### Company

All company routes respect jobs.read scope: a job outside it returns 404. A member without the evidence permissions gets 403.

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /jobs/:jobId/evidence` | review / return / view_original | C13 gallery (cursor, 24 per page) |
| `GET /jobs/:jobId/evidence/serial-register` | same + jobs.read | Serial data for C11 |
| `GET /jobs/:jobId/evidence/:assetId` | same | C14/C39/C41/C42 viewer |
| `GET /jobs/:jobId/evidence/:assetId/file?variant=` | same | `original` needs `evidence.view_original` |
| `POST /jobs/:jobId/evidence/:assetId/decisions` | `evidence.review` | accept / flag / release, `expectedVersion` |
| `POST /jobs/:jobId/evidence/bulk-decisions` | `evidence.review` | Accepts only items that need no note |
| `POST /jobs/:jobId/evidence/serials/:serialId/decisions` | `evidence.review` | accept / reject / release |
| `POST\|GET /jobs/:jobId/evidence/exports`, `GET …/:exportId`, `GET …/:exportId/file` | `evidence.view_original` | ZIP of originals plus metadata.csv |
| `GET /evidence-review` | review / return | UI-CA-06 |
| `GET\|POST /evidence/recovery-grants`, `POST …/:grantId/revoke` | `evidence.recover` | Create needs step-up |

### Field

Field routes need `evidence.capture` and a field session, and cover assigned work only.

`POST /field/tasks/:taskId/attempts`, `POST /field/tasks/:taskId/attempts/:attemptId/submit`, `POST /field/uploads`, `GET /field/uploads/status`, `GET /field/uploads/:uploadId`, `POST /field/uploads/:uploadId/complete|abort`, `POST /field/tasks/:taskId/assets` (201, or 202 for restricted review), `GET /field/assets/:assetId`, `POST /field/tasks/:taskId/capture-events`, `GET /field/serials/duplicate-check`, `POST /field/tasks/:taskId/serials`, `GET /field/recovery-grants`.

## Logging

- Every response that carries coordinates, maps or distances calls `AccessLogService.record()` (BRD p14-39).
- Every signed link to a preview, an original or an export is written to `file_access_log`.

## Events

- **Outbox topics:**
  - `evidence.submitted` and `evidence.decided`. Other modules listen through `EvidenceService.subscribe()`, because the outbox allows one handler per topic.
  - `evidence.asset.variants` builds the delivery copy.
  - `evidence.export.build` builds the archive.
- **Exports for other modules:**
  - `EvidenceService`: `openAttempt`, `submitAttempt`, `slotStatus`, `refreshTask`, `decideAsset`, `bulkAccept`, `decideSerial`, `subscribe`.
  - `EvidenceQueryService`: `gallery`, `viewer`, `serialRegister`, `evidenceReview`.
