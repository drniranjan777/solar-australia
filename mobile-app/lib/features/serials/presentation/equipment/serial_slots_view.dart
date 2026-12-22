import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/way_forward.dart';
import '../../../../core/field/rules/policies.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/duplicate_finding.dart';
import '../../domain/scan_access.dart';
import '../../domain/serial_status.dart';
import '../../domain/serial_units.dart';
import '../scan_args.dart';
import '../widgets/scan_notice_box.dart';
import '../widgets/serials_navigation.dart';
import '../widgets/unfinished_scans.dart';

/// M10 Battery serials, also used for the serials of a panel line.
class SerialSlotsView extends ConsumerWidget {
  const SerialSlotsView({super.key, required this.view, required this.equipment, this.notice, this.onRefresh});

  final JobView view;
  final EquipmentView equipment;
  final Widget? notice;
  final RefreshCallback? onRefresh;

  String get _title => switch (equipment.line.category) {
        EquipmentCategory.battery => 'Battery serials',
        EquipmentCategory.panel => 'Panel serials',
        _ => 'Equipment serials',
      };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final line = equipment.line;
    final jobId = view.job.jobId;
    final tasks = equipment.tasks.where((t) => takesSerial(t.task.task)).toList();
    final next = _nextToScan(tasks);
    return ScreenScaffold(
      header: AppHeader(
        title: _title,
        onBack: () => leaveScreen(context, jobId),
        trailing: HelpAction(jobId: jobId, taskId: tasks.firstOrNull?.task.task.taskId),
      ),
      body: ScreenBody(
        onRefresh: onRefresh,
        content: [
          ?notice,
          ScreenTitle(title: line.title, subtitle: lineSummary(line)),
          if (tasks.isEmpty)
            const EmptyPanel(title: 'No serials to record', message: 'This job has no serial task for this equipment.'),
          for (final entry in tasks) ...[
            _SlotPanel(view: view, entry: entry, onOpen: (slot) => _open(context, entry.task, slot)),
            for (final alert in _alerts(entry)) alert,
          ],
          UnfinishedScans(view: view, tasks: tasks),
        ],
        bottom: [
          if (tasks.isNotEmpty) ...[
            PrimaryButton(
              label: 'Check saved scans',
              icon: LucideIcons.cloudUpload,
              onPressed: () => context.push(Routes.jobSync(jobId)),
            ),
            if (next != null)
              SecondaryButton(
                label: 'Scan during installation',
                icon: LucideIcons.scanBarcode,
                onPressed: () => context.push(Routes.scan(jobId, next.task.task.taskId, slotId: next.slot.slot.slotId)),
              ),
          ],
        ],
      ),
    );
  }

  ({TaskView task, SlotView slot})? _nextToScan(List<EquipmentTaskView> tasks) {
    for (final entry in tasks) {
      for (final slot in entry.slots) {
        final open = slot.slot.required && !serialStatus(entry.task, slot).isCovered;
        if (open && scanNotice(view, entry.task, slot) == null) return (task: entry.task, slot: slot);
      }
    }
    return null;
  }

  void _open(BuildContext context, TaskView task, SlotView slot) {
    final jobId = view.job.jobId;
    final taskId = task.task.taskId;
    final serial = slot.serial;
    final frame = frameIdOf(slot);
    if (serial != null && serialStatus(task, slot) == SlotStatus.duplicate) {
      context.push(
        Routes.duplicate(jobId, taskId, serial.row.sourceCaptureId),
        extra: DuplicateArgs(finding: DuplicateFinding.fromRecord(serial)),
      );
    } else if (frame != null && serialStatus(task, slot) != SlotStatus.missing) {
      context.push(Routes.scanResult(jobId, taskId, frame));
    } else {
      context.push(Routes.scan(jobId, taskId, slotId: slot.slot.slotId));
    }
  }

  List<Widget> _alerts(EquipmentTaskView entry) {
    final task = entry.task;
    final counts = SerialCounts.of(task, entry.slots);
    final waiting = entry.slots.where((s) => serialStatus(task, s).isWaiting).toList();
    final blocked = scanNotice(view, task);
    return [
      if (counts.allSynced)
        AlertBox(
          tone: Tone.green,
          icon: LucideIcons.circleCheck,
          title: counts.required == 1 ? 'Serial received' : 'All ${counts.required} serials received',
        ),
      if (waiting.isNotEmpty)
        AlertBox(
          tone: Tone.yellow,
          icon: LucideIcons.clock3,
          title: waiting.length == 1 ? 'Original found on this device' : '${waiting.length} originals found on this device',
          message: waiting.length == 1
              ? '${unitShortLabel(equipment.line, task, waiting.single.slot)} is waiting to upload.'
              : 'They are waiting to upload.',
        ),
      if (counts.missing > 0 && counts.covered > 0)
        AlertBox(
          tone: Tone.red,
          icon: LucideIcons.triangleAlert,
          title: counts.missing == 1 ? 'One serial outstanding' : '${counts.missing} serials outstanding',
          message: 'Look for a pending original in the sync queue before scanning again.',
        ),
      if (blocked == null && issueLocation(view, task) != null)
        Builder(
          builder: (context) => SecondaryButton(
            key: const Key('serials.correction'),
            label: 'View correction request',
            icon: LucideIcons.circleAlert,
            onPressed: () => context.push(issueLocation(view, task)!),
          ),
        ),
      if (blocked != null && (counts.missing > 0 || task.task.openIssue != null)) ScanNoticeBox(notice: blocked, jobId: view.job.jobId, forward: wayForward(view, task)),
    ];
  }
}

