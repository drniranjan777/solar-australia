import 'package:flutter/foundation.dart';

import '../network/json_reader.dart';
import '../utils/field_formatters.dart';

/// Filter of `GET /field/issues`.
enum IssueFilter { open, closed, all }

/// Server state of a correction or hold.
enum IssueStatus {
  draft,
  open,
  resubmitted,
  underAssessment,
  resolved,
  cancelled,
  unknown;

  static IssueStatus parse(String? wire) => switch (wire) {
        'under_assessment' => underAssessment,
        _ => values.firstWhere((v) => v.name == wire, orElse: () => unknown),
      };

  bool get isClosed => this == resolved || this == cancelled;
}

/// Row of `GET /field/issues`.
@immutable
class FieldIssueSummary {
  const FieldIssueSummary({
    required this.issueId,
    required this.reference,
    required this.isHold,
    required this.jobId,
    required this.jobNumber,
    required this.targetLabel,
    required this.reasonLabel,
    required this.status,
    required this.overdue,
    this.dueAt,
  });

  factory FieldIssueSummary.fromJson(Map<String, Object?> json) => FieldIssueSummary(
        issueId: json.requireString('issueId'),
        reference: json.requireString('reference'),
        isHold: json.optString('type') == 'compliance_hold',
        jobId: json.requireString('jobId'),
        jobNumber: json.requireString('jobNumber'),
        targetLabel: json.optString('targetLabel') ?? '',
        reasonLabel: json.optString('reasonLabel') ?? '',
        status: IssueStatus.parse(json.optString('status')),
        overdue: json.optBool('overdue'),
        dueAt: json.optDateTime('dueAt'),
      );

  final String issueId;
  final String reference;
  final bool isHold;
  final String jobId;
  final String jobNumber;
  final String targetLabel;
  final String reasonLabel;
  final IssueStatus status;
  final bool overdue;
  final DateTime? dueAt;
}

/// Counts of a task as the server sees them.
@immutable
class TaskCounts {
  const TaskCounts({required this.label, required this.received, required this.required});

  factory TaskCounts.fromJson(Map<String, Object?> json) => TaskCounts(
        label: json.optString('label') ?? '',
        received: json.requireInt('received'),
        required: json.requireInt('required'),
      );

  final String label;
  final int received;
  final int required;
}

@immutable
class LatestResubmission {
  const LatestResubmission({required this.attemptLabel, required this.task, this.receivedAt, this.decision});

  factory LatestResubmission.fromJson(Map<String, Object?> json) => LatestResubmission(
        attemptLabel: json.requireString('attemptLabel'),
        receivedAt: json.optDateTime('serverReceivedAt'),
        decision: json.optString('decision'),
        task: TaskCounts.fromJson(json.requireObject('task')),
      );

  final String attemptLabel;
  final DateTime? receivedAt;

  /// `pending`, `accepted` or `returned`; null when not known.
  final String? decision;
  final TaskCounts task;
}

/// `GET /field/issues/{id}` (M15, M16, M35, M48).
@immutable
class FieldIssue {
  const FieldIssue({
    required this.issueId,
    required this.reference,
    required this.isHold,
    required this.status,
    required this.jobId,
    required this.jobNumber,
    required this.slotIds,
    required this.targetLabel,
    required this.reasonCode,
    required this.reasonLabel,
    required this.countLabel,
    required this.acceptedCount,
    required this.requiredCount,
    required this.correctionPolicy,
    required this.submissionBlocked,
    required this.canAct,
    this.taskId,
    this.slotId,
    this.instructions,
    this.requestedByName,
    this.requestedAt,
    this.assigneeName,
    this.dueAt,
    this.returnedAttemptNo,
    this.reviewerFirstName,
    this.reviewerName,
    this.resolvedByName,
    this.resolvedAt,
    this.resolution,
    this.resolutionNote,
    this.stageLabel,
    this.taskLabel,
    this.raisedAt,
    this.raisedByName,
    this.latestResubmission,
  });

