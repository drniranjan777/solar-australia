import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/barcode_gateway.dart';
import '../../../../core/capture/camera_gateway.dart';
import '../../../../core/capture/capture_service.dart';
import '../../../../core/capture/location_gateway.dart';
import '../../../../core/capture/storage_gateway.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/way_forward.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../permissions/application/device_setup_service.dart';
import '../../application/scan_camera.dart';
import '../../application/serial_scanner.dart';
import '../../application/serials_providers.dart';
import '../../domain/duplicate_finding.dart';
import '../../domain/scan_access.dart';
import '../../domain/serial_units.dart';
import '../scan_args.dart';
import '../widgets/scan_notice_box.dart';
import '../widgets/serials_navigation.dart';
import 'code_picker_sheet.dart';
import 'scan_live_info.dart';

enum _Problem { noCode, camera, notSaved }

/// The open scanner for one unit. GPS and camera run only while it is shown.
class LiveScanView extends ConsumerStatefulWidget {
  const LiveScanView({super.key, required this.view, required this.task, required this.slot, required this.title, this.notice});

  final JobView view;
  final TaskView task;
  final SlotView slot;
  final String title;

  /// The office closed or held the task while the camera was open.
  final ScanNotice? notice;

  @override
  ConsumerState<LiveScanView> createState() => _LiveScanViewState();
}

class _LiveScanViewState extends ConsumerState<LiveScanView> {
  late final CaptureService _captures = ref.read(captureServiceProvider);
  late final ScanCamera _camera;
  late final AppLifecycleListener _lifecycle;
  bool _working = false;
  _Problem? _problem;

  /// Label photo without a readable code, kept while the serial may be typed.
  String? _unreadable;

  String get _jobId => widget.view.job.jobId;
  String get _taskId => widget.task.task.taskId;

  CaptureTarget get _target =>
      CaptureTarget(package: widget.view.package, task: widget.task.task, slot: widget.slot.slot);

  EquipmentLine? get _line => lineOf(widget.view.package, widget.task.task, widget.slot.slot);

  @override
  void initState() {
    super.initState();
    _camera = ScanCamera(ref.read(cameraGatewayProvider), _target.defaultFacing)..resume();
    _lifecycle = AppLifecycleListener(onHide: _camera.pause, onShow: _camera.resume);
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _camera.dispose();
    super.dispose();
  }

  Future<void> _dropUnreadable() async {
    final id = _unreadable;
    _unreadable = null;
    if (id != null) await _captures.discard(id, DiscardReason.noCodeFound);
  }

  void _fail(_Problem problem, String spoken) {
    if (!mounted) return;
    setState(() => _problem = problem);
    announce(context, spoken);
  }

  Future<void> _scan() async {
    if (_working) return;
    setState(() {
      _working = true;
      _problem = null;
    });
    try {
      await _dropUnreadable();
      final frame = await _camera.use(
        (session) => ref.read(serialScannerProvider).scan(
              target: _target,
              camera: session,
              location: ref.read(liveLocationProvider).value,
            ),
      );
      if (!mounted) return;
      if (frame.codes.isEmpty) return await _nothingRead(frame.captureId);
      final code = frame.codes.length == 1
          ? frame.codes.single
          : await chooseCode(context, frame.codes, pattern: _line?.serialPattern);
      if (code == null) return await _captures.discard(frame.captureId, DiscardReason.rescan);
      if (mounted) await _continueWith(frame.captureId, code);
    } on CaptureException catch (error) {
      if (error.failure == CaptureFailure.notSaved) {
        _fail(_Problem.notSaved, 'The scan could not be saved.');
      }
    } catch (_) {
      _fail(_Problem.camera, 'The camera could not take the photo.');
    } finally {
      if (mounted) {
        ref.invalidate(storageLevelProvider);
        setState(() => _working = false);
      }
    }
  }

  Future<void> _nothingRead(String captureId) async {
    if (ref.read(canTypeSerialProvider)) {
      _unreadable = captureId;
    } else {
      await _captures.discard(captureId, DiscardReason.noCodeFound);
    }
    _fail(_Problem.noCode, 'No serial found. Keep the full label inside the frame and try again.');
  }

  Future<void> _continueWith(String captureId, DecodedCode code) async {
    final router = GoRouter.of(context);
    final current = ref.read(jobViewProvider(_jobId)).value ?? widget.view;
    final duplicate = localDuplicate(current, task: widget.task.task, slot: widget.slot.slot, value: code.value);
    if (duplicate != null) {
      router.pushReplacement(Routes.duplicate(_jobId, _taskId, captureId), extra: DuplicateArgs(finding: duplicate));
      return;
    }
    // Panels are scanned one after the other: saved at once and confirmed on M55.
    if (_line?.category == EquipmentCategory.panel) {
      final SerialRecord saved;
      try {
        saved = await _captures.saveSerial(target: _target, captureId: captureId, value: code.value, code: code);
      } on Exception {
        // The photo stays as an unfinished scan; nothing is lost.
        return _fail(_Problem.notSaved, 'The scan could not be saved.');
      }
      if (!mounted) return;
      final correction = widget.task.correctionFor(widget.slot.slot);
      router.pushReplacement(
        correction == null ? Routes.panelCaptured(_jobId, saved.id) : Routes.resubmit(_jobId, correction.issueId),
      );
      return;
    }
    router.pushReplacement(Routes.scanResult(_jobId, _taskId, captureId), extra: ScanResultArgs(code: code));
  }