class _SlotPanel extends StatelessWidget {
  const _SlotPanel({required this.view, required this.entry, required this.onOpen});

  final JobView view;
  final EquipmentTaskView entry;
  final void Function(SlotView slot) onOpen;

  @override
  Widget build(BuildContext context) {
    final task = entry.task;
    final counts = SerialCounts.of(task, entry.slots);
    final summary = '${FieldFormatters.ofTotal(counts.synced, counts.required)} synced';
    final percent = FieldFormatters.percent(counts.synced, counts.required);
    final tokens = SolaraTokens.of(context);
    return Panel(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
      children: [
        MergeSemantics(
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 12,
            children: [
              Text(summary, style: const TextStyle(fontWeight: FontWeight.w700)),
              Text('$percent%', style: const TextStyle(fontWeight: FontWeight.w700)),
            ],
          ),
        ),
        const SizedBox(height: 11),
        ExcludeSemantics(child: ProgressBar(value: percent / 100)),
        const SizedBox(height: 9),
        // Lines only between the units, not under the summary.
        for (final (index, slot) in entry.slots.indexed) ...[
          if (index > 0) Divider(height: 1, thickness: 1, color: tokens.border),
          _row(task, slot),
        ],
      ],
    );
  }

  Widget _row(TaskView task, SlotView slot) {
    final line = lineOf(view.package, task.task, slot.slot);
    final status = serialStatus(task, slot);
    final value = slot.serialValue;
    final returned = task.task.status == 'returned' || (task.task.openIssue?.isCorrection ?? false);
    final (label, tone, icon) = switch (status) {
      SlotStatus.missing when returned => ('Missing', Tone.red, 'alert-circle'),
      SlotStatus.missing => ('Not scanned', Tone.neutral, 'circle'),
      SlotStatus.flagged => ('Returned', Tone.red, 'alert-circle'),
      SlotStatus.held => ('Held', Tone.yellow, 'shield-alert'),
      _ => (status.label, status.tone, status.icon),
    };
    final showValue = status != SlotStatus.missing && status != SlotStatus.notRequired && value != null;
    final canOpen = status == SlotStatus.missing
        ? scanNotice(view, task, slot) == null
        : status != SlotStatus.notRequired && frameIdOf(slot) != null;
    return TaskRow(
      key: ValueKey('slot.${slot.slot.slotNo}'),
      label: unitShortLabel(line, task, slot.slot),
      tone: tone,
      icon: lucideIcon(icon),
      stateLabel: label,
      // A received serial stands for itself; any other state is spelled out.
      pill: showValue && status.isReceived ? value : label,
      detail: status == SlotStatus.notRequired
          ? task.task.notRequiredReason
          : showValue && !status.isReceived
              ? value
              : status == SlotStatus.missing && task.block == CaptureBlock.dependency
                  ? task.lockedReason
                  : null,
      onTap: canOpen ? () => onOpen(slot) : null,
    );
  }
}
