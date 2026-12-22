# Solara field app — build specification, group field-app-1 (M01–M28)

Version 1 • 17 Dec 2026 • Scope: Flutter field app screens M01–M28, plus the public customer signing web page `/sign/:token` (company-admin app) that shares the M19–M21 journey.

**Sources read.** BRD v3 (pp. 1–18) `docs/reference/BRD_v3_text.txt`; `Task_matrix.csv`; `Screen_register.csv`; `Design_tokens.json`; `docs/design/prototype-style.css`; v3 markup `docs/design/screens/M01–M28.html` (M29–M56 read only as navigation targets); company-side counterparts C09–C16, C25, C37, C40, C43–C45; renders M01, M03, M05, M06, M11, M20.
**Paths.** HTML base: `G:/Client-Project/Solar/STC-SOLAR_Aus/docs/design/screens/`. JPEG base: `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/03_Screens/03_Field_App/`.
**UI folder.** `Solara_Admin_UI_JPEG` contains no field-app screens. No UI-folder files are assigned to this group. Its only related file is `03-Job-Workflow/07-Signatures.jpg`, the admin web counterpart of M17 (noted under M17).
**Data.** Names, serials, times, coordinates, prices and companies in the designs are illustrative. Every value below comes from the API or the encrypted local store, never from constants. Useful values are listed under *Seed data*.

Conventions
- Field screens are Flutter screens with no URL routes. Names are given in `code` style, for example `SignInScreen`. "Prototype href" is the `href="#Mxx"` in the v3 HTML. Where an href is a demo shortcut, the build behaviour is stated next to it.
- `Pill(tone, icon, "label")`: tone y/r/g/b/n/v = amber/red/green/blue/neutral/violet. Icons are Lucide names.
- API paths sit under `/api/v1`. Field endpoints use `/api/v1/field/...`. Customer signing uses `/api/v1/signing/{token}/...`. The tenant always comes from the session, never from the path.
- References: [BRD p.N], task-matrix codes (CHK-01, BAT-03 …) and acceptance tests (T05 …).

---

## 0. Field-app foundations (apply to every screen)

### 0.1 App structure and navigation
| Area | Screens | Notes |
|---|---|---|
| Signed out | `SignInScreen` (M01), `ActivateAccountScreen` (M32, field-app-2), `PasswordResetScreen` (new, M32 layout) | — |
| First run | `DevicePermissionsScreen` (M02) | Shown after the first sign-in on a device. Shown again when a required permission is undecided. |
| Shell (5 tabs, one navigator stack per tab) | Today `MyDayScreen` (M03) • Jobs `AssignedJobsScreen` (M22, with Upcoming M42 / Completed M43 tabs) • Sync `SyncCentreScreen` (M13) • Alerts `AlertsScreen` (M23) • Profile `MyProfileScreen` (M24) | `FootNav` icons: layout-dashboard, briefcase-business, cloud-upload, bell, user-2. The nav shows only on the tab roots (and M42/M43). Pushed screens hide it, as in the designs. |
| Job stack | M04 → M05 (or the role variant M34 technician / M36 electrician / M25 designer) → capture (M06, M07/M08, M27/M45, M28/M46, M29/M47, M10/M11/M14/M12, M49/M50/M55) → corrections (M15/M16/M35, M30/M48) → signatures (M17/M18/M25/M44/M36/M53/M52/M37) → handoff (M51/M56) | "Open checklist" routes by the user's job role: installer → M05, technician → M34, electrician → M36, designer → M25. |
| Customer mode (modal, full screen) | M19 → M20 → M21 → M41, plus M39 (decline), M40 (cleared pad) | Shell, headers, FootNav, back gesture and Android back are disabled. Exit requires the installer to authenticate again (0.5). |

- **Standard header** (`phoneTop`): left icon button arrow-left (Back), centred bold title, right icon button ellipsis → `FieldHelpScreen` (M26), opened with the current `{jobId, taskId}` context. Camera screens use circle-help → M26.
- **Back** returns to the previous screen in the stack. The HTML back hrefs show the usual parent. Back from an unsaved capture review asks first: "Discard this photo?" with buttons [Discard] [Keep].
- **Deep links** (push and alert taps, resolved after authentication): job → M04, checklist → M05, issue → M15, sync → M13, signatures → M17, signature request → own declaration, profile → M24. If access was lost, show the full-screen state "You're no longer assigned to this job" with the button "Back to jobs".
- **Customer links** are universal/app links `https://{signing-host}/sign/{token}`. They open the web page; the app is not required (browser fallback, [BRD p.10]).

### 0.2 Visual system (prototype-style.css → Flutter theme)
- Colours: ink `#112f39` (text) • teal `#006e61` (primary, links) • dark `#102d37` (hero, dark panels) • muted `#59707a` • line `#dfe7e9` • accent `#ffdb70` (logo tile, progress fill on dark) • pale `#e1f5ee` • danger text `#b53136` • page `#f2f6f7` • camera bg `#0b2229` • scan line `#2ceca7` • map: site pin `#006e61` with white dot; radius circle stroke `#238e77` dashed 5/4, fill `#229f8517`; device dot `#326af1` with white 3 px ring and halo `#355cfe30`; connector `#123543` dashed 3/2.
- Tone pairs (background/foreground): y `#fff2cd/#805000` • r `#fdebec/#b02731` • g `#dff5ec/#00654b` • b `#e6effe/#27579d` • n `#eef2f4/#506670` • v `#f1eafb/#63479b`.
- Type: Inter 400/700. Base 14/1.48 with letter-spacing −0.15 • `.big` 25 (−0.8) • h2 16 • field label 13 bold `#46606a` • small 12 muted (11.5 in list rows) • pill 11 bold • eyebrow 11 bold uppercase with letter-spacing 1.35 (teal; `#9edbce` on dark) • serial 21 bold, tabular figures, letter-spacing 1.2 • FootNav label 11.5 bold.
- Reusable widgets:
  - `AppHeader`: 36 px icon buttons with 48 px hit areas.
  - `BrandHeader`: 33 px yellow rounded-square logo with sun glyph (`solara-sun`), "Solara" 22 bold, trailing pill.
  - `DarkHero`: bottom radius 24. `LiftCard`: overlaps the hero by −29 px.
  - `Panel`: white, 1 px line border, radius 16, padding 16. `Panel.dark`: dark background.
  - `KeyValueRow` (`.key`): muted label, bold right-aligned value, 11 px vertical padding, divider.
  - `ListItemRow` (`.item`): 35 px `Mark` (radius 11, tone background, 18 px icon), bold title, small subtitle, trailing `Pill` or chevron-right. The whole row is the tap target.
  - `TaskRow` (`.item.teal` / `.item.red`): status icon, bold label, count pill.
  - `Pill`: radius 20, padding 5×8.
  - `AlertBox(tone, icon, title, body)`: radius 11, padding 13, bold title on its own line.
  - `ProgressBar`: 8 px, track `#dce9ea`, fill `#12806c`. On dark: track `#34525c`, fill `#ffdb70`.
  - `PrimaryButton` (teal), `SecondaryButton` (white, border `#cedbdd`): min height 49, radius 12, 18 px leading icon. `LinkButton`: teal text, drawn 28 px high, hit area padded to 48 px.
  - `SearchSlot`; `Tabs` (3 px teal underline, 12 bold, optional count such as "Today 2").
  - `MapPanel`: site pin, radius circle, device/capture dot with accuracy halo, dashed connector, overlay segmented pill "Map / Satellite".
  - `PhotoPanel`: radius 11, overlay pill bottom-left on white with a shadow.
  - `CameraScaffold`: camera bg; viewfinder with an inner guide frame inset 15 px, radius 13, white at 62 %; control row = flash • `ShutterButton` (65 px white circle, 2 px outline offset 4, 28 px dark icon) • switch camera; centred caption.
  - `SignaturePad`: 135 px high, `#f8fafb`, 1 px dashed `#b2c7ca`, radius 11, ink `#284a63` 2.3 px with round caps.
  - `FootNav`: 21 px icons; active item teal with stroke 2.5.
  - `Avatar`: initials, 35 px, `#ccebe1` / teal.
- Accessibility [BRD p.13]:
  - Touch targets ≥ 48 logical px.
  - Every state colour is paired with an icon and text.
  - Contrast ≥ 4.5:1.
  - Text scales to 200 % without clipping.
  - Errors are announced (`SemanticsService.announce`).
  - Form input is kept on retry.
  - The app is designed for one-handed use in bright light.

### 0.3 Formatting rules
| Value | Format | Example |
|---|---|---|
| Site-local time | `HH:mm` 24-hour + zone abbreviation of the **job site timezone** at that instant (AEDT/AEST). Lists that already name the job may drop the zone. | "08:36 AEDT"; "Captured 10:43 • SL-1048" |
| Dates | `d MMM` • `d MMM yyyy` • customer pages `d MMMM yyyy` • home eyebrow `EEE d MMM` in upper case • inputs DD/MM/YYYY | "17 Dec", "17 Dec 2026", "17 December 2026", "THU 17 DEC" |
| Date + time | joined with " • " | "17 Dec • 08:42 AEDT", "17 Dec 2026 • 13:04 AEDT" |
| Distance | whole metres from the unrounded value (round half up); ≥ 1 000 m shown as km with 1 dp | "18 m", "14 m from site", "1.2 km" |
| GPS accuracy | ± and the value rounded **up** to a whole metre | "±6 m" |
| Coordinates | 5 dp, Unicode minus U+2212. Full precision is stored. | "−37.90923, 144.99252" |
| Fix age | "<1 min", "2 min", "1 h 5 min" | "2 min" |
| Power / energy | trailing zeros trimmed, max 2 dp; array uses × (U+00D7) | "11 kW", "10 kW AC", "30 kWh", "22 × 500 W" |
| Counts | pills and progress "a / n"; sentences "a of n"; percent = **floor**, so a bar never shows 100 % early | "9 / 10", "5 of 6", "83%" |
| Attempts, slots | 2-digit zero pad; slot numbers padded to the width of the total (min 2) | "01", "Module 06", "Battery module 05 of 06" |
| File size | 1 dp, MB = 10^6 bytes | "2.7 MB" |
| Masked contact | email: first character + "•••@" + domain; mobile: first 4 digits + " ••• " + last 3 | "a•••@example.test", "0491 ••• 006" |
| Names | greeting uses the first name; initials = first letters of first and last name | "Leo", "LC" |
| Addresses | `short` "18 Linden Rd, Brighton" (abbreviated street type) • `line` "18 Linden Road, Brighton" • `full` "18 Linden Road, Brighton VIC 3186" • `street` "Cypress Road" • `suburbState` "Brighton, VIC" | — |
| Job type label | PV → "PV"; PVB → "PV + battery" (canonical; sample text "Solar PV" and "PV and battery" both normalise to these) | "PV + battery" |

### 0.4 Status tones used by the field app [BRD p.2, p.13; Design_tokens.state]
| Meaning | Pill | Row style |
|---|---|---|
| Complete **and** acknowledged by the server | g circle-check ("1 / 1", "Synced", "Signed") | teal text, circle-check |
| Captured but not yet uploaded / uploading | y clock-3 "Queued" / b loader "Uploading 45%" | ink, clock-3 |
| Pending review (resubmitted, under assessment, held) | y clock-3 / y shield-alert | ink |
| In progress (partly captured, stage current) | b circle-dot "a / n" | ink, circle-dot |
| Not started in the current stage | n "0 / n" | ink, circle |
| Missing, returned, overdue, failed, duplicate, blocked | r alert-circle | red text, alert-circle |
| Not required (with reason) or locked future stage | n minus "Not required" / n lock "Locked" | muted |

Never show green before the server acknowledges an item. Amber covers the gap [BRD p.13].

### 0.5 Identity, tenancy, permissions and sessions
- **Tokens.** Access token (JWT, 15 min) and a rotating refresh token bound to a `device_session`. Both are stored in iOS Keychain / Android Keystore.
- **Request headers.** Every call sends `X-Device-Id` and `X-App-Version`. Every POST also sends `Idempotency-Key` (a UUID persisted with the queue item).
- **Tenant resolution.** The tenant comes from the token's membership. A user with several active memberships picks a company after sign-in (assumption, see Q2).
- **Permission keys** (proposed catalogue; company custom roles grant them; deny by default [BRD p.4]). These must be reconciled with the roles spec (C26/C50):

| Key | Used by | C25 wording |
|---|---|---|
| `field.app_login` | M01 sign-in | Login access: Mobile app |
| `jobs.assigned.read` | M03, M04, M05, M22 | Assigned jobs — Read project details |
| `evidence.capture`, `evidence.resubmit` | M06–M08, M27, M28, M15, M16 | Site photos — Capture and resubmit |
| `serials.scan` | M10–M14 | — |
| `serials.manual_correct` (off by default) | M14 manual correction | — |
| `declaration.installer.sign_self` / `.designer.sign_self` / `.electrician.sign_self` | M18 / M44 / M53 | Installer declaration — Sign as self |
| `customer_signing.handover`, `customer_signing.send_link` | M17, M19, M37 | — |
| `issues.raise` | M09 site review, M18/M25 reports, M30 | — |
| `contacts.assigned_job.read` | M33 | — |

- **Server checks on every field endpoint, in order:**
  1. Active membership and tenant status.
  2. Permission key.
  3. **Active assignment** on the job. Capture and sign also require the task or signature request to be assigned to the caller.
  4. Job state (assigned, in_progress, rework; checks only for returned tasks).
  5. Task state and stage policy.
  6. Record version (`If-Match`).
- **Errors.** Unknown, cross-tenant or unassigned resources return **404** so nothing is disclosed [BRD p.14]. Known resources the caller may not act on return **403** with a `reasonCode`. Validation errors return 422 with `fieldErrors[]`. Stale versions return 409. Temporary outages return 503 with a `retryReference`.
- **Offline use.** The app keeps working offline on the cached session for up to `field.offline_session_max_hours` (proposed 72 h since the last successful refresh). After that, starting new captures requires signing in online. Queued items are kept (Q5).
- **Revocation.**
  - A silent push `session_revoked` or a 401 `SESSION_REVOKED` wipes tokens and cached job packages immediately.
  - The encrypted capture queue stays on the device, locked to the user, for authorised recovery [BRD p.5].
  - Removing a user revokes their sessions [BRD p.4].
- **Customer-mode exit.** After the customer journey, returning to the app requires device biometrics or the app password (`local_auth`). Customer screens set Android `FLAG_SECURE` and the iOS screen-capture guard (proposed).

### 0.6 Offline job package and local storage [BRD p.8–9]
- **Package.** `GET /api/v1/field/jobs/{jobId}/package` uses `ETag` = `job.version`. It downloads automatically:
  - when an assignment push arrives;
  - when M04 or M05 opens online;
  - from "Prepare offline jobs" (M42);
  - at app start, for today's and tomorrow's jobs.
- **Package contents:**
  - job, site, site pin version and location policy;
  - customer name, plus contacts only if permitted;
  - team names and roles;
  - equipment lines;
  - template label, groups and tasks (slots, capture instructions, camera default, dependencies, correction and location policies, assignee, required quantity, status);
  - accepted serial values for that job (offline duplicate pre-check);
  - open issues assigned to the user;
  - signature status summary;
  - design summary (designers only).
- **Local store.**
  - SQLCipher-encrypted SQLite, with the key in Keychain/Keystore.
  - Original files are AES-256-GCM encrypted in app-private storage and excluded from OS backups.
  - Nothing is exported to the gallery or the share sheet.
- **Overlay.** Screens show server state plus local captures that are not yet acknowledged (amber).
- **Purge.** A local original is deleted only when both conditions hold [BRD p.9]:
  1. The server has acknowledged it and verified its checksum.
  2. The task is accepted, or the job is approved/exported, or `field.local_purge_days` has elapsed (proposed 14).

  Failed and held items are never auto-purged.

### 0.7 Capture pipeline (photos, selfies, label/scan frames) [BRD p.8–9, p.13]
1. **Pre-checks:**
   - camera permission;
   - task capturable (assignment, dependencies, stage policy);
   - free storage (warn < 500 MB, block < 100 MB, proposed).
2. **Live view.** In-app camera only. There is no gallery or file picker anywhere in the evidence flows [BRD p.8 product rule]. A high-accuracy location stream runs only while a check-in or camera screen is visible. There is no background location.
3. **Shutter.** Captures the full-resolution original and freezes this metadata:

| Field | Notes |
|---|---|
| `clientAssetId` | UUIDv4. Also the idempotency key. |
| `jobId`, `taskId`, `slotId`, `clientAttemptId` | attempt at capture |
| `userId`, `deviceId`, `appVersion` | — |
| `deviceCapturedAt` | ISO 8601 with offset. Also `capturedAtUtc` and `siteTimezone`. |
| `fix` | `{lat, lng, accuracyM, fixTimeUtc, fixAgeS, provider, isMock}` or `null`. Never replaced by the site pin. |
| `distanceMDevice` | unrounded geodesic distance to the `sitePinVersionId` pin |
| `jobVersion`, `templateVersionId` | used for conflict detection |
| `connectivity` | online / offline (+ network type) |
| `cameraFacing`, `width`, `height`, `mimeType` | — |
| `clockDriftS` | (device now) − (last server time + monotonic elapsed since then) |
| `sha256` | computed over the original bytes as saved |
| `advisory` | `{blurScore, faceDetected?}` — advisory only [BRD p.8] |

4. **Save.** The original is written encrypted, a preview is generated locally, and a `LocalCapture` record is created in state `draft`.
5. **Review screen** (M08, M14, M45–M47).
   - **Use** → state `queued`.
   - **Retake** → the draft is securely deleted and a metadata-only `capture.discarded` event is queued (proposed, Q7).
6. **Sync engine** (0.8) uploads the item. Capture time, GPS, hash and attempt are immutable from step 3 onwards.

### 0.8 Upload and sync engine [BRD p.9, T05]
- **Queue kinds.** `check_in`, `asset`, `serial`, `resubmission`, `issue`, `signature`, `consent`, `notification_read`.
- **Dependencies.** Check-in before the assets of that arrival. Asset upload → asset registration → serial registration. Assets before the resubmission that references them.
- **States.** queued → uploading → synced | failed | held. Labels: "Queued", "Uploading n%", "Retry", "Synced", "Held for review".
- **Transport:**
  1. `POST /field/uploads` (init) returns presigned S3 multipart part URLs. Parts are 5 MiB; files under 5 MiB use a single PUT.
  2. `PUT` the parts.
  3. `POST /field/uploads/{id}/complete`. The server recomputes SHA-256. A mismatch returns 422 `CHECKSUM_MISMATCH`, and the client re-uploads from the encrypted original without re-encoding.
  4. `POST /field/tasks/{taskId}/assets` with `Idempotency-Key = clientAssetId`. Repeated calls return the same `assetId`, so each original is acknowledged once.
- **Retry.**
  - Exponential backoff (30 s doubling, max 15 min, with jitter).
  - Runs immediately when connectivity returns, when the app comes to the foreground, and on manual "Retry uploads".
  - Background execution: Android WorkManager (network constraint); iOS BGProcessingTask plus a background URLSession for the part PUTs.
  - The queue survives app kill and device restart.
- **Conflicts.** If the job version, assignment or template changed while the user was offline, the server accepts the asset into `restricted_review` (`202` + `reviewState`) with a reason (`job_version_changed`, `assignment_removed`, `template_changed`, `task_closed`). The item shows y "Held for review". Nothing is merged silently [BRD p.9].
- **Server time.** Every response's `Date` header updates `serverOffset`, which feeds `clockDriftS`. If `|clockDriftS|` exceeds `field.clock_drift_tolerance_s` (proposed 120 s), the asset is flagged `clock_drift` [BRD p.9].
- **Distance cross-check.** The server recomputes distance. If device and server values differ by more than 5 m (proposed), the asset is flagged `distance_mismatch`.

