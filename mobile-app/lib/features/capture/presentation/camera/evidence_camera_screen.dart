import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/camera_gateway.dart';
import '../../../../core/capture/capture_service.dart';
import '../../../../core/capture/location_gateway.dart';
import '../../../../core/capture/location_policy.dart';
import '../../../../core/capture/storage_gateway.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/way_forward.dart';
import '../../../../core/logging/app_logger.dart';
import '../../../../core/providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../permissions/application/device_setup_service.dart';
import '../../application/capture_support.dart';
import '../../domain/arrival.dart';
import '../../domain/capture_access.dart';
import '../../domain/capture_assessment.dart';
import '../../domain/evidence_stage.dart';
import '../../domain/location_copy.dart';
import '../widgets/capture_navigation.dart';
import '../widgets/capture_widgets.dart';
import '../../../jobs/presentation/shared/job_gate.dart';
import 'camera_controller.dart';

/// M07, M27, M28, M29 — in-app camera for one slot of a photo task. Title,
/// instruction, lens and limits come from the task; there is no gallery.
class EvidenceCameraScreen extends StatelessWidget {
  const EvidenceCameraScreen({super.key, required this.jobId, required this.taskId, this.slotId});

  final String jobId;
  final String taskId;

  /// Null selects the next slot without evidence.
  final String? slotId;

  @override
  Widget build(BuildContext context) {
    void back() => leaveCapture(context, Routes.checklist(jobId));
    return SavedJobGate(
      jobId: jobId,
      title: 'Camera',
      onBack: back,
      builder: (context, view, _) {
        final task = view.task(taskId);
        final slot = slotId == null ? task?.nextEmptySlot : task?.slot(slotId!);
        if (task == null || (slotId != null && slot == null)) {
          return ScreenScaffold(
            header: AppHeader(title: 'Camera', onBack: back),
            body: const ScreenBody(content: [
              EmptyPanel(
                title: 'This task is no longer in the job',
                message: 'The office changed the checklist. Open the checklist to see the current tasks.',
                icon: LucideIcons.clipboardList,
              ),
            ]),
          );
        }
        return _EvidenceCamera(view: view, task: task, slot: slot, onBack: back);
      },
    );
  }
}

class _EvidenceCamera extends ConsumerStatefulWidget {
  const _EvidenceCamera({required this.view, required this.task, required this.slot, required this.onBack});

  final JobView view;
  final TaskView task;
  final SlotView? slot;
  final VoidCallback onBack;

  @override
  ConsumerState<_EvidenceCamera> createState() => _EvidenceCameraState();
}

class _EvidenceCameraState extends ConsumerState<_EvidenceCamera> {
  static final AppLogger _log = AppLogger('evidence-camera');

  late final EvidenceCameraController _camera = EvidenceCameraController(
    ref.read(cameraGatewayProvider),
    CameraFacing.parse(widget.task.task.cameraDefault),
  )..addListener(_changed);
  late final AppLifecycleListener _lifecycle = AppLifecycleListener(onHide: _camera.hide, onShow: _camera.show);
  bool _busy = false;
  String? _error;

  String get _jobId => widget.view.job.jobId;
  String get _taskId => widget.task.task.taskId;

  @override
  void initState() {
    super.initState();
    _lifecycle;
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _camera
      ..removeListener(_changed)
      ..dispose();
    super.dispose();
  }

  void _changed() {
    if (mounted) setState(() {});
  }

  /// Opens another page with the camera switched off underneath.
  Future<void> _push(String location, {Object? extra}) async {
    _camera.hide();
    await context.push(location, extra: extra);
    if (mounted) _camera.show();
  }

