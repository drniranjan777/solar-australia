# Solara field app — build specification, group field-app-2 (M29–M56)

Version 1 • 17 Dec 2026 • Scope: Flutter field app screens M29–M56, plus the public customer signing web page `/sign/:token` (company-admin React app) for the steps shown in M39, M40, M41 and M54. M37 is the field-side invitation that sends that link.

**Sources read.** BRD v3 pp. 1–18 (`docs/reference/BRD_v3_text.txt`); `Task_matrix.csv`; `Screen_register.csv`; `Design_tokens.json`; `Acceptance_tests.csv`; `docs/design/prototype-style.css`; v3 markup `docs/design/screens/M29–M56.html` (primary source). For navigation context: M01–M28 and the company-side counterparts C12, C15–C18, C34, C40, C43 and C44. Renders checked: M29, M31, M34, M36, M38, M41, M47, M49, M50, M52, M54, M55. Sibling specs: `field-app-1.md`, `company-admin-2.md`, `company-admin-3.md`.
**Paths.** HTML: `G:/Client-Project/Solar/STC-SOLAR_Aus/docs/design/screens/<ID>.html`. JPEG: `G:/Client-Project/Solar/Solar_STC_UI_UX_BRD_v3/03_Screens/03_Field_App/<ID>_<Name>.jpg`.
**UI folder.** No UI-folder files are assigned to this group, and `Solara_Admin_UI_JPEG` has no field-app screens. Three admin views are related; company-admin-2 owns them:
- `03-Job-Workflow/07-Signatures.jpg`: per-role "Request signature" cards (field side: M37, M44, M53).
- `08-Documents.jpg`: a single "Certificate of Electrical Safety" file input (field side: M52).
- `09-Audit.jpg`: shows holds raised from M30.
**Data.** Every name, serial, time, coordinate and company in the designs is illustrative. Values come from the API or from the encrypted local store, never from constants. Useful values are listed under *Seed data*.

**Relationship to field-app-1.** This file builds on field-app-1 §0, which covers:
- app structure, the visual system, formatting and tones;
- identity and sessions, the offline package, the capture pipeline and the sync engine;
- location policy, the stage/retake policy, notifications and audit.

Those rules apply here unchanged and are not repeated. Shared widgets are specified once in field-app-1: `EvidenceCameraScreen`, `EvidenceReviewScreen`, `SerialScanScreen`, `DeclarationSignScreen` and Customer mode. The sections below give the variant values and everything new. Entity and endpoint names follow field-app-1. Where a company-admin spec uses another name, the alias is noted:
- `issue` = company-admin-2 `review_issue`;
- job status `checks` = `in_review`;
- job status `rework` = `correction_needed`.

Conventions:
- Field screens are Flutter screens and have no URL routes. "Prototype href" is the `href="#Mxx"` in the v3 HTML. Where an href is a demo shortcut, the build behaviour is stated beside it.
- `Pill(tone, icon, "label")`: tone y/r/g/b/n/v = amber/red/green/blue/neutral/violet. Icons are Lucide names. `—` means no icon.
- `AlertBox(tone, icon, "title", "body")`, `ListItemRow`, `TaskRow`, `KeyValue`, `Panel`, `Panel.dark`, `Mark`, `Avatar`, `PhotoPanel`, `MapPanel`, `SignaturePad`, `FootNav`, `PrimaryButton`, `SecondaryButton` and `LinkButton` are the field-app-1 §0.2 widgets.
- API paths sit under `/api/v1`. The tenant always comes from the session, never from the path. References use the form [BRD p.N], task-matrix codes and acceptance-test IDs (T05 …).

---

## 0. Group conventions

### 0.1 Screen map (this group)
| ID | Flutter screen / web step | Opened from | Leads to |
|---|---|---|---|
| M29 | `EvidenceCameraScreen`, END-02 variant | M05 "Completion evidence" row or nextAction | M47 |
| M30 | `ComplianceReviewScreen` (5 modes, §M30) | M05, M09, M14, M15, M18, M25, M26, M44, M53, and stage-closed camera states (M27–M29) | M48, or back to the opener |
| M31 | `OfflineModeScreen` | M13 link, M26 "Network unavailable", offline banner | M13, checklist, task screens |
| M32 | `ActivateAccountScreen` | M01 "Activate invitation", invitation app link | M02, M01 |
| M33 | `SiteContactsScreen` | M04 "Contact", M26 "Job contacts" | phone dialer, `TeamContactSheet` |
| M34 | `TechnicianTasksScreen` (checklist, technician view) | M04 "Open checklist" (technician) | M49, PV slot list, camera, M50, M04 |
| M35 | `CorrectionSubmittedScreen` | M16 "Resubmit to …" | M51, M15, M03 |
| M36 | `ElectricalChecksScreen` (checklist, electrician view) | M04 "Open checklist" (electrician); M17 (own row) | M52, M53, camera/review |
| M37 | `RequestSignatureScreen` | M17 "Send secure link" | M17 |
| M38 | `DeclarationSignScreen`, cleared state | "Clear" on M18 / M44 / M53 | the same declaration screen |
| M39 | `CustomerChangeRequestScreen` (Customer mode) • web step `change` | M19 "Details are incorrect" | M41, M19 |
| M40 | `CustomerSignatureScreen`, cleared state • web step `sign` | M20 "Clear" | M20 |
| M41 | `CustomerSessionClosedScreen` • web `/sign/closed` | M21, M39, M54, idle timeout | none (app: "Return to app" → M17) |
| M42 | `AssignedJobsScreen`, tab Upcoming | M22 tab, M22 "View schedule" | M04, `PrepareOfflineSheet` |
| M43 | `AssignedJobsScreen`, tab Completed | M22 tab, M23 "approved" alert | `CompletedJobScreen` |
| M44 | `DeclarationSignScreen`, designer variant | M25 "Open designer declaration" | M17, M30 |
| M45 | `EvidenceReviewScreen`, ARR-01 variant | M27 shutter | next task (M07) / M27 |
| M46 | `EvidenceReviewScreen`, MID-01 variant | M28 shutter | next task / checklist / M28 |
| M47 | `EvidenceReviewScreen`, END-02 variant | M29 shutter | M51 / checklist / M29 |
| M48 | `EvidenceOnHoldScreen` | M30 submit, M23 `hold_updated` alert, held checklist row | M22 |
| M49 | `SerialScanScreen`, PV-04 variant | M34 primary, PV slot list | M55, M12 |
| M50 | `EquipmentEvidenceScreen`, inverter variant | M34 inverter rows, M55 "Review inverter" | M34, camera/review, M14 view |
| M51 | `BeforeYouLeaveScreen` | M05 nextAction, M35, M47 | M56, M17 |
| M52 | `UploadDocumentScreen`, COES variant | M36 | M56 (document variant) |
| M53 | `DeclarationSignScreen`, electrician variant | M36 "Electrical declaration" | M17, M30 |
| M54 | `SigningLinkUnavailableScreen` • web `/sign/:token` (unusable token) | any unusable token | M41 |
| M55 | `PanelScanResultScreen` | M49 tap | M49 (next panel), M50, M34 |
| M56 | `SubmissionReceiptScreen` | M51 submit, M52 send | M22, M23 |

### 0.2 Components first used in this group (prototype CSS → Flutter and React)
- **Drop zone** (`.drop`, M52):
  - border 1.5 px dashed `#84a8a6`; background `#f4faf8`; radius 12; padding 30/15; centred;
  - `cloud-upload` icon 29 px teal; h2 = file name (16 bold); small meta (12, muted).
  - The whole zone is one tap target that opens the document picker.
- **Mark, no tone** (M35, M41, M56): 35 px rounded square (radius 11), background pale `#e1f5ee`, teal 18 px icon. Toned variants as in field-app-1, e.g. M54 `Mark y`.
- **Panel.dark status card** (M31): background `#102d37`, white text, p `#c9dee2`. First row: 16 px icon + bold label; then `.big` (25 bold, −0.8 letter-spacing).
- **Signature pad, empty** (M38, M40): 135 px high, `#f8fafb`, 1 px dashed `#b2c7ca`, radius 11, centred small "Sign here" (12, muted). Display-only in those states.
- **Consent row** (M44, M53): a `square-check` icon (ticked) or `square` (unticked) + label (14). The tap target is the full row, padded to 48 px. Exposed as a checkbox for accessibility.
- **Tabs on the Jobs tab** (M42, M43): `.tabs` mobile style (12 bold, space-between, active = 3 px teal underline, teal text).
- **Pills without icons** (M34, M36, M50, M51 counts and words): the row's leading icon carries the state, so colour is never the only cue [BRD p.13].
- **Photo heights:** M29 256 • M34 142 • M36 154 • M45–M47 220 • M49 305 • M50 191 • M55 178. **Map height:** M45–M47 138.
- **Status bar and home bar** in the mocks are OS chrome and are not built.

### 0.3 Permission keys used (field-app-1 §0.5 keys, with company-admin-3 catalogue equivalents to reconcile)
| Key (field-app-1) | Company-admin-3 key | Screens here |
|---|---|---|
| `field.app_login` | `membership.login_access` ∋ mobile | M32 (checked at activation) |
| `jobs.assigned.read` | `jobs.read_assigned` | M33, M34, M36, M42, M43, M48, M50, M51, M55, M56 |
| `contacts.assigned_job.read` | — (to add) | M33 phone numbers |
| `evidence.capture` | `evidence.capture_photos` | M29, M45–M47, M50 photo rows, M51 submit (field lead only) |
| `serials.scan` | `evidence.scan_serials` | M49, M55, M50 serial row |
| `evidence.resubmit` | `evidence.resubmit` | M35 |
| `issues.raise` | — (to add) | M30, all modes |
| `documents.upload` | `documents.upload` | M52, M36 "Add certificate" |
| `declaration.designer.sign_self` | `declarations.sign_designer` | M44 |
| `declaration.electrician.sign_self` | `declarations.sign_electrician` | M53 |
| `declaration.installer.sign_self` | `declarations.sign_installer` | M38 (via M18) |
| `customer_signing.send_link` | `signatures.request` | M37 |
| public token | — | M39, M40, M41, M54 (customer); M32 (invitation) |

Every field endpoint applies the field-app-1 §0.5 check order:
1. membership and tenant;
2. permission;
3. active assignment, plus own task or signature request where relevant;
4. job state;
5. task state and stage policy;
6. record version.

Unknown, cross-tenant or unassigned resources return 404 [BRD p.15].

### 0.4 Status dictionaries added by this group
- **Compliance hold** (`issue.type = compliance_hold`; M48, M05 row, M51 row):

| `status` / `resolution` | Label | Tone |
|---|---|---|
| queued on device | "Waiting to send" | y clock-3 |
| `under_assessment` | "Under assessment" | y shield-alert |
| `resolved` + `records_accepted` | "Resolved • records accepted" | g circle-check |
| `resolved` + `eligibility_unresolved` | "Closed • eligibility unresolved" | r alert-circle |
| `cancelled` + `withdrawn` | "Withdrawn" | n minus |

  The "Submission" row reads "Blocked" while the hold is open and "Released" after resolution.
- **COES / document row** (M36): not required → n "Not required" (+ reason) • required, nothing uploaded → y "Pending" • uploading or scan pending → b "Checking file" • awaiting review → y "In review" • accepted → g "Reviewed" • returned → r "Returned" (+ reason) • failed malware scan → r "File rejected".
- **Upcoming visit pill** (M42): `job_visit.status = booked` → b circle-dot "Booked". Cancelled visits drop off the list; an `assignment_removed` or `job_updated` alert explains the change.
- **Completed job pill** (M43): `exported` → g circle-check "Exported" • `approved` → g circle-check "Approved" • `checks` → y clock-3 "Office checks" • `on_hold` → y shield-alert "On hold".
- **Handoff rows** (M51): all captured and synced → teal circle-check, g "a / n" • all captured, some waiting to upload → ink clock-3, y "a / n" + small "{k} waiting to upload" • missing → red alert-circle, r "a / n" + small "{k} missing" • the only missing items are held → ink shield-alert, y "a / n" + small "On hold • HOLD-184". Queued uploads row: g "None" / y "{n} waiting" / r "{n} failed".

### 0.5 Customer signing web page (company-admin app) used by M39, M40, M41 and M54
This complements field-app-1 "Customer signing — two channels, one contract", which defines tokens, verification, M19–M21 and the API.

- **Route.** `/sign/:token` is a public route outside the auth guard. Step state lives in `?step=` and changes with `history.pushState`, so the browser Back moves between steps:

| Step | Screen |
|---|---|
| `verify` | identity check |
| `review` | M19 |
| `sign` | M20, cleared state M40 |
| `change` | M39 |
| `complete` | M21 |

  Exit states use `history.replaceState`, so Back cannot return to data:
  - closed → `/sign/closed` (M41);
  - unusable token → stays on `/sign/:token`, rendered as M54.
- **Layout.** `SigningLayout`: centred column, min 320 / max 480 px, page `#f2f6f7`, the same tokens and Inter 400/700. `BrandHeader` shows the Solara logo + `Pill(g, lock-keyhole, "Secure link")`. The mock status bar and home bar are omitted.
- **Data.** Held in React memory only; never `localStorage`, `sessionStorage` or IndexedDB. Idle 15 min → M41.
- **Headers.**
  - `X-Robots-Tag: noindex` and `<meta name="robots" content="noindex">`;
  - `Referrer-Policy: no-referrer`;
  - `Cache-Control: no-store`;
  - CSP `default-src 'self'; frame-ancestors 'none'`;
  - no analytics or third-party scripts.

  Access logs redact the token in `/sign/*` and `/api/v1/signing/*` paths.
- **Document titles:** "Request a change — Solara" (M39) • "Sign again — Solara" (M40) • "Session closed — Solara" (M41) • "Link unavailable — Solara" (M54).
- **Accessibility** [BRD p.13]:
  - on each step change, focus moves to the `.big` heading;
  - errors are `aria-live="polite"`;
  - the signature pad is a labelled canvas ("Signature area") using Pointer Events for touch, pen and mouse;
  - 48 px targets; 200 % zoom without horizontal scroll;
  - typed-name alternative: field-app-1 Q18.
- **In-app Customer mode** (field-app-1 §0.1): full-screen modal, `FLAG_SECURE`, no back gesture, idle 5 min → M41. Leaving needs installer authentication through M41's "Return to app" link.

### 0.6 Audit events and notifications emitted by M29–M56
Audit events are written server-side with actor, device, correlation ID and non-secret before/after values [BRD p.5].

| Screen | Audit events | Notifications (outbox) |
|---|---|---|
| M29, M45–M47 | `asset.received`, `asset.restricted_review`, `capture.discarded` | none |
| M30 | `issue.compliance_hold_raised`, `issue.escalated`, `site_review.requested`, `signature.issue_reported` | company reviewers: "Compliance review requested", "Site review requested", "Declaration correction requested" (review queue + `/audit-issues`) |
| M32 | `invitation.code_failed`, `invitation.accepted`, `auth.account_activated`, `device.registered` | inviter + company admins: "{name} activated their account" |
| M37 | `signing.link_sent`, `signing.token_revoked` | customer: email/SMS link (templates owned by S17) |
| M39 | `signature.declined` (actor customer), `signing.token_consumed` | company reviewer + lead installer: `customer_declined` "Customer requested a change" |
| M41 | `signing.session_closed` | none |
| M42 | `package.downloaded` | none |
| M44, M53 | `signature.signed`, `signature.issue_reported` | lead installer: `customer_signing_unlocked` once all professional signatures are in |
| M49, M55 | `serial.recorded`, `serial.duplicate_blocked`, `asset.received` | none |
| M51 → M56 | `field_work.submitted`, `job.status_changed` (in_progress → checks), `task.stage_closed` | job reviewer: `field_work_submitted` (review queue item `field_submitted`) |
| M52 | `document.uploaded`, `document.scan_completed` | job reviewer: `document_uploaded` (queue item `document_review`); uploader: `document_rejected` / `document_returned` |
| M54 | `signing.renewal_requested`, `signing.token_rejected` | lead installer + company admins: `signing_renewal_requested` |

---

## 1. Screens

### M29 — Completion selfie   (app: `EvidenceCameraScreen`, END-02 variant)
- **Sources:** `M29.html`; `M29_Completion_selfie.jpg`. Task END-02. Same widget as M07, M27 and M28 (field-app-1). Review screen: M47. No UI-folder equivalent.
- **Purpose / users:** Each required installer on their own device (`evidence.capture`, own END-02 slot), at the actual permitted completion stage. An in-app selfie showing the installer with the installed system [BRD p.8 Completion; END-02].
- **Layout (`CameraScaffold`, background `#0b2229`):**
  1. Header:
     - back arrow-left (prototype M05; build: the opener, normally the checklist);
     - title "Completion selfie";
     - right circle-help → M26 with `{jobId, taskId}`.
  2. Row: `Pill(g, locate-fixed, "GPS ±6 m")` (live); b "SL-1048" (job number).
  3. h2 "Show the installed system. Follow site safety rules." This is `task_definition_version.capture_instruction`. When more than one installer is required, append " (Installer 1 of 2: Leo Chen)".
  4. Viewfinder (`.photo.crew`, 256 px) with the inner guide frame:
     - **front camera by default** (`camera_default = front`);
     - the preview is mirrored, but the saved original is not.
  5. Row: map-pin "18 m from site" (live; red when outside the radius) • right "11:06 AEDT" (live, site timezone).
  6. p "Capture the actual stage. No gallery uploads."
  7. Controls row:
     - zap = flash/torch, cycling off/auto/on (prototype href M26 is a demo);
     - `ShutterButton` with camera icon (prototype href M47);
     - rotate-cw = switch front/rear camera (prototype href M09 is a demo).
  8. small "Tap to capture".
- **Data shown:**
  - task label and instruction; the caller's installer slot;
  - the live fix (high-accuracy stream, only while this screen is visible) → geodesic distance to the current `site_pin_version`;
  - accuracy; time in `site.timezone`.
  - GPS pill tones as field-app-1 M07: g fresh and ≤ limit • y "GPS ±{a} m" or "GPS stale" • r "No GPS". The pill is tappable → M09 when the reading is not OK.
