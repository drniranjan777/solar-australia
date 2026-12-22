/// Field API bodies in their real response shapes
/// (`backend/src/modules/field/dto/field.response.ts`), for tests only.
library;

/// Job SL-1048 of the design, with its confirmed pin.
const String jobId = '11111111-1111-4111-8111-000000001048';
const String companyTimezone = 'Australia/Melbourne';
const double pinLat = -37.9056;
const double pinLng = 144.9942;

/// About 18.5 m north of the pin.
const double nearLat = pinLat + 0.0001667;

/// About 130 m north of the pin.
const double farLat = pinLat + 0.00117;

/// Deterministic UUIDs: `taskId('ARR-02')`.
String taskId(String code) => _uuid('2', code);
String slotId(String code, int slotNo) => _uuid('3', '$code/$slotNo');
String lineId(String category) => _uuid('4', category);

String _uuid(String group, String name) {
  var hash = 17;
  for (final unit in name.codeUnits) {
    hash = (hash * 31 + unit) & 0xFFFFFFFFFF;
  }
  return '${group * 8}-${group * 4}-4${group * 3}-8${group * 3}-${hash.toRadixString(16).padLeft(12, '0')}';
}

Map<String, Object?> chipJson({
  String code = 'in_progress',
  String label = 'In progress',
  String tone = 'b',
  String icon = 'circle-dot',
}) =>
    {'code': code, 'label': label, 'tone': tone, 'icon': icon};

Map<String, Object?> addressJson() => {
      'line': '18 Linden Road, Brighton',
      'full': '18 Linden Road, Brighton VIC 3186',
      'street': '18 Linden Road',
      'suburb': 'Brighton',
      'state': 'VIC',
      'postcode': '3186',
    };

Map<String, Object?> visitJson({String startsAt = '2026-12-16T21:00:00.000Z', String startLocal = '08:00 AEDT'}) => {
      'visitId': '55555555-5555-4555-8555-000000000001',
      'visitType': 'installation',
      'label': 'Installation',
      'startsAt': startsAt,
      'endsAt': '2026-12-17T05:00:00.000Z',
      'startLocal': startLocal,
      'status': 'scheduled',
    };

Map<String, Object?> policyJson({double radiusM = 100, double accuracyLimitM = 25, double maxFixAgeS = 30}) =>
    {'radiusM': radiusM, 'accuracyLimitM': accuracyLimitM, 'maxFixAgeS': maxFixAgeS};

Map<String, Object?> slotJson(
  String code,
  int slotNo, {
  String? label,
  String state = 'missing',
  String applicability = 'required',
  String? equipmentLineId,
  String? serialValue,
  String? assetId,
}) =>
    {
      'slotId': slotId(code, slotNo),
      'slotNo': slotNo,
      'label': label ?? '',
      'equipmentLineId': equipmentLineId,
      'unitNo': null,
      'moduleNo': null,
      'subjectMemberId': null,
      'applicability': applicability,
      'state': state,
      'assetId': assetId,
      'serialId': null,
      'serialValue': serialValue,
    };

Map<String, Object?> taskJson(
  String code, {
  required String label,
  String stage = 'arrival',
  int displayOrder = 10,
  String evidenceType = 'photo',
  String correctionPolicy = 'retake_any_time',
  bool timeSensitive = false,
  String? cameraDefault = 'rear',
  String? groupCode,
  String? groupLabel,
  String handoffGroup = 'field',
  String applicability = 'required',
  String? notRequiredReason,
  int? requiredQuantity,
  int received = 0,
  String status = 'not_started',
  List<String> dependsOn = const [],
  bool isMine = true,
  String? equipmentLineId,
  String? stageClosedAt,
  Map<String, Object?>? openIssue,
  List<Map<String, Object?>>? slots,
}) {
  final list = slots ?? (evidenceType == 'location' ? <Map<String, Object?>>[] : [slotJson(code, 1, label: label)]);
  return {
    'taskId': taskId(code),
    'code': code,
    'label': label,
    'stage': stage,
    'stageLabel': null,
    'displayOrder': displayOrder,
    'evidenceType': evidenceType,
    'instruction': 'Keep the whole subject in the frame.',
    'cameraDefault': cameraDefault,
    'correctionPolicy': correctionPolicy,
    'timeSensitive': timeSensitive,
    'locationPolicy': {...policyJson(), 'required': true},
    'acceptsBarcode': evidenceType == 'serial_scan',
    'groupCode': groupCode,
    'groupLabel': groupLabel,
    'handoffGroup': handoffGroup,
    'applicability': applicability,
    'notRequiredReason': notRequiredReason,
    'requiredQuantity': requiredQuantity ?? (applicability == 'required' ? (list.isEmpty ? 1 : list.length) : 0),
    'received': received,
    'acceptedQuantity': 0,
    'status': status,
    'state': 'not_started',
    'lockedReason': null,
    'dependsOn': [for (final c in dependsOn) taskId(c)],
    'assigneeMemberId': null,
    'assigneeName': isMine ? 'Leo Chen' : 'Ravi Shah',
    'subjectMemberId': null,
    'equipmentLineId': equipmentLineId,
    'dueAt': null,
    'stageClosedAt': stageClosedAt,
    'isMine': isMine,
    'canCapture': isMine,
    'captureBlockedReason': null,
    'openIssue': openIssue,
    'slots': list,
  };
}

