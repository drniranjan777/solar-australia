import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/field_job.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';
import '../../domain/checklist_rows.dart';
import '../../domain/next_step.dart';
import '../shared/job_gate.dart';
import '../shared/status_pill.dart';
import 'task_details_sheet.dart';

/// M05 — Job checklist: every evidence group, returned work in red and the
/// next step at the bottom.
ScreenParts installerChecklist(BuildContext context, WidgetRef ref, JobView view, List<Widget> notices) {
  final job = view.job;
  final template = job.template;
  final progress = view.groupProgress();
  final alerts = alertCount(view, failedUploads: ref.watch(failedUploadsProvider(job.jobId)));
  final groups = orderedGroups(view);
  final hasOwnTasks = view.tasks.any((t) => t.task.isFieldCapture && t.task.isMine);
  const strong = TextStyle(fontWeight: FontWeight.w700, color: Colors.white);
  return (
    content: [
      ...notices,
      ...jobStateAlerts(view),
      Panel(
        key: const Key('checklist.summary'),
        dark: true,
        spacing: 10,
        children: [
          SpreadRow(children: [
            Eyebrow(
              [job.jobNumber, if (template != null) '${template.code ?? template.label} v${template.versionNo}'].join(' / '),
              onDark: true,
            ),
            if (ref.watch(jobOfflineProvider(job.jobId))) const OfflinePill(),
            if (alerts > 0) Pill(label: Formatters.count(alerts, 'alert'), tone: Tone.red, icon: LucideIcons.circleAlert),
          ]),
          SpreadRow(children: [
            Text('${progress.complete} of ${Formatters.count(progress.applicable, 'group')} complete', style: strong),
            Text('${progress.percent}%', style: strong),
          ]),
          ProgressBar(value: progress.percent / 100, dark: true, semanticLabel: 'Checklist progress'),
        ],
      ),
      if (!hasOwnTasks)
        const Panel(key: Key('checklist.noneMine'), children: [Text('No tasks are assigned to you on this job.')]),
      if (groups.isNotEmpty)
        Panel(
          divided: true,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          children: [
            for (final group in groups)
              TaskStatusRow(
                key: Key('group.${group.key}'),
                label: group.label,
                status: RowStatus.ofGroup(group),
                onTap: () => openGroup(context, view, group),
              ),
          ],
        ),
    ],
    bottom: [
      ?_nextButton(context, view),
      if (_leaves(view))
        LinkButton(
          key: const Key('checklist.leave'),
          label: 'Before you leave',
          icon: LucideIcons.clipboardCheck,
          onPressed: () => context.push(Routes.beforeYouLeave(job.jobId)),
        ),
      LinkButton(
        key: const Key('checklist.signatures'),
        label: 'View all signatures',
        icon: LucideIcons.signature,
        onPressed: () => context.push(Routes.signatures(job.jobId)),
      ),
    ],
  );
}

/// On site and not finished: M51 lists what is still missing. When it is the
/// next step the main button leads there.
bool _leaves(JobView view) {
  final next = view.nextAction.type;
  return view.isCheckedIn &&
      view.job.permissions.canCapture &&
      const {'in_progress', 'correction'}.contains(view.job.status) &&
      next != NextActionType.handoff;
}

Widget? _nextButton(BuildContext context, JobView view) {
  final next = view.nextAction;
  if (next.type != NextActionType.checkIn && next.type != NextActionType.capture) {
    final step = officeStep(view);
    return step == null
        ? null
        : PrimaryButton(
            key: const Key('checklist.next'),
            label: step.label,
            icon: lucideIcon(step.icon),
            onPressed: () => context.push(step.location),
          );
  }
  final task = next.taskId == null ? null : view.task(next.taskId!);
  if (task == null) return null;
  if (next.type == NextActionType.checkIn) {
    if (!canCheckIn(view)) return null;
    return PrimaryButton(
      key: const Key('checklist.next'),
      label: next.label,
      icon: LucideIcons.mapPin,
      onPressed: () => context.push(Routes.checkIn(view.job.jobId)),
    );
  }
  final route = captureRoute(view, task);
  if (route == null) return null;
  return PrimaryButton(
    key: const Key('checklist.next'),
    label: 'Continue: ${task.task.groupLabel ?? task.task.label}',
    icon: task.task.isSerialScan ? LucideIcons.scanBarcode : LucideIcons.camera,
    onPressed: () => context.push(route),
  );
}
