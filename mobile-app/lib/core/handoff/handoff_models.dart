import 'package:flutter/foundation.dart';

import '../field/rules/job_view.dart';
import '../network/json_reader.dart';

/// Why the field work can't be submitted, in the order the server reports it.
enum HandoffBlock {
  notFieldLead('NOT_FIELD_LEAD'),
  alreadySubmitted('ALREADY_SUBMITTED'),
  jobNotActive('JOB_NOT_ACTIVE'),
  notCheckedIn('NOT_CHECKED_IN'),
  incomplete('FIELD_WORK_INCOMPLETE'),
  openCorrection('OPEN_CORRECTION'),
  other('');

  const HandoffBlock(this.wire);

  final String wire;

  static HandoffBlock parse(String wire) => values.firstWhere((v) => v.wire == wire, orElse: () => other);
}

/// Server counts of one evidence group (`handoffGroup` of the tasks).
@immutable
class HandoffRow {
  const HandoffRow({
    required this.key,
    required this.label,
    required this.captured,
    required this.required,
    required this.synced,
    required this.heldCount,
    required this.holdReferences,
  });

  factory HandoffRow.fromJson(Map<String, Object?> json) => HandoffRow(
        key: json.requireString('key'),
        label: json.requireString('label'),
        captured: json.requireInt('captured'),
        required: json.requireInt('required'),
        synced: json.requireInt('synced'),
        heldCount: json.requireInt('heldCount'),
        holdReferences: json.stringList('holdReferences'),
      );

  final String key;
  final String label;
  final int captured;
  final int required;
  final int synced;
  final int heldCount;
  final List<String> holdReferences;
}

@immutable
class HandoffIssue {
  const HandoffIssue({required this.issueId, required this.reference, required this.status, this.taskLabel, this.dueAt});

  factory HandoffIssue.fromJson(Map<String, Object?> json) => HandoffIssue(
        issueId: json.requireString('issueId'),
        reference: json.requireString('reference'),
        status: json.optString('status') ?? '',
        taskLabel: json.optString('taskLabel'),
        dueAt: json.optDateTime('dueAt'),
      );

  final String issueId;
  final String reference;
  final String status;
  final String? taskLabel;
  final DateTime? dueAt;
}

@immutable
class IncompleteTask {
  const IncompleteTask({
    required this.taskId,
    required this.label,
    required this.captured,
    required this.required,
    this.assigneeName,
  });

  factory IncompleteTask.fromJson(Map<String, Object?> json) => IncompleteTask(
        taskId: json.requireString('taskId'),
        label: json.requireString('label'),
        captured: json.requireInt('captured'),
        required: json.requireInt('required'),
        assigneeName: json.optString('assigneeName'),
      );

  final String taskId;
  final String label;
  final int captured;
  final int required;
  final String? assigneeName;
}

/// Review state of the submitted work. [status] is `not_submitted`, `waiting`,
/// `in_review`, `changes_requested`, `approved`, `on_hold` or `cancelled`.
typedef HandoffReview = ({String status, String? reviewerName});

HandoffReview _review(Map<String, Object?> json) {
  final review = json.requireObject('review');
  return (status: review.requireString('status'), reviewerName: review.optString('reviewerName'));
}

/// `GET /field/jobs/{id}/handoff` (M51).
@immutable
class Handoff {
  const Handoff({
    required this.rows,
    required this.otherIncomplete,
    required this.openCorrections,
    required this.holds,
    required this.isLead,
    required this.checkedIn,
    required this.canSubmit,
    required this.blocks,
    required this.review,
    required this.materialVersion,
    this.leadName,
    this.submittedAt,
  });

  factory Handoff.fromJson(Map<String, Object?> json) => Handoff(
        rows: json.objectList('rows').map(HandoffRow.fromJson).toList(),
        otherIncomplete: json.objectList('otherIncomplete').map(IncompleteTask.fromJson).toList(),
        openCorrections: json.objectList('openCorrections').map(HandoffIssue.fromJson).toList(),
        holds: json.objectList('holds').map(HandoffIssue.fromJson).toList(),
        leadName: json.optObject('lead')?.optString('name'),
        isLead: json.optBool('isLead'),
        checkedIn: json.optBool('checkedIn'),
        canSubmit: json.optBool('canSubmit'),
        blocks: json.stringList('blockedReasons').map(HandoffBlock.parse).toList(),
        submittedAt: json.optDateTime('submittedAt'),
        review: _review(json),
        materialVersion: json.requireInt('materialVersion'),
      );

  final List<HandoffRow> rows;
  final List<IncompleteTask> otherIncomplete;
  final List<HandoffIssue> openCorrections;
  final List<HandoffIssue> holds;
  final String? leadName;
  final bool isLead;
  final bool checkedIn;

  /// The server's word; the app never submits against it.
  final bool canSubmit;
  final List<HandoffBlock> blocks;
  final DateTime? submittedAt;
  final HandoffReview review;
  final int materialVersion;
}

/// [HandoffRow] with the work of this device laid over it.
@immutable
class HandoffLine {
  const HandoffLine({required this.row, this.waiting = 0, this.refused = 0});

  final HandoffRow row;

  /// Recorded on this device and still on its way.
  final int waiting;

  /// Refused by the server: needs attention and counts as missing.
  final int refused;

  /// On the server or on its way there.
  int get captured => (row.captured + waiting).clamp(0, row.required);

  int get missing => (row.required - captured).clamp(0, row.required);

  bool get isReady => missing == 0 && waiting == 0 && refused == 0;

  Map<String, Object?> toDeviceSummary() => {
        'key': row.key,
        'label': row.label,
        'captured': captured,
        'required': row.required,
        'synced': row.synced,
        'held': row.heldCount,
      };
}

/// Lays [local] over the server's rows; without a stored package the server's
/// counts stand alone.
List<HandoffLine> handoffLines(Handoff handoff, JobView? local) {
  final tasks = local?.tasks.where((t) => t.task.isMine).toList() ?? const <TaskView>[];
  return [
    for (final row in handoff.rows)
      HandoffLine(
        row: row,
        waiting: tasks.where((t) => t.task.handoffGroup == row.key).fold(0, (sum, t) => sum + t.waiting),
        refused: tasks.where((t) => t.task.handoffGroup == row.key).fold(0, (sum, t) => sum + t.refused),
      ),
  ];
}

/// Answer to a field submission, and `GET …/field-submissions/latest` (M56).
@immutable
class SubmissionReceipt {
  const SubmissionReceipt({
    required this.submissionId,
    required this.submittedAt,
    required this.submittedLocal,
    required this.review,
    required this.heldReferences,
    required this.rows,
    required this.materialVersion,
    this.suburb,
  });

  factory SubmissionReceipt.fromJson(Map<String, Object?> json) => SubmissionReceipt(
        submissionId: json.requireString('submissionId'),
        submittedAt: json.requireDateTime('submittedAt'),
        submittedLocal: json.optString('submittedLocal') ?? '',
        review: _review(json),
        suburb: json.optString('suburb'),
        heldReferences: json.stringList('heldReferences'),
        rows: json.objectList('rows').map(HandoffRow.fromJson).toList(),
        materialVersion: json.requireInt('materialVersion'),
      );

  final String submissionId;
  final DateTime submittedAt;

  /// Submission time in the site time zone, as the server wrote it.
  final String submittedLocal;
  final HandoffReview review;
  final String? suburb;
  final List<String> heldReferences;
  final List<HandoffRow> rows;
  final int materialVersion;
}
