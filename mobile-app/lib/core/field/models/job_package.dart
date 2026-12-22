import 'package:flutter/foundation.dart';

import '../../network/json_reader.dart';
import '../../theme/solara_tokens.dart';
import 'field_job.dart';

export 'field_job.dart';

/// Typed view of `GET /field/jobs/{id}/package` (docs/contracts/field-api.md).
/// Policy numbers come from here; the app has no defaults of its own.

/// Location limits applied to a task or check-in.
@immutable
class LocationPolicy {
  const LocationPolicy({required this.radiusM, required this.accuracyLimitM, required this.maxFixAgeS, this.required = true});

  factory LocationPolicy.fromJson(Map<String, Object?> json) => LocationPolicy(
        radiusM: json.requireDouble('radiusM'),
        accuracyLimitM: json.requireDouble('accuracyLimitM'),
        maxFixAgeS: json.requireDouble('maxFixAgeS'),
        required: json.optBool('required', fallback: true),
      );

  final double radiusM;
  final double accuracyLimitM;
  final double maxFixAgeS;
  final bool required;
}

@immutable
class CaptureDefaults {
  const CaptureDefaults({required this.location, required this.clockDriftToleranceS, required this.distanceMismatchM});

  factory CaptureDefaults.fromJson(Map<String, Object?> json) => CaptureDefaults(
        location: LocationPolicy.fromJson(json),
        clockDriftToleranceS: json.requireDouble('clockDriftToleranceS'),
        distanceMismatchM: json.requireDouble('distanceMismatchM'),
      );

  final LocationPolicy location;
  final double clockDriftToleranceS;
  final double distanceMismatchM;
}

enum EquipmentCategory {
  panel,
  inverter,
  battery,
  other;

  static EquipmentCategory parse(String? value) => values.firstWhere((v) => v.name == value, orElse: () => other);
}

@immutable
class EquipmentLine {
  const EquipmentLine({
    required this.equipmentLineId,
    required this.lineNo,
    required this.category,
    required this.brand,
    required this.model,
    required this.quantity,
    this.panelW,
    this.acKw,
    this.usableKwh,
    this.nominalKwh,
    this.moduleCount,
    this.serialUnit,
    this.serialPattern,
  });

  factory EquipmentLine.fromJson(Map<String, Object?> json) => EquipmentLine(
        equipmentLineId: json.requireString('equipmentLineId'),
        lineNo: json.optInt('lineNo') ?? 0,
        category: EquipmentCategory.parse(json.optString('category')),
        brand: json.optString('brand') ?? '',
        model: json.optString('model') ?? '',
        quantity: json.optInt('quantity') ?? 0,
        panelW: json.optDouble('panelW'),
        acKw: json.optDouble('acKw'),
        usableKwh: json.optDouble('usableKwh'),
        nominalKwh: json.optDouble('nominalKwh'),
        moduleCount: json.optInt('moduleCount'),
        serialUnit: json.optString('serialUnit'),
        serialPattern: json.optString('serialPattern'),
      );

  final String equipmentLineId;
  final int lineNo;
  final EquipmentCategory category;
  final String brand;
  final String model;
  final int quantity;
  final double? panelW;
  final double? acKw;
  final double? usableKwh;
  final double? nominalKwh;
  final int? moduleCount;
  final String? serialUnit;

  /// Advisory serial format from the catalogue.
  final String? serialPattern;

  String get title => '$brand $model'.trim();
}

/// Evidence types of `task.evidenceType`.
abstract final class EvidenceTypes {
  static const String location = 'location';
  static const String photo = 'photo';
  static const String selfie = 'selfie';
  static const String serialScan = 'serial_scan';
  static const String labelPhoto = 'label_photo';
  static const String document = 'document';

  /// Taken with the in-app camera or scanner.
  static const Set<String> camera = {photo, selfie, serialScan, labelPhoto};

  /// Counted towards field submission.
  static const Set<String> fieldCapture = {location, ...camera};
}

@immutable
class OpenIssueRef {
  const OpenIssueRef({required this.issueId, required this.reference, required this.kind, required this.status});

