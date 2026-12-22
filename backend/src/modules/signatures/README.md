# signatures module (MODULES row 25)

Job declarations and signatures: C16, C43 and UI-CA-07 in the Company Admin portal, M17/M18/M37 in the field app, and the public customer signing page API (`/signing/:token/*`, used by M19–M21, M39–M41 and M54).

## Rules

- **Declarations.** A declaration is issued lazily for each signer role once the job is beyond draft and not cancelled. The roles are each assigned professional role (`job_team`, active) plus the customer.
  - The wording, consent text and consent version are copied from the role's **published** `declaration_templates` row into a frozen snapshot.
  - The document hash is the SHA-256 of the canonical snapshot JSON.
  - If a role has no published wording, the role reports `wordingConfigured: false` ("Declaration wording not configured") and cannot sign. The module never invents wording.
- **Requests.** Each assigned professional gets one request, so two installers give two rows, plus one request for the customer. Professionals sign in the app (`in_app`). Signing order is installer, designer, electrician, then the customer.
- **Professionals first.** Customer links, handover and signing are refused until every professional declaration is signed, unless an exception is approved. Company endpoints answer `409 PROFESSIONAL_SIGNATURES_OUTSTANDING`; field and public endpoints answer `409 CUSTOMER_LOCKED`. Both carry `{waitingFor}`.
- **Order exceptions.** Reason codes come from the setting `signing.orderExceptionReasonCodes`. When it is null, the API returns `422 EXCEPTIONS_NOT_CONFIGURED`.
  - Approve, reject and revoke need `signatures.approve_exception` plus step-up.
  - A person can never approve their own request.
- **Material change (T08).** Each read or write runs a lazy sync, the designer review (M25) included. The 15-minute `signatures.sync` cron runs the same sync. When a current declaration's `jobVersion` is older than `jobs.material_version`, the sync does the following:
  - supersedes the declaration, linking it to the `job_material_changes` row;
  - invalidates its requests and valid signatures;
  - revokes live links with reason `material_change`;
  - revokes pending or approved exceptions;
  - issues v{n+1} declarations and requests, setting `superseded_by_request_id`.

  Public and field signing commit this sync in its own transaction before the action. This way a 409 response does not roll back the invalidation.
- **Links.**
  - The raw token is 32 random bytes (base64url); only its SHA-256 is stored.
  - Remote links last a lifetime picked from `signing.linkTtlOptionsHours`, capped by `signing.linkTtlMaxHours`.
  - Sends are limited per hour by `signing.linkSendsPerHour`.
  - A new link or handover revokes the request's live token (`resend`).
  - Use sets `used_at` and `consumed_for`. A second use gets `410 LINK_USED`.
  - The link is sent through the outbox (`message.send`, template `signature_request`) with the link variable sealed.
- **OTP and session.**
  - One-time codes are 6 digits, stored as hashes. Expiry, send limits, resend wait and attempt limits come from `signing.otp*`.
  - On the last failed attempt the token is locked: `locked_at` is set, it is revoked as `locked`, and the API returns `410 LINK_LOCKED`.
  - A correct code starts a restricted session: an HttpOnly, SameSite=Strict cookie `solara_signing` scoped to `/api/v1/signing/{token}`. Idle and absolute limits come from `signing.session*Minutes`.
  - Handover and preview tokens are pre-verified.
- **Signatures.**
  - A signature stores the vector strokes (at most 3,000 points), the rendered PNG (≤ 90,000 base64 characters; magic bytes checked; stored under the tenant prefix with a SHA-256), consent version and text hash, document hash, job version and server time.
  - Customer signatures also store IP and user agent.
  - Handover signatures also store the witness and device.
  - The minimum ink comes from `signing.signatureMinInk`.
  - Signature rows are immutable (database trigger).
- **Professional credential.** The `job_team` credential status must be verified or not required. A linked credential must be verified and not expired on the installation date, otherwise the API returns `403 CREDENTIAL_INVALID`. The credential snapshot is recorded in the audit entry.
- **Renewal.** `POST /signing/:token/renewal-requests` is `@Public`, because it must accept expired, revoked and unknown tokens, which the core resolver rejects.
  - It always answers 202 with no body.
  - It is rate-limited per request per day and per IP per hour (the IP is stored as an HMAC).
  - It notifies the lead installer and company admins. It never sends a link by itself.
- **Isolation.**
  - Company endpoints require a company session; others get `403 COMPANY_SESSION_REQUIRED`.
  - `/field/*` requires a field session (`403 FIELD_SESSION_REQUIRED`) and membership of the job team; everyone else gets 404.
  - The assigned scope only sees jobs the member is on.
  - Responses carry no coordinates, so no location access log is written. Declaration PDFs are logged in `file_access_log`.

## Shared changes this module relies on (not made here)

- `isSecretVariable` does not match `signing.link`, so the module enqueues `message.send` itself with the link sealed.
- There is no customer one-time-code template. Codes use `auth.mfa_code`, which only carries `{{code}}`. A `signing.verification_code` customer template is needed.
- There is no signed-copy template. `copySentToMasked` is null and the page says "Ask your installer for a copy".
- The jobs module does not publish `job.material_changed`. The lazy sync and the cron cover this.
