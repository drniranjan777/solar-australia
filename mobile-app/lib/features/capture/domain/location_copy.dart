import 'package:flutter/foundation.dart';

import '../../../core/capture/location_policy.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/field_formatters.dart';

/// How long the screens wait for a first or new position (field-app-1 M09).
const Duration gpsTimeout = Duration(seconds: 30);

@immutable
class StatusText {
  const StatusText(this.label, this.tone, this.icon);

  final String label;
  final Tone tone;
  final String icon;
}

@immutable
class AlertText {
  const AlertText(this.tone, this.icon, this.title, this.message);

  final Tone tone;
  final String icon;
  final String title;
  final String message;
}

/// What the main button of the check-in screen does.
enum ArrivalStep { start, wait, retry, openSettings, unavailable }

@immutable
class ArrivalState {
  const ArrivalState({required this.pill, required this.alert, required this.step});

  final StatusText pill;
  final AlertText alert;
  final ArrivalStep step;
}

const AlertText _noPin = AlertText(
  Tone.red,
  'map-pin',
  'No confirmed site pin',
  'The office has not confirmed the site location, so the distance cannot be checked. Ask the office to confirm it.',
);

/// State matrix of M06. [evaluation] is null until the device answered.
ArrivalState arrivalState({
  required LocationEvaluation? evaluation,
  required bool hasPin,
  required bool searching,
  required bool reviewRequested,
}) {
  if (!hasPin) {
    return const ArrivalState(
      pill: StatusText('No site pin', Tone.red, 'alert-circle'),
      alert: _noPin,
      step: ArrivalStep.unavailable,
    );
  }
  final code = evaluation?.code;
  if (code == LocationCode.mockLocation) {
    return const ArrivalState(
      pill: StatusText('Location anomaly', Tone.red, 'alert-circle'),
      alert: AlertText(Tone.red, 'triangle-alert', 'Location anomaly',
          'Your device reports a simulated location. Turn off apps that change location.'),
      step: ArrivalStep.unavailable,
    );
  }
  if (code != null && code != LocationCode.ok && reviewRequested) {
    return const ArrivalState(
      pill: StatusText('Site review requested', Tone.yellow, 'shield-alert'),
      alert: AlertText(Tone.yellow, 'shield-alert', 'Site review requested',
          'Capture is allowed. Each photo is flagged for review until the office confirms the site pin.'),
      step: ArrivalStep.start,
    );
  }
  if (code == null || (code == LocationCode.noFix && searching)) {
    return const ArrivalState(
      pill: StatusText('Locating…', Tone.blue, 'loader'),
      alert: AlertText(Tone.blue, 'loader', 'Finding your location', 'Stay outdoors with a clear view of the sky.'),
      step: ArrivalStep.wait,
    );
  }
  final alert = locationAlert(evaluation!);
  return switch (code) {
    LocationCode.ok => ArrivalState(
        pill: const StatusText('In range', Tone.green, 'circle-check'),
        // Numbers, not "the blue dot": close to the site the pin covers the dot.
        alert: AlertText(Tone.green, 'circle-check', 'Within site radius',
            'You are ${FieldFormatters.distance(evaluation.distanceM!)} from the confirmed pin. The blue dot is your location.'),
        step: ArrivalStep.start,
      ),
    LocationCode.lowAccuracy => ArrivalState(
        pill: const StatusText('Low accuracy', Tone.yellow, 'triangle-alert'),
        alert: AlertText(alert.tone, alert.icon, alert.title, '${alert.message} Wait for a better reading.'),
        step: ArrivalStep.wait,
      ),
    LocationCode.accuracyUnknown => ArrivalState(
        pill: const StatusText('Accuracy unknown', Tone.yellow, 'triangle-alert'),
        alert: AlertText(alert.tone, alert.icon, alert.title, '${alert.message} Wait for a better reading.'),
        step: ArrivalStep.wait,
      ),
    LocationCode.staleFix => ArrivalState(
        pill: const StatusText('Stale reading', Tone.yellow, 'clock-3'),
        alert: alert,
        step: ArrivalStep.retry,
      ),
    LocationCode.outOfRadius => ArrivalState(
        pill: const StatusText('Out of range', Tone.red, 'alert-circle'),
        alert: alert,
        step: ArrivalStep.retry,
      ),
    LocationCode.permissionDenied => ArrivalState(
        pill: const StatusText('Location off', Tone.red, 'alert-circle'),
        alert: AlertText(alert.tone, alert.icon, alert.title, 'Precise location is required for check-in.'),
        step: ArrivalStep.openSettings,
      ),
    LocationCode.preciseOff => ArrivalState(
        pill: const StatusText('Approximate only', Tone.yellow, 'triangle-alert'),
        alert: AlertText(alert.tone, alert.icon, alert.title, 'Precise location is required for check-in.'),
        step: ArrivalStep.openSettings,
      ),
    _ => ArrivalState(
        pill: const StatusText('No GPS', Tone.red, 'alert-circle'),
        alert: alert,
        step: ArrivalStep.retry,
      ),
  };
}

