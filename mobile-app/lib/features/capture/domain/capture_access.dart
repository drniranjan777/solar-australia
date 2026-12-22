import 'package:flutter/foundation.dart';

import '../../../core/field/rules/job_view.dart';
import '../../../core/field/rules/policies.dart';
import '../../../core/theme/solara_tokens.dart';
import 'evidence_stage.dart';

enum NoticeAction { checkIn, openScanner }

/// Why the camera cannot be used now, in the words shown to the user.
@immutable
class CaptureNotice {
  const CaptureNotice(this.title, {this.message, this.tone = Tone.neutral, this.icon = 'lock', this.action});

  final String title;
  final String? message;
  final Tone tone;
  final String icon;

  /// What the user can do about it here.
  final NoticeAction? action;
}

/// Null when [slot] of [task] may be photographed now.
CaptureNotice? captureNotice(JobView view, TaskView task, SlotView? slot) {
  if (usesScanner(task.task)) {
    return const CaptureNotice('This task uses the scanner', icon: 'scan-barcode', action: NoticeAction.openScanner);
  }
  switch (task.block) {
    case null:
      break;
    case CaptureBlock.needsCorrection when slot != null && task.correctionFor(slot.slot) != null:
      return null;
    case CaptureBlock.dependency:
      final arrival = view.checkInTask;
      if (arrival != null && !view.isCheckedIn && task.task.dependsOn.contains(arrival.task.taskId)) {
        return const CaptureNotice(
          'Check in at the site first.',
          tone: Tone.red,
          icon: 'alert-circle',
          action: NoticeAction.checkIn,
        );
      }
      return CaptureNotice('Locked', message: task.lockedReason);
    case CaptureBlock.stageClosed:
      return CaptureNotice(
        stagePassedTitle(task.task),
        message: 'Do not recreate it. Request a compliance review.',
        tone: Tone.red,
        icon: 'triangle-alert',
      );
    case CaptureBlock.needsCorrection:
      return const CaptureNotice(
        'This task was returned',
        message: 'The correction request says what is needed.',
        tone: Tone.red,
        icon: 'alert-circle',
      );
    case CaptureBlock.onHold:
      return const CaptureNotice(
        'On hold',
        message: 'The office is assessing this task.',
        tone: Tone.yellow,
        icon: 'shield-alert',
      );
    case CaptureBlock.notAssigned:
      final name = task.task.assigneeName;
      return CaptureNotice('Not assigned to you', message: name == null ? null : 'Assigned to $name.');
    case CaptureBlock.notRequired:
      return CaptureNotice('Not required', message: task.task.notRequiredReason, icon: 'minus');
    case CaptureBlock.accepted:
      return const CaptureNotice('Already accepted', message: 'The office accepted this evidence.');
    case CaptureBlock.jobNotActive:
      return const CaptureNotice('This job is not open for field work');
    case CaptureBlock.notCapturedInApp:
      return const CaptureNotice('This task does not take a photo');
  }
  if (slot == null || !slot.slot.required) {
    return task.covered >= task.required && task.required > 0
        ? const CaptureNotice('All photos are taken', message: 'Open a photo from the checklist to see it.')
        : const CaptureNotice('Not required', icon: 'minus');
  }
  if (slot.status.isCovered && task.retake != RetakeDecision.allowed) {
    return const CaptureNotice(
      'Photo already taken',
      message: 'Only the original counts. It cannot be replaced.',
    );
  }
  return null;
}
