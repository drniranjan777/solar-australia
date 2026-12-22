import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/serials_providers.dart';
import '../../domain/duplicate_finding.dart';
import '../../domain/scan_access.dart';
import '../../domain/serial_status.dart';
import '../../domain/serial_units.dart';
import '../scan_args.dart';
import '../widgets/evidence_photo.dart';
import '../widgets/rescan.dart';
import '../widgets/scan_details.dart';
import '../widgets/serials_navigation.dart';

/// M14 in view mode: a scan made on this phone.
class RecordedScanView extends ConsumerWidget {
  const RecordedScanView({
    super.key,
    required this.view,
    required this.task,
    required this.slot,
    required this.capture,
    this.notice,
  });

  final JobView view;
  final TaskView task;
  final SlotView slot;
  final CaptureRecord capture;
  final Widget? notice;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final line = lineOf(view.package, task.task, slot.slot);
    final serial = view.local.serials.where((s) => s.row.sourceCaptureId == capture.id).lastOrNull;
    final isCurrent = serial != null && serial.id == slot.serial?.id;
    final attempt = ref.watch(attemptLabelProvider(capture.row.attemptId)).value;
    final uploaded = capture.row.serverReceivedAt ?? capture.row.acknowledgedAt;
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
          EvidencePhoto(captureId: capture.id, semanticLabel: 'Photo of the scanned label', height: 167),
          if (serial != null)
            SerialHeading(
              value: serial.row.value,
              pill: isCurrent
                  ? serialPill(serialStatus(task, slot))
                  : const Pill(label: 'Replaced', tone: Tone.neutral, icon: LucideIcons.minus),
            ),
          Text([unitLabel(line, task, slot.slot), ?line?.title].join(' / ')),
          CaptureMap(view: view, task: task, capture: capture),
          Panel(
            divided: true,
            children: [
              ...captureRows(view, capture),
              if (uploaded != null)
                KeyValueRow(label: 'Uploaded', value: SiteTime(view.job.site?.timezone).timeWithZone(uploaded)),
              if (attempt != null) KeyValueRow(label: 'Attempt', value: attempt),
              if (serial?.row.decodeMethod == 'manual_correction')
                const KeyValueRow(label: 'Serial', value: 'Typed from the label'),
            ],
          ),
        ],
        bottom: [
          if (serial != null &&
              (serial.syncState == LocalSyncState.duplicate || serial.row.duplicateScope != null))
            PrimaryButton(
              label: 'See duplicate warning',
              icon: LucideIcons.triangleAlert,
              onPressed: () => context.push(
                Routes.duplicate(jobId, task.task.taskId, capture.id),
                extra: DuplicateArgs(finding: DuplicateFinding.fromRecord(serial)),
              ),
            ),
          if (isCurrent && canRescan(task, slot))
            SecondaryButton(
              label: 'Rescan',
              icon: LucideIcons.scanLine,
              onPressed: () => rescanSlot(context, ref, view: view, task: task, slot: slot),
            ),
        ],
      ),
    );
  }
}
