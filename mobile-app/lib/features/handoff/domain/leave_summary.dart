import 'package:flutter/foundation.dart';

import '../../../core/database/app_database.dart';
import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/handoff/handoff_models.dart';
import '../../../core/sync/queue_kinds.dart';

/// Order and labels of the M51 rows while only the saved job is known. The
/// server sends the same groups with its answer.
const Map<String, String> _groupLabels = {
  'installation_stages': 'Installation stages',
  'panel_serials': 'Panel serials',
  'inverter_serials': 'Inverter serials',
  'battery_modules': 'Battery modules',
  'other': 'Other required items',
};

/// Job statuses after a hand-off that is still with the office.
const Set<String> _submittedStatuses = {'field_submitted', 'in_review', 'approved', 'exported'};

/// Job statuses from which the field lead may submit.
const Set<String> _submittableStatuses = {'in_progress', 'correction'};

/// A row of "Field evidence" and who or what keeps it open.
@immutable
class LeaveLine {
  const LeaveLine({required this.line, this.assignees = const [], this.tasks = const []});

  final HandoffLine line;

  /// Team mates who still have to record something in this group.
  final List<String> assignees;

  /// Names of the incomplete tasks, for the collecting group "other".
  final List<String> tasks;
}

/// Records of one job in the outbox.
@immutable
class LeaveQueue {
  const LeaveQueue({this.waiting = 0, this.failed = 0, this.attention = 0, this.refusedLabels = const []});

  /// [blocked] are ids of items that wait for a refused one: waiting does not
  /// send them.
  factory LeaveQueue.of(Iterable<QueueItem> items, {required String jobId, required Set<String> blocked}) {
    var waiting = 0, failed = 0, attention = 0;
    final labels = <String>[];
    for (final item in items) {
      if (item.jobId != jobId || item.state == QueueItemState.synced || item.kind == QueueKinds.notificationRead) {
        continue;
      }
      if (item.state == QueueItemState.held || blocked.contains(item.id)) {
        attention++;
        labels.add(item.label);
      } else {
        waiting++;
        if (item.state == QueueItemState.failed) failed++;
      }
    }
    return LeaveQueue(waiting: waiting, failed: failed, attention: attention, refusedLabels: labels);
  }

  /// Still on their way, failed ones included.
  final int waiting;
  final int failed;

  /// Refused by the office, or behind one that was. They do not block the
  /// hand-off, because not every refused record can be replaced; the lead
  /// confirms them instead.
  final int attention;

  /// Names of the records in [attention].
  final List<String> refusedLabels;

  int get total => waiting + attention;
}

/// What the box below the rows says; the first match of the spec.
enum LeaveNotice { submitted, jobClosed, refused, notCheckedIn, missing, correction, waiting, holds, ready, unconfirmed }

/// Why "Submit field work" is off, in the words below the button.
enum SubmitBlock {
  notLead,
  jobClosed('This job is not open for submission.'),
  notCheckedIn('Check in on site first'),
  missing('Capture the missing items'),
  correction('Resolve the open correction first'),
  waiting('Wait for uploads to finish'),
  offline('Connect to submit'),
  loading('Checking with the office'),
  office('The office has not confirmed every item yet. Refresh to check again.');

  const SubmitBlock([this._text]);

  final String? _text;

  String text(String? leadName) =>
      _text ?? 'Only the field lead${leadName == null ? '' : ' ($leadName)'} can submit field work.';
}

/// Everything M51 shows, from the server's answer, the saved job and the outbox.
@immutable
class LeaveSummary {
  const LeaveSummary({
    required this.lines,
    required this.queue,
    required this.corrections,
    required this.holdReferences,
    required this.notice,
    required this.submitted,
    required this.reviewStatus,
    required this.fromDevice,
    this.block,
    this.leadName,
    this.submittedAt,
  });