- **Inputs:** none.
- **Actions:**
  - **Shutter:**
    1. Runs the capture pipeline (field-app-1 §0.7) with `kind = selfie`, `cameraFacing`, task END-02 and the caller's slot.
    2. → M47.
    3. Poor GPS never disables the shutter; the asset is flagged instead. Exception: `location_policy.strict = true` (field-app-1 Q3).
  - **Back:** leaves without saving.
- **States:**
  - **Locked:** this installer has no MID-01 capture yet (template dependency). Shutter disabled; `AlertBox(n, lock, "Starts after Mid-stage • rails", "Record the mid-installation stage first.")`.
  - **Stage closed:** field work submitted, or the office marked the stage passed (field-app-1 §0.10). Shutter disabled; `AlertBox(r, alert-triangle, "The completion stage has passed", "Do not recreate it. Request a compliance review.")` with `LinkButton` "Request compliance review" → M30, mode `stage_evidence`.
  - **Slot already synced:** the checklist opens M47 in view mode instead of the camera.
  - **Camera permission denied / low storage / package outdated:** as field-app-1 M07.
  - **Deep link to a task that is not mine:** 404 state "You're no longer assigned to this job".
- **Rules:**
  - END-02: "Original photo at the actual permitted completion stage… Do not energise for a photo or backdate a record".
  - "Do not instruct anyone to energise equipment for a photograph. Follow authorised inspection and testing requirements" [BRD p.8]. No copy on this screen may ask the user to switch on, connect or energise equipment.
  - In-app camera only [BRD p.8 product rule]. Instruction and progress appear before the camera [BRD p.13]. Capture metadata as [BRD p.9].

### M30 — Compliance review   (app: `ComplianceReviewScreen`; also the shared "report an issue" form)
- **Sources:** `M30.html`; `M30_Compliance_review.jpg`. Admin side: C15 "Stage evidence is protected", C18 queue item `compliance_hold`, C30. Next: M48. No UI-folder equivalent; `03-Job-Workflow/09-Audit.jpg` is the admin list that shows the resulting issues.
- **Purpose / users:** Any assigned field user with `issues.raise`.
  - Records that a required original is unavailable, or that a time-sensitive stage was missed, and sends it for assessment [BRD p.9 Missing historic proof; T07].
  - It never offers a retake, a backdated capture or a file upload.
  - The same form pattern serves the other "report" links in the app (modes below).
- **Modes:**

| Mode | Entry (href in HTML) | Title / alert / panel | Reason options (`reason_code`) | Endpoint | After submit |
|---|---|---|---|---|---|
| `stage_evidence` (designed) | M26 "Missing stage evidence"; M05 held or closed row; M27/M28/M29 stage-closed; M14 "Original frame unavailable" | as designed (below) | "Original unavailable" (`original_unavailable`, default) • "Stage photo not taken" (`stage_missed`) • "Original file damaged" (`original_damaged`) • "Other" (`other`) | `POST /field/tasks/{taskId}/compliance-holds` | replace with M48 |
| `correction_escalation` | M15 "No original available" | as designed + KeyValue "Correction" "AUD-79" | as `stage_evidence` | `POST /field/issues/{issueId}/escalations` | replace with M48 |
| `site_review` | M09 "Request site review" | title "Request site review"; `AlertBox(y, map-pin, "Site pin review", "Your reviewer will check the confirmed site pin. Keep capturing evidence at the actual stage.")`; Panel "Location reading": Job, From site "112 m", Reported accuracy "±38 m" | "Site pin is in the wrong place" (`pin_incorrect`) • "GPS is unreliable at this site" (`gps_unreliable`) • "Other" | `POST /field/jobs/{jobId}/site-review-requests` | back to M06, state "Site review requested" (field-app-1) |
| `declaration_issue` | M18 "Report incorrect details"; M44 / M53 "Request a correction" | title "Request a correction"; `AlertBox(b, info, "Your declaration stays unsigned", "The office will check the details. Sign once they are corrected.")`; Panel "Declaration": Job, Role, Version "v2" | installer: "Equipment details" • "Customer details" • "Evidence attribution" • "Other". Designer: "Equipment details" • "Design revision" • "Other". Electrician: "Electrical details" • "Equipment details" • "Other" | `POST /field/signature-requests/{requestId}/issues` (`type = declaration_issue`) | back to the declaration with `AlertBox(b, info, "Correction requested • {reference}", "The office has been notified.")` |
| `design_mismatch` | M25 "Report mismatch" | title "Report mismatch"; Panel "Design": Job, Plan revision "v2" | field multi-select "Panels", "Inverter", "Battery", "Other" (field-app-1 M25) | same endpoint (`type = design_mismatch`) | back to M25 with the same banner |

  In every mode except the two evidence modes, the secondary button is `LinkButton` "Cancel" (back).
- **Layout (designed mode `stage_evidence`):**
  1. `AppHeader`: back (prototype M05; build: the opener), title "Compliance review", overflow ellipsis → M26.
  2. `AlertBox(r, alert-triangle, "Do not recreate a past stage", "The original installation stage has passed. Do not return to recreate a photo or change a timestamp.")`
  3. `Panel` h2 "Held task", KeyValue rows: Job "SL-1048"; Stage "Mid-installation"; Status "Review required".
  4. Field "Issue": select cell with chevron-down; sample "Original unavailable".
  5. Field "Details": multiline cell; sample "No synced original appears in the queue."
  6. p "A reviewer can check genuine records from the installation. Approval remains blocked until the issue is resolved."
  7. Bottom:
     - `PrimaryButton` shield-alert "Submit for assessment" (→ M48);
     - `SecondaryButton` cloud-upload "Check saved files" (→ M13, filtered to this job).
- **Data shown:**
  - `job.job_number`.
  - Stage = `task_definition_version.stage_label`. Mapping for the sample template: arrival "Arrival" • baseline "Baseline" • equipment "Equipment" • installation "Mid-installation" • storage "Storage" • completion "Completion".
  - Status "Review required" before submission. If an open hold already exists for this task, M48 opens instead.
  - **No task context** (M26 opened from a job without a task): an extra Field "Task" (select, required) lists the caller's time-sensitive tasks on that job that are missing or stage-closed, e.g. "Mid-stage • rails (Mid-installation)".
  - **Local original check** on open: searches `local_capture` and `local_queue_item` for this task and slot in any state. If one is found:
    - `AlertBox(g, circle-check, "Original found on this device", "{label} was captured at {HH:mm}. Sync it instead of requesting a review.")`;
    - the primary becomes cloud-upload "Open sync centre" (→ M13);
    - "Submit for assessment" moves to a `LinkButton`.

    This restores a genuine original before escalating [BRD p.9; BAT-02 "Restore synced original"].
- **Inputs:**

| Field | Type | Rules |
|---|---|---|
| Issue | select | Required; options per mode |
| Details | multiline text | Required; 10–500 characters, trimmed; error "Describe what happened (at least 10 characters)." |
| Task | select | Only without a task context; required |

  Input is kept on retry and errors are announced.
- **Actions:**
  - **Submit for assessment** (`stage_evidence`):
    1. `POST /api/v1/field/tasks/{taskId}/compliance-holds` with `{clientRequestId (also Idempotency-Key), reasonCode, details, slotIds[]?, deviceTime, localSearch{originalFound:false, queueCount}}`.
    2. Response 201 `{issueId, reference:"HOLD-184", status:"under_assessment", blocksApproval:true, taskStatus:"held"}` → replace with M48.
    3. Server side:
       - creates `issue` (type `compliance_hold`, `raised_via = field`);
       - sets `job_task.status = held`;
       - the job's readiness gains an open hold;
       - notifies company reviewers in-app and by email (review queue item `compliance_hold`, r "On hold");
       - audit `issue.compliance_hold_raised`.

       No capture time or location is ever edited, and no new capture is accepted for the held slot.
  - `correction_escalation`: `POST /api/v1/field/issues/{issueId}/escalations {clientRequestId, reasonCode, details}` → 201 `{holdIssueId, holdReference, status}`. The correction issue moves to `under_assessment` and links `escalated_from_issue_id`. → M48.
  - **Check saved files** → M13 with a job filter.
  - **Offline:** the request is queued (`local_queue_item.kind = issue`). M48 opens with Reference "Assigned when sent" and Status "Waiting to send".
- **States / errors:**
  - Submitting: spinner in the button; form locked.
  - 409 `HOLD_EXISTS {issueId}` → open that hold's M48.
  - 409 `TASK_COMPLETE {receivedAt}` (an original arrived meanwhile) → `AlertBox(g, circle-check, "Original received", "An original for this task was received at {HH:mm}. No review is needed.")` and the primary becomes "Back to checklist".
  - 403 (task no longer mine) → read-only: "You're no longer assigned to this task."
  - 422 → field errors. 503 → r "We couldn't send your request. Try again." with the reference.
- **Rules:**
  - [BRD p.9] Missing historic proof: block staged retakes and backdating; escalate for assessment of authentic contemporaneous records or mark eligibility unresolved; a reviewer cannot fabricate a pass.
  - [BRD p.8] Mid-installation: "Hold missing time-sensitive evidence for review. Never suggest reconstructing an earlier stage."
  - Approval requires "no unresolved holds" [BRD p.10]. T07 ("The historic stage goes to compliance review. No backdating."). MID-01 / END-02 "Escalate missing contemporaneous image".

### M31 — Offline mode   (app: `OfflineModeScreen`)
- **Sources:** `M31.html`; `M31_Offline_mode.jpg`. Linked from M13 "View offline mode", M13 "Site notes" row (prototype) and M26 "Network unavailable". Related: M13 (field-app-1). No UI-folder equivalent.
- **Purpose / users:** All field users while there is no connection. Confirms which originals are safely stored on the device, with their original time and distance, and that submission is paused [BRD p.9 Offline; p.5 "Protect pending uploads"; T05].
- **Layout:**
  1. `AppHeader`: back (prototype M13; build: previous), title "Offline mode", overflow → M26.
  2. `Panel.dark`: row wifi-off + b "No connection"; `.big` "2 originals saved"; p "The app will retry after reconnecting."
  3. `Panel` h2 "On this device", `ListItemRow`s:

| Mark | Title | Small | Pill | Prototype href |
|---|---|---|---|---|
| y battery | "Module 06" | "10:43 • 18 m from site" | y clock-3 "Queued" | M10 |
| y camera | "Site notes" | "11:00 • 15 m from site" | y clock-3 "Queued" | M05 |

  4. `AlertBox(y, clock-3, "Submission paused", "Do not uninstall the app or clear storage. Reconnect to finish the job.")`
  5. Bottom: `PrimaryButton` refresh-cw "Retry connection" (→ M13); `SecondaryButton` list-checks "Continue checklist" (→ M05).
- **Data shown** (local only; no API call needed):
  - `local_queue_item` + `local_capture` for the signed-in user, in states queued, uploading, failed and held, across all jobs; sorted by capture time ascending.
  - Title = slot or task label. Small = "{HH:mm capture time, site timezone} • {distance} m from site" ("No GPS" when the fix was null). With items from more than one job, the job number is inserted: "10:43 • SL-1048 • 18 m from site".
  - Mark icon by kind (field-app-1 M13 mapping).
  - Tone and pill: queued y clock-3 "Queued" • failed r alert-circle "Retry" • held y shield-alert "Held for review".
  - `.big` = "{n} original(s) saved", where n counts originals not yet acknowledged by the server.
  - Connectivity comes from the OS plus the last probe result.
- **Inputs:** none.
- **Actions:**
  - **Row tap** → that item's task screen: serial slot list (M10 layout) for serials; the checklist row or `EvidenceReviewScreen` view mode for photos (prototype hrefs M10 / M05).
  - **Retry connection:**
    1. `GET /api/v1/field/time` (5 s timeout; also re-anchors the server clock).
    2. Success → run the queue now (ignoring backoff) → M13 to show progress.
    3. Failure → snackbar "Still offline. Your files are safe on this device."; stay.
  - **Continue checklist** → the role checklist (M05 / M34 / M36) of the job last opened, or of the most recent queued item.
  - **Reconnection while open:**
    - the dark panel switches to cloud-upload "Back online" / `.big` "Uploading {n} originals";
    - the primary label becomes "Open sync centre" (→ M13);
    - the AlertBox is hidden.
- **States:**
  - **Queue empty and offline:** `.big` "Nothing waiting"; p "New captures are saved on this device until you reconnect."; list and AlertBox hidden.
  - **Opened while online:** replaced by M13.
  - **Low storage:** y AlertBox as M13.
  - **Revoked session or user:** items are locked and `AlertBox(n, lock, "Uploads are paused", "Contact your administrator to recover saved evidence.")` [BRD p.5].
- **Rules:**
  - Encrypt cached files; persist the queue through restarts; retry without changing capture time or location [BRD p.9].
  - Separate missing captures from files waiting to upload [BRD p.8].
  - Amber = queued; no false success before acknowledgement [BRD p.13].
  - T05: one original record remains.

### M32 — Activate account   (app: `ActivateAccountScreen`)
- **Sources:** `M32.html`; `M32_Activate_account.jpg`. Admin side: C25 invitation (company-admin-3: single-use link token + 6-digit code, 72 h). M01's "Reset password" and M24's "Security" also link to M32 in the prototype; field-app-1 builds those as separate screens. No UI-folder equivalent.
- **Purpose / users:** Invited people whose `membership.status = invited` and whose `login_access` includes mobile. They verify the invitation code and set their own password [BRD p.4 "Require activation… Never send a reusable password"].
- **Layout:**
  1. `AppHeader`: back → M01, title "Activate account", overflow → M26.
  2. `.big` "Verify your invitation"; subhead "Bayline Solar has invited you as an installer.", i.e. "{tenant trading name} has invited you as {a/an} {role names, lower case, joined with "and"}".
  3. `Panel` h2 "Your account", KeyValue rows: Name "Leo Chen"; Company "Bayline Solar"; Login "Mobile app".
  4. Field "Code from your email"; sample "4 7 2 0 3 9" (digits displayed spaced).
  5. Field "Set a password" (obscured).
  6. Field "Confirm password" (obscured).
  7. Bottom: `PrimaryButton` shield-check "Activate account" (→ M02); `LinkButton` "Back to sign in" (→ M01).
- **Modes:**
  - **Link mode:** the invitation app link `https://{app-link-host}/activate?token=…` opens this screen with the token. The panel is filled from the invitation.
  - **Manual mode:** opened from M01 without a token, e.g. after installing the app.
    - The panel is replaced by Field "Work email or mobile" (same rules as the M01 login field).
    - Subhead "Enter the details from your invitation."
    - The company and role are confirmed after activation in the toast "Account activated for {company}".
- **Data shown:**
  - `GET /api/v1/field/invitations/{token}` → `{firstName, lastName, tenantTradingName, roleLabels[], loginAccess, codeChannel, expiresAt, existingAccount}`.
  - Login: `mobile` → "Mobile app"; `web_and_mobile` → "Mobile app and web".
  - Code label: "Code from your email", or "Code from your text message" when the invitation went only by SMS.
  - The email and mobile are never returned.
- **Inputs:**

| Field | Type | Rules |
|---|---|---|
| Work email or mobile | text | Manual mode only. Required; email lower-cased or AU mobile → E.164. |
| Code | 6 digits | Required, numeric keyboard, `oneTimeCode` autofill, paste accepted. Error "Enter the 6-digit code from your invitation." |
| Set a password | obscured text | Required; 12–128 characters; must not contain the email name; checked server-side against breached-password lists. Show/hide eye (48 px). Errors: "Use at least 12 characters." / "This password has appeared in a data breach. Choose another." |
| Confirm password | obscured text | Must match: "Passwords don't match." |

- **Actions:**
  - **Activate account:**
    1. `POST /api/v1/field/invitations/activate {token? | login?, code, password, device{installationId, platform, model, osVersion, appVersion}}` → 201 `{accessToken, refreshToken, expiresIn, user, memberships[], firstRun:true}`.
    2. Tokens are stored in Keychain/Keystore → M02 (first run).
    3. Server:
       - verifies the code hash in constant time;
       - checks the invitation is `pending` and unexpired;
       - sets an argon2id password;
       - `user.status` → active; `membership.status` → active (`activated_at`); `invitation.status` → accepted;
       - registers the device and `device_session`;
       - audits `invitation.accepted`, `auth.account_activated`, `device.registered`;
       - notifies the inviter (C24 status becomes Active).
  - **Back to sign in** → M01.
- **States / errors:**
  - **Loading** (token lookup): skeleton panel.
  - 422 `INVALID_CODE {attemptsLeft}` → field error "That code is incorrect. {n} attempts left." Manual mode returns the generic "Check your details and code." to avoid account enumeration.
  - 423 `INVITATION_LOCKED` (5 failed attempts) or 410 `INVITATION_EXPIRED` / `REVOKED` → full-screen state:
    - `Mark(n, clock-4)`;
    - `.big` "This invitation can't be used";
    - subhead "Ask {company} to send a new invitation." (company named only in link mode);
    - button "Back to sign in".
  - 409 `ALREADY_ACTIVE` → `AlertBox(g, circle-check, "Your account is already active", "Sign in with your password.")` + `PrimaryButton` "Sign in" → M01.
  - 403 `NO_APP_ACCESS` (web-only invitation) → `AlertBox(r, alert-circle, "This invitation is for the web portal", "Sign in on a computer.")`.
  - `existingAccount = true` (already a Solara user in another company; field-app-1 Q2):
    - the two password fields become one "Your Solara password";
    - the button reads "Accept invitation";
    - same endpoint with `mode:"accept"`; no new password is set.
  - **Offline:** `AlertBox(y, wifi-off, "No connection", "Connect to the internet to activate your account.")`; button disabled.
  - **Rate limit:** 10 activation attempts per hour per IP and device.
- **Rules:**
  - Invite by verified email or mobile; activation is required; a reusable password is never sent [BRD p.4].
  - Device-aware session revocation [BRD p.14].
  - Enumeration-safe messages.

