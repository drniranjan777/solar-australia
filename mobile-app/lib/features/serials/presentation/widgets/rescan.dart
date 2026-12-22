import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/policies.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/widgets/widgets.dart';

/// Scans a unit again. A scan still on this phone is taken back after a
/// confirmation. One the server has stays on record and is superseded, which
/// only the correction policy can allow.
Future<void> rescanSlot(
  BuildContext context,
  WidgetRef ref, {
  required JobView view,
  required TaskView task,
  required SlotView slot,
}) async {
  final serial = slot.serial;
  final location = Routes.scan(view.job.jobId, task.task.taskId, slotId: slot.slot.slotId);
  final unsent = serial != null && serial.row.serverSerialId == null && serial.syncState != LocalSyncState.duplicate;
  if (unsent) {
    final confirmed = await showConfirmDialog(
      context,
      title: 'Discard this scan?',
      message: 'The office has not received it. The photo and serial are removed, then you scan the label again.',
      confirmLabel: 'Discard and rescan',
      cancelLabel: 'Keep',
      destructive: true,
    );
    if (!confirmed || !context.mounted) return;
    final router = GoRouter.of(context);
    final withdrawn = await ref.read(captureServiceProvider).withdrawSerial(serial.id);
    if (!withdrawn && task.retake != RetakeDecision.allowed && task.correctionFor(slot.slot) == null) {
      if (context.mounted) showAppSnackBar(context, 'This scan is already on its way and cannot be changed.');
      return;
    }
    router.pushReplacement(location);
    return;
  }
  context.pushReplacement(location);
}
