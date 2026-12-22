import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/policies.dart';
import '../../../../core/field/rules/way_forward.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/checklist_rows.dart';
import '../shared/app_sheet.dart';

/// Opens the screen for the task's capture type, or its read-only details when
/// there is nothing to capture or view.
Future<void> openTask(
  BuildContext context,
  JobView view,
  TaskView task, {
  List<SlotView>? slots,
  String? lineId,
}) async {
  final route = taskRoute(view, task, slots: slots, lineId: lineId);
  if (route == null) return showTaskDetails(context, view, task);
  await context.push(route);
}

/// Opens a checklist row. A row with several tasks lists them first.
Future<void> openGroup(BuildContext context, JobView view, ChecklistGroup group) async {
  if (group.tasks.length == 1) return openTask(context, view, group.tasks.single);
  final chosen = await showAppSheet<TaskView>(
    context,
    title: group.label,
    children: (sheetContext) => [
      Panel(
        divided: true,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        children: [
          for (final task in group.tasks)
            TaskStatusRow(
              label: task.task.label,
              status: RowStatus.ofTask(task),
              onTap: () => Navigator.of(sheetContext).pop(task),
            ),
        ],
      ),
    ],
  );
  if (chosen != null && context.mounted) await openTask(context, view, chosen);
}

/// [TaskRow] showing a [RowStatus].
class TaskStatusRow extends StatelessWidget {
  const TaskStatusRow({super.key, required this.label, required this.status, this.onTap, this.words = false});

  final String label;
  final RowStatus status;
  /// Null for a row that only informs.
  final VoidCallback? onTap;

  /// State words in the pill instead of the count.
  final bool words;

  @override
  Widget build(BuildContext context) => TaskRow(
        label: label,
        tone: status.tone,
        icon: lucideIcon(status.icon),
        stateLabel: words ? status.word : status.state,
        pill: words ? null : status.count,
        detail: status.detail,
        onTap: onTap,
      );
}

/// Read-only details of a task, with the way forward when there is one.
Future<void> showTaskDetails(BuildContext context, JobView view, TaskView task) {
  final time = SiteTime(view.job.site?.timezone);
  final status = isCertificate(task) ? certificateStatus(task) : RowStatus.ofTask(task);
  final issue = task.task.openIssue;
  final details = issue == null ? null : view.package.myIssues.where((i) => i.issueId == issue.issueId).firstOrNull;
  final due = details?.dueAt ?? task.task.dueAt;
  final reason = _reason(task);
  final forward = wayForward(view, task);
  final facts = [
    if (status.count != null) KeyValueRow(label: 'Recorded', value: status.count!),
    if (task.task.assigneeName != null) KeyValueRow(label: 'Assigned to', value: task.task.assigneeName!),
    if (due != null) KeyValueRow(label: 'Due', value: time.dateTime(due, year: false)),
    if (task.task.instruction.isNotEmpty) Text(task.task.instruction),
  ];
  return showAppSheet<void>(
    context,
    title: task.task.label,
    children: (sheetContext) => [
      Align(
        alignment: Alignment.centerLeft,
        child: Pill(label: status.state, tone: status.tone, icon: lucideIcon(status.icon)),
      ),
      if (issue != null)
        AlertBox(
          key: const Key('task.issue'),
          tone: issue.isHold ? Tone.yellow : Tone.red,
          icon: issue.isHold ? LucideIcons.shieldAlert : LucideIcons.circleAlert,
          title: [issue.isHold ? 'On hold' : 'Returned by the office', if (issue.reference.isNotEmpty) issue.reference]
              .join(' • '),
          message: details?.instructions ?? 'Contact your office for the reason.',
        )
      else if (reason != null)
        AlertBox(key: const Key('task.reason'), tone: Tone.blue, icon: LucideIcons.info, message: reason),
      if (facts.isNotEmpty) Panel(divided: true, children: facts),
      if (forward != null)
        PrimaryButton(
          key: const Key('task.forward'),
          label: forward.label,
          icon: lucideIcon(forward.icon),
          onPressed: () {
            Navigator.of(sheetContext).pop();
            context.push(forward.location);
          },
        ),
      if (issue != null)
        SecondaryButton(
          label: 'Job contacts',
          icon: LucideIcons.phone,
          onPressed: () {
            Navigator.of(sheetContext).pop();
            context.push(Routes.contacts(view.job.jobId));
          },
        ),
    ],
  );
}

/// Why nothing can be captured here, in the user's words.
String? _reason(TaskView task) {
  if (isCertificate(task)) return 'This app cannot authorise connection or issue a certificate.';
  final assignee = task.task.assigneeName;
  return switch (task.block) {
    CaptureBlock.notRequired => task.task.notRequiredReason ?? 'This task is not required for this job.',
    CaptureBlock.notAssigned when task.task.isMine => "Your role can't add evidence to this job.",
    CaptureBlock.notAssigned =>
      assignee == null ? "This task isn't assigned to you." : 'This task is assigned to $assignee.',
    CaptureBlock.jobNotActive => 'This job does not accept new evidence.',
    CaptureBlock.accepted => 'The office accepted this evidence.',
    CaptureBlock.onHold => 'This task is on hold while the office reviews it.',
    CaptureBlock.stageClosed =>
      'This stage has closed. Never recreate an earlier installation stage. Contact your reviewer if an original is '
          'unavailable.',
    CaptureBlock.dependency => task.lockedReason,
    CaptureBlock.needsCorrection => 'The office returned this evidence.',
    CaptureBlock.notCapturedInApp || null => task.isCoveredLocally ? 'The evidence for this task is recorded.' : null,
  };
}
