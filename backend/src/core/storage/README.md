# Storage (`src/core/storage`)

Private object storage for evidence, signatures, documents, credentials and generated packs
(BRD p8-p9, p13; T05). Every tenant file lives under `companies/{companyId}/...`; nothing is public.
Files are reached only through short-lived signed URLs, issued after an access check that the caller
logs in `file_access_log`.

| File | Purpose |
| --- | --- |
| `storage.service.ts` | `StorageService` (global, from `CoreModule`): keys, objects, signed downloads, direct uploads, verification |
| `upload-sessions.service.ts` / `upload-sessions.module.ts` | `UploadSessionsService`: lifecycle of `upload_sessions` / `upload_session_parts` |
| `local-storage.driver.ts` | Local disk driver (`STORAGE_DRIVER=local`: development, tests, single server) |
| `s3-storage.driver.ts` | S3 driver (`STORAGE_DRIVER=s3`), AWS SDK v3 loaded on first use |
| `files.controller.ts` | Local driver endpoints: `GET /files/:token`, `PUT /files/direct-uploads/:token` |
| `content-type.ts` | Magic-byte detection (JPEG, PNG, WebP, HEIC/HEIF, PDF) |
| `local-tokens.ts` | HMAC tokens behind local signed URLs (separate keys for downloads and uploads) |

## Keys

```ts
StorageService.companyKey(companyId, 'evidence', jobId, assetId); // companies/{companyId}/evidence/...
StorageService.platformKey('catalogue', 'imports', id);           // platform/...
StorageService.assertTenantKey(companyId, key);                    // 403 TENANT_KEY_MISMATCH outside the prefix
```

Keys are checked by `assertSafeKey` (letters, digits, `/ _ . -`; no `..` or `//`). Store the key on the
record; never accept a key from a client.

## Objects and downloads

```ts
await storage.put(key, buffer, { contentType });            // → { sha256, size }  (server-generated files)
await storage.getBuffer(key) / getStream(key) / head(key) / delete(key);
await storage.signedDownloadUrl(key, { expiresInSeconds, filename, disposition: 'inline' | 'attachment', contentType });
// → { url, expiresAt }. Default lifetime SIGNED_URL_TTL_SECONDS (300); clamped to 1 s – 7 days.
```

Use the lifetime settings of the screen (`storage.signedUrlMinutes`, `documents.downloadUrlMinutes`,
`evidence.previewUrlTtlSeconds`). Check access and write `file_access_log` before issuing a link.

## Direct uploads (client → storage)

Clients send bytes straight to storage; the API never proxies large files with the S3 driver.

```ts
// Single request (files up to uploads.singlePartMaxBytes):
await storage.presignPut(key, { contentType, contentLength, sha256Hex, expiresInSeconds });
// → { method: 'PUT', url, headers, expiresAt }. The client must send exactly `headers`.

// Resumable multipart (larger files; parts of uploads.partSizeBytes, last part shorter, 1–10,000 parts):
const uploadId = await storage.createMultipartUpload(key, { contentType });
await storage.presignPart(key, uploadId, partNo, { maxBytes, expiresInSeconds }); // → { url, headers: {} }
await storage.listParts(key, uploadId);                    // → [{ partNo, size, etag }]  (resume)
await storage.completeMultipartUpload(key, uploadId, [{ partNo, etag }, ...]);    // 1..n, no gaps
await storage.abortMultipartUpload(key, uploadId);

// Read back what is really stored:
await storage.inspectObject(key);   // → { size, sha256, detectedContentType } | null
await storage.verifyObject(key, { expectedBytes, expectedSha256, declaredContentType, allowedContentTypes });
// → { ok: true } | { ok: false, errorCode: SIZE_MISMATCH | CHECKSUM_MISMATCH | CONTENT_TYPE_REJECTED | PART_MISSING, message }
```

Both drivers honour the same contract (`storage-drivers.spec.ts`):

| | S3 | Local |
| --- | --- | --- |
| Single PUT URL | Presigned `PutObject`; signs `Content-Type`, `Content-Length`, `x-amz-checksum-sha256`, `x-amz-server-side-encryption: AES256` | `PUT {PUBLIC_API_URL}/{API_PREFIX}/files/direct-uploads/{token}`; token fixes key, size, type, SHA-256, expiry |
| Wrong size / hash / type | Rejected by S3 (signature or `BadDigest`) | 422 `SIZE_MISMATCH` / `CHECKSUM_MISMATCH` / `CONTENT_TYPE_REJECTED`, nothing kept |
| Part URL | Presigned `UploadPart` | Same endpoint; part stored under `.multipart/{uploadId}/` until completion |
| Response | `200`, `ETag` header | `200`, `ETag` header and `{ etag, size }` |
| Download URL | Presigned `GetObject` with response disposition | `GET /files/{token}` (`Cache-Control: private, no-store`, `nosniff`) |

The local endpoints are `@Public()`: the HMAC token is the authorisation, and they answer 404 when
`STORAGE_DRIVER=s3`. Upload and download tokens use different keys, so neither can be replayed as the
other.

### S3 bucket configuration (deployment)