/// Title and explanation of each reason code on M09.
AlertText locationAlert(LocationEvaluation e) {
  final policy = e.policy;
  return switch (e.code) {
    LocationCode.permissionDenied => const AlertText(Tone.red, 'triangle-alert', 'Location is turned off',
        'Allow precise location for Solara in Settings, and check that location is on for this device.'),
    LocationCode.preciseOff => const AlertText(
        Tone.red, 'triangle-alert', 'Precise location is off', "Approximate location can't confirm the site."),
    LocationCode.noFix =>
      const AlertText(Tone.red, 'triangle-alert', 'No GPS reading', 'Move outdoors and wait for a reading.'),
    LocationCode.mockLocation => const AlertText(
        Tone.red, 'triangle-alert', "Location can't be trusted", 'Turn off apps that simulate location.'),
    LocationCode.staleFix => AlertText(Tone.yellow, 'clock-3', 'Reading is out of date',
        'The last reading is ${FieldFormatters.fixAge(e.fixAge ?? Duration.zero)} old.'),
    LocationCode.lowAccuracy => AlertText(
        Tone.yellow,
        'triangle-alert',
        'GPS accuracy is too low',
        'Reported accuracy is ${FieldFormatters.accuracy(e.accuracyM!)}. '
            'The limit is ±${FieldFormatters.number(policy.accuracyLimitM)} m.',
      ),
    LocationCode.accuracyUnknown => AlertText(
        Tone.yellow,
        'triangle-alert',
        'GPS accuracy is not known',
        'Your device gave a position but not how accurate it is. '
            'The limit is ±${FieldFormatters.number(policy.accuracyLimitM)} m.',
      ),
    LocationCode.noSitePin => _noPin,
    LocationCode.outOfRadius => AlertText(
        Tone.red,
        'triangle-alert',
        'Location needs attention',
        'You are ${FieldFormatters.distance(e.distanceM!)} from the confirmed pin. '
            'The site radius is ${FieldFormatters.distance(policy.radiusM)}.',
      ),
    LocationCode.ok => const AlertText(
        Tone.green, 'circle-check', 'Within site radius', 'The reading now meets the site limits.'),
  };
}

/// GPS pill of the camera screens.
StatusText gpsPill(LocationEvaluation? e) => switch (e?.code) {
      null ||
      LocationCode.noFix ||
      LocationCode.permissionDenied =>
        const StatusText('No GPS', Tone.red, 'alert-circle'),
      LocationCode.preciseOff => const StatusText('Approximate only', Tone.yellow, 'triangle-alert'),
      LocationCode.mockLocation => const StatusText('Location anomaly', Tone.red, 'alert-circle'),
      LocationCode.staleFix => const StatusText('GPS stale', Tone.yellow, 'clock-3'),
      LocationCode.lowAccuracy =>
        StatusText('GPS ${FieldFormatters.accuracy(e!.accuracyM!)}', Tone.yellow, 'triangle-alert'),
      LocationCode.accuracyUnknown => const StatusText('GPS accuracy unknown', Tone.yellow, 'triangle-alert'),
      LocationCode.noSitePin ||
      LocationCode.outOfRadius ||
      LocationCode.ok =>
        StatusText('GPS ${FieldFormatters.accuracy(e!.accuracyM!)}', Tone.green, 'map-pin'),
    };
