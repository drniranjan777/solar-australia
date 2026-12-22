import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/way_forward.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/scan_access.dart';
import '../../domain/serial_status.dart';
import '../../domain/serial_units.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import '../widgets/scan_notice_box.dart';
import '../widgets/serials_navigation.dart';
import 'live_scan_view.dart';

/// M11 Scan serial and M49 Scan PV label. Without [slotId] it scans the first
/// unit that has no serial yet.
class SerialScanScreen extends ConsumerStatefulWidget {
  const SerialScanScreen({super.key, required this.jobId, required this.taskId, this.slotId});

  final String jobId;
  final String taskId;
  final String? slotId;

  @override
  ConsumerState<SerialScanScreen> createState() => _SerialScanScreenState();
}

class _SerialScanScreenState extends ConsumerState<SerialScanScreen> {
  /// Chosen once: the package may change while the camera is open, and the
  /// photo must still belong to the unit named on screen.
  String? _slotId;
  bool _chosen = false;
  bool _open = false;
  bool _redirected = false;

  bool _isPanelTask(JobView view) =>
      view
          .equipment(category: EquipmentCategory.panel)
          .any((e) => e.tasks.any((t) => t.task.task.taskId == widget.taskId));

  String _title(JobView view) => _isPanelTask(view) ? 'Scan PV label' : 'Scan serial';

  SlotView? _firstEmpty(TaskView task) =>
      task.slots.where((s) => s.slot.required && !serialStatus(task, s).isCovered).firstOrNull;

  /// With every panel scanned, M49 opens the last scan (M55).
  void _showLastPanel(JobView view) {
    final last = view.local.serials.where((s) => s.row.taskId == widget.taskId).lastOrNull;
    if (_redirected || last == null || !_isPanelTask(view)) return;
    _redirected = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.pushReplacement(Routes.panelCaptured(widget.jobId, last.id));
    });
  }

  @override
  Widget build(BuildContext context) {
    return SavedJobGate(
      jobId: widget.jobId,
      title: 'Scan serial',
      onBack: () => leaveScreen(context, widget.jobId),
      builder: (context, view, _) {
        final task = view.task(widget.taskId);
        if (task == null) {
          return _message(
            view,
            null,
            const EmptyPanel(title: 'Task not found', message: 'This task is no longer part of the job.'),
          );
        }
        if (!_chosen) {
          _chosen = true;
          _slotId = widget.slotId ?? _firstEmpty(task)?.slot.slotId;
        }
        final slot = _slotId == null ? null : task.slot(_slotId!);
        // An open camera stays open: saving covers this very slot, and what the
        // office changes meanwhile only disables the shutter.
        final notice = _open ? scanNotice(view, task) : scanNotice(view, task, slot);
        if (notice != null && !_open) {
          return _message(view, task, ScanNoticeBox(
              notice: notice,
              jobId: widget.jobId,
              forward: wayForward(view, task, slotId: slot?.slot.slotId),
            ));
        }
        if (slot == null) {
          if (widget.slotId == null) _showLastPanel(view);
          return _message(
            view,
            task,
            widget.slotId == null
                ? const EmptyPanel(title: 'Every unit is scanned', message: 'Open the serial list to check them.')
                : const EmptyPanel(title: 'Unit not found', message: 'This unit is no longer part of the job.'),
          );
        }
        _open = true;
        return LiveScanView(
          key: ValueKey(slot.slot.slotId),
          view: view,
          task: task,
          slot: slot,
          title: _title(view),
          notice: notice,
        );
      },
    );
  }

  Widget _message(JobView view, TaskView? task, Widget content) {
    final slot = task?.slots.firstOrNull;
    final line = task == null || slot == null ? null : lineOf(view.package, task.task, slot.slot);
    return ScreenScaffold(
      header: AppHeader(
        title: _title(view),
        onBack: () => leaveScreen(context, widget.jobId),
        trailing: HelpAction(jobId: widget.jobId, taskId: widget.taskId),
      ),
      body: ScreenBody(
        content: [content],
        bottom: [
          if (line != null)
            SecondaryButton(
              label: 'Open serial list',
              icon: lucideIcon('scan-barcode'),
              onPressed: () => showSlotList(context, widget.jobId, line.equipmentLineId),
            )
          else
            SecondaryButton(label: 'Back to job', onPressed: () => context.go(Routes.job(widget.jobId))),
        ],
      ),
    );
  }
}
