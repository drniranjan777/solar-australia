import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/capture/barcode_gateway.dart';
import '../../../core/capture/camera_gateway.dart';
import '../../../core/capture/capture_service.dart';
import '../../../core/capture/location_gateway.dart';
import '../../../core/capture/serial_rules.dart';
import '../../../core/field/field_providers.dart';

/// A label photo stored as a draft, with the codes read from that same photo.
@immutable
class ScannedFrame {
  const ScannedFrame({required this.captureId, required this.codes});

  final String captureId;
  final List<DecodedCode> codes;
}

/// Photographs a label and decodes the photo itself, so the serial and its
/// evidence always belong together.
class SerialScanner {
  const SerialScanner({required this._capture, required this._barcodes});

  /// Longest serial the field API stores. A longer code is not a serial, e.g.
  /// a web address in a QR code.
  static const int maxSerialLength = 128;

  final CaptureService _capture;
  final BarcodeGateway _barcodes;

  Future<ScannedFrame> scan({
    required CaptureTarget target,
    required CameraSession camera,
    required LocationSnapshot? location,
  }) async {
    var codes = const <DecodedCode>[];
    final record = await _capture.capture(
      target: target,
      camera: camera,
      location: location,
      onStill: (still) async {
        try {
          codes = await _barcodes.decode(still);
        } on Exception {
          // The photo is still evidence; it only could not be read.
          codes = const [];
        }
      },
    );
    return ScannedFrame(captureId: record.id, codes: usableCodes(codes));
  }

  /// Distinct codes that can be a serial, in reading order.
  static List<DecodedCode> usableCodes(Iterable<DecodedCode> codes) {
    final found = <String, DecodedCode>{};
    for (final code in codes) {
      final value = normaliseSerial(code.value);
      if (value.isEmpty || value.length > maxSerialLength) continue;
      found.putIfAbsent(value, () => code);
    }
    return found.values.toList();
  }
}

final serialScannerProvider = Provider<SerialScanner>(
  (ref) => SerialScanner(
    capture: ref.watch(captureServiceProvider),
    barcodes: ref.watch(barcodeGatewayProvider),
  ),
);
