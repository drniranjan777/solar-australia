# Auth module

Sign-in, sessions, MFA, password and account security, invitations, field devices and consents, exactly as
specified in [`docs/contracts/auth.md`](../../../../docs/contracts/auth.md). Base path `/api/v1/auth`.

`AuthModule` is `@Global()`: other modules inject its exported services without importing it.

## Files

| File | Responsibility |
|---|---|
| `controllers/auth.controller.ts` | login, mfa/verify, select-company, handoff, refresh, logout, me, switch-company, step-up |
| `controllers/account.controller.ts` | sessions, password forgot/reset/change, security (C37), recovery email/link, MFA enrolments, recovery codes, MFA disable, device, consents |
| `controllers/invitations.controller.ts` | `GET /auth/invitations/:token`, `POST /auth/invitations/:token/mfa`, `POST /auth/invitations/accept` |
| `sign-in.service.ts` | credential checks, lockout, OTP / recovery codes, company selection, handoff |
| `auth-flow.service.ts` | shared completion of every sign-in path (session, cookie or body token, `AuthResult`), step tokens, device registration |
| `session.service.ts` | sessions, refresh rotation with reuse detection (family revoke), idle/absolute expiry, `SESSION_STATE_PROBE` for the global guard |
| `me.service.ts` | the `Me` document, eligible memberships, role names |
| `mfa.service.ts` | TOTP / SMS factors, enrolment, recovery codes, replay protection |
| `account.service.ts` | account self-service and the administrator MFA reset |
| `invitations.service.ts` | issuing, resending, revoking and accepting invitations |
| `throttle.service.ts` | database-backed throttles (`auth_throttles`): per-IP sign-in, per-login lockout, invitation attempts |
| `credential-throttle.ts` | in-memory `@nestjs/throttler` burst guard on public credential endpoints |
| `password-policy.ts`, `breached-passwords.ts` | password policy and the bundled breached-password list (`PASSWORD_BREACH_CHECK=local\|off`) |
| `auth-settings.service.ts` | `security.*` platform settings with registry defaults |
| `auth.errors.ts` | every contract error code with its Australian English message |
| `controllers/terms.controller.ts` | `GET /auth/terms`, `POST /auth/terms/accept` (BRD p2-52) |
| `terms-acceptance.service.ts` | outstanding/blocking terms for a user and surface, recording acceptances (also used by invitation acceptance and `Me.terms`) |
| `terms-acceptance.interceptor.ts` | global interceptor: 403 `TERMS_ACCEPTANCE_REQUIRED` for web sessions with outstanding terms; `@TermsExempt()` marks auth routes |

## Exported services

### `InvitationsService` (team, platform-users, platform-companies)

The caller creates the identity (`users`, status `invited`, via `find_user_id_by_email()` for existing
people) and the invited membership first, checks its own permission, then:

```ts
// Company member (team module, company scope). primaryAdmin only from platform scope (S04, S22).
const sent = await invitations.issue({ kind: 'company', userId, membershipId, message });
// Platform administrator (platform-users, platform scope).
await invitations.issue({ kind: 'platform', userId });

await invitations.resend({ kind: 'company', membershipId });   // revokes the previous link + code
await invitations.revoke({ kind: 'company', membershipId }, 'member_removed');
const state = await invitations.state({ kind: 'company', membershipId }); // C24 / UI-03 status column
```

- Every method takes an optional `tx` and otherwise joins the ambient transaction (`db.currentTx()`), so
  the invitation commits atomically with the caller's own writes and audit entry.
- `issue()` revokes any open invitation of the same membership/user, stores the link token and 6-digit code
  as hashes, queues `auth.invitation` by email (and SMS for app access or mobile-only invitees) and audits
  `auth.invitation_issued`. TTL: `security.invitationTtlHours` (72 h);
  `security.primaryAdminInvitationTtlHours` and `security.platformInvitationTtlHours` for those kinds.
  Links: web access → `{COMPANY_ADMIN_URL|SUPER_ADMIN_URL}/invitations/{token}`; app access →
  `{MOBILE_APP_LINK_BASE}/activate?token={token}`.
- Returns `IssuedInvitation { id, kind, userId, companyId, membershipId, expiresAt, channel, sentTo }`
  with masked destinations, never the token or code.
- `resend()` is limited to `security.invitationResendsPerDay` resends in 24 hours (429
  `RESEND_LIMIT_REACHED`); 409 `ALREADY_ACTIVE` once accepted; audits `auth.invitation_resent`.
- `revoke()` returns the number of invitations withdrawn and audits `auth.invitation_revoked`.
- Errors: 404 for an unknown membership/user, 409 `ALREADY_ACTIVE`, 409 `MEMBER_NOT_INVITED`,
  403 `COMPANY_ARCHIVED`, 400 when the invitee has neither email nor mobile.

