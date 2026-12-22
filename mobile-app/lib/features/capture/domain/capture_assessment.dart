import 'package:flutter/foundation.dart';

import '../../../core/field/models/job_package.dart';
import '../../../core/network/json_reader.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/field_formatters.dart';
import 'location_copy.dart';

/// What the frozen metadata of a photo says about its location and time.
@immutable
class CaptureAssessment {
  const CaptureAssessment({required this.pill, required this.alerts});

  /// Null when the site limits are not known on this device.
  final StatusText? pill;
  final List<AlertText> alerts;
}

/// Judges [metadata] as it was at the shutter; nothing live is used. A photo
/// with findings can still be used: it is flagged, never refused.
CaptureAssessment assessCapture(
  Map<String, Object?> metadata, {
  required LocationPolicy? policy,
  required double? clockDriftToleranceS,
}) {
  final fix = metadata.optObject('fix');
  final accuracy = fix?.optDouble('accuracyM');
  final age = fix?.optDouble('fixAgeS');
  final distance = metadata.optDouble('distanceMDevice');
  final drift = metadata.optDouble('clockDriftS');
  final alerts = <AlertText>[];
  StatusText? pill;

  // The first finding names the pill; every finding is explained.
  void add(StatusText status, AlertText alert) {
    pill ??= status;
    alerts.add(alert);
  }

  if (fix == null) {
    add(
      const StatusText('No GPS fix', Tone.red, 'alert-circle'),
      const AlertText(Tone.red, 'alert-circle', 'No location at capture',
          'No location was available at capture. The photo will be flagged for review.'),
    );
  } else {
    if (fix.optBool('mock')) {
      add(
        const StatusText('Location anomaly', Tone.red, 'alert-circle'),
        const AlertText(Tone.red, 'alert-circle', 'Location anomaly',
            'The device reported a simulated location. The photo will be flagged for review.'),
      );
    }
    if (metadata.optString('locationPermission') == 'precise_off') {
      add(
        const StatusText('Approximate only', Tone.yellow, 'triangle-alert'),
        const AlertText(Tone.yellow, 'triangle-alert', 'Approximate location',
            'Precise location was off at capture. The photo will be flagged for review.'),
      );
    }
    if (policy != null && age != null && age > policy.maxFixAgeS) {
      add(
        const StatusText('Stale reading', Tone.yellow, 'clock-3'),
        AlertText(
          Tone.yellow,
          'clock-3',
          'Reading was out of date',
          'The GPS reading was ${FieldFormatters.fixAge(Duration(seconds: age.floor()))} old at capture. '
              'The photo will be flagged for review.',
        ),
      );
    }
    if (accuracy == null) {
      add(
        const StatusText('Accuracy unknown', Tone.yellow, 'triangle-alert'),
        const AlertText(Tone.yellow, 'triangle-alert', 'GPS accuracy was not known',
            'The device gave a position but not how accurate it is. The photo will be flagged for review.'),
      );
    }
    if (policy != null && accuracy != null && accuracy > policy.accuracyLimitM) {
      add(
        const StatusText('Low accuracy', Tone.yellow, 'triangle-alert'),
        AlertText(
          Tone.yellow,
          'triangle-alert',
          'GPS accuracy was low',
          'Accuracy was ${FieldFormatters.accuracy(accuracy)} '
              '(limit ±${FieldFormatters.number(policy.accuracyLimitM)} m). '
              'Retake after a better reading if you are still at this stage.',
        ),
      );
    }
    if (policy != null && distance != null && distance > policy.radiusM) {
      add(
        StatusText('Outside ${FieldFormatters.distance(policy.radiusM)}', Tone.red, 'alert-circle'),
        AlertText(
          Tone.red,
          'alert-circle',
          'Outside the site radius',
          'This photo was taken ${FieldFormatters.distance(distance)} from the site pin. '
              'It will be flagged for review.',
        ),
      );
    }
    if (distance == null) pill ??= const StatusText('No site pin', Tone.neutral, 'map-pin');
    if (policy != null) {
      pill ??= StatusText('Inside ${FieldFormatters.distance(policy.radiusM)}', Tone.green, 'circle-check');
    }
  }

  final check = clockDriftAlert(drift, clockDriftToleranceS, 'The capture time will be reviewed.');
  if (check != null) {
    // A wrong clock does not hide that the place was confirmed, but it must not read as "all good".
    if (alerts.isEmpty) pill = const StatusText('Check time', Tone.yellow, 'clock-3');
    alerts.add(check);
  }
  return CaptureAssessment(pill: pill, alerts: alerts);
}

/// Null while the drift is unknown or within [toleranceS] of the job package.
AlertText? clockDriftAlert(double? driftS, double? toleranceS, String consequence) {
  if (driftS == null || toleranceS == null || driftS.abs() <= toleranceS) return null;
  final amount = FieldFormatters.fixAge(Duration(seconds: driftS.abs().floor()));
  return AlertText(
    Tone.yellow,
    'clock-3',
    'Check the time',
    'Your device clock differs from server time by $amount. $consequence',
  );
}
