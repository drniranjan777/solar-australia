import 'dart:convert';
import 'dart:typed_data';

import 'field_fixtures.dart';

/// Answers of the wave 4b endpoints in the exact shape of
/// `docs/contracts/field-api.md`. Every function takes the fields a test wants
/// to change in [overrides].

/// Starts like a PDF; `FakePdfRenderer` opens it.
final Uint8List testPdf = Uint8List.fromList(utf8.encode('%PDF-1.7 test document'));

const Map<String, Object?> testMinInk = {
  'minStrokes': 2,
  'minPathPx': 150,
  'minBoxWidthPx': 40,
  'minBoxHeightPx': 20,
};

const String siteZone = 'Australia/Melbourne';

Map<String, Object?> issueJson([Map<String, Object?> overrides = const {}]) => {
      'issueId': 'issue-1',
      'reference': 'REQ-0042',
      'type': 'correction',
      'status': 'open',
      'jobId': jobId,
      'jobNumber': 'SL-1048',
      'taskId': null,
      'slotId': null,
      'slotIds': <String>[],
      'targetLabel': 'Panel 05 serial',
      'reasonCode': 'serial_unreadable',
      'reasonLabel': 'Serial cannot be read',
      'instructions': 'Scan the label again without glare.',
      'requestedBy': {'name': 'Mia Hart'},
      'requestedAt': '2026-12-17T01:10:00.000Z',
      'assignee': {'name': 'Leo Chen'},
      'dueAt': '2026-12-18T06:00:00.000Z',
      'countLabel': 'Accepted serials',
      'acceptedCount': 21,
      'requiredCount': 22,
      'returnedAttemptNo': 1,
      'correctionPolicy': 'serial_correction',
      'reviewer': {'firstName': 'Mia'},
      'resolution': null,
      'resolutionNote': null,
      'submissionBlocked': true,
      'stageLabel': 'Arrival',
      'taskLabel': 'Panel serials',
      'raisedAt': '2026-12-17T01:10:00.000Z',
      'raisedByName': 'Mia Hart',
      'canAct': true,
      'latestResubmission': null,
      ...overrides,
    };

Map<String, Object?> issueRowOf(Map<String, Object?> issue) => {
      for (final key in const [
        'issueId', 'reference', 'type', 'jobNumber', 'jobId', 'targetLabel', 'reasonLabel', 'dueAt', 'status', //
      ])
        key: issue[key],
      'overdue': false,
    };

Map<String, Object?> resubmissionJson([Map<String, Object?> overrides = const {}]) => {
      'attemptNo': 2,
      'attemptLabel': '02',
      'issueStatus': 'resubmitted',
      'taskStatus': 'submitted',
      'reviewer': {'name': 'Mia Hart'},
      'submittedAt': '2026-12-17T02:20:00.000Z',
      'serverReceivedAt': '2026-12-17T02:20:01.000Z',
      'task': {'label': 'Panel serials', 'received': 22, 'required': 22},
      'targetLabel': 'Panel 05 serial',
      ...overrides,
    };

Map<String, Object?> signerJson(
  String role,
  String name, {
  String status = 'awaiting',
  bool isCurrentUser = false,
  String? requestId,
  String? reason,
}) =>
    {
      'requestId': requestId,
      'role': role,
      'roleLabel': '${role[0].toUpperCase()}${role.substring(1)}',
      'signerName': name,
      'status': status,
      'signedAt': status == 'signed' ? '2026-12-17T02:04:00.000Z' : null,
      'channel': status == 'signed' ? 'app' : null,
      'linkExpiresAt': null,
      'isCurrentUser': isCurrentUser,
      'reason': reason,
    };

Map<String, Object?> jobSignaturesJson([Map<String, Object?> overrides = const {}]) => {
      'declarationVersion': 2,
      'jobVersion': 3,
      'jobNumber': 'SL-1048',
      'signedCount': 2,
      'requiredCount': 4,
      'signers': [
        signerJson('installer', 'Leo Chen', isCurrentUser: true, requestId: 'request-1'),
        signerJson('designer', 'Zoe Lin', status: 'signed', requestId: 'request-2'),
        signerJson('electrician', 'Jack Smith', status: 'signed', requestId: 'request-3'),
        signerJson('customer', 'Amelia Park', status: 'blocked', requestId: 'request-4'),
      ],
      'customer': customerJson(),
      'timezone': siteZone,
      ...overrides,
    };

