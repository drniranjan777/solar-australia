# Prompt: server setup and deployment of Solara on solarabridge.com

Give everything below the line to the agent (for example Claude Code) that has SSH access to the server.

---

You are a senior DevOps engineer. Set up an Ubuntu server on Bluehost and deploy the Solara platform from
https://github.com/drniranjan777/solar-australia so that it is reachable over HTTPS at **solarabridge.com** (public
website), **company.solarabridge.com** (Company Admin) and **superadmin.solarabridge.com** (Super Admin).
Work step by step, check each step before the next, and stop to ask me before anything that costs money,
deletes data, opens a firewall port other than 22, 80 and 443, or needs a secret I have not given you.

## 1. What you are deploying

A monorepo (npm workspaces, Node >= 22.12):

| Folder | What it is | Build | Run |
| --- | --- | --- | --- |
| `backend` | NestJS REST API, prefix `/api/v1`, Swagger at `/api/docs` | `npm run build -w backend` → `backend/dist` | `node dist/main.js` (API) and `node dist/worker.js` (background worker) |
| `company-admin` | React + Vite portal for installer companies, also serves the public customer signing page at `/sign` | `npm run build -w company-admin` → `company-admin/dist` | static files |
| `super-admin` | React + Vite portal for platform staff | `npm run build -w super-admin` → `super-admin/dist` | static files |
| `website` | React + Vite public website: marketing pages. Its sign-in, password reset and sign-up pages are built into `company-admin` and served by that host | `npm run build -w website` → `website/dist` | static files |
| `packages/*` | shared UI, API client and auth code used by the portals | built as part of the portals | — |
| `database/migrations` | SQL migrations `0000`–`0003` (schema, row-level security, `solara_app` role) | — | `npm run db:migrate` |
| `mobile-app` | Flutter field app | not built on the server | talks to `https://company.solarabridge.com/api/v1` |

Read `backend/.env.example` before writing any configuration: every variable is validated at start-up
(`backend/src/config/env.ts`). With `APP_ENV=staging` or `production` the API refuses to start with the
development secrets, with PGlite, or with `MAIL_DRIVER=file`.

## 2. Target layout

The two portals and the website all use the root path and call the API on their own origin (`/api/v1`), so each gets its
own host name and Nginx proxies `/api` on all of them:

| Host | Serves |
| --- | --- |
| `company.solarabridge.com` | Company Admin (`company-admin/dist`), the signing page `/sign`, `/api/*` → API, `/api/docs` |
| `superadmin.solarabridge.com` | Super Admin (`super-admin/dist`), `/api/*` → API |
| `solarabridge.com` | Public website (`website/dist`), `/api/*` → API |
| `www.solarabridge.com` | 301 redirect to `https://solarabridge.com` |

All are single-page apps: unknown paths fall back to `index.html`, but `/api/` must never fall back.
The API listens on `127.0.0.1:3000` only. If `superadmin.solarabridge.com` cannot be created, tell me before
choosing another layout: serving Super Admin under a path needs code changes (Vite `base` and router basename).

## 3. Before you start: check and ask

1. Confirm this is a Bluehost **VPS or dedicated server** with root or sudo over SSH. Shared hosting cannot
   run Node services; if that is what it is, stop and tell me.
2. Report Ubuntu version, CPU, RAM, free disk. Recommend at least 2 vCPU, 4 GB RAM (add 2 GB swap if less),
   40 GB disk.
3. DNS: I must create A records for `solarabridge.com`, `www`, `company` and `superadmin` pointing at the server's
   public IP (in the DNS of `solarabridge.com`; leave its MX and TXT records alone). Tell me the IP, then check with `dig` before requesting
   certificates.
4. Repository access: if the repository is private, create a read-only **deploy key** on the server
   (`ssh-keygen -t ed25519`), show me the public key and wait while I add it under the repository's
   Settings → Deploy keys. Never ask for my GitHub password or a personal token.
5. Ask me whether this server is **staging** (testing with the client, demo data allowed) or
   **production** (real customers). Use `APP_ENV=staging` unless I say production.

## 4. Server setup

1. `apt update && apt upgrade`, set timezone `Australia/Sydney`, enable unattended security upgrades.
2. Create a non-root user `solara` (no password login) that owns `/opt/solara`. Services run as this user.
3. SSH: key-only login, no root login. Firewall (ufw): allow 22, 80, 443 only. Install fail2ban.
4. Install Node.js 22 LTS (NodeSource or nvm for the `solara` user), git, build-essential.
5. Install PostgreSQL 17 (PGDG apt repository), listening on localhost only.
6. Install Nginx and Certbot (`python3-certbot-nginx`).
7. Optional, ask first: ClamAV daemon (`clamav-daemon`, needs about 1.5 GB RAM) for `ANTIVIRUS_DRIVER=clamd`.