### 0.9 Location policy [BRD p.9]
- **Policy values.** Taken from `task_definition_version.location_policy`, falling back to platform settings:
  - `site_radius_m` — sample 50;
  - `accuracy_limit_m` — sample 20;
  - `max_fix_age_s` — proposed 30.

  These are configurable pilot values and are never hardcoded.
- **Distance.** WGS-84 geodesic (Karney) between the confirmed `site_pin_version` and the fix. Device and server both compute it. Unrounded values are stored as `numeric(9,2)`.
- **Reason codes**, evaluated in this order: `PERMISSION_DENIED` → `PRECISE_OFF` → `NO_FIX` → `MOCK_LOCATION` → `STALE_FIX` → `LOW_ACCURACY` → `OUT_OF_RADIUS` → `OK`. Poor accuracy and out-of-radius are different reasons with different UI.
- **Never** substitute the job pin for a missing measurement. Location is used only at check-in and capture, with no continuous tracking [BRD p.13].

### 0.10 Stage, dependency and retake policy [BRD p.6, p.8–9; T07]
- **Stage order** (from the template): arrival → baseline → equipment → installation (mid-stage) → storage → completion → field handoff.
- **Dependencies** lock tasks until their prerequisites are complete or under accepted review (CHK-01 → ARR-01/02/03; ARR-01 → MID-01; equipment line confirmed → PV-01/INV-01/BAT-*). Locked rows show the reason.
- **`correction_policy`** per task definition:
  - `retake_any_time` — e.g. ARR-02 property view; labels while accessible;
  - `current_stage_only` — ARR-01, MID-01, END-02 selfies;
  - `original_only` — restore the synced original or escalate.
- **Stage closure** for `current_stage_only` tasks (proposed, Q8) happens at the first of:
  - the first accepted capture of a later stage;
  - field submission (M51);
  - an office "stage passed" mark.

  After closure, capture and retake are blocked and the UI routes to compliance review (M30). Staged retakes and backdating are impossible [BRD p.9].

### 0.11 Notifications and push
- **Push** goes through FCM/APNs (provider TBD). The payload is `{type, notificationId, deepLink}`. The body carries at most the job number and suburb, with no customer personal data (proposed).
- **Local notifications** are generated on the device for `upload_paused` and `upload_failed` and merged into M23.
- Every return, signature request, expiry and decision creates a notification [BRD p.10].

### 0.12 Audit events emitted by M01–M28 (server, with actor, device, correlation id) [BRD p.5]
| Area | Events |
|---|---|
| Authentication | `auth.sign_in.succeeded` / `.failed` (no secrets), `auth.sign_out`, `auth.password_reset.requested` / `.completed`, `device.registered`, `device.permissions_updated` |
| Consent and location | `consent.location_notice.recorded`, `check_in.recorded`, `site_review.requested` |
| Evidence | `asset.received`, `asset.restricted_review`, `capture.discarded` |
| Serials | `serial.recorded`, `serial.duplicate_blocked` |
| Corrections | `issue.viewed`, `issue.resubmitted`, `attempt.created` |
| Signatures | `signature.signed`, `signature.issue_reported`, `signing.handover_started`, `signing.verification_sent` / `.verified` / `.failed`, `signing.session_closed`, `signing.token_consumed` |
| Notifications | `notification.read` |

---

## Screens

### M01 — Field sign in   (app: `SignInScreen`)
- **Sources:** `M01.html`; `M01_Field_sign_in.jpg`. No UI-folder equivalent.
- **Purpose / users:** Signs in invited field users: installer, technician, designer, electrician, and any custom role holding `field.app_login` [BRD p.4].
- **Layout (top → bottom):**
  1. `BrandHeader`: logo + "Solara"; right `Pill(g, smartphone, "Field app")`.
  2. `PhotoPanel` (202 px): bundled brand image (rooftop array). App asset, not business data.
  3. `.big` "Welcome to Solara"; subhead "Sign in with your company invitation."
  4. Field "Work email or mobile" (input cell; sample "leo@example.test").
  5. Field "Password" (masked input).
  6. Row: checkbox (square-check = checked) "Remember me" • `LinkButton` "Reset password".
  7. `PrimaryButton` arrow-right "Sign in".
  8. `SecondaryButton` mail "Activate invitation".
  9. small "Design preview • sample credentials only". This is prototype text. In production show the environment and version only in non-production builds ("Staging • 1.0.0 (123)"); hide it in production.
- **Data shown:** none from the API before sign-in.
- **Inputs:**

| Field | Type | Rules |
|---|---|---|
| `login` | text | Required, trimmed. Accepts an email (lower-cased) or an Australian mobile (`04xx xxx xxx` / `+614…`, normalised to E.164). Error: "Enter your work email or mobile number." Autofill hint `username`. |
| `password` | obscured text | Required. Show/hide eye toggle (48 px, added for accessibility). No complexity check at sign-in. Autofill `password`. |
| `rememberMe` | checkbox | Default checked. On: 30-day rolling refresh token. Off: session ends at sign-out or after 12 h (proposed). |

- **Actions:**

| Control | Behaviour |
|---|---|
| Sign in | `POST /api/v1/field/auth/sign-in {login, password, rememberMe, device{installationId, platform, model, osVersion, appVersion}}` → 200 `{accessToken, refreshToken, expiresIn, user{id, firstName, lastName, initials}, memberships[], firstRun}`. Then: more than one membership with app access → company picker sheet (Q2). `firstRun` or an undecided required permission → M02 (prototype href). Otherwise → M03. Audit `auth.sign_in.*`. |
| Reset password | Prototype href M32. Build: `PasswordResetScreen` (M32 layout, v3 style). Step 1: field "Work email or mobile" → `POST /api/v1/field/auth/password-reset` → always 202 with g alert "If an account matches, we've sent a 6-digit code." Step 2: fields "Code", "New password", "Confirm password" → `POST /api/v1/field/auth/password-reset/confirm` → 204 → back to M01 with g alert "Password updated. Sign in with your new password." A reset revokes all of the user's sessions. |
| Activate invitation | → M32 (field-app-2). |

- **States:**
  - **Loading:** spinner in the button; inputs disabled.
  - **Errors:** shown as an r AlertBox above "Sign in". Inputs are kept and the message is announced.

| Error code | Message |
|---|---|
| `INVALID_CREDENTIALS` | "Check your email or mobile and password." (generic) |
| `LOCKED` (5 failures / 15 min per login + device; configurable) | "Too many attempts. Try again in 15 minutes or reset your password." |
| `NO_APP_ACCESS` | "Your role does not include mobile app access. Ask your company administrator." |
| `INVITATION_PENDING` | "Activate your invitation before signing in." (focus moves to "Activate invitation") |
| `ACCOUNT_DEACTIVATED` | "Your access has been removed. Contact your company administrator." |
| `DEVICE_REVOKED` | "This device was signed out by your administrator. Sign in again." |
| `TENANT_RESTRICTED` | Sign-in succeeds. Banner y on M03: "{Company} access is restricted. Saved evidence can still upload." (Q4) |
| Offline | y AlertBox "No connection. Connect to the internet to sign in." |

  - **Already signed in** (valid refresh token): skip straight to M03, with a biometric unlock prompt if enabled.
- **Rules:**
  - Invitation by verified email or mobile; activation is required; a reusable password is never sent [BRD p.4].
  - Device-aware session revocation [BRD p.13].
  - Account-enumeration-safe messages.
  - Sign-in is rate-limited.

### M02 — Device permissions   (app: `DevicePermissionsScreen`)
- **Sources:** `M02.html`; `M02_Device_permissions.jpg`. No UI-folder equivalent.
- **Purpose / users:** All field users. Shown on first run, and from Profile → Permissions. Explains and requests the camera, precise location and notification permissions, and records the location notice consent [BRD p.8 Arrival, p.13 Privacy].
- **Layout:**
  1. `AppHeader`:
     - Back: on first run, asks "Sign out?" and then returns to M01; from Profile, plain back. Prototype href M01.
     - Title "Device permissions".
     - Overflow → M26.
  2. `.big` "Ready for site work"; subhead "Allow these features when a task needs them."
  3. `Panel` with 3 `ListItemRow`s:

| Row | Mark | Subtitle | Pill (sample) | Prototype href |
|---|---|---|---|---|
| Camera | g camera | "Photos and label scans" | `Pill(g, circle-check, "Allowed")` | M03 |
| Precise location | y locate-fixed | "At capture and check-in" | `Pill(y, clock-3, "Allow")` | M09 |
| Notifications | g bell | "Assignments and returns" | `Pill(g, circle-check, "Allowed")` | M23 |

  4. `AlertBox(g, circle-check, "You control access", "Location is recorded for work events. Continuous tracking is off.")`
  5. `Panel` h2 "Offline work"; p "Download assigned jobs while connected. Photos remain encrypted on this device until they sync."
  6. Bottom: `PrimaryButton` check "Allow and continue"; `LinkButton` "Troubleshoot access".
- **Data shown:** live OS permission status for each row (`permission_handler`). Mark and pill tone follow the status:

| Pill | Meaning |
|---|---|
| g circle-check "Allowed" | granted |
| y clock-3 "Allow" | not yet requested |
| r alert-circle "Not allowed" | denied — row tap opens OS settings |
| y alert-triangle "Approximate only" | location granted without precise accuracy (iOS reduced accuracy / Android coarse) |

  The location notice version comes from `GET /api/v1/field/me` → `locationNotice.version`.
- **Inputs:** none.
- **Actions:**

| Control | Behaviour |
|---|---|
| Row tap | Undetermined → OS prompt. Camera: `CAMERA`. Location: iOS `requestWhenInUse` + `requestTemporaryFullAccuracy(purposeKey "EvidenceCapture")`; Android `ACCESS_FINE_LOCATION`, never background. Notifications: iOS authorisation; Android 13 `POST_NOTIFICATIONS`. Permanently denied → open app settings. |
| Allow and continue | Prompts for each undecided permission in turn. Then `POST /api/v1/field/consents {type:"location_notice", version, outcome}` and `PUT /api/v1/field/devices/current {permissions{camera, location, preciseLocation, notifications}, pushToken, appVersion}` (both queued when offline). Then → M03 on first run, or back when opened from M24. Never blocked by a denial; capture screens re-check later. |
| Troubleshoot access | → M09 in permission mode (prototype href M09). |

- **States:**
  - Statuses are re-read whenever the app resumes.
  - All granted: unchanged layout.
  - Any denied: red pill; tap opens Settings.
  - Offline: consent is queued.
- **Rules:**
  - Explain camera and precise-location use and provide a permissions recovery path [BRD p.8].
  - Collect location only at relevant work events; no continuous tracking [BRD p.13].
  - Record consent, purpose and access to location data [BRD p.13].

### M03 — My day   (app: `MyDayScreen`, tab Today)
- **Sources:** `M03.html`; `M03_My_day.jpg`. No UI-folder equivalent.
- **Purpose / users:** Role-specific home for field users [BRD p.2 proposed additions]. Shows today's assigned jobs, the most urgent item, the next appointments and the sync status, including the last sync time [BRD p.8, p.13].
- **Layout:**
  1. Dark top bar: logo "Solara"; right: icon bell-dot → M23 (bell-dot when unread > 0, otherwise bell) and `Avatar` "LC". The avatar opens M24; this link is an assumption (no href in the design).
  2. `DarkHero`:
     - small "THU 17 DEC • MELBOURNE";
     - `.big` "Good morning, Leo";
     - p "2 jobs today • 1 correction".
  3. `LiftCard` (priority job):
     - row: `Pill(r, alert-circle, "Correction needed")` and b "SL-1048";
     - `PhotoPanel` (128 px);
     - h2 "Linden Road solar";
     - row map-pin "18 Linden Rd, Brighton";
     - row b "Evidence groups" with b "9 / 10", then `ProgressBar` 90 %;
     - `PrimaryButton` arrow-right "Review missing serial" (prototype href M15).
  4. Row: h2 "Up next" and `LinkButton` "All jobs" → M22.
  5. `Panel` → `ListItemRow`: mark b calendar-clock, "Cypress Road • Kew", small "14:30 / PV inspection", chevron-right. Prototype href M22; build: that job's M04.
  6. Sync row (y AlertBox as a link): cloud-upload, b "2 files queued", chevron-right → M13.
  7. `FootNav` with Today active.
- **Data shown** (`GET /api/v1/field/home`, merged with the local queue):

| Element | Source → format |
|---|---|
| Eyebrow | today in the tenant timezone, `EEE d MMM` upper case, + " • " + city label from `tenant.timezone` (Australia/Melbourne → "MELBOURNE") |
| Greeting | 05:00–11:59 "Good morning", 12:00–17:59 "Good afternoon", otherwise "Good evening"; + `user.first_name` |
| Summary | `counts.jobsToday` "{n} job(s) today" • `counts.openCorrections` "{n} correction(s)". The second part is omitted when 0. "No jobs today" when there are none. Appends " • Offline" when offline. |
| Priority job | `priority`. Selection: (1) the job with an open issue assigned to me, earliest `due_at` first; (2) a job in progress today; (3) the next scheduled job today. |
| Priority pill | open issue → r "Correction needed"; in progress → b circle-dot "In progress"; scheduled → b "Scheduled {HH:mm}"; only local items pending → y "Waiting to sync" |
| Cover photo | signed preview URL of the latest accepted ARR-02 property photo, otherwise a static map of the site pin (maps provider). Cached. |
| Job name, address | `job.name`; `site.address.short` |
| Evidence groups | complete groups / applicable groups (job level, same counting as M05), plus the local overlay |
| CTA | `priority.nextAction.label` + target. Open issue → "Review {reason label, lower case}" ("Review missing serial") → M15. In progress → "Continue checklist" → M05. Scheduled → "Open job" → M04. |
| Up next | up to 3 visits after the priority job: today, then the next working days. Title `street • suburb`; small `HH:mm / {visit.label}` |
| Sync row | local queue counts. queued/uploading > 0 → y "{n} file(s) queued". Any failed → r alert-circle "{n} upload(s) need retry". Empty → g cloud-check "All synced • {last sync HH:mm}" (BRD "last sync time"). |

- **Inputs:** none.
- **Actions:**

| Control | Behaviour |
|---|---|
| Bell | → M23 |
| Avatar | → M24 |
| Priority CTA | as in the table above |
| Card body tap | → M04 |
| All jobs | → M22 |
| Up next row | → M04 for that job |
| Sync row | → M13 |
| Pull to refresh | refetches `/field/home`, refreshes the packages for today's jobs, kicks the sync engine |

- **States:**
  - **Loading:** skeleton for the hero text and card.
  - **Offline:** cached data with " • Offline" appended.
  - **Empty** (no jobs, no corrections): the card is replaced by a Panel: h2 "No jobs today", p "New assignments appear here.", link "View upcoming" → M42.
  - **Error with no cache:** r AlertBox "Couldn't load your day." with button "Retry".
  - **Credential expired:** r AlertBox above the card "Your accreditation expired on {d MMM yyyy}. Installer work can't be assigned to you." → M24.
  - **Role variants:**
    - Designer / electrician: the priority card shows the next pending declaration ("Design sign-off • due 16:00") with CTA → M25 / M36.
    - Technician: the priority card shows the next assigned capture task, CTA → M34.
- **Rules:**
  - Only jobs with an active assignment for the user [BRD p.4].
  - Next task on a card, persistent sync status, large controls [BRD p.13].
  - Show today's jobs and the last sync time [BRD p.8].
  - Red = blocked or returned work [BRD p.2].

### M04 — Job details   (app: `JobDetailsScreen`)
- **Sources:** `M04.html`; `M04_Job_details.jpg`. No UI-folder equivalent; the admin overview is C09.
- **Purpose / users:** Any user assigned to the job. Shows dispatch details: address, directions, contacts, system, crew and access note, and the entry points to the checklist and check-in. Also triggers the offline download [BRD p.8].
- **Layout:**
  1. `AppHeader`: back (prototype M22), title "Job details", overflow → M26.
  2. `PhotoPanel` (175 px) with overlay `Pill(g, briefcase, "SL-1048")`.
  3. `.big` "Linden Road solar"; subhead "18 Linden Road, Brighton VIC 3186".
  4. 2-column grid: `SecondaryButton` navigation "Directions" and `SecondaryButton` phone "Contact".
  5. `Panel` h2 "Installation" with KeyValue rows: Type "PV + battery"; Capacity "11 kW / 30 kWh"; Installer "Leo Chen"; Customer "Amelia Park".
  6. `AlertBox(b, info, "Access note", "Use the side gate. Keep the driveway clear.")`
  7. Bottom: `PrimaryButton` list-checks "Open checklist"; `LinkButton` map-pin "Check in at site".
- **Data shown** (`GET /api/v1/field/jobs/{jobId}`, or the package when offline):

| Element | Source |
|---|---|
| Pill | `job.job_number` |
| Title | `job.name` |
| Subhead | `site.address.full` |
| Type | job type label (0.3) |
| Capacity | `system.dcKw` = Σ(panel qty × W) ÷ 1000, then " / " + `system.batteryUsableKwh` kWh. PV-only jobs show "{dcKw} kW". [BRD p.7 capacity check] |
| Installer | installer team members, lead first, comma-separated |
| Customer | `customer.display_name` |
| Access note | `site.access_note`. The AlertBox is hidden when blank. |
| Cover image | same rule as M03 |

- **Inputs:** none.
- **Actions:**

| Control | Behaviour |
|---|---|
| Directions | Opens the native maps app on user action only [BRD p.13]: iOS `maps://?daddr={lat},{lng}`, or a chooser with Google Maps; Android `google.navigation:q={lat},{lng}`, falling back to a `geo:` URI. Uses the confirmed site pin. No API call. (Prototype href M06 is a demo.) |
| Contact | → M33 Site contacts (field-app-2) |
| Open checklist | routes by the user's job role → M05 / M34 / M36 / M25 |
| Check in at site | → M06 |
| Screen open, online | `GET /field/jobs/{jobId}` and `GET /field/jobs/{jobId}/package` with `If-None-Match` |

- **States:**
  - **Loading:** skeleton.
  - **Offline with package:** normal view.
  - **Offline without package:** y AlertBox "This job isn't available offline. Connect to download it."; Open checklist and Check in are disabled.
  - **Assignment removed** (404/410 or `assignment_removed` push): full screen "You're no longer assigned to this job" with button "Back to jobs". Unsynced local items stay queued and will upload into restricted review.
  - **Job on hold:** y AlertBox "On hold — {reason}".
  - **Approved / exported:** n AlertBox lock "Locked record — Contact the office to request an amendment." All actions are view-only.
- **Rules:**
  - Opening a job reveals the address, directions, contacts, system, crew and next required task; download the current job version before travel [BRD p.8].
  - Customer contacts are available only while the user is assigned (see M33 copy).

### M05 — Job checklist   (app: `JobChecklistScreen`)
- **Sources:** `M05.html`; `M05_Job_checklist.jpg`. Admin counterpart C12. UI-folder admin view `03-Job-Workflow/05-Requirements.jpg` belongs to the company-admin spec.
- **Purpose / users:** Installers on the job (the technician variant is M34). Shows every evidence group as red or green with counts, plus the next action [BRD p.8–9, p.13].
- **Layout:**
  1. `AppHeader`: back → M04, title "Job checklist", overflow → M26.
  2. `Panel.dark`:
     - eyebrow "SL-1048 / PVB v4" with `Pill(r, alert-circle, "1 alert")`;
     - row b "9 of 10 groups complete" with b "90%";
     - `ProgressBar` (yellow fill on dark).
  3. `Panel` of `TaskRow`s (tight rows), in template display order:

