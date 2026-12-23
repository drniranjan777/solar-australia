import 'dart:io';
import 'dart:typed_data';

import 'package:camera/camera.dart' as plugin;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../logging/app_logger.dart';
import 'originals_vault.dart';

enum CameraFacing {
  front,
  rear;

  static CameraFacing parse(String? value) => value == 'front' ? front : rear;

  CameraFacing get opposite => this == front ? rear : front;
}

enum CameraProblem { permissionDenied, unavailable, failed }

class CameraGatewayException implements Exception {
  const CameraGatewayException(this.problem);

  final CameraProblem problem;

  @override
  String toString() => 'CameraGatewayException(${problem.name})';
}

/// A still straight from the sensor. [tempPath] is the camera plugin's
/// unencrypted file; call [discardTemp] as soon as the original is stored.
class CameraStill {
  const CameraStill({required this.bytes, required this.tempPath, required this.mimeType});

  final Uint8List bytes;
  final String? tempPath;
  final String mimeType;

  /// Never throws: the encrypted original may already be saved. A file that
  /// could not be removed is removed at the next start ([sweepCameraTemps]).
  void discardTemp() {
    final path = tempPath;
    if (path == null) return;
    try {
      secureDelete(File(path));
    } on FileSystemException catch (error) {
      _log.warning('Camera file could not be removed', error.runtimeType);
    }
  }

  static final AppLogger _log = AppLogger('camera');
}

/// The only source of evidence images: the in-app camera. There is no gallery
/// or file picker behind this interface, on purpose.
abstract interface class CameraGateway {
  Future<CameraSession> open(CameraFacing facing);
}

/// An open camera. Dispose it when the screen closes or the app is hidden.
abstract interface class CameraSession {
  CameraFacing get facing;

  /// The device also has a camera facing the other way.
  bool get canSwitch;

  /// Live preview, cropped to fill its box.
  Widget buildPreview();

  /// Returns false when this camera has no torch.
  Future<bool> setTorch(bool on);

  /// Full-resolution still.
  Future<CameraStill> takePicture();

  Future<void> dispose();
}

class PluginCameraGateway implements CameraGateway {
  const PluginCameraGateway();

  /// The camera itself saves the photo at this JPEG quality, in full resolution. The hash is taken from
  /// that file, so the original is compressed once and never changed afterwards.
  static const int jpegQuality = 80;

  @override
  Future<CameraSession> open(CameraFacing facing) async {
    try {
      final cameras = await plugin.availableCameras();
      if (cameras.isEmpty) throw const CameraGatewayException(CameraProblem.unavailable);
      final wanted =
          facing == CameraFacing.front ? plugin.CameraLensDirection.front : plugin.CameraLensDirection.back;
      final camera = cameras.where((c) => c.lensDirection == wanted).firstOrNull ?? cameras.first;
      final controller = plugin.CameraController(
        camera,
        plugin.ResolutionPreset.max,
        enableAudio: false,
        imageFormatGroup: plugin.ImageFormatGroup.jpeg,
      );
      try {
        await controller.initialize();
        await controller.setJpegImageQuality(jpegQuality).catchError((Object _) {});
        await controller.setFlashMode(plugin.FlashMode.off).catchError((Object _) {});
      } catch (_) {
        await controller.dispose();
        rethrow;
      }
      return _PluginCameraSession(
        controller,
        camera.lensDirection == plugin.CameraLensDirection.front ? CameraFacing.front : CameraFacing.rear,
        canSwitch: cameras.map((c) => c.lensDirection).toSet().length > 1,
      );
    } on plugin.CameraException catch (error) {
      throw CameraGatewayException(_problemOf(error));
    } on CameraGatewayException {
      rethrow;
    } catch (_) {
      throw const CameraGatewayException(CameraProblem.failed);
    }
  }

  static CameraProblem _problemOf(plugin.CameraException error) =>
      error.code.startsWith('CameraAccess') || error.code == 'cameraPermission'
          ? CameraProblem.permissionDenied
          : CameraProblem.failed;
}

class _PluginCameraSession implements CameraSession {
  _PluginCameraSession(this._controller, this.facing, {required this.canSwitch});

  final plugin.CameraController _controller;

  @override
  final CameraFacing facing;

  @override
  final bool canSwitch;

  @override
  Widget buildPreview() {
    final size = _controller.value.previewSize;
    return ClipRect(
      child: FittedBox(
        fit: BoxFit.cover,
        child: SizedBox(
          // The plugin reports the sensor size, which is landscape.
          width: size?.height ?? 1,
          height: size?.width ?? 1,
          child: plugin.CameraPreview(_controller),
        ),
      ),
    );
  }

  @override
  Future<bool> setTorch(bool on) async {
    try {
      await _controller.setFlashMode(on ? plugin.FlashMode.torch : plugin.FlashMode.off);
      return true;
    } on plugin.CameraException {
      return false;
    }
  }

  @override
  Future<CameraStill> takePicture() async {
    String? path;
    try {
      final file = await _controller.takePicture();
      path = file.path;
      return CameraStill(bytes: await file.readAsBytes(), tempPath: path, mimeType: 'image/jpeg');
    } catch (_) {
      // The plugin, or the file system when the phone is full.
      CameraStill(bytes: Uint8List(0), tempPath: path, mimeType: 'image/jpeg').discardTemp();
      throw const CameraGatewayException(CameraProblem.failed);
    }
  }

  @override
  Future<void> dispose() => _controller.dispose();
}

final cameraGatewayProvider = Provider<CameraGateway>((ref) => const PluginCameraGateway());

/// Deletes camera files left behind when the app was killed between the
/// shutter and the encrypted copy. Such a photo was never saved as evidence.
/// The camera plugins name them `CAP…jpg`.
Future<void> sweepCameraTemps(Iterable<Directory> directories) async {
  for (final directory in directories) {
    if (!directory.existsSync()) continue;
    for (final entry in directory.listSync()) {
      final name = entry.uri.pathSegments.where((s) => s.isNotEmpty).lastOrNull ?? '';
      if (entry is File && name.startsWith('CAP') && name.toLowerCase().endsWith('.jpg')) secureDelete(entry);
    }
  }
}