Map<String, Object?> customerJson([Map<String, Object?> overrides = const {}]) => {
      'name': 'Amelia Park',
      'requestId': 'request-4',
      'unlocked': false,
      'lockReason': 'Waiting for: Installer.',
      'exceptionApproved': null,
      'activeLink': null,
      ...overrides,
    };

Map<String, Object?> signatureRequestJson([Map<String, Object?> overrides = const {}]) => {
      'requestId': 'request-1',
      'jobId': jobId,
      'timezone': siteZone,
      'minInk': testMinInk,
      'role': 'installer',
      'roleLabel': 'Installer',
      'signerName': 'Leo Chen',
      'jobNumber': 'SL-1048',
      'jobName': 'Linden Road solar',
      'declarationVersion': 2,
      'wordingVersion': 1,
      'declarationText': 'Test declaration wording.',
      'consentText': 'Test consent wording.',
      'consentTextVersion': 4,
      'documentHash': 'a' * 64,
      'status': 'requested',
      'credential': {'number': 'A1234567', 'validTo': '2027-06-30', 'status': 'verified'},
      'canSign': true,
      'blockedReason': null,
      'signedAt': null,
      ...overrides,
    };

Map<String, Object?> designReviewJson([Map<String, Object?> overrides = const {}]) => {
      'jobId': jobId,
      'jobNumber': 'SL-1048',
      'designer': {'userId': 'user-2', 'name': 'Zoe Lin'},
      'panelLines': [
        {'qty': 22, 'w': 500},
      ],
      'dcKw': '11.00',
      'inverterAcKw': '10.00',
      'hasStorage': true,
      'batteryUsableKwh': '30.00',
      'jobVersion': 3,
      'designDocument': {
        'id': 'design-1',
        'fileName': 'Design-1048.pdf',
        'versionLabel': 'v2',
        'uploadedAt': '2026-12-10T02:00:00.000Z',
        'sizeBytes': 1400000,
      },
      'signatureRequestId': 'request-2',
      'status': 'requested',
      'reSignRequired': false,
      'openMismatchReference': null,
      ...overrides,
    };

Map<String, Object?> linkOptionsJson([Map<String, Object?> overrides = const {}]) => {
      'signatureRequestId': 'request-4',
      'jobNumber': 'SL-1048',
      'declarationVersion': 2,
      'status': 'requested',
      'recipient': {
        'name': 'Amelia Park',
        'email': 'a•••@example.test',
        'mobile': null,
        'mobileDisplay': '0491 ••• 006',
      },
      'channels': [
        {'value': 'email_and_sms', 'label': 'Email and SMS', 'available': true, 'unavailableReason': null},
        {'value': 'email', 'label': 'Email', 'available': true, 'unavailableReason': null},
        {'value': 'sms', 'label': 'SMS', 'available': true, 'unavailableReason': null},
      ],
      'defaultChannel': 'email_and_sms',
      'ttlOptionsHours': [24, 48, 72],
      'defaultTtlHours': 24,
      'activeLink': null,
      'unlocked': true,
      'lockReason': null,
      'waitingFor': <String>[],
      'timezone': siteZone,
      ...overrides,
    };

Map<String, Object?> activeLinkJson({String mode = 'remote'}) => {
      'channel': 'email',
      'sentAt': '2026-12-17T02:40:00.000Z',
      'expiresAt': '2026-12-18T02:40:00.000Z',
      'sentToEmailMasked': 'a•••@example.test',
      'sentToMobileMasked': null,
      'mode': mode,
    };

Map<String, Object?> sentLinkJson() => {
      'sentToEmailMasked': 'a•••@example.test',
      'sentToMobileMasked': '0491 ••• 006',
      'sentAt': '2026-12-17T02:40:00.000Z',
      'expiresAt': '2026-12-18T02:40:00.000Z',
      'status': 'link_sent',
    };

/// The customer's session, ready to sign.
Map<String, Object?> signingViewJson([Map<String, Object?> overrides = const {}]) => {
      'state': 'ready',
      'mode': 'handover',
      'tenantTradingName': 'Bayline Solar',
      'requiresVerification': false,
      'verificationChannels': <Object?>[],
      'resendAvailableAt': null,
      'codeSendsLeft': null,
      'codeSentTo': null,
      'expiresAt': '2026-12-17T03:19:00.000Z',
      'idleMinutes': 5,
      'signerFirstName': 'Amelia',
      'signerName': 'Amelia Park',
      'jobName': 'Linden Road solar',
      'jobNumber': 'SL-1048',
      'customerName': 'Amelia Park',
      'addressShort': '18 Linden Rd, Brighton',
      'hasSolar': true,
      'hasStorage': true,
      'solarKw': '11.00',
      'storageKwh': '30.00',
      'installationDate': '2026-12-17',
      'equipment': ['22 × 500 W panels'],
      'declaration': {
        'version': 2,
        'wordingVersion': 1,
        'summaryText': 'Test customer declaration wording.',
        'consentText': 'Test customer consent wording.',
        'consentTextVersion': 5,
        'documentHash': 'b' * 64,
        'hasFullDocument': true,
      },
      'privacyNotice': {'title': 'Privacy', 'body': 'Test privacy notice.', 'versionNo': 1},
      'declineReasons': [
        {'code': 'customer_details', 'label': 'My details'},
        {'code': 'other', 'label': 'Something else'},
      ],
      'locked': false,
      'minInk': testMinInk,
      'timezone': siteZone,
      ...overrides,
    };

