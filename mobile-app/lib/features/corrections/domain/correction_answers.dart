import 'package:flutter/foundation.dart';

import '../../../core/field/local_evidence.dart';
import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/issues/issue_models.dart';

/// Refusals that mean the original is no longer readable on this device, so
/// sending it again cannot help.
const Set<String> lostOriginalCodes = {'ORIGINAL_MISSING', 'ORIGINAL_DAMAGED'};

/// How far one returned slot is answered.
enum AnswerState {
  /// Accepted meanwhile; it needs nothing.
  accepted,

  /// Evidence the server has and the resubmission can name.
  ready,

  /// Recorded here and on its way.
  waiting,

  /// Recorded here, but the server refused it or already has the serial elsewhere.
  refused,
  missing;

  /// Nothing more to record for the slot.
  bool get isAnswered => this == accepted || this == ready || this == waiting;
}

/// A returned slot with the evidence that answers it, if any.
@immutable
class SlotAnswer {
  const SlotAnswer({
    required this.slot,
    required this.label,
    required this.state,
    this.capture,
    this.serial,
    this.assetId,
    this.serialId,
    this.takenAfterRequest = false,
    this.onServerOnly = false,
    this.isBlocked = false,
  });

  final TaskSlot slot;
  final String label;
  final AnswerState state;

  /// Records of this device.
  final CaptureRecord? capture;
  final SerialRecord? serial;

  /// Server ids, once the server has the evidence.
  final String? assetId;
  final String? serialId;

  /// Taken to answer the request, as opposed to an original recorded before it.
  final bool takenAfterRequest;

  /// Sent from another device of the user, so its capture details are not known here.
  final bool onServerOnly;

  /// It can't be sent, because the server refused the correction attempt it belongs to.
  final bool isBlocked;

  LocalSyncState? get syncState => isBlocked ? LocalSyncState.refused : serial?.syncState ?? capture?.syncState;

  DateTime? get capturedAt => serial?.row.capturedAt ?? capture?.row.capturedAt;

  /// When the server had it, as far as this device knows.
  DateTime? get receivedAt => state == AnswerState.ready ? _receiptOf(capture: capture, serial: serial) : null;

  bool get isTyped => serial?.row.decodeMethod == 'manual_correction';

  /// The reviewer needs to know why it differs from what was sent back.
  bool get needsNote => takenAfterRequest || isTyped;

  String? get serialValue => serial?.row.value ?? (onServerOnly ? slot.serialValue : null);

  /// Queue item to send again after a refusal: first what the others wait for.
  String? get refusedItemId {
    if (state != AnswerState.refused) return null;
    if (isBlocked) return capture?.row.attemptId;
    final frameRefused = capture?.syncState == LocalSyncState.refused;
    return frameRefused || serial == null ? capture?.id : serial!.id;
  }
}

/// The server's time where known; the later one, because a serial follows its photo.
DateTime? _receiptOf({CaptureRecord? capture, SerialRecord? serial}) {
  final photo = capture?.row.serverReceivedAt ?? capture?.row.acknowledgedAt;
  final value = serial?.row.acknowledgedAt;
  if (serial == null) return photo;
  if (photo == null || value == null) return value ?? photo;
  return value.isAfter(photo) ? value : photo;
}

/// What answers a correction, from the package and the records of this device.
@immutable
class CorrectionAnswers {
  const CorrectionAnswers({required this.slots, required this.task});

  /// [attemptIds] are the local attempts opened for this correction, [blocked]
  /// the queue items that wait for a refused one.
  factory CorrectionAnswers.of({
    required FieldIssue issue,
    required TaskView task,
    required LocalEvidence local,
    Set<String> attemptIds = const {},
    Set<String> blocked = const {},
  }) {
    final known = task.task.openIssue?.issueId == issue.issueId;
    return CorrectionAnswers(
      task: task,
      slots: [
        for (final s in task.slots)
          if (s.slot.required && (issue.slotIds.isEmpty || issue.slotIds.contains(s.slot.slotId)))
            _answer(issue, task, s.slot, local, attemptIds, blocked, packageKnowsIssue: known),
      ],
    );
  }

  /// Returned and required slots, in task order.
  final List<SlotAnswer> slots;
  final TaskView task;

  Iterable<SlotAnswer> get open => slots.where((s) => s.state != AnswerState.accepted);
  Iterable<SlotAnswer> get missing => slots.where((s) => !s.state.isAnswered);
  Iterable<SlotAnswer> get waiting => slots.where((s) => s.state == AnswerState.waiting);
  Iterable<SlotAnswer> get refused => slots.where((s) => s.state == AnswerState.refused);

  bool get isComplete => slots.isNotEmpty && missing.isEmpty;

  /// Everything needed is on the server.
  bool get canResubmit => isComplete && waiting.isEmpty;

  bool get needsNote => open.any((s) => s.needsNote);