  Future<void> _shoot(SlotView slot) async {
    final session = _camera.session;
    if (_busy || session == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    _camera.hold();
    try {
      final record = await ref.read(captureServiceProvider).capture(
            target: CaptureTarget(package: widget.view.package, task: widget.task.task, slot: slot.slot),
            camera: session,
            location: ref.read(liveLocationProvider).value,
          );
      // Closed while saving: the draft is kept and offered when the camera opens again.
      if (!mounted) return;
      announce(context, 'Photo taken');
      context.pushReplacement(Routes.review(_jobId, record.id));
    } on CaptureException catch (error) {
      if (!mounted) return;
      ref.invalidate(storageLevelProvider);
      setState(() {
        _busy = false;
        _error = switch (error.failure) {
          CaptureFailure.storageFull => 'Device storage is full. Free up space, then take the photo.',
          CaptureFailure.notSaved => 'The photo could not be saved. Nothing was recorded. Take it again.',
        };
      });
    } catch (error) {
      // The camera failed, or something unforeseen: the screen must stay usable.
      _log.warning('Photo not taken', error.runtimeType);
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = 'The photo was not taken. Try again.';
      });
    } finally {
      _camera.release();
    }
  }

  Future<void> _toggleTorch() async {
    if (!await _camera.toggleTorch() && mounted) showAppSnackBar(context, 'This camera has no flash.');
  }

  @override
  Widget build(BuildContext context) {
    final view = widget.view;
    final task = widget.task;
    final slot = widget.slot;
    final now = watchNow(ref);
    final live = ref.watch(liveLocationProvider);
    final snapshot = live.isLoading ? null : live.value;
    final evaluation = snapshot == null
        ? null
        : evaluateLocation(
            location: snapshot,
            pin: view.job.site?.pin,
            policy: task.task.locationPolicy,
            now: now,
          );
    final storage = ref.watch(storageLevelProvider).value ?? StorageLevel.unknown;
    final draftsState = ref.watch(draftCapturesProvider);
    final draft = _busy
        ? null
        : (draftsState.value ?? const <CaptureRecord>[])
            .where((d) => d.row.taskId == _taskId && d.row.slotId == slot?.slot.slotId)
            .lastOrNull;
    final notice = captureNotice(view, task, slot);
    // Checked before the camera opens, so an unfinished photo is never doubled.
    final ready = notice == null && draft == null && draftsState.hasValue;
    _camera.enable(ready || _busy);

    final locationOk = evaluation == null || evaluation.code == LocationCode.ok;
    final compact = MediaQuery.textScalerOf(context).scale(16) > 21 || _instruction.length > 90;
    final heading = _Heading(
      jobNumber: view.job.jobNumber,
      instruction: compact ? null : _instruction,
      gps: evaluation == null && snapshot == null
          ? const StatusText('Locating…', Tone.blue, 'loader')
          : gpsPill(evaluation),
      onGps: locationOk
          ? null
          : () => unawaited(_push(Routes.locationAlert(_jobId, _arrivalId(now)), extra: _taskId)),
    );

    return CameraScaffold(
      title: cameraTitle(task.task),
      onBack: widget.onBack,
      trailing: HelpButton(
        onDark: true,
        onPressed: () => unawaited(_push(Routes.helpFor(jobId: _jobId, taskId: _taskId))),
      ),
      viewfinder: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!compact) ...[heading, const SizedBox(height: 10)],
          Expanded(child: _viewfinder(ready || _busy)),
        ],
      ),
      info: [
        if (_error != null)
          AlertBox(
            key: const Key('camera.error'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            message: _error,
            liveRegion: true,
          ),
        if (notice != null) _NoticeBox(
            notice: notice,
            forward: wayForward(widget.view, widget.task, slotId: widget.slot?.slot.slotId),
            onAction: () => _act(notice.action!),
          ),
        if (notice == null && draft != null)
          AlertBox(
            key: const Key('camera.draft'),
            tone: Tone.yellow,
            icon: LucideIcons.clock3,
            title: 'A photo is waiting for your decision',
            message: 'You took it but did not use or retake it yet.',
            action: SecondaryButton(
              label: 'Review photo',
              icon: LucideIcons.image,
              onPressed: () => context.pushReplacement(Routes.review(_jobId, draft.id)),
            ),
          ),
        if (compact) ...[
          heading,
          Semantics(
            header: true,
            child: Text(
              _instruction,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(color: Colors.white),
            ),
          ),
        ],
        ?_assignment(),
        _LiveRow(
          distance: evaluation?.distanceM,
          outside: evaluation?.withinRadius == false,
          time: SiteTime(view.job.site?.timezone).timeWithZone(now),
        ),
        ..._warnings(evaluation, storage, ready),
        const Text('Capture the actual stage. No gallery uploads.'),
      ],
      controls: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          CameraControls(
            leading: CameraIconButton(
              key: const Key('camera.torch'),
              icon: _camera.torch ? LucideIcons.zap : LucideIcons.zapOff,
              tooltip: _camera.torch ? 'Flash on' : 'Flash off',
              active: _camera.torch,
              onPressed: _camera.session == null || _busy ? null : () => unawaited(_toggleTorch()),
            ),
            shutter: ShutterButton(
              key: const Key('camera.shutter'),
              semanticLabel: 'Take photo',
              busy: _busy,
              onPressed: ready && _camera.session != null && storage != StorageLevel.full
                  ? () => unawaited(_shoot(slot!))
                  : null,
            ),
            trailing: CameraIconButton(
              key: const Key('camera.switch'),
              icon: LucideIcons.rotateCw,
              tooltip: 'Switch camera',
              onPressed:
                  (_camera.session?.canSwitch ?? false) && !_busy ? () => unawaited(_camera.switchFacing()) : null,
            ),
          ),
          const SizedBox(height: 4),
          const ExcludeSemantics(child: Text('Tap to capture', style: TextStyle(fontSize: 12))),
        ],
      ),
    );
  }

  /// Capture instruction with the progress of tasks that need several photos.
  String get _instruction {
    final task = widget.task.task;
    final slot = widget.slot;
    final text = task.instruction.isEmpty ? task.label : task.instruction;
    final total = task.slots.where((s) => s.required).length;
    return slot == null || total < 2 ? text : '$text (${slot.slot.slotNo} of ${task.slots.length})';
  }

  /// Who or what this photo is for, when the title does not say it.
  Widget? _assignment() {
    final task = widget.task.task;
    final label = widget.slot?.slot.label ?? '';
    final parts = [
      ?installerPosition(widget.view.package, task),
      if (task.subjectMemberId == null && label.isNotEmpty && label != task.label) label,
    ];
    if (parts.isEmpty) return null;
    return Text(parts.join(' • '), style: const TextStyle(fontWeight: FontWeight.w700, color: Colors.white));
  }

  List<Widget> _warnings(LocationEvaluation? evaluation, StorageLevel storage, bool ready) {
    final online = ref.watch(onlineProvider).value ?? true;
    final drift = clockDriftAlert(
      ref.watch(serverClockProvider).driftSeconds?.toDouble(),
      widget.view.package.captureDefaults.clockDriftToleranceS,
      'Set the clock to automatic. The capture time will be reviewed.',
    );
    final flagged = ready && evaluation != null && evaluation.code != LocationCode.ok;
    return [
      if (flagged)
        AlertBox(
          key: const Key('camera.flagged'),
          tone: Tone.yellow,
          icon: LucideIcons.triangleAlert,
          title: locationAlert(evaluation).title,
          message: 'You can still take the photo. It will be flagged for review.',
        ),
      if (ready && (widget.slot?.status.isCovered ?? false))
        const AlertBox(
          tone: Tone.blue,
          icon: LucideIcons.info,
          message: 'This adds a new photo. The earlier one is kept.',
        ),
      if (drift != null) AlertTextBox(drift),
      if (storage == StorageLevel.full)
        const AlertBox(
          key: Key('camera.storageFull'),
          tone: Tone.red,
          icon: LucideIcons.hardDrive,
          title: 'Device storage is full',
          message: 'Free up space so evidence can be saved.',
          liveRegion: true,
        )
      else if (storage == StorageLevel.low)
        const AlertBox(
          tone: Tone.yellow,
          icon: LucideIcons.hardDrive,
          message: 'Device storage is low. Free up space so evidence can be saved.',
        ),
      if (!online)
        const AlertBox(
          tone: Tone.blue,
          icon: LucideIcons.wifiOff,
          message: "You're offline. Photos are saved on this device and upload later.",
        ),
    ];
  }

  String _arrivalId(DateTime now) {
    final local = widget.view.local;
    return openArrivalId(local, SiteTime(widget.view.job.site?.timezone), now) ??
        local.checkIns.lastOrNull?.row.id ??
        ref.read(checkInServiceProvider).newArrivalId();
  }

  void _act(NoticeAction action) => context.pushReplacement(switch (action) {
        NoticeAction.checkIn => Routes.checkIn(_jobId),
        NoticeAction.openScanner => Routes.scan(_jobId, _taskId, slotId: widget.slot?.slot.slotId),
      });

  Widget _viewfinder(bool wanted) {
    final session = _camera.session;
    if (wanted && session != null) {
      return Viewfinder(semanticLabel: 'Camera preview', child: session.buildPreview());
    }
    if (wanted && _camera.problem != null) {
      return _CameraProblemView(
        problem: _camera.problem!,
        onSettings: () => unawaited(ref.read(devicePermissionsGatewayProvider).openSettings()),
        onRetry: _camera.reopen,
      );
    }
    return Viewfinder(
      showGuide: false,
      semanticLabel: wanted ? 'Opening the camera' : 'Camera off',
      child: Center(
        child: wanted
            ? const CircularProgressIndicator(color: Colors.white)
            : const Icon(LucideIcons.cameraOff, size: 34, color: CameraScaffold.bodyText),
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading({required this.jobNumber, required this.instruction, required this.gps, required this.onGps});

  final String jobNumber;
  final String? instruction;
  final StatusText gps;

  /// Opens the explanation while the reading is not acceptable.
  final VoidCallback? onGps;

  @override
  Widget build(BuildContext context) {
    final pill = StatusPill(gps);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 10,
          children: [
            if (onGps == null)
              pill
            else
              Semantics(
                button: true,
                hint: 'Explains the location problem',
                child: InkWell(
                  key: const Key('camera.gps'),
                  onTap: onGps,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 48, minWidth: 48),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(child: pill),
                        const Icon(LucideIcons.chevronRight, size: 18, color: Colors.white),
                      ],
                    ),
                  ),
                ),
              ),
            Text(jobNumber, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Colors.white)),
          ],
        ),
        if (instruction != null) ...[
          const SizedBox(height: 8),
          Semantics(
            header: true,
            child: Text(
              instruction!,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(color: Colors.white),
            ),
          ),
        ],
      ],
    );
  }
}

