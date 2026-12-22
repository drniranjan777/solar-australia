import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/database/app_database.dart' show QueueItem, QueueItemState;
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/issues/issue_models.dart';
import '../../../../core/issues/issue_providers.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import '../../application/corrections_providers.dart';
import '../../domain/cached_issue.dart';
import '../../domain/correction_answers.dart';
import '../../domain/correction_copy.dart';
import '../../domain/hold_copy.dart';
import '../shared/issue_form.dart';
import 'review_blockers.dart';

/// M30 — asks the office to assess evidence whose original is unavailable or
/// whose stage was missed. It never offers a retake, a file or a changed time.
class ComplianceReviewScreen extends ConsumerStatefulWidget {
  const ComplianceReviewScreen({super.key, required this.jobId, this.taskId, this.slotId, this.reason, this.issueId});

  final String jobId;

  /// Null lets the user choose the task.
  final String? taskId;
  final String? slotId;
  final HoldReason? reason;

  /// Correction that cannot be met; the report escalates it.
  final String? issueId;

  @override
  ConsumerState<ComplianceReviewScreen> createState() => _ComplianceReviewScreenState();
}

class _ComplianceReviewScreenState extends ConsumerState<ComplianceReviewScreen> {
  static const String _taskMessage = 'Choose a task.';