### M33 — Site contacts   (app: `SiteContactsScreen`)
- **Sources:** `M33.html`; `M33_Site_contacts.jpg`. Linked from M04 "Contact" and M26 "Job contacts". No UI-folder equivalent.
- **Purpose / users:** Assigned field users. Shows the approved customer contact and the job team for this job only [BRD p.8 "Opening a job reveals the address, directions, contacts, system, crew…"; p.13 "Open directions and calls only on user action"; p.4 data boundaries].
- **Layout:**
  1. `AppHeader`: back → M04, title "Site contacts", overflow → M26.
  2. `.big` "Linden Road solar" (`job.name`); subhead "SL-1048 • Brighton, VIC" (job number • suburb, state).
  3. `Panel` h2 "Customer": `ListItemRow` with mark b phone, b "Amelia Park", small "0491 570 006", `Pill(b, circle-dot, "Call")`. Prototype href M04.
  4. `Panel` h2 "Team", `ListItemRow`s (mark g, chevron-right):

| Icon | Name | Small | Prototype href (demo) |
|---|---|---|---|
| user | Nina Patel | "Company Admin" | M23 |
| wrench | Eli Walsh | "Technician" | M34 |
| pencil-ruler | Zoe Lin | "Designer" | M25 |
| zap | Jack Smith | "Electrician" | M36 |

  5. `AlertBox(b, info, "Use for this job only", "Contact details are available while you are assigned to the installation.")`
- **Data shown:**
  - `GET /api/v1/field/jobs/{jobId}/contacts` → `{job{jobNumber, name, suburb, state}, customer{name, phone{e164, display}?, callable}, companyContact{userId, name, roleLabel, phone?}?, team[{userId, name, initials, jobRole, roleLabel, assignmentSummary, dueAt, phone?}]}`. The same data is cached in the encrypted package when permitted.
  - Customer phone = `customer.mobile_e164`, else `phone`, displayed in AU format ("0491 570 006").
  - Team = active `job_team_member`s excluding the caller, preceded by the job's company contact (the designated reviewer or coordinator; their company role name, e.g. "Company Admin"). Order: company contact, technician(s), designer, electrician, other installers, then by name.
  - Icons: company contact `user` • installer `hard-hat` • technician `wrench` • designer `pencil-ruler` • electrician `zap`.
- **Inputs:** none.
- **Actions:**
  - **Customer row / Call pill** → OS dialer `tel:{E.164}`. The number is shown pre-filled; the app never auto-dials. No server call.
  - **Team row** → `TeamContactSheet` (new, v3 bottom sheet):
    - `Avatar`, name, role on this job, assignment summary + due ("PV and inverter scans • due 14:00");
    - buttons phone "Call" and message-square "Message" (`sms:`) only when the company setting `field.share_team_phone` is on; otherwise small "Contact through the office."

    The prototype hrefs to other people's screens (M23/M34/M25/M36) are demos. Another member's task or declaration screens are never opened [BRD p.4 control test "An assigned technician can open their own capture task only"].
- **States:**
  - **Loading:** skeleton.
  - **Offline:** package copy, or "Contacts need a connection" if never cached.
  - **No phone on record:** small "No phone number on record"; the Call pill is hidden.
  - **No `contacts.assigned_job.read`:** customer name only + small "Contact details aren't shared with your role."; team phones hidden.
  - **Assignment ended or job approved:** 404 → "You're no longer assigned to this job" + "Back to jobs". The local contact copy is purged.
- **Rules:**
  - Contacts are scoped to the active assignment.
  - Customers' data is kept to what the job needs [BRD p.4, p.14 Privacy].
  - Calls start only on user action [BRD p.13].

### M34 — Technician tasks   (app: `TechnicianTasksScreen` = checklist, technician view)
- **Sources:** `M34.html`; `M34_Technician_tasks.jpg`. Tasks PV-01, PV-04 and INV-01 (Task_matrix review screens include M34). Admin counterparts C11 and C12. No UI-folder equivalent.
- **Purpose / users:** Technicians, and any user whose assigned tasks are equipment captures. Shows only the caller's equipment rows with counts, the next unit to scan and time-sensitive alerts [BRD p.4 Technician; p.8 PV and inverter; p.13 "next task on a card"].
- **Layout:**
  1. `AppHeader`: back → M04, title "Technician tasks", overflow → M26.
  2. Row: `Avatar` "EW"; b "Eli Walsh"; small "Technician / SL-1048" (`{role label} / {job number}`).
  3. `PhotoPanel` (142 px): the job cover image (the latest accepted installed-array photo, else the job cover). No overlay.
  4. `Panel` h2 "Assigned equipment", `TaskRow`s:

| Row | Icon / tone | Pill | Prototype href | Build target |
|---|---|---|---|---|
| "Back panel label" | teal circle-check | `Pill(g, —, "1 / 1")` | M49 | PV-01: camera if missing, else review (view mode) |
| "Panel serials" | red alert-circle | `Pill(r, —, "21 / 22")` | M49 | PV slot list (`SerialSlotsScreen`, panel variant) |
| "Inverter label" | teal circle-check | `Pill(g, —, "1 / 1")` | M50 | M50 for that inverter line |
| "Inverter serial" | teal circle-check | `Pill(g, —, "1 / 1")` | M50 | M50 |

  5. `AlertBox(r, alert-triangle, "One panel remains", "Scan the remaining unit while its label is accessible.")`
  6. Bottom: `PrimaryButton` scan-barcode "Scan panel 22" (→ M49 at slot 22); `LinkButton` "Job details" (→ M04).
- **Data shown:**
  - `GET /api/v1/field/jobs/{jobId}/checklist` returns `view:"technician"`, `member{name, initials, roleLabel}`, `coverImageUrl`, `groups[{key, label, taskId, slotKind, equipmentLineId, done, required, synced, state, tone, timeSensitive, notRequiredReason, lockedReason, issueId?}]` and `nextAction{type: scan_slot|capture_slot|none, label, taskId, slotId, unitNo}`. Offline: package + local overlay.
  - Rows are the caller's tasks split by `task_slot.kind` per equipment line:
    - PV-01 label photo (one per distinct panel model) → "Back panel label";
    - PV-04 serial slots → "Panel serials";
    - INV-01 label photo slots → "Inverter label";
    - INV-01 serial slots → "Inverter serial".

    With more than one model, the model is appended: "Panel serials • AX-500".
  - **Row tone rules** (field-app-1 §0.4, plus time sensitivity):

| Condition | Row | Pill |
|---|---|---|
| complete and synced | teal circle-check | g "n / n" |
| complete, waiting to upload | ink clock-3 | y "n / n" |
| incomplete and `time_sensitive` (PV-01, PV-04: "check while accessible") | red alert-circle | r "a / n" |
| incomplete, not time-sensitive | ink circle-dot | b "a / n" |
| returned (open issue) | red alert-circle | r "a / n" → M15 |
| locked | muted lock | n "Locked" + reason |
| not required | muted | n "Not required" + reason (never "0 / 0") |

  - **AlertBox** derives from the first red row:
    - 1 remaining: "One {unit} remains" / "Scan the remaining unit while its label is accessible.";
    - n remaining: "{n} {units} remain" / "Scan the remaining units while their labels are accessible.";
    - all complete and synced: `AlertBox(g, circle-check, "All assigned equipment recorded", "Your records are synced and available to the reviewer.")`;
    - waiting uploads: `AlertBox(y, clock-3, "Waiting to upload", "{n} records will upload when you're connected.")`.
  - **Primary** = `nextAction`: "Scan panel {nn}" (scan-barcode) → M49 • "Capture {label}" (camera) → camera • nothing left → check "Return to job" → M04 (the "Job details" link is then hidden).
- **Inputs:** none.
- **Actions:** row taps as in the table; primary as above; pull to refresh.
- **States:**
  - **Loading:** skeleton.
  - **Offline:** small `Pill(n, wifi-off, "Offline")` next to the name; counts come from package + queue.
  - **No tasks:** `Panel` "No equipment tasks are assigned to you on this job."
  - **Field work submitted / job approved:** read-only rows; primary hidden.
  - **Package outdated:** y AlertBox "This job was updated. Download the latest version before capturing more evidence." + "Download" (as M05).
- **Rules:**
  - Technicians view assigned jobs and add permitted photos and scans; they cannot sign as the installer [BRD p.4].
  - Quantity rule: 22 panels → 22 slots; a 0/0 row never looks like success [BRD p.6].
  - Count distinct accepted units against each model and quantity [BRD p.8].
  - PV-01 "Check while accessible or flag original for review". T06.

### M35 — Correction submitted   (app: `CorrectionSubmittedScreen`)
- **Sources:** `M35.html`; `M35_Correction_submitted.jpg`. Previous: M16 (field-app-1). Reviewer side: C44 "Attempt history", C18 "Resubmitted". No UI-folder equivalent.
- **Purpose / users:** The assignee of a returned task. A receipt for the task-level resubmission: attempt number, server receipt time, reviewer and decision. Confirms that the original attempt stays in history [BRD p.9 Resubmit; p.2 "Keep the original attempt"; REV-01].
- **Layout:**
  1. `AppHeader`: back → M03 (as designed; pops to Today), title "Correction submitted", overflow → M26.
  2. `Mark` (pale) circle-check.
  3. `.big` "Sent for review"; subhead "Module 06 has been added to SL-1048."
  4. `Panel` h2 "Submission receipt":
     - row b "Battery serials" / b "6 / 6", then `ProgressBar` 100 %;
     - KeyValue rows: Attempt "02"; Uploaded at "12:18 AEDT"; Assigned reviewer "Nina Patel"; Decision "Pending".
  5. `AlertBox(g, circle-check, "Original attempt retained", "Your earlier submission and the reviewer’s note remain in the history.")`
  6. Bottom: `PrimaryButton` list-checks "Check job readiness" (→ M51); `LinkButton` history "View correction history" (→ M15).
- **Data shown:**
  - The 201 body of `POST /api/v1/field/issues/{issueId}/resubmissions` (field-app-1), extended: `{attemptNo, attemptLabel, issueStatus, taskStatus, reviewer{name}, submittedAt, serverReceivedAt, task{label, received, required}, targetLabel, changeKind}`.
  - Re-opened later via `GET /api/v1/field/issues/{issueId}` → `latestResubmission{…}, decision`.
  - Subhead by `changeKind`:

| `changeKind` | Subhead |
|---|---|
| `serial_added` | "{target} has been added to {job}." |
| `evidence_replaced` | "{target} has been resubmitted on {job}." |
| `document_added` | "{file name} has been added to {job}." |

  - Progress = received / required (percent floor).
  - Uploaded at = the attempt's `server_received_at` (HH:mm + zone).
  - Assigned reviewer = the issue's `requested_by` (or `job.reviewer_user_id`).
  - Decision: `pending_review` "Pending" • `accepted` "Accepted" • `returned` "Returned".
- **Inputs:** none.
- **Actions:**
  - **Check job readiness** → M51 (read-only for users who are not the field lead).
  - **View correction history** → M15 in its "Resubmitted" state (y pill), which offers the `TaskHistorySheet` (attempt 1 r "5 / 6" returned by Nina Patel; attempt 2 g "6 / 6").
  - **Back** → M03.
- **States:**
  - **Decision updates** (push `correction_returned` or `hold_updated`, or on refresh):
    - accepted → `.big` "Correction accepted" and `AlertBox(g, circle-check, "Accepted by {name}", "{task} is complete.")`;
    - returned again → `AlertBox(r, alert-circle, "Returned again", "{reason}")` + primary "Open correction" → M15.
  - **Response lost** (timeout): retry with the same `clientResubmissionId`. The server replays the stored response (idempotent).
  - There is no offline variant: M16 requires a connection (field-app-1).
- **Rules:**
  - Record a new attempt and return it to the reviewer; only the returned task goes back; accepted unrelated work is retained; dependent signatures are reopened if their content changed [BRD p.9].
  - Keep the original attempt [BRD p.2]. T07.

### M36 — Electrical checks   (app: `ElectricalChecksScreen` = checklist, electrician view)
- **Sources:** `M36.html`; `M36_Electrical_checks.jpg`. Tasks ARR-03, ARR-04, DOC-01 and SIG-03. Admin counterparts C17 and C34. Related UI-folder admin view: `03-Job-Workflow/08-Documents.jpg` (company-admin-2).
- **Purpose / users:** The electrician assigned to the job (`jobs.assigned.read`; `documents.upload`; `declaration.electrician.sign_self`). Shows the electrical records, the external COES handoff and the way into the electrical declaration [BRD p.4 Designer / electrician; p.10 Documents; p.17 [3]].
- **Layout:**
  1. `AppHeader`: back (prototype M17; build: previous), title "Electrical checks", overflow → M26.
  2. Row: `Avatar` "JS"; b "Jack Smith"; small "Electrician / SL-1048".
  3. `PhotoPanel` (154 px): the latest ARR-03 switchboard or inverter-wall preview, else the job cover.
  4. `Panel` h2 "Electrical records", `TaskRow`s:

| Row | Icon | Pill | Prototype href | Build target |
|---|---|---|---|---|
| "Switchboard" | teal circle-check | `Pill(g, —, "Complete")` | M05 | camera if mine and missing; else review view mode |
| "Meter box" | ink clock-4 | `Pill(n, —, "Not required")` + small reason (addition) | M05 | reason sheet |
| "External COES" | ink clock-4 | `Pill(y, —, "Pending")` | M52 | M52, or `DocumentStatusSheet` once uploaded |

  5. `AlertBox(y, clock-3, "External certification", "Upload the issued record when available. This app cannot authorise connection or issue a certificate.")`
  6. Bottom: `PrimaryButton` file-up "Add certificate" (→ M52); `SecondaryButton` signature "Electrical declaration" (→ M53).
- **Data shown:**
  - `GET /api/v1/field/jobs/{jobId}/checklist` with `view:"electrician"` → `member`, `coverImageUrl`, `groups[]` (ARR-03, ARR-04 and any other tasks assigned to the electrician), `documents.coes{required, notRequiredReason, latest{documentId, fileName, versionLabel, uploadedAt, scanStatus, reviewStatus, returnReason}}`, `signature{requestId, status}`.
  - **Capture rows** (word pills): complete and synced g "Complete" • queued y "Queued" • missing r "Missing" (red row) or b "In progress" • not required n "Not required" with the small `not_required_reason` (e.g. "Meter shares the switchboard enclosure") • locked n "Locked" + reason.
  - **COES row:** §0.4 COES dictionary.
  - **AlertBox:**

| COES state | AlertBox |
|---|---|
| required, not yet reviewed | as designed |
| reviewed | `AlertBox(g, circle-check, "Certificate reviewed", "The office accepted {file name} ({version}).")` |
| returned | `AlertBox(r, alert-circle, "Certificate returned", "{reason}. Upload a corrected file.")` |
| not required | hidden |

  - **Buttons:**
    - primary "Add certificate" (nothing uploaded) / "Upload new version" (returned) / hidden (not required, or in review / reviewed);
    - secondary "Electrical declaration" → M53; "View electrical declaration" once signed.
- **Inputs:** none.
- **Actions:**
  - Rows as in the table.
  - `DocumentStatusSheet` (new, v3 sheet): file name, version, uploaded time, uploader, review status pill and `LinkButton` file-text "Open" → `GET /api/v1/field/documents/{documentId}/download-url` → in-app PDF/image viewer (no share or export).
  - "Add certificate" → M52 with group `coes` and task DOC-01.
  - "Electrical declaration" → M53.
- **States:**
  - **Loading:** skeleton.
  - **Offline:** cached rows; "Add certificate" works (queued upload); the declaration needs a connection.
  - **Credential not valid on the installation date:** the secondary is disabled with small r "Your electrical licence can't be verified for this job date."
  - **Not assigned:** 404 state.
- **Rules:**
  - Group the external COES (labelled CES in the reference) with type, issuer reference, upload date, uploader, scan result, version, default and review status; issue no statutory certificate [BRD p.10].
  - "Never use the app as authority to connect equipment" [BRD p.17 [3]].
  - File upload is reserved for documents [BRD p.8].
  - A not-required row shows its reason [BRD p.6].
  - DOC-01 is conditional; SIG-03 prerequisite "Applicable work checked".

### M37 — Request signature   (app: `RequestSignatureScreen`; sends the web link `/sign/:token`)
- **Sources:** `M37.html`; `M37_Request_signature.jpg`. Web counterpart C43 "Send a signing link"; status card on C16. Related UI-folder admin view: `03-Job-Workflow/07-Signatures.jpg` (Customer card "Request signature").
- **Purpose / users:** The field lead or installer with `customer_signing.send_link`. Sends the customer a single-use link by email and/or SMS once professional signatures are complete [BRD p.10 Signing channels; SIG-04; p.13 Customer link].
- **Layout:**
  1. `AppHeader`: back → M17, title "Request signature", overflow → M26.
  2. `.big` "Invite Amelia Park" ("Invite {customer name}"); subhead "SL-1048 / Declaration v2".
  3. Field "Delivery channel": select; sample "Email and SMS".
  4. Field "Email": "amelia@example.test" (read-only value from the customer record).
  5. Field "Mobile": "0491 570 006" (read-only).
  6. Field "Expires after": select; sample "24 hours".
  7. `AlertBox(b, info, "One-time access", "Sending a new link revokes the previous link. The customer sees only their installation and declaration.")`
  8. Bottom:
     - `PrimaryButton` send "Send secure link" (→ M17);
     - `LinkButton` "Preview expired link" (prototype href M54). This link is a prototype demo and is **not built**.
- **Data shown:**
  - `GET /api/v1/field/jobs/{jobId}/customer-signing/link-options` → `{signatureRequestId, customer{name, email?, mobile{e164, display}?}, declarationVersion, unlocked, lockReason?, channels[{value, label, available, unavailableReason?}], ttlOptionsHours[24,48,72,168], defaultTtlHours, activeLink?{channel, sentAt, expiresAt}}`.
  - When the caller lacks `contacts.assigned_job.read`, contacts are shown masked ("a•••@example.test", "0491 ••• 006").
- **Inputs:**

| Field | Type | Rules |
|---|---|---|
| Delivery channel | select, required | Options:<br>• "Email and SMS" (`email_and_sms`; needs both contacts);<br>• "Email" (`email`);<br>• "SMS" (`sms`).<br>An option without its contact is disabled with the reason "No mobile on record" or "No email on record". Default: Email and SMS when both exist, else the available one. |
| Email / Mobile | read-only display | Shown for the selected channel(s). Missing → small r "No email on record. Ask the office to update the customer." The field app never edits recipient contacts. |
| Expires after | select, required | "24 hours", "48 hours", "72 hours", "7 days" (from platform settings). Default 24 hours (`signing.link_ttl_hours`). The server caps at the platform maximum. |

