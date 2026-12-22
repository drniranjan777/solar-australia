import 'package:flutter/foundation.dart';

import '../../network/json_reader.dart';

/// `GET /field/assets/{id}`: a registered original, for view mode.
@immutable
class ServerAsset {
  const ServerAsset({
    required this.assetId,
    required this.reference,
    required this.kind,
    required this.caption,
    required this.status,
    required this.locationStatus,
    required this.capturedAtLocal,
    required this.serverReceivedAtLocal,
    required this.sha256,
    required this.flags,
    required this.timezone,
    this.slotLabel,
    this.restrictedReason,
    this.distanceM,
    this.withinRadius,
    this.accuracyM,
    this.serial,
    this.previewUrl,
  });

  factory ServerAsset.fromJson(Map<String, Object?> json) => ServerAsset(
        assetId: json.requireString('assetId'),
        reference: json.optString('reference') ?? '',
        kind: json.optString('kind') ?? '',
        caption: json.optString('caption') ?? '',
        status: json.optString('status') ?? '',
        locationStatus: json.optString('locationStatus') ?? '',
        capturedAtLocal: json.optString('capturedAtLocal') ?? '',
        serverReceivedAtLocal: json.optString('serverReceivedAtLocal') ?? '',
        sha256: json.optString('sha256') ?? '',
        flags: json.stringList('flags'),
        timezone: json.optString('timezone') ?? '',
        slotLabel: json.optString('slotLabel'),
        restrictedReason: json.optString('restrictedReason'),
        distanceM: json.optDouble('distanceM'),
        withinRadius: json['withinRadius'] as bool?,
        accuracyM: json.optDouble('accuracyM'),
        serial: json.optString('serial'),
        previewUrl: json.optString('previewUrl'),
      );

  final String assetId;
  final String reference;
  final String kind;
  final String caption;
  final String status;
  final String locationStatus;
  final String capturedAtLocal;
  final String serverReceivedAtLocal;
  final String sha256;
  final List<String> flags;
  final String timezone;
  final String? slotLabel;
  final String? restrictedReason;
  final double? distanceM;
  final bool? withinRadius;
  final double? accuracyM;
  final String? serial;

  /// Short-lived signed URL of the preview image.
  final String? previewUrl;
}