| # | Label | Pill (sample) | Task codes (seed) | Prototype href | Build target |
|---|---|---|---|---|---|
| 1 | Start • letterbox | g "1 / 1" | ARR-01 | M27 | camera, or review when captured (M45) |
| 2 | Front of property | g "1 / 1" | ARR-02 | M08 | M07 / M08 |
| 3 | Switchboard | g "1 / 1" | ARR-03 | M34 | camera / review |
| 4 | Back panel label | g "1 / 1" | PV-01 | M34 | camera / review |
| 5 | PV serials | g "22 / 22" | PV-04 | M11 | PV slot list (M34/M49/M55) |
| 6 | Mid-stage • rails | g "1 / 1" | MID-01 | M28 | M28 / M46 |
| 7 | Inverter label and serial | g "1 / 1" | INV-01 | M34 | M50 |
| 8 | Battery serials | **r "5 / 6"** (red row, alert-circle) | BAT-03 (+ BAT-01/02, Q9) | M10 | M10, or M15 while an issue is open |
| 9 | Battery hazard labels | g "1 / 1" | BAT-04 | M34 | camera / review |
| 10 | Completion evidence | g "3 / 3" | END-01 (+ END-02, Q9) | M29 | M29 / M47 |

  4. Bottom: `PrimaryButton` alert-circle "Resolve battery serial" (prototype M15); `LinkButton` signature "View all signatures" → M17.
- **Data shown** (`GET /api/v1/field/jobs/{jobId}/checklist`, offline from the package, both with the local overlay):
  - Eyebrow: `job.job_number` + " / " + `template.code` + " v" + `template.version`.
  - Alert pill: red groups + failed uploads for this job, shown as "{n} alert(s)". Hidden when 0.
  - Summary: complete groups / applicable groups; percent = floor.
  - Rows: `groups[]{code, label, order, state, acceptedOrSyncedCount, requiredCount, localQueuedCount, notRequiredReason, lockedReason, target}`.
  - Required counts come from the equipment snapshot (template quantity rules): 22 panels → 22 serial slots; 6 battery modules → 6 slots; completion = array + each inverter + battery (3) [BRD p.6 quantity rule].
  - Row tone follows 0.4:
    - not-required groups go last, with n "Not required" and a small reason line, and are excluded from the denominator;
    - locked groups show n lock "Locked" with the reason ("Starts after Start • letterbox").
  - This differs from the sample, which shows no Not-required rows. Showing them is required by [BRD p.6] ("a 0/0 row must never look like a successful inspection").
- **Inputs:** none.
- **Actions:**
  - **Row tap (build rule):**
    - group with an open issue → M15;
    - serial group → its slot list;
    - incomplete photo group → camera for the first empty slot;
    - complete photo group → review screen in view mode;
    - locked group → bottom sheet with the reason;
    - task assigned to someone else → read-only detail (no capture). Capture is only offered for the caller's own tasks [BRD p.4 control test].
  - **Primary button** = `nextAction` from the API (recomputed locally offline):
    - open issue → "Resolve {target label}" → M15;
    - next capturable task in the current stage → "Continue: {group label}" → capture;
    - all captured and synced → "Before you leave" → M51;
    - field work submitted → hidden.
  - **View all signatures** → M17.
  - **Pull to refresh** → refetch the checklist.
- **States:**
  - **Loading:** skeleton.
  - **Offline:** small n pill "Offline" beside the eyebrow; counts come from the package plus the local queue.
  - **Package outdated** (push `job_updated` or ETag mismatch): y AlertBox "This job was updated. Download the latest version before capturing more evidence." with button "Download". Earlier captures upload into restricted review if they conflict.
  - **No tasks for me:** Panel "No tasks are assigned to you on this job."
  - **Job locked** (approved/exported): read-only; no primary button.
- **Rules:**
  - Tasks are instantiated from the published template.
  - Field users cannot add, remove, rename, waive or reorder tasks [BRD p.6].
  - Red = missing or returned; green = completed and synced [BRD p.2, p.13].
  - Six modules create six slots; five scans leave one red alert [BRD p.6, T06].
  - Show progress before the camera [BRD p.13].

### M06 — Site check-in   (app: `SiteCheckInScreen`)
- **Sources:** `M06.html`; `M06_Site_check_in.jpg`. Task CHK-01. No UI-folder equivalent.
- **Purpose / users:** Assigned field users arriving on site. Confirms position and GPS quality before arrival evidence. Records one check-in per arrival [BRD p.8–9; Task CHK-01].
- **Layout:**
  1. `AppHeader`: back → M04, title "Site check-in", overflow → M26.
  2. `.big` "Linden Road solar"; subhead "SL-1048 / Brighton, VIC".
  3. `MapPanel` (227 px):
     - green site pin;
     - dashed radius circle (radius = policy `site_radius_m`);
     - blue device dot with an accuracy halo;
     - dashed connector between them;
     - overlay segmented pill "Map / Satellite" (Map selected by default). Pinch and zoom are allowed.
  4. `Panel`: h2 "Current position" with `Pill(g, circle-check, "In range")`; KeyValue rows: From site "18 m"; GPS accuracy "±6 m"; Local time "08:36 AEDT"; Coordinates "−37.90923, 144.99252".
  5. `AlertBox(g, circle-check, "Within site radius", "The blue dot is your location. The green pin marks the job site.")`
  6. Bottom: `PrimaryButton` camera "Start arrival evidence" (prototype M27); `LinkButton` locate-fixed "Location problem" → M09.
- **Data shown:**
  - `site.pin` (lat, lng, `site_pin_version_id`) and the location policy (package).
  - Live device fix from a high-accuracy stream, active only on this screen.
  - Distance: geodesic and unrounded, displayed rounded (0.3).
  - Local time: now, in the site timezone.
- **State matrix** (pill / alert / primary button):

| Reason | Pill | AlertBox | Primary button |
|---|---|---|---|
| Locating | b loader "Locating…" | b "Finding your location" / "Stay outdoors with a clear view of the sky." KeyValues show "—". | disabled "Waiting for GPS" |
| OK | g circle-check "In range" | g "Within site radius" (as designed) | enabled |
| LOW_ACCURACY | y alert-triangle "Low accuracy" | y "GPS accuracy is too low" / "Accuracy is ±38 m. The limit is ±20 m. Wait for a better reading." | disabled |
| STALE_FIX | y clock-3 "Stale reading" | y "Reading is out of date" / "The last reading is 2 min old." | disabled; "Retry GPS" shown |
| OUT_OF_RADIUS | r alert-circle "Out of range" | r "Location needs attention" / "You are 112 m from the confirmed pin. The site radius is 50 m." | replaced by "Retry GPS" + "Location problem" |
| PERMISSION_DENIED / PRECISE_OFF | r "Location off" / y "Approximate only" | r "Precise location is required for check-in." | "Open settings" |
| MOCK_LOCATION | r "Location anomaly" | r "Your device reports a simulated location. Turn off apps that change location." | disabled; flag recorded |
| Site review requested (after M09) | y shield-alert "Site review requested" | y "Capture is allowed. Each photo is flagged for review until the office confirms the site pin." | enabled (Q3) |

- **Inputs:** Map/Satellite toggle (map style only).
- **Actions:**
  - **Start arrival evidence:**
    1. `POST /api/v1/field/jobs/{jobId}/check-ins` with `{clientCheckInId, fix{lat, lng, accuracyM, fixTimeUtc, fixAgeS, provider, isMock}, deviceTime (ISO + offset), deviceTimeUtc, distanceMDevice, sitePinVersionId, jobVersion, connectivity}`. Queued when offline; idempotent on `clientCheckInId`.
    2. Response 201 `{checkInId, distanceMServer, status, radiusM, accuracyLimitM, serverReceivedAt}`.
    3. → first arrival task for this user: ARR-01 Start selfie (M27).
    4. The server moves the job Assigned → In progress on the first accepted field activity [BRD p.10]. Audit `check_in.recorded`.
  - **Location problem** → M09.
- **States:**
  - Offline: fully functional with the cached pin; small b note "Check-in saved on this device. It will sync later."
  - No package: "Download this job first" + button.
- **Rules:**
  - Distance is computed on the device and again on the server; unrounded values are kept; display "18 m from site, accuracy ±6 m, 10:42 AEDT"; both markers are mapped [BRD p.9].
  - Missing, stale or coarse fixes show Retry GPS and a reason; poor accuracy is distinct from out-of-radius; the job pin is never substituted [BRD p.9].
  - The 50 m radius and 20 m accuracy are configurable examples [BRD p.9].
  - CHK-01: "Each arrival — Retry GPS or request site review".

### M07 — Property photo   (app: `EvidenceCameraScreen`, ARR-02 variant)
- **Sources:** `M07.html`; `M07_Property_photo.jpg`. Task ARR-02. Same widget as M27, M28 and M29. No UI-folder equivalent.
- **Purpose / users:** Installer or technician assigned to ARR-02. Camera-only capture of the property front with live GPS and time [BRD p.8].
- **Layout (`CameraScaffold`):**
  1. Header: back (prototype M05); title "Property photo"; right circle-help → M26.
  2. Row: `Pill(g, locate-fixed, "GPS ±6 m")` (live); b "SL-1048".
  3. h2 "Show the front of the property." This is `task_definition.capture_instruction`. Multi-slot tasks append progress, e.g. "Show the installed inverter. (2 of 3)" [BRD p.13].
  4. Viewfinder (256 px, inner guide frame). Rear camera by default (`camera_default`).
  5. Row: map-pin "14 m from site" and "08:42 AEDT" (both live).
  6. p "Capture the actual stage. No gallery uploads."
  7. Controls:
     - zap = flash mode off/auto/on (icons zap / zap-off; prototype href M26 is a demo);
     - `ShutterButton` with camera icon;
     - rotate-cw = switch front/rear camera (prototype href M09 is a demo, Q11).
  8. small "Tap to capture".
- **Data shown:** task label and instruction; live fix and distance to the site pin; site-local time.
  - GPS pill tones: g when accuracy ≤ limit and the fix is fresh; y "GPS ±38 m" or "GPS stale"; r "No GPS".
  - The distance text turns red when outside the radius.
- **Inputs:** none (camera controls only).
- **Actions:**
  - **Shutter:** runs the capture pipeline (0.7) — original + frozen metadata + SHA-256, encrypted save — then → Review photo (M08).
  - The shutter stays enabled even when the GPS state is poor, so contemporaneous evidence is never lost. M08 flags the capture. Exception: tasks whose location policy has `strict = true` disable the shutter until a valid fix exists ("Waiting for GPS"), Q3.
  - **Back:** leaves without saving.
- **States:**
  - **Camera permission denied:** the viewfinder is replaced by a Panel "Camera access needed" / "Allow camera access in Settings to capture evidence." with button "Open settings".
  - **Dependency unmet** (no check-in for this arrival): r AlertBox "Check in at the site first." with button "Check in" → M06.
  - **Stage passed** (`current_stage_only` closed): shutter disabled; r AlertBox "This stage has passed. Request a compliance review instead." with link → M30.
  - **Low storage:** y AlertBox "Device storage is low. Free up space so evidence can be saved." Blocks capture below 100 MB.
  - **Task not assigned to the caller:** not reachable (404 on deep link).
- **Rules:**
  - Use the in-app camera for site evidence and disable gallery import [BRD p.8].
  - Show the assignment, capture instruction and progress before the camera [BRD p.13].
  - Capture metadata as listed [BRD p.9].
  - ARR-02: "One property view; check readability and site match".

### M08 — Review photo   (app: `EvidenceReviewScreen`)
- **Sources:** `M08.html`; `M08_Review_photo.jpg`. The same widget renders M45, M46 and M47 (field-app-2). No UI-folder equivalent.
- **Purpose / users:** The capturing user confirms the image, GPS and time together before accepting [BRD p.13]. The same screen in **view mode** shows a saved photo.
- **Layout:**
  1. `AppHeader`: back (prototype M07; asks before discarding), title "Review photo", overflow → M26.
  2. `PhotoPanel` (220 px): the captured original from the local encrypted file, with overlay `Pill(g, camera, "Original")`.
  3. Row: h2 "Capture details" with `Pill(g, circle-check, "Inside 50 m")`. The radius comes from the policy.
  4. `MapPanel` (138 px): site pin, radius circle, capture point and connector; overlay "Map / Satellite".
  5. `Panel` KeyValue rows: Distance from site "14 m"; GPS accuracy "±6 m"; Time "17 Dec • 08:42 AEDT"; Location "−37.90923, 144.99247".
  6. Bottom: 2-column grid of `SecondaryButton` rotate-ccw "Retake" (→ M07) and `PrimaryButton` check "Use photo" (prototype M05); small "Retake only during the current installation stage."
- **Data shown:** from the frozen `LocalCapture` (not live): `distanceMDevice`, `fix.accuracyM`, `deviceCapturedAt` in the site timezone, and `fix` lat/lng.
- **Location and quality pill variants** (shown with a matching AlertBox under the map):

| Condition | Pill | AlertBox |
|---|---|---|
| OK | g circle-check "Inside {r} m" | none |
| OUT_OF_RADIUS | r alert-circle "Outside {r} m" | r "This photo was taken {d} m from the site pin. It will be flagged for review." |
| LOW_ACCURACY | y alert-triangle "Low accuracy" | y "Accuracy was ±{a} m (limit ±{l} m). Retake after a better reading if you are still at this stage." |
| NO_FIX | r "No GPS fix" | r "No location was available at capture. The photo will be held for review." (Location row shows "Not available") |
| Clock drift | y clock-3 "Check time" | y "Your device clock differs from server time by {n} min. The capture time will be reviewed." |
| Blur (advisory) | — | y "This photo may be blurred. Retake if the subject isn't clear." (Use photo still allowed) |

- **Inputs:** none.
- **Actions:**
  - **Use photo:**
    1. `LocalCapture` → `queued`; added to the upload queue; linked to the task's open attempt (a `clientAttemptId` is created locally if needed).
    2. Navigates to the next capturable task in the same stage (guided sequence, e.g. M45 → M07), otherwise back to M05. The checklist row stays amber until acknowledged.
    3. Background calls: `POST /field/tasks/{taskId}/attempts` (if new) → `POST /field/uploads` → part PUTs → `POST /field/uploads/{id}/complete` → `POST /field/tasks/{taskId}/assets`.
  - **Retake:** securely deletes the draft, queues the metadata-only `capture.discarded` event, → M07. Disabled with the reason "This stage has passed" when the correction policy forbids a retake.
  - **View mode** (opened from the checklist or history for a saved asset):
    - status pill: y "Queued" / b "Uploading n%" / g "Synced" / g "Accepted" / r "Returned"; extra KeyValue "Uploaded" = server receipt time;
    - buttons "Retake" (only if the policy allows and the stage is current; creates a superseding asset and keeps the previous one) and "Done";
    - remote assets load via `GET /api/v1/field/assets/{assetId}` (signed preview URL, 5-minute TTL).
- **States:**
  - Offline map: schematic markers without tiles + caption "Map unavailable offline".
  - Corrupt file: r AlertBox "This file can't be opened. Retake if you're still at this stage."
- **Rules:**
  - Confirm the image, GPS and time together [BRD p.13].
  - Display e.g. "18 m from site, accuracy ±6 m" [BRD p.9].
  - Retake only within the current stage; keep originals [BRD p.2, p.8–9].
  - Amber until acknowledged [BRD p.13].

### M09 — Location alert   (app: `LocationAlertScreen`)
- **Sources:** `M09.html`; `M09_Location_alert.jpg`. Linked from M06, M02, M26 and camera screens. No UI-folder equivalent.
- **Purpose / users:** Any capturing user. Explains why the position is not acceptable — out of range, poor accuracy, stale fix or permission — and gives recovery paths [BRD p.9].
- **Layout:**
  1. `AppHeader`: back → M06, title "Location alert", overflow → M26.
  2. `MapPanel` (205 px): site pin and radius; the device dot is far outside; dashed connector; overlay "Map / Satellite".
  3. `AlertBox(r, alert-triangle, "Location needs attention", "You are 112 m from the confirmed pin. The sample site radius is 50 m.")` Production copy: "You are {d} m from the confirmed pin. The site radius is {r} m."
  4. `Panel` h2 "GPS reading", KeyValue rows: Reported accuracy "±38 m" (red when > limit); Fix age "2 min" (amber when > max age); Precise location "Required" (values "On", "Required", "Approximate only").
  5. p "Check the address and enable precise location. Wait for a new reading. Report an incorrect site pin to your administrator."
  6. Bottom: `PrimaryButton` locate-fixed "Retry GPS" (→ M06); `SecondaryButton` flag "Request site review" (prototype M30).
- **Data shown:** latest fix, permission state, policy and site pin. The **primary reason** (precedence in 0.9) sets the AlertBox; other failing values are coloured in the panel.

| Reason | AlertBox title / body |
|---|---|
| PERMISSION_DENIED | "Location is turned off" / "Allow precise location for Solara in Settings." (Retry is replaced by "Open settings") |
| PRECISE_OFF | "Precise location is off" / "Approximate location can't confirm the site." |
| NO_FIX | "No GPS reading" / "Move outdoors and wait for a reading." |
| MOCK_LOCATION | "Location can't be trusted" / "Turn off apps that simulate location." |
| STALE_FIX | "Reading is out of date" / "The last reading is {age} old." |
| LOW_ACCURACY | "GPS accuracy is too low" / "Reported accuracy is ±{a} m. The limit is ±{l} m." |
| OUT_OF_RADIUS | "Location needs attention" / "You are {d} m from the confirmed pin. The site radius is {r} m." |

- **Inputs:** none on this screen. The site review form follows the M30 pattern (field-app-2):
  - Reason (select, required): "Site pin is in the wrong place" | "GPS is unreliable at this site" | "Other";
  - Note (text, required, 10–500 characters).
- **Actions:**
  - **Retry GPS:** one fresh high-accuracy fix (30 s timeout; spinner "Getting a new reading…"), then re-evaluate. OK → pop to M06 ("In range"); otherwise update the values in place.
  - **Request site review:**
    1. `POST /api/v1/field/jobs/{jobId}/site-review-requests {clientRequestId, reason, note, fix, checkInClientId}` → 201 `{issueId, reference}`. Creates an issue of type `site_review`.
    2. Company reviewers are notified (in-app + email; it appears in `/review-queue` and `/audit-issues`). Audit `site_review.requested`.
    3. → back to M06 in the "Site review requested" state. Queued when offline, with b note "Request saved. It will send when you reconnect."
  - **Open settings:** OS app settings.
- **States:** GPS works offline, so Retry works offline. There is no loading state beyond the Retry spinner.
- **Rules:**
  - Distinguish poor accuracy from out-of-radius; flag clock drift and location anomalies; never substitute the job pin [BRD p.9].
  - Provide a permissions recovery path [BRD p.8].
  - CHK-01: "Retry GPS or request site review".
  - A location reading supports review but cannot establish identity [BRD p.9].

### M10 — Battery serials   (app: `SerialSlotsScreen`, battery variant)
- **Sources:** `M10.html`; `M10_Battery_serials.jpg`. Tasks BAT-03 (serials) and BAT-02 (module labels, Q9). Admin counterparts C11 (reconciliation) and C12. No UI-folder equivalent.
- **Purpose / users:** Technician or installer assigned to the battery serial task. Shows expected versus received module serials and leads to scanning or recovery [BRD p.6, p.8].
- **Layout:**
  1. `AppHeader`: back → M05, title "Battery serials", overflow → M26.
  2. `.big` "Baycell BC-5"; subhead "6 modules / 30 kWh usable".
  3. `Panel`:
     - row b "5 of 6 synced" with b "83%", then `ProgressBar`;
     - tight `TaskRow`s, one per slot:
       - "Module 01" … "Module 05": teal, circle-check, `Pill(g, "250384760997")` etc. Prototype href M14.
       - "Module 06": red, alert-circle, `Pill(r, "Missing")`. Prototype href M15.
  4. `AlertBox(r, alert-triangle, "One serial outstanding", "Look for a pending original in the sync queue before scanning again.")`
  5. Bottom:
     - `PrimaryButton` cloud-upload "Check saved scans" → M13;
     - `SecondaryButton` scan-barcode "Scan during installation" → M11;
     - `LinkButton` "View correction request" → M15.