Acceptance (`POST /auth/invitations/accept`) activates the user and membership, consumes the token, enrols
MFA for web access when policy requires it, registers the device for the field app, makes a primary-admin
invitee the company's primary administrator (activating an `invited` company), audits
`auth.invitation_accepted` and notifies the inviter (`auth.invitation_accepted`, in-app + email). Five wrong
codes lock the invitation (423 `INVITATION_LOCKED`); manual mode (login + code) always answers the generic
`INVALID_DETAILS`.

### `AccountService.resetMfa()` (team, platform-users)

Administrator reset of a lost authenticator:

```ts
await account.resetMfa({ userId, reason }); // inside the caller's request transaction
```

- Company scope uses `reset_member_mfa()`: only for a person who belongs to the calling company alone,
  otherwise 403 `MFA_RESET_NOT_ALLOWED` (a platform administrator resets them). Platform scope resets any
  user. Resetting your own factor is 403 `MFA_RESET_SELF`.
- Retires active and pending factors (`admin_reset`), revokes unused recovery codes and every open session
  (`mfa_reset`), audits `auth.mfa_reset` with the reason and emails `auth.security_change`.
- The person's next web sign-in answers 409 `MFA_ENROLMENT_REQUIRED` with an `enrolmentToken`, which the
  sign-in page uses to set up the new factor.

### Step-up (`src/common/auth/step-up.ts`)

```ts
@RequirePermissions('platform.settings.manage')
@RequireStepUp()                       // 403 STEP_UP_REQUIRED unless POST /auth/step-up within security.stepUpMinutes
@Patch('settings') update() {}

await stepUp.assert();                 // StepUpService, for decisions made at runtime
```

### Others

- `SessionService.revokeAllForUser(tx, userId, reason, { except, by })`: used when members are removed or
  suspended, companies archived and devices revoked.
- `AuthSettingsService.load(tx?)`: typed `security.*` settings.
- `TermsAcceptanceService.status()` / `.record()`: terms of use for the signed-in user (the field app module can
  reuse it if enforcement is ever wanted: add `'field'` to `TERMS_ENFORCED_SURFACES`; the user decided against it on 21 Dec 2026).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `MOBILE_APP_LINK_BASE` | `solara://app` | Field activation links (`{base}/activate?token=`) |
| `PASSWORD_BREACH_CHECK` | `local` | `local` = bundled breached-password list, `off` = skip the list |
| `AUTH_THROTTLE_LIMIT` | `30` | Per-IP, per-minute burst limit on credential endpoints |

Platform settings (`security.*`): `adminMfaRequired`, `smsMfaEnabled`, `lockoutAttempts`, `lockoutMinutes`,
`signInAttemptsPerMinute`, `sessionIdleMinutes`, `stepUpMinutes`, `invitationTtlHours`,
`invitationResendsPerDay`, `invitationCodeAttempts`, `invitationAttemptsPerHour`, `mfaEnrolmentMinutes` and
the others listed in `auth-settings.service.ts`.

## Message templates enqueued

`auth.invitation`, `auth.password_reset_link`, `auth.password_reset_code`, `auth.recovery_link`,
`auth.recovery_email_verify`, `auth.security_change`, `auth.mfa_code`, `auth.invitation_accepted`, all through
`NotifierService.message()` / `.notify()`. Delivery is the communications module's outbox handler.

## Tests

- `test/auth.e2e-spec.ts`: sign-in, lockout, throttling, enumeration safety, selection, handoff, refresh
  rotation and reuse, cookie flags, CSRF header, expiry, device revocation, logout, me, switch-company,
  step-up, sessions and tenant isolation.
- `test/auth-account.e2e-spec.ts`: password reset/change and policy, security summary, recovery email and
  link, MFA enrolment, recovery codes, disable, device, consents, administrator MFA reset.
- `test/auth-terms.e2e-spec.ts`: terms of use: blocking at sign-in, exempt routes, acceptance record and audit,
  audiences, re-acceptance, field surface, invitation acceptance with terms.
- `test/auth-invitations.e2e-spec.ts`: invitation look-up, MFA set-up, web/field/manual acceptance, code
  attempts and lock, expiry, resend/revoke, existing accounts, platform and primary-admin invitations.
- `test/support/auth.ts`: helpers for every module's e2e suites (`createPlatformAdmin`,
  `createCompanyWithAdmin`, `createMember(roles, options)`, `createFieldUser`, `signIn(surface)`,
  `authHeader`, `otpFor`/`totpCode`, `stepUp`, `createInvitedMember`, `queuedMessages`, `auditActions`).
