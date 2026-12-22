import '../../../core/database/app_database.dart' show LocalReportKind;
import '../../../core/field/local_evidence.dart';
import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/issues/issue_models.dart';
import '../../../core/issues/report_service.dart';
import '../../../core/theme/solara_tokens.dart';
import 'correction_answers.dart';
import 'correction_copy.dart';

String holdReasonLabel(HoldReason reason) => switch (reason) {
      HoldReason.originalUnavailable => 'Original unavailable',
      HoldReason.originalPendingUpload => 'Original still uploading',
      HoldReason.originalDamaged => 'Original file damaged',
      HoldReason.stageMissed => 'Stage photo not taken',
      HoldReason.other => 'Other',
    };

/// Choices of M30. A pending upload is synced instead, so it is offered only
/// when the caller names it.
List<HoldReason> holdReasons({HoldReason? named}) => [
      HoldReason.originalUnavailable,
      if (named == HoldReason.originalPendingUpload) HoldReason.originalPendingUpload,
      HoldReason.stageMissed,
      HoldReason.originalDamaged,
      HoldReason.other,
    ];

/// Name of the installation stage of a task, as the office named it.
String? stageName(PackageTask task) {
  final own = task.stageLabel?.trim() ?? '';
  if (own.isNotEmpty) return own;
  if (task.stage.isEmpty) return null;
  return task.stage == 'installation' ? 'Mid-installation' : capitalise(task.stage.replaceAll('_', ' '));
}

/// Evidence a compliance review can be asked for, when the screen was opened
/// without a task: own historic or time-sensitive work that is still missing.
List<TaskView> reportableTasks(JobView view) => [
      for (final t in view.tasks)
        if (t.task.isMine &&
            t.task.isFieldCapture &&
            !t.task.isLocationCheck &&
            t.task.required &&
            t.task.openIssue == null &&
            t.synced < t.required &&
            (t.stageClosed || t.task.timeSensitive))
          t,
    ];

/// Originals of a task on this device that the server does not have, oldest
/// first. A photo that was taken but never saved counts too; a file that is
/// lost or damaged does not.
List<CaptureRecord> unsentOriginals(LocalEvidence local, String taskId, {Iterable<String> slotIds = const []}) => [
      for (final c in local.captures)
        if (c.row.taskId == taskId &&
            (slotIds.isEmpty || slotIds.contains(c.row.slotId)) &&
            c.hasOriginal &&
            !lostOriginalCodes.contains(c.queueItem?.lastErrorCode) &&
            (c.syncState.isWaiting ||
                c.syncState == LocalSyncState.refused ||
                (c.syncState == LocalSyncState.draft && c.row.kind != 'serial_frame')))
          c,
    ];

/// Headline and rows of M48.
typedef HoldStatus = ({Tone tone, String icon, String title, String message, String status, String submission});

const String _locked = 'The historical stage remains locked.';

HoldStatus holdStatus(FieldIssue issue) => switch (issue.status) {
      IssueStatus.resolved when issue.resolution == 'eligibility_unresolved' => (
          tone: Tone.red,
          icon: 'alert-circle',
          title: 'Eligibility unresolved',
          message: 'The office recorded that this stage could not be verified.',
          status: 'Closed • eligibility unresolved',
          submission: _submission(issue),
        ),
      IssueStatus.resolved => (
          tone: Tone.green,
          icon: 'circle-check',
          title: 'Assessment complete',
          message: issue.resolution == 'records_accepted'
              ? 'The office accepted the records of this stage.'
              : 'The office closed this review.',
          status: issue.resolution == 'records_accepted' ? 'Resolved • records accepted' : 'Resolved',
          submission: _submission(issue),
        ),
      IssueStatus.cancelled => (
          tone: Tone.neutral,
          icon: 'minus',
          title: 'Request withdrawn',
          message: 'The office withdrew this request.',
          status: 'Withdrawn',
          submission: _submission(issue),
        ),
      _ => (
          tone: Tone.yellow,
          icon: 'clock-3',
          title: 'Review requested',
          message: 'The compliance team has received your note. $_locked',
          status: 'Under assessment',
          submission: _submission(issue),
        ),
    };

String _submission(FieldIssue issue) => issue.submissionBlocked ? 'Blocked' : 'Released';

/// M48 for a report of this device the server answered only with a reference,
/// or has not answered yet. [clock] formats the time the original arrived.
HoldStatus reportStatus(ReportRecord report, {required String Function(DateTime) clock}) {
  // A wrong declaration or design holds no installation stage.
  final locked = report.row.kind == LocalReportKind.signatureIssue ? '' : ' $_locked';
  if (report.isAcknowledged) {
    return (
      tone: Tone.yellow,
      icon: 'clock-3',
      title: 'Review requested',
      message: 'The compliance team has received your note.$locked',
      status: 'Under assessment',
      submission: 'Blocked',
    );
  }
  if (report.originalArrived) {
    return (
      tone: Tone.green,
      icon: 'circle-check',
      title: 'Original received',
      message: 'An original for this task was received at ${clock(report.row.originalReceivedAt!)}. No review is needed.',
      status: 'Not needed',
      submission: 'Not blocked by this request',
    );
  }
  if (report.coveredByExistingHold) {
    return (
      tone: Tone.yellow,
      icon: 'shield-alert',
      title: 'Already under assessment',
      message: 'The office already reviews this task, so your request was not added. Contact the office to add details.',
      status: 'Covered by ${report.row.reference ?? 'another review'}',
      submission: 'Blocked',
    );
  }
  if (report.queueItem == null) {
    return (
      tone: Tone.neutral,
      icon: 'minus',
      title: 'Request set aside',
      message: 'The office did not receive it. Your text stays on this device.',
      status: 'Not sent',
      submission: 'Not affected',
    );
  }
  if (report.isRefused) {
    return (
      tone: Tone.red,
      icon: 'alert-circle',
      title: 'The office has not received this request',
      message: [
        report.queueItem!.lastErrorMessage ?? 'The server refused it.',
        'Your text is saved on this device.',
      ].join(' '),
      status: 'Not received',
      submission: 'Not affected',
    );
  }
  return (
    tone: Tone.yellow,
    icon: 'cloud-upload',
    title: 'Saved on this device',
    message: 'Your request will be sent when you reconnect.$locked',
    status: 'Waiting to send',
    submission: 'Blocked once received',
  );
}
