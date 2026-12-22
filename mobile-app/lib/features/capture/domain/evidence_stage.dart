import '../../../core/field/models/job_package.dart';

/// Screen wording that depends on the stage of a task. The template decides
/// which tasks exist; only the titles of the stage selfies are fixed here.
enum _SelfieStage {
  start('Start selfie', 'Start evidence'),
  mid('Mid-stage selfie', 'Mid-stage evidence'),
  completion('Completion selfie', 'Completion evidence');

  const _SelfieStage(this.cameraTitle, this.reviewTitle);

  final String cameraTitle;
  final String reviewTitle;
}

_SelfieStage? _selfieStage(PackageTask task) {
  if (task.evidenceType != EvidenceTypes.selfie) return null;
  return switch (task.stage) {
    'arrival' => _SelfieStage.start,
    'installation' => _SelfieStage.mid,
    'completion' => _SelfieStage.completion,
    _ => null,
  };
}

/// M07, M27, M28, M29.
String cameraTitle(PackageTask task) => _selfieStage(task)?.cameraTitle ?? task.label;

/// M08, M45, M46, M47.
String reviewTitle(PackageTask? task) => (task == null ? null : _selfieStage(task)?.reviewTitle) ?? 'Review photo';

/// `The mid-installation stage has passed`
String stagePassedTitle(PackageTask task) {
  final name = switch (task.stage) {
    'arrival' => 'start',
    'installation' => 'mid-installation',
    _ => task.stageLabel?.toLowerCase() ?? task.stage.replaceAll('_', ' '),
  };
  return name.isEmpty ? 'This stage has passed' : 'The $name stage has passed';
}

/// A serial is recorded with this task, so it opens the scanner instead of
/// the photo camera (scan tasks, and label photos whose code is read).
bool usesScanner(PackageTask task) =>
    task.isSerialScan || (task.evidenceType == EvidenceTypes.labelPhoto && task.acceptsBarcode);

/// `Installer 1 of 2: Leo Chen` when several installers each owe their own
/// photo, else null.
String? installerPosition(JobPackage package, PackageTask task) {
  final subject = task.subjectMemberId;
  if (subject == null) return null;
  final same = package.tasks.where((t) => t.code == task.code && t.required && t.subjectMemberId != null).toList();
  final position = same.indexWhere((t) => t.taskId == task.taskId);
  if (same.length < 2 || position < 0) return null;
  final name = package.job.team.where((m) => m.memberId == subject).firstOrNull?.name ?? task.assigneeName;
  return 'Installer ${position + 1} of ${same.length}${name == null ? '' : ': $name'}';
}
