# @solara/web-auth

Shared public auth pages and account security for both Solara web portals, implementing
`docs/contracts/web-client.md` §2 against the API in `docs/contracts/auth.md`. Built only from `@solara/ui`
components; forms use react-hook-form + zod rules that mirror the server.

## Usage

```tsx
import { authRoutes, AccountSecurityPage, StepUpProvider, IdleTimeout } from '@solara/web-auth';

const router = createBrowserRouter([
  ...authRoutes({ app: 'company-admin' }),            // public: outside RequireAuth
  {
    element: (
      <RequireAuth surface="company">
        <StepUpProvider>
          <IdleTimeout />                                // minutes default to me.session.idleMinutes
          <ProtectedLayout />
        </StepUpProvider>
      </RequireAuth>
    ),
    children: [{ path: '/settings/security', element: <AccountSecurityPage /> /* super-admin: /account/security */ }],
  },
]);
```

Requires `<ApiProvider>` + `<AuthProvider>` (`@solara/api-client/react`) and `<ToastProvider>` (`@solara/ui`) above the
router, as in the app shells (contract §3).

| Route | Page | Notes |
|---|---|---|
| `/sign-in` | `SignInPage` (S01) | One Sign in button for this app's own workspace (Company Admin replaces the page with its account pages, `accountPage`); `?next=` (same-app paths only) and `?reason=expired\|revoked\|signed_out\|password_reset` banners; Choose a company dialog; cross-portal handoff via `window.location.assign` |
| `/recover-access` | `RecoverAccessPage` (S01-R) | `POST /auth/password/forgot { login, delivery: 'link' }`, always the same confirmation |
| `/reset-password?token=` | `ResetPasswordPage` | `POST /auth/password/reset`; then `/sign-in?reason=password_reset` |
| `/invitations/:token` | `AcceptInvitationPage` | M32 content model: summary, code, names, password + policy hints + confirmation (or current password for `existingAccount`, `mode: 'accept'`), MFA enrolment step (QR from `otpauthUri` + manual key) when `requiresMfa`; expired / revoked / locked / used, already-active and mobile-only states |
| `/verify-email?token=` | `VerifyRecoveryEmailPage` | `POST /auth/security/recovery-email/verify` |
| `/auth/handoff?code=` | `HandoffPage` | `useAuth().exchangeHandoff(code)` once (StrictMode safe), then the workspace |

Other exports: `AccountSecurityPage` (C37), `StepUpProvider` / `useStepUp()` (403 `STEP_UP_REQUIRED` → "Confirm it's
you" → `POST /auth/step-up` → one retry; cancelling rejects with `StepUpCancelledError`), `IdleTimeout` (warning modal
60 s before; shared across tabs through localStorage; then sign-out → `/sign-in?reason=expired`),
`SelectCompanyDialog`, `MfaEnrolmentForm`, `PasswordFields`, `RecoveryCodes`, `EnvironmentAlert`, `QrCode`.

Non-production alert: pages take `environment`; otherwise `VITE_SOLARA_ENVIRONMENT`, then the Vite mode. Staging builds
(Vite mode `production`) should set `VITE_SOLARA_ENVIRONMENT=staging` or pass `authRoutes({ environment })`.

## Development

```sh
npx tsc --noEmit -p packages/web-auth/tsconfig.json
cd packages/web-auth && npx vitest run
```

Tests mock `@solara/api-client/react` (`src/test/harness.tsx`: mutable `useAuth()` state and a fake `AuthApi`) and render
pages in a memory router with TanStack Query and toasts.

## Assumptions

- `GET /auth/security` may return `mfa.smsAvailable: true` to offer "SMS code" in C37; without it only "Authenticator
  app" is listed (plus SMS when it is already the current method). This field is not in the auth contract yet.
- Reset links that can't be used are recognised by HTTP 410 or 4xx codes such as `RESET_TOKEN_INVALID`; the contract
  doesn't name one.
