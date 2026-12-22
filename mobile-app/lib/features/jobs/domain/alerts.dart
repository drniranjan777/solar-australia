import '../../../core/field/models/field_feeds.dart';
import '../../../core/field/models/job_package.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import 'next_step.dart';

/// Tabs of M23.
enum AlertFilter {
  all('All updates'),
  tasks('Tasks'),
  signatures('Signatures');

  const AlertFilter(this.label);

  final String label;

  bool accepts(FieldNotification item) => switch (this) {
        all => true,
        tasks => const {'job', 'tasks'}.contains(item.category),
        signatures => const {'signature', 'signatures'}.contains(item.category),
      };
}

/// Where an alert leads. `go` targets are tabs.
typedef AlertTarget = ({String location, bool isTab});

/// Deep link of an alert, from its type and ids. The `link` of the API is a web
/// portal path and is not used.
///
/// [package] is the saved job, when there is one: it tells which declaration or
/// document task is meant.
AlertTarget? alertTarget(FieldNotification item, {JobPackage? package}) {
  if (item.type.startsWith('team.credential')) return (location: Routes.profile, isTab: true);
  final jobId = item.jobId;
  if (item.type == 'evidence.recovery_granted') {
    return jobId == null ? (location: Routes.sync, isTab: true) : (location: Routes.jobSync(jobId), isTab: false);
  }
  return jobId == null ? null : (location: _jobLocation(item, jobId, package), isTab: false);
}

String _jobLocation(FieldNotification item, String jobId, JobPackage? package) {
  final id = item.entityId;
  final type = item.type;
  if (type.startsWith('issue.') && id != null) {
    return type.startsWith('issue.hold') ? Routes.evidenceOnHold(jobId, id) : Routes.correction(jobId, id);
  }
  if (type == 'site_review.resolved') return Routes.checkIn(jobId);
  if (type.startsWith('signature.')) {
    final own = type == 'signature.requested'
        ? package?.signatures.where((s) => s.requestId == id && s.isMine).firstOrNull
        : null;
    return own == null ? Routes.signatures(jobId) : declarationLocation(jobId, own);
  }
  if (type == 'document.returned' || type == 'document.rejected') {
    final tasks = package?.tasks.where((t) => t.isMine && t.evidenceType == EvidenceTypes.document).toList() ?? const [];
    // Without a task id in the alert, only a single document task is certain.
    return tasks.length == 1 ? Routes.uploadDocument(jobId, tasks.single.taskId) : Routes.checklist(jobId);
  }
  return Routes.job(jobId);
}

/// Pill for the live state of the linked record; null when it has none.
({String label, Tone tone, String icon})? alertState(FieldNotification item) => switch (item.actionState) {
      'open' => (label: 'Open', tone: item.severity == 'critical' ? Tone.red : Tone.blue, icon: 'circle-dot'),
      'review' => (label: 'In review', tone: Tone.yellow, icon: 'clock-3'),
      'flagged' => (label: 'Flagged', tone: Tone.yellow, icon: 'shield-alert'),
      'received' => (label: 'Received', tone: Tone.green, icon: 'circle-check'),
      'resend' || 'retry' => (label: 'Retry', tone: Tone.yellow, icon: 'refresh-cw'),
      'pending' => (label: 'Pending', tone: Tone.yellow, icon: 'clock-3'),
      'resolved' => (label: 'Resolved', tone: Tone.green, icon: 'circle-check'),
      'active' => (label: 'Active', tone: Tone.green, icon: 'circle-check'),
      'granted' => (label: 'Granted', tone: Tone.green, icon: 'circle-check'),
      'declined' => (label: 'Declined', tone: Tone.red, icon: 'circle-x'),
      'closed' => (label: 'Closed', tone: Tone.green, icon: 'circle-check'),
      'failed' => (label: 'Failed', tone: Tone.red, icon: 'alert-circle'),
      'new' => (label: 'New', tone: Tone.blue, icon: 'circle-dot'),
      'ready' => (label: 'Ready', tone: Tone.green, icon: 'circle-check'),
      'expiring' => (label: 'Expiring', tone: Tone.yellow, icon: 'clock-3'),
      _ => null,
    };