- **Data shown** (`GET /api/v1/field/tasks/{taskId}`, or the package + local overlay):
  - Title: `equipment_line.brand` + " " + `model`.
  - Subhead: `quantity` + " " + plural of `serial_unit` ("modules") + " / " + (`battery_usable_kwh` × qty, or the system usable total) + " kWh usable".
  - Header: synced slots / required slots; percent = floor.
  - Slot states:

| State | Row | Pill |
|---|---|---|
| synced | teal circle-check | g value |
| queued locally | ink clock-3 | y value, plus small "Queued" |
| uploading | ink | b "Uploading" |
| upload failed | red alert-circle | r "Retry" |
| missing, while a return is open, the job is overdue, or at Before-you-leave | red | r "Missing" |
| missing, otherwise | ink | n "Not scanned" |
| duplicate blocked | red | r "Duplicate" |
| held | ink | y "Held" |
| not required | muted | n "Not required" + reason |

  - Serials are text and keep their leading zeros [BRD p.6].
- **AlertBox variants:**

| Condition | AlertBox |
|---|---|
| Missing > 0 and a local original exists for the slot | y clock-3 "Original found on this device" / "Module 06 is waiting to upload." |
| Missing > 0 and no local original | r "One serial outstanding" (as designed; plural "{n} serials outstanding") |
| All synced | g circle-check "All 6 serials received" |

- **Inputs:** none.
- **Actions:**

| Control | Behaviour |
|---|---|
| Slot row, synced / queued | → M14 in view mode |
| Slot row, missing with an open issue | → M15 |
| Slot row, missing without an issue | → M11 for that slot |
| Check saved scans | → M13, filtered to this job |
| Scan during installation | → M11 for the first empty slot. Disabled when the task is closed and the correction policy forbids rescans, with r note "Scanning is closed for this task. Ask your reviewer." |
| View correction request | → M15. Visible only while an issue is open on this task. |

- **States:** loading skeleton; offline (package + overlay); task locked (dependency BAT-02 / equipment line unconfirmed) → n AlertBox with the reason.
- **Rules:**
  - Quantity rule: six modules create six distinct slots; five unique scans leave one red alert [BRD p.6].
  - Show counts such as 5/6; a missing module prevents final approval [BRD p.8].
  - Restore the synced original or request a valid correction (BAT-02/03); check the sync queue before rescanning (M10 copy).
  - T06.

### M11 — Scan serial   (app: `SerialScanScreen`)
- **Sources:** `M11.html`; `M11_Scan_serial.jpg`. Used for PV-04, INV-01 and BAT-03 slots. No UI-folder equivalent.
- **Purpose / users:** Users holding `serials.scan` on the task. Scans a barcode or QR code while keeping the original frame as evidence [BRD p.8].
- **Layout (`CameraScaffold`):**
  1. Header: back (prototype M05; build: the slot list), title "Scan serial", right circle-help → M26.
  2. Row: `Pill(g, locate-fixed, "GPS ±6 m")`; b "SL-1048".
  3. h2 "Battery module 05 of 06", i.e. `{unit label} {nn} of {NN}`.
  4. Viewfinder (305 px) with the scan line and inner guide frame.
  5. Row: map-pin "18 m from site" and "10:42 AEDT".
  6. p "Keep the full label inside the frame."
  7. Controls: zap (torch); `ShutterButton` with scan-line icon; rotate-cw (switch camera). The prototype hrefs M26 and M09 on the side controls are demos.
  8. small "Tap to scan".
- **Behaviour:**
  - **Live decoding:** on-device (Google ML Kit / Apple Vision). Formats: Code 128, Code 39, EAN-13, DataMatrix, QR. The code inside the guide frame is highlighted.
  - **Tap:**
    1. Capture a full-resolution still and decode **from that still**, so the evidence frame is the decoded frame.
    2. Several codes → bottom sheet "Choose the serial" listing the values.
    3. No code → inline r AlertBox "No serial found. Keep the full label inside the frame and try again." The frame is discarded.
  - **Pattern check:** the decoded value is checked against `product.serial_pattern` when the catalogue provides one. A mismatch is advisory: y "Check format" on M14 (Q10).
  - **Offline duplicate pre-check** (same job, from the package and local records): a hit → M12; otherwise → M14 carrying the value and the frame.
  - Metadata is the same as 0.7, plus `decode{symbology, rawValue, boundingBox}`.
- **Data shown:** slot label and counts; live GPS and time.
- **Inputs:** none.
- **States:** camera denied (as M07); torch unavailable (hide zap); GPS tones (as M07); task closed (as M10).
- **Rules:**
  - Accept barcode or QR and retain the original frame; count distinct accepted units per model and quantity [BRD p.8].
  - Preserve leading zeros [BRD p.6].
  - Manual correction needs a reason and the original label (see M14) [BRD p.8].

### M12 — Duplicate serial   (app: `DuplicateSerialScreen`)
- **Sources:** `M12.html`; `M12_Duplicate_serial.jpg`. Also reached from M26 "Serial already scanned". No UI-folder equivalent.
- **Purpose / users:** The scanning user. Prevents one serial from filling two slots and shows the existing record [BRD p.8; PV-04; T06].
- **Layout:**
  1. `AppHeader`: back → M10, title "Duplicate serial", overflow → M26.
  2. `PhotoPanel` (166 px): the existing record's original label frame. Swiping shows the new scan frame, captioned "This scan" (addition for comparison).
  3. `AlertBox(r, alert-triangle, "Already recorded", "250384761029 belongs to module 05. Module 06 is still missing.")`
  4. `Panel` h2 "Existing record", KeyValue rows: Job "SL-1048"; Captured "10:42 AEDT"; Recorded by "Leo Chen"; Status "Synced".
  5. p "Compare the original label with the unit you are recording. Do not change digits to bypass a duplicate."
  6. Bottom: `PrimaryButton` scan "Review module 05" (→ M14 view of the existing record); `SecondaryButton` cloud-upload "Check sync queue" → M13.
- **Data shown:** local check, or `GET /api/v1/field/serials/duplicate-check?taskId=&value=` → `{duplicate, scope: job|tenant|platform, existing{jobNumber, slotLabel, capturedAtLocal, recordedByName, status}}`. Copy varies by scope:

| Scope | AlertBox body | Existing record panel |
|---|---|---|
| job | "{value} belongs to {slot label lower}. {Target slot} is still missing." | shown |
| tenant, other job | "{value} is recorded on {jobNumber} ({slot label}). Check the label before continuing." | shown |
| platform, other company | "This serial is already registered on another record. Your reviewer has been notified." | hidden; no identifiers disclosed [BRD p.14] |

- **Inputs:** none. Manual editing of the value is not offered here [M12 copy].
- **Actions:**
  - Review module 05 → M14 (view mode).
  - Check sync queue → M13.
  - Leaving the screen: the blocked scan is stored as an asset with `review_state = duplicate_blocked`. It is uploaded but not counted, and `serial.duplicate_blocked` is audited, so reviewers can see attempts (Q12).
- **States:** offline → only the same-job check is possible. Cross-job checks run at sync: a server 409 `DUPLICATE_SERIAL` turns the slot red ("Duplicate"), raises the alert "Serial duplicate found", and opening it shows M12.
- **Rules:**
  - Reject duplicates within the model scope and check the source label (PV-04).
  - Count distinct accepted units [BRD p.8].
  - T06: a duplicate prevents approval; serial images and history stay attached.

### M13 — Sync centre   (app: `SyncCentreScreen`, tab Sync)
- **Sources:** `M13.html`; `M13_Sync_centre.jpg`. Related: M31 Offline mode (field-app-2). No UI-folder equivalent.
- **Purpose / users:** All field users. Shows the offline queue with original timestamps and lets the user retry uploads [BRD p.9; SYNC-01; T05].
- **Layout:**
  1. `AppHeader`: back → M03, title "Sync centre", overflow → M26.
  2. `Panel.dark`:
     - eyebrow "Device storage" with `Pill(g, circle-check, "Online")` (offline: `Pill(n, wifi-off, "Offline")`);
     - `.big` "2 files waiting";
     - p "Your originals are encrypted and saved."
  3. `Panel` h2 "Upload queue" with `ListItemRow`s:
     - mark r battery, "Module 06", small "Captured 10:43 • SL-1048", `Pill(r, alert-circle, "Retry")`. Prototype href M16.
     - mark y images, "Site notes", small "Captured 11:00 • SL-1048", `Pill(y, clock-3, "Queued")`. Prototype href M31.
  4. `AlertBox(b, info, "Original time is preserved", "Retry restores the original photo and GPS. It does not create another capture.")`
  5. Bottom: `PrimaryButton` refresh-cw "Retry uploads"; `LinkButton` wifi-off "View offline mode" → M31.
  6. `FootNav` with Sync active.
- **Data shown** (local queue):
  - Title = slot or task label.
  - Small = "Captured {HH:mm} • {jobNumber}", in the site timezone of the original capture.
  - Mark icon by kind: battery (battery serial), sun (panel serial), zap (inverter), camera (photo), user (selfie), images (site notes / multi-photo), signature, file-text (document), map-pin (check-in).
  - Mark tone and pill by state:

| State | Pill |
|---|---|
| queued | y clock-3 "Queued" |
| uploading | b loader "Uploading 45%" |
| failed | r alert-circle "Retry" (small reason appended, e.g. " • upload failed") |
| held (restricted review) | y shield-alert "Held for review" (small "Job changed while offline") |
| synced | g "Synced", in a collapsible section "Recently synced" for 24 h (addition) |

  - `.big`: "{n} file(s) waiting" (queued + uploading + failed + held).
  - Last sync: the dark panel p becomes "All files synced. Last sync {HH:mm} AEDT." when empty [BRD p.8].
- **Inputs:** none.
- **Actions:**
  - **Row tap:** if the item belongs to a task with an open correction → M16 (Resubmit task), as in the prototype. Otherwise → `QueueItemDetailSheet` (new; v3 style) with preview, Captured, Distance • accuracy, attempt, state, last error and button "Retry now".
  - **Retry uploads:** runs the queue now, ignoring backoff, for failed and queued items; progress shows per row. When an item tied to an open correction syncs, a b banner appears: "Module 06 synced. Resubmit the task." with action "Resubmit" → M16.
  - **View offline mode** → M31.
  - **Pull to refresh:** reconciles acknowledgements with `GET /api/v1/field/uploads/status?clientAssetIds=…` (also used after reinstall or a crash).
- **States:**
  - **Empty:** `.big` "All files synced"; list text "Nothing waiting to upload."
  - **Offline:** pill n "Offline"; Retry disabled, label "Waiting for connection".
  - **Session expired:** r AlertBox "Sign in to continue uploading. Your files stay saved on this device." with button "Sign in".
  - **Low storage:** y AlertBox.
  - **Revoked:** items locked, n AlertBox "Uploads are paused. Contact your administrator to recover saved evidence."
- **Rules:**
  - Encrypt cached files; persist the queue through restarts; resume in parts; compare checksums; acknowledge each original ID once; display queued, uploading, failed and synced; retry without changing capture time or location [BRD p.9].
  - Conflicts are preserved in restricted review, never merged silently [BRD p.9].
  - T05: one original record remains, with unchanged GPS, accuracy and local time, and a separate server receipt.

### M14 — Scan result   (app: `ScanResultScreen`)
- **Sources:** `M14.html`; `M14_Scan_result.jpg`. Admin counterpart C14. No UI-folder equivalent.
- **Purpose / users:** The scanning user. Confirms the decoded serial against its frame, map and location before saving. In **view mode** it is the detail view of a saved serial.
- **Layout:**
  1. `AppHeader`: back → M11, title "Scan result", overflow → M26.
  2. `PhotoPanel` (167 px): the scan frame.
  3. Row: `.serial` "250384761029" with `Pill(g, circle-check, "Read")`.
  4. p "Battery module 05 / Baycell BC-5" (slot label / model).
  5. `MapPanel` (132 px).
  6. `Panel` KeyValue rows: Job "SL-1048"; Distance "18 m • ±6 m"; Captured "10:42 AEDT"; GPS "−37.90923, 144.99252".
  7. Bottom: grid of `SecondaryButton` scan-line "Rescan" (→ M11) and `PrimaryButton` check "Save serial" (prototype M10); `LinkButton` "See duplicate warning" → M12.
- **Data shown:** the decoded value and frame (new mode), or `serial_record` + source asset (view mode).
  - Pill variants: g "Read"; y alert-triangle "Check format" (pattern mismatch, advisory); r "Duplicate" (Save disabled).
  - View mode pills: y "Queued", g "Synced", g "Accepted", r "Returned"; adds KeyValue "Uploaded {HH:mm} AEDT" and "Attempt 01 / original".
- **Inputs:** none. If the role holds `serials.manual_correct`, a `LinkButton` "Correct manually" opens a form [BRD p.8–9; Q10]:
  - Serial (text, required, 3–40 characters, leading zeros kept);
  - Reason (select, required: "Label damaged", "Barcode unreadable", "Other");
  - Note (text, required, 10–500 characters).

  The original frame stays attached; `decodeMethod = manual_correction`; the record is flagged for reviewer attention.
- **Actions:**

| Control | Behaviour |
|---|---|
| Save serial | Local serial record `{clientSerialId, taskId, slotId, equipmentLineId, value, symbology, decodeMethod, sourceClientAssetId, capturedAt, fix…}`. The frame upload is queued. → M10 (slot shows amber). Background: after the frame asset is registered, `POST /api/v1/field/tasks/{taskId}/serials` (Idempotency-Key = `clientSerialId`) → 201 `{serialId, status}`, or 409 `DUPLICATE_SERIAL {existing…}` → slot red + alert. Audit `serial.recorded`. |
| Rescan | Discards the frame (metadata-only discard event) → M11 |
| See duplicate warning | Shown only when a duplicate is flagged (the prototype shows it always as a demo) → M12 |
| View mode | "Rescan" only if the correction policy allows and the task is open; it creates a superseding record and keeps the old one. No "Save". |

- **States:** offline (saved locally, amber); frame missing (r "Original frame unavailable" → link "Request compliance review" → M30).
- **Rules:**
  - Keep one scan record per unit (M06–14 note) [BRD p.3].
  - A corrected serial is linked to its source image [BRD p.9].
  - Serials are text [BRD p.6].

### M15 — Correction request   (app: `CorrectionRequestScreen`)
- **Sources:** `M15.html`; `M15_Correction_request.jpg`. Created on the company side by C15 → C40. No UI-folder equivalent.
- **Purpose / users:** The assignee of a returned task. Shows the reason, instructions, owner, due time and recovery path [BRD p.9 Return; REV-01].
- **Layout:**
  1. `AppHeader`: back → M05, title "Correction request", overflow → M26.
  2. Row: `Pill(r, alert-circle, "Action required")`; b "SL-1048".
  3. `.big` "Battery module 06"; subhead "Requested by Nina Patel at 11:14 AEDT".
  4. `Panel` h2 "Reviewer note"; p "Five of six serials were received. Check whether the original scan of module 06 is waiting to upload."
  5. `Panel` KeyValue rows: Assigned to "Leo Chen"; Due today "14:30 AEDT"; Accepted serials "5 of 6"; Attempt "01".
  6. `AlertBox(g, circle-check, "Original found on device", "Module 06 was captured at 10:43. Sync the file and resubmit this task.")`
  7. Bottom: `PrimaryButton` cloud-upload "Open saved scan" (→ M16); `LinkButton` flag "No original available" (→ M30).
- **Data shown** (`GET /api/v1/field/issues/{issueId}`, also in the package):

| Element | Source → format |
|---|---|
| `.big` | `issue.target_label` (slot or task label) |
| Subhead | `requested_by.name`, `requested_at` (HH:mm zone) |
| Reviewer note | `issue.instructions` |
| Assigned to | assignee name |
| Due label | "Due today" / "Due tomorrow" / "Due" with "18 Dec • 14:30 AEDT". Overdue → r value and pill "Overdue". |
| Count row | label by evidence type: "Accepted serials" / "Accepted photos"; value `accepted_count` of `required_count` |
| Attempt | `returned_attempt_no`, 2 digits |

  - Status pill: open → r "Action required"; overdue → r "Overdue"; resubmitted → y "Resubmitted"; resolved → g "Resolved"; escalated → y "Under assessment".
  - Local search: queue or local captures for the same task/slot captured before `requested_at`.
- **AlertBox / primary variants:**

| Situation | AlertBox | Primary |
|---|---|---|
| Local original found, not synced | g (as designed) | "Open saved scan" → M16 (also starts the upload) |
| Original already synced | g "Original received" / "Module 06 was received at 12:18. Resubmit this task." | "Open saved scan" → M16 |
| Nothing on the device, policy allows rescan | y "No saved original on this device" / "If the label is still accessible during installation, scan it now. Otherwise report that no original is available." | scan-barcode "Scan module 06" → M11 |
| Nothing on the device, rescan not allowed (stage passed) | r "This stage has passed" / "Request a compliance review. Do not recreate earlier evidence." | shield-alert "Request compliance review" → M30 |

- **Inputs:** none.
- **Actions:**
  - Primary: see the table above.
  - No original available → M30 (field-app-2; `POST /api/v1/field/issues/{issueId}/escalations`).
  - On open: `POST /api/v1/field/notifications/{id}/read` for the linked alert. The server records `issue.viewed`.
- **States:**
  - Offline: cached issue.
  - Closed by the office: g banner "This correction was closed by {name} at {HH:mm}." Actions hidden.
  - Reassigned: n banner "Reassigned to {name}." Read-only.
- **Rules:**
  - The reviewer selects the precise requirement and attempt, reason, instructions, owner and deadline; the assignee is notified; accepted unrelated work is retained [BRD p.9].
  - Missing historic proof: block staged retakes and backdating; escalate [BRD p.9].
  - T07; C15 "Stage evidence is protected".

### M16 — Resubmit task   (app: `ResubmitTaskScreen`)
- **Sources:** `M16.html`; `M16_Resubmit_task.jpg`. Next: M35 (field-app-2). Reviewer side: C44 / C45. No UI-folder equivalent.
- **Purpose / users:** The assignee. Attaches the recovered original (or new evidence) as a **new attempt** and sends only the returned task back to the reviewer [BRD p.9 Resubmit].
- **Layout:**
  1. `AppHeader`: back → M15, title "Resubmit task", overflow → M26.
  2. `.big` "Module 06"; subhead "Original scan / 17 Dec 2026" (evidence kind / capture date).
  3. `Panel`:
     - row `.serial` "250384761036" with `Pill(g, circle-check, "Synced")`;
     - KeyValue rows: Captured "10:43 AEDT"; Uploaded "12:18 AEDT" (server receipt); GPS "18 m • ±6 m"; Previous version "Preserved".
  4. Field "Note for reviewer" (multiline cell; sample "Original scan uploaded after reconnecting.").
  5. `AlertBox(g, circle-check, "All six serials received", "Only the returned task will go back to review. Other accepted work stays complete.")`
  6. Bottom: `PrimaryButton` send "Resubmit to Nina" (→ M35); `LinkButton` history "View task history" (prototype M15).
- **Data shown:**
  - Local item and server acknowledgement (`assetId`, `serverReceivedAt`); serial value; distance and accuracy from the original capture.
  - "Previous version": "Preserved" when an earlier attempt exists.
  - Requirement completeness after inclusion ("All {n} serials received", spelled out up to ten).
  - Reviewer first name from `issue.requested_by`.