  /// [stale] is true while [handoff] is a saved copy: what this device knows
  /// to be received since then counts as well.
  factory LeaveSummary.of({
    required JobView view,
    required Handoff? handoff,
    required LeaveQueue queue,
    required bool online,
    bool stale = false,
  }) {
    final lines = handoff == null ? _localLines(view) : _serverLines(handoff, view, stale: stale);
    final job = view.job;
    final blocks = handoff?.blocks ?? const <HandoffBlock>[];
    final reviewStatus = handoff?.review.status ?? _reviewOf(job.status);
    final submitted = handoff == null
        ? _submittedStatuses.contains(job.status)
        : blocks.contains(HandoffBlock.alreadySubmitted) ||
            (handoff.submittedAt != null && const {'waiting', 'in_review', 'approved'}.contains(reviewStatus));
    final corrections = handoff?.openCorrections ?? _openCorrections(view);
    final holds = handoff == null
        ? {for (final l in lines) ...l.line.row.holdReferences}
        : {for (final h in handoff.holds) h.reference, for (final l in lines) ...l.line.row.holdReferences};
    final closed = handoff == null ? !_submittableStatuses.contains(job.status) : blocks.contains(HandoffBlock.jobNotActive);
    // A check-in still on its way is an upload, not a missing arrival.
    final notCheckedIn = blocks.contains(HandoffBlock.notCheckedIn) && !view.isCheckedIn ||
        handoff == null && view.checkInTask != null && !view.isCheckedIn;
    final missing = lines.any((l) => l.line.missing > 0);
    final waiting = queue.waiting > 0 || lines.any((l) => l.line.waiting > 0);
    final isLead = handoff == null ? job.isLead : handoff.isLead && !blocks.contains(HandoffBlock.notFieldLead);
    // An assigned job becomes active with the check-in, so that comes first.
    final notStarted = notCheckedIn && job.status == 'assigned';

    final block = submitted
        ? null
        : !isLead
            ? SubmitBlock.notLead
            : closed && !notStarted
                ? SubmitBlock.jobClosed
                : notCheckedIn
                    ? SubmitBlock.notCheckedIn
                    : missing
                        ? SubmitBlock.missing
                        : corrections.isNotEmpty
                            ? SubmitBlock.correction
                            : waiting
                                ? SubmitBlock.waiting
                                : !online
                                    ? SubmitBlock.offline
                                    : handoff == null
                                        ? SubmitBlock.loading
                                        : handoff.canSubmit
                                            ? null
                                            : SubmitBlock.office;
    final notice = submitted
        ? LeaveNotice.submitted
        : closed && !notStarted
            ? LeaveNotice.jobClosed
            : queue.attention > 0
                ? LeaveNotice.refused
                : notCheckedIn
                    ? LeaveNotice.notCheckedIn
                    : missing
                        ? LeaveNotice.missing
                        : corrections.isNotEmpty
                            ? LeaveNotice.correction
                            : waiting
                                ? LeaveNotice.waiting
                                : holds.isNotEmpty
                                    ? LeaveNotice.holds
                                    : handoff == null || (!handoff.canSubmit && isLead)
                                        ? LeaveNotice.unconfirmed
                                        : LeaveNotice.ready;
    return LeaveSummary(
      lines: lines,
      queue: queue,
      corrections: corrections,
      holdReferences: holds.toList(),
      notice: notice,
      submitted: submitted,
      reviewStatus: reviewStatus,
      fromDevice: handoff == null,
      block: block,
      leadName: handoff?.leadName,
      submittedAt: handoff?.submittedAt,
    );
  }

  final List<LeaveLine> lines;
  final LeaveQueue queue;
  final List<HandoffIssue> corrections;
  final List<String> holdReferences;
  final LeaveNotice notice;

  /// The work is with the office; nothing can be submitted again.
  final bool submitted;
  final String reviewStatus;

  /// Computed here, without an answer of the server.
  final bool fromDevice;

  /// Null when the work can be submitted, or already was.
  final SubmitBlock? block;
  final String? leadName;
  final DateTime? submittedAt;

  int get missingCount => lines.fold(0, (sum, l) => sum + l.line.missing);

  bool get canSubmit => !submitted && block == null;
}

/// Words of a review status (M51, M56).
String reviewLabel(String status) => switch (status) {
      'waiting' => 'Pending',
      'in_review' => 'In review',
      'changes_requested' => 'Correction requested',
      'approved' => 'Approved',
      'on_hold' => 'On hold',
      'cancelled' => 'Cancelled',
      'not_submitted' => 'Not started',
      _ => 'Unknown',
    };

String _reviewOf(String jobStatus) => switch (jobStatus) {
      'field_submitted' => 'waiting',
      'in_review' => 'in_review',
      'correction' => 'changes_requested',
      'approved' || 'exported' => 'approved',
      'on_hold' => 'on_hold',
      'cancelled' => 'cancelled',
      _ => 'not_submitted',
    };

/// Uploads of a task still on their way. Held and returned items are on the
/// server already.
int _waiting(TaskView t) =>
    t.task.isLocationCheck ? t.waiting : t.slots.where((s) => s.slot.required && s.status.isWaiting).length;