  List<ResubmissionItem> get items => [
        for (final s in slots)
          if (s.state == AnswerState.ready)
            ResubmissionItem(slotId: s.slot.slotId, assetId: s.assetId, serialId: s.serialId),
      ];

  /// Required slots of the whole task the server has usable evidence for.
  int get received {
    final answered = {for (final s in slots) s.slot.slotId: s.state};
    return task.slots.where((s) {
      if (!s.slot.required) return false;
      final answer = answered[s.slot.slotId];
      return answer == null ? s.status.isReceived : answer == AnswerState.accepted || answer == AnswerState.ready;
    }).length;
  }

  static SlotAnswer _answer(
    FieldIssue issue,
    TaskView task,
    TaskSlot slot,
    LocalEvidence local,
    Set<String> attemptIds,
    Set<String> blocked, {
    required bool packageKnowsIssue,
  }) {
    final label = slotLabel(task.task, slot);
    if (slot.state == 'accepted') return SlotAnswer(slot: slot, label: label, state: AnswerState.accepted);

    final captures = {for (final c in local.captures) c.id: c};
    final candidates = [
      if (task.task.isSerialScan) ...[
        for (final s in local.serials.reversed)
          if (s.row.taskId == task.task.taskId && s.row.slotId == slot.slotId)
            _candidate(issue, slot, label, captures[s.row.sourceCaptureId], s, attemptIds, blocked),
      ] else ...[
        for (final c in local.captures.reversed)
          if (c.row.taskId == task.task.taskId && c.row.slotId == slot.slotId && c.syncState != LocalSyncState.draft)
            _candidate(issue, slot, label, c, local.serials.where((s) => s.row.sourceCaptureId == c.id).lastOrNull, attemptIds, blocked),
      ],
    ].nonNulls.toList();
    final usable = candidates.where((c) => c.state.isAnswered).firstOrNull;
    if (usable != null) return usable;

    // Trusted only from a package that already knows the return: an older one
    // still shows the returned record as received.
    if (packageKnowsIssue && slot.state == 'received' && (slot.serialId != null || slot.assetId != null)) {
      return SlotAnswer(
        slot: slot,
        label: label,
        state: AnswerState.ready,
        assetId: task.task.isSerialScan ? null : slot.assetId,
        serialId: slot.serialId,
        onServerOnly: true,
      );
    }
    return candidates.firstOrNull ?? SlotAnswer(slot: slot, label: label, state: AnswerState.missing);
  }

  /// Null for a record that is the returned one, or an earlier one the
  /// reviewer already saw.
  static SlotAnswer? _candidate(
    FieldIssue issue,
    TaskSlot slot,
    String label,
    CaptureRecord? capture,
    SerialRecord? serial,
    Set<String> attemptIds,
    Set<String> blocked,
  ) {
    final sync = serial?.syncState ?? capture!.syncState;
    final requestedAt = issue.requestedAt;
    final isBlocked = sync.isWaiting && (blocked.contains(serial?.id) || blocked.contains(capture?.id));
    final state = switch (sync) {
      _ when isBlocked => AnswerState.refused,
      LocalSyncState.synced || LocalSyncState.held => AnswerState.ready,
      LocalSyncState.queued || LocalSyncState.uploading || LocalSyncState.failed => AnswerState.waiting,
      LocalSyncState.refused || LocalSyncState.duplicate => AnswerState.refused,
      LocalSyncState.draft => null,
    };
    if (state == null) return null;
    final assetId = capture?.row.serverAssetId;
    final serialId = serial?.row.serverSerialId;
    if (state == AnswerState.ready) {
      final id = serial == null ? assetId : serialId;
      final current = serial == null ? slot.assetId : slot.serialId;
      if (id != null && id == current && slot.state == 'flagged') return null;
      final receipt = _receiptOf(capture: capture, serial: serial);
      final confirmed = id != null && id == current && slot.state == 'received';
      if (!confirmed && requestedAt != null && receipt != null && !receipt.isAfter(requestedAt)) return null;
    }
    final attemptId = capture?.row.attemptId;
    final takenAt = serial?.row.capturedAt ?? capture!.row.capturedAt;
    return SlotAnswer(
      slot: slot,
      label: label,
      state: state,
      capture: capture,
      serial: serial,
      // A scan is answered by its serial; the photo it was read from is linked to it.
      assetId: serial != null && capture?.row.kind == 'serial_frame' ? null : assetId,
      serialId: serialId,
      isBlocked: isBlocked,
      takenAfterRequest:
          (attemptId != null && attemptIds.contains(attemptId)) || (requestedAt != null && takenAt.isAfter(requestedAt)),
    );
  }
}

/// `Module 06`, else the task with its number.
String slotLabel(PackageTask task, TaskSlot slot) {
  final own = slot.label.trim();
  if (own.isNotEmpty) return own;
  return task.slots.length < 2 ? task.label : '${task.label} ${slot.slotNo}';
}
