import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/field/field_providers.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/handoff/handoff_models.dart';
import '../../../core/handoff/handoff_providers.dart';
import '../../../core/network/api_error.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../../jobs/application/jobs_providers.dart';
import '../../jobs/domain/checklist_rows.dart';
import '../../jobs/presentation/shared/app_sheet.dart';
import '../../jobs/presentation/shared/job_gate.dart';
import '../../jobs/presentation/shared/status_pill.dart';
import '../application/handoff_screen_providers.dart';
import '../domain/leave_summary.dart';
import 'leave_rows.dart';

/// M51 — Before you leave. Separates what is missing from what still uploads,
/// and lets the field lead submit the field work.
class BeforeYouLeaveScreen extends ConsumerStatefulWidget {
  const BeforeYouLeaveScreen({super.key, required this.jobId});

  final String jobId;

  @override
  ConsumerState<BeforeYouLeaveScreen> createState() => _BeforeYouLeaveScreenState();
}

class _BeforeYouLeaveScreenState extends ConsumerState<BeforeYouLeaveScreen> {
  bool _submitting = false;
  ApiError? _error;

  String get _jobId => widget.jobId;

  /// The server's lists changed: fetch them again.
  void _refresh() {
    ref
      ..invalidate(handoffProvider(_jobId))
      ..invalidate(jobRefreshProvider(_jobId));
  }

  /// Asks before work leaves without records the office refused.
  Future<void> _confirmAndSubmit() async {
    final refused = ref.read(leaveQueueProvider(_jobId)).refusedLabels;
    if (refused.isNotEmpty) {
      final confirmed = await showAppSheet<bool>(
        context,
        title: 'Submit without these records?',
        children: (sheet) => [
          const Text('The office has not received them. They stay on this phone, and the reviewer is told how many there are.'),
          Panel(
            key: const Key('leave.refusedList'),
            divided: true,
            children: [for (final label in refused) Text(label)],
          ),
          PrimaryButton(
            key: const Key('leave.confirmSubmit'),
            label: 'Submit without them',
            icon: LucideIcons.send,
            onPressed: () => Navigator.of(sheet).pop(true),
          ),
        ],
      );
      if (confirmed != true || !mounted) return;
    }
    // The job may have changed while the question was open.
    final summary = ref.read(leaveSummaryProvider(_jobId));
    if (summary == null || !summary.canSubmit || summary.queue.attention > refused.length) return;
    await _submit(summary);
  }

