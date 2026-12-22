import 'package:flutter/foundation.dart';

import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/field/rules/policies.dart';
import '../../../core/utils/field_formatters.dart';
import 'scan_access.dart';
import 'serial_status.dart';
import 'serial_units.dart';

enum InverterItem { label, serial, photo }

/// What a tap on a row opens.
enum RowTarget { camera, scan, photo, serial }

/// One required record of an inverter (M50): its label photo, its serial or
/// another photo such as the installed view.
@immutable
class InverterRow {
  const InverterRow({
    required this.item,
    required this.label,
    required this.status,
    required this.task,
    required this.slot,
    this.detail,
    this.target,
    this.frameId,
  });

  final InverterItem item;
  final String label;
  final SlotStatus status;
  final TaskView task;
  final SlotView slot;

  /// Why the row cannot be recorded by this user now, or who records it.
  final String? detail;

  /// Null when there is nothing this user can open.
  final RowTarget? target;

  /// Capture or asset id of a recorded row.
  final String? frameId;
}

/// Rows of an inverter line. The label photo task INV-01 gives two rows, since
/// the photo and the serial read from it are recorded separately.
List<InverterRow> inverterRows(JobView view, EquipmentView equipment) {
  final rows = <InverterRow>[];
  for (final entry in equipment.tasks) {
    final task = entry.task;
    final several = entry.slots.length > 1;
    for (final slot in entry.slots.where((s) => s.slot.required)) {
      final unit = several ? ' ${FieldFormatters.slotNumber(slot.slot.slotNo, entry.slots.length)}' : '';
      if (task.task.evidenceType == EvidenceTypes.labelPhoto) {
        rows.add(_photoRow(task, slot, InverterItem.label, 'Inverter$unit model label'));
      } else if (!task.task.isSerialScan) {
        rows.add(_photoRow(task, slot, InverterItem.photo, '${task.task.label}$unit'));
      }
      if (takesSerial(task.task)) rows.add(_serialRow(view, task, slot, 'Inverter$unit serial'));
    }
  }
  return rows;
}

InverterRow _photoRow(TaskView task, SlotView slot, InverterItem item, String label) {
  final status = photoStatus(task, slot);
  final captureId = slot.capture?.id;
  final recorded = status != SlotStatus.missing;
  // The photo review shows what this phone recorded. A label photo of another
  // phone is shown with its serial.
  final frameId = captureId ?? (takesSerial(task.task) ? slot.slot.assetId : null);
  return InverterRow(
    item: item,
    label: label,
    status: status,
    task: task,
    slot: slot,
    detail: recorded ? null : _blockedDetail(task),
    frameId: frameId,
    target: recorded
        ? (frameId == null ? null : (captureId == null ? RowTarget.serial : RowTarget.photo))
        : (task.canCapture ? RowTarget.camera : null),
  );
}

InverterRow _serialRow(JobView view, TaskView task, SlotView slot, String missingLabel) {
  final status = serialStatus(task, slot);
  final value = slot.serialValue;
  final frameId = frameIdOf(slot);
  final recorded = status != SlotStatus.missing;
  final notice = scanNotice(view, task, slot);
  return InverterRow(
    item: InverterItem.serial,
    label: recorded && value != null ? 'Serial $value' : missingLabel,
    status: status,
    task: task,
    slot: slot,
    detail: recorded ? null : _blockedDetail(task) ?? notice?.title,
    frameId: frameId,
    target: recorded ? (frameId == null ? null : RowTarget.serial) : (notice == null ? RowTarget.scan : null),
  );
}

String? _blockedDetail(TaskView task) => switch (task.block) {
      null => null,
      CaptureBlock.notAssigned => task.task.assigneeName == null ? 'Not assigned to you' : 'Assigned to ${task.task.assigneeName}',
      CaptureBlock.dependency => task.lockedReason,
      CaptureBlock.needsCorrection => 'Returned by the office',
      CaptureBlock.onHold => 'On hold',
      CaptureBlock.notRequired => task.task.notRequiredReason ?? 'Not required',
      _ => 'Capture is closed. Ask your reviewer.',
    };
