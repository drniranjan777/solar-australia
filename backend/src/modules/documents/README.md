# documents

Job documents (docs/MODULES.md row 26; company-admin-2 C17, C34, UI-CA-08; field-app-2 M36, M52; BRD p10 Documents, p13 file safety).
Solara records and reviews documents that someone else issued, such as CES forms and STC forms. It never issues or changes a certificate.

## Routes

| Route | Permission | Screen |
| --- | --- | --- |
| `GET /jobs/:jobId/documents?group=` | documents.read | C17 list, group counts, DOC-01/DOC-02 requirement state, upload limits |
| `POST /jobs/:jobId/documents/uploads` | documents.upload | C17 step 1: open a direct upload. Send an `Idempotency-Key` to resume the same upload |
| `POST /jobs/:jobId/documents/uploads/:uploadId/resume` | documents.upload | fresh signed URLs for the parts still missing |
| `POST /jobs/:jobId/documents` (`@Idempotent`) | documents.upload | C17 step 3 and C34 upload mode: verify and register a version |
| `GET /jobs/:jobId/documents/:documentId` | documents.read | C34 record, versions, submitter options, allowed actions |
| `GET /jobs/:jobId/documents/:documentId/file` | documents.read | signed link (documents.downloadUrlMinutes), written to `file_access_log` |
| `PATCH /jobs/:jobId/documents/:documentId/review` | documents.review | C34 "Save review" |
| `GET /documents` | documents.read | UI-CA-08 list with group tabs, status, uploader, date and search filters |
| `GET /documents/missing` | documents.read | UI-CA-08 "Missing" tab |
| `GET /field/jobs/:jobId/documents` | documents.read (field session, on the job team) | M36 document sheet |
| `POST /field/jobs/:jobId/documents/uploads` and `.../resume` | documents.upload (field) | M52 step 1. `clientDocumentId` is the idempotency key |
| `POST /field/jobs/:jobId/documents` | documents.upload (field) | M52 register. A replay with the same `clientDocumentId` returns the same document |
| `GET /field/documents/:documentId/download-url` | documents.read (field) | in-app viewer link, logged with the device |

Access rules:
- Another company's job or document returns 404.
- With the "assigned" scope of the route's permission, the member must be on the job team; otherwise the route returns 404.
- `/field/*` refuses company sessions (`403 FIELD_SESSION_REQUIRED`) and always needs a place on the job team.
- Field users may upload CES forms and other files. STC forms come from the office (`403 GROUP_NOT_ALLOWED`).

## Rules

- **Upload limits**:
  - Uploads go through `UploadSessionsService` with purpose `document`.
  - Allowed types and size come from the `documents.allowedMimeTypes` and `documents.maxSizeMb` settings.
  - Registration checks the size, the SHA-256 and the magic bytes against the upload session.
  - The same file (same SHA-256) cannot be added to a job twice: `409 DUPLICATE_FILE`, with the existing file name and version in `details`.
- **Versions**:
  - A new CES form or STC form continues the latest series of its group on the job (v1, v2 and so on).
  - An "Other" file starts a new series unless `replacesDocumentId` is given.
  - File columns cannot change once written (database trigger). A correction is always a new version.
- **File safety check**:
  - Runs through the `document.scan` outbox topic.
  - Re-reads the stored object and re-checks its SHA-256.
  - Blocks the EICAR test signature and PDFs with active content (JavaScript, launch actions, embedded files, rich media).
  - A blocked file shows as "Blocked", cannot be opened or reviewed, and the uploader is notified. Storage errors are retried; the last attempt records `failed`.
- **Review (C34)**:
  - Sets the group, certificate reference, issue date and submitter.
  - CES forms need a reference (3–60 characters) and an issue date that is not in the future.
  - Sets the default version and the outcome.
  - "Default = yes" unsets the group's previous default and supersedes it, along with older versions of the series. Their review queue items are resolved.
  - **Accepted**: records a `review_decisions` row and accepts DOC-01/DOC-02 when the default is accepted.
  - **Returned**:
    - Needs a 10–500 character reason and records a `review_decisions` row.
    - Opens an AUD- correction (`review_issues`, `document_incorrect`, due after `review.correctionDefaultDueHours`) for the uploader on the DOC task when the job has one.
    - Notifies the uploader.
    - The next upload in the series marks the correction as resubmitted.
- **Locks**:
  - A cancelled job refuses uploads and reviews (`DOCUMENTS_LOCKED`).
  - So does an approved or exported job, and so does a version with `locked_at` set (`DOCUMENT_LOCKED`).
  - Superseded versions are read-only.
- **Audit**:
  - Recorded actions: `document.upload_started`, `document.uploaded`, `document.scan_passed` / `document.scan_blocked`, `document.accepted` / `document.returned` / `document.updated`.
  - Each audit entry stores the before and after metadata.

## Tests

- `test/documents.e2e-spec.ts`, with helpers in `test/support/documents.ts`.
- `document-rules.spec.ts` (unit).
