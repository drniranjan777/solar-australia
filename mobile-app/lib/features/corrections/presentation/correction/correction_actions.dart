import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/job_view.dart';
import '../../../../core/issues/issue_models.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/corrections_providers.dart';
import '../../domain/correction_answers.dart';
import '../../domain/correction_copy.dart';
import '../../domain/correction_path.dart';
import '../shared/issue_gate.dart';

typedef CorrectionParts = ({Widget? alert, List<Widget> bottom, bool showHistory});

/// Alert and buttons of M15 for the state of a correction.
class CorrectionActions {
  const CorrectionActions({
    required this.context,
    required this.ref,
    required this.issueKey,
    required this.issue,
    required this.view,
    required this.answers,
    required this.escalation,
    required this.now,
    required this.time,
  });

  final BuildContext context;
  final WidgetRef ref;
  final IssueKey issueKey;
  final FieldIssue issue;
  final JobView? view;
  final CorrectionAnswers? answers;

  /// Report of this device that the correction cannot be met.
  final ReportRecord? escalation;
  final DateTime now;
  final SiteTime time;

  String get _jobId => issueKey.jobId;

  void _open(String location) => unawaited(context.push(location));

  void _openResubmit() {
    unawaited(ref.read(syncControllerProvider.notifier).kick(ignoreBackoff: true));
    _open(Routes.resubmit(_jobId, issue.issueId));
  }

  CorrectionParts build() {
    if (issue.status != IssueStatus.open) return _closed();
    if (!issue.canAct) return _readOnly();
    final report = escalation;
    if (report != null && !report.isRefused && !report.originalArrived) {
      return (
        alert: _alert(
          'escalated',
          Tone.yellow,
          LucideIcons.shieldAlert,
          'Compliance review requested',
          report.isAcknowledged
              ? 'The office assesses this request. No new evidence is needed now.'
              : 'Your request will be sent when you reconnect.',
        ),
        bottom: [_viewReport(report)],
        showHistory: true,
      );
    }
    return _answer();
  }