* Block all public access; default encryption SSE-S3 (or SSE-KMS); versioning recommended.
* CORS for the admin and field origins: methods `PUT, GET, HEAD`; allowed headers `content-type`,
  `x-amz-checksum-sha256`, `x-amz-server-side-encryption`; exposed header `ETag`.
* Lifecycle rule: abort incomplete multipart uploads after 2 days (backstop for `expireStale`).
* The API role needs `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:ListMultipartUploadParts`,
  `s3:AbortMultipartUpload` on `arn:aws:s3:::{bucket}/companies/*` and `/platform/*`, and `s3:ListBucket` on the
  bucket (without it S3 answers 403 instead of 404 for a missing file).
* Steps for the owner: `docs/deployment/S3_SETUP.md`.

## Upload sessions (`UploadSessionsService`)

Import `UploadSessionsModule` in the feature module (it is not part of `CoreModule`), then inject
`UploadSessionsService`. Every method takes the caller's transaction (`db.tx`), so tenant RLS applies and
the session change commits with the caller's record and audit entry.

```ts
const owner = { companyId, userId, deviceId };            // only this user may use the session

// 1. Open (idempotent on (companyId, idempotencyKey); evidence uses the client asset id).
const plan = await uploads.open(tx, owner, {
  idempotencyKey: clientAssetId, purpose: 'evidence',     // evidence | document | signature | credential
  contentType: 'image/jpeg', sizeBytes, sha256,           // sha256 computed on the device at capture
  fileName, jobId, jobTaskId, deviceQueuedAt,
  recoveryGrantId,                                         // only for capture source recovery_upload
  keyParts: ['evidence', jobId],                          // object key: companies/{c}/evidence/{jobId}/{uploadId}
});
// plan: { uploadId, status, mode: 'single' | 'multipart', partSize, partCount, expiresAt, resumed,
//         single: PresignedRequest | null, parts: [{ partNo, sizeBytes, url, headers, expiresAt }], uploadedParts }

// 2. Client sends the bytes. After a dropped connection or expired URLs:
await uploads.resume(tx, owner, uploadId);                 // fresh URLs for the parts still missing

// 3. Complete: joins parts, reads the object back, verifies size + SHA-256 + magic bytes.
const state = await uploads.complete(tx, owner, uploadId, { parts, clientAttemptCount, clientLastErrorCode });
uploads.assertVerified(state);                             // 422 with the failure code otherwise
//    (call assertVerified after the transaction commits if the failed state must be kept)

// 4. Link the verified file to the record created from it (once):
await uploads.consume(tx, owner, uploadId, evidenceAssetId);

await uploads.get(tx, owner, uploadId);
await uploads.abort(tx, owner, uploadId, reason);
await uploads.expireStale(tx);                              // UploadSessionExpiryJob, hourly: open sessions past expires_at → expired
```

Rules enforced here:

* Allowed types and size: evidence `uploads.evidenceAllowedMimeTypes` / `uploads.evidenceMaxBytes`;
  documents `documents.allowedMimeTypes` / `documents.maxSizeMb`; signature and credential uploads must
  pass `allowedContentTypes` and `maxBytes` explicitly (no defaults are invented).
* Single PUT up to `uploads.singlePartMaxBytes`, otherwise multipart with `uploads.partSizeBytes`
  (grown if the file would need more than 10,000 parts). URL lifetime `uploads.urlTtlMinutes`;
  session lifetime `uploads.sessionTtlHours`.
* Re-opening with the same key and the same file returns the same session (`resumed: true`, retry
  count + 1); a different file under the key is `409 IDEMPOTENCY_KEY_REUSED`. A failed, aborted or
  expired session restarts from the beginning and keeps its last error for support (S20). This includes
  an unfinished session past `expires_at` that the hourly sweep has not closed yet: its parts are removed
  first. `resume` and `complete` still answer `409 UPLOAD_EXPIRED`; the client then opens again.
* Completion errors: `422 UPLOAD_INCOMPLETE` (missing parts, listed), `409 PART_CHANGED`,
  `409 UPLOAD_EXPIRED`, `409 UPLOAD_CLOSED`. A failed verification sets `status = failed` with
  `last_error_code` and deletes the object, so a rejected file is never served.
* Recovery uploads require an active, unexpired `evidence_recovery_grants` row for the same person,
  device and (when set) job, below `max_assets` (`403 RECOVERY_NOT_AUTHORISED`,
  `422 RECOVERY_LIMIT_REACHED`). The evidence module increments `uploaded_count` when it registers
  the asset.
* `client_attempt_count` (only grows) and `client_last_error_code` record device-side retries
  (BRD p2 pilot measure), apart from paid units.

Server timestamps are authoritative; the service never alters capture data. Evidence assets are created
by the evidence module from a verified session and are immutable afterwards.

## Tests

* `content-type.spec.ts`, `storage-drivers.spec.ts`: driver contract for local and S3 (in-memory S3
  behind a real `S3Client`, so SigV4 presigning runs offline).
* `test/storage.e2e-spec.ts`: sessions end to end through the HTTP upload endpoint (single, multipart
  resume, type mismatch, limits, expiry).