  factory OpenIssueRef.fromJson(Map<String, Object?> json) => OpenIssueRef(
        issueId: json.requireString('issueId'),
        reference: json.optString('reference') ?? '',
        kind: json.requireString('kind'),
        status: json.optString('status') ?? '',
      );

  final String issueId;
  final String reference;
  final String kind;
  final String status;

  bool get isCorrection => kind == 'correction';
  bool get isHold => kind == 'hold';
}

@immutable
class TaskSlot {
  const TaskSlot({
    required this.slotId,
    required this.slotNo,
    required this.label,
    required this.required,
    required this.state,
    this.equipmentLineId,
    this.unitNo,
    this.moduleNo,
    this.subjectMemberId,
    this.assetId,
    this.serialId,
    this.serialValue,
  });

  factory TaskSlot.fromJson(Map<String, Object?> json) => TaskSlot(
        slotId: json.requireString('slotId'),
        slotNo: json.requireInt('slotNo'),
        label: json.optString('label') ?? '',
        required: json.optString('applicability') != 'not_required',
        state: json.optString('state') ?? 'missing',
        equipmentLineId: json.optString('equipmentLineId'),
        unitNo: json.optInt('unitNo'),
        moduleNo: json.optInt('moduleNo'),
        subjectMemberId: json.optString('subjectMemberId'),
        assetId: json.optString('assetId'),
        serialId: json.optString('serialId'),
        serialValue: json.optString('serialValue'),
      );

  final String slotId;
  final int slotNo;
  final String label;
  final bool required;

  /// Server slot state: `missing`, `received`, `accepted`, `flagged`,
  /// `restricted`, `duplicate` or `not_required`.
  final String state;
  final String? equipmentLineId;
  final int? unitNo;
  final int? moduleNo;
  final String? subjectMemberId;
  final String? assetId;
  final String? serialId;
  final String? serialValue;
}

@immutable
class PackageTask {
  const PackageTask({
    required this.taskId,
    required this.code,
    required this.label,
    required this.stage,
    required this.displayOrder,
    required this.evidenceType,
    required this.instruction,
    required this.correctionPolicy,
    required this.timeSensitive,
    required this.locationPolicy,
    required this.acceptsBarcode,
    required this.handoffGroup,
    required this.required,
    required this.requiredQuantity,
    required this.received,
    required this.acceptedQuantity,
    required this.status,
    required this.dependsOn,
    required this.isMine,
    required this.canCapture,
    required this.slots,
    this.stageLabel,
    this.cameraDefault,
    this.groupCode,
    this.groupLabel,
    this.notRequiredReason,
    this.lockedReason,
    this.assigneeMemberId,
    this.assigneeName,
    this.subjectMemberId,
    this.equipmentLineId,
    this.dueAt,
    this.stageClosedAt,
    this.captureBlockedReason,
    this.openIssue,
    this.requiredBefore,
  });

