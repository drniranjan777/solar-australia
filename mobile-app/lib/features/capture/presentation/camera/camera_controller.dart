import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../../../core/capture/camera_gateway.dart';

/// Keeps one camera session open while the capture screen needs it, and none
/// while the app or the screen is hidden. A running capture is never cut off.
class EvidenceCameraController extends ChangeNotifier {
  EvidenceCameraController(this._gateway, this._facing);

  final CameraGateway _gateway;
  CameraFacing _facing;
  CameraSession? _session;
  CameraProblem? _problem;
  bool _torch = false;
  bool _enabled = false;
  bool _hidden = false;
  bool _held = false;
  bool _opening = false;
  bool _disposed = false;

  CameraSession? get session => _session;
  CameraProblem? get problem => _problem;
  bool get torch => _torch;

  bool get _wanted => _enabled && !_hidden && !_disposed;

  /// Whether the slot may be photographed. Safe to call from `build`.
  void enable(bool value) {
    if (_enabled == value) return;
    _enabled = value;
    scheduleMicrotask(_sync);
  }

  void hide() {
    _hidden = true;
    _sync();
  }

  /// Also retries after a problem, e.g. back from the settings.
  void show() {
    _hidden = false;
    _problem = null;
    _sync();
  }

  void reopen() {
    _problem = null;
    _sync();
  }

  /// Keeps the session until [release], whatever happens to the screen.
  void hold() => _held = true;

  void release() {
    _held = false;
    _sync();
  }

  Future<void> switchFacing() async {
    if (_held || _session == null) return;
    _facing = _session!.facing.opposite;
    await _close();
    _sync();
  }

  /// False when the open camera has no torch.
  Future<bool> toggleTorch() async {
    final session = _session;
    if (session == null) return true;
    final on = !_torch;
    final done = await session.setTorch(on);
    if (identical(session, _session)) {
      _torch = done && on;
      _notify();
    }
    return done;
  }

  void _sync() {
    if (_held) return;
    if (!_wanted) {
      if (_session != null) unawaited(_close());
    } else if (_session == null && !_opening && _problem == null) {
      unawaited(_open());
    }
  }

  Future<void> _open() async {
    _opening = true;
    _notify();
    CameraSession? opened;
    try {
      opened = await _gateway.open(_facing);
    } on CameraGatewayException catch (error) {
      _problem = error.problem;
    }
    _opening = false;
    if (opened != null && !_wanted) {
      await opened.dispose();
      // Wanted again while it was closing.
      _sync();
      return;
    }
    _session = opened;
    _notify();
  }

  Future<void> _close() async {
    final session = _session;
    _session = null;
    _torch = false;
    _notify();
    await session?.dispose();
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
