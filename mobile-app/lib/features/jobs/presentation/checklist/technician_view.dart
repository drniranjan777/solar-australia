import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/checklist_rows.dart';
import '../../domain/next_step.dart';
import '../job/job_screen.dart';
import '../shared/job_gate.dart';
import 'member_row.dart';
import 'task_details_sheet.dart';

/// M34 — Technician tasks: the caller's equipment rows and the next unit.
ScreenParts technicianChecklist(BuildContext context, JobView view, List<Widget> notices) {
  final jobId = view.job.jobId;
  final rows = equipmentRows(view);
  // Arrival photos and other tasks of a technician that are not equipment.
  final others = view.tasks
      .where((t) => t.task.isFieldCapture && (t.task.isMine || t.task.isLocationCheck) && !rows.any((r) => r.task == t))
      .toList();
  final photo = latestPhoto(view);
  final next = nextEquipmentRow(rows);
  final route = next == null ? null : captureRoute(view, next.task, slot: next.nextEmptySlot);
  final readOnly = view.job.readOnly || isLockedRecord(view.job);
  final needsCheckIn = !view.isCheckedIn && canCheckIn(view);

  final step = officeStep(view);

  void openJob() => context.canPop() ? context.pop() : context.go(Routes.job(jobId));

  return (
    content: [
      ...notices,
      ...jobStateAlerts(view),
      MemberRow(view: view, role: 'Technician'),
      if (photo != null) OriginalPhoto(captureId: photo.id, semanticLabel: photo.row.label, height: 142),
      if (rows.isEmpty)
        const Panel(
          key: Key('technician.none'),
          children: [Text('No equipment tasks are assigned to you on this job.')],
        )
      else
        Panel(
          title: 'Assigned equipment',
          divided: true,
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
          children: [
            for (final row in rows)
              TaskStatusRow(
                key: Key('equipment.${row.task.task.taskId}.${row.line?.equipmentLineId}'),
                label: row.label,
                status: row.status,
                onTap: () => openTask(context, view, row.task, slots: row.slots, lineId: row.line?.equipmentLineId),
              ),
          ],
        ),
      ?_equipmentAlert(rows),
      if (others.isNotEmpty)
        Panel(
          title: 'Site tasks',
          divided: true,
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
          children: [
            for (final task in others)
              TaskStatusRow(
                label: task.task.label,
                status: RowStatus.ofTask(task),
                onTap: () => openTask(context, view, task),
              ),
          ],
        ),
    ],
    bottom: [
      if (!readOnly)
        if (needsCheckIn)
          PrimaryButton(
            key: const Key('checklist.next'),
            label: 'Check in on site',
            icon: LucideIcons.mapPin,
            onPressed: () => context.push(Routes.checkIn(jobId)),
          )
        else if (next != null && route != null)
          PrimaryButton(
            key: const Key('checklist.next'),
            label: captureLabel(next),
            icon: next.task.task.isSerialScan ? LucideIcons.scanBarcode : LucideIcons.camera,
            onPressed: () => context.push(route),
          )
        else if (step != null)
          PrimaryButton(
            key: const Key('checklist.next'),
            label: step.label,
            icon: lucideIcon(step.icon),
            onPressed: () => context.push(step.location),
          )
        else
          PrimaryButton(label: 'Return to job', icon: LucideIcons.check, onPressed: openJob),
      if (readOnly || needsCheckIn || route != null || step != null) LinkButton(label: 'Job details', onPressed: openJob),
    ],
  );
}

/// What is left, taken from the first row that still misses a unit.
Widget? _equipmentAlert(List<EquipmentRow> rows) {
  final required = rows.where((r) => r.isRequired).toList();
  if (required.isEmpty) return null;
  // Returned and held rows say so themselves.
  if (required.any((r) => r.state == RequirementState.attention || r.state == RequirementState.onHold)) return null;
  final open = required.where((r) => r.missing > 0).toList();
  final urgent = open.where((r) => r.task.task.timeSensitive).firstOrNull;
  if (urgent != null) {
    final verb = urgent.task.task.isSerialScan ? 'Scan' : 'Photograph';
    return AlertBox(
      key: const Key('technician.remaining'),
      tone: Tone.red,
      icon: LucideIcons.triangleAlert,
      title: remainingTitle(urgent.missing, urgent.line),
      message: urgent.missing == 1
          ? '$verb the remaining unit while its label is accessible.'
          : '$verb the remaining units while their labels are accessible.',
    );
  }
  if (open.isNotEmpty) return null;
  final waiting = required.fold(0, (sum, r) => sum + r.waiting);
  if (waiting > 0) {
    return AlertBox(
      key: const Key('technician.waiting'),
      tone: Tone.yellow,
      icon: LucideIcons.clock3,
      title: 'Waiting to upload',
      message: "${Formatters.count(waiting, 'record')} will upload when you're connected.",
    );
  }
  if (!required.every((r) => r.state == RequirementState.complete)) return null;
  return const AlertBox(
    key: Key('technician.complete'),
    tone: Tone.green,
    icon: LucideIcons.circleCheck,
    title: 'All assigned equipment recorded',
    message: 'Your records are synced and available to the reviewer.',
  );
}
