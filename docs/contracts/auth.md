# Auth API contract (canonical)

Shared by the backend `auth` module, both web portals (S01, `/recover-access`, invitation pages, C35–C37 security
pages) and the Flutter app (M01, M02, M04/M05 profile, M32 activation, password reset). Where a screen spec names a
different path (`/auth/sessions`, `/field/auth/sign-in`, `/me/security/...`), **this contract wins**; the screen
behaviour, copy and states in the specs still apply.

Base path `/api/v1/auth`. All bodies are JSON. Errors use the standard body
`{ statusCode, code, message, fieldErrors?, details?, requestId }`. Public endpoints are rate-limited
(10 requests/min per IP for credential endpoints) and never reveal whether an account exists.

## Concepts

- **Surface**: `platform` (Super Admin portal), `company` (Company Admin portal), `field` (Flutter app). A session
  belongs to exactly one surface and, for `company`/`field`, one company membership. Switching company or workspace
  creates a new session.
- **Tokens**: access JWT (15 min, `Authorization: Bearer`). Refresh token: opaque, single-use, rotated on every
  refresh; reuse of any rotated token (every rotation is kept in `session_refresh_rotations` for the session's
  lifetime) revokes the whole family and audits `auth.refresh_reuse_detected`. Web only: the token rotated within the
  last 20 seconds by a concurrent refresh from another tab of the same portal (shared cookie) answers 200 with an
  access token and **no** `Set-Cookie`, so the cookie set by the winning request stays current. Field tokens get no grace.
  - Web: httpOnly cookie `solara_rt_platform` / `solara_rt_company`, `Path=/api/v1/auth`, `SameSite=Strict`,
    `Secure` outside development. Refresh/logout calls must send header `X-Requested-With: solara` (CSRF guard).
  - Field: returned in the JSON body, stored by the app in secure storage. `rememberMe=false` → 12 h session,
    `true` → `MOBILE_REFRESH_TTL_DAYS` rolling.
- **Web portals use a password only** (user decision, 22 Dec 2026). `WEB_MFA_ENABLED=false` is the default: web sign-in and
  web invitations never ask for a code, even when the user has an authenticator, and `POST /auth/step-up` takes
  `{ password }` instead of `{ otp }`. `me.session.webMfaEnabled` tells the client which one applies. The field app is not
  affected. The MFA rules below apply to the portals only with `WEB_MFA_ENABLED=true`.
- **MFA**: TOTP (6 digits, 30 s, ±1 step), recovery codes (10 × `xxxx-xxxx`, single use). Required for every web
  portal user (platform and company surfaces) while platform setting `security.adminMfaRequired` is true (default);
  optional for field-only users. Step-up: sensitive platform/company actions require an OTP confirmed within the last
  10 minutes (`STEP_UP_REQUIRED` → call `POST /auth/step-up`).
- **Lockout**: 5 consecutive failures → locked 15 minutes (`ACCOUNT_LOCKED`, 423). Counters reset on success.
  The lock is kept per login on every surface and device, for unknown logins too, so a locked login answers 423 the
  same whether or not an account exists; the per-login-and-device counter stays as an extra layer.
- **Other credential checks** (current password on `password/change`, `mfa/disable` and `invitations/accept` with
  `mode: accept`, and the code on `mfa/disable`): 5 wrong answers within 15 minutes lock these checks for the user
  for 15 minutes (429 `TOO_MANY_REQUESTS`, `details.retryAfterSeconds`); each wrong answer is audited
  `auth.credential_check_failed`.

## Shared response: `AuthResult`

```jsonc
// 200 — signed in
{
  "status": "authenticated",
  "accessToken": "eyJ...",
  "expiresIn": 900,
  "refreshToken": "rt_...",          // field surface only
  "me": Me
}
// 200 — the user has more than one eligible company (company/field surface)
{
  "status": "select_company",
  "selectionToken": "st_...",       // 5 minutes, single use
  "companies": [{ "companyId": "uuid", "code": "AU-042", "tradingName": "Bayline Solar", "status": "active", "roleNames": ["Company Admin"] }]
}
// 200 — password correct, a second factor is needed and no otp was sent (field app two-step flow)
{ "status": "mfa_required", "challengeToken": "ct_..." }
// 200 — signed in to the other portal: the browser must navigate to redirectUrl (single-use code, 60 s)
{ "status": "handoff", "redirectUrl": "http://localhost:5174/auth/handoff?code=..." }
```

