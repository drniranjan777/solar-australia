import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/geodesic.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';

/// Serial in large figures with its state next to it.
class SerialHeading extends StatelessWidget {
  const SerialHeading({super.key, required this.value, required this.pill});

  final String value;
  final Widget pill;

  @override
  Widget build(BuildContext context) => Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 12,
        runSpacing: 6,
        children: [SerialText(value), pill],
      );
}

/// Pill of a recorded serial; `flagged` is what the office returned.
Pill serialPill(SlotStatus status) => Pill(
      label: status == SlotStatus.flagged ? 'Returned' : status.label,
      tone: status.tone,
      icon: lucideIcon(status.icon),
    );

/// Where the photo was taken, as frozen at the shutter.
class CaptureMap extends StatelessWidget {
  const CaptureMap({super.key, required this.view, required this.task, required this.capture});

  final JobView view;
  final TaskView task;
  final CaptureRecord capture;

  @override
  Widget build(BuildContext context) {
    final pin = view.job.site?.pin;
    final lat = capture.lat, lng = capture.lng;
    final distance = capture.distanceM;
    return MapPanel(
      height: 132,
      semanticLabel: distance == null
          ? 'No distance to the site was recorded for this photo'
          : 'Photo taken ${FieldFormatters.fromSite(distance)}',
      radiusM: task.task.locationPolicy.radiusM,
      distanceM: distance,
      bearingDegrees: pin == null || lat == null || lng == null ? null : bearingDegrees(pin.lat, pin.lng, lat, lng),
      accuracyM: capture.accuracyM,
    );
  }
}

/// Job, distance, time and coordinates of a capture. Missing GPS is stated,
/// never replaced.
List<Widget> captureRows(JobView view, CaptureRecord capture) {
  final lat = capture.lat, lng = capture.lng;
  return [
    KeyValueRow(label: 'Job', value: view.job.jobNumber),
    KeyValueRow(label: 'Distance', value: distanceText(capture.distanceM, capture.accuracyM, hasFix: lat != null)),
    KeyValueRow(
      label: 'Captured',
      value: SiteTime(view.job.site?.timezone).timeWithZone(capture.row.capturedAt),
    ),
    KeyValueRow(
      label: 'GPS',
      value: lat == null || lng == null ? 'Not recorded' : FieldFormatters.coordinates(lat, lng),
    ),
  ];
}

/// `18 m`. [hasFix] tells a missing position from a missing site pin.
String siteDistance(double? distanceM, {required bool hasFix}) =>
    distanceM == null ? (hasFix ? 'No site pin' : 'No GPS') : FieldFormatters.distance(distanceM);

/// `±6 m`. A phone can report a position without its accuracy.
String gpsAccuracy(double? accuracyM, {required bool hasFix}) =>
    accuracyM == null ? (hasFix ? 'Not known' : 'No GPS') : FieldFormatters.accuracy(accuracyM);

/// `18 m • ±6 m`
String distanceText(double? distanceM, double? accuracyM, {required bool hasFix}) => [
      siteDistance(distanceM, hasFix: hasFix),
      if (accuracyM != null) FieldFormatters.accuracy(accuracyM) else if (hasFix) 'Accuracy not known',
    ].join(' • ');
