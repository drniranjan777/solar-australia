# Solara Field (`solara_field`)

The Solara field app for installers, technicians and signers (Android and iOS).
Package `solara_field`, organisation `au.com.solara`. Flutter 3.47 / Dart 3.13.

Authentication, device setup, the encrypted offline store, job packages, the
capture pipeline and the sync queue live in `lib/core`; screens build on them in
`lib/features`.

## Running

```sh
flutter pub get
dart run build_runner build --delete-conflicting-outputs   # drift code generation
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1   # local backend, Android emulator
```

### Build-time configuration (`--dart-define`)

| Define | Default | Purpose |
| --- | --- | --- |
| `API_BASE_URL` | `https://company.solarabridge.com/api/v1` | REST base URL including `/api/v1`. Pass a local address to work against a local backend. |
| `APP_ENV` | `development` | `development`, `staging` or `production`. Non-production builds show the environment on M01 and M24. |
| `OFFLINE_SESSION_MAX_HOURS` | `72` | Offline allowance until the office value (`field.offlineSessionMaxHours`, from `GET /field/me`) is known. |
| `APP_LINK_SCHEME` | `solara` | Custom scheme for invitation (`solara://activate?token=…`) and reset (`solara://reset-password?…`) links. |

Staging, production and every release build must use an `https://` base URL;
the app refuses to start otherwise.

Without `API_BASE_URL` every build talks to the hosted server. For a backend on this computer (port 3000):

- **Android emulator**: `--dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1`.
- **iOS simulator**: `--dart-define=API_BASE_URL=http://localhost:3000/api/v1`.
- **Android phone by USB**: run `adb reverse tcp:3000 tcp:3000` and use `http://localhost:3000/api/v1` (debug builds only).

Example staging run:

```sh
flutter build apk --release --dart-define=APP_ENV=staging
```

### Push notifications (Firebase)

Without a Firebase file the app works as before and asks for news every two minutes while it is open.

Android:

1. In the Firebase console create a project and add an Android app with the package name `au.com.solara.solara_field`.
2. Download `google-services.json` to `android/app/`. Git ignores it.
3. Build the app. No other setting is needed.

iPhone (needs a Mac and an Apple Developer account): add an iOS app `au.com.solara.solaraField`, put
`GoogleService-Info.plist` in `ios/Runner` through Xcode, add the Push Notifications capability to the Runner target,
and upload an APNs key in Firebase. Not built or tested yet.

Server: create a service account key in the same Firebase project (Project settings > Service accounts), store it outside
the repository, and set `PUSH_DRIVER=fcm` and `FCM_SERVICE_ACCOUNT_JSON=<path>` for the API and the worker.

The phone registers its address with `PUT /auth/device` after sign-in and gives it up at sign-out. Tapping a notification
opens Alerts.

### Verification

```sh
flutter analyze
flutter test
```

## Architecture

Feature-first, with shared infrastructure in `lib/core`.

```
lib/
  main.dart, bootstrap.dart, app.dart   start-up: config, secure storage, encrypted DB, providers
  core/
    config/      AppConfig (dart-defines, HTTPS enforcement), AppInfo (version, device payload)
    theme/       Material 3 ThemeData + SolaraTokens ThemeExtension (docs/reference/Design_tokens.json)
    widgets/     prototype mobile components: headers, Panel, Mark, Pill, ListItemRow, AlertBox,
                 buttons (48 px targets), FieldInput, PhotoPanel, FootNav (M03 tab bar)
    network/     ApiClient (dio), AuthInterceptor, SessionManager (single-flight refresh),
                 ApiError (standard error body), JSON readers
    storage/     SecureStore wrapper, TokenStore, InstallationIdStore, DatabaseKeyStore
    database/    drift schema v3 (server copies, local evidence, reports, documents, outbox), SQLCipher
                 opener, migrations
    time/        ServerClock (drift from the Date header), SiteTime (site time zone)
    field/       models of the field API, FieldApi, job package and feed repositories, local
                 evidence, rules/ (stage, dependency and correction rules, JobView overlay),
                 field_providers.dart
    capture/     camera, location, barcode and storage gateways, encrypted originals vault,
                 CaptureService, CheckInService, distance and location rules, purge
    issues/      corrections and holds, resubmission, offline reports (ReportService)
    signing/     declarations, signature pad, customer signing API, Customer mode and its frame
    documents/   document picker, encrypted document drafts, PDF pages
    handoff/     field hand-off, local overlay, submission receipt
    notifications/  stored notifications, PushGateway (Firebase, or polling), PushController
    platform/    dialler and maps, device authentication, screen protection
    sync/        NetworkStatus (connectivity + /health probe), SyncQueue, SyncEngine, handlers/,
                 SyncController (triggers), background_sync.dart
    routing/     go_router configuration, redirect rules, app-link mapping
    logging/     AppLogger (redacts tokens and passwords)
    utils/       validators (email, AU mobile, password rules, codes), en-AU formatters
  features/
    auth/        M01 sign-in, company picker, MFA, password reset, M32 activation, session restore
    permissions/ M02 device permissions, consent + device updates (queued when offline)
    jobs/        tabs (M03, M22, M13, M23, M24) and job screens; jobs_routes.dart
    capture/     check-in and photo evidence; capture_routes.dart
    serials/     equipment and serials; serials_routes.dart
    corrections/, signatures/, customer_signing/, handoff/   M15–M21, M25, M30, M35, M37–M41, M44, M48, M51–M54, M56
```

