import 'package:flutter/foundation.dart';

import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/field/rules/way_forward.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/field_formatters.dart';

export '../../../core/field/rules/checklist_kind.dart';

/// How one checklist row looks. The pill never reads "0 / 0" and green always
/// means received by the server.
@immutable
class RowStatus {
  const RowStatus({required this.tone, required this.icon, required this.state, this.count, this.detail});

  /// [strict] marks time-sensitive rows red while something is missing (M34).
  factory RowStatus.of({
    required RequirementState state,
    required int synced,
    required int covered,
    required int required,
    int held = 0,
    int refused = 0,
    bool strict = false,
    String? lockedReason,
    String? notRequiredReason,
  }) {
    if (state == RequirementState.notRequired || required == 0) {
      return RowStatus(
        tone: Tone.neutral,
        icon: RequirementState.notRequired.icon,
        state: 'Not required',
        detail: notRequiredReason,
      );
    }
    if (state == RequirementState.locked) {
      return RowStatus(tone: Tone.neutral, icon: state.icon, state: 'Locked', detail: lockedReason);
    }
    final waiting = covered - synced;
    final allWaiting = state == RequirementState.inProgress && covered >= required && waiting > 0;
    final detail = [
      if (waiting > 0) '$waiting waiting to upload',
      if (refused > 0) '$refused not received by the office',
      if (held > 0) '$held held for review',
    ].join(' • ');
    final open = state == RequirementState.notStarted || state == RequirementState.inProgress;
    final overdue = open && (strict || refused > 0);
    return RowStatus(
      tone: allWaiting
          ? Tone.yellow
          : overdue
              ? Tone.red
              : state.tone,
      icon: allWaiting
          ? 'clock-3'
          : overdue
              ? 'alert-circle'
              : state.icon,
      state: allWaiting
          ? 'Waiting to upload'
          : switch (state) {
              RequirementState.complete => 'Complete',
              RequirementState.inProgress => 'In progress',
              RequirementState.attention => 'Returned',
              RequirementState.onHold => 'On hold',
              _ => 'Not started',
            },
      count: FieldFormatters.fraction(allWaiting ? covered : synced, required),
      detail: detail.isEmpty ? null : detail,
    );
  }

  factory RowStatus.ofGroup(ChecklistGroup group) => RowStatus.of(
        state: group.state,
        synced: group.synced,
        covered: group.covered,
        required: group.required,
        held: group.held,
        refused: group.refused,
        lockedReason: group.lockedReason,
        notRequiredReason: group.notRequiredReason,
      );

  factory RowStatus.ofTask(TaskView task) => RowStatus.of(
        state: task.state,
        synced: task.synced,
        covered: task.covered,
        required: task.required,
        held: task.held,
        refused: task.refused,
        lockedReason: task.lockedReason,
        notRequiredReason: task.task.notRequiredReason,
      );

  final Tone tone;

  /// Lucide key.
  final String icon;

  /// State in words.
  final String state;

  /// `5 / 6`; null for rows without a count.
  final String? count;
  final String? detail;

  /// Electrical rows use words instead of counts (M36).
  String get word => switch (state) {
        'Waiting to upload' => 'Queued',
        'Not started' => 'Missing',
        _ => state,
      };
}

/// Checklist groups in template order, with not-required ones last (M05).
List<ChecklistGroup> orderedGroups(JobView view) {
  final groups = view.groups();
  bool last(ChecklistGroup g) => g.state == RequirementState.notRequired;
  return [...groups.where((g) => !last(g)), ...groups.where(last)];
}

/// Rows and uploads that need someone to act: returned groups, failed uploads
/// and items the server refused.
int alertCount(JobView view, {required int failedUploads}) => view.groups().fold(
      failedUploads,
      (sum, g) => sum + g.refused + (g.state == RequirementState.attention ? 1 : 0),
    );

/// One row of "Assigned equipment" (M34): a task, or the part of a task that
/// belongs to one equipment line.
@immutable
class EquipmentRow {
  const EquipmentRow({required this.task, required this.slots, required this.label, this.line});