`Me` (also `GET /auth/me`):

```jsonc
{
  "user": { "id": "uuid", "email": "ava@...", "firstName": "Ava", "lastName": "Cooper", "initials": "AC", "mobile": "+61412345678", "mfaEnabled": true },
  "surface": "platform | company | field",
  "company": { "id": "uuid", "code": "AU-042", "tradingName": "Bayline Solar", "legalName": "...", "status": "active", "timezone": "Australia/Melbourne", "restricted": false } | null,
  "membership": { "id": "uuid", "jobTitle": "Operations manager", "roles": [{ "id": "uuid", "code": "company_admin", "name": "Company Admin" }] } | null,
  "platformRole": { "code": "platform_owner", "name": "Platform owner" } | null,
  "permissions": [{ "code": "jobs.read", "scope": "company" }],
  "companies": [{ "companyId": "uuid", "code": "AU-042", "tradingName": "Bayline Solar", "status": "active" }],
  "session": { "id": "uuid", "expiresAt": "ISO", "stepUpUntil": "ISO | null", "idleMinutes": 30 },
  "terms": { "required": false, "pending": [{ "id": "uuid", "kind": "terms_of_use", "title": "Solara terms of use", "versionNo": 2 }] },
  "environment": "development | staging | production",
  "timezone": "Australia/Melbourne"   // company time zone, or the platform.timezone setting for platform sessions
}
// company also carries "subscriptionEndedOn": "YYYY-MM-DD | null" (expired companies: last day of the latest subscription)
// user.email and membership.roles[].code are nullable (field-only identities, custom roles)
```

## Endpoints

