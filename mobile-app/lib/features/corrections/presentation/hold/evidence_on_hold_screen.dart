import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/database/app_database.dart' show LocalReportKind;
import '../../../../core/field/field_providers.dart';
import '../../../../core/issues/issue_models.dart';
import '../../../../core/issues/issue_providers.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/corrections_providers.dart';
import '../../domain/hold_copy.dart';
import '../shared/issue_gate.dart';
import 'report_actions.dart';

/// M48 — state of a compliance review. [holdId] is the server's issue id, or
/// the report id of this device while the server has not answered it.
class EvidenceOnHoldScreen extends ConsumerStatefulWidget {
  const EvidenceOnHoldScreen({super.key, required this.jobId, required this.holdId});

  final String jobId;
  final String holdId;

  @override
  ConsumerState<EvidenceOnHoldScreen> createState() => _EvidenceOnHoldScreenState();
}

class _EvidenceOnHoldScreenState extends ConsumerState<EvidenceOnHoldScreen> {
  static const String _title = 'Evidence on hold';

  @override
  void initState() {
    super.initState();
    readIssueAlerts(ref, widget.holdId);
  }

  void _back() => goBack(context, fallback: Routes.job(widget.jobId));

  @override
  Widget build(BuildContext context) {
    final byId = ref.watch(reportProvider(widget.holdId));
    final ofJob = ref.watch(jobReportsProvider(widget.jobId));
    if (!byId.hasValue || !ofJob.hasValue) {
      return ScreenScaffold(
        header: AppHeader(title: _title, onBack: _back, trailing: HelpButton(jobId: widget.jobId)),
        body: const ScreenBody(content: [SkeletonPanel(semanticLabel: 'Loading the request')]),
      );
    }
    final report = byId.value ??
        ofJob.value!.where((r) => r.isAcknowledged && r.row.resultIssueId == widget.holdId).firstOrNull;
    final issueId = report == null ? widget.holdId : (report.isAcknowledged ? report.row.resultIssueId : null);
    if (issueId != null && report?.row.kind != LocalReportKind.signatureIssue) {
      final key = (jobId: widget.jobId, issueId: issueId);
      final state = ref.watch(issueStateProvider(key));
      // Until the server's state is loaded, the saved report says what is certain.
      if (report == null || state.issue != null || isIssueGone(state.error)) {
        return IssueGate(issueKey: key, title: _title, onBack: _back, builder: _issueParts);
      }
    }
    return _ReportView(jobId: widget.jobId, report: report!, title: _title, onBack: _back);
  }

  ScreenParts _issueParts(BuildContext context, WidgetRef ref, FieldIssue issue, IssueState state) {
    if (!issue.isHold && issue.status != IssueStatus.underAssessment) {
      return (
        content: const [
          AlertBox(
            key: Key('hold.isCorrection'),
            tone: Tone.neutral,
            icon: LucideIcons.fileText,
            title: 'This is a correction request',
            message: 'Open it to see its current state.',
          ),
        ],
        bottom: [
          PrimaryButton(
            key: const Key('hold.openCorrection'),
            label: 'Open correction request',
            icon: LucideIcons.fileText,
            onPressed: () => context.pushReplacement(Routes.correction(widget.jobId, issue.issueId)),
          ),
        ],
      );
    }
    final status = holdStatus(issue);
    final note = issue.resolutionNote?.trim() ?? '';
    final holds = state.view?.package.myIssues.where((i) => i.kind == 'hold').length ?? 0;
    return (
      content: [
        _StatusAlert(status: status),
        _DetailsPanel(
          reference: issue.reference,
          jobNumber: issue.jobNumber,
          task: holds > 1 ? issue.taskLabel : null,
          status: status,
        ),
        if (note.isNotEmpty) Panel(key: const Key('hold.officeNote'), title: 'Office note', children: [Text(note)]),
      ],
      bottom: const [ReturnToJobsButton()],
    );
  }
}

class _StatusAlert extends StatelessWidget {
  const _StatusAlert({required this.status});

  final HoldStatus status;

  @override
  Widget build(BuildContext context) => AlertBox(
        key: const Key('hold.status'),
        tone: status.tone,
        icon: lucideIcon(status.icon),
        title: status.title,
        message: status.message,
        liveRegion: true,
      );
}

class _DetailsPanel extends StatelessWidget {
  const _DetailsPanel({required this.reference, required this.status, this.jobNumber, this.task});

  final String reference;
  final String? jobNumber;
  final String? task;
  final HoldStatus status;

  @override
  Widget build(BuildContext context) => Panel(
        title: 'Issue details',
        divided: true,
        children: [
          KeyValueRow(label: 'Reference', value: reference),
          if (jobNumber != null) KeyValueRow(label: 'Job', value: jobNumber!),
          if (task != null && task!.isNotEmpty) KeyValueRow(label: 'Task', value: task!),
          KeyValueRow(label: 'Status', value: status.status),
          KeyValueRow(label: 'Submission', value: status.submission),
        ],
      );
}

/// A report of this device: waiting, refused, set aside, or received while the
/// server's details are not loaded yet.
class _ReportView extends ConsumerWidget {
  const _ReportView({required this.jobId, required this.report, required this.title, required this.onBack});

  final String jobId;
  final ReportRecord report;
  final String title;
  final VoidCallback onBack;

  String get _reference {
    if (report.isAcknowledged) return report.row.reference ?? 'Not known yet';
    return report.syncState.isWaiting ? 'Assigned when sent' : 'None';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final time = ref.watch(jobTimeProvider(jobId));
    final view = ref.watch(jobViewProvider(jobId)).value;
    final status = reportStatus(report, clock: time.timeWithZone);
    final row = report.row;
    final isStage = row.kind != LocalReportKind.signatureIssue;
    final reason = isStage ? HoldReason.parse(row.reasonCode) : null;
    final existing = report.coveredByExistingHold ? row.resultIssueId : null;
    // A hold the office placed itself is not open to the field team.
    final canOpen = existing != null && (view?.package.myIssues.any((i) => i.issueId == existing) ?? false);
    return ScreenScaffold(
      header: AppHeader(
        title: isStage ? title : 'Your report',
        onBack: onBack,
        trailing: HelpButton(jobId: jobId, taskId: row.taskId),
      ),
      body: ScreenBody(
        onRefresh: () => syncReport(ref, jobId),
        content: [
          _StatusAlert(status: status),
          _DetailsPanel(
            reference: _reference,
            jobNumber: view?.job.jobNumber,
            task: row.targetLabel,
            status: status,
          ),
          Panel(
            title: 'Your request',
            children: [
              if (reason != null) ...[
                Text(holdReasonLabel(reason), style: const TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
              ],
              Text(row.details),
            ],
          ),
        ],
        bottom: reportActions(context, ref, jobId: jobId, report: report, view: view, existingHoldId: canOpen ? existing : null),
      ),
    );
  }
}