  final TaskView task;
  final EquipmentLine? line;
  final List<SlotView> slots;
  final String label;

  Iterable<SlotView> get _required => slots.where((s) => s.slot.required);
  int get required => _required.length;
  int get synced => _required.where((s) => s.status.isReceived).length;
  int get covered => _required.where((s) => s.status.isCovered).length;
  int get held => _required.where((s) => s.status == SlotStatus.held).length;
  int get refused => _required.where((s) => s.status == SlotStatus.refused).length;
  int get missing => required - covered;
  int get waiting => _required.where((s) => s.status.isWaiting).length;

  bool get isRequired => task.state != RequirementState.notRequired && required > 0;

  SlotView? get nextEmptySlot => _required.where((s) => !s.status.isCovered).firstOrNull;

  RequirementState get state {
    final own = task.state;
    if (own == RequirementState.notRequired ||
        own == RequirementState.attention ||
        own == RequirementState.onHold ||
        own == RequirementState.locked) {
      return own;
    }
    if (required > 0 && synced >= required) return RequirementState.complete;
    return covered > 0 ? RequirementState.inProgress : RequirementState.notStarted;
  }

  RowStatus get status => RowStatus.of(
        state: state,
        synced: synced,
        covered: covered,
        required: required,
        held: held,
        refused: refused,
        strict: task.task.timeSensitive,
        lockedReason: task.lockedReason,
        notRequiredReason: task.task.notRequiredReason,
      );
}

/// The caller's label and serial tasks, split by equipment line.
List<EquipmentRow> equipmentRows(JobView view) {
  final rows = <EquipmentRow>[];
  for (final t in view.tasks) {
    if (!t.task.isMine || !t.task.isFieldCapture) continue;
    if (t.task.evidenceType != EvidenceTypes.labelPhoto && !t.task.isSerialScan) continue;
    final byLine = <String?, List<SlotView>>{};
    for (final slot in t.slots) {
      byLine.putIfAbsent(slot.slot.equipmentLineId ?? t.task.equipmentLineId, () => []).add(slot);
    }
    if (byLine.isEmpty) byLine[t.task.equipmentLineId] = const [];
    for (final MapEntry(key: lineId, value: slots) in byLine.entries) {
      final line = view.package.line(lineId);
      rows.add(EquipmentRow(
        task: t,
        line: line,
        slots: slots,
        label: byLine.length > 1 && line != null ? '${t.task.label} • ${line.model}' : t.task.label,
      ));
    }
  }
  final labels = rows.map((r) => r.label).toList();
  return [
    for (final row in rows)
      // Two lines of the same model need their line number to be told apart.
      row.line != null && labels.where((l) => l == row.label).length > 1
          ? EquipmentRow(task: row.task, line: row.line, slots: row.slots, label: '${row.label} • Line ${row.line!.lineNo}')
          : row,
  ];
}

/// The first row with a unit the caller can record now, time-sensitive first.
EquipmentRow? nextEquipmentRow(List<EquipmentRow> rows) {
  final open = rows.where((r) => r.task.canCapture && r.nextEmptySlot != null);
  return open.where((r) => r.task.task.timeSensitive).firstOrNull ?? open.firstOrNull;
}

/// `panel`, `inverter`, `module`… as counted in sentences.
String unitNoun(EquipmentLine? line) => switch (line?.category) {
      EquipmentCategory.panel => 'panel',
      EquipmentCategory.inverter => 'inverter',
      EquipmentCategory.battery => line!.serialUnit == null || line.serialUnit == 'unit' ? 'battery' : line.serialUnit!,
      _ => 'unit',
    };

String _plural(String noun) => noun == 'battery' ? 'batteries' : '${noun}s';

const List<String> _numbers = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/// `One panel remains`, `12 panels remain`.
String remainingTitle(int missing, EquipmentLine? line) {
  final noun = unitNoun(line);
  final number = missing <= _numbers.length ? _numbers[missing - 1] : '$missing';
  return missing == 1 ? '$number $noun remains' : '$number ${_plural(noun)} remain';
}