/// After signing, declining or closing nothing about the job is disclosed.
Map<String, Object?> endedSigningViewJson(String state) => signingViewJson({
      'state': state,
      for (final key in const [
        'signerFirstName', 'signerName', 'jobName', 'jobNumber', 'customerName', 'addressShort', 'solarKw', //
        'storageKwh', 'installationDate', 'declaration', 'privacyNotice', 'minInk', 'timezone',
      ])
        key: null,
      'hasSolar': false,
      'hasStorage': false,
      'equipment': <String>[],
      'declineReasons': <Object?>[],
    });

Map<String, Object?> customerSignatureJson([Map<String, Object?> overrides = const {}]) => {
      'reference': 'SL-1048',
      'signedAt': '2026-12-17T02:49:00.000Z',
      'signedAtLocal': '17 Dec 2026 • 13:49 AEDT',
      'declarationVersion': 2,
      'copySentToMasked': 'a•••@example.test',
      'signerFirstName': 'Amelia',
      ...overrides,
    };

Map<String, Object?> handoffRowJson(
  String key,
  String label, {
  int captured = 1,
  int required = 1,
  int? synced,
  List<String> holds = const [],
}) =>
    {
      'key': key,
      'label': label,
      'captured': captured,
      'required': required,
      'synced': synced ?? captured,
      'heldCount': holds.length,
      'holdReferences': holds,
    };

Map<String, Object?> handoffJson([Map<String, Object?> overrides = const {}]) => {
      'rows': [
        handoffRowJson('installation_stages', 'Installation stages', captured: 12, required: 12),
        handoffRowJson('panel_serials', 'Panel serials', captured: 22, required: 22),
      ],
      'otherIncomplete': <Object?>[],
      'openCorrections': <Object?>[],
      'holds': <Object?>[],
      'lead': {'userId': 'user-1', 'name': 'Leo Chen'},
      'isLead': true,
      'checkedIn': true,
      'canSubmit': true,
      'blockedReasons': <String>[],
      'submittedAt': null,
      'review': {'status': 'not_submitted', 'reviewerName': null},
      'materialVersion': 3,
      ...overrides,
    };

Map<String, Object?> submissionJson([Map<String, Object?> overrides = const {}]) => {
      'submissionId': 'submission-1',
      'submittedAt': '2026-12-17T04:12:00.000Z',
      'submittedLocal': '17 Dec 2026 • 15:12 AEDT',
      'jobStatus': 'field_submitted',
      'materialVersion': 3,
      'review': {'status': 'waiting', 'reviewerName': 'Mia Hart'},
      'suburb': 'Brighton',
      'heldReferences': <String>[],
      'rows': [handoffRowJson('installation_stages', 'Installation stages', captured: 12, required: 12)],
      'replayed': false,
      ...overrides,
    };

Map<String, Object?> jobDocumentJson([Map<String, Object?> overrides = const {}]) => {
      'documentId': 'document-1',
      'group': 'coes',
      'fileName': 'COES-1048.pdf',
      'versionLabel': 'v1',
      'sizeBytes': 1400000,
      'uploadedAt': '2026-12-17T02:38:00.000Z',
      'uploadedByName': 'Jack Smith',
      'scanStatus': 'clean',
      'reviewStatus': 'pending',
      'displayState': 'pending',
      'returnReason': null,
      'isDefault': false,
      ...overrides,
    };

Map<String, Object?> documentReceiptJson({String fileName = 'COES-1048.pdf', String versionLabel = 'v1'}) => {
      'documentId': 'document-1',
      'fileName': fileName,
      'versionLabel': versionLabel,
      'scanStatus': 'pending',
      'reviewStatus': 'pending',
      'reviewer': {'name': 'Mia Hart'},
      'uploadedAt': '2026-12-17T02:38:00.000Z',
    };