- **Actions:**
  - **Send secure link:**
    1. If a link is active, confirm first with a dialog: "Send a new link? The link sent at {HH:mm} will stop working." [Send new link] [Cancel].
    2. `POST /api/v1/field/jobs/{jobId}/customer-signing/links {clientRequestId, signatureRequestId, channel, ttlHours}` → 201 `{sentToMasked{email?, mobile?}, sentAt, expiresAt, status:"link_sent"}`.
    3. Back to M17, where the customer row shows `Pill(b, send, "Link sent")` and "Amelia Park • expires 18 Dec • 13:40". Toast "Secure link sent to a•••@example.test and 0491 ••• 006."
    4. Server side:
       - revokes earlier active customer tokens (`revoked_reason = resend`);
       - creates a `signing_token` (256-bit, hash only, mode remote, `verification_required = true`);
       - queues the email and SMS through the outbox;
       - `signature_request.status = link_sent`;
       - audit `signing.link_sent` + `signing.token_revoked`;
       - C16 shows "Awaiting customer" with the expiry.
  - **Outbound message** (templates owned by S17; variables only, no address or equipment details):
    - Email subject: "Review and sign your installation record — {jobNumber}".
    - Email body, per the C43 preview:
      - eyebrow {tenant trading name};
      - h2 "Your installation is ready to review";
      - p "Hello {first name}, please review the installation summary and the declaration for {jobNumber}. Contact your installer if any details are incorrect.";
      - button "Review and sign" → `https://{signing-host}/sign/{token}`;
      - small "This link expires on {d MMMM yyyy} at {HH:mm zone}. You will verify your identity before signing."
    - SMS: "{Tenant}: review and sign your installation record {jobNumber}: {link} Expires {d MMM HH:mm}."
- **States / errors:**
  - **Loading:** skeleton fields.
  - 409 `CUSTOMER_LOCKED {waitingFor[]}` → `AlertBox(n, lock, "Customer signing locked", "Waiting for: Designer, Electrician.")`; send disabled.
  - 409 `DOCUMENT_CHANGED` → `AlertBox(r, alert-circle, "Declaration updated", "Version v3 needs new professional signatures first.")`.
  - 422 `CONTACT_MISSING` → inline field error.
  - 429 → "Too many links sent. Try again in {n} minutes." (proposed: 5 per hour per request).
  - 503 provider outage → `AlertBox(r, alert-circle, "We couldn't send the link", "Try again.")` + reference. The new token is revoked and the old one is kept.
  - **Offline:** button disabled, label "Connect to send a secure link".
- **Rules:**
  - Email and SMS links with a browser fallback.
  - Check signer, token expiry, job and role; log consent version, time and document hash; invalidate previous tokens on resend, use or material change [BRD p.10].
  - Professionals sign first unless an approved exception is documented [BRD p.10]. T08.

### M38 — Installer signature cleared   (app: `DeclarationSignScreen`, cleared state)
- **Sources:** `M38.html`; `M38_Installer_signature_cleared.jpg`. Reached by "Clear" on M18; the same state serves M44 and M53, which share the widget. No UI-folder equivalent.
- **Purpose / users:** The signing professional after clearing the drawing. Confirms that the drawing was discarded and requires a fresh signature after reviewing the declaration again [BRD p.10; p.13 "sign, clear"].
- **Layout:**
  1. `BrandHeader`: logo "Solara"; right `Pill(g, smartphone, "Field app")`. No back icon; system back = "Return to declaration".
  2. `.big` "Sign again"; subhead "SL-1048 / Declaration v2" (`{job number} / Declaration v{n}`).
  3. p "You have cleared the signature. Review the declaration before signing again."
  4. `SignaturePad`, empty, with centred small "Sign here". Display-only: tapping it acts as "Return to declaration".
  5. `AlertBox(y, clock-3, "A signature is required", "The previous drawing has been removed from this draft.")`
  6. Bottom: `PrimaryButton` signature "Return to declaration" (→ M18, or M44 / M53 for those roles).
- **Data shown:** job number and declaration version from the open signature request held by the parent screen. No API call.
- **Inputs:** none.
- **Actions:**
  - "Clear" on the declaration wipes the in-memory strokes; drafts are never written to disk → this state.
  - "Return to declaration" → the declaration scrolled to the top, with:
    - an empty pad;
    - the consent checkbox reset to unticked;
    - "Confirm signature" disabled.
  - No server call and no audit; nothing was signed.
- **States:** if the request was invalidated or signed elsewhere meanwhile (push), the declaration shows its invalidated or already-signed state on return (field-app-1 M18).
- **Rules:**
  - Consent version, time and document hash are logged only at confirmation [BRD p.10].
  - Re-signing after a material change creates a new version (T08).

### M39 — Request a change   (app: `CustomerChangeRequestScreen` in Customer mode • web: `/sign/:token?step=change`)
- **Sources:** `M39.html`; `M39_Request_a_change.jpg`. Reached by M19 "Details are incorrect". Company side: C16 "Change requested", C18 `signature_declined`. No UI-folder equivalent.
- **Purpose / users:** The customer (in person on the installer's device, or on the web link). Declines to sign because details are wrong; no signature is recorded [BRD p.13 "decline"; SIG-04 "Handle decline or correction privately"].
- **Layout:**
  1. `BrandHeader`: logo; `Pill(g, lock-keyhole, "Secure link")`.
  2. `.big` "Tell us what looks wrong"; subhead "No signature will be recorded."
  3. Field "Reason": select; sample "Equipment details".
  4. Field "Comment": multiline; sample "Please check the battery capacity."
  5. `AlertBox(b, info, "Your installer will review", "You will need a new signing request if your installation record changes.")`
  6. Bottom: `PrimaryButton` send "Send and close" (→ M41); `LinkButton` "Back to summary" (→ M19).
- **Data shown:** none beyond the M19 payload held in memory.
- **Inputs:**

| Field | Type | Rules |
|---|---|---|
| Reason | select, required | "Name or contact details" (`customer_details`) • "Address" (`address`) • "Equipment details" (`equipment_details`) • "Installation date" (`installation_date`) • "Declaration wording" (`declaration_wording`) • "Other" (`other`) |
| Comment | multiline | Optional; max 500 characters (API limit). Required (min 5) when the reason is Other: "Tell us what needs to change." |

  Web: native `<select>` and `<textarea>` with associated labels.
- **Actions:**
  - **Send and close:**
    1. `POST /api/v1/signing/{token}/decline {reasonCode, comment}` → 204 → M41, variant "change requested".
    2. Server side:
       - `signature_request.status = declined` (+ `decline_reason_code`, `decline_comment`, `declined_at`);
       - token consumed (`revoked_reason = used`);
       - creates an `issue` (type `declaration_issue`, `raised_via = customer`), shown in the review queue as r "Change requested";
       - notifies the company reviewer and the lead installer (`customer_declined`);
       - audit `signature.declined` (actor customer).
  - **Back to summary** → M19 (web: browser Back works too).
- **States:**
  - Submitting: spinner; inputs locked.
  - 410 → M54.
  - Network error → `AlertBox(r, alert-circle, "Your request wasn't sent", "Check your connection and try again.")`; input kept.
  - Idle timeout (5 min app / 15 min web) → M41.
- **Rules:**
  - The customer sees no internal job navigation, team records, billing or unrelated documents [BRD p.4].
  - Tokens are invalidated on use [BRD p.10].
  - Focused view with decline and confirmation [BRD p.13]. T08.

### M40 — Customer signature cleared   (app: `CustomerSignatureScreen`, cleared state • web: `/sign/:token?step=sign`, cleared)
- **Sources:** `M40.html`; `M40_Customer_signature_cleared.jpg`. Reached by "Clear" on M20. No UI-folder equivalent.
- **Purpose / users:** The customer after clearing their drawing [BRD p.13 "sign, clear"].
- **Layout:** as M38, with these differences:
  - header pill is `Pill(g, lock-keyhole, "Secure link")`;
  - `.big` "Sign again"; subhead "SL-1048 / Declaration v2";
  - p "You have cleared the signature. Review the declaration before signing again.";
  - empty pad "Sign here";
  - `AlertBox(y, clock-3, "A signature is required", "The previous drawing has been removed from this draft.")`;
  - `PrimaryButton` signature "Return to declaration" (→ M20).
- **Data shown:** job number and declaration version from the M19 payload in memory.
- **Inputs / Actions:**
  - "Return to declaration" → M20 with an empty pad, consent unticked and "Confirm and finish" disabled.
  - Web: the pad is cleared in the canvas and no stroke data is kept.
  - No API call.
- **States:** idle timeout → M41. Token expiry is detected at the next submit (410 → M54).
- **Rules:** as M38; drafts are not records [BRD p.10].

### M41 — Session closed   (app: `CustomerSessionClosedScreen` • web: `/sign/closed`)
- **Sources:** `M41.html`; `M41_Session_closed.jpg`. Reached by M21 "Close session", M39 "Send and close", M54 "Request a new link" and idle timeouts. No UI-folder equivalent.
- **Purpose / users:** The customer. A private exit that shows no job data and no navigation [BRD p.13].
- **Layout:**
  1. `BrandHeader` with `Pill(g, lock-keyhole, "Secure link")`.
  2. `Mark` (pale) lock-keyhole.
  3. `.big` "Session closed"; subhead "Your information is no longer displayed."
  4. p "You may close this page. If you are using the installer’s device, return it to them."
  5. No buttons in the design.
- **Variants (additions, v3 AlertBox under the p):**

| Arrived from | AlertBox |
|---|---|
| M39 | `AlertBox(g, circle-check, "Request sent", "Your installer will review the details and send a new link if needed.")` |
| M54 | `AlertBox(g, circle-check, "Request sent", "If this link was issued to you, your installer has been asked to send a new one.")` |

  In-app handover only: `LinkButton` "Return to app" at the bottom (field-app-1 addition) → device biometrics or app password (`local_auth`) → M17 refreshed. Failed authentication stays here.
- **Data shown:** none.
- **Actions:**
  - On entry: `POST /api/v1/signing/{token}/close` (idempotent; skipped if already closed by M21 or by the decline). The web clears the session cookie; in handover the session ends.
  - In-memory data is cleared. Web: `history.replaceState` → `/sign/closed`. Audit `signing.session_closed`.
- **States:** offline close → closed locally; the server session expires by TTL.
- **Rules:** a private customer exit without job navigation [BRD p.13]; separate restricted session [BRD p.14].

### M42 — Upcoming visits   (app: `AssignedJobsScreen`, tab Upcoming)
- **Sources:** `M42.html`; `M42_Upcoming_visits.jpg`. Sibling tabs M22 (field-app-1) and M43. No UI-folder equivalent.
- **Purpose / users:** All field users. Lists booked future visits and prepares their job packages for offline use before travel [BRD p.8 "Download the current job version for offline use before travel"].
- **Layout:**
  1. `AppHeader`: back → Today tab (M22), title "Upcoming visits", overflow → M26.
  2. `Tabs`: "Today" (→ M22), "Upcoming" (active), "Completed" (→ M43). M22 shows "Today 2"; the build uses the same label on all three tabs ("Today {n}", count omitted when 0). The design omits the count here.
  3. One `Panel` per day:
     - h2 "Friday 18 December" (`EEEE d MMMM`):
       - mark b home, b "SL-1052 • Preston", small "08:30 • PV and battery", `Pill(b, circle-dot, "Booked")`;
       - mark b home, b "SL-1053 • Richmond", small "14:00 • Site check", `Pill(b, circle-dot, "Booked")`.
     - h2 "Saturday 19 December": mark b home, b "SL-1055 • Kew", small "09:00 • Solar PV", `Pill(b, circle-dot, "Booked")`.
     - All rows have prototype href M22.
  4. Bottom: `PrimaryButton` download "Prepare offline jobs" (prototype href M13).
  5. `FootNav` with Jobs active.
- **Data shown:**
  - `GET /api/v1/field/jobs?scope=upcoming&cursor=` (field-app-1). Each item: `{jobId, jobNumber, suburb, visit{scheduledStart, label, status}, jobTypeLabel, packageVersion}`.
  - Horizon: from tomorrow 00:00 in the site timezone, for `field.upcoming_days` (proposed 14). Assigned jobs only; sorted by start.
  - Title `{jobNumber} • {suburb}`. Small `{HH:mm} • {visit.label ?? jobTypeLabel}`; visit labels such as "Site check" are data (field-app-1 Q20).
  - When the package is stored locally at the current version, small gains " • Saved offline" (addition).
- **Inputs:** none.
- **Actions:**
  - **Row** → M04 for that job (prototype M22 is a demo). Details load online or from the package.
  - **Prepare offline jobs:**
    - Downloads `GET /api/v1/field/jobs/{jobId}/package` (`If-None-Match` = version) for every listed visit in the next 7 days, up to `field.prepare_offline_max_jobs` (proposed 10), two at a time.
    - Opens `PrepareOfflineSheet` (new, v3 sheet): one row per job with b loader "Downloading", then g circle-check "Ready" or r alert-circle "Failed" + "Retry"; `PrimaryButton` "Done".
    - Finishes with toast "{n} jobs ready offline". Audit `package.downloaded`.
    - The prototype href M13 is a demo; the Sync centre shows uploads only.
  - **Pull to refresh.**
- **States:**
  - **Empty:** `Panel` "No upcoming visits" / "New assignments appear here."
  - **Loading:** skeleton.
  - **Offline:** cached list with chip "Offline • updated {HH:mm}"; "Prepare offline jobs" disabled with label "Connect to download jobs".
  - **Low storage** (< 500 MB): y AlertBox in the sheet.
  - **Error:** r AlertBox + "Retry".
- **Rules:** assigned work only [BRD p.4]; offline job versions before travel [BRD p.8]; large controls [BRD p.13].

### M43 — Completed visits   (app: `AssignedJobsScreen`, tab Completed)
- **Sources:** `M43.html`; `M43_Completed_visits.jpg`. Linked from M23 "SL-1044 approved". No UI-folder equivalent.
- **Purpose / users:** All field users. A read-only list of their recently completed jobs. Records are locked; amendments go through the office [BRD p.10 "An authorised material edit reopens checks"].
- **Layout:**
  1. `AppHeader`: back → Today tab (M22), title "Completed visits", overflow → M26.
  2. `Tabs`: Today / Upcoming / Completed (active).
  3. `Panel` h2 "This week":

| Mark | Title | Small | Pill |
|---|---|---|---|
| g circle-check | "SL-1044 • Brighton" | "15 Dec • PV" | g circle-check "Exported" |
| g circle-check | "SL-1037 • Fitzroy" | "14 Dec • PV" | g circle-check "Approved" |
| g circle-check | "SL-1032 • St Kilda" | "14 Dec • PVB" | g circle-check "Approved" |

     All rows have prototype href M43 (self, demo).
  4. `AlertBox(b, info, "Locked records", "Contact the office to request an amendment to a completed job.")`
  5. `FootNav` with Jobs active.
- **Data shown:**
  - `GET /api/v1/field/jobs?scope=completed&cursor=` returns jobs where:
    - the caller's field work is done (field submission made, or all of the caller's tasks complete);
    - `status` ∈ (checks, approved, exported, on_hold);
    - no open issue is assigned to the caller (those jobs stay in Today);
    - the job is within `field.completed_days` (proposed 30).
  - Groups: "This week" and "Last week" (Monday-based weeks, company timezone), then month headings ("November 2026").
  - Small: `{installation date d MMM} • {job type label}`. The canonical label is "PV + battery"; the sample "PVB" is a design variant (field-app-1 Q20).
  - Pill and mark follow the §0.4 completed-job dictionary.
  - No customer names (data minimisation).
- **Inputs:** none.
- **Actions:**
  - **Row** → `CompletedJobScreen` (new; M04 layout, read-only):
    - `AlertBox(n, lock, "Locked record", "Contact the office to request an amendment.")`;
    - job name, address `line`, type, capacity, installation date;
    - checklist counts (read-only rows);
    - no capture, sign, contacts or directions.
    - Data: `GET /api/v1/field/jobs/{jobId}` with `readOnly:true`; online only.
  - **Pull to refresh.**
- **States:**
  - **Empty:** "No completed visits yet".
  - **Loading:** skeleton.
  - **Offline:** cached rows; a row tap shows "Connect to view completed jobs".
- **Rules:**
  - Completed records are locked in the field; material edits happen in the office and reopen checks [BRD p.10].
  - Local job packages and contacts are purged after approval (field-app-1 §0.6) [BRD p.9 "Purge local copies after confirmed retention conditions"].

### M44 — Designer sign-off   (app: `DeclarationSignScreen`, designer variant)
- **Sources:** `M44.html`; `M44_Designer_sign_off.jpg`. Reached from M25 "Open designer declaration" (field-app-1). Task SIG-02. Admin C16. Related UI-folder admin card "Designer — Request signature" (`03-Job-Workflow/07-Signatures.jpg`).
- **Purpose / users:** The designer assigned to the job (`declaration.designer.sign_self`, with a designer credential valid on the installation date). Signs their own role and version only [BRD p.4 "Only their own role and version"; p.10; SIG-02].
- **Layout:**
  1. `AppHeader`: back (prototype M17; build: previous, normally M25), title "Designer sign-off", overflow → M26.
  2. `.big` "Zoe Lin"; subhead "Designer / SL-1048 / v2".
  3. `Panel` h2 "Declaration":
     - p "I have reviewed the design and equipment configuration against the current installation record.";
     - small "Sample text for review." This is prototype-only. Production shows "Wording {code} v{n} • approved {d MMM yyyy}".
  4. Consent row square-check "I consent to sign electronically." The design shows it ticked; it is **unticked by default**.
  5. Build addition (same widget as M18): row b "Sign below" + `LinkButton` "Clear" (→ M38 state). The M44 design omits it.
  6. `SignaturePad`, showing the sample drawing in the mock.
  7. small "17 December 2026 • 13:18 AEDT": live clock, frozen at confirm. The format is as designed (F2-Q14).
  8. Bottom: `PrimaryButton` signature "Confirm signature" (→ M17); `LinkButton` "Request a correction" (→ M30, mode `declaration_issue`).