  void _typeSerial() {
    final id = _unreadable;
    if (id == null) return;
    _unreadable = null;
    context.pushReplacement(Routes.scanResult(_jobId, _taskId, id), extra: const ScanResultArgs());
  }

  @override
  Widget build(BuildContext context) {
    final storage = ref.watch(storageLevelProvider).value;
    final canType = ref.watch(canTypeSerialProvider);
    // Read at the shutter; watching keeps the GPS running while this screen is open.
    ref.watch(liveLocationProvider);
    // With large text the heading scrolls, so the preview keeps its height.
    final largeText = MediaQuery.textScalerOf(context).scale(16) > 21;
    return PopScope(
      canPop: !_working,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) unawaited(_dropUnreadable());
      },
      child: ListenableBuilder(
        listenable: _camera,
        builder: (context, _) {
          final ready = _camera.session != null && storage != StorageLevel.full && !_working && widget.notice == null;
          return CameraScaffold(
            title: widget.title,
            onBack: () => leaveScreen(context, _jobId),
            trailing: HelpAction(jobId: _jobId, taskId: _taskId, onCamera: true),
            viewfinder: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (!largeText) ...[_heading(), const SizedBox(height: 10)],
                Expanded(child: _viewfinder()),
              ],
            ),
            info: [if (largeText) _heading(), ..._info(storage, canType: canType)],
            controls: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                CameraControls(
                  leading: _camera.hasTorch
                      ? CameraIconButton(
                          icon: _camera.torchOn ? LucideIcons.zap : LucideIcons.zapOff,
                          tooltip: _camera.torchOn ? 'Turn torch off' : 'Turn torch on',
                          active: _camera.torchOn,
                          onPressed: ready ? _camera.toggleTorch : null,
                        )
                      : null,
                  shutter: ShutterButton(
                    key: const Key('scan.shutter'),
                    semanticLabel: 'Scan the label',
                    icon: LucideIcons.scanLine,
                    busy: _working,
                    onPressed: ready ? _scan : null,
                  ),
                  trailing: _camera.canSwitch
                      ? CameraIconButton(
                          icon: LucideIcons.rotateCw,
                          tooltip: 'Switch camera',
                          onPressed: ready ? _camera.switchFacing : null,
                        )
                      : null,
                ),
                const SizedBox(height: 6),
                Text(_working ? 'Reading the label' : 'Tap to scan', style: const TextStyle(fontSize: 12)),
              ],
            ),
          );
        },
      ),
    );
  }

  /// GPS state, job number and the unit to scan.
  Widget _heading() => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 4,
            children: [
              GpsPill(package: widget.view.package, task: widget.task.task),
              Text(
                widget.view.job.jobNumber,
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: Colors.white),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Semantics(
            header: true,
            child: Text(
              unitPosition(_line, widget.task, widget.slot.slot),
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Colors.white),
            ),
          ),
        ],
      );

  Widget _viewfinder() {
    final session = _camera.session;
    if (session != null) {
      return Viewfinder(
        scanning: true,
        semanticLabel: 'Camera preview. Keep the full label inside the frame.',
        child: session.buildPreview(),
      );
    }
    final problem = _camera.problem;
    if (problem == null) {
      return const Viewfinder(
        showGuide: false,
        semanticLabel: 'Starting the camera',
        child: Center(child: CircularProgressIndicator(color: Colors.white)),
      );
    }
    final denied = problem == CameraProblem.permissionDenied;
    return Viewfinder(
      showGuide: false,
      semanticLabel: 'No camera',
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: AlertBox(
            tone: Tone.red,
            icon: LucideIcons.cameraOff,
            title: denied ? 'Camera access needed' : 'The camera could not start',
            message: denied
                ? 'Allow camera access in Settings to capture evidence.'
                : 'Close other apps that use the camera, then try again.',
            liveRegion: true,
            action: SecondaryButton(
              label: denied ? 'Open settings' : 'Try again',
              icon: denied ? LucideIcons.settings : LucideIcons.refreshCw,
              onPressed: denied ? () => ref.read(devicePermissionsGatewayProvider).openSettings() : _camera.resume,
            ),
          ),
        ),
      ),
    );
  }

  List<Widget> _info(StorageLevel? storage, {required bool canType}) {
    final instruction = widget.task.task.instruction.trim();
    return [
      if (widget.notice case final notice? when !_working) ScanNoticeBox(
          notice: notice,
          jobId: _jobId,
          forward: wayForward(widget.view, widget.task, slotId: widget.slot.slot.slotId),
        ),
      if (storage == StorageLevel.full)
        const AlertBox(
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
          title: 'Device storage is low',
          message: 'Free up space so evidence can be saved.',
        ),
      if (_problem case final problem?)
        switch (problem) {
          _Problem.noCode => AlertBox(
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              title: 'No serial found',
              message: 'Keep the full label inside the frame and try again.',
              liveRegion: true,
              action: canType && _unreadable != null
                  ? SecondaryButton(label: 'Type the serial', icon: LucideIcons.keyboard, onPressed: _typeSerial)
                  : null,
            ),
          _Problem.camera => const AlertBox(
              tone: Tone.red,
              icon: LucideIcons.cameraOff,
              title: 'The photo was not taken',
              message: 'Hold the phone still and try again.',
              liveRegion: true,
            ),
          _Problem.notSaved => const AlertBox(
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              title: 'The scan could not be saved',
              message: 'Try again. Earlier scans are not affected.',
              liveRegion: true,
            ),
        },
      LiveDistanceRow(package: widget.view.package, task: widget.task.task),
      Text(instruction.isEmpty ? 'Keep the full label inside the frame.' : instruction),
    ];
  }
}