class _LiveRow extends StatelessWidget {
  const _LiveRow({required this.distance, required this.outside, required this.time});

  final double? distance;
  final bool outside;
  final String time;

  static const Color _outside = Color(0xFFFFB4B8);

  @override
  Widget build(BuildContext context) {
    final colour = outside ? _outside : CameraScaffold.bodyText;
    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      spacing: 10,
      runSpacing: 4,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(outside ? LucideIcons.circleAlert : LucideIcons.mapPin, size: 17, color: colour),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                '${FieldFormatters.fromSite(distance)}${outside ? ' (out of range)' : ''}',
                style: TextStyle(color: colour),
              ),
            ),
          ],
        ),
        Text(time),
      ],
    );
  }
}

class _NoticeBox extends StatelessWidget {
  const _NoticeBox({required this.notice, required this.onAction, this.forward});

  final CaptureNotice notice;
  final VoidCallback onAction;
  final WayForward? forward;

  @override
  Widget build(BuildContext context) => AlertBox(
        key: const Key('camera.notice'),
        tone: notice.tone,
        icon: lucideIcon(notice.icon),
        title: notice.title,
        message: notice.message,
        liveRegion: true,
        action: switch (notice.action) {
          null when forward != null => SecondaryButton(
              key: const Key('notice.forward'),
              label: forward!.label,
              icon: lucideIcon(forward!.icon),
              onPressed: () => context.pushReplacement(forward!.location),
            ),
          null => null,
          NoticeAction.checkIn =>
            PrimaryButton(label: 'Check in', icon: LucideIcons.mapPin, onPressed: onAction),
          NoticeAction.openScanner =>
            PrimaryButton(label: 'Open scanner', icon: LucideIcons.scanBarcode, onPressed: onAction),
        },
      );
}

class _CameraProblemView extends StatelessWidget {
  const _CameraProblemView({required this.problem, required this.onSettings, required this.onRetry});

  final CameraProblem problem;
  final VoidCallback onSettings;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final (title, message) = switch (problem) {
      CameraProblem.permissionDenied => (
          'Camera access needed',
          'Allow camera access in Settings to capture evidence.',
        ),
      CameraProblem.unavailable => ('No camera found', 'Evidence can only be taken with the camera of this device.'),
      CameraProblem.failed => ("The camera couldn't start", 'Close other apps that use the camera, then try again.'),
    };
    return SingleChildScrollView(
      child: Panel(
        key: const Key('camera.problem'),
        title: title,
        children: [
          Text(message),
          const SizedBox(height: 12),
          if (problem == CameraProblem.permissionDenied)
            PrimaryButton(label: 'Open settings', icon: LucideIcons.settings, onPressed: onSettings)
          else
            PrimaryButton(label: 'Try again', icon: LucideIcons.refreshCw, onPressed: onRetry),
        ],
      ),
    );
  }
}
