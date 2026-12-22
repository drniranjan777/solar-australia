import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/field/rules/job_view.dart';
import '../../../core/routing/routes.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/time/site_time.dart';
import '../../../core/utils/field_formatters.dart';
import '../../../core/utils/formatters.dart';
import '../../../core/widgets/widgets.dart';
import '../../corrections/domain/hold_copy.dart';
import '../domain/leave_summary.dart';

/// "Field evidence" of M51. What is missing and what still uploads are told
/// apart in words, icon and colour.
class LeavePanel extends StatelessWidget {
  const LeavePanel({super.key, required this.summary});

  final LeaveSummary summary;

  @override
  Widget build(BuildContext context) => Panel(
        title: 'Field evidence',
        divided: true,
        children: [for (final line in summary.lines) _row(line), _queueRow(summary.queue)],
      );

  static Widget _row(LeaveLine item) {
    final line = item.line;
    final row = line.row;
    final count = FieldFormatters.fraction(line.captured, row.required);
    final missing = line.missing > 0;
    final detail = [
      if (missing) '${line.missing} missing',
      if (item.tasks.isNotEmpty) Formatters.joinWithAnd(item.tasks),
      if (item.assignees.isNotEmpty) 'Assigned to ${Formatters.joinWithAnd(item.assignees)}',
      if (line.refused > 0) '${line.refused} not received by the office',
      if (line.waiting > 0) '${line.waiting} waiting to upload',
      if (row.holdReferences.isNotEmpty)
        'On hold • ${row.holdReferences.join(', ')}'
      else if (row.heldCount > 0)
        '${row.heldCount} on hold',
    ].join(' • ');
    final (tone, icon, state) = missing
        ? (Tone.red, LucideIcons.circleAlert, 'Missing')
        : line.waiting > 0
            ? (Tone.yellow, LucideIcons.clock3, 'Waiting to upload')
            : row.heldCount > 0 || row.holdReferences.isNotEmpty
                ? (Tone.yellow, LucideIcons.shieldAlert, 'On hold')
                : (Tone.green, LucideIcons.circleCheck, 'Complete');
    return TaskRow(
      key: Key('leave.row.${row.key}'),
      label: row.label,
      tone: tone,
      icon: icon,
      stateLabel: state,
      pill: count,
      detail: detail.isEmpty ? null : detail,
    );
  }

  static Widget _queueRow(LeaveQueue queue) {
    const key = Key('leave.row.queue');
    const label = 'Queued uploads';
    if (queue.attention > 0 || queue.failed > 0) {
      return TaskRow(
        key: key,
        label: label,
        tone: Tone.red,
        icon: LucideIcons.circleAlert,
        stateLabel: 'Needs attention',
        pill: queue.failed > 0 ? '${queue.failed} failed' : '${queue.attention} not received',
        detail: [
          if (queue.failed > 0 && queue.attention > 0) '${queue.attention} not received by the office',
          if (queue.waiting > queue.failed) '${queue.waiting - queue.failed} waiting',
        ].join(' • ').nullIfEmpty,
      );
    }
    return queue.waiting > 0
        ? TaskRow(
            key: key,
            label: label,
            tone: Tone.yellow,
            icon: LucideIcons.clock3,
            stateLabel: 'Waiting to upload',
            pill: '${queue.waiting} waiting',
          )
        : const TaskRow(
            key: key,
            label: label,
            tone: Tone.green,
            icon: LucideIcons.circleCheck,
            stateLabel: 'Complete',
            pill: 'None',
          );
  }
}

extension on String {
  String? get nullIfEmpty => isEmpty ? null : this;
}

/// The message below the rows, with its way forward.
class LeaveNoticeBox extends StatelessWidget {
  const LeaveNoticeBox({super.key, required this.jobId, required this.view, required this.summary, required this.time});

  final String jobId;
  final JobView view;
  final LeaveSummary summary;
  final SiteTime time;

