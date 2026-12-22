import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/serial_rules.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/duplicate_finding.dart';
import '../../domain/scan_access.dart';
import '../../domain/serial_status.dart';
import '../../domain/serial_units.dart';
import '../scan_args.dart';
import '../widgets/evidence_photo.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import '../widgets/rescan.dart';
import '../widgets/scan_details.dart';
import '../widgets/serials_navigation.dart';

/// M55 Panel captured: the scan just saved and what is left of the array.
class PanelCapturedScreen extends ConsumerWidget {
  const PanelCapturedScreen({super.key, required this.jobId, required this.serialId});

  final String jobId;
  final String serialId;

  @override
  Widget build(BuildContext context, WidgetRef ref) => SavedJobGate(
        jobId: jobId,
        title: 'Panel captured',
        onBack: () => leaveScreen(context, jobId),
        builder: (context, view, notice) {
          final serial = view.local.serials.where((s) => s.id == serialId).firstOrNull;
          final task = serial == null ? null : view.task(serial.row.taskId);
          final slot = serial == null ? null : task?.slot(serial.row.slotId);
          if (serial == null || task == null || slot == null) {
            return ScreenScaffold(
              header: AppHeader(title: 'Panel captured', onBack: () => leaveScreen(context, jobId)),
              body: ScreenBody(
                content: const [
                  EmptyPanel(title: 'Scan not found', message: 'It was taken back, or it is not on this device.'),
                ],
                bottom: [SecondaryButton(label: 'Back to job', onPressed: () => context.go(Routes.job(jobId)))],
              ),
            );
          }
          return _PanelCaptured(view: view, task: task, slot: slot, serial: serial, notice: notice);
        },
      );
}

class _PanelCaptured extends ConsumerWidget {
  const _PanelCaptured({required this.view, required this.task, required this.slot, required this.serial, this.notice});

  final JobView view;
  final TaskView task;
  final SlotView slot;
  final SerialRecord serial;
  final Widget? notice;