  factory PackageTask.fromJson(Map<String, Object?> json) {
    final issue = json.optObject('openIssue');
    return PackageTask(
      taskId: json.requireString('taskId'),
      code: json.requireString('code'),
      label: json.requireString('label'),
      stage: json.optString('stage') ?? '',
      stageLabel: json.optString('stageLabel'),
      displayOrder: json.optInt('displayOrder') ?? 0,
      evidenceType: json.requireString('evidenceType'),
      instruction: json.optString('instruction') ?? '',
      cameraDefault: json.optString('cameraDefault'),
      correctionPolicy: json.optString('correctionPolicy') ?? '',
      timeSensitive: json.optBool('timeSensitive'),
      locationPolicy: LocationPolicy.fromJson(json.requireObject('locationPolicy')),
      acceptsBarcode: json.optBool('acceptsBarcode'),
      groupCode: json.optString('groupCode'),
      groupLabel: json.optString('groupLabel'),
      handoffGroup: json.optString('handoffGroup') ?? 'none',
      requiredBefore: json.optString('requiredBefore'),
      required: json.optString('applicability') != 'not_required',
      notRequiredReason: json.optString('notRequiredReason'),
      requiredQuantity: json.optInt('requiredQuantity') ?? 0,
      received: json.optInt('received') ?? 0,
      acceptedQuantity: json.optInt('acceptedQuantity') ?? 0,
      status: json.optString('status') ?? '',
      lockedReason: json.optString('lockedReason'),
      dependsOn: json.stringList('dependsOn'),
      assigneeMemberId: json.optString('assigneeMemberId'),
      assigneeName: json.optString('assigneeName'),
      subjectMemberId: json.optString('subjectMemberId'),
      equipmentLineId: json.optString('equipmentLineId'),
      dueAt: json.optDateTime('dueAt'),
      stageClosedAt: json.optDateTime('stageClosedAt'),
      isMine: json.optBool('isMine'),
      canCapture: json.optBool('canCapture'),
      captureBlockedReason: json.optString('captureBlockedReason'),
      openIssue: issue == null ? null : OpenIssueRef.fromJson(issue),
      slots: json.objectList('slots').map(TaskSlot.fromJson).toList(),
    );
  }

  final String taskId;

  /// Template code, e.g. `ARR-02`.
  final String code;
  final String label;
  final String stage;
  final String? stageLabel;
  final int displayOrder;

  /// One of [EvidenceTypes] for capture tasks.
  final String evidenceType;

  /// Capture instruction shown on the camera screen.
  final String instruction;

  /// `front`, `rear` or null.
  final String? cameraDefault;
  final String correctionPolicy;
  final bool timeSensitive;
  final LocationPolicy locationPolicy;
  final bool acceptsBarcode;
  final String? groupCode;
  final String? groupLabel;
  final String handoffGroup;

  /// `field_submission`, `office_approval` or `final_export`; null in packages
  /// saved before the server sent it.
  final String? requiredBefore;
  final bool required;
  final String? notRequiredReason;
  final int requiredQuantity;

  /// Required slots the server holds a record for.
  final int received;
  final int acceptedQuantity;
  final String status;
  final String? lockedReason;
  final List<String> dependsOn;
  final String? assigneeMemberId;
  final String? assigneeName;
  final String? subjectMemberId;
  final String? equipmentLineId;
  final DateTime? dueAt;
  final DateTime? stageClosedAt;
  final bool isMine;
  final bool canCapture;
  final String? captureBlockedReason;
  final OpenIssueRef? openIssue;
  final List<TaskSlot> slots;

  bool get isLocationCheck => evidenceType == EvidenceTypes.location;
  bool get isSerialScan => evidenceType == EvidenceTypes.serialScan;

  /// Counts towards the field submission.
  bool get isFieldCapture =>
      EvidenceTypes.fieldCapture.contains(evidenceType) &&
      (requiredBefore == null ? handoffGroup != 'none' : requiredBefore == 'field_submission');
}

@immutable
class KnownSerial {
  const KnownSerial({required this.taskId, required this.slotNo, required this.value, required this.status});

  factory KnownSerial.fromJson(Map<String, Object?> json) => KnownSerial(
        taskId: json.requireString('taskId'),
        slotNo: json.requireInt('slotNo'),
        value: json.requireString('value'),
        status: json.optString('status') ?? '',
      );

  final String taskId;
  final int slotNo;
  final String value;
  final String status;
}

@immutable
class PackageIssue {
  const PackageIssue({
    required this.issueId,
    required this.reference,
    required this.kind,
    required this.status,
    required this.reasonCode,
    required this.slotIds,
    this.taskId,
    this.instructions,
    this.dueAt,
  });

  factory PackageIssue.fromJson(Map<String, Object?> json) => PackageIssue(
        issueId: json.requireString('issueId'),
        reference: json.optString('reference') ?? '',
        kind: json.optString('kind') ?? '',
        status: json.optString('status') ?? '',
        reasonCode: json.optString('reasonCode') ?? '',
        slotIds: json.stringList('slotIds'),
        taskId: json.optString('taskId'),
        instructions: json.optString('instructions'),
        dueAt: json.optDateTime('dueAt'),
      );

