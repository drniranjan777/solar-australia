import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/issues/issue_models.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../capture/domain/evidence_flow.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/corrections_providers.dart';
import '../../domain/correction_copy.dart';
import '../shared/issue_gate.dart';
import '../shared/task_history_sheet.dart';
import 'correction_actions.dart';

/// M15 — what the reviewer sent back and the one way to answer it. The
/// correction policy, the stage and the records of this device decide which.
class CorrectionRequestScreen extends ConsumerStatefulWidget {
  const CorrectionRequestScreen({super.key, required this.jobId, required this.issueId});

  final String jobId;
  final String issueId;

  @override
  ConsumerState<CorrectionRequestScreen> createState() => _CorrectionRequestScreenState();
}

class _CorrectionRequestScreenState extends ConsumerState<CorrectionRequestScreen> {
  @override
  void initState() {
    super.initState();
    readIssueAlerts(ref, widget.issueId);
  }

  @override
  Widget build(BuildContext context) {
    final key = (jobId: widget.jobId, issueId: widget.issueId);
    final job = ref.watch(issueStateProvider(key).select((s) => s.view?.job));
    return IssueGate(
      issueKey: key,
      title: 'Correction request',
      onBack: () => goBack(context, fallback: checklistLocation(widget.jobId, job)),
      builder: (context, ref, issue, state) {
        final now = ref.watch(clockProvider)();
        final time = ref.watch(jobTimeProvider(widget.jobId));
        final actions = CorrectionActions(
          context: context,
          ref: ref,
          issueKey: key,
          issue: issue,
          view: state.view,
          answers: ref.watch(correctionAnswersProvider(key)),
          escalation: ref.watch(escalationProvider(key)),
          now: now,
          time: time,
        ).build();
        final note = issue.instructions?.trim() ?? '';
        return (
          content: [
            _StatusRow(pill: correctionPill(issue, now), jobNumber: issue.jobNumber),
            ScreenTitle(title: issue.targetLabel, subtitle: _requestedBy(issue, now, time)),
            if (note.isNotEmpty || issue.reasonLabel.isNotEmpty)
              Panel(title: 'Reviewer note', children: [Text(note.isEmpty ? issue.reasonLabel : note)]),
            Panel(divided: true, children: _facts(issue, now, time)),
            ?actions.alert,
          ],
          bottom: [
            ...actions.bottom,
            if (actions.showHistory && issue.taskId != null)
              LinkButton(
                key: const Key('correction.history'),
                label: 'View task history',
                icon: LucideIcons.history,
                onPressed: () => unawaited(showTaskHistory(context, jobId: widget.jobId, taskId: issue.taskId!)),
              ),
          ],
        );
      },
    );
  }

  static String? _requestedBy(FieldIssue issue, DateTime now, SiteTime time) {
    final at = issue.requestedAt;
    final by = issue.requestedByName;
    if (at == null && by == null) return null;
    return [
      'Requested',
      if (by != null) 'by $by',
      if (at != null) time.isSameDay(at, now) ? 'at ${time.timeWithZone(at)}' : 'on ${time.dateTime(at, year: false)}',
    ].join(' ');
  }

  static List<Widget> _facts(FieldIssue issue, DateTime now, SiteTime time) {
    final due = issue.dueAt == null ? null : dueText(issue.dueAt!, now, time);
    return [
      if (issue.assigneeName != null) KeyValueRow(label: 'Assigned to', value: issue.assigneeName!),
      if (due != null) KeyValueRow(label: due.label, value: due.value),
      if (issue.requiredCount > 0 && issue.countLabel.isNotEmpty)
        KeyValueRow(
          label: issue.countLabel,
          value: FieldFormatters.ofTotal(issue.acceptedCount, issue.requiredCount),
        ),
      if (issue.returnedAttemptLabel != null) KeyValueRow(label: 'Attempt', value: issue.returnedAttemptLabel!),
      if (issue.reference.isNotEmpty) KeyValueRow(label: 'Reference', value: issue.reference),
    ];
  }
}

/// Status and job number; they wrap at large text.
class _StatusRow extends StatelessWidget {
  const _StatusRow({required this.pill, required this.jobNumber});

  final PillText pill;
  final String jobNumber;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 10,
          runSpacing: 6,
          children: [
            Pill(label: pill.label, tone: pill.tone, icon: lucideIcon(pill.icon)),
            Text(jobNumber, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
          ],
        ),
      );
}
