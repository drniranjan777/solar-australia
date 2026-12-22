import '../../../core/field/rules/job_view.dart';
import '../../../core/field/rules/policies.dart';
import '../../../core/issues/issue_models.dart';
import '../../../core/routing/routes.dart';
import '../../capture/domain/evidence_stage.dart';
import 'correction_answers.dart';

/// What the user can do about a correction (M15).
enum CorrectionPath {
  /// Everything returned is on the server: send it back to review.
  resubmit,

  /// Recorded on this device and not sent yet: sync it, then resubmit.
  syncOriginal,

  /// The server refused what was recorded for it.
  refused,

  /// The policy and the stage allow new evidence.
  capture,

  /// The stage is over, so only the office can decide.
  stagePassed,

  /// The policy accepts the original only, and it is not on this device.
  originalOnly,

  /// A returned document is replaced on M52.
  replaceDocument,

  /// The task is already being assessed.
  onHold,

  /// The office works on it; nothing is needed from the field.
  office,

  /// The saved checklist is older than the request.
  outdated,

  /// The task or job takes no field work now.
  unavailable,
}

CorrectionPath correctionPath(FieldIssue issue, TaskView? task, CorrectionAnswers? answers) {
  if (issue.correctionPolicy == 'replace_document') return CorrectionPath.replaceDocument;
  if (const {'review_only', 'reissue'}.contains(issue.correctionPolicy)) return CorrectionPath.office;
  if (task == null || answers == null || answers.slots.isEmpty) return CorrectionPath.outdated;
  if (task.task.openIssue?.isHold ?? false) return CorrectionPath.onHold;
  if (answers.canResubmit) return CorrectionPath.resubmit;
  if (answers.isComplete) return CorrectionPath.syncOriginal;
  if (answers.refused.isNotEmpty) return CorrectionPath.refused;
  if (nextRecapture(issue, task, answers) != null) return CorrectionPath.capture;
  if (task.stageClosed) return CorrectionPath.stagePassed;
  if (task.task.openIssue?.issueId != issue.issueId) return CorrectionPath.outdated;
  if (!_retakeAllowed(issue) || !allowsNewCapture(task.task)) return CorrectionPath.originalOnly;
  return CorrectionPath.unavailable;
}

bool _retakeAllowed(FieldIssue issue) => switch (CorrectionPolicy.parse(issue.correctionPolicy)) {
      CorrectionPolicy.anyTime || CorrectionPolicy.currentStageOnly || CorrectionPolicy.serialCorrection => true,
      CorrectionPolicy.originalOnly || CorrectionPolicy.notCaptured => false,
    };

/// New evidence may answer [slot]: the request, the task and the stage allow it.
bool canRecapture(FieldIssue issue, TaskView task, SlotAnswer slot) =>
    !slot.state.isAnswered &&
    _retakeAllowed(issue) &&
    task.correction?.issueId == issue.issueId &&
    task.correctionFor(slot.slot) != null;

/// First returned slot that still needs evidence and may be captured again.
SlotAnswer? nextRecapture(FieldIssue issue, TaskView task, CorrectionAnswers answers) =>
    answers.missing.where((s) => canRecapture(issue, task, s)).firstOrNull;

/// Camera or scanner for [slot].
String recaptureLocation(String jobId, TaskView task, SlotAnswer slot) => usesScanner(task.task)
    ? Routes.scan(jobId, task.task.taskId, slotId: slot.slot.slotId)
    : Routes.camera(jobId, task.task.taskId, slotId: slot.slot.slotId);

/// M30 for a correction that cannot be met ("No original available").
String escalationLocation(FieldIssue issue) => Routes.complianceReview(
      issue.jobId,
      taskId: issue.taskId,
      slotId: issue.slotIds.length == 1 ? issue.slotIds.single : null,
      issueId: issue.issueId,
    );
