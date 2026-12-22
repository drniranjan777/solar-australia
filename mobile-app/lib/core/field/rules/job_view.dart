import 'package:flutter/foundation.dart';

import '../../database/app_database.dart' show LocalCaptureState;
import '../../theme/solara_tokens.dart';
import '../../utils/field_formatters.dart';
import '../job_package_store.dart';
import '../local_evidence.dart';
import '../models/job_package.dart';
import 'policies.dart';

/// What a slot shows: server state first, local records the server does not
/// know yet laid over it.
enum SlotStatus {
  missing('Missing', Tone.neutral, 'circle'),
  queued('Queued', Tone.yellow, 'clock-3'),
  uploading('Uploading', Tone.blue, 'loader'),
  failed('Retry', Tone.red, 'alert-circle'),
  refused('Not received', Tone.red, 'alert-circle'),
  held('Held for review', Tone.yellow, 'shield-alert'),
  received('Synced', Tone.green, 'circle-check'),
  accepted('Accepted', Tone.green, 'circle-check'),
  flagged('Needs attention', Tone.red, 'alert-circle'),
  duplicate('Duplicate', Tone.red, 'alert-circle'),
  notRequired('Not required', Tone.neutral, 'minus');

  const SlotStatus(this.label, this.tone, this.icon);

  final String label;
  final Tone tone;
  final String icon;

  /// Acknowledged by the server.
  bool get isReceived => this == received || this == accepted;

  bool get isWaiting => this == queued || this == uploading || this == failed;

  /// Evidence exists, on the server or on its way there. A duplicate does not
  /// count, nor does an item the server refused.
  bool get isCovered => isReceived || isWaiting || this == held || this == flagged;
}

@immutable
class SlotView {
  const SlotView({required this.slot, required this.status, this.capture, this.serial});

  final TaskSlot slot;
  final SlotStatus status;

  /// Newest original for the slot on this device, uploaded or not.
  final CaptureRecord? capture;
  final SerialRecord? serial;

  /// Serial recorded for the slot, local value first.
  String? get serialValue => serial?.row.value ?? slot.serialValue;

  double get progress => capture?.progress ?? 0;
}

@immutable
class TaskView {
  const TaskView({
    required this.task,
    required this.slots,
    required this.state,
    required this.synced,
    required this.covered,
    required this.held,
    required this.refused,
    required this.stageClosed,
    this.lockedReason,
    this.block,
    this.checkIn,
    this.correction,
  });

  final PackageTask task;
  final List<SlotView> slots;
  final RequirementState state;

  /// Required slots the server holds.
  final int synced;

  /// [synced] plus slots waiting on this device.
  final int covered;
  final int held;

  /// Items of this device the server refused.
  final int refused;
  final bool stageClosed;

  /// "Complete {label} first".
  final String? lockedReason;

  /// Why the camera cannot be opened; null when capture is possible.
  final CaptureBlock? block;

  /// Latest arrival, for the CHK-01 location task.
  final CheckInRecord? checkIn;

  /// Open correction of the user that new evidence may answer. Null for
  /// historic evidence and closed stages: there only the original or a
  /// compliance review helps. [block] stays `needsCorrection`, so nothing but
  /// the correction request leads to the camera.
  final PackageIssue? correction;

  /// [correction], when it returned [slot].
  PackageIssue? correctionFor(TaskSlot slot) => (correction?.returns(slot.slotId) ?? false) ? correction : null;

  /// First returned slot of [correction] without new evidence on this device
  /// or the server.
  SlotView? get nextReturnedSlot =>
      slots.where((s) => correctionFor(s.slot) != null && s.slot.required && !s.status.isCovered).firstOrNull;

  int get required => task.requiredQuantity;
  int get waiting => covered - synced;
  int get missing => (required - covered).clamp(0, required);
  bool get canCapture => block == null;
  bool get isCoveredLocally => required > 0 && covered >= required;

  /// First required slot without evidence.
  SlotView? get nextEmptySlot =>
      slots.where((s) => s.slot.required && !s.status.isCovered).firstOrNull;

  SlotView? slot(String slotId) => slots.where((s) => s.slot.slotId == slotId).firstOrNull;

  RetakeDecision get retake => retakeDecision(task, block: block, stageClosed: stageClosed);

  /// `Panel 05 of 22`: number padded to the width of the total.
  String slotPosition(TaskSlot slot) =>
      '${FieldFormatters.slotNumber(slot.slotNo, task.slots.length)} of ${task.slots.length}';
}

