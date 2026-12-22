import '../models/job_package.dart';

/// Pure stage, dependency and retake rules (field-app-1 §0.10). They mirror
/// the server (backend field-rules.ts, field-work.ts); the server stays
/// authoritative and re-checks every item it receives.

/// Job statuses in which field work is accepted.
const Set<String> fieldWorkJobStatuses = {'assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'on_hold'};

/// What may be captured again, from `task.correctionPolicy`.
enum CorrectionPolicy {
  /// While the job accepts field work, e.g. the property view.
  anyTime,

  /// Until the stage closes, e.g. the start selfie.
  currentStageOnly,

  /// A wrong or damaged serial is rescanned while the stage is open.
  serialCorrection,

  /// Historic evidence: never taken again. Restore the original or escalate.
  originalOnly,

  /// Signatures and documents, handled outside the camera.
  notCaptured;

  static CorrectionPolicy parse(String wire) => switch (wire) {
        'retake_any_time' => anyTime,
        'retake_current_stage' || 'current_stage_only' => currentStageOnly,
        'serial_correction' => serialCorrection,
        'reissue' || 'replace_document' => notCaptured,
        // escalate_historic, review_only, original_only, and anything a newer
        // server may add: the strictest rule.
        _ => originalOnly,
      };
}

/// Why the camera cannot be opened for a task.
enum CaptureBlock {
  notCapturedInApp('NOT_CAPTURED_IN_APP'),
  notAssigned('NOT_ASSIGNED_TASK'),
  jobNotActive('JOB_NOT_ACTIVE'),
  notRequired('TASK_NOT_REQUIRED'),
  accepted('TASK_ACCEPTED'),
  onHold('TASK_ON_HOLD'),

  /// Returned work is answered through the correction request, with a reason.
  needsCorrection('RESUBMISSION_DETAILS_REQUIRED'),
  stageClosed('STAGE_CLOSED'),
  dependency('DEPENDENCY_UNMET');

  const CaptureBlock(this.wire);

  final String wire;
}

/// Result of asking to take a filled slot again.
enum RetakeDecision {
  allowed,

  /// The stage has passed: route to compliance review, never to the camera.
  escalate,

  /// Only the original counts: check the sync queue for it, or escalate.
  restoreOriginal,
  blocked,
}

/// Time-sensitive evidence closes when the server says so, at the hand-off, or
/// once evidence of a later stage was accepted by the office.
bool isStageClosed(PackageTask task, {required FieldJob job, required List<PackageTask> tasks}) {
  if (task.stageClosedAt != null) return true;
  if (!task.timeSensitive && CorrectionPolicy.parse(task.correctionPolicy) != CorrectionPolicy.currentStageOnly) {
    return false;
  }
  if (const {'field_submitted', 'in_review', 'approved', 'exported'}.contains(job.status)) return true;
  final order = stageOrder(tasks);
  final own = order.indexOf(task.stage);
  return tasks.any((t) =>
      order.indexOf(t.stage) > own &&
      t.isFieldCapture &&
      !t.isLocationCheck &&
      t.slots.any((s) => s.required && s.state == 'accepted'));
}

/// Stages in template order, taken from the tasks themselves.
List<String> stageOrder(List<PackageTask> tasks) {
  final sorted = [...tasks]..sort((a, b) => a.displayOrder.compareTo(b.displayOrder));
  final stages = <String>[];
  for (final t in sorted) {
    if (!stages.contains(t.stage)) stages.add(t.stage);
  }
  return stages;
}

/// "Complete {label} first" for the first unmet prerequisite, else null.
/// [isSatisfied] decides per prerequisite, so local captures can count.
String? dependencyLock(PackageTask task, List<PackageTask> tasks, bool Function(PackageTask prerequisite) isSatisfied) {
  for (final id in task.dependsOn) {
    final prerequisite = tasks.where((t) => t.taskId == id).firstOrNull;
    if (prerequisite == null || !prerequisite.required) continue;
    if (!isSatisfied(prerequisite)) return 'Complete ${prerequisite.label} first';
  }
  return null;
}

/// Prerequisite rule on server values plus [covered] slots held locally.
bool isPrerequisiteMet(PackageTask task, int covered) =>
    !task.required ||
    const {'submitted', 'accepted', 'not_required'}.contains(task.status) ||
    (task.requiredQuantity > 0 && covered >= task.requiredQuantity);

/// State of one requirement; precedence as on the server.
RequirementState requirementState(
  PackageTask task, {
  required int received,
  required int covered,
  required String? lockedReason,
}) {
  if (!task.required || task.status == 'not_required') return RequirementState.notRequired;
  if ((task.openIssue?.isCorrection ?? false) || task.status == 'returned') return RequirementState.attention;
  if ((task.openIssue?.isHold ?? false) || task.status == 'on_hold') return RequirementState.onHold;
  // Only what the server holds completes a requirement.
  if (task.status == 'accepted' || (task.requiredQuantity > 0 && received >= task.requiredQuantity)) {
    return RequirementState.complete;
  }
  if (covered > 0) return RequirementState.inProgress;
  if (lockedReason != null) return RequirementState.locked;
  if (task.status == 'in_progress' || task.status == 'submitted') return RequirementState.inProgress;
  return RequirementState.notStarted;
}

/// State of a checklist group from its requirements.
RequirementState groupState(Iterable<RequirementState> states) {
  bool all(Set<RequirementState> set) => states.every(set.contains);
  if (all({RequirementState.notRequired})) return RequirementState.notRequired;
  if (states.contains(RequirementState.attention)) return RequirementState.attention;
  if (states.contains(RequirementState.onHold)) return RequirementState.onHold;
  if (all({RequirementState.complete, RequirementState.notRequired})) return RequirementState.complete;
  if (states.any((s) => s == RequirementState.inProgress || s == RequirementState.complete)) {
    return RequirementState.inProgress;
  }
  if (all({RequirementState.locked, RequirementState.notRequired})) return RequirementState.locked;
  return RequirementState.notStarted;
}

/// Whether the user may open the camera for [task] now, and why not.
CaptureBlock? captureBlock(
  PackageTask task, {
  required FieldJob job,
  required bool stageClosed,
  required String? lockedReason,
}) {
  if (!EvidenceTypes.camera.contains(task.evidenceType)) return CaptureBlock.notCapturedInApp;
  if (!task.isMine || !job.permissions.canCapture) return CaptureBlock.notAssigned;
  if (job.readOnly || !fieldWorkJobStatuses.contains(job.status)) return CaptureBlock.jobNotActive;
  if (!task.required || task.status == 'not_required') return CaptureBlock.notRequired;
  if (task.status == 'accepted') return CaptureBlock.accepted;
  if (task.status == 'on_hold' || (task.openIssue?.isHold ?? false)) return CaptureBlock.onHold;
  if (stageClosed) return CaptureBlock.stageClosed;
  if (task.status == 'returned' || (task.openIssue?.isCorrection ?? false)) return CaptureBlock.needsCorrection;
  if (lockedReason != null) return CaptureBlock.dependency;
  return null;
}

/// Whether the policy of [task] accepts evidence captured after a return.
bool allowsNewCapture(PackageTask task) => switch (CorrectionPolicy.parse(task.correctionPolicy)) {
      CorrectionPolicy.anyTime || CorrectionPolicy.currentStageOnly || CorrectionPolicy.serialCorrection => true,
      CorrectionPolicy.originalOnly || CorrectionPolicy.notCaptured => false,
    };

/// Whether a slot that already has evidence may be captured again.
RetakeDecision retakeDecision(PackageTask task, {required CaptureBlock? block, required bool stageClosed}) {
  final policy = CorrectionPolicy.parse(task.correctionPolicy);
  if (stageClosed) {
    return policy == CorrectionPolicy.originalOnly ? RetakeDecision.restoreOriginal : RetakeDecision.escalate;
  }
  if (block != null) return RetakeDecision.blocked;
  return switch (policy) {
    CorrectionPolicy.anyTime || CorrectionPolicy.currentStageOnly || CorrectionPolicy.serialCorrection =>
      RetakeDecision.allowed,
    CorrectionPolicy.originalOnly => RetakeDecision.restoreOriginal,
    CorrectionPolicy.notCaptured => RetakeDecision.blocked,
  };
}
