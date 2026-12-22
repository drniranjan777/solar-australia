import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/database/app_database.dart' show LocalCaptureState;
import '../../../../core/field/field_providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/widgets/widgets.dart';
import '../scan_args.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import '../widgets/serials_navigation.dart';
import 'new_scan_view.dart';
import 'recorded_scan_view.dart';
import 'server_scan_view.dart';

/// M14 Scan result. [captureId] names a draft (confirm and save), a scan made
/// on this phone (view), or an asset the server holds (view, online).
class ScanResultScreen extends ConsumerWidget {
  const ScanResultScreen({super.key, required this.jobId, required this.taskId, required this.captureId, this.args});

  final String jobId;
  final String taskId;
  final String captureId;

  /// Missing after the app was restarted on this screen.
  final ScanResultArgs? args;

  @override
  Widget build(BuildContext context, WidgetRef ref) => SavedJobGate(
        jobId: jobId,
        title: 'Scan result',
        onBack: () => leaveScreen(context, jobId),
        builder: (context, view, notice) {
          final capture = ref.watch(captureProvider(captureId));
          final task = view.task(taskId);
          final record = capture.value;
          if (task == null) {
            return _message(
              context,
              const EmptyPanel(title: 'Task not found', message: 'This task is no longer part of the job.'),
            );
          }
          if (capture.isLoading) {
            return _message(context, const SkeletonPanel(lines: 4, semanticLabel: 'Loading the scan'));
          }
          if (record != null && record.row.taskId == taskId) {
            final slot = task.slot(record.row.slotId);
            if (slot != null && record.row.state == LocalCaptureState.draft) {
              return NewScanView(key: ValueKey(captureId), view: view, task: task, slot: slot, capture: record, args: args);
            }
            if (slot != null && record.row.state != LocalCaptureState.discarded) {
              return RecordedScanView(view: view, task: task, slot: slot, capture: record, notice: notice);
            }
          } else {
            final slot = task.slots.where((s) => s.slot.assetId == captureId).firstOrNull;
            if (slot != null) {
              return ServerScanView(view: view, task: task, slot: slot, assetId: captureId, notice: notice);
            }
          }
          return _message(
            context,
            const EmptyPanel(
              title: 'Scan not found',
              message: 'It was discarded, or it is not on this device.',
              icon: LucideIcons.scanLine,
            ),
          );
        },
      );

  Widget _message(BuildContext context, Widget content) => ScreenScaffold(
        header: AppHeader(title: 'Scan result', onBack: () => leaveScreen(context, jobId)),
        body: ScreenBody(
          content: [content],
          bottom: [SecondaryButton(label: 'Back to job', onPressed: () => context.go(Routes.job(jobId)))],
        ),
      );
}