/// One checklist row (M05, M34, M36): tasks sharing a group code.
@immutable
class ChecklistGroup {
  const ChecklistGroup({
    required this.key,
    required this.label,
    required this.stage,
    required this.tasks,
    required this.state,
    required this.synced,
    required this.covered,
    required this.required,
    required this.held,
    required this.refused,
  });

  final String key;
  final String label;
  final String stage;
  final List<TaskView> tasks;
  final RequirementState state;
  final int synced;
  final int covered;
  final int required;
  final int held;
  final int refused;

  int get waiting => covered - synced;

  bool get timeSensitive => tasks.any((t) => t.task.timeSensitive);

  String? get lockedReason => tasks.map((t) => t.lockedReason).nonNulls.firstOrNull;

  String? get notRequiredReason => tasks.map((t) => t.task.notRequiredReason).nonNulls.firstOrNull;

  String? get issueId => tasks.map((t) => t.task.openIssue?.issueId).nonNulls.firstOrNull;

  /// Amber while every missing confirmation is only waiting to upload.
  bool get isWaitingToUpload => state == RequirementState.inProgress && covered >= required && waiting > 0;

  Tone get tone => isWaitingToUpload ? Tone.yellow : state.tone;

  String get icon => isWaitingToUpload ? 'clock-3' : state.icon;
}

/// One equipment line with the tasks that record it (M10, M34, M36, M46, M50).
@immutable
class EquipmentView {
  const EquipmentView({required this.line, required this.tasks});

  final EquipmentLine line;

  /// Tasks of this line, each limited to the slots that belong to it.
  final List<EquipmentTaskView> tasks;
}

@immutable
class EquipmentTaskView {
  const EquipmentTaskView({required this.task, required this.slots});

  final TaskView task;
  final List<SlotView> slots;

  int get required => slots.where((s) => s.slot.required).length;
  int get synced => slots.where((s) => s.slot.required && s.status.isReceived).length;
  int get covered => slots.where((s) => s.slot.required && s.status.isCovered).length;
  List<String> get serialValues => [for (final s in slots) ?s.serialValue];
}

/// A job as every screen shows it: the stored package with this device's
/// unsynced work laid over it.
@immutable
class JobView {
  const JobView({required this.stored, required this.local, required this.tasks});

  final StoredPackage stored;
  final LocalEvidence local;

  /// In checklist order.
  final List<TaskView> tasks;

  JobPackage get package => stored.package;
  FieldJob get job => package.job;

  TaskView? task(String taskId) => tasks.where((t) => t.task.taskId == taskId).firstOrNull;

  TaskView? taskByCode(String code) => tasks.where((t) => t.task.code == code).firstOrNull;

  /// The arrival task (CHK-01), when the template has one.
  TaskView? get checkInTask => tasks.where((t) => t.task.isLocationCheck && t.task.required).firstOrNull;

  bool get isCheckedIn {
    final task = checkInTask;
    return task == null || task.covered >= task.required;
  }

  /// Checklist rows. [mineOnly] keeps the user's own requirements plus the
  /// shared arrival check.
  List<ChecklistGroup> groups({bool mineOnly = false}) {
    final byKey = <String, List<TaskView>>{};
    for (final t in tasks) {
      if (!t.task.isFieldCapture) continue;
      if (mineOnly && !t.task.isMine && !(t.task.isLocationCheck && t.task.required)) continue;
      byKey.putIfAbsent(t.task.groupCode ?? t.task.code, () => []).add(t);
    }
    return [
      for (final MapEntry(:key, value: members) in byKey.entries)
        ChecklistGroup(
          key: key,
          label: members.first.task.groupLabel ?? members.first.task.label,
          stage: members.first.task.stage,
          tasks: members,
          state: groupState(members.map((t) => t.state)),
          synced: _sum(members, (t) => t.synced),
          covered: _sum(members, (t) => t.covered),
          required: _sum(members, (t) => t.required),
          held: _sum(members, (t) => t.held),
          refused: _sum(members, (t) => t.refused),
        ),
    ];
  }

  static int _sum(List<TaskView> tasks, int Function(TaskView) value) =>
      tasks.where((t) => t.task.required).fold(0, (sum, t) => sum + value(t));

  /// Complete and applicable requirements, counted as the server counts them
  /// for M03, M04 and the job lists.
  EvidenceProgress get progress => _progress([
        for (final t in tasks)
          if (t.task.isFieldCapture && t.task.required && t.required > 0) t.state,
      ]);