  late final IssueFormController<HoldReason> _form =
      IssueFormController(reason: widget.reason ?? HoldReason.originalUnavailable);
  String? _picked;
  bool _checked = false;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _form.dispose();
    super.dispose();
  }

  int get _unsentOfJob => (ref.read(queueItemsProvider).value ?? const <QueueItem>[])
      .where((i) => i.jobId == widget.jobId && i.state != QueueItemState.synced)
      .length;

  Future<void> _submit(JobView view, TaskView? task, FieldIssue? issue, List<CaptureRecord> originals) async {
    setState(() {
      _checked = true;
      _error = null;
    });
    final formError = _form.check();
    if (task == null) return announce(context, _taskMessage);
    if (formError != null) return announce(context, formError);
    setState(() => _saving = true);
    try {
      final id = await _record(view, task, issue, originals);
      unawaited(ref.read(syncControllerProvider.notifier).kick());
      if (mounted) context.pushReplacement(Routes.evidenceOnHold(widget.jobId, id));
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = 'The request could not be saved on this device. Try again.';
      });
    }
  }

  Future<String> _record(JobView view, TaskView task, FieldIssue? issue, List<CaptureRecord> originals) {
    final reports = ref.read(reportServiceProvider);
    if (issue != null) {
      return reports.escalate(
        jobId: widget.jobId,
        jobNumber: view.job.jobNumber,
        issueId: issue.issueId,
        targetLabel: issue.targetLabel,
        reason: _form.reason!,
        details: _form.text,
        taskId: task.task.taskId,
      );
    }
    final slot = widget.slotId == null ? null : task.slot(widget.slotId!)?.slot;
    return reports.raiseHold(
      jobId: widget.jobId,
      jobNumber: view.job.jobNumber,
      taskId: task.task.taskId,
      targetLabel: slot == null ? task.task.label : slotLabel(task.task, slot),
      reason: _form.reason!,
      details: _form.text,
      slotIds: [?slot?.slotId],
      search: (originalFound: originals.isNotEmpty, queueCount: _unsentOfJob),
    );
  }

  @override
  Widget build(BuildContext context) {
    // Without them an earlier request for the task would go unnoticed.
    final reportsLoaded = ref.watch(jobReportsProvider(widget.jobId)).hasValue;
    ref.watch(queueItemsProvider);
    return JobGate(
      jobId: widget.jobId,
      titleOf: (_) => 'Compliance review',
      builder: (context, ref, view, notices) {
        final parts = reportsLoaded ? _parts(ref, view) : _loading;
        return (content: [...notices, ...parts.content], bottom: parts.bottom);
      },
    );
  }

  static const ScreenParts _loading =
      (content: [SkeletonPanel(semanticLabel: 'Loading the request')], bottom: <Widget>[]);

  ScreenParts _parts(WidgetRef ref, JobView view) {
    if (!view.job.permissions.canRaiseIssue) return cannotRaise(context, widget.jobId);
    final choices = widget.taskId == null && widget.issueId == null ? reportableTasks(view) : null;
    if (choices != null && choices.isEmpty) return nothingToReport(context, view);

    final (:issue, :isLoading) = _correction(ref, view);
    if (isLoading) return _loading;
    if (widget.issueId != null && issue == null) return correctionGone(context, widget.jobId, widget.issueId!);

    final taskId = widget.taskId ?? issue?.taskId ?? _picked;
    final task = taskId == null ? null : view.task(taskId);
    if (taskId != null) {
      final report = ref.watch(taskReportProvider((jobId: widget.jobId, taskId: taskId)));
      final blocked = reviewBlocker(context, view, task, issue: issue, report: report);
      if (blocked != null) return blocked;
    }
    return _formParts(view, task, issue, choices);
  }

  /// The correction this review escalates: the one it was opened for, or the
  /// user's own open correction of the task.
  ({FieldIssue? issue, bool isLoading}) _correction(WidgetRef ref, JobView view) {
    if (widget.issueId case final id?) {
      final state = ref.watch(issueStateProvider((jobId: widget.jobId, issueId: id)));
      return (issue: state.issue, isLoading: state.issue == null && state.isLoading);
    }
    final open = widget.taskId == null ? null : view.package.openCorrection(widget.taskId!);
    final saved = open == null ? null : issueFromPackage(view, open.issueId);
    return (issue: (saved?.canAct ?? false) ? saved : null, isLoading: false);
  }

  ScreenParts _formParts(JobView view, TaskView? task, FieldIssue? issue, List<TaskView>? choices) {
    final originals = task == null
        ? const <CaptureRecord>[]
        : unsentOriginals(
            view.local,
            task.task.taskId,
            slotIds: widget.slotId != null ? [widget.slotId!] : issue?.slotIds ?? const [],
          );
    final original = originals.firstOrNull;
    void submit() => unawaited(_submit(view, task, issue, originals));
    return (
      content: [
        _warning(task),
        if (choices != null)
          SelectField<String>(
            key: const Key('review.task'),
            label: 'Task',
            value: _picked,
            options: [for (final t in choices) t.task.taskId],
            labelOf: (id) => _choiceLabel(choices.firstWhere((t) => t.task.taskId == id)),
            errorText: _checked && _picked == null ? _taskMessage : null,
            onChanged: _saving ? null : (id) => setState(() => _picked = id),
          ),
        _heldTask(view, task, issue, chosenHere: choices != null),
        if (original != null) _originalFound(original),
        IssueFormFields<HoldReason>(
          controller: _form,
          options: holdReasons(named: widget.reason),
          labelOf: holdReasonLabel,
          enabled: !_saving,
        ),
        Text(
          'A reviewer can check genuine records from the installation. Approval remains blocked until the issue is resolved.',
          style: TextStyle(color: SolaraTokens.of(context).muted),
        ),
        if (_error != null)
          AlertBox(
            key: const Key('review.error'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            message: _error,
            liveRegion: true,
          ),
      ],
      bottom: _actions(original, submit),
    );
  }

  /// The stage is called passed only when it is.
  static Widget _warning(TaskView? task) => AlertBox(
        key: const Key('review.warning'),
        tone: Tone.red,
        icon: LucideIcons.triangleAlert,
        title: 'Do not recreate a past stage',
        message: task?.stageClosed ?? false
            ? 'The original installation stage has passed. Do not return to recreate a photo or change a timestamp.'
            : 'Capture evidence only while its stage is still underway. Once it has passed, do not recreate a photo or '
                'change a timestamp.',
      );

  static Widget _heldTask(JobView view, TaskView? task, FieldIssue? issue, {required bool chosenHere}) {
    final stage = task == null ? null : stageName(task.task);
    return Panel(
      title: 'Held task',
      divided: true,
      children: [
        KeyValueRow(label: 'Job', value: view.job.jobNumber),
        if (task != null && !chosenHere) KeyValueRow(label: 'Task', value: issue?.targetLabel ?? task.task.label),
        if (stage != null) KeyValueRow(label: 'Stage', value: stage),
        if (issue != null && issue.reference.isNotEmpty) KeyValueRow(label: 'Correction', value: issue.reference),
        const KeyValueRow(label: 'Status', value: 'Review required'),
      ],
    );
  }

  /// A genuine original on this device comes before a request.
  List<Widget> _actions(CaptureRecord? original, VoidCallback submit) => [
        if (original == null) ...[
          PrimaryButton(
            key: const Key('review.submit'),
            label: 'Submit for assessment',
            icon: LucideIcons.shieldAlert,
            loading: _saving,
            onPressed: submit,
          ),
          SecondaryButton(
            key: const Key('review.savedFiles'),
            label: 'Check saved files',
            icon: LucideIcons.cloudUpload,
            onPressed: _saving ? null : () => unawaited(context.push(Routes.jobSync(widget.jobId))),
          ),
        ] else ...[
          if (original.syncState == LocalSyncState.draft)
            PrimaryButton(
              key: const Key('review.openPhoto'),
              label: 'Open saved photo',
              icon: LucideIcons.image,
              onPressed: () => unawaited(context.push(Routes.review(widget.jobId, original.id))),
            )
          else
            PrimaryButton(
              key: const Key('review.openSync'),
              label: 'Open sync centre',
              icon: LucideIcons.cloudUpload,
              onPressed: () => unawaited(context.push(Routes.jobSync(widget.jobId))),
            ),
          LinkButton(
            key: const Key('review.submit'),
            label: 'Submit for assessment',
            icon: LucideIcons.shieldAlert,
            onPressed: _saving ? null : submit,
          ),
        ],
      ];

  static String _choiceLabel(TaskView task) {
    final stage = stageName(task.task);
    return stage == null ? task.task.label : '${task.task.label} ($stage)';
  }

  Widget _originalFound(CaptureRecord original) {
    final now = ref.watch(clockProvider)();
    final time = ref.watch(jobTimeProvider(widget.jobId));
    final taken = '${original.row.label} was captured at ${shortMoment(original.row.capturedAt, now, time)}';
    return AlertBox(
      key: const Key('review.originalFound'),
      tone: Tone.green,
      icon: LucideIcons.circleCheck,
      title: 'Original found on this device',
      message: switch (original.syncState) {
        LocalSyncState.draft => '$taken but not saved. Open it to use it instead of requesting a review.',
        LocalSyncState.refused =>
          '$taken, but the office has not received it. Open it in the Sync centre before you request a review.',
        _ => '$taken. Sync it instead of requesting a review.',
      },
    );
  }
}