Map<String, Object?> issueRefJson({String kind = 'correction', String status = 'open'}) => {
      'issueId': '66666666-6666-4666-8666-000000000001',
      'reference': 'COR-0007',
      'kind': kind,
      'status': status,
    };

/// Check-in, selfie, property photo, five battery serials and two panel serials.
List<Map<String, Object?>> defaultTasks() => [
      taskJson('CHK-01', label: 'Site check-in', displayOrder: 10, evidenceType: 'location', cameraDefault: null),
      taskJson(
        'ARR-01',
        label: 'Start selfie',
        displayOrder: 20,
        evidenceType: 'selfie',
        cameraDefault: 'front',
        correctionPolicy: 'retake_current_stage',
        timeSensitive: true,
        dependsOn: ['CHK-01'],
      ),
      taskJson('ARR-02', label: 'Property photo', displayOrder: 30, dependsOn: ['CHK-01']),
      taskJson(
        'BAT-03',
        label: 'Battery serials',
        stage: 'storage',
        displayOrder: 40,
        evidenceType: 'serial_scan',
        correctionPolicy: 'serial_correction',
        equipmentLineId: lineId('battery'),
        slots: [for (var i = 1; i <= 5; i++) slotJson('BAT-03', i, label: 'Module $i', equipmentLineId: lineId('battery'))],
      ),
      taskJson(
        'PV-04',
        label: 'Panel serials',
        stage: 'installation',
        displayOrder: 50,
        evidenceType: 'serial_scan',
        correctionPolicy: 'serial_correction',
        equipmentLineId: lineId('panel'),
        slots: [for (var i = 1; i <= 2; i++) slotJson('PV-04', i, label: 'Panel $i', equipmentLineId: lineId('panel'))],
      ),
    ];

Map<String, Object?> equipmentJson(String category) => {
      'equipmentLineId': lineId(category),
      'lineNo': switch (category) { 'panel' => 1, 'inverter' => 2, _ => 3 },
      'category': category,
      'brand': switch (category) { 'panel' => 'Jinko Solar', 'inverter' => 'Sungrow', _ => 'BYD' },
      'model': switch (category) { 'panel' => 'Tiger Neo 440', 'inverter' => 'SH10RT', _ => 'Battery-Box HVM' },
      'quantity': category == 'panel' ? 2 : 1,
      'panelW': category == 'panel' ? 440 : null,
      'acKw': category == 'inverter' ? 10 : null,
      'usableKwh': category == 'battery' ? 13.8 : null,
      'nominalKwh': category == 'battery' ? 14.1 : null,
      'moduleCount': category == 'battery' ? 5 : null,
      'serialUnit': category == 'battery' ? 'module' : 'unit',
      'serialPattern': category == 'battery' ? r'^BYD[0-9]{6}$' : null,
    };

