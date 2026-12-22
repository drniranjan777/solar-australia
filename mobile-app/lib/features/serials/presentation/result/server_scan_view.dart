import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/server_asset.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/serials_providers.dart';
import '../../domain/scan_access.dart';
import '../../domain/serial_status.dart';
import '../../domain/serial_units.dart';
import '../widgets/evidence_photo.dart';
import '../widgets/scan_details.dart';
import '../widgets/serials_navigation.dart';

/// M14 in view mode for a scan this phone did not make, or no longer knows:
/// the serial from the job package, the rest from the server.
class ServerScanView extends ConsumerWidget {
  const ServerScanView({
    super.key,
    required this.view,
    required this.task,
    required this.slot,
    required this.assetId,
    this.notice,
  });

  final JobView view;
  final TaskView task;
  final SlotView slot;
  final String assetId;
  final Widget? notice;

  /// The API sends no coordinates here; its measurements and its verdict tell
  /// whether there was a position.
  static bool _hasFix(ServerAsset asset) =>
      asset.distanceM != null ||
      asset.accuracyM != null ||
      const {'ok', 'poor_accuracy', 'out_of_range', 'stale', 'mock_location'}.contains(asset.locationStatus);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final line = lineOf(view.package, task.task, slot.slot);
    final asset = ref.watch(serverAssetProvider(assetId));
    final details = asset.value;
    final error = asset.error;
    final jobId = view.job.jobId;
    return ScreenScaffold(
      header: AppHeader(
        title: 'Scan result',
        onBack: () => leaveScreen(context, jobId),
        trailing: HelpAction(jobId: jobId, taskId: task.task.taskId),
      ),
      body: ScreenBody(
        content: [
          ?notice,
          EvidencePhoto(assetId: assetId, semanticLabel: 'Photo of the scanned label', height: 167),
          if (slot.serialValue case final value?)
            SerialHeading(value: value, pill: serialPill(serialStatus(task, slot))),
          Text([unitLabel(line, task, slot.slot), ?line?.title].join(' / ')),
          if (details != null)
            Panel(
              divided: true,
              children: [
                KeyValueRow(label: 'Job', value: view.job.jobNumber),
                KeyValueRow(
                  label: 'Distance',
                  value: distanceText(details.distanceM, details.accuracyM, hasFix: _hasFix(details)),
                ),
                KeyValueRow(label: 'Captured', value: details.capturedAtLocal),
                KeyValueRow(label: 'Uploaded', value: details.serverReceivedAtLocal),
              ],
            )
          else if (asset.isLoading)
            const SkeletonPanel(lines: 4, semanticLabel: 'Loading the scan')
          else
            FeedProblem(
              error: error is ApiError ? error : ApiError.invalidResponse(),
              failureTitle: "Couldn't load this scan.",
              onRetry: () => ref.invalidate(serverAssetProvider(assetId)),
            ),
        ],
        bottom: [
          if (canRescan(task, slot))
            SecondaryButton(
              label: 'Rescan',
              icon: LucideIcons.scanLine,
              onPressed: () => context.pushReplacement(Routes.scan(jobId, task.task.taskId, slotId: slot.slot.slotId)),
            ),
        ],
      ),
    );
  }
}