| Method & path | Auth | Body → Response |
|---|---|---|
| `POST /auth/login` | public | `{ login, password, otp?, surface, clientApp?, companyId?, rememberMe?, device? }` → `AuthResult`. `login` = email or Australian mobile. `clientApp` (`super-admin`/`company-admin`/`website`; the website never gets a session or cookie, always `handoff`) lets the API answer `handoff` when `surface` belongs to the other portal. `device` required for `field`: `{ installationId, platform: ios|android, model?, osVersion?, appVersion?, pushToken? }` |
| `POST /auth/mfa/verify` | public | `{ challengeToken, code? , recoveryCode? }` → `AuthResult` |
| `POST /auth/select-company` | public | `{ selectionToken, companyId }` → `AuthResult` |
| `POST /auth/handoff` | public | `{ code }` → `AuthResult` (sets this portal's cookie) |
| `POST /auth/refresh` | cookie or body | web: `{ surface }` + cookie; field: `{ refreshToken }` → `{ accessToken, expiresIn, refreshToken? }`. 401 `REFRESH_INVALID` clears the cookie |
| `POST /auth/logout` | authenticated | → 204, revokes the session, clears the cookie |
| `GET /auth/me` | authenticated | → `Me` |
| `POST /auth/switch-company` | company/field | `{ companyId }` → `AuthResult` (new session, old one revoked) |
| `POST /auth/step-up` | authenticated | `{ otp }` → `{ stepUpUntil }`. Field sessions may step up too (replacing their factor needs it). SMS factor: a call without `otp` sends a code and answers `{ stepUpUntil: null, codeSent: true, maskedMobile }`; at most 5 SMS codes per user per 15 minutes (429 `TOO_MANY_REQUESTS`) |
| `GET /auth/sessions` | authenticated | → `[{ id, surface, client: web|ios|android, deviceLabel, approxLocation, current, status: active|revoked|expired, createdAt, lastSeenAt, expiresAt }]` — the user's sessions of the last 30 days, most recent activity first (C37, M24). `approxLocation` is city level or null |
| `POST /auth/sessions/:id/revoke` | authenticated | → 204 (own sessions only) |
| `POST /auth/sessions/revoke-others` | authenticated | → `{ revoked: n }` |
| `POST /auth/password/forgot` | public | `{ login, delivery: link|code }` → 202 always. `link` emails `{APP_URL}/reset-password?token=`; `code` sends a 6-digit code (email, or SMS when login is a mobile) valid 15 min, 5 attempts |
| `POST /auth/password/reset` | public | `{ token, newPassword }` or `{ login, code, newPassword }` → 204; revokes every session of the user |
| `POST /auth/password/reset/check` | public | `{ token }` → `{ email }` for the "Set a new password" page; does not spend the link. 400 `RESET_INVALID` |
| `POST /auth/sign-in-link` | public | `{ email, rememberMe? }` → 202 always. Emails `{COMPANY_ADMIN_URL}/login/link?token=`, single use, valid `security.signInLinkMinutes` (15) |
| `POST /auth/sign-in-link/exchange` | public | `{ token }` → `AuthResult` for the website (normally `handoff`; `select_company` or `mfa_required` when they apply). 400/401 when spent or expired |
| `POST /auth/password/change` | authenticated | `{ currentPassword, newPassword }` → 204; revokes the user's other sessions |
| `POST /auth/password/confirm` | authenticated | `{ password }` → 204; changes nothing. Wrong password → 400 with `fieldErrors.password`; counts towards the same limit as other credential checks. Used by the field app to leave Customer mode (M41) |
| `GET /auth/security` | authenticated | → `{ user: { fullName, initials, email, primaryRoleName }, mfa: { method: totp|sms|null, required, enrolledAt, smsAvailable }, recoveryEmailMasked, passwordChangedAt }` (C37). `smsAvailable` is false for web users (below) |
| `PUT /auth/security/recovery-email` | authenticated + step-up | `{ email }` → 202; a verification link goes to the new address, which replaces the old one only after `POST /auth/security/recovery-email/verify { token }` (public) → 204 |
| `POST /auth/security/recovery-link` | authenticated | → 202; sends a one-time recovery link (30 min, same token type as `password/forgot` with `delivery: link`) to the recovery address, else the account email; audit `auth.recovery_link_sent` + "Security changes" email |
| `POST /auth/mfa/enrolments` | authenticated, or `{ enrolmentToken }` | `{ method?: totp|sms }` → `{ enrolmentId, method, secret?, otpauthUri?, maskedMobile? }` (pending until verified, 15 min). `sms` only while platform setting `security.smsMfaEnabled` is true **and only for field-only users**: the web portals verify authenticator codes only, so a user with web access gets 422 `SMS_MFA_DISABLED` and `MFA_ENROLMENT_REQUIRED` lists `methods: ["totp"]`. A web user who somehow holds an SMS factor has it reset by an administrator. Changing an existing factor requires step-up. 5 wrong codes lock the enrolment for 15 minutes |
| `POST /auth/mfa/enrolments/:id/verify` | as above | `{ code }` → `{ recoveryCodes: string[] }`; replaces any previous factor |
| `POST /auth/mfa/recovery-codes` | authenticated + step-up | → `{ recoveryCodes }` (regenerates) |
| `POST /auth/mfa/disable` | authenticated | `{ password, otp }` → 204; 422 `MFA_REQUIRED_BY_POLICY` for web users while policy requires MFA |
| `GET /auth/invitations/:token` | public, rate-limited | → `{ kind: company|platform, firstName, lastName, companyName, roleNames, invitedByName, expiresAt, loginAccess: web|mobile|web_and_mobile, codeChannel: email|sms, requiresMfa, existingAccount }` — never the email or mobile. 410 `INVITATION_EXPIRED` / `INVITATION_REVOKED`, 409 `ALREADY_ACTIVE`, 423 `INVITATION_LOCKED` |
| `POST /auth/invitations/:token/mfa` | public | → `{ enrolmentId, secret, otpauthUri }` for invitations with `requiresMfa` (web access) |
| `POST /auth/invitations/accept` | public; 10/h per IP and, separately, 10/h per installation id (either over its limit → 429); 5 code attempts | `{ token? \| login?, code, mode?: activate|accept, password?, firstName?, lastName?, mobile?, mfa?: { enrolmentId, code }, surface, clientApp?, device?, acceptTerms?: [{ documentId, bodySha256 }] }` → 201 `AuthResult` (+ `firstRun: true` for field). `activate` (default) sets the password (policy below); `accept` is for an `existingAccount` and checks the current password instead. Activates the user + membership, consumes the invitation, registers the device (field), notifies the inviter. Errors: 422 `INVALID_CODE` (`details.attemptsLeft`; manual mode answers the generic `INVALID_DETAILS`), 400 `PASSWORD_POLICY`, 410 `INVITATION_EXPIRED` / `INVITATION_REVOKED`, 423 `INVITATION_LOCKED`, 409 `ALREADY_ACTIVE` (also for an invitation already used), 409 `ACCOUNT_EXISTS` / `NO_EXISTING_ACCOUNT` (wrong `mode`), 404 `INVITATION_NOT_FOUND`, 403 `NO_APP_ACCESS` / `NO_WEB_ACCESS`. A `mobile` entered at activation replaces the stored one but stays unverified (only the number the code was sent to is marked verified). `mfa.enrolmentId` is omitted when an existing account confirms its current factor |
| `GET /auth/terms` | authenticated (terms-exempt) | → `{ required, enforced, documents: [{ id, kind, kindLabel, audience, title, versionNo, body, bodySha256, effectiveFrom, publishedAt, accepted, acceptedAt }] }` — the current published versions for the session's surface (see "Terms of use") |
| `POST /auth/terms/accept` | authenticated (terms-exempt) | `{ documents: [{ documentId, bodySha256 }], clientRecordedAt?, clientRequestId? }` → 200 same shape as `GET /auth/terms`. Idempotent (an accepted version is skipped). 409 `TERMS_CHANGED` (`details.documentId`) when the hash or version is no longer the published one; 404 when the document does not apply to the surface; 400 for an empty list |
| `PUT /auth/device` | field | `{ pushToken?, appVersion?, osVersion?, permissions?: { camera, location, preciseLocation, notifications } }` → 204 |
| `POST /auth/consents` | authenticated | `{ type: location_notice, version, outcome: accepted|declined }` → 201 |

## Terms of use (BRD p2-52)

The platform publishes versioned terms (`terms_documents`, S21 "Terms"; audiences `all`, `platform_staff`,
`company_users`, `field_users`). A version is **outstanding** for a user on a surface when it is published, effective,
for one of the surface's audiences (`platform` → all + platform_staff, `company` → all + company_users, `field` → all +
field_users), not yet accepted by the user, and either `requiresReacceptance` is true or the user never accepted an
earlier version of the same kind and audience.