  /// Whether the office returned [slotId]; without slots the whole task is returned.
  bool returns(String slotId) => slotIds.isEmpty || slotIds.contains(slotId);

  final String issueId;
  final String reference;
  final String kind;
  final String status;
  final String reasonCode;
  final List<String> slotIds;
  final String? taskId;
  final String? instructions;
  final DateTime? dueAt;
}

@immutable
class PackageSignature {
  const PackageSignature({
    required this.requestId,
    required this.signerRole,
    required this.signerName,
    required this.status,
    required this.isMine,
  });

  factory PackageSignature.fromJson(Map<String, Object?> json) => PackageSignature(
        requestId: json.requireString('requestId'),
        signerRole: json.optString('signerRole') ?? '',
        signerName: json.optString('signerName') ?? '',
        status: json.optString('status') ?? '',
        isMine: json.optBool('isMine'),
      );

  final String requestId;
  final String signerRole;
  final String signerName;
  final String status;
  final bool isMine;
}

@immutable
class JobPackage {
  const JobPackage({
    required this.packageVersion,
    required this.materialVersion,
    required this.etag,
    required this.generatedAt,
    required this.job,
    required this.captureDefaults,
    required this.equipment,
    required this.tasks,
    required this.knownSerials,
    required this.myIssues,
    required this.signatures,
  });

  /// Package body version this app can read.
  static const int supportedSchemaVersion = 1;

  factory JobPackage.fromJson(Map<String, Object?> json) {
    final schema = json.optInt('schemaVersion');
    if (schema != supportedSchemaVersion) throw FormatException('job package schema $schema is not supported');
    return JobPackage(
      packageVersion: json.requireInt('packageVersion'),
      materialVersion: json.requireInt('materialVersion'),
      etag: json.optString('etag') ?? '',
      generatedAt: json.requireDateTime('generatedAt'),
      job: FieldJob.fromJson(json.requireObject('job')),
      captureDefaults: CaptureDefaults.fromJson(json.requireObject('captureDefaults')),
      equipment: json.objectList('equipment').map(EquipmentLine.fromJson).toList(),
      tasks: json.objectList('tasks').map(PackageTask.fromJson).toList(),
      knownSerials: json.objectList('knownSerials').map(KnownSerial.fromJson).toList(),
      myIssues: json.objectList('myIssues').map(PackageIssue.fromJson).toList(),
      signatures: json.objectList('signatures').map(PackageSignature.fromJson).toList(),
    );
  }

  final int packageVersion;
  final int materialVersion;
  final String etag;
  final DateTime generatedAt;
  final FieldJob job;
  final CaptureDefaults captureDefaults;
  final List<EquipmentLine> equipment;
  final List<PackageTask> tasks;
  final List<KnownSerial> knownSerials;
  final List<PackageIssue> myIssues;
  final List<PackageSignature> signatures;

  /// Open correction the signed-in user has to answer for [taskId].
  PackageIssue? openCorrection(String taskId) => myIssues
      .where((i) => i.kind == 'correction' && i.status == 'open' && i.taskId == taskId)
      .firstOrNull;

  PackageTask? task(String taskId) => tasks.where((t) => t.taskId == taskId).firstOrNull;

  EquipmentLine? line(String? equipmentLineId) =>
      equipment.where((e) => e.equipmentLineId == equipmentLineId).firstOrNull;
}

/// Requirement state shared by tasks and checklist groups, with the tone and
/// icon the design pairs with it (§0.4).
enum RequirementState {
  complete(Tone.green, 'circle-check'),
  inProgress(Tone.blue, 'circle-dot'),
  notStarted(Tone.neutral, 'circle'),
  attention(Tone.red, 'alert-circle'),
  onHold(Tone.yellow, 'shield-alert'),
  locked(Tone.neutral, 'lock'),
  notRequired(Tone.neutral, 'minus');

  const RequirementState(this.tone, this.icon);

  final Tone tone;
  final String icon;
}