- **Inputs:** Note for reviewer (multiline). Optional, max 500 characters. **Required** (min 10) when the submission contains a manual correction or a capture made after the return (T07 "with a reason"). Error "Add a note explaining the change."
- **Actions:**
  - **Resubmit to {reviewer first name}:**
    1. `POST /api/v1/field/issues/{issueId}/resubmissions {clientResubmissionId, items:[{slotId, serialId? | assetId?}], note}`.
    2. Response 201 `{attemptNo: 2, attemptLabel: "02", issueStatus: "resubmitted", taskStatus: "pending_review", reviewer{name}, submittedAt}` → M35.
    3. The server creates attempt 02, carries forward the accepted items (`task_attempt_item.carried_forward = true`) and reopens only this task and its dependants.
    4. If signed declarations reference changed content, those signatures are invalidated and their signers notified [BRD p.9].
    5. The reviewer is notified: in-app + email "Leo Chen resubmitted Battery serials on SL-1048". Audit `issue.resubmitted`, `attempt.created`.
  - **View task history** → `TaskHistorySheet` (new; mirrors C44) built from `GET /api/v1/field/tasks/{taskId}/history`:
    - mark r "Attempt 1 • incomplete" / "11:14 • Returned by Nina Patel" / `Pill(r, "5 / 6")`;
    - mark g "Attempt 2 • original synced" / "12:18 • Leo Chen" / `Pill(g, "6 / 6")`.
- **States:**
  - **Item not yet synced:** pill y "Queued" or b "Uploading"; Uploaded shows "Waiting"; y AlertBox "Waiting for upload" / "You can resubmit once the original has synced."; primary disabled.
  - **Requirement still incomplete:** r AlertBox "{n} serial(s) still missing"; primary disabled. The user goes back to M15 ("No original available").
  - **Offline:** primary disabled, label "Connect to resubmit".
  - **409 stale** (issue closed or reassigned): r AlertBox with the reason; refresh.
- **Rules:**
  - Record a new attempt and return it to the reviewer [BRD p.9].
  - Keep the original attempt [BRD p.2].
  - Retain accepted unrelated work [BRD p.9].
  - T05 / T07.

### M17 — Signatures   (app: `JobSignaturesScreen`)
- **Sources:** `M17.html`; `M17_Signatures.jpg`. Admin counterpart C16.
- **UI-folder equivalent (admin web only):** `Solara_Admin_UI_JPEG/03-Job-Workflow/07-Signatures.jpg`. Visible differences:
  - four separate cards (Installer, Designer, Electrician, Customer), each with Pending, "Signature not collected" and a "Request signature" button;
  - a banner "Signature requests are simulated; no email or SMS is sent.";
  - no signer names or times, no declaration version, no handover.

  v3 governs; nothing from it is added here.
- **Purpose / users:** Every professional signer and the field lead on the job. Shows role-specific declaration status for the current declaration version and is the entry point for customer handover or link sending [BRD p.10; SIG-01–04].
- **Layout:**
  1. `AppHeader`: back → M05, title "Signatures", overflow → M26.
  2. `.big` "Declaration v2"; subhead "SL-1048 / 3 of 4 signatures".
  3. `Panel` with `ListItemRow`s:

| Mark | Title | Subtitle | Pill | Prototype href |
|---|---|---|---|---|
| g hard-hat | "Installer" | "Leo Chen • 13:04" | g circle-check "Signed" | M18 |
| g pencil-ruler | "Designer" | "Zoe Lin • 13:18" | g "Signed" | M25 |
| g zap | "Electrician" | "Jack Smith • 13:35" | g "Signed" | M36 |
| y user-2 | "Customer" | "Amelia Park" | y clock-3 "Pending" | M19 |

  4. `AlertBox(g, circle-check, "Customer signing unlocked", "The three professional declarations are complete. Hand over the device or request a secure link.")`
  5. Bottom: `PrimaryButton` smartphone "Hand over to customer" (→ M19); `SecondaryButton` mail "Send secure link" (→ M37).
- **Data shown** (`GET /api/v1/field/jobs/{jobId}/signatures`):
  - `{declarationVersion, jobVersion, signedCount, requiredCount, signers[{requestId, role, roleLabel, signerName, status, signedAtLocal, channel, linkExpiresAt, isCurrentUser}], customer{name, unlocked, lockReason, exceptionApproved{by, reason}, activeLink{channel, expiresAt}}}`.
  - One row per required signer; two installers produce two installer rows.
  - Row pills:

| Status | Pill | Subtitle |
|---|---|---|
| signed | g "Signed" | name • HH:mm |
| pending | y clock-3 "Pending" | name |
| link sent | b send "Link sent" | name • expires 18 Dec • 13:40 |
| declined | r alert-circle "Change requested" | — |
| expired | r clock-4 "Link expired" | — |
| invalidated | r "Re-sign required" | — |
| blocked | n lock "Blocked" | reason, e.g. "Accreditation expired" |
| not required | n "Not required" | reason |

- **Inputs:** none.
- **Actions:**
  - **Row tap** opens the caller's **own** request only: installer → M18; designer → M25 → M44; electrician → M36 → M53. Other signers' rows open a read-only `SignerStatusSheet` (role, name, status, time, channel). Declaration content is not shown [BRD p.4 "Only their own role and version"]. Customer row → the same sheet. Prototype hrefs are demos.
  - **Hand over to customer:**
    1. Confirmation sheet "Hand the device to {customer name}? The app locks to the signing view until you unlock it." with [Start handover] [Cancel].
    2. `POST /api/v1/field/jobs/{jobId}/customer-signing/handover {signatureRequestId}` → 201 `{signingToken, expiresAt}` (single use, 30 min proposed). Requires `customer_signing.handover`.
    3. Enter Customer mode → M19. Audit `signing.handover_started`.
  - **Send secure link** → M37 (field-app-2; `POST /api/v1/field/jobs/{jobId}/customer-signing/links`). Requires `customer_signing.send_link`.
- **States:**

| State | Display |
|---|---|
| Locked (professional signatures incomplete) | n lock AlertBox "Customer signing locked" / "Waiting for: Designer, Electrician." Both buttons disabled. |
| Approved exception | b AlertBox "Customer may sign first" / "Approved by {name}: {reason}." Buttons enabled. |
| Link active | secondary label becomes "Resend secure link", with small "Current link expires {d MMM • HH:mm}. Sending a new link cancels it." |
| All signed | g AlertBox "All signatures received". Buttons hidden. |
| New declaration version (material change) | r AlertBox "Declaration updated to v3. Earlier signatures must be repeated." Affected rows show "Re-sign required". |
| Offline | cached statuses + n note "Offline — statuses may be out of date". Handover and send disabled with label "Connect to start customer signing" (Q6). |

- **Rules:**
  - Cards for installer, designer, electrician and customer, showing wording, job version and role.
  - Professionals sign first, then the customer, unless a documented approved exception exists.
  - Channels: in-person handover, or email/SMS link with a browser fallback.
  - Previous tokens are invalidated on resend, use or material change [BRD p.10].
  - SIG-04 prerequisite; T08.

### M18 — Installer declaration   (app: `DeclarationSignScreen`, installer variant; same widget as M44 and M53)
- **Sources:** `M18.html`; `M18_Installer_declaration.jpg`. Cleared state: M38 (field-app-2). No UI-folder equivalent.
- **Purpose / users:** The assigned installer with `declaration.installer.sign_self` and a verified credential that is valid on the installation date. Reviews the declaration bound to the job version and signs with a finger [BRD p.4, p.10; SIG-01].
- **Layout:**
  1. `AppHeader`: back → M17, title "Installer declaration", overflow → M26.
  2. `.big` "Leo Chen"; subhead "Installer / SL-1048 / v2".
  3. `Panel` h2 "Review before signing":
     - p "I have checked the installation record and the evidence attributed to me. I confirm the entries accurately describe my work.";
     - small "Sample declaration for wording approval." Prototype-only. Production shows "Wording {code} v{n} • approved {d MMM yyyy}" (Q13).
  4. Checkbox row "I agree to sign this version electronically." The design shows it ticked; it is **unticked by default**.
  5. Row: b "Sign below" with `LinkButton` "Clear" (→ M38 state).
  6. `SignaturePad`.
  7. small "17 Dec 2026 • 13:04 AEDT" (live clock, frozen at confirm).
  8. Bottom: `PrimaryButton` signature "Confirm signature" (→ M17); `LinkButton` "Report incorrect details" (prototype M30).
- **Data shown** (`GET /api/v1/field/signature-requests/{requestId}`):
  - `{role, signer{name}, jobNumber, declarationVersion, declarationText, wordingVersion, consentText, consentTextVersion, documentHash, status, credential{number, validTo, status}}`.
  - Declaration and consent wording come from platform-owned, versioned templates [BRD p.10; Q13].
- **Inputs:**

| Input | Rules |
|---|---|
| Consent checkbox | required |
| Signature | required. Minimum ink: ≥ 2 strokes **or** path length ≥ 150 logical px, and bounding box ≥ 40 × 20 px (configurable). Error "Add your signature in the box." Captured as vector strokes `{x, y, t, pressure}` plus a 2× transparent PNG. |

  "Confirm signature" is disabled until both are valid.
- **Actions:**
  - **Clear:** empties the pad and disables Confirm. M38 shows this "Sign again" state.
  - **Confirm signature:** `POST /api/v1/field/signature-requests/{requestId}/signatures {clientSignatureId, consent:true, consentTextVersion, documentHash, strokes, imagePng, signedAtDevice, deviceId}` → 201 `{signatureId, signedAt, status: "signed"}` → M17 with the row updated. Audit `signature.signed` (consent version, document hash, time, device).

| Error | Message |
|---|---|
| 409 `DOCUMENT_CHANGED` | r "This declaration changed while you were reviewing. Review version v{n} before signing." (reload) |
| 403 `CREDENTIAL_INVALID` | r "Your accreditation can't be verified for this job date. Contact your administrator." |
| 409 `ALREADY_SIGNED` | refresh |

  - **Report incorrect details:** M30-pattern form (Reason select "Equipment details" / "Customer details" / "Evidence attribution" / "Other" + Note, required) → `POST /api/v1/field/signature-requests/{requestId}/issues` → the office is notified; the request stays pending.
- **States:**
  - Loading.
  - **Offline:** Confirm disabled, label "Connect to sign" (the declaration must match the latest job version; Q6).
  - **Already signed:** view mode — the pad shows the stored signature image, `Pill(g, "Signed")` and "Signed 17 Dec 2026 • 13:04 AEDT"; no buttons.
  - **Invalidated:** r banner "Re-sign required — declaration v3".
  - **Not eligible** (technician permission, expired credential): read-only with r AlertBox stating the reason.
- **Rules:**
  - The installer must hold applicable verified credentials; attribution is personal; a technician permission cannot sign as the accredited installer [BRD p.4].
  - Log consent version, time and document hash [BRD p.10].
  - Re-signing creates a new version (T08); reissue after a material revision (SIG-01).

### Customer signing — two channels, one contract (applies to M19, M20, M21)
| Aspect | In-person handover (Flutter, Customer mode) | Secure link (web) |
|---|---|---|
| Entry | M17 "Hand over to customer" → `POST /field/jobs/{jobId}/customer-signing/handover` returns a single-use `signingToken` (30 min, proposed) | Email/SMS from M37/C43 with `https://{signing-host}/sign/{token}`; default validity 24 h (C43/M37 "Valid for 24 hours") |
| Host | Modal route above the shell; no FootNav, no back; `FLAG_SECURE` | Company-admin React app, **public route `/sign/:token`** outside the auth guard, rendered in a centred 390–480 px column with the same tokens; `<meta name="robots" content="noindex">`; `Referrer-Policy: no-referrer`; no analytics scripts |
| Identity | Installer present; `witness_user_id` = installer, `channel = in_person` | Verification step before M19 (C43: "The recipient will verify their identity before signing.") — new **Verify it's you** step, see below |
| API | Same `/api/v1/signing/{token}/…` endpoints, called with the handover token | Same |
| Steps | M19 → M20 (→ M40 cleared) → M21 → M41; decline M39 → M41 | verify → M19 → M20 → M21 → M41; decline M39 → M41; unusable token → M54 |
| Exit | M41 plus an installer-only `LinkButton` "Return to app" (addition; M41 shows no button) → device biometrics or app password → M17 refreshed | M41 "You may close this page." |
| Session | Handover token in memory only | Restricted `signing_session` cookie after verification: HttpOnly, Secure, SameSite=Strict, path `/api/v1/signing/{token}`, 15 min idle / 60 min absolute [BRD p.13 "separate restricted session"] |

**Verify it's you (web only; new v3-style step at `/sign/:token`)**
- `BrandHeader` with "Secure link" pill.
- `.big` "Verify it's you"; subhead "Prepared by {tenant trading name}".
- p "We'll send a 6-digit code to a•••@example.test." When both email and mobile are on file, a radio choice is shown: "Email a•••@example.test" / "SMS 0491 ••• 006".
- `PrimaryButton` "Send code" → `POST /api/v1/signing/{token}/verification-code {channel}` → 202.
- Field "Code" (6 digits, numeric keyboard, autofill one-time-code). `PrimaryButton` "Verify" → `POST /api/v1/signing/{token}/verify {code}` → 204 + cookie → M19. `LinkButton` "Resend code" (enabled after 60 s; max 3 sends).
- Code rules: TTL 10 min; max 5 attempts. Error "That code is incorrect. {n} attempts left." After the limit → M54 variant "This link is locked. Ask the installer for a new signing link."

**Token rules** [BRD p.10; T08]:
- 256-bit random token; only its SHA-256 hash is stored.
- Single use; consumed when the signature is accepted.
- Revoked on resend, on cancellation and on any material change to the job or declaration.
- Expired, used, revoked, unknown and locked tokens all render the same M54 page. That page discloses no job, name or address [BRD p.13].

### M19 — Customer review   (app: `CustomerReviewScreen` in Customer mode • web: `/sign/:token`, step "review")
- **Sources:** `M19.html`; `M19_Customer_review.jpg`. Entry points: M17 "Hand over to customer" and C43 "Preview signing page". No UI-folder equivalent.
- **Purpose / users:** The customer or an approved representative. A focused, restricted view to review the job summary and declaration before signing. No internal navigation, team records, billing or unrelated documents [BRD p.4, p.10, p.13].
- **Layout:**
  1. `BrandHeader`: logo "Solara"; right `Pill(g, lock-keyhole, "Secure link")`. The same pill shows in Customer mode (Q14).
  2. `.big` "Review your installation"; subhead "Prepared by Bayline Solar".
  3. `Panel` h2 "Linden Road solar" (job name) with KeyValue rows: Customer "Amelia Park"; Address "18 Linden Rd, Brighton"; Solar "11 kW"; Storage "30 kWh" (row hidden for PV-only jobs); Installed "17 Dec 2026".
  4. `Panel` h2 "Declaration • v2":
     - p "I have reviewed the site and equipment details above. I agree to sign this installation record electronically.";
     - small "Sample wording. Review the full approved form before signing." Production: a `LinkButton` file-text "Read the full declaration" opens the approved form (`GET /api/v1/signing/{token}/document`, in-app PDF viewer or a new tab).
  5. Bottom: `PrimaryButton` arrow-right "Continue to sign" → M20; `SecondaryButton` flag "Details are incorrect" → M39.
- **Data shown** (`GET /api/v1/signing/{token}`): only these fields; no internal IDs.

| Field | Format |
|---|---|
| `tenantTradingName` | text |
| `jobName` | text |
| `customerName` | text |
| `addressShort` | address `short` |
| `solarKw` | DC kW |
| `storageKwh` | usable kWh, or null |
| `installationDate` | `d MMM yyyy` |
| `declaration{version, summaryText, consentText, consentTextVersion, documentHash, hasFullDocument}` | — |
| `expiresAt` | — |
| `signerFirstName` | text |

- **Inputs:** none.
- **Actions:**
  - Continue to sign → M20.
  - Details are incorrect → M39 (field-app-2; `POST /api/v1/signing/{token}/decline {reason, comment}`).
  - Web: page title "Review your installation — Solara".
- **States:**
  - **Loading:** skeleton.
  - **Token unusable:** 404 / 410 → M54.
  - **Material change since opening:** detected at submit as 409 → M54 variant "This record has changed. Your installer will send a new link."
  - **Network error:** r AlertBox "We couldn't load your installation. Refresh to try again." (web), or "No connection. Hand the device back to your installer." (handover).
  - **Idle:** 5 min in Customer mode or 15 min on the web → M41.
- **Rules:**
  - Customers see only the specified declaration; no internal job navigation [BRD p.4].
  - Check the signer, token expiry, job and role [BRD p.10].
  - Focused mobile web view with job summary, consent, sign, clear, decline and confirmation [BRD p.13].

### M20 — Customer signature   (app: `CustomerSignatureScreen` • web: `/sign/:token`, step "sign")
- **Sources:** `M20.html`; `M20_Customer_signature.jpg`. Cleared state: M40 (field-app-2). No UI-folder equivalent.
- **Purpose / users:** The customer. Gives consent and signs on the device [BRD p.10].
- **Layout:**
  1. `BrandHeader` with "Secure link" pill.
  2. `.big` "Amelia Park" (signer name); subhead "Linden Road solar / Declaration v2".
  3. `AlertBox(g, circle-check, "Private signing session", "Your signature applies only to the installation record you just reviewed.")`
  4. Checkbox row "I consent to electronic signing." (unticked by default).
  5. Row: b "Sign with your finger" with `LinkButton` "Clear" (→ M40 state).
  6. `SignaturePad`.
  7. small "17 December 2026 • 13:49 AEDT" (live, frozen at submit; long date format on customer pages).
  8. Bottom: `PrimaryButton` check "Confirm and finish" → M21; `LinkButton` "Review details" → M19.
- **Data shown:** from the M19 payload.
- **Inputs:**
  - Consent: required.
  - Signature: required, same minimum-ink rule as M18. The web pad accepts touch, pen and mouse (Pointer Events) and resizes responsively.
- **Actions:**
  - **Confirm and finish:**
    1. `POST /api/v1/signing/{token}/signature {consent:true, consentTextVersion, documentHash, strokes, imagePng, signedAtClient, clientTimezone}`. The server records IP and user agent on the web.
    2. Response 201 `{reference, signedAtLocal, declarationVersion, copySentToMasked}` → M21.
    3. The server consumes the token, revokes the request's other tokens and stores the signature (channel, consent version, document hash, witness).
    4. Async: generates the signed-record PDF and emails a copy (SMS link fallback).
    5. Notifies the company and installer ("Amelia Park signed SL-1048"). When all signatures are complete, the job's signature status becomes complete. Audit `signature.signed` (actor_type customer), `signing.token_consumed`.
  - **Clear:** empties the pad (M40).
  - **Review details** → M19.
- **States:**
  - Submitting: spinner; pad locked.
  - 409 changed / 410 expired → M54 variants.
  - Network error: r AlertBox "Your signature wasn't sent. Check your connection and try again." Strokes are kept.
- **Rules:**
  - Log consent version, time and document hash; invalidate tokens on use [BRD p.10].
  - Professionals sign first unless an approved exception exists (enforced by the server; 409 `CUSTOMER_LOCKED`).
  - T08 (link reuse fails).

### M21 — Signing complete   (app: `CustomerSigningCompleteScreen` • web: `/sign/:token`, step "complete")
- **Sources:** `M21.html`; `M21_Signing_complete.jpg`. Next: M41 (field-app-2). No UI-folder equivalent.
- **Purpose / users:** The customer. Confirms the signature and ends the private session [BRD p.13].
- **Layout:**
  1. `BrandHeader` with pill.
  2. Spacer; `Mark` (pale green) circle-check.
  3. `.big` "Thank you, Amelia"; subhead "Your signed installation record has been saved."
  4. `Panel` h2 "Confirmation" with KeyValue rows: Reference "SL-1048"; Signed at "13:49 AEDT"; Declaration "v2"; Copy sent to "a•••@example.test".
  5. `AlertBox(g, circle-check, "This session has ended", "The signing link can no longer be used. If you are on the installer's device, please return it now.")`
  6. Bottom: `SecondaryButton` lock-keyhole "Close session" → M41.
- **Data shown:** from the signature response, held in memory only.
  - "Copy sent to" falls back to a masked mobile ("SMS to 0491 ••• 006") and then to "Ask your installer for a copy".
  - Reloading shows M41 or M54; there is no private data after completion.