- **Data shown:**
  - `GET /api/v1/field/signature-requests/{requestId}` (field-app-1) → `{role:"designer", signer{name}, jobNumber, declarationVersion, declarationText, wordingVersion, consentText, consentTextVersion, documentHash, status, credential{number, validTo, status}, canSign, blockedReason?}`.
  - Declaration and consent wording are platform-owned, versioned templates per role (field-app-1 Q13).
- **Inputs:**
  - Consent: required.
  - Signature: required, with the field-app-1 M18 minimum-ink rule (≥ 2 strokes or path ≥ 150 px; bounding box ≥ 40 × 20 px). Error "Add your signature in the box."
  - "Confirm signature" is disabled until both are valid.
- **Actions:**
  - **Confirm signature:**
    1. `POST /api/v1/field/signature-requests/{requestId}/signatures {clientSignatureId, consent:true, consentTextVersion, documentHash, strokes, imagePng, signedAtDevice, deviceId}` → 201 → M17, where the row shows g "Signed" "Zoe Lin • 13:18".
    2. Audit `signature.signed`.
    3. When this completes the professional set, the server unlocks customer signing and notifies the lead installer: "Customer signing unlocked — SL-1048" (`customer_signing_unlocked`).
  - **Clear** → M38 state.
  - **Request a correction** → M30 `declaration_issue` (designer reasons). The request stays pending.
- **States:**
  - **Loading.**
  - **Offline:** Confirm disabled, label "Connect to sign" (field-app-1 Q6).
  - **Already signed:** view mode with the stored image, `Pill(g, circle-check, "Signed")` and the signed time; no buttons.
  - **Invalidated:** `AlertBox(r, alert-circle, "Re-sign required", "Declaration updated to v{n}.")`.
  - **Not eligible:** `canSign = false` → read-only + `AlertBox(r, alert-circle, …, blockedReason)`. Examples: "Your design accreditation can't be verified for this job date."; "Waiting for the design document for revision v2." (field-app-1 Q15).
  - 409 `DOCUMENT_CHANGED` → reload with an r message (as M18).
- **Rules:**
  - Designers review the relevant design details and sign only their own role and version; field and document access is restricted [BRD p.4].
  - Log consent version, time and document hash [BRD p.10].
  - SIG-02 "Request correction or reissue". T08.

### M45 — Start evidence   (app: `EvidenceReviewScreen`, ARR-01 variant)
- **Sources:** `M45.html`; `M45_Start_evidence.jpg`. Opened from the M27 shutter. Same widget as M08 (field-app-1). Task ARR-01. Admin viewer C14/C39 pattern. No UI-folder equivalent.
- **Purpose / users:** The installer who just took the start selfie. Confirms the image, GPS and time together before accepting [BRD p.13; p.9 Distance]. The same screen in view mode shows a saved start selfie.
- **Layout:**
  1. `AppHeader`: back (prototype M27; asks "Discard this photo?" [Discard] [Keep]), title "Start evidence", overflow → M26.
  2. `PhotoPanel` (220 px): the captured original (front-camera selfie, saved unmirrored); overlay `Pill(g, camera, "Original")`.
  3. Row: h2 "Capture details" + `Pill(g, circle-check, "Inside 50 m")` (radius from policy).
  4. `MapPanel` (138 px):
     - green site pin;
     - dashed radius circle;
     - blue capture dot with accuracy halo;
     - dashed connector;
     - overlay toggle "Map / Satellite".
  5. `Panel` KeyValue rows: Distance from site "18 m"; GPS accuracy "±6 m"; Time "17 Dec • 08:37 AEDT"; Location "−37.90923, 144.99252".
  6. Bottom:
     - 2-column grid: `SecondaryButton` rotate-ccw "Retake" (→ M27) and `PrimaryButton` check "Use photo" (prototype M07);
     - small "Retake only during the current installation stage."
- **Data shown:**
  - From the frozen `local_capture`, not live: `distanceMDevice` (whole metres), `fix.accuracyM` (± rounded up), `deviceCapturedAt` in the site timezone (`d MMM • HH:mm zone`), lat/lng to 5 dp with U+2212 minus.
  - Pill and AlertBox variants (OUT_OF_RADIUS, LOW_ACCURACY, NO_FIX, clock drift, blur): exactly as field-app-1 M08.
  - Optional advisory face hint: `AlertBox(y, scan-face, "We couldn't detect a face", "Make sure you're in the photo.")`. On-device only; field-app-1 Q16.
  - **View mode** (from the checklist): `GET /api/v1/field/assets/{assetId}`; status pill y "Queued" / b "Uploading n%" / g "Synced" / g "Accepted" / r "Returned"; extra KeyValue "Uploaded {HH:mm zone}".
- **Inputs:** none.
- **Actions:**
  - **Use photo:**
    1. `local_capture` → `queued`; linked to the task's open attempt.
    2. Background uploads (field-app-1 M08 sequence: attempts → uploads → complete → assets).
    3. Navigation: next capturable task in the same stage for this user. For ARR-01 that is ARR-02 property photo → M07 (prototype target); otherwise back to the checklist. The checklist row stays amber until the server acknowledges.
  - **Retake:**
    1. Securely deletes the draft; queues the metadata-only `capture.discarded` event (field-app-1 Q7).
    2. → M27.
    3. Disabled with the reason "The start stage has passed" when the stage is closed.
  - **View mode:** "Retake" only while the stage is current. It creates a superseding asset and keeps the previous one. The secondary button becomes "Done".
- **States:** offline map → schematic markers + caption "Map unavailable offline"; corrupt file → r "This file can't be opened. Retake if you're still at this stage."
- **Rules:**
  - ARR-01: "Each required installer; in-app selfie with property identifier; retake at actual start only. Otherwise hold for review".
  - Display distance, accuracy and local time; map both markers [BRD p.9].
  - Keep the original attempt [BRD p.2]. T05.

### M46 — Mid-stage evidence   (app: `EvidenceReviewScreen`, MID-01 variant)
- **Sources:** `M46.html`; `M46_Mid_stage_evidence.jpg`. Opened from the M28 shutter. Task MID-01. No UI-folder equivalent.
- **Purpose / users:** The installer confirming the mid-stage selfie with the rails or racking visible at the actual stage [BRD p.8 Mid-installation].
- **Layout:** as M45, with these values:
  - title "Mid-stage evidence"; back → M28;
  - photo: the mid-stage selfie (crew image, rails behind);
  - Time "17 Dec • 09:38 AEDT"; Distance "18 m"; GPS accuracy "±6 m"; Location "−37.90923, 144.99252"; pill "Inside 50 m";
  - buttons "Retake" (→ M28) and "Use photo" (prototype M34);
  - small "Retake only during the current installation stage."
- **Data shown / Inputs:** as M45.
- **Actions:**
  - **Use photo** → queue as M45, then:
    - the next capturable task for this user (any stage now unlocked, e.g. panel serials);
    - otherwise the role checklist.

    The prototype target M34 is a demo of that hand-off.
  - **Retake** → M28 (discard event).
- **States:** as M45. Retake is disabled once the stage closes (field-app-1 Q8: the first accepted capture of a later stage, field submission, or an office "stage passed" mark).
- **Rules:**
  - MID-01: "Each required installer at the actual stage… No later reconstruction. Escalate missing contemporaneous image".
  - "Never suggest reconstructing an earlier stage" [BRD p.8]. T07.

### M47 — Completion evidence   (app: `EvidenceReviewScreen`, END-02 variant)
- **Sources:** `M47.html`; `M47_Completion_evidence.jpg`. Opened from the M29 shutter. Task END-02. No UI-folder equivalent.
- **Purpose / users:** The installer confirming the completion selfie [BRD p.8 Completion; END-02].
- **Layout:** as M45, with these values:
  - title "Completion evidence"; back → M29;
  - photo: completion selfie with the installed inverter and battery;
  - Time "17 Dec • 11:06 AEDT"; Distance "18 m"; GPS accuracy "±6 m"; Location "−37.90923, 144.99252"; pill "Inside 50 m";
  - buttons "Retake" (→ M29) and "Use photo" (prototype M51);
  - small "Retake only during the current installation stage."
- **Data shown / Inputs:** as M45.
- **Actions:**
  - **Use photo** → queue as M45, then:
    - if the caller is the field lead (`job_team_member.is_lead`) and the local handoff check (M51) shows no missing captures → M51 (prototype target);
    - otherwise the next capturable task, or the checklist.
  - **Retake** → M29 (discard event).
- **States:** as M45. Retake is disabled after field submission or an office "stage passed" mark.
- **Rules:**
  - END-02 (do not energise for a photo or backdate a record).
  - Record the actual commissioning stage and the responsible installer [BRD p.8].

### M48 — Evidence on hold   (app: `EvidenceOnHoldScreen`)
- **Sources:** `M48.html`; `M48_Evidence_on_hold.jpg`. Reached by M30 "Submit for assessment", M23 alert `hold_updated` ("Compliance review updated", field-app-1) and the M05 row of a held task. Admin side: C18 `compliance_hold`, C15/C30. No UI-folder equivalent.
- **Purpose / users:** The field user who raised the hold, and others assigned to the job. Confirms the hold reference and that the historical stage stays locked, with final approval blocked [BRD p.9; p.10].
- **Layout:**
  1. `AppHeader`: back (prototype M30; build: the screen before M30, since M30 was replaced), title "Evidence on hold", overflow → M26.
  2. `AlertBox(y, clock-3, "Review requested", "The compliance team has received your note. The historical stage remains locked.")`
  3. `Panel` h2 "Issue details", KeyValue rows: Reference "HOLD-184"; Job "SL-1048"; Status "Under assessment"; Submission "Blocked".
  4. Bottom: `PrimaryButton` briefcase "Return to assigned jobs" (→ M22).
- **Data shown:**
  - `GET /api/v1/field/issues/{issueId}` (type `compliance_hold`) → `{reference, jobNumber, taskLabel, stageLabel, status, resolution?, resolutionNote?, submissionBlocked, raisedAt, raisedByName}`.
  - Status labels: §0.4 hold dictionary. Submission: "Blocked" while open, "Released" when resolved.
  - When the job has more than one hold, a KeyValue "Task" "{task label}" is added after Job (addition).
- **AlertBox variants:**

| Condition | AlertBox |
|---|---|
| Queued offline | `AlertBox(y, clock-3, "Saved on this device", "Your request will be sent when you reconnect. The historical stage remains locked.")`; Reference "Assigned when sent"; Status "Waiting to send" |
| Resolved, records accepted | `AlertBox(g, circle-check, "Assessment complete", "{resolution note}")` |
| Eligibility unresolved | `AlertBox(r, alert-circle, "Eligibility unresolved", "The office recorded that this stage could not be verified.")` |
| Withdrawn | `AlertBox(n, minus, "Request withdrawn", "{note}")` |

- **Inputs:** none.
- **Actions:**
  - Return to assigned jobs → M22.
  - Opening from an alert → `POST /api/v1/field/notifications/{id}/read`.
  - Pull to refresh; a push `hold_updated` refreshes the screen.
- **States:** loading skeleton; offline → cached issue; 404 (reassigned or job no longer mine) → "You're no longer assigned to this job".
- **Rules:**
  - Hold missing time-sensitive evidence for review; never reconstruct a stage [BRD p.8].
  - Escalate or mark eligibility unresolved; no fabricated pass [BRD p.9].
  - Approval requires no unresolved holds [BRD p.10]. T07.

### M49 — Scan PV label   (app: `SerialScanScreen`, PV-04 variant)
- **Sources:** `M49.html`; `M49_Scan_PV_label.jpg`. Same widget as M11 (field-app-1). Task PV-04. Next: M55. No UI-folder equivalent.
- **Purpose / users:** The technician or installer assigned to PV-04 (`serials.scan`). Scans each panel's barcode or QR label while keeping the original frame [BRD p.8 PV and inverter].
- **Layout (`CameraScaffold`):**
  1. Header: back (prototype M05; build: the opener, M34 or the PV slot list), title "Scan PV label", right circle-help → M26.
  2. Row: `Pill(g, locate-fixed, "GPS ±6 m")`; b "SL-1048".
  3. h2 "Panel 22 of 22" (`Panel {nn} of {NN}`; the slot number is padded to the width of the total, min 2, e.g. "Panel 05 of 22").
  4. Viewfinder (`.photo`, 305 px, rear camera) with the green scan line (`#2ceca7`) and the inner guide frame.
  5. Row: map-pin "18 m from site" • "09:32 AEDT".
  6. p "Keep the full label inside the frame."
  7. Controls: zap (torch) • `ShutterButton` with scan-line icon (prototype → M55) • rotate-cw (switch camera; prototype href M09 is a demo).
  8. small "Tap to scan".
- **Data shown:**
  - `GET /api/v1/field/tasks/{taskId}` (package offline): the target slot is the first empty slot, or the slot passed in by the opener; the equipment line gives the model scope.
  - Live GPS and time.
- **Inputs:** none.
- **Actions:**
  - **Tap → scan** (field-app-1 M11 behaviour):
    1. Full-resolution still; decode from that still with on-device ML Kit / Vision. Formats: Code 128, Code 39, EAN-13, DataMatrix, QR.
    2. Several codes → sheet "Choose the serial". No code → inline `AlertBox(r, alert-circle, "No serial found", "Keep the full label inside the frame and try again.")` and the frame is discarded.
    3. Serial-pattern mismatch → advisory y "Check format" shown on M55.
    4. Offline duplicate pre-check within the job and model scope: a hit → M12.
    5. Otherwise the serial is **saved immediately**: a local `serial_record` + frame `local_capture`, queued for `POST /field/tasks/{taskId}/serials` after the frame asset registers → M55.
    6. A 409 `DUPLICATE_SERIAL` at sync turns the slot red and raises the M12 alert.
  - zap toggles the torch; rotate-cw switches camera; circle-help → M26.
- **States:**
  - Camera denied (as M07). Torch unavailable → zap hidden. GPS tones (as M07).
  - **Task closed or submitted:** shutter disabled + `AlertBox(n, lock, "Scanning is closed for this task", "Ask your reviewer.")`.
  - **All slots full:** opening redirects to M55 in its complete state.
- **Rules:**
  - Scan each panel; accept barcode or QR and retain the original frame; count distinct accepted units against each model and quantity [BRD p.8].
  - Preserve leading zeros [BRD p.6].
  - PV-04 "Reject duplicate in model scope. Check source label". T06.

### M50 — Inverter evidence   (app: `EquipmentEvidenceScreen`, inverter variant)
- **Sources:** `M50.html`; `M50_Inverter_evidence.jpg`. Tasks INV-01 (label + serial) and END-01 (installed inverter). Admin counterparts C11 and C42. No UI-folder equivalent.
- **Purpose / users:** The technician or installer assigned to the inverter tasks. One place to see the label, serial and installed-view evidence of an inverter line [BRD p.8 "Capture inverter model label, each serial and installed inverter"].
- **Layout:**
  1. `AppHeader`: back → M34 (build: previous), title "Inverter evidence", overflow → M26.
  2. `PhotoPanel` (191 px): the installed-inverter preview (END-01 slot), else the label photo, else a neutral placeholder "No photo yet".
  3. `.big` "Kindred Power KP10" (`{brand} {model}`); subhead "1 inverter / 10 kW AC" (`{qty} inverter(s) / {Σ nominal AC kW} kW AC`).
  4. `Panel` h2 "Recorded evidence", `TaskRow`s (prototype href M34 for all):
     - teal circle-check "Inverter model label" `Pill(g, —, "1 / 1")`;
     - teal circle-check "Serial KPD-01048" `Pill(g, —, "1 / 1")`;
     - teal circle-check "Installed inverter" `Pill(g, —, "1 / 1")`.
  5. `AlertBox(g, circle-check, "All items received", "Your inverter records are synced and available to the reviewer.")`
  6. Bottom: `PrimaryButton` check "Return to equipment" (→ M34).
- **Data shown:**
  - `GET /api/v1/field/jobs/{jobId}/equipment/{equipmentLineId}` (new; package offline) → `{line{category, brand, model, quantity, acKw}, coverAsset{assetId, previewUrl}?, rows[{key: label_photo|serial|installed_view, label, taskId, slotIds[], done, required, synced, state, serialValues[], isMine, assigneeName?}]}`.
  - Row labels come from `task_slot.label`:
    - label photo → "Inverter model label";
    - serial → "Serial {value}" when one inverter is captured, "Inverter serial" when missing, "Inverter serials" when quantity > 1;
    - installed view → "Installed inverter" / "Installed inverters".
  - Row tones as M34. Rows owned by someone else are read-only with small "Assigned to {name}".
  - **AlertBox:**

| Condition | AlertBox |
|---|---|
| all synced | as designed |
| some waiting | `AlertBox(y, clock-3, "Waiting to upload", "{n} items will upload when you're connected.")` |
| missing | `AlertBox(r, alert-triangle, "{n} items missing", "Capture the missing inverter evidence.")` |

- **Inputs:** none.
- **Actions:**
  - **Label photo row:** camera (`EvidenceCameraScreen`, INV-01 label variant "Show the full inverter rating label.") if mine and missing; else `EvidenceReviewScreen` view mode.
  - **Serial row:** `SerialScanScreen` (inverter variant) if missing; else M14 view mode.
  - **Installed view row:** camera (END-01) or review view mode.
  - **Return to equipment** → M34 (or the role checklist).
- **States:** loading skeleton; offline (package + overlay); line not confirmed → `AlertBox(n, lock, "Locked", "Waiting for the office to confirm this equipment line.")`.
- **Rules:**
  - INV-01 "Label photo, model and serial… Match serial and label on original".
  - END-01 "Verify coverage and flag missing components".
  - Keep the label linked to the serial [BRD p.9].

