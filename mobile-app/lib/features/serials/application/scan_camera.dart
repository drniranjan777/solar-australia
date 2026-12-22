import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../core/capture/camera_gateway.dart';

/// Owns the camera of the scan screen: open, switch, torch, and release
/// whenever the app is hidden. A photo in progress is finished first.
class ScanCamera extends ChangeNotifier {
  ScanCamera(this._gateway, this._facing);

  final CameraGateway _gateway;
  CameraFacing _facing;
  CameraSession? _session;
  CameraProblem? _problem;
  Future<void> _last = Future.value();
  bool _wanted = false;
  bool _busy = false;
  bool _disposed = false;
  bool _torch = false;
  bool _hasTorch = true;

  CameraSession? get session => _session;
  CameraProblem? get problem => _problem;
  bool get busy => _busy;
  bool get torchOn => _torch;

  /// False once the camera in use turned out to have none.
  bool get hasTorch => _hasTorch && _facing == CameraFacing.rear;
  bool get canSwitch => _session?.canSwitch ?? false;

  void resume() {
    _wanted = true;
    _sync();
  }

  void pause() {
    _wanted = false;
    _sync();
  }

  void switchFacing() {
    if (_busy) return;
    _facing = _facing.opposite;
    _sync();
  }

  Future<void> toggleTorch() async {
    final session = _session;
    if (session == null || _busy) return;
    final on = !_torch;
    final available = await session.setTorch(on);
    if (session != _session) return;
    _hasTorch = available;
    _torch = available && on;
    _notify();
  }

  /// Runs [work] with the open camera and keeps it open until it is done.
  Future<T> use<T>(Future<T> Function(CameraSession session) work) async {
    _busy = true;
    _notify();
    try {
      return await work(_session!);
    } finally {
      _busy = false;
      _sync();
      _notify();
    }
  }

  /// Opening and closing run one after the other; plugins fail otherwise.
  void _sync() {
    if (_busy) return;
    _last = _last.then((_) => _apply());
    unawaited(_last);
  }

  Future<void> _apply() async {
    if (_busy) return;
    final open = _session;
    final wanted = _wanted && !_disposed;
    if (open != null && (!wanted || open.facing != _facing)) {
      _session = null;
      _torch = false;
      _notify();
      await open.dispose();
    }
    if (!wanted || _session != null) return;
    try {
      final session = await _gateway.open(_facing);
      // Devices without the wanted camera open the one they have.
      _facing = session.facing;
      _session = session;
      _problem = null;
      _hasTorch = true;
      // The screen may have been left while the camera was starting.
      if (_disposed || !_wanted) {
        _session = null;
        await session.dispose();
      }
    } on CameraGatewayException catch (error) {
      _problem = error.problem;
    } on Exception {
      _problem = CameraProblem.failed;
    }
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _sync();
    super.dispose();
  }
}