- **Inputs:** none.
- **Actions:**
  - Close session → `POST /api/v1/signing/{token}/close` (web: clears the cookie; handover: ends the session) → M41.
  - Auto-close after 2 min idle → M41.
  - Handover: the M41 action "Return to app" → device authentication → M17. Audit `signing.session_closed`.
- **States:** close fails (offline) → the session is closed locally anyway and the server session expires by TTL.
- **Rules:** confirmation and a private exit without job navigation [BRD p.13]; tokens are invalidated on use [BRD p.10].

### M22 — Assigned jobs   (app: `AssignedJobsScreen`, tab Jobs)
- **Sources:** `M22.html`; `M22_Assigned_jobs.jpg`. Sibling tabs M42 and M43 (field-app-2). No UI-folder equivalent.
- **Purpose / users:** All field users. Lists today's, upcoming and completed assigned work [BRD p.8].
- **Layout:**
  1. `AppHeader`: back → M03, title "Assigned jobs", overflow → M26.
  2. `SearchSlot` search "Search job or address".
  3. `Tabs`: "Today 2" (active), "Upcoming" → M42, "Completed" → M43.
  4. Job card `Panel` for a started job:
     - eyebrow "SL-1048 • 08:30" with `Pill(r, alert-circle, "Correction")`;
     - h2 "18 Linden Road, Brighton";
     - p "PV + battery • Amelia Park";
     - row b "Field evidence" with b "9 of 10", then `ProgressBar`;
     - `PrimaryButton` arrow-right "Open job" → M04.
  5. Job card for a not-started job:
     - eyebrow "SL-1046 • 14:30" with `Pill(b, circle-dot, "Scheduled")`;
     - h2 "7 Cypress Road, Kew";
     - p "PV inspection • Olivia Ford";
     - `LinkButton` calendar-days "View schedule" → M42.
  6. `FootNav` with Jobs active.
- **Data shown** (`GET /api/v1/field/jobs?scope=today&q=`; cached):
  - Per job: `{jobId, jobNumber, visit{scheduledStart, label}, site.address.line, jobTypeLabel, customerName, fieldStatus{code, label, tone, icon}, progress{complete, applicable}, packageAvailable}`.
  - Eyebrow: `jobNumber • HH:mm`.
  - p: `{visit.label ?? jobTypeLabel} • {customerName}`.
  - Sort: scheduled start ascending, with jobs that have an open correction for me pinned first.
  - "Today" includes today's visits plus any job with an open issue assigned to me.
  - Tab label shows the count ("Today 2").
- **Field status pills:**

| Status | Pill |
|---|---|
| open correction | r "Correction" |
| not started | b circle-dot "Scheduled" |
| field activity started | b "In progress" |
| captured, uploads pending | y clock-3 "Waiting to sync" |
| field work submitted | y "Office checks" |
| compliance hold | y shield-alert "On hold" |
| approved / exported | g (Completed tab only) |

  The progress bar and "Open job" show once field work has started.
- **Inputs:** search text. Filters the cached jobs instantly by job number, job name, street, suburb or customer name; online it also queries the server (`q`, debounce 300 ms).
- **Actions:**
  - Card tap or "Open job" → M04.
  - View schedule → M42.
  - Tabs → M42 / M43.
  - Pull to refresh → refetch + package refresh.
- **States:**
  - **Empty:** Panel "No jobs today" / "Check Upcoming for your next visits."
  - **No search results:** "No jobs match '{q}'."
  - **Offline:** cached list with chip "Offline • updated {HH:mm}".
  - **Package missing:** small cloud-off "Not available offline" on the card.
  - **Loading:** skeleton cards.
- **Rules:** assigned jobs only [BRD p.4]; large controls [BRD p.13].

### M23 — Alerts   (app: `AlertsScreen`, tab Alerts)
- **Sources:** `M23.html`; `M23_Alerts.jpg`. No UI-folder equivalent; the admin counterpart is C29 / UI folder 13-Notifications (company-admin spec).
- **Purpose / users:** All field users. Notifications linked to specific tasks and jobs [BRD p.10].
- **Layout:**
  1. `AppHeader`: back → M03, title "Alerts", overflow → M26.
  2. `Tabs`: "All updates" (active), "Tasks", "Signatures". These are filters; the prototype hrefs M05 and M17 are demos.
  3. `Panel` h2 "Today" with `ListItemRow`s:

| Mark | Title | Small | Pill | Target |
|---|---|---|---|---|
| r alert-circle | "Return for correction" | "SL-1048 • module 06 • 11:14" | r alert-circle "Open" | M15 |
| y cloud-off | "Upload paused" | "2 files saved locally • 10:45" | y clock-3 "Retry" | M13 |
| b clipboard-list | "New assignment" | "SL-1046 • Kew • 09:20" | b circle-dot "View" | prototype M22 → build M04 |

  4. `Panel` h2 "Yesterday":

| Mark | Title | Small | Pill | Target |
|---|---|---|---|---|
| g file-check | "SL-1044 approved" | "Review complete" | g circle-check "Closed" | M43 (read-only job) |
| g user-check | "Credentials reviewed" | "PV and storage" | g "Active" | M24 |

  5. `FootNav` with Alerts active.
- **Data shown** (`GET /api/v1/field/notifications?category=all|tasks|signatures&cursor=`, merged with local `upload_*` alerts):
  - Grouped by local date: "Today", "Yesterday", then `d MMM`.
  - Unread rows show a teal dot before the title (addition; the design shows no read state).
  - Pills show the **live state of the linked object**, not the read state.
- **Notification catalogue (field):**

| Type | Mark | Title / small | Pill (from object state) | Filter | Target |
|---|---|---|---|---|---|
| correction_returned | r alert-circle | "Return for correction" / "{job} • {target} • {HH:mm}" | Open r / Resubmitted y / Closed g | Tasks | M15 |
| upload_paused (local) | y cloud-off | "Upload paused" / "{n} files saved locally • {HH:mm}" | Retry y | Tasks | M13 |
| upload_failed (local) | r cloud-off | "Upload failed" / "{n} files need retry" | Retry r | Tasks | M13 |
| new_assignment | b clipboard-list | "New assignment" / "{job} • {suburb} • {HH:mm}" | View b | Tasks | M04 |
| assignment_removed | n user-x | "Assignment removed" / "{job}" | Closed n | Tasks | M22 |
| task_due_soon | y clock-3 | "Due at {HH:mm}" / "{job} • {task}" | Open y | Tasks | M05 |
| job_approved | g file-check | "{job} approved" / "Review complete" | Closed g | Tasks | M43 |
| hold_updated | y shield-alert | "Compliance review updated" / "{reference}" | status | Tasks | M48 |
| site_review_resolved | g map-pin | "Site pin confirmed" / "{job}" | Closed g | Tasks | M06 |
| credentials_reviewed / credential_expiring | g user-check / y | "Credentials reviewed" / "{scope}" | Active g / Expiring y / Expired r | All | M24 |
| signature_requested | b signature | "Signature requested" / "{job} • Declaration v{n}" | Open b | Signatures | own declaration |
| signature_invalidated | r signature | "Re-sign required" / "{job} • v{n}" | Open r | Signatures | M17 |
| customer_signed / customer_declined | g / r user-2 | "Customer signed" / "Customer requested a change" | Closed g / Open r | Signatures | M17 |

- **Inputs:** tab filter.
- **Actions:**
  - Row tap → `POST /api/v1/field/notifications/{id}/read` (queued offline), then the deep link.
  - Pull to refresh.
  - Infinite scroll, 30 per page.
- **States:**
  - **Empty:** "You're all caught up" / "Updates about your assignments appear here."
  - **Offline:** cached list.
  - **Error:** r AlertBox with "Retry".
- **Rules:**
  - Notify each return, signature request, expiry and decision [BRD p.10].
  - Notify the assignee on return [BRD p.9].
  - Notification delivery is retried independently of the business action [BRD p.12].

### M24 — My profile   (app: `MyProfileScreen`, tab Profile)
- **Sources:** `M24.html`; `M24_My_profile.jpg`. No UI-folder equivalent.
- **Purpose / users:** All field users. Shows credentials and device or account controls [BRD p.4, p.13].
- **Layout:**
  1. `AppHeader`: back → M03, title "My profile", overflow → M26.
  2. Row: `Avatar` "LC", b "Leo Chen", small "Installer • Bayline Solar".
  3. `Panel` h2 "Credentials" with `Pill(g, circle-check, "Verified")`; KeyValue rows: Accreditation "DEMO-0192"; Scope "PV and storage"; Valid to "18 Sep 2027".
  4. `Panel` h2 "Device and account" with `ListItemRow`s (mark g, chevron-right):

| Icon | Title | Small | Target |
|---|---|---|---|
| lock-keyhole | "Security" | "Activation and sign-in" | prototype M32; build `SecurityScreen` (below) |
| cloud-upload | "Sync centre" | "Check device storage" | M13 |
| map-pin | "Permissions" | "Location and camera" | M02 |
| life-buoy | "Help" | "Evidence and GPS" | M26 |

  5. Bottom: `SecondaryButton` log-out "Sign out" (→ M01).
  6. `FootNav` with Profile active.
- **Data shown** (`GET /api/v1/field/me`):
  - `user{firstName, lastName, initials}`; role names joined with ", " • `tenant.tradingName`.
  - `credentials[]{typeLabel, number, scopeLabel, validTo (d MMM yyyy), status}`. One panel per credential (e.g. accreditation, electrical licence); the h2 is "Credentials" for the first.
  - Credential pill:

| Status | Pill |
|---|---|
| verified | g "Verified" |
| verified, expiring within 60 days (proposed) | y "Expires soon" |
| expired | r "Expired" |
| pending | y "Pending verification" |
| rejected | r "Rejected" |

  - Roles that need no credential show n "No credentials required for your role".
- **Inputs:** none here. `SecurityScreen` (new; M32 field style):
  - "Change password": Current password, New password (min 12 characters; must not be a known-breached password), Confirm → `POST /api/v1/field/auth/password`;
  - toggle "Unlock with Face ID / fingerprint" (local only; `local_auth`);
  - button "Sign out of other devices" → `POST /api/v1/field/auth/sessions/revoke-others`.
- **Actions:**
  - **Sign out:**
    1. If the queue is not empty, a dialog: "{n} files haven't uploaded. They stay encrypted on this device and upload after you sign in again." with [Stay signed in] [Sign out].
    2. `POST /api/v1/field/auth/sign-out` revokes the refresh token and the device push token.
    3. Tokens and cached job packages are cleared. The encrypted queue is kept, bound to the user id.
    4. → M01. Audit `auth.sign_out`.
  - Rows navigate as in the table above.
- **States:** offline → cached profile; sign-out works locally and the revoke call is queued.
- **Rules:**
  - Credentials record licence type, accreditation, scope, expiry and evidence. Field users cannot edit them (the company verifies them) [BRD p.4].
  - Device-aware session revocation [BRD p.13].

### M25 — Designer review   (app: `DesignerReviewScreen`)
- **Sources:** `M25.html`; `M25_Designer_review.jpg`. Next: M44 (field-app-2). No UI-folder equivalent.
- **Purpose / users:** The designer assigned to the job (`declaration.designer.sign_self`, verified design credential). Checks the design summary and design document against the job equipment before signing. Restricted scope: no photos or serials [BRD p.4; SIG-02].
- **Layout:**
  1. `AppHeader`: back → M17, title "Designer review", overflow → M26.
  2. Row: `Avatar` "ZL", b "Zoe Lin", small "Designer / SL-1048".
  3. `Panel` h2 "Design summary" with KeyValue rows: PV array "22 × 500 W"; DC capacity "11 kW"; Inverter "10 kW AC"; Usable storage "30 kWh"; Plan revision "v2".
  4. `Tile`: mark n file-text, b "Design-1048.pdf", small "Uploaded 16 Dec • 2.7 MB".
  5. `AlertBox(b, info, "Review this revision", "Check the equipment against the design. Return discrepancies before signing.")`
  6. Bottom: `PrimaryButton` signature "Open designer declaration" → M44; `SecondaryButton` flag "Report mismatch" (prototype M30).
- **Data shown** (`GET /api/v1/field/jobs/{jobId}/design-review`):

| Row | Source |
|---|---|
| PV array | each panel line "qty × W", joined " + " |
| DC capacity | Σ qty × W ÷ 1000 |
| Inverter | Σ nominal AC kW + " AC" |
| Usable storage | Σ battery usable kWh; row hidden for PV jobs |
| Plan revision | `designDocument.versionLabel` |
| Tile | `designDocument{fileName, uploadedAt (d MMM), sizeBytes}` |

  Also returns `signatureRequestId` and `status`. Equipment values come from the job's equipment snapshot [BRD p.7 capacity check].
- **Inputs:** none on this screen. Report mismatch form (M30 pattern):
  - Field (multi-select: "Panels", "Inverter", "Battery", "Other");
  - Note (required, 10–500 characters).
- **Actions:**
  - **Tile:** `GET /api/v1/field/documents/{documentId}/download-url` (5-min signed URL) → in-app PDF viewer. No share or export; documents are not cached offline unless already in the package.
  - **Open designer declaration** → M44: same contract as M18, role designer.
  - **Report mismatch** → `POST /api/v1/field/signature-requests/{requestId}/issues {type:"design_mismatch", fields, note}` → 201; reviewer notified; request stays pending; audit `signature.issue_reported`.
- **States:**
  - **No design document:** the tile is replaced by y AlertBox "No design document yet" / "The office hasn't uploaded revision v2." Primary disabled, label "Waiting for design document" (Q15).
  - **Already signed:** primary becomes "View signed declaration".
  - **Invalidated:** r banner "Re-sign required".
  - **Offline:** cached summary; document needs a connection.
  - **Loading:** skeleton.
- **Rules:**
  - Designers review relevant design details and sign only their own role and version, with restricted field and document access [BRD p.4].
  - SIG-02: confirmed design version; request correction or reissue.
  - Capacity rules [BRD p.7].

### M26 — Field help   (app: `FieldHelpScreen`)
- **Sources:** `M26.html`; `M26_Field_help.jpg`. Reached from the overflow (ellipsis) or circle-help on every field screen and from M24 "Help". No UI-folder equivalent.
- **Purpose / users:** All field users. Recovery paths for on-site problems [BRD p.8–9].
- **Layout:**
  1. `AppHeader`: back → previous screen (prototype M05); title "Field help". The design's overflow links to itself; it is hidden in the build.
  2. `.big` "Get help on site"; subhead "Choose the issue you are experiencing."
  3. `Panel` h2 "Troubleshooting" with `ListItemRow`s (mark g, chevron-right):

| Icon | Title | Small | Target |
|---|---|---|---|
| locate-fixed | "Unreliable GPS" | "Check permissions and accuracy" | M09 |
| wifi-off | "Network unavailable" | "Find saved evidence" | M31 |
| scan-barcode | "Serial already scanned" | "Inspect the original record" | M12 |
| shield-alert | "Missing stage evidence" | "Request compliance review" | M30 |

  4. `AlertBox(y, clock-3, "Keep the original record", "Never recreate an earlier installation stage. Contact your reviewer if an original is unavailable.")`
  5. Bottom: `SecondaryButton` phone "Job contacts" → M33.
- **Data shown:** static, app-defined topics (localised strings, not business data). The context `{jobId, taskId}` is passed from the calling screen.
- **Inputs:** none.
- **Actions:**
  - Rows navigate as in the table.
  - "Serial already scanned" opens M12 for this job's most recent duplicate event. With no such event, it opens a `HelpArticleSheet` explaining duplicate checks.
  - "Missing stage evidence" opens M30 preset to the current task when a task context exists.
  - **No job context** (opened from M02/M24): "Serial already scanned", "Missing stage evidence" and "Job contacts" show the sheet "Choose a job first", listing today's jobs.
- **States:** offline → all targets work from local data (M30 queues its request).
- **Rules:**
  - Permissions recovery path [BRD p.8].
  - Never suggest reconstructing an earlier stage; escalate missing historic proof [BRD p.8–9].

### M27 — Start selfie   (app: `EvidenceCameraScreen`, ARR-01 variant)
- **Sources:** `M27.html`; `M27_Start_selfie.jpg`. Review: M45 (field-app-2). Task ARR-01. No UI-folder equivalent.
- **Purpose / users:** Each required installer, on their own device. In-app selfie with the property identifier at the actual start [BRD p.8 Arrival; ARR-01].
- **Layout:** the `CameraScaffold` of M07 with these values:
  - title "Start selfie";
  - row pill "GPS ±6 m" and "SL-1048";
  - h2 "Show your face and the letterbox.";
  - viewfinder (256 px), **front camera by default**; the preview is mirrored, but the saved original is not, so house numbers stay readable;
  - row "18 m from site" / "08:37 AEDT";
  - p "Capture the actual stage. No gallery uploads.";
  - controls flash / shutter (camera icon) / switch camera; small "Tap to capture".
- **Data shown:** as M07, plus the installer's own slot ("Installer 1 of 2: Leo Chen" is appended to h2 when more than one installer is required).
- **Inputs:** none.
- **Actions:** shutter → pipeline (0.7) with `kind = selfie`, `cameraFacing = front` → M45. Back → M05.
- **States** (beyond M07):
  - **No check-in for this arrival:** r AlertBox "Check in at the site first." with "Check in" → M06.
  - **Slot belongs to another installer:** not shown. Each installer captures only their own slot; `asset.user_id` must equal the slot's installer.
  - **Stage closed** (the first MID-01 capture exists, or field work submitted): shutter disabled; r "The start stage has passed. Request a compliance review." → M30.
  - **Face-presence hint** (optional, advisory, on-device only, no biometric template stored; Q16): y "We couldn't detect a face. Make sure you're in the photo."
- **Rules:**
  - ARR-01: "Each required installer; in-app selfie with property identifier; prerequisite CHK-01; retake at actual start only, otherwise hold for review".
  - Match the active job and current installer; show location quality and time [BRD p.8].
  - Location cannot establish identity [BRD p.9].

### M28 — Mid-stage selfie   (app: `EvidenceCameraScreen`, MID-01 variant)
- **Sources:** `M28.html`; `M28_Mid_stage_selfie.jpg`. Review: M46 (field-app-2). Task MID-01. No UI-folder equivalent.
- **Purpose / users:** Each required installer during the actual racking stage. Records the responsible installer with the rails visible [BRD p.8 Mid-installation; MID-01].
- **Layout:** the `CameraScaffold` of M27 with these values:
  - title "Mid-stage selfie";
  - h2 "Include the rails behind you.";
  - row "18 m from site" / "09:38 AEDT";
  - front camera by default;
  - same pill, job number, helper text and controls.
- **Data shown / Inputs:** as M27.
- **Actions:** shutter → pipeline → M46. Back → M05.
- **States:**
  - **Locked until ARR-01 is complete** for this installer: the row and screen show n lock "Starts after Start • letterbox".
  - **Stage closed** (the first completion-stage capture exists, or field work submitted): shutter disabled; r AlertBox "The mid-installation stage has passed. Do not recreate it. Request a compliance review." → M30.
  - GPS, camera and storage states as M07.
- **Rules:**
  - MID-01: "Each required installer at the actual stage; in-app selfie with rails in place; prerequisite ARR-01 and actual racking stage; no later reconstruction; escalate a missing contemporaneous image".
  - Hold missing time-sensitive evidence for review; never suggest reconstructing an earlier stage [BRD p.8].
  - T07: a historic stage goes to compliance review, with no backdating.

---

## Entities and fields referenced
Types: `uuid`, `text`, `int`, `numeric(p,s)`, `bool`, `date` (date-only), `timestamptz` (UTC instant), `jsonb`. Every tenant-owned table carries `tenant_id uuid NOT NULL` with row-level security as a second layer [BRD p.13–14]. Published master versions are immutable.