### M51 — Before you leave   (app: `BeforeYouLeaveScreen`)
- **Sources:** `M51.html`; `M51_Before_you_leave.jpg`. Task SYNC-01 (Task_matrix review screens M13, M31, M51, M56). Reached from M05 nextAction, M35 and M47. No UI-folder equivalent.
- **Purpose / users:** The assigned field lead (`job_team_member.is_lead`, `evidence.capture`). A local completeness check that works offline, keeps missing captures separate from files waiting to upload, and is the hand-off of synchronised field work to office checks [BRD p.8 "Before leaving the site"; p.10 "Field work → Checks"].
- **Layout:**
  1. `AppHeader`: back → M05, title "Before you leave", overflow → M26.
  2. `.big` "Linden Road solar"; subhead "SL-1048 / Installation summary".
  3. `Panel` h2 "Field evidence", `TaskRow`s (not links in the design):

| Row | Sample | Meaning |
|---|---|---|
| "Installation stages" | g "3 / 3" | time-sensitive stage selfies ARR-01 + MID-01 + END-02 × required installers |
| "Panel serials" | g "22 / 22" | PV-04 slots |
| "Inverter serials" | g "1 / 1" | INV-01 serial slots |
| "Battery modules" | g "6 / 6" | BAT-03 slots (PV+battery only; hidden for PV jobs) |
| "Queued uploads" | g "None" | local queue items for this job |

  4. `AlertBox(b, info, "Ready for office checks", "Correction review, signatures and document checks must still finish before approval.")`
  5. Bottom: `PrimaryButton` send "Submit field work" (→ M56); `SecondaryButton` signature "Open declarations" (→ M17).
- **Data shown:**
  - Online: `GET /api/v1/field/jobs/{jobId}/handoff` (new) → `{rows[{key, label, captured, required, synced, heldCount, holdReferences[]}], otherIncomplete[{key, label, captured, required}], openCorrections[{issueId, reference, targetLabel}], holds[{issueId, reference}], lead{name}, isLead, submittedAt?, review{status, reviewerName?}}`.
  - Offline: computed from the package + local overlay [BRD p.8 "even when offline"].
  - Row grouping comes from `task_definition_version.handoff_group` (installation_stages, panel_serials, inverter_serials, battery_modules, other). Any incomplete required group in `other` is appended as a red row with its own label (e.g. "Battery hazard labels" r "0 / 1"). A 0-required group is never shown as complete.
  - Row tones: §0.4 handoff dictionary. The Queued uploads row uses the local queue for this job only.
  - **AlertBox** (first match wins):

| Condition | AlertBox |
|---|---|
| missing items | `AlertBox(r, alert-triangle, "{n} items missing", "Capture them now if the stage is still underway, or request a compliance review. Do not recreate earlier stages.")` |
| open correction not resubmitted | `AlertBox(r, alert-circle, "Correction open", "Resolve {reference} for {target} first.")` with link → M15 |
| uploads waiting | `AlertBox(y, clock-3, "Waiting to upload", "Stay connected until every original has synced.")` with link → M13 |
| holds only | `AlertBox(y, shield-alert, "{n} item on hold", "{reference} is under assessment. You can still submit the rest of your work.")` |
| ready | as designed |
| already submitted | `AlertBox(g, circle-check, "Field work submitted", "Submitted {d MMM • HH:mm}. Review: {status}.")` |

- **Inputs:** none.
- **Actions:**
  - **Submit field work.**
    - Enabled only when all of these hold:
      - no missing items (held items excepted);
      - no open, un-resubmitted correction;
      - the queue for this job is empty (deviation, confirmed by the user on 21 Dec 2026: records the office refused do not block, because not every
        one can be replaced or set aside; the lead confirms them by name in a sheet, and `queueCount` tells the office);
      - the device is online;
      - the caller is the field lead;
      - the work is not already submitted.
    - Otherwise disabled, with the reason in small text below: "Capture the missing items", "Wait for uploads to finish", "Connect to submit" (+ link → M31), or "Only the field lead ({name}) can submit field work."
    - Steps:
      1. `POST /api/v1/field/jobs/{jobId}/field-submissions {clientSubmissionId, deviceTime, deviceSummary{rows[], queueCount:0}}`.
      2. Response 201 `{submissionId, submittedAt, jobStatus:"checks", review{status:"pending", reviewer{name}?}, site{suburb}, heldReferences[]}` → M56.
      3. Server side:
         - re-validates every required slot against acknowledged assets and serials (distinct counts per model);
         - closes `current_stage_only` stages (`stage_closed_at`);
         - moves the job in_progress → checks;
         - stores a `field_submission`;
         - notifies the reviewer (queue item `field_submitted`, b "Submitted");
         - audit `field_work.submitted`, `job.status_changed`.
    - Errors:
      - 409 `FIELD_WORK_INCOMPLETE {rows[]}` → rows refresh red;
      - 409 `OPEN_CORRECTION {issues[]}`;
      - 409 `ALREADY_SUBMITTED` → submitted state (a replay of the same `clientSubmissionId` returns the original 201);
      - 403 `NOT_FIELD_LEAD`.
  - **Open declarations** → M17.
- **States:**
  - **Loading:** skeleton rows.
  - **Offline:** rows computed locally; small `Pill(n, wifi-off, "Offline")` next to the subhead; submit disabled.
  - **Not the lead:** read-only view.
  - **Job approved:** read-only.
- **Rules:**
  - Display a local completeness check even when offline; separate missing captures from files waiting to upload; let the user submit synchronised field work while signatures and certificates remain outstanding; final approval has stricter gates [BRD p.8].
  - Synchronise required evidence and reconcile serials; keep unresolved alerts visible in the review queue [BRD p.10].
  - SYNC-01 "All assets acknowledged and counts reconciled… Preserve the original time and location". T05, T06.

### M52 — Upload COES   (app: `UploadDocumentScreen`, COES variant)
- **Sources:** `M52.html`; `M52_Upload_COES.jpg`. Task DOC-01. Admin review: C17 → C34. Related UI-folder admin view: `03-Job-Workflow/08-Documents.jpg` (single "Certificate of Electrical Safety" chooser; v3 governs).
- **Purpose / users:** The electrician, or an authorised user with `documents.upload` on the job. Attaches the externally issued Certificate of Electrical Safety for office review. This is a document upload, never field evidence [BRD p.8 product rule; p.10 Documents].
- **Layout:**
  1. `AppHeader`: back → M36 (confirm "Discard this upload?" if a file is selected), title "Upload COES", overflow → M26.
  2. `.big` "Certificate of Electrical Safety"; subhead "Issued document / SL-1048".
  3. Drop zone:
     - empty state (build): cloud-upload, h2 "Choose the issued document", small "PDF, JPG or PNG • up to 25 MB";
     - selected (designed): h2 "COES-1048.pdf", small "1.4 MB • From device files". Tap to replace.
  4. Field "Certificate reference": sample "DEMO-COES-1048".
  5. Field "Issue date": sample "17/12/2026", calendar-days icon.
  6. Field "Document group": select; sample "CES form".
  7. `AlertBox(b, info, "Documents only", "This upload cannot replace mandatory in-app field photos.")`
  8. Bottom: `PrimaryButton` upload "Send for review" (→ M56).
- **Data shown:**
  - Groups the caller may upload, with defaults from `GET /api/v1/field/jobs/{jobId}/checklist` (`documents.coes`).
  - The latest version label, used for the replace hint: "This will be v2. Earlier versions are kept." shown as small under the drop zone when a version exists (addition).
- **Inputs:**