- **Sign-in (web).** A `platform` or `company` session must accept the outstanding versions that were effective when the
  session started. `Me.terms.required` is then true and `Me.terms.pending` lists them; every route except the
  terms-exempt ones answers **403 `TERMS_ACCEPTANCE_REQUIRED`** with `details.documents: [{ id, kind, title, versionNo }]`.
  Exempt: `/auth/*` sign-in, session and account-security routes, `/auth/invitations/*` and `/auth/terms*`. A version
  that becomes effective during a session applies from the next sign-in, so work in progress is never interrupted.
  The web shells (`@solara/web-auth` `TermsGate`, rendered by `StepUpProvider`) show the documents with a checkbox each,
  `POST /auth/terms/accept`, then reload `Me`; "Sign out" stays available.
- **Invitation acceptance (web).** `GET /auth/invitations/:token` adds `terms: { documents, required }` while terms
  apply (absent otherwise). `POST /auth/invitations/accept` on `platform`/`company` answers **422
  `TERMS_ACCEPTANCE_REQUIRED`** (`details.documents`) until `acceptTerms` covers every listed document (checked before
  anything is written, so the invitation, code and MFA enrolment stay usable), 409 `TERMS_CHANGED` for a stale hash.
  Acceptances are recorded with the activated membership.
- **Field app.** `GET /auth/terms` answers `enforced: false` and field sessions are never blocked by outstanding terms
  (user decision, 21 Dec 2026). The app records acceptance with `POST /auth/terms/accept` (with `clientRecordedAt` and `clientRequestId` for
  offline replay; the device is taken from the session) or with `acceptTerms` on invitation acceptance.