  factory FieldIssue.fromJson(Map<String, Object?> json) {
    final latest = json.optObject('latestResubmission');
    return FieldIssue(
      issueId: json.requireString('issueId'),
      reference: json.requireString('reference'),
      isHold: json.optString('type') == 'compliance_hold',
      status: IssueStatus.parse(json.optString('status')),
      jobId: json.requireString('jobId'),
      jobNumber: json.requireString('jobNumber'),
      taskId: json.optString('taskId'),
      slotId: json.optString('slotId'),
      slotIds: json.stringList('slotIds'),
      targetLabel: json.optString('targetLabel') ?? '',
      reasonCode: json.optString('reasonCode') ?? '',
      reasonLabel: json.optString('reasonLabel') ?? '',
      instructions: json.optString('instructions'),
      requestedByName: json.optObject('requestedBy')?.optString('name'),
      requestedAt: json.optDateTime('requestedAt'),
      assigneeName: json.optObject('assignee')?.optString('name'),
      dueAt: json.optDateTime('dueAt'),
      countLabel: json.optString('countLabel') ?? '',
      acceptedCount: json.optInt('acceptedCount') ?? 0,
      requiredCount: json.optInt('requiredCount') ?? 0,
      returnedAttemptNo: json.optInt('returnedAttemptNo'),
      correctionPolicy: json.optString('correctionPolicy') ?? '',
      reviewerFirstName: json.optObject('reviewer')?.optString('firstName'),
      reviewerName: json.optObject('reviewer')?.optString('name'),
      resolvedByName: json.optObject('resolvedBy')?.optString('name'),
      resolvedAt: json.optDateTime('resolvedAt'),
      resolution: json.optString('resolution'),
      resolutionNote: json.optString('resolutionNote'),
      submissionBlocked: json.optBool('submissionBlocked'),
      stageLabel: json.optString('stageLabel'),
      taskLabel: json.optString('taskLabel'),
      raisedAt: json.optDateTime('raisedAt'),
      raisedByName: json.optString('raisedByName'),
      canAct: json.optBool('canAct'),
      latestResubmission: latest == null ? null : LatestResubmission.fromJson(latest),
    );
  }

  final String issueId;
  final String reference;
  final bool isHold;
  final IssueStatus status;
  final String jobId;
  final String jobNumber;
  final String? taskId;
  final String? slotId;

  /// Slots returned with the correction; empty for a whole task.
  final List<String> slotIds;
  final String targetLabel;
  final String reasonCode;
  final String reasonLabel;
  final String? instructions;
  final String? requestedByName;
  final DateTime? requestedAt;
  final String? assigneeName;
  final DateTime? dueAt;

  /// `Accepted serials` or `Accepted photos`.
  final String countLabel;
  final int acceptedCount;
  final int requiredCount;
  final int? returnedAttemptNo;

  /// Wire value; parse with `CorrectionPolicy`.
  final String correctionPolicy;
  final String? reviewerFirstName;

  /// Full name; null in a request saved before the server sent it.
  final String? reviewerName;

  /// Who closed the request, and when.
  final String? resolvedByName;
  final DateTime? resolvedAt;
  final String? resolution;
  final String? resolutionNote;
  final bool submissionBlocked;
  final String? stageLabel;
  final String? taskLabel;
  final DateTime? raisedAt;
  final String? raisedByName;

  /// False for a colleague's correction and for closed ones: read only.
  final bool canAct;
  final LatestResubmission? latestResubmission;

  /// Attempt number with two digits (`01`).
  String? get returnedAttemptLabel => returnedAttemptNo == null ? null : FieldFormatters.slotNumber(returnedAttemptNo!, 10);

  bool isOverdue(DateTime now) => status == IssueStatus.open && dueAt != null && now.isAfter(dueAt!);
}

/// One returned slot with what answers it.
@immutable
class ResubmissionItem {
  const ResubmissionItem({required this.slotId, this.assetId, this.serialId});

  final String slotId;
  final String? assetId;
  final String? serialId;

  Map<String, Object?> toJson() => {'slotId': slotId, 'assetId': ?assetId, 'serialId': ?serialId};
}

/// `POST /field/issues/{id}/resubmissions`.
@immutable
class ResubmissionReceipt {
  const ResubmissionReceipt({
    required this.attemptLabel,
    required this.targetLabel,
    required this.submittedAt,
    required this.serverReceivedAt,
    required this.task,
    this.reviewerName,
  });

  factory ResubmissionReceipt.fromJson(Map<String, Object?> json) => ResubmissionReceipt(
        attemptLabel: json.requireString('attemptLabel'),
        targetLabel: json.optString('targetLabel') ?? '',
        submittedAt: json.requireDateTime('submittedAt'),
        serverReceivedAt: json.requireDateTime('serverReceivedAt'),
        task: TaskCounts.fromJson(json.requireObject('task')),
        reviewerName: json.optObject('reviewer')?.optString('name'),
      );

  final String attemptLabel;
  final String targetLabel;
  final DateTime submittedAt;
  final DateTime serverReceivedAt;
  final TaskCounts task;
  final String? reviewerName;
}

/// `REQUIREMENT_INCOMPLETE` details.
List<({String slotId, String label})> missingSlotsOf(Map<String, Object?> details) => [
      for (final s in details.objectList('missingSlots'))
        (slotId: s.optString('slotId') ?? '', label: s.optString('label') ?? ''),
    ];