## 5. Database

1. Create database `solara` and login role `solara` with a long random password, owner of the database.
2. Migration `0002_app_role.sql` creates the `NOLOGIN` role `solara_app` that the API switches to so
   row-level security applies. Either give `solara` `CREATEROLE` for the first migration, or create it once
   as `postgres`: `CREATE ROLE solara_app NOLOGIN NOBYPASSRLS NOINHERIT; GRANT solara_app TO solara;`.
   Never make `solara` a superuser and never give `solara_app` `BYPASSRLS`.
3. Nightly backups: `pg_dump -Fc` to `/var/backups/solara`, keep 14 days, plus the storage folder (step 6).
   Test one restore into a scratch database and tell me it worked.

## 6. Application

1. Clone into `/opt/solara/app` as `solara`. Run `npm ci` at the repository root.
2. Write `/opt/solara/app/backend/.env` (mode 600, owner `solara`, never committed) from
   `backend/.env.example` with at least:

   ```
   NODE_ENV=production
   APP_ENV=staging                      # or production when I say so
   PORT=3000
   API_PREFIX=api/v1
   DATABASE_URL=postgres://solara:<password>@127.0.0.1:5432/solara
   DATABASE_AUTO_MIGRATE=false
   DATABASE_APP_ROLE=solara_app
   JWT_ACCESS_SECRET=<node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))">
   ENCRYPTION_KEY=<node -e "console.log(require('crypto').randomBytes(32).toString('base64'))">
   WEB_MFA_ENABLED=false                # portals sign in with a password only; true adds an authenticator code
   COOKIE_SECURE=true
   TRUST_PROXY=1
   CORS_ORIGINS=https://solarabridge.com,https://company.solarabridge.com,https://superadmin.solarabridge.com
   COMPANY_ADMIN_URL=https://company.solarabridge.com   # sign-up, sign-in and reset links open here
   SUPER_ADMIN_URL=https://superadmin.solarabridge.com
   WEBSITE_URL=https://solarabridge.com
   # ABR_GUID=<free ABN Lookup GUID>            # fills in company names on sign-up; without it people type them
   PUBLIC_API_URL=https://company.solarabridge.com
   SIGNING_BASE_URL=https://company.solarabridge.com/sign
   STORAGE_DRIVER=local
   STORAGE_LOCAL_DIR=/opt/solara/storage
   WORKERS_IN_PROCESS=false
   ```

   Generate the secrets on the server, store a copy only where I tell you, and never print them in chat or
   logs. `ENCRYPTION_KEY` must never change after data exists: losing it makes encrypted fields unreadable.
3. Providers: until I give you accounts, keep `PAYMENTS_PROVIDER=sandbox`, `SMS_DRIVER=console`,
   `PUSH_DRIVER=log`, `GEOCODER=mock`, `ANTIVIRUS_DRIVER=none`, and set `MAIL_DRIVER=smtp` only once I give
   SMTP details (otherwise `console`). For Mailtrap: `SMTP_HOST=live.smtp.mailtrap.io`, `SMTP_PORT=587`,
   `SMTP_USER=api`, `SMTP_PASS=<API token>`, `SMTP_SECURE=false`, `MAIL_FROM=Solara Bridge <no-reply@solarabridge.com>`.
   The From address in Super Admin > Communications overrides `MAIL_FROM` and needs the same verified domain. Set `PAYMENTS_SANDBOX_WEBHOOK_SECRET` to a random value. List which
   providers are still not live in your final report.
   Push: when I give you the Firebase service account file, keep it at `/opt/solara/shared/firebase-service-account.json`
   (owner `solara`, mode 600, never printed or committed), set `PUSH_DRIVER=fcm` and `FCM_SERVICE_ACCOUNT_JSON=` to that
   path, and restart the API and the worker.
4. Build: `npm run build` at the root (API, both portals and the website). Portals call `/api/v1` on their own origin,
   so leave `VITE_API_URL` unset. Optional: `VITE_SOLARA_ENVIRONMENT=staging`, `VITE_MAP_TILE_URL` if I give
   a map tile provider (the OpenStreetMap default is not for production traffic).
   Google Maps and address search: I put `VITE_GOOGLE_MAPS_API_KEY=<browser key>` in `company-admin/.env` on the server
   before the build. It must stay there for later builds and never go into Git. The key works only on solarabridge.com and
   its subdomains. Before adding it, ask me to confirm that the Google account is still on the free trial, or that the daily quotas in `docs/deployment/GOOGLE_MAPS_COSTS.md` are set. After the build, check a job's Site step: the satellite map shows and address search finds addresses.
