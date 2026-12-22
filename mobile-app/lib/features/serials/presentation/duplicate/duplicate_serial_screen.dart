import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/capture_service.dart';
import '../../../../core/database/app_database.dart' show LocalCaptureState;
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/providers.dart';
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
import '../../../jobs/presentation/shared/job_gate.dart';
import '../widgets/serials_navigation.dart';

/// M12 Duplicate serial. The value cannot be edited here. For a record of
/// another company nothing but the fact is shown.
class DuplicateSerialScreen extends ConsumerWidget {
  const DuplicateSerialScreen({
    super.key,
    required this.jobId,
    required this.taskId,
    required this.captureId,
    this.args,
  });

  final String jobId;
  final String taskId;
  final String captureId;

  /// Missing after a restart; a scan the server refused is found again by its frame.
  final DuplicateArgs? args;

  @override
  Widget build(BuildContext context, WidgetRef ref) => SavedJobGate(
        jobId: jobId,
        title: 'Duplicate serial',
        onBack: () => leaveScreen(context, jobId),
        builder: (context, view, notice) {
          final task = view.task(taskId);
          final capture = ref.watch(captureProvider(captureId));
          final record = view.local.serials.where((s) => s.row.sourceCaptureId == captureId).lastOrNull;
          final finding = args?.finding ??
              (record != null && (record.syncState == LocalSyncState.duplicate || record.row.duplicateScope != null)
                  ? DuplicateFinding.fromRecord(record)
                  : null);
          final slot = capture.value == null ? null : task?.slot(capture.value!.row.slotId);
          if (task != null && slot != null && finding != null) {
            return _DuplicateView(
              view: view,
              task: task,
              target: slot,
              capture: capture.value!,
              finding: finding,
              openedFromResult: args?.openedFromResult ?? false,
              notice: notice,
            );
          }
          return ScreenScaffold(
            header: AppHeader(title: 'Duplicate serial', onBack: () => leaveScreen(context, jobId)),
            body: ScreenBody(
              content: [
                if (capture.isLoading)
                  const SkeletonPanel(lines: 4, semanticLabel: 'Loading the scan')
                else
                  const EmptyPanel(title: 'Warning closed', message: 'Scan the label again to repeat the check.'),
              ],
              bottom: [SecondaryButton(label: 'Back to job', onPressed: () => context.go(Routes.job(jobId)))],
            ),
          );
        },
      );
}

class _DuplicateView extends ConsumerStatefulWidget {
  const _DuplicateView({
    required this.view,
    required this.task,
    required this.target,
    required this.capture,
    required this.finding,
    required this.openedFromResult,
    this.notice,
  });

  final JobView view;
  final TaskView task;

  /// The unit being recorded.
  final SlotView target;
  final CaptureRecord capture;
  final DuplicateFinding finding;
  final bool openedFromResult;
  final Widget? notice;

  @override
  ConsumerState<_DuplicateView> createState() => _DuplicateViewState();
}

class _DuplicateViewState extends ConsumerState<_DuplicateView> {
  late final CaptureService _captures = ref.read(captureServiceProvider);
  bool _left = false;

  String get _jobId => widget.view.job.jobId;
  String get _taskId => widget.task.task.taskId;

  /// This screen was the end of an unsaved scan, so leaving it abandons the photo.
  bool get _ownsDraft => !widget.openedFromResult && widget.capture.row.state == LocalCaptureState.draft;

  Future<void> _abandon() async {
    if (_left || !_ownsDraft) return;
    _left = true;
    await _captures.discard(widget.capture.id, DiscardReason.duplicateAbandoned);
  }

  Future<void> _leave(void Function(GoRouter router) then) async {
    final router = GoRouter.of(context);
    await _abandon();
    then(router);
  }

