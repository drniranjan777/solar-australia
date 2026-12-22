import 'package:flutter/foundation.dart';

import '../../../core/field/rules/job_view.dart';
import '../../../core/field/rules/policies.dart';
import '../../../core/theme/solara_tokens.dart';
import 'serial_status.dart';
import 'serial_units.dart';

/// Why a slot cannot be scanned now, in the words shown to the user.
@immutable
class ScanNotice {
  const ScanNotice(this.title, this.message, {this.tone = Tone.neutral, this.icon = 'lock', this.needsCheckIn = false});

  final String title;
  final String? message;
  final Tone tone;
  final String icon;

  /// Checking in on site removes the block.
  final bool needsCheckIn;
}

const ScanNotice _closed = ScanNotice('Scanning is closed for this task', 'Ask your reviewer.');

/// Null when the camera may open for [slot]. Without a slot only the task is judged.
ScanNotice? scanNotice(JobView view, TaskView task, [SlotView? slot]) {
  if (!takesSerial(task.task)) return const ScanNotice('Nothing to scan here', 'This task does not record a serial.');
  switch (task.block) {
    case null:
      break;
    case CaptureBlock.needsCorrection when slot == null ? task.correction != null : _answersCorrection(task, slot):
      break;
    case CaptureBlock.dependency:
      if (_waitsForCheckIn(view, task)) {
        return const ScanNotice('Check in at the site first.', null, tone: Tone.red, icon: 'alert-circle', needsCheckIn: true);
      }
      return ScanNotice('Locked', task.lockedReason);
    case CaptureBlock.needsCorrection:
      return const ScanNotice(
        'This task was returned',
        'The correction request says what is needed.',
        tone: Tone.red,
        icon: 'alert-circle',
      );
    case CaptureBlock.onHold:
      return const ScanNotice('On hold', 'The office is assessing this task.', tone: Tone.yellow, icon: 'shield-alert');
    case CaptureBlock.notAssigned:
      final name = task.task.assigneeName;
      return ScanNotice('Not assigned to you', name == null ? null : 'Assigned to $name.');
    case CaptureBlock.notRequired:
      return ScanNotice('Not required', task.task.notRequiredReason, icon: 'minus');
    case CaptureBlock.stageClosed:
      return const ScanNotice(
        'This stage has passed',
        'Do not recreate it. Request a compliance review.',
        tone: Tone.red,
        icon: 'triangle-alert',
      );
    case CaptureBlock.notCapturedInApp || CaptureBlock.jobNotActive || CaptureBlock.accepted:
      return _closed;
  }
  if (!task.task.acceptsBarcode) {
    return const ScanNotice('Code scanning is not set up', 'This task does not accept barcodes or QR codes. Ask your reviewer.');
  }
  if (slot == null) return null;
  if (!slot.slot.required) return const ScanNotice('Not required', null, icon: 'minus');
  if (lineOf(view.package, task.task, slot.slot) == null) {
    return const ScanNotice('Equipment not confirmed', 'Waiting for the office to confirm this equipment line.');
  }
  if (serialStatus(task, slot).isCovered && task.retake != RetakeDecision.allowed && !_answersCorrection(task, slot)) {
    return const ScanNotice('Already scanned', 'The original scan counts and cannot be replaced.');
  }
  return null;
}

bool _waitsForCheckIn(JobView view, TaskView task) {
  final arrival = view.checkInTask;
  return arrival != null && !view.isCheckedIn && task.task.dependsOn.contains(arrival.task.taskId);
}

/// Whether the recorded scan of [slot] may be taken again: always while it has
/// not left the phone, afterwards only if the correction policy allows it.
bool canRescan(TaskView task, SlotView slot) =>
    (task.block == null || _answersCorrection(task, slot)) &&
    task.task.acceptsBarcode &&
    (_answersCorrection(task, slot) ||
        task.retake == RetakeDecision.allowed || _isUnsent(slot) || serialStatus(task, slot) == SlotStatus.duplicate);

bool _answersCorrection(TaskView task, SlotView slot) => task.correctionFor(slot.slot) != null;

bool _isUnsent(SlotView slot) => slot.serial != null && slot.serial!.row.serverSerialId == null && slot.serial!.row.acknowledgedAt == null;