  /// Complete and applicable checklist rows ("9 of 10 groups complete", M05).
  EvidenceProgress groupProgress({bool mineOnly = false}) => _progress([
        for (final g in groups(mineOnly: mineOnly))
          if (g.state != RequirementState.notRequired) g.state,
      ]);

  static EvidenceProgress _progress(List<RequirementState> states) {
    final complete = states.where((s) => s == RequirementState.complete).length;
    return EvidenceProgress(
      complete: complete,
      applicable: states.length,
      percent: FieldFormatters.percent(complete, states.length),
    );
  }

  List<EquipmentView> equipment({EquipmentCategory? category}) => [
        for (final line in package.equipment)
          if (category == null || line.category == category)
            EquipmentView(
              line: line,
              tasks: [
                for (final t in tasks)
                  if (t.slots.where((s) => _belongsTo(line, t, s)).toList() case final slots when slots.isNotEmpty)
                    EquipmentTaskView(task: t, slots: slots),
              ],
            ),
      ];

  static bool _belongsTo(EquipmentLine line, TaskView task, SlotView slot) =>
      (slot.slot.equipmentLineId ?? task.task.equipmentLineId) == line.equipmentLineId;

  /// The unit when a single one was returned, else the task.
  String _returnedLabel(TaskView returned) {
    final slots = package.openCorrection(returned.task.taskId)?.slotIds ?? const [];
    final slot = slots.length == 1 && returned.slots.length > 1 ? returned.slot(slots.single)?.slot.label.trim() : null;
    return slot == null || slot.isEmpty ? returned.task.label : slot;
  }

  /// `Battery serials` → `battery serials`; `PV serials` stays.
  static String _inSentence(String label) =>
      label.length > 1 && label[1] == label[1].toLowerCase() ? label[0].toLowerCase() + label.substring(1) : label;

  /// The single next step: check in, answer a returned item, capture, hand off.
  NextAction get nextAction {
    if (job.readOnly || !fieldWorkJobStatuses.contains(job.status) || !job.permissions.canCapture) {
      return NextAction.nothing;
    }
    final arrival = checkInTask;
    if (arrival != null && !isCheckedIn && job.status != 'field_submitted' && job.status != 'in_review') {
      return NextAction(type: NextActionType.checkIn, label: 'Check in on site', taskId: arrival.task.taskId);
    }
    final returned = tasks.where((t) => t.task.isMine && (t.task.openIssue?.isCorrection ?? false)).firstOrNull;
    if (returned != null) {
      return NextAction(
        type: NextActionType.resubmit,
        label: 'Resolve ${_inSentence(_returnedLabel(returned))}',
        taskId: returned.task.taskId,
        issueId: returned.task.openIssue!.issueId,
      );
    }
    final capture = tasks.where((t) => t.task.isFieldCapture && t.canCapture && t.covered < t.required).firstOrNull;
    if (capture != null) {
      return NextAction(type: NextActionType.capture, label: 'Capture ${capture.task.label}', taskId: capture.task.taskId);
    }
    if (job.isLead && (job.status == 'in_progress' || job.status == 'correction')) {
      return const NextAction(type: NextActionType.handoff, label: 'Check field evidence and send to the office');
    }
    return NextAction.nothing;
  }
}