State is held in Riverpod providers (`lib/core/providers.dart`). Repositories
talk to the API through `ApiClient` and map failures to `ApiError`; screens only
see domain models and `ApiError` copy.

### Authentication (docs/contracts/auth.md)

- `POST /auth/login` with `surface: field`, the identifier (email or AU mobile,
  normalised to E.164), `rememberMe` and the device payload
  `{installationId, platform, model, osVersion, appVersion}`.
- Results `mfa_required` (OTP or recovery code via `POST /auth/mfa/verify`) and
  `select_company` (company picker sheet, `POST /auth/select-company`) are handled.
- Password reset: `POST /auth/password/forgot` then `POST /auth/password/reset`
  with the emailed code, new password and confirmation; each password rule
  the app can check is ticked once the typed password meets it. The breach check is made by the server.
- M32 activation: token from an app link or entered manually,
  `GET /auth/invitations/:token` summary, then `POST /auth/invitations/accept`
  with names, password, `surface` and device.
- Session restore on start: refresh token → `GET /auth/me`. Offline, the cached
  session is used for the number of hours set by the office.
- 401 `TOKEN_EXPIRED`: one refresh shared by all concurrent requests, then the
  original request is retried once. `DEVICE_REVOKED`, `SESSION_REVOKED`,
  `SESSION_EXPIRED` and `REFRESH_INVALID` end the session and return to sign-in
  with the matching message.
- Error codes map to the copy in the M01 table (`auth_copy.dart`).

### Routing

`/sign-in`, `/sign-in/mfa`, `/reset-password`, `/activate` are public;
every other path in `core/routing/routes.dart` requires a session. Each feature
lists its screens in its own `<feature>_routes.dart`. `/job/:jobId/sync` is the sync centre opened from a job; `/sync` is the tab. Paths carry ids only, and a
signed-out user is sent to `/sign-in` without the requested path. A signed-in user who has not finished device setup is sent to
`/permissions` first. While the session restores, only the splash screen and
deep-linkable screens (activation, reset) are shown.

## Offline and sync

- Connectivity comes from `connectivity_plus`, confirmed with a `GET /health`
  probe so captive portals are not treated as online.
- Job packages are downloaded with `If-None-Match` and replaced in one transaction.
  They are refreshed when a job opens, on start and resume, after a sync, after a
  notification about the job, and by "Prepare offline". `buildJobView` lays this
  device's unsynced work over the stored package. Only what the server
  acknowledged is shown as complete.
- All local data names its user and company. Sign-out, a revoked device or another
  user removes server copies; captures, serials, check-ins and the outbox stay
  encrypted and are visible only to their owner. Items of another company wait
  until the user signs in there again.
- Every write goes through `capture_queue_items` with the client UUID as
  `Idempotency-Key`. `SyncEngine` sends items through one `QueueItemHandler` per
  kind (`queueHandlersProvider`), respects `queue_dependencies`, and retries
  temporary failures with exponential backoff (30 s doubling to 15 min, ±20 %
  jitter). Only an answer of the API itself can refuse an item; a failed connection,
  a bad certificate or a proxy page leaves it queued. A refused item is kept, reads
  "Not received", does not count as recorded, and can be sent or captured again.
  "Held for review" means the server has it. Unknown kinds wait for a newer app version.
- Uploads resume from the stored upload session and parts after a kill. A checksum
  mismatch sends the original again after checking it. HTTP 202 reads "Held for review".
- Queued work runs on sign-in, reconnect, resume, retry timers and on request, and in
  WorkManager / BGProcessingTask after the app was left. A lease in the database
  keeps the app and the background task from sending at the same time, and a second
  one lets only one of them refresh the session.
- A run belongs to the user and company it started with. Signing out or changing
  company stops it, including a file transfer in progress, before the session changes.

- `FieldAction` says which actions may be queued and which need a connection. Signatures, secure links, resubmissions and
  the field submission are never queued; `PendingActionStore` keeps their client id until the API answers.

### Corrections

A returned task opens the camera only for the returned slots, only for the assignee, and only when its policy accepts new
evidence and the stage is open (`TaskView.correction`). The capture belongs to the attempt of that correction and is
submitted by the resubmission, not by itself. The earlier evidence is kept.

### Signing and Customer mode

- A signature is drawn on `SignaturePad` and lives in memory only. It is sent with its strokes, a PNG, the consent version
  and the document hash on screen. When the document changed, the drawing and the consent are dropped.
- The declaration and consent wording come from the API and are never ticked in advance.
- Customer mode locks the router to `/customer/{requestId}`. The lock is stored before the first customer screen and the
  session token never is, so a killed app opens on the closed session. Leaving needs the phone's owner (fingerprint, face or
  screen lock) or the password of the signed-in user (`POST /auth/password/confirm`).
