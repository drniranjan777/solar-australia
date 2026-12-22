import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/job_view.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/duplicate_finding.dart';
import '../../domain/inverter_rows.dart';
import '../../domain/serial_units.dart';
import '../scan_args.dart';
import '../widgets/evidence_photo.dart';
import '../widgets/serials_navigation.dart';
import '../widgets/unfinished_scans.dart';

/// M50 Inverter evidence: model label, serial and installed view of a line.
class InverterEvidenceView extends StatelessWidget {
  const InverterEvidenceView({super.key, required this.view, required this.equipment, this.notice, this.onRefresh});

  final JobView view;
  final EquipmentView equipment;
  final Widget? notice;
  final RefreshCallback? onRefresh;

  String get _jobId => view.job.jobId;

  @override
  Widget build(BuildContext context) {
    final line = equipment.line;
    final rows = inverterRows(view, equipment);
    final photo = _photoOf(rows);
    return ScreenScaffold(
      header: AppHeader(
        title: 'Inverter evidence',
        onBack: () => leaveScreen(context, _jobId),
        trailing: HelpAction(jobId: _jobId, taskId: rows.firstOrNull?.task.task.taskId),
      ),
      body: ScreenBody(
        onRefresh: onRefresh,
        content: [
          ?notice,
          EvidencePhoto(
            key: ValueKey(photo?.slot.slot.slotId),
            captureId: photo?.slot.capture?.id,
            assetId: photo?.slot.slot.assetId,
            semanticLabel: photo?.label ?? 'Inverter photo',
            height: 191,
            emptyMessage: 'No photo yet',
          ),
          ScreenTitle(title: line.title, subtitle: lineSummary(line)),
          if (rows.isEmpty)
            const EmptyPanel(title: 'Nothing to record', message: 'This job has no evidence task for this inverter.')
          else
            Panel(
              title: 'Recorded evidence',
              divided: true,
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
              children: [for (final row in rows) _row(context, row)],
            ),
          ?_alert(rows),
          UnfinishedScans(view: view, tasks: equipment.tasks),
        ],
        bottom: [
          PrimaryButton(
            label: 'Return to equipment',
            icon: LucideIcons.check,
            onPressed: () => Navigator.of(context).canPop()
                ? leaveScreen(context, _jobId)
                : context.go(Routes.checklist(_jobId)),
          ),
        ],
      ),
    );
  }

  /// The installed view, else the label photo.
  InverterRow? _photoOf(List<InverterRow> rows) {
    for (final item in [InverterItem.photo, InverterItem.label]) {
      final hit = rows
          .where((r) => r.item == item && (r.slot.capture != null || r.slot.slot.assetId != null))
          .firstOrNull;
      if (hit != null) return hit;
    }
    return null;
  }

  Widget _row(BuildContext context, InverterRow row) {
    final missing = row.status == SlotStatus.missing;
    final label = switch (row.status) {
      SlotStatus.missing => 'Missing',
      SlotStatus.flagged => 'Returned',
      _ => row.status.label,
    };
    return TaskRow(
      key: ValueKey('${row.item.name}.${row.slot.slot.slotId}'),
      label: row.label,
      tone: row.status.tone,
      icon: lucideIcon(row.status.icon),
      stateLabel: label,
      pill: row.status.isReceived ? '1 / 1' : (missing ? '0 / 1' : label),
      detail: row.detail,
      onTap: row.target == null ? null : () => _open(context, row),
    );
  }

  void _open(BuildContext context, InverterRow row) {
    final taskId = row.task.task.taskId;
    final slotId = row.slot.slot.slotId;
    final serial = row.slot.serial;
    switch (row.target) {
      case RowTarget.camera:
        context.push(Routes.camera(_jobId, taskId, slotId: slotId));
      case RowTarget.scan:
        context.push(Routes.scan(_jobId, taskId, slotId: slotId));
      case RowTarget.photo:
        context.push(Routes.review(_jobId, row.frameId!));
      case RowTarget.serial when serial != null && row.status == SlotStatus.duplicate:
        context.push(
          Routes.duplicate(_jobId, taskId, serial.row.sourceCaptureId),
          extra: DuplicateArgs(finding: DuplicateFinding.fromRecord(serial)),
        );
      case RowTarget.serial:
        context.push(Routes.scanResult(_jobId, taskId, row.frameId!));
      case null:
        break;
    }
  }

  Widget? _alert(List<InverterRow> rows) {
    if (rows.isEmpty) return null;
    final missing = rows.where((r) => !r.status.isCovered).length;
    if (missing > 0) {
      return AlertBox(
        tone: Tone.red,
        icon: LucideIcons.triangleAlert,
        title: missing == 1 ? '1 item missing' : '$missing items missing',
        message: 'Capture the missing inverter evidence.',
      );
    }
    final waiting = rows.where((r) => r.status.isWaiting).length;
    if (waiting > 0) {
      return AlertBox(
        tone: Tone.yellow,
        icon: LucideIcons.clock3,
        title: 'Waiting to upload',
        message: "${waiting == 1 ? '1 item' : '$waiting items'} will upload when you're connected.",
      );
    }
    final withOffice = rows.where((r) => !r.status.isReceived).length;
    if (withOffice > 0) {
      return AlertBox(
        tone: Tone.yellow,
        icon: LucideIcons.shieldAlert,
        title: 'With the office',
        message: withOffice == 1 ? '1 item needs a decision by your reviewer.' : '$withOffice items need a decision by your reviewer.',
      );
    }
    return const AlertBox(
      tone: Tone.green,
      icon: LucideIcons.circleCheck,
      title: 'All items received',
      message: 'Your inverter records are synced and available to the reviewer.',
    );
  }
}
