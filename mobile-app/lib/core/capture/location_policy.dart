import 'package:flutter/foundation.dart';

import '../field/models/job_package.dart';
import 'geodesic.dart';
import 'location_gateway.dart';

/// Result of checking a position against the site policy (field-app-1 §0.9).
/// Poor accuracy and out of radius stay different outcomes with different UI.
enum LocationCode {
  permissionDenied('PERMISSION_DENIED'),
  preciseOff('PRECISE_OFF'),
  noFix('NO_FIX'),
  mockLocation('MOCK_LOCATION'),
  staleFix('STALE_FIX'),
  lowAccuracy('LOW_ACCURACY'),

  /// The device gave a position but not how accurate it is.
  accuracyUnknown('ACCURACY_UNKNOWN'),

  /// The job has no confirmed pin: the distance cannot be judged.
  noSitePin('NO_SITE_PIN'),
  outOfRadius('OUT_OF_RADIUS'),
  ok('OK');

  const LocationCode(this.wire);

  final String wire;
}

@immutable
class LocationEvaluation {
  const LocationEvaluation({
    required this.code,
    required this.policy,
    this.reading,
    this.distanceM,
    this.fixAge,
  });

  final LocationCode code;
  final LocationPolicy policy;

  /// Exactly what the device reported; null when there was no fix.
  final LocationReading? reading;

  /// Unrounded geodesic distance to the site pin; null without a fix or pin.
  final double? distanceM;
  final Duration? fixAge;

  bool get isOk => code == LocationCode.ok;

  double? get accuracyM => reading?.accuracyM;

  bool? get withinRadius => distanceM == null ? null : distanceM! <= policy.radiusM;

  /// Null without a reading. An unknown accuracy is not acceptable.
  bool? get accuracyOk =>
      reading == null ? null : accuracyM != null && accuracyM! <= policy.accuracyLimitM;
}

/// Applies the reason codes in their fixed order. A missing measurement stays
/// missing; the site pin is never used in its place.
LocationEvaluation evaluateLocation({
  required LocationSnapshot location,
  required SitePin? pin,
  required LocationPolicy policy,
  required DateTime now,
}) {
  final reading = location.reading;
  final age = reading == null ? null : _age(now, reading.fixAt);
  final distance = reading == null || pin == null ? null : geodesicMetres(pin.lat, pin.lng, reading.lat, reading.lng);

  LocationCode code() {
    if (location.access == LocationAccess.denied || location.access == LocationAccess.serviceOff) {
      return LocationCode.permissionDenied;
    }
    if (location.access == LocationAccess.preciseOff) return LocationCode.preciseOff;
    if (reading == null) return LocationCode.noFix;
    if (reading.mock) return LocationCode.mockLocation;
    if (age!.inMilliseconds > policy.maxFixAgeS * 1000) return LocationCode.staleFix;
    final accuracy = reading.accuracyM;
    if (accuracy == null) return LocationCode.accuracyUnknown;
    if (accuracy > policy.accuracyLimitM) return LocationCode.lowAccuracy;
    if (distance == null) return LocationCode.noSitePin;
    if (distance > policy.radiusM) return LocationCode.outOfRadius;
    return LocationCode.ok;
  }

  return LocationEvaluation(code: code(), policy: policy, reading: reading, distanceM: distance, fixAge: age);
}

Duration _age(DateTime now, DateTime fixAt) {
  final age = now.difference(fixAt);
  return age.isNegative ? Duration.zero : age;
}
