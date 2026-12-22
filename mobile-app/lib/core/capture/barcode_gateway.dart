import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mobile_scanner/mobile_scanner.dart' as plugin;

import 'camera_gateway.dart';

/// A code read from a still.
@immutable
class DecodedCode {
  const DecodedCode({required this.value, required this.symbology});

  final String value;

  /// Symbology of the field API, e.g. `code128`, `qr`.
  final String symbology;

  /// `decodeMethod` of a serial record.
  String get decodeMethod => symbology == 'qr' ? 'qr' : 'barcode';
}

/// Decodes codes from the still that is kept as evidence, so the saved serial
/// and the saved frame always belong together.
abstract interface class BarcodeGateway {
  /// Distinct codes in reading order; empty when none was found.
  Future<List<DecodedCode>> decode(CameraStill still);
}

/// On-device ML Kit (Android) and Vision (iOS) through mobile_scanner. The
/// plugin reads the temporary camera file, before it is deleted.
class PluginBarcodeGateway implements BarcodeGateway {
  const PluginBarcodeGateway();

  static const Map<plugin.BarcodeFormat, String> _symbologies = {
    plugin.BarcodeFormat.code128: 'code128',
    plugin.BarcodeFormat.code39: 'code39',
    plugin.BarcodeFormat.ean13: 'ean13',
    plugin.BarcodeFormat.dataMatrix: 'datamatrix',
    plugin.BarcodeFormat.qrCode: 'qr',
  };

  @override
  Future<List<DecodedCode>> decode(CameraStill still) async {
    final path = still.tempPath;
    if (path == null) return const [];
    final controller = plugin.MobileScannerController(autoStart: false);
    try {
      final capture = await controller.analyzeImage(path, formats: _symbologies.keys.toList());
      final found = <String, DecodedCode>{};
      for (final code in capture?.barcodes ?? const <plugin.Barcode>[]) {
        final value = code.rawValue?.trim();
        if (value == null || value.isEmpty) continue;
        found.putIfAbsent(value, () => DecodedCode(value: value, symbology: _symbologies[code.format] ?? 'other'));
      }
      return found.values.toList();
    } on plugin.MobileScannerBarcodeException {
      return const [];
    } finally {
      await controller.dispose();
    }
  }
}

final barcodeGatewayProvider = Provider<BarcodeGateway>((ref) => const PluginBarcodeGateway());