/// `FieldJobDetail`.
Map<String, Object?> jobJson({
  String id = jobId,
  String jobNumber = 'SL-1048',
  String status = 'in_progress',
  bool readOnly = false,
  bool isLead = true,
  bool withPin = true,
  bool canSeeContacts = true,
  int packageVersion = 7,
  int materialVersion = 3,
}) =>
    {
      'jobId': id,
      'jobNumber': jobNumber,
      'name': 'Linden Road solar',
      'jobType': 'PVB',
      'jobTypeLabel': 'Solar and battery',
      'status': status,
      'fieldStatus': chipJson(),
      'readOnly': readOnly,
      'materialVersion': materialVersion,
      'packageVersion': packageVersion,
      'template': {
        'templateVersionId': '77777777-7777-4777-8777-000000000001',
        'label': 'PV and battery',
        'versionNo': 4,
      },
      'installationDate': '2026-12-17',
      'visit': visitJson(),
      'site': {
        'siteId': '88888888-8888-4888-8888-000000000001',
        'address': addressJson(),
        'timezone': companyTimezone,
        'pin': withPin
            ? {
                'pinVersionId': '99999999-9999-4999-8999-000000000002',
                'versionNo': 2,
                'lat': pinLat,
                'lng': pinLng,
                'confirmedAt': '2026-12-10T00:00:00.000Z',
              }
            : null,
        'accessNote': 'Side gate is unlocked.',
      },
      'system': {
        'dcKw': 0.88,
        'acKw': 10,
        'batteryUsableKwh': 13.8,
        'batteryNominalKwh': 14.1,
        'panelCount': 2,
        'inverterCount': 1,
        'batteryModuleCount': 5,
      },
      'team': [
        {
          'userId': 'user-1',
          'memberId': 'member-1',
          'name': 'Leo Chen',
          'initials': 'LC',
          'jobRoles': ['installer'],
          'roleLabel': 'Installer',
          'isLead': isLead,
        },
      ],
      'customerName': 'Amelia Hart',
      'notes': null,
      'myRoles': ['installer'],
      'isLead': isLead,
      'progress': {'complete': 0, 'applicable': 5, 'percent': 0},
      'nextAction': {'type': 'check_in', 'label': 'Check in on site', 'taskId': null, 'issueId': null},
      'permissions': {
        'canCheckIn': true,
        'canCapture': true,
        'canRaiseIssue': true,
        'canSign': true,
        'canSubmit': isLead,
        'canSeeContacts': canSeeContacts,
      },
    };

/// `GET /field/jobs/{id}/package`.
Map<String, Object?> packageJson({
  Map<String, Object?>? job,
  List<Map<String, Object?>>? tasks,
  List<Map<String, Object?>>? equipment,
  List<Map<String, Object?>> knownSerials = const [],
  List<Map<String, Object?>> myIssues = const [],
  List<Map<String, Object?>> signatures = const [],
  String etag = '"pkg-7"',
}) {
  final detail = job ?? jobJson();
  return {
    'schemaVersion': 1,
    'packageVersion': detail['packageVersion'],
    'materialVersion': detail['materialVersion'],
    'etag': etag,
    'generatedAt': '2026-12-16T20:00:00.000Z',
    'job': detail,
    'captureDefaults': {...policyJson(), 'clockDriftToleranceS': 120, 'distanceMismatchM': 50},
    'equipment': equipment ?? [equipmentJson('panel'), equipmentJson('inverter'), equipmentJson('battery')],
    'tasks': tasks ?? defaultTasks(),
    'knownSerials': knownSerials,
    'myIssues': myIssues,
    'signatures': signatures,
  };
}

/// `GET /field/jobs` row.
Map<String, Object?> jobListItemJson({
  String id = jobId,
  String jobNumber = 'SL-1048',
  int packageVersion = 7,
  Map<String, Object?>? visit,
  String? submittedAt,
  Map<String, Object?>? fieldStatus,
}) =>
    {
      'jobId': id,
      'jobNumber': jobNumber,
      'name': 'Linden Road solar',
      'visit': visit ?? visitJson(),
      'installationDate': '2026-12-17',
      'address': addressJson(),
      'jobType': 'PVB',
      'jobTypeLabel': 'Solar and battery',
      'customerName': 'Amelia Hart',
      'status': 'in_progress',
      'fieldStatus': fieldStatus ?? chipJson(),
      'progress': {'complete': 1, 'applicable': 5, 'percent': 20},
      'packageVersion': packageVersion,
      'materialVersion': 3,
      'submittedAt': submittedAt,
    };

Map<String, Object?> jobListJson(List<Map<String, Object?>> items, {String? nextCursor}) =>
    {'items': items, 'today': '2026-12-17', 'nextCursor': nextCursor};