/// Lays [local] over [stored].
JobView buildJobView(StoredPackage stored, LocalEvidence local) {
  final package = stored.package;
  final tasks = [...package.tasks]..sort((a, b) => a.displayOrder.compareTo(b.displayOrder));
  final slotViews = {
    for (final t in tasks) t.taskId: [for (final s in t.slots) _slotView(t, s, stored, local)],
  };

  final arrivals = {
    for (final t in tasks)
      if (t.isLocationCheck) t.taskId: local.checkIns.where((c) => c.row.taskId == null || c.row.taskId == t.taskId).lastOrNull,
  };

  int syncedOf(PackageTask t) {
    if (t.isLocationCheck) {
      final arrival = arrivals[t.taskId];
      final acknowledged = arrival != null && arrival.row.acknowledgedAt != null && arrival.isAccepted;
      return t.received == 0 && acknowledged && _isNewerThan(arrival.row.acknowledgedAt, stored) ? 1 : t.received;
    }
    if (t.slots.isEmpty) return t.received;
    final counted = slotViews[t.taskId]!.where((s) => s.slot.required && s.status.isReceived).length;
    // Flagged and restricted records are on the server too; never report fewer than it counts.
    return counted > t.received ? counted : t.received;
  }

  int coveredOf(PackageTask t) {
    final synced = syncedOf(t);
    if (t.isLocationCheck) {
      final arrival = arrivals[t.taskId];
      return synced == 0 && arrival != null && arrival.syncState.isWaiting && arrival.isAccepted ? 1 : synced;
    }
    final covered = slotViews[t.taskId]!.where((s) => s.slot.required && s.status.isCovered).length;
    return covered > synced ? covered : synced;
  }

  final covered = {for (final t in tasks) t.taskId: coveredOf(t)};
  return JobView(
    stored: stored,
    local: local,
    tasks: [
      for (final t in tasks)
        () {
          final synced = syncedOf(t);
          final lock = dependencyLock(t, tasks, (p) => isPrerequisiteMet(p, covered[p.taskId]!));
          final closed = isStageClosed(t, job: package.job, tasks: tasks);
          final block = captureBlock(t, job: package.job, stageClosed: closed, lockedReason: lock);
          return TaskView(
            task: t,
            slots: slotViews[t.taskId]!,
            state: requirementState(t, received: synced, covered: covered[t.taskId]!, lockedReason: lock),
            synced: synced,
            covered: covered[t.taskId]!,
            held: slotViews[t.taskId]!.where((s) => s.status == SlotStatus.held).length,
            refused: t.isLocationCheck
                ? (arrivals[t.taskId]?.syncState == LocalSyncState.refused ? 1 : 0)
                : slotViews[t.taskId]!.where((s) => s.status == SlotStatus.refused).length,
            stageClosed: closed,
            lockedReason: lock,
            block: block,
            checkIn: arrivals[t.taskId],
            correction: block == CaptureBlock.needsCorrection && allowsNewCapture(t)
                ? package.openCorrection(t.taskId)
                : null,
          );
        }(),
    ],
  );
}

/// An acknowledgement counts over the package only until a newer package
/// arrives; from then on the server's own state is shown.
bool _isNewerThan(DateTime? acknowledgedAt, StoredPackage stored) =>
    acknowledgedAt != null && !acknowledgedAt.isBefore(stored.fetchedAt);

SlotView _slotView(PackageTask task, TaskSlot slot, StoredPackage stored, LocalEvidence local) {
  final capture = local.captures
      .where((c) => c.row.taskId == task.taskId && c.row.slotId == slot.slotId && c.row.state != LocalCaptureState.draft)
      .lastOrNull;
  final serial =
      local.serials.where((s) => s.row.taskId == task.taskId && s.row.slotId == slot.slotId).lastOrNull;
  return SlotView(
    slot: slot,
    status: _slotStatus(task, slot, stored, capture, serial),
    capture: capture,
    serial: serial,
  );
}

SlotStatus _slotStatus(PackageTask task, TaskSlot slot, StoredPackage stored, CaptureRecord? capture, SerialRecord? serial) {
  final server = switch (slot.state) {
    'received' => SlotStatus.received,
    'accepted' => SlotStatus.accepted,
    'flagged' => SlotStatus.flagged,
    'restricted' => SlotStatus.held,
    'duplicate' => SlotStatus.duplicate,
    'not_required' => SlotStatus.notRequired,
    _ => slot.required ? SlotStatus.missing : SlotStatus.notRequired,
  };
  if (server == SlotStatus.accepted || server == SlotStatus.notRequired) return server;

  // A serial task is covered by its serial; the label frame alone is not enough.
  final LocalSyncState? state;
  final DateTime? acknowledgedAt;
  if (task.isSerialScan) {
    state = serial?.syncState;
    acknowledgedAt = serial?.row.acknowledgedAt;
  } else {
    state = capture?.syncState;
    acknowledgedAt = capture?.row.acknowledgedAt;
  }
  if (state == null) return server;
  if (acknowledgedAt != null && !_isNewerThan(acknowledgedAt, stored)) return server;
  return switch (state) {
    LocalSyncState.synced => SlotStatus.received,
    LocalSyncState.queued => SlotStatus.queued,
    LocalSyncState.uploading => SlotStatus.uploading,
    LocalSyncState.failed => SlotStatus.failed,
    LocalSyncState.refused => SlotStatus.refused,
    LocalSyncState.held => SlotStatus.held,
    LocalSyncState.duplicate => SlotStatus.duplicate,
    LocalSyncState.draft => server,
  };
}