List<HandoffIssue> _openCorrections(JobView view) => [
      for (final i in view.package.myIssues)
        if (i.kind == 'correction' && i.status == 'open')
          HandoffIssue(
            issueId: i.issueId,
            reference: i.reference,
            status: i.status,
            taskLabel: i.taskId == null ? null : view.task(i.taskId!)?.task.label,
            dueAt: i.dueAt,
          ),
    ];

List<LeaveLine> _serverLines(Handoff handoff, JobView view, {required bool stale}) {
  final keys = {for (final r in handoff.rows) r.key};
  final shown = [
    for (final row in handoff.rows)
      () {
        final tasks = view.tasks.where((t) => t.task.handoffGroup == row.key && t.task.required).toList();
        final open = [
          for (final t in handoff.otherIncomplete)
            if (view.task(t.taskId)?.task.handoffGroup == row.key) t,
        ];
        return LeaveLine(
          line: HandoffLine(
            row: stale ? _withReceived(row, tasks.fold(0, (sum, t) => sum + t.synced + t.held)) : row,
            waiting: tasks.fold(0, (sum, t) => sum + _waiting(t)),
            refused: tasks.fold(0, (sum, t) => sum + t.refused),
          ),
          assignees: _others(open, view),
          tasks: row.key == 'other' ? [for (final t in open) t.label] : const [],
        );
      }(),
  ];
  // Without the saved job the group of a task is unknown; its row says so already.
  final extra = handoff.otherIncomplete.where((t) {
    final local = view.task(t.taskId);
    return local == null ? handoff.rows.every((r) => r.captured >= r.required) : !keys.contains(local.task.handoffGroup);
  });
  return [
    ...shown,
    for (final t in extra)
      () {
        final local = view.task(t.taskId);
        final row = HandoffRow(
          key: t.taskId,
          label: t.label,
          captured: t.captured,
          required: t.required,
          synced: t.captured,
          heldCount: 0,
          holdReferences: const [],
        );
        return LeaveLine(
          line: HandoffLine(
            row: stale && local != null ? _withReceived(row, local.synced + local.held) : row,
            waiting: local == null ? 0 : _waiting(local),
            refused: local?.refused ?? 0,
          ),
          assignees: _others([t], view),
        );
      }(),
  ];
}

List<String> _others(List<IncompleteTask> tasks, JobView view) => {
      for (final t in tasks)
        if (!(view.task(t.taskId)?.task.isMine ?? false)) ?t.assigneeName,
    }.toList();

HandoffRow _withReceived(HandoffRow row, int received) => received <= row.captured
    ? row
    : HandoffRow(
        key: row.key,
        label: row.label,
        captured: received.clamp(0, row.required),
        required: row.required,
        synced: received.clamp(0, row.required),
        heldCount: row.heldCount,
        holdReferences: row.holdReferences,
      );

List<LeaveLine> _localLines(JobView view) {
  final tasks = view.tasks.where((t) => t.task.isFieldCapture && t.task.required && t.required > 0).toList();
  return [
    for (final MapEntry(:key, value: label) in _groupLabels.entries)
      if (tasks.where((t) => t.task.handoffGroup == key).toList() case final members when members.isNotEmpty)
        _localLine(key, label, members),
    for (final t in tasks)
      if (!_groupLabels.containsKey(t.task.handoffGroup)) _localLine(t.task.taskId, t.task.label, [t]),
  ];
}

LeaveLine _localLine(String key, String label, List<TaskView> tasks) {
  final required = tasks.fold(0, (sum, t) => sum + t.required);
  final received = tasks.fold(0, (sum, t) => sum + (t.synced + t.held).clamp(0, t.required));
  final open = tasks.where((t) => t.missing > 0).toList();
  return LeaveLine(
    line: HandoffLine(
      row: HandoffRow(
        key: key,
        label: label,
        captured: received,
        required: required,
        synced: received,
        heldCount: tasks.fold(0, (sum, t) => sum + t.held),
        holdReferences: {
          for (final t in tasks)
            if (t.task.openIssue case final OpenIssueRef issue when issue.isHold && issue.reference.isNotEmpty) issue.reference,
        }.toList(),
      ),
      waiting: tasks.fold(0, (sum, t) => sum + _waiting(t)),
      refused: tasks.fold(0, (sum, t) => sum + t.refused),
    ),
    assignees: {for (final t in open) if (!t.task.isMine) ?t.task.assigneeName}.toList(),
    tasks: key == 'other' ? [for (final t in open) t.task.label] : const [],
  );
}