- **Record.** One `terms_acceptances` row per user and version: version, body hash, surface, company and membership
  (null for platform staff), device, IP, user agent, client time. Audited as `auth.terms_accepted`
  (`entityType: terms_document`, after: `{ versionNo, bodySha256, surface, acceptanceId }`).

## Invitations

An invitation is a single-use link token **plus** a 6-digit code (both hashed at rest), valid 72 hours
(`security.invitationTtlHours`), resend limited to 5 a day (each resend revokes the previous token and code). The
message carries the code and, by access: web access → `{SUPER_ADMIN_URL|COMPANY_ADMIN_URL}/invitations/{token}`;
app access → `{MOBILE_APP_LINK_BASE}/activate?token={token}` (M32 link mode; the app also supports manual mode with
login + code). Issued by `InvitationsService.issue()` exported from the auth module (used by team, platform-users and
platform-companies).

## Password policy

12–128 characters; must not contain the local part of the email; rejected when found in the breached-password list
(`PASSWORD_BREACH_CHECK`: `local` bundled list by default, `off` in tests); stored as argon2id or scrypt (existing
`hashPassword`). Errors are `PASSWORD_POLICY` with `fieldErrors.password` (or `newPassword`) messages:
"Use at least 12 characters." / "Don't include your email name in your password." / "This password has appeared in a
data breach. Choose another."

## Message templates (seeded, editable in S17-A)

| Key | Channels | Variables |
|---|---|---|
| `auth.invitation` | email, sms | `firstName`, `inviterName`, `companyName`, `roleNames`, `code`, `webUrl?`, `appUrl?`, `expiresAt` |
| `auth.password_reset_link` | email | `firstName`, `resetUrl`, `expiresInMinutes` |
| `auth.sign_in_link` | email | `firstName`, `signInUrl`, `expiresInMinutes` |
| `auth.password_reset_code` | email, sms | `firstName`, `code`, `expiresInMinutes` |
| `auth.recovery_link` | email | `firstName`, `recoveryUrl`, `expiresInMinutes` |
| `auth.recovery_email_verify` | email | `firstName`, `verifyUrl` |
| `auth.security_change` | email | `firstName`, `change`, `occurredAt`, `location?` |
| `auth.mfa_code` | sms | `code` |
| `auth.invitation_accepted` | in-app + email to the inviter | `inviteeName`, `companyName` |

Variables use `{{name}}`; values are HTML-escaped in email bodies. Links point only at configured app URLs.
Secret variables (`code`, `otp`, `token`, names ending in `Url`, `Link`, `Token`, `Code` and dotted names ending in
`.url`, `.link`, `.token`, `.code`, `.otp`) are sealed with
`ENCRYPTION_KEY` (AES-256-GCM) in `outbox_events.payload.sealedVariables`, removed when the message is delivered
(`sealedPurged: true`) and removed from undelivered events after 72 hours; delivered events are deleted after
`OUTBOX_RETENTION_DAYS`.

## Error codes (UI copy in the specs)