/// `GET /field/home`.
Map<String, Object?> homeJson({
  int jobsToday = 2,
  int openCorrections = 1,
  int unread = 3,
  bool withPriority = true,
  Map<String, Object?>? status,
  Map<String, Object?>? nextAction,
}) =>
    {
      'date': '2026-12-17',
      'timezone': companyTimezone,
      'user': {'firstName': 'Leo'},
      'counts': {'jobsToday': jobsToday, 'openCorrections': openCorrections, 'unreadNotifications': unread},
      'priority': withPriority
          ? {
              'jobId': jobId,
              'jobNumber': 'SL-1048',
              'name': 'Linden Road solar',
              'address': addressJson(),
              'status': status ?? chipJson(code: 'correction', label: 'Correction needed', tone: 'r', icon: 'alert-circle'),
              'progress': {'complete': 9, 'applicable': 10, 'percent': 90},
              'nextAction': nextAction ??
                  {'type': 'capture', 'label': 'Capture Property photo', 'taskId': taskId('ARR-02'), 'issueId': null},
              'visit': visitJson(),
            }
          : null,
      'upNext': [
        {
          'jobId': '11111111-1111-4111-8111-000000001046',
          'jobNumber': 'SL-1046',
          'street': 'Cypress Road',
          'suburb': 'Kew',
          'startsAt': '2026-12-17T03:30:00.000Z',
          'startLocal': '17 Dec • 14:30 AEDT',
          'visitLabel': 'PV inspection',
        },
      ],
    };

/// `GET /field/jobs/{id}/contacts`.
Map<String, Object?> contactsJson() => {
      'job': {'jobNumber': 'SL-1048', 'name': 'Linden Road solar', 'suburb': 'Brighton', 'state': 'VIC'},
      'customer': {
        'name': 'Amelia Hart',
        'phone': {'e164': '+61400000001', 'display': '0400 000 001'},
        'callable': true,
      },
      'companyContact': _personJson('user-9', 'Maya Reid', 'Operations'),
      'team': [_personJson('user-1', 'Leo Chen', 'Installer', lead: true), _personJson('user-2', 'Ravi Shah', 'Technician')],
    };

Map<String, Object?> _personJson(String id, String name, String role, {bool lead = false}) => {
      'userId': id,
      'name': name,
      'initials': name.split(' ').map((w) => w[0]).join(),
      'roleLabel': role,
      'phone': {'e164': '+61400000002', 'display': '0400 000 002'},
      'isLead': lead,
      'assignmentSummary': ['Arrival evidence'],
      'dueAt': null,
    };

/// One item of `GET /field/notifications`.
Map<String, Object?> notificationJson(
  String id, {
  String title = 'Battery serials returned',
  String? body = 'Module 5 is out of focus',
  String severity = 'critical',
  String category = 'tasks',
  String createdAt = '2026-12-16T22:10:00.000Z',
  String? readAt,
  String? jobRef = jobId,
}) =>
    {
      'id': id,
      'type': 'issue.correction_requested',
      'category': category,
      'title': title,
      'body': body,
      'severity': severity,
      'reference': 'COR-0007',
      'link': null,
      'entityType': 'review_issue',
      'entityId': issueRefJson()['issueId'],
      'jobId': jobRef,
      'requiresAction': true,
      'actionState': 'open',
      'readAt': readAt,
      'createdAt': createdAt,
    };

Map<String, Object?> notificationPageJson(List<Map<String, Object?>> items) => {
      'items': items,
      'page': 1,
      'pageSize': 50,
      'total': items.length,
      'unreadCount': items.where((i) => i['readAt'] == null).length,
    };

/// `GET /field/me`.
Map<String, Object?> profileJson({
  List<Map<String, Object?>>? credentials,
  bool credentialsRequired = true,
  String credentialStatus = 'verified',
  Map<String, Object?> settings = const {},
}) =>
    {
      'credentials': credentials ?? [credentialJson()],
      'credentialsRequired': credentialsRequired,
      'credentialStatus': credentialStatus,
      'credentialExpiresOn': null,
      'settings': {
        'offlineSessionMaxHours': 72,
        'localPurgeDays': 14,
        'upcomingDays': 14,
        'completedDays': 30,
        'prepareOfflineMaxJobs': 10,
        'minAppVersion': null,
        ...settings,
      },
      'locationNotice': {'version': '1'},
    };

Map<String, Object?> credentialJson({
  String id = 'credential-1',
  String typeLabel = 'SAA installer accreditation',
  String status = 'verified',
  String? validTo = '2027-09-18',
}) =>
    {
      'credentialId': id,
      'type': 'cec_installer',
      'typeLabel': typeLabel,
      'number': 'DEMO-0192',
      'scopeLabel': 'PV and storage',
      'state': null,
      'validTo': validTo,
      'status': status,
    };
