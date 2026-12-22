import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/issues/issue_models.dart';
import 'correction_answers.dart';

/// The request as far as the saved job knows it, for opening it offline before
/// it was ever loaded. What the job does not carry stays null.
FieldIssue? issueFromPackage(JobView view, String issueId) {
  final issue = view.package.myIssues.where((i) => i.issueId == issueId).firstOrNull;
  if (issue == null) return null;
  final task = issue.taskId == null ? null : view.package.task(issue.taskId!);
  final status = IssueStatus.parse(issue.status);
  final isHold = issue.kind == 'hold';
  return FieldIssue(
    issueId: issue.issueId,
    reference: issue.reference,
    isHold: isHold,
    status: status,
    jobId: view.job.jobId,
    jobNumber: view.job.jobNumber,
    taskId: issue.taskId,
    slotId: issue.slotIds.length == 1 ? issue.slotIds.single : null,
    slotIds: issue.slotIds,
    targetLabel: _target(task, issue.slotIds),
    reasonCode: issue.reasonCode,
    reasonLabel: '',
    instructions: issue.instructions,
    assigneeName: task?.assigneeName,
    dueAt: issue.dueAt,
    countLabel: (task?.isSerialScan ?? false) ? 'Accepted serials' : 'Accepted photos',
    acceptedCount: task?.acceptedQuantity ?? 0,
    requiredCount: task?.requiredQuantity ?? 0,
    correctionPolicy: task?.correctionPolicy ?? '',
    submissionBlocked: true,
    canAct: !isHold && status == IssueStatus.open && (task?.isMine ?? false),
    stageLabel: task?.stageLabel,
    taskLabel: task?.label,
  );
}

String _target(PackageTask? task, List<String> slotIds) {
  if (task == null) return 'Returned work';
  final slots = task.slots.where((s) => slotIds.contains(s.slotId)).toList();
  return slots.length == 1 ? slotLabel(task, slots.single) : task.label;
}