  CorrectionParts _answer() {
    final task = issue.taskId == null ? null : view?.task(issue.taskId!);
    final serials = task?.task.isSerialScan ?? countsSerials(issue);
    switch (correctionPath(issue, task, answers)) {
      case CorrectionPath.resubmit:
        return (
          alert: _received(answers!),
          bottom: [_primary('Resubmit task', LucideIcons.send, _openResubmit)],
          showHistory: true,
        );
      case CorrectionPath.syncOriginal:
        final waiting = answers!.waiting.toList();
        final fresh = waiting.any((s) => s.takenAfterRequest);
        return (
          alert: _alert(
            'found',
            fresh ? Tone.yellow : Tone.green,
            fresh ? LucideIcons.clock3 : LucideIcons.circleCheck,
            fresh ? 'Saved on this device' : 'Original found on device',
            waiting.length == 1
                ? '${waiting.single.label} was captured at ${shortMoment(waiting.single.capturedAt!, now, time)}. '
                    'Sync the file and resubmit this task.'
                : '${capitalise(countWord(waiting.length))} items are waiting to upload. Sync them and resubmit this task.',
          ),
          bottom: [
            _primary(serials ? 'Open saved scan' : 'Open saved photo', LucideIcons.cloudUpload, _openResubmit),
            if (!fresh) _noOriginal(),
          ],
          showHistory: fresh,
        );
      case CorrectionPath.refused:
        return (
          alert: _alert(
            'refused',
            Tone.red,
            LucideIcons.circleAlert,
            'The office has not received it',
            'What you recorded for this request was refused. It stays on this device. Open it to see what to do.',
          ),
          bottom: [
            _primary(
              serials ? 'Open saved scan' : 'Open saved photo',
              LucideIcons.circleAlert,
              () => _open(Routes.resubmit(_jobId, issue.issueId)),
            ),
            _refusedReport() ?? _noOriginal(),
          ],
          showHistory: false,
        );
      case CorrectionPath.capture:
        final next = nextRecapture(issue, task!, answers!)!;
        return (
          alert: _alert(
            'recapture',
            Tone.yellow,
            LucideIcons.triangleAlert,
            answers!.open.any((s) => s.state.isAnswered)
                ? missingTitle(answers!.missing.length, serials: serials)
                : 'No saved original on this device',
            '${serials ? 'If the label is still accessible during installation, scan it now.' : 'If it can still be '
                'photographed as installed, take the photo now.'} Otherwise report that no original is available.',
          ),
          bottom: [
            _primary(
              '${serials ? 'Scan' : 'Capture'} ${inSentence(next.label)}',
              serials ? LucideIcons.scanBarcode : LucideIcons.camera,
              () => _open(recaptureLocation(_jobId, task, next)),
            ),
            _refusedReport() ?? _noOriginal(),
          ],
          showHistory: false,
        );
      case CorrectionPath.stagePassed || CorrectionPath.originalOnly:
        return (
          alert: _alert(
            'escalate',
            Tone.red,
            LucideIcons.triangleAlert,
            task!.stageClosed ? 'This stage has passed' : 'Only the original can be used',
            'Request a compliance review. Do not recreate earlier evidence.',
          ),
          bottom: [
            _primary('Request compliance review', LucideIcons.shieldAlert, () => _open(escalationLocation(issue))),
            ?_refusedReport(),
          ],
          showHistory: true,
        );
      case CorrectionPath.replaceDocument:
        return (
          alert: _alert(
            'document',
            Tone.yellow,
            LucideIcons.fileText,
            'A corrected document is needed',
            'Upload the corrected file. The earlier version stays in the records.',
          ),
          bottom: [
            if (issue.taskId != null)
              _primary(
                'Upload corrected document',
                LucideIcons.fileUp,
                () => _open(Routes.uploadDocument(_jobId, issue.taskId!)),
              ),
          ],
          showHistory: false,
        );
      case CorrectionPath.onHold:
        return (
          alert: _alert(
            'onHold',
            Tone.yellow,
            LucideIcons.shieldAlert,
            'This task is on hold',
            'The office assesses it. No new evidence is needed now.',
          ),
          bottom: [
            _primary(
              'View compliance review',
              LucideIcons.shieldAlert,
              () => _open(Routes.evidenceOnHold(_jobId, task!.task.openIssue!.issueId)),
            ),
          ],
          showHistory: true,
        );
      case CorrectionPath.office:
        return (alert: _withOffice(), bottom: const [], showHistory: true);
      case CorrectionPath.outdated:
        return (
          alert: _alert(
            'outdated',
            Tone.yellow,
            LucideIcons.refreshCw,
            'The saved checklist is older than this request',
            'Download the latest version of the job to answer it.',
          ),
          bottom: [_primary('Download the job', LucideIcons.download, () => unawaited(refreshIssue(ref, issueKey)))],
          showHistory: false,
        );
      case CorrectionPath.unavailable:
        return (
          alert: _alert(
            'unavailable',
            Tone.neutral,
            LucideIcons.lock,
            'New evidence is not accepted now',
            'The job is not open for field work. Contact the office, or report that no original is available.',
          ),
          bottom: [
            _primary('Job contacts', LucideIcons.phone, () => _open(Routes.contacts(_jobId))),
            _noOriginal(),
          ],
          showHistory: false,
        );
    }
  }

  Widget _received(CorrectionAnswers answers) {
    final open = answers.open.toList();
    final at = open.length == 1 ? open.single.receivedAt : null;
    return _alert(
      'received',
      Tone.green,
      LucideIcons.circleCheck,
      open.any((s) => s.takenAfterRequest) ? 'New evidence received' : 'Original received',
      open.length == 1
          ? '${open.single.label} was received${at == null ? '' : ' at ${shortMoment(at, now, time)}'}. Resubmit this task.'
          : 'The office has everything that was sent back. Resubmit this task.',
    );
  }

  CorrectionParts _readOnly() {
    if (issue.correctionPolicy == 'review_only') return (alert: _withOffice(), bottom: const [], showHistory: true);
    final name = issue.assigneeName;
    return (
      alert: _alert(
        'readOnly',
        Tone.neutral,
        LucideIcons.userRound,
        name == null ? 'Assigned to someone else' : 'Assigned to $name',
        'You can read this request. Only the assignee can answer it.',
      ),
      bottom: const [],
      showHistory: true,
    );
  }

  CorrectionParts _closed() {
    final report = escalation;
    final assessed = issue.status == IssueStatus.underAssessment;
    return (
      alert: switch (issue.status) {
        IssueStatus.resubmitted => _alert(
            'resubmitted',
            Tone.yellow,
            LucideIcons.clock3,
            'Waiting for the reviewer',
            'This task was resubmitted. You will be told when it is accepted or returned.',
          ),
        IssueStatus.underAssessment => _alert(
            'underAssessment',
            Tone.yellow,
            LucideIcons.shieldAlert,
            'Under assessment',
            'The office assesses this request. No new evidence is needed now.',
          ),
        IssueStatus.resolved => _alert(
            'closed',
            Tone.green,
            LucideIcons.circleCheck,
            _closedText(),
            'Nothing more is needed from you.',
          ),
        _ => _alert(
            'closed',
            Tone.neutral,
            LucideIcons.lock,
            'This correction is no longer open',
            'Nothing is needed from you.',
          ),
      },
      bottom: [
        if (assessed && report != null)
          _viewReport(report)
        else if (issue.latestResubmission != null && issue.status != IssueStatus.cancelled)
          _primary(
            'View submission receipt',
            LucideIcons.receipt,
            () => _open(Routes.correctionSent(_jobId, issue.issueId)),
          ),
      ],
      showHistory: true,
    );
  }

  /// `This correction was closed by Nina Patel at 13:12`, as far as it is known.
  String _closedText() {
    final by = issue.resolvedByName;
    final at = issue.resolvedAt;
    return [
      'This correction was closed',
      if (by != null) 'by $by',
      if (at != null) time.isSameDay(at, now) ? 'at ${time.time(at)}' : 'on ${time.dateTime(at, year: false)}',
    ].join(' ');
  }

  Widget _withOffice() => _alert(
        'office',
        Tone.neutral,
        LucideIcons.clock3,
        'With the office',
        'No new evidence is needed from you.',
      );

  Widget _noOriginal() => LinkButton(
        key: const Key('correction.noOriginal'),
        label: 'No original available',
        icon: LucideIcons.flag,
        onPressed: () => _open(escalationLocation(issue)),
      );

  Widget _viewReport(ReportRecord report) => _primary(
        'View compliance review',
        LucideIcons.shieldAlert,
        () => _open(Routes.evidenceOnHold(_jobId, report.id)),
      );

  /// A report the server refused takes the place of a new one.
  Widget? _refusedReport() {
    final report = escalation;
    if (report == null) return null;
    return LinkButton(
      key: const Key('correction.openReport'),
      label: 'Open your refused request',
      icon: LucideIcons.shieldAlert,
      onPressed: () => _open(Routes.evidenceOnHold(_jobId, report.id)),
    );
  }

  static Widget _primary(String label, IconData icon, VoidCallback onPressed) =>
      PrimaryButton(key: const Key('correction.primary'), label: label, icon: icon, onPressed: onPressed);

  static Widget _alert(String key, Tone tone, IconData icon, String title, String message) =>
      AlertBox(key: Key('correction.$key'), tone: tone, icon: icon, title: title, message: message);
}
