import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/checklist_kind.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/routing/routes.dart';
import 'evidence_stage.dart';

/// First photo or scan the user can take now, or null.
String? nextCaptureLocation(JobView view) => _location(view, _open(view).firstOrNull);

/// After [done] was recorded: its own next slot, then its stage. The mid-stage
/// and completion selfies continue with any task that is open.
String? nextCaptureAfter(JobView view, PackageTask done) {
  final open = _open(view).toList();
  final same = open.where((t) => t.task.taskId == done.taskId).firstOrNull;
  final stage = open.where((t) => t.task.stage == done.stage).firstOrNull;
  final anyStage = done.evidenceType == EvidenceTypes.selfie && done.stage != 'arrival';
  return _location(view, same ?? stage ?? (anyStage ? open.firstOrNull : null));
}

/// Camera or scanner for the next returned slot of [task], from M15 and M16;
/// null when every returned slot has new evidence, or when only the original
/// or a compliance review can answer the correction.
String? correctionCaptureLocation(JobView view, TaskView task) {
  final slotId = task.nextReturnedSlot?.slot.slotId;
  if (slotId == null) return null;
  return usesScanner(task.task)
      ? Routes.scan(view.job.jobId, task.task.taskId, slotId: slotId)
      : Routes.camera(view.job.jobId, task.task.taskId, slotId: slotId);
}

Iterable<TaskView> _open(JobView view) =>
    view.tasks.where((t) => t.canCapture && !t.task.isLocationCheck && t.nextEmptySlot != null);

String? _location(JobView view, TaskView? next) {
  if (next == null) return null;
  final jobId = view.job.jobId;
  final slotId = next.nextEmptySlot!.slot.slotId;
  return usesScanner(next.task)
      ? Routes.scan(jobId, next.task.taskId, slotId: slotId)
      : Routes.camera(jobId, next.task.taskId, slotId: slotId);
}

/// Checklist of the user's role on the job (M05, M34 or M36).
String checklistLocation(String jobId, FieldJob? job) =>
    Routes.checklist(jobId, view: ChecklistKind.forRoles(job?.myRoles ?? const []).view);