  /// Slot of this job that already holds the serial.
  ({TaskView task, SlotView slot})? get _holder {
    final id = widget.finding.slotId;
    final value = widget.finding.value;
    if (widget.finding.scope != DuplicateScope.job) return null;
    for (final task in widget.view.tasks) {
      for (final slot in task.slots) {
        if (slot.slot.slotId == widget.target.slot.slotId) continue;
        if (slot.slot.slotId == id || (id == null && slot.serialValue == value)) return (task: task, slot: slot);
      }
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final view = widget.view;
    final finding = widget.finding;
    final holder = _holder;
    final isPlatform = finding.scope == DuplicateScope.platform;
    var existing = finding.existing;
    var searching = false;
    if (existing == null && !isPlatform) {
      final check = ref.watch(
        serverDuplicateProvider((taskId: _taskId, slotId: widget.target.slot.slotId, value: finding.value)),
      );
      searching = check.isLoading;
      final answer = check.value;
      if (answer != null && DuplicateScope.parse(answer.scope) != DuplicateScope.platform) existing = answer.existing;
    }
    final line = lineOf(view.package, widget.task.task, widget.target.slot);
    final scanPhoto =
        EvidencePhoto(captureId: widget.capture.id, semanticLabel: 'Photo of the label you scanned', height: 166);
    final holderPhoto = holder == null ? null : _recordedPhoto(holder.slot);
    return PopScope(
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) unawaited(_abandon());
      },
      child: ScreenScaffold(
        header: AppHeader(
          title: 'Duplicate serial',
          onBack: () => leaveScreen(context, _jobId),
          trailing: HelpAction(jobId: _jobId, taskId: _taskId),
        ),
        body: ScreenBody(
          content: [
            ?widget.notice,
            if (holderPhoto == null)
              scanPhoto
            else
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(child: _captioned('Recorded', holderPhoto)),
                  const SizedBox(width: 10),
                  Expanded(child: _captioned('This scan', scanPhoto)),
                ],
              ),
            AlertBox(
              tone: Tone.red,
              icon: LucideIcons.triangleAlert,
              title: 'Already recorded',
              message: _message(holder, existing),
              liveRegion: true,
            ),
            if (!isPlatform) _existingRecord(holder, existing, searching: searching),
            const Text(
              'Compare the original label with the unit you are recording. Do not change digits to bypass a duplicate.',
              style: TextStyle(fontSize: 13, height: 1.45),
            ),
          ],
          bottom: [
            ..._actions(holder, unitShortLabel(line, widget.task, widget.target.slot).toLowerCase()),
          ],
        ),
      ),
    );
  }

  Widget _captioned(String caption, Widget photo) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [Eyebrow(caption), const SizedBox(height: 6), photo],
      );

  Widget? _recordedPhoto(SlotView slot) {
    final captureId = slot.serial?.row.sourceCaptureId;
    // Another phone may have recorded it; the server then has the only copy.
    final assetId = slot.slot.assetId;
    if (captureId == widget.capture.id || (captureId == null && assetId == null)) return null;
    return EvidencePhoto(
      captureId: captureId,
      assetId: assetId,
      semanticLabel: 'Photo of the label recorded first',
      height: 166,
    );
  }

  String _message(({TaskView task, SlotView slot})? holder, DuplicateRecord? existing) {
    final finding = widget.finding;
    switch (finding.scope) {
      case DuplicateScope.platform:
        return 'This serial is already registered on another record. '
            '${finding.registered ? 'Your reviewer has been notified.' : 'Your reviewer will check it if you save it.'}';
      case DuplicateScope.job when holder != null:
        final target = _short(widget.task, widget.target);
        final still = serialStatus(widget.task, widget.target).isCovered ? '' : ' $target is still missing.';
        return '${finding.value} belongs to ${_short(holder.task, holder.slot).toLowerCase()}.$still';
      case _ when existing?.jobNumber != null:
        final slot = existing!.slotLabel;
        return '${finding.value} is recorded on ${existing.jobNumber}${slot == null ? '' : ' ($slot)'}. '
            'Check the label before continuing.';
      case DuplicateScope.company:
        return '${finding.value} is recorded on another job of your company. Check the label before continuing.';
      case _:
        return '${finding.value} is already recorded. Check the label before continuing.';
    }
  }

  String _short(TaskView task, SlotView slot) =>
      unitShortLabel(lineOf(widget.view.package, task.task, slot.slot), task, slot.slot);

  Widget _existingRecord(
    ({TaskView task, SlotView slot})? holder,
    DuplicateRecord? existing, {
    required bool searching,
  }) {
    if (existing != null) {
      return Panel(
        title: 'Existing record',
        divided: true,
        children: [
          KeyValueRow(label: 'Job', value: existing.jobNumber ?? 'Not available'),
          KeyValueRow(label: 'Captured', value: existing.capturedAtLocal ?? 'Not available'),
          KeyValueRow(label: 'Recorded by', value: existing.recordedByName ?? 'Not available'),
          KeyValueRow(label: 'Status', value: recordStatusLabel(existing.status)),
        ],
      );
    }
    if (holder != null) {
      final local = holder.slot.serial;
      return Panel(
        title: 'Existing record',
        divided: true,
        children: [
          KeyValueRow(label: 'Job', value: widget.view.job.jobNumber),
          if (local != null) ...[
            KeyValueRow(
              label: 'Captured',
              value: SiteTime(widget.view.job.site?.timezone).dateTime(local.row.capturedAt),
            ),
            const KeyValueRow(label: 'Recorded by', value: 'You, on this device'),
          ],
          KeyValueRow(label: 'Status', value: serialStatus(holder.task, holder.slot).label),
        ],
      );
    }
    if (searching) return const SkeletonPanel(lines: 4, semanticLabel: 'Loading the existing record');
    final online = ref.watch(onlineProvider).value ?? true;
    return EmptyPanel(
      title: 'Existing record',
      message: online ? 'The details could not be loaded.' : 'Connect to see the existing record.',
    );
  }

  List<Widget> _actions(({TaskView task, SlotView slot})? holder, String target) {
    if (widget.openedFromResult) {
      return [
        PrimaryButton(
          label: 'Back to the scan',
          icon: LucideIcons.arrowLeft,
          onPressed: () => leaveScreen(context, _jobId),
        ),
      ];
    }
    final holderFrame = holder == null ? null : frameIdOf(holder.slot);
    final canScan = _ownsDraft ? scanNotice(widget.view, widget.task) == null : canRescan(widget.task, widget.target);
    void scanAgain() => _leave(
          (router) => router.pushReplacement(Routes.scan(_jobId, _taskId, slotId: widget.target.slot.slotId)),
        );
    return [
      if (holder != null && holderFrame != null)
        PrimaryButton(
          label: 'Review ${_short(holder.task, holder.slot).toLowerCase()}',
          icon: LucideIcons.scan,
          onPressed: () => _leave(
            (router) => router.pushReplacement(Routes.scanResult(_jobId, holder.task.task.taskId, holderFrame)),
          ),
        )
      else if (canScan)
        PrimaryButton(label: 'Scan $target again', icon: LucideIcons.scanLine, onPressed: scanAgain),
      SecondaryButton(
        label: 'Check sync queue',
        icon: LucideIcons.cloudUpload,
        onPressed: () => _leave((router) => router.pushReplacement(Routes.jobSync(_jobId))),
      ),
      if (holder != null && holderFrame != null && canScan)
        LinkButton(label: 'Scan $target again', icon: LucideIcons.scanLine, onPressed: scanAgain),
    ];
  }
}