/// `Scan panel 22`, or `Capture Inverter label`.
String captureLabel(EquipmentRow row) {
  final slot = row.nextEmptySlot;
  if (!row.task.task.isSerialScan || slot == null) return 'Capture ${row.label}';
  return 'Scan ${unitNoun(row.line)} ${FieldFormatters.slotNumber(slot.slot.slotNo, row.task.slots.length)}';
}

/// Rows of M36: the caller's photos and labels, then the certificate task.
List<TaskView> electricalRows(JobView view) => [
      ...view.tasks.where((t) => t.task.isMine && t.task.isFieldCapture && !t.task.isLocationCheck),
      ...view.tasks.where(isCertificate),
    ];

/// DOC-01: reviewed by the office, never issued by this app.
bool isCertificate(TaskView task) => task.task.code == 'DOC-01';

/// Pill of the certificate row. The package carries only the task state.
RowStatus certificateStatus(TaskView task) => switch (task.state) {
      RequirementState.notRequired => RowStatus.ofTask(task),
      RequirementState.complete => const RowStatus(tone: Tone.green, icon: 'circle-check', state: 'Reviewed'),
      RequirementState.attention => const RowStatus(tone: Tone.red, icon: 'alert-circle', state: 'Returned'),
      RequirementState.inProgress => const RowStatus(tone: Tone.yellow, icon: 'clock-3', state: 'In review'),
      _ => const RowStatus(tone: Tone.yellow, icon: 'clock-3', state: 'Pending'),
    };

/// Where tapping a task leads: a screen for its capture type, or null for the
/// read-only details sheet.
///
/// [slots] and [lineId] narrow a task to one equipment line (M34).
String? taskRoute(JobView view, TaskView t, {List<SlotView>? slots, String? lineId}) {
  final jobId = view.job.jobId;
  final task = t.task;
  if (t.state == RequirementState.notRequired) return null;
  // Returned and held work is answered on its own screens (M15, M48).
  if (task.openIssue != null) return issueLocation(view, t);
  if (task.isLocationCheck) return canCheckIn(view) ? Routes.checkIn(jobId) : null;
  if (!task.isMine) return null;

  final candidates = slots ?? t.slots;
  final empty = candidates.where((s) => s.slot.required && !s.status.isCovered).firstOrNull;
  if (task.isSerialScan) {
    final lines = {for (final s in candidates) s.slot.equipmentLineId ?? task.equipmentLineId}.nonNulls;
    final line = lineId ?? (lines.length == 1 ? lines.single : null);
    if (line != null) return Routes.equipment(jobId, line);
    return t.canCapture && empty != null ? Routes.scan(jobId, task.taskId, slotId: empty.slot.slotId) : null;
  }
  // What the server refused is looked at first; it can be taken again from there.
  if (empty?.status == SlotStatus.refused && empty!.capture != null) return Routes.review(jobId, empty.capture!.id);
  if (t.canCapture && empty != null) return Routes.camera(jobId, task.taskId, slotId: empty.slot.slotId);
  final original = candidates.map((s) => s.capture).nonNulls.lastOrNull;
  return original == null ? null : Routes.review(jobId, original.id);
}

/// Route that records the next missing item of a task (bottom buttons).
String? captureRoute(JobView view, TaskView t, {SlotView? slot}) {
  final next = slot ?? t.nextEmptySlot;
  if (!t.canCapture || next == null) return null;
  final jobId = view.job.jobId;
  return t.task.isSerialScan
      ? Routes.scan(jobId, t.task.taskId, slotId: next.slot.slotId)
      : Routes.camera(jobId, t.task.taskId, slotId: next.slot.slotId);
}

bool canCheckIn(JobView view) =>
    !view.job.readOnly && view.job.permissions.canCheckIn && view.checkInTask != null && !isLockedRecord(view.job);

/// Approved and exported jobs change only through an office amendment.
bool isLockedRecord(FieldJob job) => const {'approved', 'exported', 'cancelled', 'archived'}.contains(job.status);
