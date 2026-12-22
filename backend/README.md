# Solara API (backend)

## Running locally

Requirements: Node.js 22.12 or later. Run `npm install` once at the repository root (npm workspaces). No database
server is needed for development: the API uses PGlite (embedded PostgreSQL) unless `DATABASE_URL` points at
PostgreSQL (`docker-compose.yml` provides Postgres, Mailpit and MinIO).

1. **Environment.** Copy `backend/.env.example` to `backend/.env`. The defaults suit local development:
   `DATABASE_URL=pglite://./.data/pglite`, API on port 3000, `COMPANY_ADMIN_URL=http://localhost:5173`,
   `SUPER_ADMIN_URL=http://localhost:5174`, mail/SMS/push printed to the console (`MAIL_DRIVER=file` writes
   `.eml` files to `MAIL_FILE_DIR` instead). Every value is validated at start-up by `src/config/env.ts`.
2. **Database.** From `backend/`: `npm run db:reset` (wipe, migrate, reference + demo seed). PGlite allows one
   process per data directory, so stop the API first.
3. **API.** `npm run start:dev` (or `npm run dev:api` from the root). It listens on
   `http://localhost:3000/api/v1`; Swagger UI is at `http://localhost:3000/api/docs`. Background jobs run in the
   same process while `WORKERS_IN_PROCESS=true`.
