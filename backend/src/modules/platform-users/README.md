# platform-users module

UI-03 Users & access. All routes are platform-only.

| Route | Permission | Notes |
|---|---|---|
| `GET /platform/users?tab=platform\|company-admins` | `platform.users.manage` | list + `counts` |
| `GET /platform/users/:userId` | `platform.users.manage` | platform membership, company admin roles, MFA, sessions, invitation state |
| `POST /platform/users/invitations` | `platform.users.manage` + step-up, idempotent | creates or links the identity, invited platform membership, sends the invitation |
| `POST /platform/users/:userId/invitations/resend` | `platform.users.manage` | `{ membershipId? }` resends a company administrator's invitation |
| `PATCH /platform/users/:userId` | `platform.users.manage` + step-up | `{ platformRoleId, title?, reason, rowVersion }` |
| `POST /platform/users/:userId/mfa/reset` | `platform.users.manage` + step-up | `AccountService.resetMfa` |
| `POST /platform/users/:userId/sessions/revoke` | `platform.users.manage` + step-up | every surface |
| `POST /platform/users/:userId/suspend\|reactivate` | `platform.users.manage` + step-up | `{ reason, membershipId? }`; company admins only reactivated when Solara suspended them |
| `GET /platform/roles` | `platform.users.manage` | platform roles with permissions |
| `GET /platform/users/approvers?permission=` | any request permission | active platform users holding the approve permission, never the caller (two-person rule) |

Rules: nobody changes their own role, status, sessions or MFA here (403 `SELF_CHANGE`, `MFA_RESET_SELF`);
removing the last active holder of `platform.users.manage` answers 409 `LAST_PLATFORM_ADMIN` (serialised
with an advisory lock); every change records a reason and an audit entry (`platform_user.*`,
`company_admin.suspended|reactivated` in the company's log, other company administrators notified).