- The customer's requests carry no staff token. The session ends after the idle time set by the server.

### Documents

Chosen with the system file picker, never in an evidence flow. The file is encrypted at once, its temporary copy removed,
and the encrypted copy deleted once the server has registered the document.

### Capture

The shutter freezes time, position, distance to the pin (WGS-84), clock drift and
SHA-256; database triggers refuse later changes. A missing fix stays empty.
Originals are AES-256-GCM files in app-private storage with a key of their own in
the Keystore/Keychain, excluded from backups. An original is deleted only when the
server verified it, the task was accepted or the job approved, and the office's retention
days (`field.localPurgeDays`) have passed. Drift is measured against a
clock that keeps counting while the phone sleeps (`system_uptime.dart`). A fix without an
accuracy is recorded as unknown, never as 0 m, and does not pass a check-in. Limits (radius,
accuracy, fix age, drift) come from the job package; the app has no defaults.

### Database changes

```sh
dart run drift_dev schema dump lib/core/database/app_database.dart test/core/database/schemas/
dart run drift_dev schema generate --data-classes --companions test/core/database/schemas/ test/core/database/generated/
```

- Sync runs and item outcomes are recorded in `sync_log` (kept for a limited
  retention period); the sync centre shows the last successful sync from it.
- The home screen shows only data from the API. When the jobs API is not
  available it shows "No jobs assigned yet"; the app never shows sample jobs.

## Security and privacy

- Access and refresh tokens are kept in `flutter_secure_storage` (Android
  Keystore-backed encrypted preferences, iOS Keychain, first-unlock-this-device).
- The offline store is encrypted with SQLCipher. `package:sqlite3` is built with
  the SQLCipher source through its build hook (`hooks.user_defines` in
  `pubspec.yaml`); this replaces the end-of-life `sqlcipher_flutter_libs`. A
  random 256-bit key is generated once and stored in secure storage. The app
  checks `PRAGMA cipher_version` and refuses to open an unencrypted store.
- An installation ID (UUID v4) is generated once and sent as the device identity.
- Location is used only while the app is in use. Background location is removed
  from the merged Android manifest; iOS declares a when-in-use purpose and the
  temporary full-accuracy purpose key `EvidenceCapture`.
- Platform permissions: Android `CAMERA`, `ACCESS_FINE_LOCATION`,
  `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS`, `USE_BIOMETRIC`; iOS camera, location and Face ID usage strings.
- Customer mode screens are kept out of screenshots and the app switcher (Android `FLAG_SECURE`). iOS can only cover the
  app switcher image.
- Logs never include tokens, passwords or codes. Signing tokens are removed from logged paths.

## Assets

- Inter Regular (400) and Bold (700) with `assets/fonts/OFL.txt` (SIL Open Font Licence).
- `assets/images/sign_in_rooftop.jpg`: the M01 photo panel image from the design pack.

## Tests

`test/core`: API error mapping, auth interceptor (refresh single-flight and retry),
token store, validators, encrypted database, sync queue (drift in-memory).
`test/features`: auth repository, sign-in, MFA, activation, permissions, home and
profile screens, tabs, router redirects.
`test/support`: `TestEnv` (harness), `FakeFieldServer` (in-memory field API with
uploads), gateway fakes, response fixtures, and `saveScreenshot`, which writes
`build/screens/<ID>.png` at 375 x 812 with the app fonts.

### Live test

`test_live` drives the real repositories, database, capture pipeline and sync engine over HTTP. Only the camera,
GPS, barcode reader, file picker and secure storage are fakes. `field_flow` covers offline capture, a restart, sync, replay
and isolation. `corrections_handoff` covers a returned photo, the signing order, a changed declaration, the certificate,
Customer mode, the hand-off with its blockers, lost answers, replay and isolation. It is
skipped without `LIVE_API_BASE_URL` and refuses any host other than the local machine.

Use a scratch database: both files write to the same demo job, so run them one at a time, each after `npm run db:reset` in
`backend`.

```sh
flutter test test_live/corrections_handoff_live_test.dart --timeout 300s \
  --dart-define=LIVE_API_BASE_URL=http://localhost:3987/api/v1 \
  --dart-define=LIVE_PASSWORD=<demo password from the backend seed> \
  --dart-define=LIVE_BACKEND_DIR=<path to backend> \
  --dart-define=LIVE_MAIL_DIR=<folder of the file mail driver>
```

`LIVE_BACKEND_DIR` is used for `npm run dev:otp`; its environment must match the running API.

## Known limits

- Android and iOS builds, camera, GPS, background tasks and native channels were not
  run on a device; verification so far is on the host only.
- Push needs a Firebase project (see above) and has not been tried with a real one. Without it notifications
  arrive by polling while the app is open.
- The minimum app version (`field.minAppVersion`) arrives with `GET /field/me` but is not enforced.
- Storage warning levels are constants in the app.
- The site map is a diagram; no map provider is configured.
- The API returns no signature image.
- During Customer mode the phone's home gesture and system notifications stay available; use screen pinning or managed
  kiosk settings where that matters.
- People who cannot draw a signature have no alternative in the app yet. The office has to decide which one is valid.