**Identity and access**
- **tenant**:
  - `id`, `legal_name`, `trading_name` ("Bayline Solar"), `code` ("AU-042"), `timezone` (IANA, "Australia/Melbourne"), `job_number_prefix` ("SL");
  - `status` enum(active, restricted, suspended, archived).
- **user**:
  - `id`, `email` citext unique, `mobile_e164`, `first_name`, `last_name`, `password_hash` (argon2id), `failed_login_count`, `locked_until`;
  - `status` enum(invited, active, locked, deactivated).
- **membership**:
  - `id`, `tenant_id`, `user_id`;
  - `status` enum(invited, active, suspended, removed);
  - `login_access` enum(web, mobile, web_and_mobile);
  - `removed_at`.
- **role** / **role_permission** / **membership_role**:
  - role(`id`, `tenant_id`, `name`, `is_system`);
  - role_permission(`role_id`, `permission_key`, `scope` enum(assigned, all));
  - membership_role(`membership_id`, `role_id`).
- **credential**:
  - `id`, `user_id`, `number` ("DEMO-0192"), `scope_label`, `valid_from` date, `valid_to` date, `verified_by`, `verified_at`, `evidence_document_id`;
  - `type` enum(installer_accreditation, designer_accreditation, electrical_licence, other);
  - `scope` enum(pv, storage, pv_and_storage);
  - `verification_status` enum(pending, verified, rejected, expired).
- **password_reset**: `id`, `user_id`, `code_hash`, `expires_at`, `used_at`, `attempts`.
- **device**:
  - `id`, `user_id`, `installation_id` uuid, `model`, `os_version`, `app_version`, `push_token`, `registered_at`, `last_seen_at`, `revoked_at`, `revoked_reason`;
  - `platform` enum(ios, android);
  - `permissions` jsonb{camera, location, precise_location, notifications}, each granted | denied | undetermined | limited.
- **device_session**:
  - `id`, `user_id`, `membership_id`, `device_id`, `refresh_token_hash`, `remember_me` bool, `created_at`, `last_used_at`, `expires_at`, `revoked_at`;
  - `revoke_reason` enum(sign_out, admin_revoked, password_reset, user_removed, rotated).
- **consent_record**:
  - `id`, `user_id` (or `signature_id` for customers), `version`, `outcome` jsonb, `device_id`, `recorded_at`;
  - `type` enum(location_notice, electronic_signature).

**Work**
- **customer**:
  - `id`, `display_name` ("Amelia Park"), `email`, `mobile_e164`, `phone`;
  - `type` enum(individual, organisation).
- **site**:
  - `id`, `customer_id`, `unit_type`, `unit_number`, `street_number`, `street_name`, `street_type`, `suburb`, `postcode` text(4), `timezone`, `access_note`, `current_pin_version_id`;
  - `state` enum(ACT, NSW, NT, QLD, SA, TAS, VIC, WA).
- **site_pin_version**:
  - `id`, `site_id`, `version` int, `lat` numeric(10,7), `lng` numeric(10,7), `confirmed_by`, `confirmed_at`, `reason`;
  - `source` enum(geocoded, manual, admin_confirmed).
- **job**:
  - `id`, `job_number` text (unique per tenant), `name`, `installation_date` date, `customer_id`, `site_id`, `template_version_id`, `current_declaration_version_id`, `company_reference` ("BL-2041");
  - `job_type` enum(PV, PVB);
  - `status` enum(draft, assigned, in_progress, checks, rework, approved, exported, on_hold, cancelled);
  - `version` int — the material version; the package ETag and conflict key.
- **job_visit**:
  - `id`, `job_id`, `scheduled_start`, `scheduled_end`, `label` ("PV inspection");
  - `visit_type` enum(installation, inspection, site_check, return_visit);
  - `status` enum(booked, in_progress, completed, cancelled).
- **job_team_member**:
  - `id`, `job_id`, `user_id`, `is_lead` bool, `stage_scope` text[], `due_at`, `assigned_at`, `removed_at`, `removed_reason`;
  - `role` enum(installer, designer, electrician, technician);
  - `status` enum(active, removed).
- **equipment_line** (job snapshot):
  - `id`, `job_id`, `product_id`, `listing_version_id`, `manufacturer`, `brand` ("Baycell"), `model` ("BC-5"), `quantity` int > 0, `panel_w` int, `inverter_ac_kw` numeric, `battery_usable_kwh` numeric (per unit), `battery_nominal_kwh` numeric, `module_count` int, `serial_pattern` text null, `listing_valid_to` date;
  - `category` enum(panel, inverter, battery);
  - `serial_unit` enum(panel, inverter, module, system).

**Master data (platform-owned, read by the field app)**
- **task_template_version**:
  - `id`, `code` ("PVB"), `version` int (4), `label` ("PVB v4"), `effective_from`;
  - `status` enum(draft, published, retired).
- **task_definition_version**:
  - `id`, `template_version_id`, `code` ("BAT-03"), `label`, `group_code`, `group_label`, `display_order`, `assignee_roles` enum[], `min_count`, `capture_instruction`, `dependencies` text[], `applicability_rule` jsonb;
  - `stage` enum(arrival, baseline, equipment, installation, storage, completion, field_handoff, correction, signatures, documents, office_review, export);
  - `evidence_type` enum(check_in, photo, selfie, label_photo, serial_scan, document, signature);
  - `quantity_rule` enum(fixed, per_installer, per_panel, per_inverter, per_battery_module, per_battery_system, per_distinct_model, conditional);
  - `camera_default` enum(front, rear);
  - `location_policy` jsonb{required, strict, radius_m, accuracy_limit_m, max_fix_age_s};
  - `correction_policy` enum(retake_any_time, current_stage_only, original_only).
- **declaration_template_version**:
  - `id`, `code`, `version`, `wording`, `consent_text`, `approved_at`;
  - `role` enum(installer, designer, electrician, customer);
  - `status` enum(draft, approved, retired).
- **platform_setting** (key → value): `field.location.site_radius_m`=50, `field.location.accuracy_limit_m`=20, `field.location.max_fix_age_s`=30, `field.clock_drift_tolerance_s`=120, `field.distance_mismatch_m`=5, `field.offline_session_max_hours`=72, `field.local_purge_days`=14, `signing.link_ttl_hours`=24, `signing.handover_minutes`=30, `signing.otp_ttl_minutes`=10, `credential.expiring_soon_days`=60, `auth.lockout_attempts`=5, `auth.lockout_minutes`=15. All are proposed pilot values.

**Evidence**
- **job_task**:
  - `id`, `job_id`, `task_definition_version_id`, `assignee_user_id`, `due_at`, `required_quantity` int, `not_required_reason`, `locked_reason`, `stage_closed_at`, `version`;
  - `status` enum(locked, not_started, in_progress, complete, returned, pending_review, accepted, held, not_required).
- **task_slot**:
  - `id`, `job_task_id`, `slot_no`, `label` ("Module 06"), `equipment_line_id`, `installer_user_id`;
  - `status` enum(empty, captured, synced, accepted, returned, held, not_required).
- **task_attempt**:
  - `id`, `job_task_id`, `attempt_no`, `client_attempt_id` uuid, `created_by`, `submitted_at`, `note_for_reviewer`, `returned_by_issue_id`;
  - `status` enum(open, submitted, returned, pending_review, accepted, superseded).
- **task_attempt_item**: `attempt_id`, `slot_id`, `asset_id`, `serial_record_id`, `carried_forward` bool.
- **check_in**:
  - `id`, `job_id`, `user_id`, `device_id`, `client_check_in_id` uuid unique, `lat`, `lng`, `accuracy_m`, `fix_time_utc`, `fix_age_s`, `provider`, `is_mock`, `device_time`, `device_tz_offset_min`, `site_pin_version_id`, `distance_m_device` numeric(9,2), `distance_m_server` numeric(9,2), `within_radius`, `accuracy_ok`, `server_received_at`;
  - `status` enum(in_range, out_of_range, low_accuracy, stale_fix, no_fix, mock_location, review_requested);
  - `connectivity` enum(online, offline).
- **evidence_asset**:
  - Identity and links: `id`, `job_id`, `job_task_id`, `task_slot_id`, `capture_attempt_id`, `client_asset_id` uuid (unique per tenant), `user_id`, `device_id`.
  - Kind: `kind` enum(photo, selfie, label_photo, scan_frame, document, signature_image); `capture_method` enum(in_app_camera, document_upload).
  - File: `original_object_key`, `preview_object_key`, `sha256` char(64), `size_bytes`, `mime_type`, `width`, `height`, `camera_facing`.
  - Time: `device_captured_at`, `device_tz_offset_min`, `site_timezone`, `server_received_at`, `clock_drift_s`.
  - Location: `lat`, `lng`, `accuracy_m`, `fix_time_utc`, `fix_age_s`, `provider`, `is_mock` (all nullable); `distance_m_device`, `distance_m_server`, `within_radius`, `site_pin_version_id`.
  - Context: `connectivity_at_capture`, `job_version_at_capture`, `template_version_id`.
  - `flags` text[] (out_of_radius, low_accuracy, no_fix, stale_fix, mock_location, clock_drift, distance_mismatch, blur_suspected, site_review_pending); `advisory` jsonb.
  - Review: `review_state` enum(received, accepted, returned, superseded, restricted_review, duplicate_blocked); `restricted_reason` enum(job_version_changed, assignment_removed, template_changed, task_closed); `superseded_by_asset_id`.
- **upload_session**:
  - `id`, `user_id`, `device_id`, `client_asset_id`, `sha256`, `size_bytes`, `part_size`, `s3_upload_id`, `created_at`, `completed_at`;
  - `status` enum(initiated, completed, verified, failed).
- **capture_event**:
  - `id`, `job_task_id`, `client_asset_id`, `sha256`, `device_time`, `fix` jsonb, `user_id`, `device_id`;
  - `type` enum(discarded).
- **serial_record**:
  - `id`, `job_id`, `job_task_id`, `task_slot_id`, `equipment_line_id`, `product_id`, `client_serial_id` uuid unique, `value` text, `value_normalized`, `source_asset_id`, `correction_reason`, `captured_by`, `captured_at_utc`, `server_received_at`, `duplicate_of_serial_id`;
  - `symbology` enum(code128, code39, ean13, datamatrix, qr, manual);
  - `decode_method` enum(barcode, qr, manual_correction);
  - `status` enum(captured, synced, accepted, returned, duplicate_blocked, superseded, held);
  - partial unique index (`tenant_id`, `product_id`, `value_normalized`) where `status` IN (synced, accepted).
- **issue**:
  - `id`, `reference` ("AUD-79", "HOLD-184"), `job_id`, `job_task_id`, `task_slot_id`, `returned_attempt_id`, `reason_label`, `instructions`, `target_label`, `requested_by`, `requested_at`, `assignee_user_id`, `due_at`, `resolved_by`, `resolved_at`, `version`;
  - `type` enum(correction, compliance_hold, site_review, declaration_issue, design_mismatch, serial_duplicate);
  - `reason_code` enum(missing_serial, duplicate_serial, unreadable_label, wrong_subject, blurred, missing_photo, location_exception, original_unavailable, pin_incorrect, gps_unreliable, equipment_details, customer_details, evidence_attribution, design_mismatch, other);
  - `notification_channels` enum[](in_app, email, sms, push);
  - `status` enum(open, waiting_for_assignee, resubmitted, under_assessment, resolved, cancelled).

**Signatures and documents**
- **job_declaration_version**:
  - `id`, `job_id`, `version_no` (2), `job_version`, `document_hash` char(64), `payload_snapshot` jsonb, `superseded_reason`;
  - `status` enum(current, superseded).
- **signature_request**:
  - `id`, `job_id`, `job_declaration_version_id`, `signer_user_id` null, `customer_id` null, `signer_name`, `due_at`, `exception_approved_by`, `exception_reason`;
  - `role` enum(installer, designer, electrician, customer);
  - `status` enum(locked, pending, link_sent, signed, declined, expired, revoked, superseded, not_required).
- **signature**:
  - `id`, `signature_request_id`, `signed_at` (server), `signed_at_client`, `client_timezone`, `consent_given`, `consent_text_version`, `document_hash`, `strokes` jsonb, `image_object_key`, `device_id`, `ip`, `user_agent`, `witness_user_id`, `invalidated_reason`;
  - `channel` enum(in_app, in_person, email_link, sms_link);
  - `status` enum(valid, invalidated).
- **signing_token**:
  - `id`, `signature_request_id`, `token_hash` char(64), `sent_to_masked`, `expires_at`, `used_at`, `revoked_at`, `verification_required`, `otp_hash`, `otp_sent_at`, `otp_attempts`, `verified_at`, `session_expires_at`;
  - `channel` enum(in_person, email, sms, email_and_sms);
  - `revoked_reason` enum(resend, used, material_change, cancelled, locked).
- **job_document**:
  - `id`, `job_id`, `file_name` ("Design-1048.pdf"), `version_label` ("v2"), `size_bytes`, `mime_type`, `uploaded_by`, `uploaded_at`, `is_default`, `object_key`, `review_status`;
  - `type` enum(system_design, coes, stc_form, other);
  - `scan_status` enum(pending, clean, infected).

**Notifications and audit**
- **notification**:
  - `id`, `recipient_user_id`, `title`, `body`, `job_id`, `issue_id`, `job_task_id`, `signature_request_id`, `deep_link`, `created_at`, `read_at`, `email_status`;
  - `type` enum(correction_returned, new_assignment, assignment_removed, task_due_soon, job_approved, hold_updated, site_review_resolved, credentials_reviewed, credential_expiring, signature_requested, signature_invalidated, customer_signed, customer_declined, job_updated, session_revoked);
  - `push_status` enum(pending, sent, failed).
