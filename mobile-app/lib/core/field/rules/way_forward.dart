import '../../issues/report_service.dart' show HoldReason;
import '../../routing/routes.dart';
import 'job_view.dart';
import 'policies.dart';

/// Screen that continues a task whose camera stays closed.
typedef WayForward = ({String label, String icon, String location});

/// The correction request of returned work, the compliance review of held
/// work, or the form that asks for one when the stage is over. Null when the
/// task waits for something else or for someone else.
WayForward? wayForward(JobView view, TaskView task, {String? slotId}) {
  final jobId = view.job.jobId;
  if (issueLocation(view, task) case final location?) {
    return task.task.openIssue!.isHold
        ? (label: 'View compliance review', icon: 'shield-alert', location: location)
        : (label: 'Open correction request', icon: 'alert-circle', location: location);
  }
  if (task.block != CaptureBlock.stageClosed || !task.task.isMine || !view.job.permissions.canRaiseIssue) return null;
  if (task.covered >= task.required) return null;
  return (
    label: 'Request compliance review',
    icon: 'shield-alert',
    location: Routes.complianceReview(
      jobId,
      taskId: task.task.taskId,
      slotId: slotId,
      reason: HoldReason.stageMissed.wire,
    ),
  );
}

/// M15 or M48 for the open issue of the user's own task.
String? issueLocation(JobView view, TaskView task) {
  final issue = task.task.openIssue;
  if (issue == null || !task.task.isMine) return null;
  final jobId = view.job.jobId;
  if (issue.isCorrection) return Routes.correction(jobId, issue.issueId);
  return issue.isHold ? Routes.evidenceOnHold(jobId, issue.issueId) : null;
}