4. **Web portals.** From the root: `npm run dev:company-admin` (http://localhost:5173) and
   `npm run dev:super-admin` (http://localhost:5174). Vite proxies `/api` to `http://localhost:3000`.
5. **Sign in.** Every demo user's password is `Solara-Demo-2026!` (`DEMO_PASSWORD`). Get the 6-digit
   authenticator code with `npm run dev:otp -- <email>` (from `backend/`; it does not open the database, so it
   works while the API runs). Each code works once.

   | Portal | Demo login | Role |
   | --- | --- | --- |
   | Super Admin (5174) | `ava@example.test` | Platform owner |
   | Super Admin (5174) | `rory@example.test` | Finance approver |
   | Company Admin (5173) | `nina@example.test` | Company admin, Bayline Solar (AU-042) |
   | Company Admin (5173) | `priya@example.test` | Company admin, Westhaven Energy (AU-041) |

   Choosing the other portal's button on the sign-in page hands the session over to that portal
   (`/auth/handoff`).

Other commands (from `backend/`):

| Command | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript check of source and tests |
| `npm test` | Unit tests (`src/**/*.spec.ts`) |
| `npm run test:e2e` | End-to-end tests on in-memory PGlite with the real migrations and reference seed |
| `npm run openapi:export` | Builds and writes `backend/openapi.json`; then `npm run generate -w @solara/api-client` (or `npm run api:generate` from the root) regenerates the web client types |
| `npm run db:migrate` | Applies pending migrations only |

## Deployment notes (security)

- **Client IP (`TRUST_PROXY`).** Every per-IP limit (sign-in, invitations, the burst guard) uses `req.ip`. The default
  `false` ignores `X-Forwarded-For`, which is right when clients reach the API directly. Behind proxies set the number
  of trusted hops (AWS: `TRUST_PROXY=1` behind one Application Load Balancer; `2` with CloudFront in front of the
  ALB) or a comma-separated list of the proxies' addresses/CIDRs. `true` is refused because any client could then
  choose its own IP.
- **Outbox retention.** One-time codes and token links in queued messages are sealed with `ENCRYPTION_KEY`
  (AES-256-GCM), removed once the message is delivered, and removed from failed messages after 72 hours. Delivered
  events are deleted after `OUTBOX_RETENTION_DAYS` (default 14) by the hourly `outbox.purge` job.
- **Mail driver.** `MAIL_DRIVER=file` writes full message bodies to disk and is refused in staging and production.
- **Demo data.** See "Demo seed" below: staging needs its own `DEMO_PASSWORD` and `DEMO_TOTP_SEED`.

## Seed data

Two seeds, both idempotent: re-running creates only what is missing and never overwrites records that people
have edited. Each seed runs in one system-scope transaction (`DbService.systemTx`), so a failure leaves nothing
half-written.

| Command | What it does | Where it may run |
| --- | --- | --- |
| `npm run db:seed` | Applies pending migrations, then the **reference** seed | Everywhere, production included |
| `npm run db:seed:demo` | As above, then the **demo** seed | Development and staging only |
| `npm run db:reset` | Wipes the database (PGlite: deletes the `DATABASE_URL` data directory; PostgreSQL: drops and recreates the `public` and `drizzle` schemas), migrates, then seeds reference and demo data. `--no-demo` stops after the reference seed | Development and test only |
| `npm run dev:otp -- <email>` | Prints the current 6-digit authenticator code of a demo user (stdout: the code only; stderr: seconds left). `--db` reads the secret from the user's active factor in the database instead | Development and staging only |

`db:seed` also accepts `--no-migrate`. The commands read `backend/.env`; real environment variables win.
PGlite allows one process per data directory, so stop the API before `db:seed`, `db:reset` or `dev:otp --db`
(plain `dev:otp` does not open the database).

### Reference seed (production-safe)

Source: `src/database/seed/reference.ts` and `src/database/seed/reference/`.

- System roles and their permissions (platform and company scope).
- Platform settings with their defaults.
- Stored capacity totals of jobs that leave out an unrated equipment line are cleared (`job-capacities.ts`).
- Job types: `PV` and `PVB` enabled. `BAT`, `SWH` and `PRC` are present but disabled and restricted.
- Message templates, each with a published version 1 (variables use `{{name}}`): every `auth.*` key of
  `docs/contracts/auth.md`, plus the S17 notification templates and the S17 notification rules.
- Declaration templates, published version 1 for each signer role (installer, designer, electrician, customer).
  **The wording is sample text, pending client approval.** Every body says so. Publish the approved wording
  as version 2 in S23 before go-live.
- Task library and checklists from `docs/reference/Task_matrix.csv`: the 25 library items, plus the
  published version 1 of two checklist templates, "PV installation" (PV) and "Solar and storage" (PVB), with
  their stages, dependencies and assignment groups. A unit test fails if the embedded copy and the CSV drift
  apart.

### Demo seed (development and staging only)

Source: `src/database/seed/demo/`. It refuses to run when `APP_ENV=production`, or when `NODE_ENV=production`
unless `APP_ENV=staging`. On staging (or any `NODE_ENV=production` build) the demo seed and `dev:otp` also refuse
to run until `DEMO_PASSWORD` and `DEMO_TOTP_SEED` are both set to values other than the public defaults below,
because anyone who has read this repository could otherwise sign in as the demo platform owner. Every value is illustrative: `example.test` emails, synthetic checksum-valid ABNs,
ACMA fictitious phone numbers.

- **Platform users**: Ava Cooper (`ava@example.test`, platform owner), Rory Bell (`rory@example.test`,
  finance approver) and Morgan Ellis (`morgan@example.test`, compliance; the second person who verifies the
  STC rules).
- **Companies**:

  | Code | Company | Status | Subscription |
  | --- | --- | --- | --- |
  | AU-042 | Bayline Solar | active | Growth |
  | AU-041 | Westhaven Energy | active | Scale |
  | AU-040 | Coastal Grid | active | Starter, expiring 21 Dec 2026 |
  | AU-039 | Pacific Rooftops | active | Growth |
  | AU-038 | Cedar Electric | suspended (payment overdue) | Growth, expired |
  | AU-037 | Grove Energy | active | Scale |
  | AU-043 | Demo Renewables | invited | none |

- **Bayline Solar team**:
  - Nina Patel (`nina@example.test`): company admin, web.
  - Leo Chen (`leo@`): installer, app.
  - Eli Walsh (`eli@`): technician, app.
  - Zoe Lin (`zoe@`): designer, web and app.
  - Jack Smith (`jack@`): electrician, app.
  - Maya Ross and Nora Day: installers.
  - Taylor Green, Robin Lane and Drew Parker: credentials awaiting verification.
- **Other company admins**: Priya Shah (`priya@`), Sam Doyle (`sam@`), Hannah Lee (`hannah@`), Marcus Webb
  (`marcus@`) and Ella Brooks (`ella@`). All emails are `@example.test`.
- **Bayline Solar customers and sites**: Amelia Park (18 Linden Road, Brighton VIC 3186, confirmed pin),
  James Reid, Olivia Ford, Harper Tran, Mason Drew and Mia Chen.
- **Plans** (rates in cents per STC):
  - Starter: 50¢.
  - Growth: v2 archived at 45¢, v3 active at 40¢, v4 scheduled for 2027 at 40¢.
  - Scale: 35¢.
  - Trial: draft, rate to be confirmed.
- **Equipment catalogue**: the rows of `docs/reference/Equipment_template.csv` (AX-500 at revision 3, KP10,
  BC-5), the S08/S09 rows (AX-460, KP6, BC-4 retired) and three drafts awaiting verification.
- **STC rules (ILLUSTRATIVE)**: rule sets PV and BATTERY, each with a published version 1 flagged
  `isIllustrative`. The parameters (stored only in `stc_rule_versions.parameters`) are made-up values,
  chosen to reproduce the BRD worked example:
  - 11 kW PV in 3186 gives 65 STCs.
  - A 30 kWh usable battery gives 154 STCs.
  - The total is 219 STCs, worth A$8,103 at A$37, with an A$87.60 fee at 40¢.

  These values are not verified regulatory data. Publish verified versions in S07 for real estimates.
- **Credits**:
  - Bayline Solar: 80 available (60 opening plus CS-1799, approved by Rory). CS-1834 is pending Rory's review.
  - Westhaven Energy: 500.
  - Grove Energy: 120.
- **Notifications**: a few inbox samples for Rory, the platform team, Nina and Leo.
- **Not seeded**: jobs, evidence and signatures. The owning modules add those (see below).

### Signing in as a demo user

- Password: every demo user shares `DEMO_PASSWORD`. The default is `Solara-Demo-2026!`; set `DEMO_PASSWORD`
  in `backend/.env` to change it, then re-run `npm run db:seed:demo`.
- Second factor: every demo user has an active authenticator factor. Its secret comes deterministically from
  the email and `DEMO_TOTP_SEED` (default `solara-demo-totp`) and is stored encrypted with `ENCRYPTION_KEY`.
  Get the current code with `npm run dev:otp -- nina@example.test`.
- Repairs on re-run: re-running the demo seed restores the documented password and factor of a demo user who
  changed them. It also unlocks a locked demo user.

- Module demo data (Bayline Solar): three drafts (`jobs.drafts`); a job in progress with overdue tasks, a job
  ready for approval and an approved job with accepted evidence, serials, signatures, a reviewed COES and a
  current estimate (`jobs.lifecycle`); a development-only product data licence so demo products are selectable
  (`catalogue.demo_data_licence`); demo billing settings (fictitious issuer, GST exclusive 10% for the demo only;
  the tax decision is still open) and a paid credit purchase whose receipt the billing worker issues when the API
  starts (`demo.billing.*`).

### Adding demo data from a module

The demo seed runs an ordered registry. Core seeders use orders 10 to 80; module seeders default to 1000.
A module adds demo records without touching `src/database/seed/` by exporting `demoSeeders` from
`src/modules/<module>/seed/demo.ts`:

```ts
import type { DemoSeeder } from '../../../database/seed/demo';

export const demoSeeders: DemoSeeder[] = [
  {
    name: 'jobs.demo',
    order: 1100,
    run: async (ctx) => {
      const companyId = await ctx.companyId('AU-042');
      const leoId = await ctx.userId('leo@example.test');
      // look up by natural key first, then insert what is missing (ctx.tx is a system-scope transaction)
    },
  },
];
```

`seedDemo()` discovers these files automatically. Seeders can also be added with `registerDemoSeeder()`
before it runs. Seeders must be idempotent and respect the database guards (for example: publish through
the real status transitions, and never update frozen rows).