  String get _jobId => view.job.jobId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final line = lineOf(view.package, task.task, slot.slot);
    // An array may have several lines; each is counted on its own.
    final slots = task.slots.where((s) => lineOf(view.package, task.task, s.slot) == line).toList();
    final counts = SerialCounts.of(task, slots);
    final isCurrent = slot.serial?.id == serial.id;
    return ScreenScaffold(
      header: AppHeader(
        title: 'Panel captured',
        onBack: () => leaveScreen(context, _jobId),
        trailing: HelpAction(jobId: _jobId, taskId: task.task.taskId),
      ),
      body: ScreenBody(
        content: [
          ?notice,
          EvidencePhoto(
            captureId: serial.row.sourceCaptureId,
            semanticLabel: 'Label photo of ${unitLabel(line, task, slot.slot).toLowerCase()}',
            height: 178,
          ),
          ScreenTitle(
            title: '${FieldFormatters.ofTotal(counts.covered, counts.required)} panels',
            subtitle: line == null ? null : [line.title, ?panelDcKw(line)].join(' / '),
          ),
          _lastScan(ref, line),
          _alert(line, counts),
        ],
        bottom: [
          _primary(context, line, slots, counts),
          if (isCurrent && canRescan(task, slot))
            LinkButton(
              label: 'Rescan this panel',
              icon: LucideIcons.scanLine,
              onPressed: () => rescanSlot(context, ref, view: view, task: task, slot: slot),
            ),
        ],
      ),
    );
  }

  Widget _lastScan(WidgetRef ref, EquipmentLine? line) {
    final capture = ref.watch(captureProvider(serial.row.sourceCaptureId)).value;
    final hasFix = capture?.lat != null;
    final uploading = serial.syncState == LocalSyncState.queued && capture?.syncState == LocalSyncState.uploading;
    return Panel(
      title: 'Last scan',
      divided: true,
      children: [
        KeyValueRow(label: 'Serial', value: serial.row.value),
        KeyValueRow(
          label: 'Captured at',
          value: SiteTime(view.job.site?.timezone).timeWithZone(serial.row.capturedAt),
        ),
        KeyValueRow(label: 'Site distance', value: siteDistance(capture?.distanceM, hasFix: hasFix)),
        KeyValueRow(label: 'GPS accuracy', value: gpsAccuracy(capture?.accuracyM, hasFix: hasFix)),
        KeyValueRow(
          label: 'Status',
          value: uploading ? 'Uploading ${(capture!.progress * 100).floor()}%' : serial.syncState.label,
        ),
        if (serialFormatCheck(serial.row.value, line?.serialPattern) == SerialFormatCheck.mismatch)
          const KeyValueRow(label: 'Format', value: 'Check format'),
      ],
    );
  }

  bool get _isDuplicate => serial.syncState == LocalSyncState.duplicate;

  Widget _alert(EquipmentLine? line, SerialCounts counts) {
    if (_isDuplicate) {
      return AlertBox(
        tone: Tone.red,
        icon: LucideIcons.triangleAlert,
        title: 'Duplicate serial',
        message: '${serial.row.value} is already recorded. Check the label.',
        liveRegion: true,
      );
    }
    if (counts.missing > 0) {
      return AlertBox(
        tone: Tone.blue,
        icon: LucideIcons.circleDot,
        title: '${unitLabel(line, task, slot.slot)} saved',
        message: '${counts.missing == 1 ? '1 panel' : '${counts.missing} panels'} remaining. '
            'Scan the next label while it is accessible.',
        liveRegion: true,
      );
    }
    if (counts.allSynced && counts.distinctSynced == counts.required) {
      return AlertBox(
        tone: Tone.green,
        icon: LucideIcons.circleCheck,
        title: 'All panel serials received',
        message: '${counts.distinctSynced} distinct records match ${counts.required} expected units.',
      );
    }
    if (counts.waiting > 0) {
      return AlertBox(
        tone: Tone.yellow,
        icon: LucideIcons.clock3,
        title: 'All panels scanned',
        message: counts.waiting == 1 ? '1 scan is waiting to upload.' : '${counts.waiting} scans are waiting to upload.',
        liveRegion: true,
      );
    }
    return const AlertBox(
      tone: Tone.yellow,
      icon: LucideIcons.shieldAlert,
      title: 'All panels scanned',
      message: 'Your reviewer is checking some of the serials.',
    );
  }

  Widget _primary(BuildContext context, EquipmentLine? line, List<SlotView> slots, SerialCounts counts) {
    if (_isDuplicate) {
      return PrimaryButton(
        label: 'Review duplicate',
        icon: LucideIcons.triangleAlert,
        onPressed: () => context.push(
          Routes.duplicate(_jobId, task.task.taskId, serial.row.sourceCaptureId),
          extra: DuplicateArgs(finding: DuplicateFinding.fromRecord(serial)),
        ),
      );
    }
    final next = slots
        .where((s) => s.slot.required && !serialStatus(task, s).isCovered && scanNotice(view, task, s) == null)
        .firstOrNull;
    if (next != null) {
      return PrimaryButton(
        label: 'Scan ${unitLabel(line, task, next.slot).toLowerCase()}',
        icon: LucideIcons.scanBarcode,
        onPressed: () =>
            context.pushReplacement(Routes.scan(_jobId, task.task.taskId, slotId: next.slot.slotId)),
      );
    }
    final inverter = view
        .equipment(category: EquipmentCategory.inverter)
        .where((e) => e.tasks.any((t) => t.task.task.isMine && t.task.task.required))
        .firstOrNull;
    if (counts.allSynced && inverter != null) {
      return PrimaryButton(
        label: 'Review inverter',
        icon: LucideIcons.arrowRight,
        onPressed: () => context.pushReplacement(Routes.equipment(_jobId, inverter.line.equipmentLineId)),
      );
    }
    return PrimaryButton(
      label: 'Return to equipment',
      icon: LucideIcons.check,
      onPressed: () => line == null
          ? context.go(Routes.checklist(_jobId))
          : showSlotList(context, _jobId, line.equipmentLineId),
    );
  }
}