5. Migrate and seed: from `backend`, `npm run db:migrate`, then `npm run db:seed` (reference data only).
   `npm run db:seed:demo` adds demo companies and users with a shared demo password: only on staging and only
   after I say yes. Never run `npm run db:reset` on the server.
6. systemd units, both `User=solara`, `WorkingDirectory=/opt/solara/app/backend`,
   `EnvironmentFile=/opt/solara/app/backend/.env`, `Restart=always`, hardening (`NoNewPrivileges`,
   `ProtectSystem=strict` with `ReadWritePaths=/opt/solara/storage`, `PrivateTmp`):
   - `solara-api.service`: `node dist/main.js`
   - `solara-worker.service`: `node dist/worker.js`
   Enable and start them; check `journalctl` for a clean start and `curl -s 127.0.0.1:3000/api/v1/...` on a
   health or public route you find in the code.

## 7. Nginx and HTTPS

1. One server block per host as in section 2: `root` the portal's `dist`, `try_files $uri /index.html`,
   `location /api/ { proxy_pass http://127.0.0.1:3000; }` with `Host`, `X-Forwarded-For`,
   `X-Forwarded-Proto` headers, `client_max_body_size` large enough for evidence uploads (check the
   `uploads.*` platform settings, at least 50m), long cache headers for hashed `assets/`, no cache for
   `index.html`. gzip on.
2. Security headers: HSTS (after HTTPS works), `X-Content-Type-Options nosniff`, `Referrer-Policy
   strict-origin-when-cross-origin`, `X-Frame-Options DENY`.
3. `certbot --nginx -d solarabridge.com -d www.solarabridge.com -d company.solarabridge.com -d superadmin.solarabridge.com`, redirect HTTP to HTTPS, and check
   that automatic renewal works (`certbot renew --dry-run`).
4. If the server used to run on `solar.tallygen.com`: field apps built before the move still call
   `https://solar.tallygen.com/api/v1`. Keep that host, its DNS record and its certificate, and keep proxying `/api/` there
   (never redirect it) until every phone has a newer build. Redirect its other paths to `https://company.solarabridge.com`
   with path and query string kept.

## 8. Deploy script and updates

Write `/opt/solara/deploy.sh` (run as `solara`) that: pulls a given branch or tag, `npm ci`, `npm run build`,
backs up the database, runs `npm run db:migrate`, restarts both services, and checks the API answers; if
anything fails it stops and keeps the previous build running. Document how to roll back to the previous tag.
Do not set up automatic deploys from GitHub unless I ask.

## 9. Monitoring and logs

journald retention (for example 1 GB), logrotate for Nginx, a simple uptime check, disk-space alert at 80%.
The API writes structured logs; make sure no secret or personal data appears in Nginx access logs (no
query-string tokens: the signing page uses tokens in the path, so log `$uri` without query strings or turn
the access log off for `/sign` and `/api/v1/signing`).

## 10. Check and report

Verify and show me the result of each:

1. `https://company.solarabridge.com` loads Company Admin; `https://superadmin.solarabridge.com` loads Super Admin;
   `https://solarabridge.com` loads the public site and its Sign in opens `https://company.solarabridge.com`; Super Admin's sign-in offers no company sign-in; all have valid certificates and HTTP redirects to HTTPS.
2. `https://company.solarabridge.com/api/docs` shows Swagger (tell me if it should be hidden in production).
3. Sign-in works on both portals (with demo accounts only if I allowed the demo seed); refreshing the page
   keeps the session (the refresh cookie is `Secure`, `SameSite=Strict`, path `/api/v1/auth`).
4. A file upload and download work, and the file lands in `/opt/solara/storage`.
5. The worker runs (outbox events are delivered: check its log after an action that sends a notification).
6. Restarting the server brings everything back. A backup exists and restores.
7. `ss -tlnp` shows only 22, 80 and 443 open to the outside; PostgreSQL and port 3000 on localhost only.

Finish with: the server's IP and versions installed, where each file and secret lives, how to deploy, roll
back and restore, what is still not live (Stripe, SMS, push, S3, map tiles, antivirus, real email), and the
field app build command:
`flutter build apk --release --dart-define=APP_ENV=staging` (the app uses `https://company.solarabridge.com/api/v1` by default)
(production store builds also need the upload key in `mobile-app/android/key.properties`).
