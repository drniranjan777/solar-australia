import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/geodesic.dart';
import '../../../../core/field/models/job_package.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/widgets/widgets.dart';

/// Site pin, allowed radius and a measured position. Without a measurement no
/// position is drawn.
class PositionMap extends StatelessWidget {
  const PositionMap({
    super.key,
    required this.pin,
    required this.radiusM,
    required this.height,
    this.lat,
    this.lng,
    this.distanceM,
    this.accuracyM,
    this.subject = 'You are',
  });

  final SitePin? pin;
  final double? radiusM;
  final double height;
  final double? lat;
  final double? lng;
  final double? distanceM;
  final double? accuracyM;

  /// Start of the screen-reader text, e.g. `The photo was taken`.
  final String subject;

  @override
  Widget build(BuildContext context) {
    final pin = this.pin, lat = this.lat, lng = this.lng, distance = distanceM;
    final drawable = pin != null && lat != null && lng != null && distance != null;
    final radius = radiusM;
    final limit = radius == null ? '' : ' The site radius is ${FieldFormatters.distance(radius)}.';
    return MapPanel(
      height: height,
      radiusM: pin == null ? null : radius,
      distanceM: drawable ? distance : null,
      bearingDegrees: drawable ? bearingDegrees(pin.lat, pin.lng, lat, lng) : null,
      accuracyM: drawable ? accuracyM : null,
      semanticLabel: drawable
          ? '$subject ${FieldFormatters.distance(distance)} from the site pin.$limit'
          : 'Site diagram without a measured position.$limit',
    );
  }
}