`INVALID_CREDENTIALS` 401 (never says which factor) · `MFA_CODE_INVALID` 401 (verify/step-up only) ·
`ACCOUNT_LOCKED` 423 · `ACCOUNT_DEACTIVATED` 403 · `USER_SUSPENDED` 403 · `WORKSPACE_DENIED` 403 (no access to the
requested surface/portal) · `NO_APP_ACCESS` 403 · `NO_WEB_ACCESS` 403 · `COMPANY_ARCHIVED` 403 ·
`INVITATION_PENDING` 403 · `MFA_ENROLMENT_REQUIRED` 409 · `HANDOFF_INVALID` 401 · `CSRF_CHECK_FAILED` 403 ·
`TOO_MANY_REQUESTS` 429 (`details.retryAfterSeconds`) · `RESEND_LIMIT_REACHED` 429 · `MFA_RESET_SELF` /
`MFA_RESET_NOT_ALLOWED` 403 · `MFA_NOT_REQUIRED` 409 · `MFA_NOT_ENABLED` 409 · `ACCOUNT_EXISTS` / `NO_EXISTING_ACCOUNT` 409 ·
`FIELD_ONLY` 403 · `COMPANY_SESSION_REQUIRED` 403 · `RESET_INVALID` / `VERIFICATION_INVALID` 400 ·
`MFA_ENROLMENT_LOCKED` 423 · `MFA_ENROLMENT_EXPIRED` 410 · `ENROLMENT_TOKEN_INVALID` 401 · `SMS_MFA_DISABLED` /
`MOBILE_REQUIRED` 422 · `INVITATION_NOT_FOUND` 404 · `INVALID_CODE` / `INVALID_DETAILS` 422 · `DEVICE_REVOKED` 401 · `TOKEN_EXPIRED` 401 (access token;
client refreshes once) · `SESSION_REVOKED` 401 · `REFRESH_INVALID` 401 · `STEP_UP_REQUIRED` 403 ·
`SESSION_EXPIRED` 401 (idle timeout `security.sessionIdleMinutes`, default 30, or absolute expiry; web redirects to `/sign-in?reason=expired`) · `SELECTION_EXPIRED` / `CHALLENGE_EXPIRED` 401 · `INVITATION_EXPIRED` / `INVITATION_REVOKED` 410 (a used invitation answers 409 `ALREADY_ACTIVE`; `INVITATION_USED` is not used) ·
`PASSWORD_POLICY` 400 (fieldErrors.newPassword lists problems) · `COMPANY_RESTRICTED` 403 (guard, see CONVENTIONS) ·
`TERMS_ACCEPTANCE_REQUIRED` 403 (any non-exempt route) / 422 (invitation acceptance), `details.documents` ·
`TERMS_CHANGED` 409 (`details.documentId`).

Spec mapping: S01's `POST /auth/sessions {workspace}` = `POST /auth/login {surface}`; `workspaceChoices` = `select_company`;
`/auth/recovery` (S01-R) = `POST /auth/password/forgot { login, delivery: "link" }`; C37's `/me/security*` and `/me/sessions*`
= `/auth/security*` and `/auth/sessions*`; M01's `/field/auth/sign-in` = `POST /auth/login { surface: "field" }`.
A lost authenticator is reset by an administrator (company admins for members, another platform admin for platform users),
which clears the factor and sends a new enrolment link.

Suspended/expired companies can still sign in (restricted mode banner, `company.restricted = true`); archived
companies cannot.

## Audit events

`auth.signed_in`, `auth.sign_in_failed` (email hash + reason, companyId null), `auth.signed_out`,
`auth.workspace_denied`, `auth.company_switched`, `auth.refresh_reuse_detected`, `auth.password_reset_requested`,
`auth.password_reset`, `auth.password_changed`, `auth.mfa_enrolled`, `auth.mfa_disabled`, `auth.step_up`,
`auth.session_revoked`, `auth.invitation_accepted`, `auth.device_registered`, `auth.consent_recorded`,
`auth.credential_check_failed` (wrong current password or code outside sign-in), `auth.recovery_email_changed`,
`auth.recovery_link_sent`, `auth.mfa_reset`, `auth.terms_accepted`.

## Password fields

Every password field accepts at most 256 characters in the request (OpenAPI `maxLength: 256`, bounds hashing work).
New passwords longer than 128 characters are refused by the policy (400 `PASSWORD_POLICY`, "Use 128 characters or
fewer."), so the form shows one consistent error.

## Deployment

`TRUST_PROXY` decides how the client IP of every per-IP limit is read: `false` (default) ignores
`X-Forwarded-For`; a hop count (1 behind one AWS ALB) or a proxy CIDR list trusts that many proxies.