- **audit_event**:
  - `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `job_id`, `before` jsonb, `after` jsonb (non-secret values only), `reason`, `device_id`, `ip`, `correlation_id`, `occurred_at`;
  - `actor_type` enum(user, customer, system, support).

**Client-only (Flutter, SQLCipher)**
- `local_job_package`(job_id, version, payload, downloaded_at)
- `local_capture` (all 0.7 metadata + `state` draft | queued | uploading | synced | failed | held + encrypted file path)
- `local_queue_item`(id, kind, ref ids, depends_on, state, attempts, next_retry_at, last_error, progress, upload_id)
- `local_notification`(type, payload, created_at)
- `sync_state`(server_offset_ms, monotonic_anchor, last_sync_at)

---

## API endpoints
**Common rules.**
- Bearer JWT; `X-Device-Id`; `Idempotency-Key` on POST, with stored responses replayed for 7 days.
- Error envelope: `{error:{code, message, fieldErrors[], retryReference, correlationId}}`.
- Status codes: 404 for cross-tenant or unassigned resources; 409 for stale `If-Match`.
- Swagger tags: `field-auth`, `field-jobs`, `field-evidence`, `field-issues`, `field-signatures`, `field-notifications`, `signing`.
- Guards are listed per endpoint. "Assigned" = active `job_team_member`. "Own task" = `job_task.assignee_user_id = caller` (or the caller's slot).

**Field auth, profile and device**
| Method | Path | Purpose | Permission / guard | Request → response |
|---|---|---|---|---|
| POST | `/api/v1/field/auth/sign-in` | Sign in on a device | public, rate-limited; requires `field.app_login` | `{login, password, rememberMe, device{installationId, platform, model, osVersion, appVersion}}` → `{accessToken, refreshToken, expiresIn, user, memberships[], firstRun}`; 401 INVALID_CREDENTIALS, 403 NO_APP_ACCESS / INVITATION_PENDING / ACCOUNT_DEACTIVATED / DEVICE_REVOKED, 423 LOCKED{retryAfter} |
| POST | `/api/v1/field/auth/select-membership` | Choose a company (multi-membership, Q2) | authenticated | `{tenantId}` → tokens scoped to that tenant |
| POST | `/api/v1/field/auth/refresh` | Rotate tokens | refresh token + device | `{refreshToken, installationId}` → tokens; 401 SESSION_REVOKED |
| POST | `/api/v1/field/auth/sign-out` | Revoke this device session | authenticated | `{}` → 204 |
| POST | `/api/v1/field/auth/password-reset` | Request a reset code | public, rate-limited | `{login}` → 202 (always) |
| POST | `/api/v1/field/auth/password-reset/confirm` | Set a new password | public | `{login, code, newPassword}` → 204; revokes all sessions |
| POST | `/api/v1/field/auth/password` | Change password | authenticated | `{currentPassword, newPassword}` → 204 |
| POST | `/api/v1/field/auth/sessions/revoke-others` | Sign out other devices | authenticated | → 204 |
| GET | `/api/v1/field/me` | Profile, roles, permissions, credentials, settings | authenticated | → `{user, tenant{tradingName, timezone, status}, roles[], permissions[], credentials[], settings{siteRadiusM, accuracyLimitM, maxFixAgeS, clockDriftToleranceS, offlineSessionMaxHours, localPurgeDays}, locationNotice{version}}` |
| PUT | `/api/v1/field/devices/current` | Register push token and permission states | authenticated | `{pushToken, permissions{…}, appVersion}` → device |
| POST | `/api/v1/field/consents` | Record the location notice consent | authenticated | `{type:"location_notice", version, outcome}` → 201 |

**Field home and jobs**
| Method | Path | Purpose | Permission / guard | Request → response |
|---|---|---|---|---|
| GET | `/api/v1/field/home` | M03 aggregate | `jobs.assigned.read` | → `{date, timezone, localityLabel, user{firstName, initials}, counts{jobsToday, openCorrections, unreadNotifications}, priority{jobId, jobNumber, name, addressShort, coverImageUrl, status{code, label, tone}, progress{complete, applicable}, nextAction{type, label, targetId}}, upNext[{jobId, jobNumber, street, suburb, startLocal, visitLabel}]}` |
| GET | `/api/v1/field/jobs?scope=today\|upcoming\|completed&q=&cursor=` | M22 / M42 / M43 lists | `jobs.assigned.read`; assigned only | → `{items[{jobId, jobNumber, visit{scheduledStart, label}, addressLine, jobTypeLabel, customerName, fieldStatus{code, label, tone, icon}, progress, packageVersion}], nextCursor}` |
| GET | `/api/v1/field/jobs/{jobId}` | M04 details | assigned | → `{jobId, jobNumber, name, jobType, status, version, template{code, version}, site{address{short, line, full}, lat, lng, pinVersionId, timezone, accessNote}, system{dcKw, acKw, batteryUsableKwh, batteryNominalKwh}, team[{name, role, isLead}], customer{name}, coverImageUrl, myRole, permissions{canCheckIn, canCapture, canSign}}` |
| GET | `/api/v1/field/jobs/{jobId}/package` | Offline package | assigned; `ETag` = job.version | → package (0.6) or 304 |
| GET | `/api/v1/field/jobs/{jobId}/checklist` | M05 groups | assigned | → `{jobNumber, templateLabel, alertsCount, summary{complete, applicable, percent}, groups[{code, label, order, state, done, required, tone, notRequiredReason, lockedReason, taskIds[], issueId?}], nextAction{type, label, targetId}}` |
| GET | `/api/v1/field/tasks/{taskId}` | Task detail (M10 slots, M07 instruction) | assigned | → `{taskId, code, label, instruction, cameraDefault, stage, correctionPolicy, locationPolicy, requiredQuantity, equipmentLine{brand, model, quantity, usableKwh, serialUnit}, slots[{slotId, slotNo, label, status, serial{value, status}?, assetId?}], openIssueId?, canCapture, captureBlockedReason?}` |
| GET | `/api/v1/field/tasks/{taskId}/history` | Attempt timeline | assigned | → `{attempts[{attemptNo, status, at, by, counts{accepted, required}, issue{reference, reason}?}]}` |

**Check-in and location**
| Method | Path | Purpose | Permission / guard | Request → response |
|---|---|---|---|---|
| POST | `/api/v1/field/jobs/{jobId}/check-ins` | Record CHK-01 | `evidence.capture`; assigned; job state allows field work | `{clientCheckInId, fix{…}, deviceTime, deviceTimeUtc, distanceMDevice, sitePinVersionId, jobVersion, connectivity}` → 201 `{checkInId, distanceMServer, status, radiusM, accuracyLimitM, serverReceivedAt}` |
| POST | `/api/v1/field/jobs/{jobId}/site-review-requests` | M09 site review | `issues.raise`; assigned | `{clientRequestId, reason, note, fix, checkInClientId}` → 201 `{issueId, reference}`; notifies reviewers |

**Evidence uploads and serials**
| Method | Path | Purpose | Permission / guard | Request → response |
|---|---|---|---|---|
| POST | `/api/v1/field/tasks/{taskId}/attempts` | Open or get the current attempt | `evidence.capture`; own task | `{clientAttemptId}` → `{attemptId, attemptNo}` (idempotent) |
| POST | `/api/v1/field/uploads` | Start a resumable upload | `evidence.capture`; assigned | `{clientAssetId, sha256, sizeBytes, mimeType}` → `{uploadId, partSize, parts[{partNo, url}], expiresAt}`, or `{status:"verified", assetId}` if already done |
| POST | `/api/v1/field/uploads/{uploadId}/complete` | Assemble and verify the checksum | uploader | `{parts[{partNo, etag}]}` → `{verified:true, serverReceivedAt}`; 422 CHECKSUM_MISMATCH |
| GET | `/api/v1/field/uploads/status?clientAssetIds=` | Reconcile acknowledgements | authenticated | → `[{clientAssetId, state, assetId, serverReceivedAt}]` |
| POST | `/api/v1/field/tasks/{taskId}/assets` | Register asset metadata (0.7 table) | `evidence.capture`; own task/slot; dependency and stage policy | `{clientAssetId, clientAttemptId, slotId, kind, uploadId, …metadata}` → 201 `{assetId, reviewState, distanceMServer, withinRadius, flags[]}`, or 202 `{reviewState:"restricted_review", restrictedReason}`; 403 STAGE_CLOSED / DEPENDENCY_UNMET / NOT_ASSIGNED_TASK |
| GET | `/api/v1/field/assets/{assetId}` | Asset detail + signed preview | assigned (per-object authorisation; access logged) | → `{…metadata, previewUrl (TTL 5 min), status}` |
| POST | `/api/v1/field/tasks/{taskId}/capture-events` | Metadata-only discard events (Q7) | own task | `{clientAssetId, type:"discarded", sha256, deviceTime, fix}` → 201 |
| GET | `/api/v1/field/serials/duplicate-check?taskId=&value=` | Pre-save duplicate check (M12) | `serials.scan`; assigned | → `{duplicate, scope: job\|tenant\|platform, existing{jobNumber, slotLabel, capturedAtLocal, recordedByName, status}?}`; platform scope carries no identifiers |
| POST | `/api/v1/field/tasks/{taskId}/serials` | Register a serial | `serials.scan` (+ `serials.manual_correct` for manual); own task | `{clientSerialId, slotId, equipmentLineId, value, symbology, decodeMethod, sourceClientAssetId, correctionReason?, note?}` → 201 `{serialId, status}`; 409 DUPLICATE_SERIAL `{existing…}` |

**Field issues and corrections**
| Method | Path | Purpose | Permission / guard | Request → response |
|---|---|---|---|---|
| GET | `/api/v1/field/issues?status=open` | My returned items | assigned to me | → `[{issueId, reference, jobNumber, targetLabel, reasonLabel, dueAt, status}]` |
| GET | `/api/v1/field/issues/{issueId}` | M15 detail | assignee or job lead | → `{reference, type, status, jobNumber, taskId, slotId, targetLabel, reasonCode, reasonLabel, instructions, requestedBy{name}, requestedAt, assignee{name}, dueAt, countLabel, acceptedCount, requiredCount, returnedAttemptNo, correctionPolicy, reviewer{firstName}}` |
| POST | `/api/v1/field/issues/{issueId}/resubmissions` | M16 resubmit | `evidence.resubmit`; assignee; issue open | `{clientResubmissionId, items[{slotId, assetId?, serialId?}], note}` → 201 `{attemptNo, attemptLabel, issueStatus, taskStatus, reviewer{name}, submittedAt}`; 409 ISSUE_CLOSED / REQUIREMENT_INCOMPLETE |
| POST | `/api/v1/field/issues/{issueId}/escalations` | "No original available" (M30, field-app-2) | `issues.raise`; assignee | `{note}` → 201 `{holdReference}` |

**Field signatures and documents**
| Method | Path | Purpose | Permission / guard | Request → response |
|---|---|---|---|---|
| GET | `/api/v1/field/jobs/{jobId}/signatures` | M17 | assigned | → `{declarationVersion, jobVersion, signedCount, requiredCount, signers[…], customer{name, unlocked, lockReason, exceptionApproved?, activeLink?}}` |
| GET | `/api/v1/field/signature-requests/{requestId}` | M18 / M44 / M53 content | signer = caller | → `{role, signer{name}, jobNumber, declarationVersion, declarationText, wordingVersion, consentText, consentTextVersion, documentHash, status, credential{number, validTo, status}}` |
| POST | `/api/v1/field/signature-requests/{requestId}/signatures` | Professional signature | `declaration.{role}.sign_self`; signer = caller; credential valid on the installation date; declaration current | `{clientSignatureId, consent, consentTextVersion, documentHash, strokes, imagePng, signedAtDevice, deviceId}` → 201 `{signatureId, signedAt}`; 409 DOCUMENT_CHANGED / ALREADY_SIGNED; 403 CREDENTIAL_INVALID |
| POST | `/api/v1/field/signature-requests/{requestId}/issues` | Report incorrect details / design mismatch | `issues.raise`; signer = caller | `{type, reason, fields[]?, note}` → 201 `{issueId, reference}` |
| GET | `/api/v1/field/jobs/{jobId}/design-review` | M25 | designer on the job | → `{designer, panelLines[{qty, w}], dcKw, inverterAcKw, batteryUsableKwh, designDocument{id, fileName, versionLabel, uploadedAt, sizeBytes}?, signatureRequestId, status}` |
| GET | `/api/v1/field/documents/{documentId}/download-url` | Signed document URL | per-document role scope; access logged | → `{url, expiresAt}` |
| POST | `/api/v1/field/jobs/{jobId}/customer-signing/handover` | Start an in-person session | `customer_signing.handover`; assigned; customer unlocked | `{signatureRequestId}` → 201 `{signingToken, expiresAt}`; 409 CUSTOMER_LOCKED |
| POST | `/api/v1/field/jobs/{jobId}/customer-signing/links` | Send a secure link (M37, field-app-2) | `customer_signing.send_link` | `{channel, ttlHours}` → 201 `{sentToMasked, expiresAt}`; revokes earlier tokens |

**Public customer signing** (token; used by Customer mode and `/sign/:token`)
| Method | Path | Purpose | Guard | Request → response |
|---|---|---|---|---|
| GET | `/api/v1/signing/{token}` | Summary (M19) | valid token. On the web, before verification it returns only `{tenantTradingName, requiresVerification:true, verificationChannels[{type, masked}]}`; the full payload needs the `signing_session` cookie (handover tokens are pre-verified) | full → `{tenantTradingName, jobName, customerName, addressShort, solarKw, storageKwh?, installationDate, declaration{…}, signerFirstName, expiresAt}`; 410 GONE (all unusable states) |
| POST | `/api/v1/signing/{token}/verification-code` | Send OTP | valid token; 3 sends max | `{channel}` → 202 |
| POST | `/api/v1/signing/{token}/verify` | Check OTP, start the restricted session | valid token; 5 attempts | `{code}` → 204 + `signing_session` cookie; 422 INVALID_CODE{attemptsLeft}; 410 when locked |
| GET | `/api/v1/signing/{token}/document` | Full approved declaration | signing session | → PDF stream (watermarked "For signing") |
| POST | `/api/v1/signing/{token}/signature` | Customer signs (M20) | signing session / handover token; professionals done or exception | `{consent, consentTextVersion, documentHash, strokes, imagePng, signedAtClient, clientTimezone}` → 201 `{reference, signedAtLocal, declarationVersion, copySentToMasked}`; 409 DOCUMENT_CHANGED / CUSTOMER_LOCKED; 410 GONE |
| POST | `/api/v1/signing/{token}/close` | End the session (M21 → M41) | token or session | → 204 |
| POST | `/api/v1/signing/{token}/decline` | Request a change (M39, field-app-2) | signing session | `{reason, comment}` → 204 |
| POST | `/api/v1/signing/{token}/renewal-requests` | "Request a new link" (M54, field-app-2) | any token, even expired; rate-limited; returns no data | → 202 |

**Field notifications**
| Method | Path | Purpose | Guard | Request → response |
|---|---|---|---|---|
| GET | `/api/v1/field/notifications?category=all\|tasks\|signatures&cursor=` | M23 | recipient | → `{items[{id, type, title, subtitle, createdAt, readAt, objectState{label, tone}, deepLink}], nextCursor, unreadCount}` |
| POST | `/api/v1/field/notifications/{id}/read` | Mark read | recipient | → 204 |

**Side effects on other portals** (implemented in the company-admin and super-admin specs):
- Resubmissions, site reviews, escalations and reports appear in `/review-queue`, `/audit-issues` and `/jobs/:jobId/audit`.
- Signature events update `/jobs/:jobId/signatures`.
- Every action writes `audit_event`.

---

## Seed data worth reproducing (from the designs; all illustrative)
- **Policy:** site radius 50 m; accuracy limit 20 m (configurable pilot values).
- **Tenant:** Bayline Solar • AU-042 • VIC • Australia/Melbourne • job prefix SL • Growth plan.
- **People (Bayline Solar):**

| Name | Role | Details |
|---|---|---|
| Leo Chen | Installer | leo@example.test, 0491 570 007; login Mobile app; accreditation DEMO-0192, scope "PV and storage", valid to 18/09/2027, Verified by Nina Patel 15 Dec 2026 |
| Nina Patel | Company Admin / reviewer | nina@example.test |
| Eli Walsh | Technician | — |
| Zoe Lin | Designer | — |
| Jack Smith | Electrician | — |

- **Customers:** Amelia Park (amelia@example.test, 0491 570 006); Olivia Ford.
- **Job SL-1048 "Linden Road solar":**
  - PVB; installation 17/12/2026; visit 08:30;
  - 18 Linden Road, Brighton VIC 3186; site pin −37.90923, 144.99252;
  - company reference BL-2041; grid "Connected with storage"; template PVB v4; declaration v2;
  - access note "Use the side gate. Keep the driveway clear.";
  - crew notified 07:42; team due times: Leo stage photos 15:00, Eli PV and inverter scans 14:00, Zoe design sign-off 16:00, Jack electrical checks 16:00.
- **Equipment:**
  - Aurora Works AX-500 panel 500 W × 22 (listing to 03 Jun 2028) = 11 kW DC;
  - Kindred Power KP10 inverter 10 kW × 1 (listing to 12 Apr 2028) = 10 kW AC;
  - Baycell BC-5 battery 5 kWh usable × 6 modules (listing to 21 Jun 2028) = 30 kWh usable / 31.2 kWh nominal;
  - DC:AC 1.10.
- **Checklist groups (PVB v4, Leo):** Start • letterbox 1/1; Front of property 1/1; Switchboard 1/1; Back panel label 1/1; PV serials 22/22; Mid-stage • rails 1/1; Inverter label and serial 1/1; Battery serials 5/6 (red); Battery hazard labels 1/1; Completion evidence 3/3 → "9 of 10 groups complete", 90 %, "1 alert".
- **Technician view (Eli, M34):** Back panel label 1/1, Panel serials 21/22, Inverter label 1/1, Inverter serial 1/1.
- **Battery serials:**

| Module | Serial | Notes |
|---|---|---|
| 01 | 250384760997 | — |
| 02 | 250384761003 | — |
| 03 | 250384761010 | — |
| 04 | 250384761023 | — |
| 05 | 250384761029 | 10:42 AEDT, 18 m, ±6 m |
| 06 | 250384761036 | captured 10:43, received 12:18, evidence ref IMG-1048-06 |

- **Captures (17 Dec 2026, AEDT):**

| Time | Event | Distance / position |
|---|---|---|
| 08:36 | check-in | 18 m, ±6 m |
| 08:37 | start selfie | 18 m |
| 08:42 | property photo | 14 m, ±6 m, −37.90923, 144.99247 |
| 09:38 | mid-stage selfie | 18 m |
| 10:42 | module 05 scan | 18 m |
| 10:43 | module 06 (upload failed → Retry) | — |
| 11:00 | "Site notes" photo (Queued) | 15 m |
| 11:06 | completion selfie | 18 m |
| 10:45 | alert "Upload paused" — 2 files saved locally | — |

- **Location-alert sample:** 112 m from pin, accuracy ±38 m, fix age 2 min, precise location "Required".
- **Correction AUD-79:**
  - type correction; reason "Missing serial"; stage Storage; task Battery serials; target "Battery module 06";
  - requested by Nina Patel 11:14 AEDT; due 17/12/2026 14:30 AEDT; assignee Leo Chen; channel "In-app and email"; accepted 5 of 6; attempt 01;
  - reviewer note "Five of six serials were received. Check whether the original scan of module 06 is waiting to upload.";
  - resubmission attempt 02 at 12:18, note "Original scan uploaded after reconnecting." Hold example HOLD-184.
- **Signatures, declaration v2:**
  - Installer Leo Chen 13:04 (in app);
  - Designer Zoe Lin 13:18;
  - Electrician Jack Smith 13:35;
  - Customer Amelia Park — link via Email and SMS, expires 18 Dec 13:40 (C16), signed 13:49, copy to a•••@example.test.
- **Design document:** Design-1048.pdf, uploaded 16 Dec 2026, 2.7 MB, plan revision v2.
- **Other jobs:**

| Job | Site | Visit | Label | Status |
|---|---|---|---|---|
| SL-1046 | 7 Cypress Road, Kew | 17 Dec 14:30 | "PV inspection" | Olivia Ford, Scheduled (assignment alert 09:20) |
| SL-1052 | Preston | 18 Dec 08:30 | "PV and battery" | Booked |
| SL-1053 | Richmond | 18 Dec 14:00 | "Site check" | Booked |
| SL-1055 | Kew | 19 Dec 09:00 | "Solar PV" | Booked |
| SL-1044 | Brighton | 15 Dec | PV | Exported (approved alert yesterday) |
| SL-1037 | Fitzroy | 14 Dec | PV | Approved |
| SL-1032 | St Kilda | 14 Dec | PVB | Approved |

- **Alerts (M23):**
  - Today: "Return for correction" (11:14), "Upload paused" (10:45), "New assignment" SL-1046 (09:20).
  - Yesterday: "SL-1044 approved", "Credentials reviewed — PV and storage".

---

## Open questions / assumptions
Assumptions are marked **(A)** and are already applied in this spec. Questions need a decision from the owner named in [BRD p.18].

1. **Q1 Sign-in method (A).** Field users sign in with email or mobile plus a password. Should mobile-only users get an SMS OTP instead? Owner: Privacy/IT.
2. **Q2 Multiple companies (A).** A user with several active memberships picks a company after sign-in (`select-membership`). Confirm that cross-company membership is allowed at all.
3. **Q3 Capture when GPS is poor or out of range (A).** The shutter is never blocked by GPS quality: assets are flagged and evidence is not lost. After "Request site review", check-in counts as provisionally passed and every asset carries `site_review_pending`. A per-task `strict` flag can block capture. Owner: compliance lead.
4. **Q4 Restricted or suspended tenant (A).** Sign-in and upload of saved evidence are allowed. Captures continue only on jobs already in progress. New assignments and exports are blocked [BRD p.5]. Confirm.
5. **Q5 Offline session limit (A).** 72 h since the last refresh. After that, new captures need an online sign-in, but the queue is kept. Alternatively, allow captures under device unlock with a flag. Owner: Privacy/IT.
6. **Q6 Signing offline (A).** Professional and customer signing require connectivity in the pilot, so the document hash matches the live job version. Offline in-person signing with server-side hash verification is a later option for rural sites.
7. **Q7 Retake before "Use photo" (A).** The draft is deleted on the device and only a metadata event (hash, time, GPS) is kept. Confirm whether discarded originals must also be retained.
8. **Q8 Stage closure (A).** A time-sensitive stage closes at the first accepted capture of a later stage, at field submission, or on an office "stage passed" mark. Owner: compliance lead [BRD p.18].
9. **Q9 Group membership.** Which task codes form each checklist group? M05 has no rows for BAT-01/BAT-02 or CHK-01, and "Completion evidence 3/3" does not show whether END-02 is included. Not-required rows (e.g. ARR-04 meter box) are shown with a reason per [BRD p.6], although the sample omits them. Owner: Super Admin template (S11–S13).
10. **Q10 Serial validation.** Should each catalogue product carry a serial format pattern (advisory)? Is `serials.manual_correct` enabled in the pilot, and for which roles [BRD p.8]?
11. **Q11 Camera controls (A).** zap = flash/torch and rotate-cw = switch camera. The prototype hrefs to M26 and M09 are demo links.
12. **Q12 Duplicate scope (A).** Duplicates within the job or tenant are hard-blocked and the existing record is shown. Cross-company duplicates are accepted into restricted review without disclosing anything, and the platform is notified. Blocked scan frames are uploaded as `duplicate_blocked` evidence. Confirm both behaviours and the storage cost.
13. **Q13 Declaration wording.** Who owns and versions the declaration and consent wording: Super Admin per role (assumed) or the company? What replaces "Sample declaration for wording approval"? Approval is needed from the compliance lead and the business owner.
14. **Q14 Handover pill text.** During in-person handover the pill reads "Secure link", as designed. Should it read "Private session"?
15. **Q15 Designer prerequisites (A).** The designer cannot sign until a design document for the current plan revision is uploaded. Confirm.
16. **Q16 Selfie face hint.** Is an on-device face-presence hint (advisory only, no biometric data stored) acceptable? Owner: Privacy.
17. **Q17 Web identity verification (A).** The `/sign/:token` page verifies the customer with a 6-digit OTP to the email or SMS on file, based on the C43 copy. Is any check needed for in-person handover beyond the installer as witness?
18. **Q18 Accessible signing.** Is a typed-name alternative to finger signing legally acceptable for keyboard or assistive-technology users [BRD p.13]?
19. **Q19 Notifications.** Which push, SMS and email providers? May push text include the customer's suburb or name? (Assumed: job number and suburb only.)
20. **Q20 Canonical labels.** The samples mix "PV" / "Solar PV" / "PV inspection" and "PV + battery" / "PV and battery". Credential scope reads "PV and storage" (M24, C10) but "PV and battery" (C25). Confirm the enums and display labels.
21. **Q21 Thresholds.** Defaults proposed here: max fix age 30 s, clock-drift tolerance 120 s, device/server distance mismatch 5 m, local purge after 14 days, handover session 30 min, OTP 10 min, credential "expires soon" at 60 days. Owner: Operations [BRD p.18].
22. **Q22 "Site notes".** M13 and M31 queue a "Site notes" photo that is not in the task matrix. Is there an optional additional-photo task (min 0) that technicians may add as "permitted site photos" [BRD p.4]?
23. **Q23 Required installers.** "Each required installer" (ARR-01, MID-01, END-02): which installers on a multi-installer job are required? Is it all installers, or only those owning a stage?
24. **Q24 Customer copy.** The signed-record PDF is emailed, with an SMS link if there is no email. Confirm retention and whether the customer receives the full evidence summary or only the declaration.
25. **Q25 Directions provider.** Do Apple and Google Maps deep links suffice, or is an in-app map provider required (procurement [BRD p.13])? The same provider renders the M06/M08/M09/M14 maps and the Map/Satellite toggle.
26. **Q26 Revoked-device recovery.** What is the authorised recovery flow for encrypted evidence still on a revoked device [BRD p.5]? Proposed: the admin issues a one-time recovery grant that allows upload only.