  Future<void> _submit(LeaveSummary summary) async {
    if (_submitting) return;
    setState(() {
      _submitting = true;
      _error = null;
    });
    final repository = ref.read(handoffRepositoryProvider);
    final lines = [for (final l in summary.lines) l.line];
    Future<SubmissionReceipt> send() => repository.submit(_jobId, lines: lines, queueCount: summary.queue.total);
    try {
      var receipt = await send();
      // An earlier submission whose answer was lost is answered first. After a
      // correction the work goes out again under a new id.
      final earlier = summary.submittedAt;
      if (earlier != null && !receipt.submittedAt.isAfter(earlier)) receipt = await send();
      if (!mounted) return;
      ref.invalidate(submissionReceiptProvider(_jobId));
      _refresh();
      context.pushReplacement(Routes.submissionReceipt(_jobId, receipt.submissionId), extra: receipt);
    } on ApiError catch (error) {
      if (!mounted) return;
      if (error.refusedByApi) _refresh();
      setState(() => _error = error.code == HandoffBlock.alreadySubmitted.wire ? null : error);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Pull to refresh reloads the job; the hand-off follows. Not at once:
    // invalidating while providers are being refreshed never ends.
    ref.listen(jobRefreshProvider(_jobId), (previous, next) {
      if (previous?.hasValue != true || !next.isLoading) return;
      scheduleMicrotask(() {
        if (mounted) ref.invalidate(handoffProvider(_jobId));
      });
    });
    // Each record that arrives changes the server's counts.
    ref.listen(leaveQueueProvider(_jobId).select((q) => q.total), (previous, next) {
      if (next < (previous ?? 0)) ref.invalidate(handoffProvider(_jobId));
    });
    ref.listen(isOnlineProvider, (previous, online) {
      if (online && previous == false) _refresh();
    });
    return JobGate(
      jobId: _jobId,
      titleOf: (_) => 'Before you leave',
      builder: _build,
      unavailable: const [PrimaryButton(label: 'Submit field work', icon: LucideIcons.send)],
    );
  }

  ScreenParts _build(BuildContext context, WidgetRef ref, JobView view, List<Widget> notices) {
    final summary = ref.watch(leaveSummaryProvider(_jobId))!;
    final feed = ref.watch(handoffProvider(_jobId)).value;
    final time = ref.watch(jobTimeProvider(_jobId));
    final online = ref.watch(isOnlineProvider);
    final feedError = feed?.error;
    final loading = feed == null || feed.isLoading;
    final locked = isLockedRecord(view.job);
    final unconfirmed = !summary.submitted && (ref.watch(submissionUnconfirmedProvider(_jobId)).value ?? false);

    return (
      content: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ScreenTitle(title: view.job.title),
            SpreadRow(children: [
              Text(
                '${view.job.jobNumber} / Installation summary',
                style: TextStyle(fontSize: 13, color: SolaraTokens.of(context).muted),
              ),
              if (!online) const Pill(label: 'Offline', tone: Tone.neutral, icon: LucideIcons.wifiOff),
            ]),
          ],
        ),
        ...notices,
        if (loading && online)
          const SkeletonPanel(lines: 5, semanticLabel: 'Loading the hand-off check')
        else
          LeavePanel(summary: summary),
        if (feedError != null && !feedError.isNetworkProblem)
          FeedProblem(
            error: feedError,
            failureTitle: "Couldn't check with the office.",
            onRetry: () => ref.invalidate(handoffProvider(_jobId)),
          )
        else if (!loading && summary.fromDevice && !summary.submitted)
          const AlertBox(
            key: Key('leave.fromDevice'),
            tone: Tone.neutral,
            icon: LucideIcons.smartphone,
            message: 'Counted from the records on this device. Connect to include the rest of your team.',
          ),
        if (!(loading && online))
          ...summary.submitted || summary.notice != LeaveNotice.jobClosed
              ? [LeaveNoticeBox(jobId: _jobId, view: view, summary: summary, time: time)]
              : _closed(view),
      ],
      bottom: [
        if (_error != null && !unconfirmed && !summary.submitted)
          AlertBox(
            key: const Key('leave.error'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: "Field work wasn't submitted",
            message: _error!.userMessage,
            liveRegion: true,
          ),
        if (unconfirmed && !_submitting)
          const AlertBox(
            key: Key('leave.unconfirmed'),
            tone: Tone.yellow,
            icon: LucideIcons.clock3,
            title: 'Not confirmed yet',
            message: "The office's answer did not arrive. Submit again: the work is recorded only once.",
            liveRegion: true,
          ),
        if (summary.submitted)
          PrimaryButton(
            key: const Key('leave.receipt'),
            label: 'View receipt',
            icon: LucideIcons.cloudCheck,
            onPressed: () => context.push(Routes.submissionReceipt(_jobId, 'latest')),
          )
        else if (!locked) ...[
          PrimaryButton(
            key: const Key('leave.submit'),
            label: 'Submit field work',
            icon: LucideIcons.send,
            loading: _submitting,
            onPressed: summary.canSubmit ? _confirmAndSubmit : null,
          ),
          SubmitHint(summary: summary),
        ],
        SecondaryButton(
          key: const Key('leave.declarations'),
          label: 'Open declarations',
          icon: LucideIcons.signature,
          onPressed: _submitting ? null : () => context.push(Routes.signatures(_jobId)),
        ),
      ],
    );
  }

  List<Widget> _closed(JobView view) {
    final known = jobStateAlerts(view);
    return known.isNotEmpty
        ? known
        : const [
            AlertBox(
              key: Key('leave.closed'),
              tone: Tone.neutral,
              icon: LucideIcons.lock,
              title: 'Not open for submission',
              message: 'This job does not accept a field submission right now. Contact the office with any questions.',
            ),
          ];
  }
}