| Field | Type | Rules |
|---|---|---|
| File | OS document picker (iOS Files / Android Storage Access Framework); no camera or photo-library picker | Required. MIME `application/pdf`, `image/jpeg` or `image/png`; ≤ `document.max_size_mb` (proposed 25); not empty. SHA-256 is computed and the file copied into encrypted app storage at once, so it survives restarts. Errors: "Choose a PDF, JPG or PNG file." / "This file is larger than 25 MB." |
| Certificate reference | text | Required for CES form; optional for Other. 3–40 characters: letters, digits, space, hyphen, slash. Error "Enter the certificate reference." |
| Issue date | date (DD/MM/YYYY picker) | Required for CES form. Not in the future (site timezone): "The issue date can't be in the future." Earlier than the installation date → y warning "This date is before the installation date (17 Dec 2026). Check the certificate." (allowed). |
| Document group | select, required | "CES form" (`coes`; default from DOC-01) • "Other" (`other`) • "STC form" (`stc_form`, only when the caller's role may upload it) |

- **Actions:**
  - **Send for review:**
    1. `POST /api/v1/field/jobs/{jobId}/documents/uploads {clientDocumentId, fileName, mimeType, sizeBytes, sha256, group}` → `{uploadId, putUrl, headers, expiresAt}`.
    2. `PUT` the file.
    3. `POST /api/v1/field/jobs/{jobId}/documents {clientDocumentId, uploadId, group, certificateReference?, issueDate?, taskId}` → 201 `{documentId, fileName, versionLabel:"v2", scanStatus:"pending", reviewStatus:"pending", reviewer{name}?, uploadedAt}`.
    4. → M56, document variant.
    5. Server side:
       - creates a new version in the job + group series; earlier versions are kept;
       - `is_default` is unchanged until the reviewer sets it on C34;
       - queues the malware scan and verifies the hash;
       - notifies the reviewer (queue item `document_review`);
       - audit `document.uploaded`.
  - **Offline:** the document is queued (`local_queue_item.kind = document`) → M56 queued variant.
- **States / errors:**
  - Uploading: button label "Uploading {n}%"; inputs locked.
  - 409 `DUPLICATE_FILE {fileName, versionLabel}` → `AlertBox(y, clock-3, "Already attached", "This file is already on the job as {fileName} ({version}).")`; send disabled.
  - 413 / 415 → file errors.
  - 422 → field errors.
  - Scan failure later → notification `document_rejected` "File rejected: failed safety check"; the M36 row turns r.
  - Returned by the reviewer → notification `document_returned` with the reason; the M36 primary becomes "Upload new version".
- **Rules:**
  - Reserve file upload for documents and authorised recovery of genuine originals [BRD p.8].
  - Record type, issuer reference, upload date, uploader, scan result, version, default and review status; issue no statutory certificate [BRD p.10].
  - Private storage: scan documents, verify hashes, record access [BRD p.14].
  - DOC-01 "Request valid file and retain previous versions".

### M53 — Electrician sign-off   (app: `DeclarationSignScreen`, electrician variant)
- **Sources:** `M53.html`; `M53_Electrician_sign_off.jpg`. Reached from M36 "Electrical declaration". Task SIG-03. Admin C16. Related UI-folder admin card "Electrician — Request signature".
- **Purpose / users:** The electrician assigned to the job (`declaration.electrician.sign_self`, with an electrical licence valid on the installation date). Signs their own role and version [BRD p.4; p.10; SIG-03].
- **Layout:** as M44, with these values:
  - back (prototype M17; build: previous, normally M36); title "Electrician sign-off";
  - `.big` "Jack Smith"; subhead "Electrician / SL-1048 / v2";
  - `Panel` h2 "Declaration": p "I have checked the electrical work record and the details entered under my name."; small "Sample text for review.";
  - consent row "I consent to sign electronically." (unticked by default);
  - build addition "Sign below" + "Clear" (→ M38 state);
  - pad; small "17 December 2026 • 13:35 AEDT";
  - `PrimaryButton` signature "Confirm signature" (→ M17); `LinkButton` "Request a correction" (→ M30 `declaration_issue`, electrician reasons).
- **Data shown:** as M44 with `role:"electrician"`. `canSign` also checks the template's prerequisite tasks (`declaration_template_version.prerequisite_task_codes`, e.g. ARR-03). An external COES upload is **not** a prerequisite: in the sample the electrician signs at 13:35 and uploads the COES at 13:38.
- **Inputs / Actions:** as M44. After the POST, M17 shows "Jack Smith • 13:35" g "Signed". The third professional signature triggers `customer_signing_unlocked`.
- **States:** as M44. Not eligible examples: "Your electrical licence can't be verified for this job date." / "Complete the switchboard record first."
- **Rules:**
  - Designer / electrician: review the relevant electrical details and sign the applicable declaration; only their own role and version [BRD p.4].
  - SIG-03 "Request change or reissue". T08.

### M54 — Expired link   (app: `SigningLinkUnavailableScreen` in Customer mode • web: `/sign/:token` when the token is unusable)
- **Sources:** `M54.html`; `M54_Expired_link.jpg`. Linked from M37 "Preview expired link" (prototype only). Admin C18 "Link expired". No UI-folder equivalent.
- **Purpose / users:** Anyone opening an unusable signing link: expired, used, revoked, unknown or locked. Shows a new-request path without revealing private information [BRD p.13 "For expired links, provide a new-request path without revealing private information"; T08].
- **Layout:**
  1. `BrandHeader`: Solara logo (platform brand only, never the company name); `Pill(g, lock-keyhole, "Secure link")`.
  2. `Mark(y, clock-4)`.
  3. `.big` "This link has expired"; subhead "Ask the installer for a new signing link. For your privacy, the old link no longer opens any records."
  4. Bottom: `PrimaryButton` mail "Request a new link" (→ M41).
- **Variants:** generic is the default; the other variants occur only during an active session (field-app-1).

| Variant | `.big` / subhead |
|---|---|
| `generic` (GET 410 for any unusable state) | as designed |
| `locked` (OTP attempts exhausted) | "This link is locked" / "Ask the installer for a new signing link." |
| `changed` (409 at submit) | "This record has changed" / "Your installer will send a new link." |
| `handover_expired` (app only) | "This session has expired" / "Hand the device back to your installer to start again." The button is replaced by M41's "Return to app" link. |

- **Data shown:** none. The page renders identically for every unusable state.
- **Inputs:** none.
- **Actions:**
  - **Request a new link:**
    1. `POST /api/v1/signing/{token}/renewal-requests` → 202 always, with no body → M41, renewal variant.
    2. Rate limits: 3 per token per 24 h, plus per-IP limits.
    3. Server side:
       - if the token maps to an unsigned customer request on an active job, notifies the lead installer and company admins: "{customer} asked for a new signing link — {job}" (`signing_renewal_requested`, also a C18 item);
       - never resends automatically;
       - records a `signing_renewal_request` with its outcome;
       - audit `signing.renewal_requested`.
  - The button is disabled after use; repeated taps are ignored.
- **States:** network error → `AlertBox(r, alert-circle, "Request not sent", "Check your connection and try again.")`.
- **Rules:**
  - Check signer, token expiry, job and role; invalidate previous tokens on resend, use or material change [BRD p.10].
  - Do not disclose other tenants' identifiers [BRD p.15]. T08 ("Link reuse fails").

### M55 — Panel captured   (app: `PanelScanResultScreen`)
- **Sources:** `M55.html`; `M55_Panel_captured.jpg`. Reached from the M49 tap. Task PV-04. Admin C11 reconciliation and C13. No UI-folder equivalent.
- **Purpose / users:** The scanning user. Confirms the saved panel serial together with its frame, time, distance, accuracy and sync status, and shows the running count against the expected units [BRD p.13 "Confirm the image, GPS and time together"; p.8].
- **Layout:**
  1. `AppHeader`: back → M34 (build: the opener), title "Panel captured", overflow → M26.
  2. `PhotoPanel` (178 px): the scanned label frame.
  3. `.big` "22 of 22 panels" (`{captured} of {required} panels`); subhead "Aurora Works AX-500 / 11 kW DC" (`{brand} {model} / {qty × W ÷ 1000} kW DC`).
  4. `Panel` h2 "Last scan", KeyValue rows: Serial "250384761029"; Captured at "09:32 AEDT"; Site distance "18 m"; GPS accuracy "±6 m"; Status "Synced".
  5. `AlertBox(g, circle-check, "All panel serials received", "22 distinct records match 22 expected units.")`
  6. Bottom: `PrimaryButton` arrow-right "Review inverter" (→ M50).
- **Data shown:**
  - The local `serial_record` + frame `local_capture`, and equipment line values from the package.
  - Counts: captured = local + server; synced = server-acknowledged distinct serials for this line.
  - Status = the last record's queue state: y "Queued" / b "Uploading {n}%" / "Synced" / r "Retry" / r "Duplicate".
  - Advisory format mismatch → extra KeyValue "Format" with y "Check format".
  - **AlertBox and primary variants:**

| Condition | AlertBox | Primary |
|---|---|---|
| more panels to scan | `AlertBox(b, circle-dot, "Panel {nn} saved", "{n} panels remaining. Scan the next label while it is accessible.")` | scan-barcode "Scan panel {next}" → M49 |
| all scanned, some not synced | `AlertBox(y, clock-3, "All panels scanned", "{k} scans are waiting to upload.")` | as complete |
| all synced (as designed) | g "All panel serials received" / "{N} distinct records match {N} expected units." | "Review inverter" → M50 when the caller has inverter rows; else check "Return to equipment" → M34 |
| duplicate at sync | `AlertBox(r, alert-triangle, "Duplicate serial", "{value} is already recorded. Check the label.")` | "Review duplicate" → M12 |

- **Inputs:** none.
- **Actions:**
  - Primary as above.
  - `LinkButton` scan-line "Rescan this panel" (addition) while the task is open:
    - not yet uploaded → the local record and frame are discarded (metadata discard event) → M49 for the same slot;
    - acknowledged → a superseding scan is allowed only if the correction policy permits, and the old record is kept.
- **States:** offline (status Queued; y alert); slot list stale → refresh on resume.
- **Rules:**
  - One scan record per unit [BRD p.3].
  - Count distinct accepted units against model and quantity [BRD p.8].
  - Never show green before acknowledgement [BRD p.13].
  - Quantity rule [BRD p.6]. T06.

### M56 — Sent to the office   (app: `SubmissionReceiptScreen`)
- **Sources:** `M56.html`; `M56_Sent_to_the_office.jpg`. Reached from M51 "Submit field work" and M52 "Send for review" (prototype). Task SYNC-01. Admin C18 `field_submitted` / `document_review`. No UI-folder equivalent.
- **Purpose / users:** The submitting field user. Confirms that uploaded work or a document is with the office and who will review it [BRD p.8; p.10].
- **Layout:**
  1. `AppHeader`: back → M22, title "Sent to the office", overflow → M26.
  2. `Mark` (pale) cloud-check.
  3. `.big` "Submission received"; subhead "The office can now review your work."
  4. `Panel` h2 "SL-1048", KeyValue rows: Site "Brighton"; Upload "Complete"; Review "Pending"; Assigned to "Nina Patel".
  5. `AlertBox(g, circle-check, "Keep an eye on alerts", "You will receive an update if anything needs attention.")`
  6. Bottom: `PrimaryButton` briefcase "View assignments" (→ M22); `LinkButton` "Check notifications" (→ M23).
- **Variants:**

| Variant | Data | Differences |
|---|---|---|
| `field_work` (designed) | M51 response, or `GET /api/v1/field/jobs/{jobId}/field-submissions/latest` | none |
| `document` | M52 response | extra first KeyValue Document "COES-1048.pdf (v2)" |
| `document_queued` (offline) | local queue | `Mark(y, clock-3)`; `.big` "Waiting to upload"; subhead "Your document will upload when you reconnect."; Upload "Queued"; Review "Not started"; `AlertBox(y, clock-3, "Keep the app installed", "Do not clear storage until the upload finishes.")` |

- **Data shown:**
  - Site = `site.suburb`. Upload "Complete" = all originals or the file acknowledged and hash-verified.
  - Review = job review status: pending "Pending" • in review "In review" • correction requested "Correction requested" • approved "Approved".
  - Assigned to = `job.reviewer_user_id` name, or "Office review team" when none is designated.
- **Inputs:** none.
- **Actions:** View assignments → M22; Check notifications → M23; Back → M22.
- **States:** the review status updates on refresh or push. The document variant switches to `document_queued` → `document` when the queue completes while the screen is open.
- **Rules:**
  - Submit synchronised field work for office checks; final approval has stricter gates [BRD p.8].
  - Send a notification for each return and decision [BRD p.10].

---

## Entities and fields referenced
Types: `uuid`, `text`, `citext`, `int`, `numeric(p,s)`, `bool`, `date` (date-only), `timestamptz` (UTC), `jsonb`, `char(64)` (SHA-256 hex). Tenant tables carry `tenant_id uuid NOT NULL` with row-level security [BRD p.14–15].
- **(reuse)** = defined in field-app-1 or company-admin-2/3.
- **(ext)** = a field added by this group.
- **(new)** = a new table.

**Identity**
- **user** (reuse): `id`, `first_name`, `last_name`, `email citext`, `mobile_e164`, `password_hash` (argon2id), `status` enum(invited, active, locked, deactivated).
- **membership** (reuse): `tenant_id`, `user_id`, `status` enum(invited, active, suspended, removed), `login_access` enum(web, mobile, web_and_mobile), `activated_at timestamptz` (ext).
- **invitation** (company-admin-3, ext):
  - `id`, `membership_id`, `channel` enum(email, sms, email_sms), `token_hash char(64)`, `code_hash`, `expires_at` (72 h), `sent_at`, `resend_count int`;
  - `status` enum(pending, accepted, expired, revoked, bounced, **locked**);
  - `accepted_at`, `code_attempts int` (ext), `locked_at` (ext), `accepted_device_id` (ext).
- **role**: `name` (used in "invited you as an installer"). **membership_role**.
- **credential** (reuse): `type` enum(installer_accreditation, designer_accreditation, electrical_licence, other), `number`, `valid_to date`, `verification_status` enum(pending, verified, rejected, expired). Used for M44/M53 gating.
- **device**, **device_session** (reuse): written at M32 activation.

**Work**
- **customer** (reuse): `display_name`, `first_name text` (ext; "Hello Amelia", "Thank you, Amelia"), `email`, `mobile_e164`, `phone`.
- **site** (reuse): `suburb`, `state`, `timezone`, `current_pin_version_id`.
- **job** (reuse):
  - `job_number`, `name`, `job_type` enum(PV, PVB), `installation_date date`, `version int`;
  - `status` enum(draft, assigned, in_progress, checks, rework, approved, exported, on_hold, cancelled). Aliases: `in_review` = checks, `correction_needed` = rework;
  - `current_declaration_version_id`;
  - `reviewer_user_id uuid?` (ext; "Assigned to Nina Patel");
  - `field_submitted_at timestamptz?` (ext), `latest_field_submission_id uuid?` (ext).
- **job_visit** (reuse): `scheduled_start timestamptz`, `scheduled_end`, `label` ("Site check"), `visit_type` enum(installation, inspection, site_check, return_visit), `status` enum(booked, in_progress, completed, cancelled).
- **job_team_member** (reuse): `user_id`, `role` enum(installer, technician, designer, electrician), `is_lead bool`, `status`, `due_at`, `assignment_summary text` (ext; "PV and inverter scans").
- **equipment_line** (reuse): `category` enum(panel, inverter, battery), `brand`, `model`, `quantity int > 0`, `panel_w int`, `inverter_ac_kw numeric`, `battery_usable_kwh numeric`, `serial_unit` enum(panel, inverter, module, system), `serial_pattern text?`.
- **company_setting** (ext keys): `field.share_team_phone bool` (default false), `default_reviewer_user_id uuid?`.

**Templates and tasks**
- **task_definition_version** (reuse, ext):
  - `code`, `label`, `group_label`;
  - `stage` enum(arrival, baseline, equipment, installation, storage, completion, field_handoff, …), `stage_label text` (ext; "Mid-installation");
  - `evidence_type`, `capture_instruction`, `camera_default` enum(front, rear);
  - `correction_policy` enum(retake_any_time, current_stage_only, original_only), `location_policy jsonb{required, strict, radius_m, accuracy_limit_m, max_fix_age_s}`;
  - `dependencies text[]`;
  - `time_sensitive bool` (ext; PV-01, PV-04, ARR-01, MID-01, END-02);
  - `handoff_group` enum(installation_stages, panel_serials, inverter_serials, battery_modules, other, none) (ext; M51 rows).
- **job_task** (reuse): `assignee_user_id`, `due_at`, `required_quantity int`, `status` enum(locked, not_started, in_progress, complete, returned, pending_review, accepted, held, not_required), `not_required_reason`, `locked_reason`, `stage_closed_at timestamptz?`, `version`.
- **task_slot** (reuse, ext): `slot_no int`, `label` ("Module 06", "Inverter model label"), `kind` enum(photo, selfie, label_photo, serial, installed_view) (ext), `unit_no int?` (ext), `equipment_line_id`, `installer_user_id`, `status` enum(empty, captured, synced, accepted, returned, held, not_required).
- **task_attempt** / **task_attempt_item** (reuse): `attempt_no` ("02"), `status`, `submitted_at`, `note_for_reviewer`, `returned_by_issue_id`; items `carried_forward bool`.
- **declaration_template_version** (reuse, ext): `role`, `wording`, `consent_text`, `version`, `prerequisite_task_codes text[]` (ext; e.g. {ARR-03} for the electrician).

**Evidence**
- **evidence_asset** (reuse):
  - `kind` enum(photo, selfie, label_photo, scan_frame, document, signature_image);
  - `client_asset_id uuid`, `sha256`, `camera_facing`, `device_captured_at`, `device_tz_offset_min`, `site_timezone`, `server_received_at`;
  - `lat` / `lng numeric(10,7)?`, `accuracy_m`, `fix_age_s`, `distance_m_device numeric(9,2)`, `distance_m_server numeric(9,2)`, `within_radius bool`;
  - `flags text[]`, `review_state` enum(received, accepted, returned, superseded, restricted_review, duplicate_blocked), `superseded_by_asset_id`.
- **capture_event** (reuse): `type` enum(discarded), `client_asset_id`, `sha256`, `device_time`, `fix jsonb`.
- **serial_record** (reuse): `value text` (leading zeros kept), `value_normalized`, `symbology`, `decode_method` enum(barcode, qr, manual_correction), `source_asset_id`, `status` enum(captured, synced, accepted, returned, duplicate_blocked, superseded, held), `duplicate_of_serial_id`. Unique per (tenant, product, value_normalized) where status ∈ (synced, accepted).
- **upload_session** (reuse, ext): `purpose` enum(evidence, document) (ext), `sha256`, `size_bytes`, `status` enum(initiated, completed, verified, failed).

**Issues and submissions**
- **issue** (reuse; = company-admin-2 `review_issue`, ext):
  - Reference: `reference text`. Prefixes: AUD- corrections, HOLD- compliance holds, REQ- field/customer requests (F2-Q3).
  - `type` enum(correction, compliance_hold, site_review, declaration_issue, design_mismatch, serial_duplicate).
  - `reason_code` enum(… existing …, + stage_missed, original_damaged, address, installation_date, declaration_wording, design_revision, electrical_details) (ext).
  - `details text` (ext), `raised_via` enum(office, field, customer) (ext), `raised_by_user_id uuid?` (ext), `client_request_id uuid` unique per tenant (ext).
  - Links: `job_id`, `job_task_id`, `task_slot_id`, `signature_request_id?` (ext), `escalated_from_issue_id uuid?` (ext).
  - `status` enum(open, waiting_for_assignee, resubmitted, under_assessment, resolved, cancelled).
  - `resolution` enum(records_accepted, eligibility_unresolved, withdrawn, corrected, no_change) (ext), `resolution_note text?` (ext), `blocks_approval bool` (ext; true for holds).
  - `requested_at`, `resolved_by`, `resolved_at`, `version`.
- **field_submission** (new):
  - `id`, `job_id`, `submitted_by_user_id`, `device_id`, `client_submission_id uuid` unique per tenant;
  - `device_time timestamptz`, `submitted_at timestamptz` (server);
  - `device_summary jsonb`, `server_summary jsonb{rows[{key, captured, required, synced, held}]}`, `held_issue_ids uuid[]`;
  - `reviewer_user_id uuid?`, `status` enum(submitted, superseded).
  - One active submission per job version.

**Signatures and documents**
- **job_declaration_version** (reuse): `version_no` ("v2"), `document_hash`, `status` enum(current, superseded).
- **signature_request** (reuse, ext):
  - `role` enum(installer, designer, electrician, customer);
  - `status` enum(locked, pending, link_sent, signed, declined, expired, revoked, superseded, not_required);
  - `decline_reason_code text?` (ext), `decline_comment text?` (ext), `declined_at timestamptz?` (ext).
- **signature** (reuse): `channel` enum(in_app, in_person, email_link, sms_link), `consent_text_version`, `document_hash`, `strokes jsonb`, `image_object_key`, `signed_at`, `status` enum(valid, invalidated).
- **signing_token** (reuse, ext):
  - `token_hash`, `mode` enum(remote, handover) (from company-admin-2), `channel` enum(in_person, email, sms, email_and_sms);
  - `ttl_hours int` (ext), `sent_to_masked`, `expires_at`, `used_at`, `revoked_at`, `revoked_reason` enum(resend, used, material_change, cancelled, locked);
  - `verification_required`, `otp_attempts`;
  - `renewal_request_count int` (ext), `last_renewal_requested_at` (ext).
- **signing_renewal_request** (new): `id`, `signing_token_id uuid?`, `requested_at`, `ip_hash`, `outcome` enum(notified, already_signed, rate_limited, unknown_token, job_inactive).
- **job_document** (reuse, ext; reconciles field-app-1 `type` and company-admin-2 `group`):
  - `group` enum(coes, stc_form, other) (+ `system_design` for M25), `series_id`, `version int`, `version_label` ("v2");
  - `file_name`, `size_bytes`, `mime_type`, `sha256`, `object_key`;
  - `scan_status` enum(pending, clean, infected);
  - `review_status` enum(pending, reviewed, returned, superseded), `return_reason?`;
  - `is_default bool`, `certificate_reference text?`, `issue_date date?`;
  - `uploaded_by`, `uploaded_at`, `source` enum(field_app, web) (ext), `client_document_id uuid` unique per tenant (ext), `device_id?` (ext), `job_task_id?` (ext, DOC-01), `supersedes_document_id?`.

**Notifications, audit, settings**
- **notification** (reuse, ext `type`): + `customer_signing_unlocked`, `signing_renewal_requested`, `document_returned`, `document_rejected`, `field_work_submitted`, `compliance_hold_raised`, `document_uploaded` (office recipients). Existing: `hold_updated`, `customer_declined`, `correction_returned`.
- **audit_event** (reuse): actions listed in §0.6.
- **platform_setting** (ext keys, all proposed pilot values):

| Key | Value |
|---|---|
| `signing.link_ttl_options_hours` | [24, 48, 72, 168] |
| `signing.link_ttl_hours` | 24 |
| `signing.link_ttl_max_hours` | 168 |
| `signing.link_sends_per_hour` | 5 |
| `signing.renewal_requests_per_day` | 3 |
| `field.upcoming_days` | 14 |
| `field.completed_days` | 30 |
| `field.prepare_offline_max_jobs` | 10 |
| `document.max_size_mb` | 25 |
| `document.allowed_mime` | [pdf, jpeg, png] |
| `invitation.code_attempts` | 5 |
| `invitation.ttl_hours` | 72 |
| `password.min_length` | 12 |

**Client-only (Flutter, SQLCipher)**
- `local_capture`, `local_queue_item` (reuse). Queue kinds ext: `document`, `issue` (holds and requests).
- `local_document` (new): `client_document_id`, encrypted file path, `sha256`, `size`, `mime`, `group`, `certificate_reference`, `issue_date`, `state` (queued, uploading, synced, failed).
- Signature drafts are memory-only and never persisted.

---

## API endpoints
Common rules follow field-app-1:
- Bearer JWT and `X-Device-Id`;
- `Idempotency-Key` on every POST, with stored responses replayed;
- error envelope `{error:{code, message, fieldErrors[], retryReference, correlationId}}`;
- 404 for cross-tenant or unassigned resources; 409 for stale versions; 503 + `retryReference` for outages [BRD p.15].

Status column: **R** = reused as defined in field-app-1; **R+** = reused with fields added; **N** = new.

**Invitations and connectivity**
| Method | Path | Purpose (screen) | Permission / guard | Request → response | Status |
|---|---|---|---|---|---|
| GET | `/api/v1/field/invitations/{token}` | Invitation summary (M32) | public token; rate-limited | → `{firstName, lastName, tenantTradingName, roleLabels[], loginAccess, codeChannel, expiresAt, existingAccount}`; 410 `INVITATION_UNUSABLE` | N |
| POST | `/api/v1/field/invitations/activate` | Activate, or accept with an existing account (M32) | public; 10/h per IP + device; 5 code attempts | `{token? \| login?, code, password, mode?:"accept", device{installationId, platform, model, osVersion, appVersion}}` → 201 `{accessToken, refreshToken, expiresIn, user, memberships[], firstRun}`; 422 `INVALID_CODE{attemptsLeft}` / `PASSWORD_POLICY`; 410 `INVITATION_EXPIRED` / `REVOKED`; 423 `INVITATION_LOCKED`; 409 `ALREADY_ACTIVE`; 403 `NO_APP_ACCESS` | N |
| GET | `/api/v1/field/time` | Connectivity probe + server time anchor (M31) | authenticated | → `{serverTimeUtc}` + `Date` header | N |

**Jobs, contacts and checklists**
| Method | Path | Purpose | Permission / guard | Request → response | Status |
|---|---|---|---|---|---|
| GET | `/api/v1/field/jobs?scope=upcoming\|completed&cursor=` | M42 / M43 lists | `jobs.assigned.read`; assigned only | → `{items[{jobId, jobNumber, suburb, visit{scheduledStart, label, status}?, installationDate, jobTypeLabel, status, packageVersion}], nextCursor}` | R |
| GET | `/api/v1/field/jobs/{jobId}` | `CompletedJobScreen` (read-only) | assigned (current or recent) | → as field-app-1 + `readOnly:true`; no contacts | R+ |
| GET | `/api/v1/field/jobs/{jobId}/package` | Prepare offline jobs (M42) | assigned; ETag = job.version | → package or 304 | R |
| GET | `/api/v1/field/jobs/{jobId}/contacts` | M33 | `jobs.assigned.read`; phones need `contacts.assigned_job.read` | → `{job{jobNumber, name, suburb, state}, customer{name, phone{e164, display}?, callable}, companyContact{userId, name, roleLabel, phone?}?, team[{userId, name, initials, jobRole, roleLabel, assignmentSummary, dueAt, phone?}]}` | N |
| GET | `/api/v1/field/jobs/{jobId}/checklist?view=` | M34 (technician), M36 (electrician) | assigned; the view defaults to the caller's job role | → `{view, member{name, initials, roleLabel}, coverImageUrl, groups[{key, label, taskId, slotKind, equipmentLineId, done, required, synced, state, tone, timeSensitive, notRequiredReason, lockedReason, issueId?}], nextAction{type, label, taskId, slotId, unitNo}, documents?{coes{required, notRequiredReason, latest?}}, signature?{requestId, status}}` | R+ |
| GET | `/api/v1/field/jobs/{jobId}/equipment/{equipmentLineId}` | M50, M55 header | assigned | → `{line{category, brand, model, quantity, panelW?, acKw?}, coverAsset?, rows[{key, label, taskId, slotIds[], done, required, synced, state, serialValues[], isMine, assigneeName?}]}` | N |
| GET | `/api/v1/field/tasks/{taskId}` | M49 slot target | assigned | as field-app-1 | R |

**Evidence and serials** (M29, M45–M47, M49, M50, M55) — all R, as field-app-1:
- `POST /api/v1/field/tasks/{taskId}/attempts`
- `POST /api/v1/field/uploads`
- `POST /api/v1/field/uploads/{uploadId}/complete`
- `GET /api/v1/field/uploads/status?clientAssetIds=`
- `POST /api/v1/field/tasks/{taskId}/assets` — 403 `STAGE_CLOSED` / `DEPENDENCY_UNMET`; 202 restricted review
- `GET /api/v1/field/assets/{assetId}` (view mode)
- `POST /api/v1/field/tasks/{taskId}/capture-events` (Retake)
- `GET /api/v1/field/serials/duplicate-check`
- `POST /api/v1/field/tasks/{taskId}/serials` — 409 `DUPLICATE_SERIAL`

**Holds, requests and field hand-off**
| Method | Path | Purpose | Permission / guard | Request → response | Status |
|---|---|---|---|---|---|
| POST | `/api/v1/field/tasks/{taskId}/compliance-holds` | M30 `stage_evidence` | `issues.raise`; assigned; task required and time-sensitive or original missing | `{clientRequestId, reasonCode, details, slotIds[]?, deviceTime, localSearch{originalFound, queueCount}}` → 201 `{issueId, reference, status:"under_assessment", blocksApproval:true, taskStatus:"held"}`; 409 `HOLD_EXISTS{issueId, reference}` / `TASK_COMPLETE{receivedAt}`; 403 `NOT_ASSIGNED_TASK` | N |
| POST | `/api/v1/field/issues/{issueId}/escalations` | M30 `correction_escalation` | `issues.raise`; assignee | `{clientRequestId, reasonCode, details}` → 201 `{holdIssueId, holdReference, status}` | R+ |
| POST | `/api/v1/field/jobs/{jobId}/site-review-requests` | M30 `site_review` | `issues.raise`; assigned | `{clientRequestId, reason, note, fix, checkInClientId}` → 201 `{issueId, reference}` | R |
| POST | `/api/v1/field/signature-requests/{requestId}/issues` | M30 `declaration_issue` / `design_mismatch` | `issues.raise`; signer = caller | `{clientRequestId, type, reason, fields[]?, note}` → 201 `{issueId, reference}` | R |
| GET | `/api/v1/field/issues/{issueId}` | M48 (hold), M35 (re-open) | assignee, raiser or job lead | → field-app-1 body + `{resolution?, resolutionNote?, submissionBlocked, stageLabel, taskLabel, raisedAt, raisedByName, latestResubmission?{attemptLabel, serverReceivedAt, decision, task{label, received, required}}}` | R+ |
| POST | `/api/v1/field/issues/{issueId}/resubmissions` | Response drives M35 | `evidence.resubmit`; assignee | field-app-1 body → 201 `{attemptNo, attemptLabel, issueStatus, taskStatus, reviewer{name}, submittedAt, serverReceivedAt, task{label, received, required}, targetLabel, changeKind}` | R+ |
| GET | `/api/v1/field/jobs/{jobId}/handoff` | M51 | assigned (submit needs the lead) | → `{rows[{key, label, captured, required, synced, heldCount, holdReferences[]}], otherIncomplete[], openCorrections[], holds[], lead{name}, isLead, submittedAt?, review{status, reviewerName?}}` | N |
| POST | `/api/v1/field/jobs/{jobId}/field-submissions` | M51 → M56 | `evidence.capture`; field lead; job in_progress | `{clientSubmissionId, deviceTime, deviceSummary{rows[], queueCount}}` → 201 `{submissionId, submittedAt, jobStatus, review{status, reviewer{name}?}, site{suburb}, heldReferences[]}`; 409 `FIELD_WORK_INCOMPLETE{rows[]}` / `OPEN_CORRECTION{issues[]}` / `ALREADY_SUBMITTED{submittedAt}`; 403 `NOT_FIELD_LEAD` | N |
| GET | `/api/v1/field/jobs/{jobId}/field-submissions/latest` | M56 re-open | assigned | → `{submissionId, submittedAt, site{suburb}, upload, review{status, reviewer{name}?}}` | N |

**Signatures and documents**
| Method | Path | Purpose | Permission / guard | Request → response | Status |
|---|---|---|---|---|---|
| GET | `/api/v1/field/signature-requests/{requestId}` | M44, M53 | signer = caller | → field-app-1 body + `{canSign, blockedReason?}` | R+ |
| POST | `/api/v1/field/signature-requests/{requestId}/signatures` | M44, M53 confirm | `declaration.{designer\|electrician}.sign_self`; credential valid on the installation date; prerequisites met | as field-app-1; 409 `DOCUMENT_CHANGED` / `ALREADY_SIGNED`; 403 `CREDENTIAL_INVALID` / `PREREQUISITES_UNMET` | R+ |
| GET | `/api/v1/field/jobs/{jobId}/customer-signing/link-options` | M37 prefill | `customer_signing.send_link`; assigned | → `{signatureRequestId, customer{name, email?, mobile{e164, display}?}, declarationVersion, unlocked, lockReason?, channels[{value, label, available, unavailableReason?}], ttlOptionsHours[], defaultTtlHours, activeLink?{channel, sentAt, expiresAt}}` | N |
| POST | `/api/v1/field/jobs/{jobId}/customer-signing/links` | M37 send | `customer_signing.send_link`; customer unlocked | `{clientRequestId, signatureRequestId, channel, ttlHours}` → 201 `{sentToMasked{email?, mobile?}, sentAt, expiresAt, status}`; 409 `CUSTOMER_LOCKED{waitingFor[]}` / `DOCUMENT_CHANGED`; 422 `CONTACT_MISSING`; 429 `RATE_LIMITED{retryAfter}`; 503 `PROVIDER_UNAVAILABLE` | R+ |
| GET | `/api/v1/field/jobs/{jobId}/documents?group=` | M36 `DocumentStatusSheet` | assigned; groups visible to the role | → `[{documentId, fileName, versionLabel, sizeBytes, uploadedAt, uploadedByName, scanStatus, reviewStatus, returnReason?, isDefault}]` | N |
| POST | `/api/v1/field/jobs/{jobId}/documents/uploads` | M52 step 1 | `documents.upload`; assigned | `{clientDocumentId, fileName, mimeType, sizeBytes, sha256, group}` → 201 `{uploadId, putUrl, headers, expiresAt}`; 413 / 415; 409 `DUPLICATE_FILE` | N |
| POST | `/api/v1/field/jobs/{jobId}/documents` | M52 step 3 | `documents.upload`; assigned | `{clientDocumentId, uploadId, group, certificateReference?, issueDate?, taskId?}` → 201 `{documentId, fileName, versionLabel, scanStatus, reviewStatus, reviewer{name}?, uploadedAt}`; 422; 409 `CHECKSUM_MISMATCH` | N |
| GET | `/api/v1/field/documents/{documentId}/download-url` | Open a document | role scope; access logged | → `{url, expiresAt}` (5 min) | R |

**Public customer signing** (token; used by Customer mode and `/sign/:token`)
| Method | Path | Purpose | Guard | Request → response | Status |
|---|---|---|---|---|---|
| GET | `/api/v1/signing/{token}` | Load the session; 410 → M54 | valid token (+ session after verification) | as field-app-1 | R |
| POST | `/api/v1/signing/{token}/decline` | M39 | signing session or handover token | `{reasonCode, comment?}` → 204; 410 | R+ |
| POST | `/api/v1/signing/{token}/close` | M41 | token or session | → 204 (idempotent) | R |
| POST | `/api/v1/signing/{token}/renewal-requests` | M54 | any token, even expired; rate-limited | → 202 (no body, whatever the outcome) | R |

**Notifications:** `POST /api/v1/field/notifications/{id}/read` (R), used when M48 is opened from an alert.

**Side effects on the web portals** (owned by company-admin-2):
- review queue items `compliance_hold`, `field_submitted`, `document_review`, `signature_declined`, and renewal requests;
- `/audit-issues` and `/jobs/:jobId/audit` list HOLD and REQ issues;
- `/jobs/:jobId/signatures` reflects link, decline and sign events;
- `/jobs/:jobId/documents` shows the new version as Pending.

---

## Seed data worth reproducing
Illustrative values from M29–M56. They extend the field-app-1 seed for Bayline Solar / SL-1048.
- **Policy:** site radius 50 m; accuracy limit 20 m (configurable pilot values) [BRD p.9].
- **Stage evidence (Leo Chen, 17 Dec 2026, AEDT, all "Inside 50 m", ±6 m):**

| Time | Capture | Distance | Location | Screens |
|---|---|---|---|---|
| 08:37 | start selfie | 18 m | −37.90923, 144.99252 | M45 |
| 09:38 | mid-stage selfie | 18 m | — | M46 |
| 11:06 | completion selfie | 18 m | — | M29 / M47 |

- **Compliance hold:** HOLD-184 • SL-1048 • stage "Mid-installation" • issue "Original unavailable" • details "No synced original appears in the queue." • status Under assessment • Submission Blocked.
- **Offline queue (M31, 11:00):** "Module 06" 10:43 • 18 m Queued; "Site notes" 11:00 • 15 m Queued → "2 originals saved".
- **Invitation (M32):**
  - Leo Chen • Bayline Solar • role Installer • login Mobile app;
  - sample code 472039 (display only; tests use a fixed code through a test-only hook, never a seeded production code);
  - password field shows 12 characters.
- **Contacts (M33):** customer Amelia Park, 0491 570 006 (amelia@example.test). Team: Nina Patel (Company Admin), Eli Walsh (Technician), Zoe Lin (Designer), Jack Smith (Electrician).
- **Technician view (M34, 09:32):** Eli Walsh (EW): Back panel label 1/1; Panel serials 21/22 (red); Inverter label 1/1; Inverter serial 1/1; CTA "Scan panel 22".
- **Correction receipt (M35, 12:18):**
  - "Module 06 has been added to SL-1048.";
  - Battery serials 6/6; Attempt 02; Uploaded at 12:18 AEDT; Assigned reviewer Nina Patel; Decision Pending.
- **Electrical (M36, 13:30):** Jack Smith (JS): Switchboard Complete; Meter box Not required; External COES Pending.
- **COES (M52):** COES-1048.pdf • 1.4 MB • reference DEMO-COES-1048 • issue date 17/12/2026 • group "CES form". C17 later shows it as v2 at 13:38 by Jack Smith, Reviewed, default, with v1 COES-1048-v1.pdf (1.2 MB, 16 Dec 12:02) superseded.
- **Signing link (M37):** Invite Amelia Park • Declaration v2 • Email and SMS • amelia@example.test • 0491 570 006 • Expires after 24 hours (C16: expires 18 Dec • 13:40; signed 13:49).
- **Change request (M39):** reason "Equipment details"; comment "Please check the battery capacity."
- **Declarations:**
  - Zoe Lin, Designer, v2, 13:18 — "I have reviewed the design and equipment configuration against the current installation record."
  - Jack Smith, Electrician, v2, 13:35 — "I have checked the electrical work record and the details entered under my name."
  - Consent text "I consent to sign electronically."
- **Upcoming (M42):**

| Job | Suburb | Visit | Label | Status |
|---|---|---|---|---|
| SL-1052 | Preston | Fri 18 Dec 08:30 | "PV and battery" | Booked |
| SL-1053 | Richmond | Fri 18 Dec 14:00 | "Site check" | Booked |
| SL-1055 | Kew | Sat 19 Dec 09:00 | "Solar PV" | Booked |

- **Completed (M43):**

| Job | Suburb | Date | Type | Status |
|---|---|---|---|---|
| SL-1044 | Brighton | 15 Dec | PV | Exported |
| SL-1037 | Fitzroy | 14 Dec | PV | Approved |
| SL-1032 | St Kilda | 14 Dec | PVB | Approved |

- **PV scan (M49 / M55, 09:32):**
  - Panel 22 of 22; Aurora Works AX-500 / 11 kW DC (22 × 500 W);
  - last serial shown as 250384761029, 18 m, ±6 m, Synced; "22 distinct records match 22 expected units."
  - **Do not seed 250384761029 for panel 22.** It is also battery module 05 (M10/M14) and would contradict the duplicate rules. Seed a distinct panel serial (e.g. 250384770022) and keep the design text illustrative.
- **Inverter (M50):** Kindred Power KP10 • 1 inverter / 10 kW AC • serial KPD-01048 • rows: model label, serial, installed inverter — all 1/1 synced.
- **Hand-off (M51, 12:20):** Installation stages 3/3; Panel serials 22/22; Inverter serials 1/1; Battery modules 6/6; Queued uploads None.
- **Receipt (M56):** SL-1048 • Site Brighton • Upload Complete • Review Pending • Assigned to Nina Patel.
- **Status-bar times** in the mocks (e.g. 10:42 on M52/M56) are static and not seed data.

---

## Open questions / assumptions
**(A)** = an assumption already applied in this spec. Numbering is F2-Qn, to stay distinct from field-app-1's Qn.

1. **F2-Q1 Hold vs field hand-off (A).** An open compliance hold blocks final approval and further capture on the held task. It does not block "Submit field work" (M51). M48 "Submission: Blocked" is read as the task and approval gate. Owner: compliance lead.
2. **F2-Q2 Who assesses holds (A).** Company reviewers with the compliance-escalation permission (C18). Platform staff are not involved. Is a second reviewer needed to mark "eligibility unresolved"?
3. **F2-Q3 Issue references (A).** Separate per-tenant sequences: AUD- (office corrections), HOLD- (compliance holds), REQ- (field and customer requests: site review, declaration issue, design mismatch, customer change). Confirm with company-admin-2, which uses AUD- for all.
4. **F2-Q4 M30 reason lists.** The stage-evidence options ("Original unavailable", "Stage photo not taken", "Original file damaged", "Other") and the per-role declaration reasons are proposals. Details are 10–500 characters. Compliance lead to approve.
5. **F2-Q5 Field lead submits (A).** Only `job_team_member.is_lead` can submit field work. Should technicians be able to submit their own portion separately?
6. **F2-Q6 M51 rows (A).** The design shows five summary rows. Any other incomplete required group is appended as a red row, driven by a new `handoff_group` template field (Super Admin S12). Confirm.
7. **F2-Q7 Red for in-progress technician rows (A).** M34 shows "Panel serials 21/22" in red. Incomplete rows of `time_sensitive` tasks (labels only accessible before mounting) are red; other incomplete rows are blue. Confirm the `time_sensitive` flag per task code.
8. **F2-Q8 PV scan flow (A).** Each PV scan saves immediately and shows M55, with "Scan panel {next}" and an added "Rescan this panel" link. Battery scans keep the M14 confirm step (field-app-1). Is one confirm-before-save flow preferred for both?
9. **F2-Q9 Duplicate across categories.** The sample reuses 250384761029 for panel 22 and battery module 05. The unique index is per product, so this is allowed technically. Should a same-job, cross-model repeat raise a review flag?
10. **F2-Q10 Recipient contacts (A).** M37 shows the customer's email and mobile read-only from the customer record. Field users cannot redirect a link to another address, because the customer OTP goes to the same contact. Corrections go through the office. Confirm.
11. **F2-Q11 Link validity and resend.** Options 24 h / 48 h / 72 h / 7 days, default 24 h; resend limit 5 per hour. Can field users resend after a decline, or only the office after the correction? Assumed: either, once the declaration is current.
12. **F2-Q12 Decline outcome (A).** A customer decline revokes the token and creates a REQ issue in the review queue. If no change is needed, the office (or the installer) sends a new link for the same declaration version.
13. **F2-Q13 Clearing a signature (A).** Returning from M38 / M40 resets the consent checkbox to unticked, so the signer re-affirms consent. Confirm.
14. **F2-Q14 Professional declaration widget (A).**
    - M44 / M53 lack the "Sign below / Clear" row that M18 has; it is added, since the widget is shared.
    - The date line uses "17 December 2026" on M44 / M53 but "17 Dec 2026" on M18. Recommendation: the short form for staff and the long form for customers.
15. **F2-Q15 Electrician prerequisites (A).** Signing needs the template's prerequisite tasks (e.g. ARR-03 switchboard) but not the COES upload. Confirm against SIG-03 "Applicable work checked".
16. **F2-Q16 COES uploads.**
    - Accepted types PDF / JPG / PNG, ≤ 25 MB, picked from device files.
    - Should camera document scanning be allowed?
    - Which roles may choose "STC form"?
    - A field upload never becomes the default version until the reviewer accepts it (A).
17. **F2-Q17 COES issue date (A).** The date cannot be in the future. A date before the installation date only warns, because of the sample v1 dated 16 Dec. Confirm with Energy Safe Victoria guidance [BRD p.17 [3]].
18. **F2-Q18 Team phone sharing (A).** Team members' numbers on M33 are hidden unless the company enables `field.share_team_phone` (default off). The customer's number needs `contacts.assigned_job.read`. Owner: Privacy.
19. **F2-Q19 Activation without a link (A).** Manual mode (email or mobile + code) supports users who install the app after tapping the invitation. Existing users joining a second company use "Accept invitation" with their current password. Confirm cross-company membership (field-app-1 Q2).
20. **F2-Q20 Password policy (A).** At least 12 characters, a breached-password check and no email name. Is MFA needed for field users? The BRD requires MFA for administrators only [BRD p.14].
21. **F2-Q21 Prepare offline scope (A).** Up to 10 upcoming jobs in the next 7 days. Packages contain no original photos. Should it be Wi-Fi only?
22. **F2-Q22 Completed list horizon (A).** 30 days, with no customer names. The read-only job view is online only. Confirm retention for field devices [BRD p.14 Privacy].
23. **F2-Q23 Assigned reviewer.** M35 and M56 show "Nina Patel". A new `job.reviewer_user_id`, defaulting to a company setting, is proposed. The company-admin job wizard (C07/C08) would need a "Reviewer" field. Confirm the owner.
24. **F2-Q24 Renewal request on M54 (A).** It always returns the same confirmation, whatever the token state. It notifies the lead installer and the company only for unsigned requests on active jobs, and never resends automatically. Limit: 3 per token per day.
25. **F2-Q25 Permission catalogue.** The field-app-1 keys used here must be mapped to the company-admin-3 catalogue (table §0.3). `issues.raise` and `contacts.assigned_job.read` have no equivalent there yet.
26. **F2-Q26 Status naming.** Job status `checks` / `rework` (field-app-1) vs `in_review` / `correction_needed` (company-admin-2), and `issue` vs `review_issue`, need one canonical enum and table name before migrations.
27. **F2-Q27 Stage labels.** "Mid-installation" (M30) comes from a new `stage_label` on the task definition. The BRD names the stages "Arrival, Site baseline, PV and inverter, Mid-installation, Battery branch, Completion" [BRD p.8], while the task matrix uses "Installation" and "Storage". Pick one set of labels.
28. **F2-Q28 Prototype-only controls not built.**
    - M37 "Preview expired link".
    - Demo hrefs: M33 team rows to other people's screens, M42 → M13, M43 self-link, and camera side buttons → M26 / M09.
29. **F2-Q29 M41 handover exit (A).** The installer-only "Return to app" link (field-app-1) is the only way out of Customer mode. Confirm it is acceptable on the customer-facing screen.
30. **F2-Q30 Tab counts (A).** "Today {n}" shows on all three Jobs tabs for a stable label. M42 and M43 omit the count in the design.