  @override
  Widget build(BuildContext context) {
    void open(String route) => context.push(route);
    switch (summary.notice) {
      case LeaveNotice.submitted:
        final at = summary.submittedAt;
        final review = 'Review: ${reviewLabel(summary.reviewStatus)}.';
        return AlertBox(
          key: const Key('leave.submitted'),
          tone: Tone.green,
          icon: LucideIcons.circleCheck,
          title: 'Field work submitted',
          message: at == null
              ? review
              : 'Submitted ${time.dayMonth(at)} • ${time.time(at)}. $review Departure from the site was recorded with it.',
        );
      case LeaveNotice.refused:
        final n = summary.queue.attention;
        return AlertBox(
          key: const Key('leave.refused'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: '${Formatters.count(n, 'record')} not received',
          message: 'The office did not accept ${n == 1 ? 'it' : 'them'}. Open the Sync centre to see why and what to do.',
          onTap: () => open(Routes.jobSync(jobId)),
        );
      case LeaveNotice.notCheckedIn:
        return AlertBox(
          key: const Key('leave.notCheckedIn'),
          tone: Tone.red,
          icon: LucideIcons.mapPinOff,
          title: 'Not checked in',
          message: 'Check in on site before you submit the field work.',
          onTap: view.job.permissions.canCheckIn ? () => open(Routes.checkIn(jobId)) : null,
        );
      case LeaveNotice.missing:
        // M30 takes only the caller's own time-sensitive work. What is captured
        // and still uploading is not missing.
        final canReport =
            view.job.permissions.canRaiseIssue && reportableTasks(view).any((t) => t.covered < t.required);
        final others = summary.lines.any((l) => l.line.missing > 0 && l.assignees.isNotEmpty);
        return AlertBox(
          key: const Key('leave.missing'),
          tone: Tone.red,
          icon: LucideIcons.triangleAlert,
          title: '${Formatters.count(summary.missingCount, 'item')} missing',
          message: '${canReport ? 'Capture them now if the stage is still underway, or request a compliance review.' : 'Capture them now if the stage is still underway.'} '
              'Do not recreate earlier stages.${others && !canReport ? ' Ask the person each item is assigned to.' : ''}',
          action: Wrap(
            spacing: 16,
            children: [
              LinkButton(
                key: const Key('leave.openChecklist'),
                label: 'Open checklist',
                onPressed: () => open(Routes.checklist(jobId)),
              ),
              if (canReport)
                LinkButton(
                  key: const Key('leave.requestReview'),
                  label: 'Request review',
                  onPressed: () => open(Routes.complianceReview(jobId)),
                )
              else if (others)
                LinkButton(
                  key: const Key('leave.contacts'),
                  label: 'Job contacts',
                  onPressed: () => open(Routes.contacts(jobId)),
                ),
            ],
          ),
        );
      case LeaveNotice.correction:
        final issue = summary.corrections.first;
        final target = issue.taskLabel;
        return AlertBox(
          key: const Key('leave.correction'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: 'Correction open',
          message: 'Resolve ${issue.reference}${target == null ? '' : ' for $target'} first.',
          onTap: () => open(Routes.correction(jobId, issue.issueId)),
        );
      case LeaveNotice.waiting:
        return AlertBox(
          key: const Key('leave.waiting'),
          tone: Tone.yellow,
          icon: LucideIcons.clock3,
          title: 'Waiting to upload',
          message: 'Stay connected until every original has synced.',
          onTap: () => open(Routes.jobSync(jobId)),
        );
      case LeaveNotice.holds:
        final refs = summary.holdReferences;
        return AlertBox(
          key: const Key('leave.holds'),
          tone: Tone.yellow,
          icon: LucideIcons.shieldAlert,
          title: '${Formatters.count(refs.length, 'item')} on hold',
          message: '${Formatters.joinWithAnd(refs)} ${refs.length == 1 ? 'is' : 'are'} under assessment. '
              'You can still submit the rest of your work.',
        );
      case LeaveNotice.ready:
        return const AlertBox(
          key: Key('leave.ready'),
          tone: Tone.blue,
          icon: LucideIcons.info,
          title: 'Ready for office checks',
          message: 'Correction review, signatures and document checks must still finish before approval.',
        );
      case LeaveNotice.unconfirmed || LeaveNotice.jobClosed:
        return const AlertBox(
          key: Key('leave.unchecked'),
          tone: Tone.yellow,
          icon: LucideIcons.cloudOff,
          title: 'Not checked with the office yet',
          message: 'Nothing is missing on this device. The office confirms its counts before you can submit.',
        );
    }
  }
}

/// Small text below "Submit field work": why it is off, or what it records.
class SubmitHint extends StatelessWidget {
  const SubmitHint({super.key, required this.summary});

  final LeaveSummary summary;

  @override
  Widget build(BuildContext context) {
    final block = summary.block;
    return Column(
      children: [
        Text(
          block?.text(summary.leadName) ??
              'Submitting records your departure from the site.'
                  '${summary.queue.attention > 0 ? ' You are asked to confirm what the office has not received.' : ''}',
          key: const Key('leave.hint'),
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.bodySmall,
        ),
        if (block == SubmitBlock.offline)
          LinkButton(
            key: const Key('leave.offlineHelp'),
            label: 'Working offline',
            onPressed: () => context.push(Routes.offline),
          ),
      ],
    );
  }
}
