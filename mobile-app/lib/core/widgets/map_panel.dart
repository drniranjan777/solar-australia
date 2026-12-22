import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

/// Schematic site plan for check-in (M06, M09): the site pin, the allowed
/// radius and the device, at their true relative distance and bearing.
///
/// It is a drawing, not a map: no tiles are loaded, so it works offline and no
/// coordinates leave the phone. The caption says so. The streets behind the
/// pin are decoration from the design and do not show the real surroundings.
class MapPanel extends StatelessWidget {
  const MapPanel({
    super.key,
    required this.semanticLabel,
    this.radiusM,
    this.distanceM,
    this.bearingDegrees,
    this.accuracyM,
    this.height = 202,
    this.overlay,
    this.caption = 'Diagram, not a street map',
  });

  /// What the drawing says, e.g. `18 metres from the site pin, limit 100 metres`.
  final String semanticLabel;

  /// Radius allowed by the job package; no circle is drawn when unknown.
  final double? radiusM;

  /// Distance and bearing from the pin to the device; null without a fix, and
  /// then no device is drawn.
  final double? distanceM;
  final double? bearingDegrees;
  final double? accuracyM;
  final double height;

  /// Pill in the lower left corner.
  final Widget? overlay;
  final String caption;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(11),
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: Stack(
          fit: StackFit.expand,
          children: [
            Semantics(
              image: true,
              label: semanticLabel,
              child: CustomPaint(
                painter: _MapPainter(
                  radiusM: radiusM,
                  distanceM: distanceM,
                  bearingDegrees: bearingDegrees,
                  accuracyM: accuracyM,
                ),
              ),
            ),
            Positioned(
              right: 8,
              top: 8,
              left: 8,
              child: Align(
                alignment: Alignment.topRight,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                  decoration: BoxDecoration(color: const Color(0xE6FFFFFF), borderRadius: BorderRadius.circular(7)),
                  child: Text(caption, style: const TextStyle(fontSize: 10.5, color: Color(0xFF3F4D66))),
                ),
              ),
            ),
            if (overlay != null)
              Positioned(
                left: 12,
                right: 12,
                bottom: 12,
                child: Align(alignment: Alignment.bottomLeft, child: overlay),
              ),
          ],
        ),
      ),
    );
  }
}

class _MapPainter extends CustomPainter {
  const _MapPainter({this.radiusM, this.distanceM, this.bearingDegrees, this.accuracyM});

  final double? radiusM;
  final double? distanceM;
  final double? bearingDegrees;
  final double? accuracyM;

  @override
  void paint(Canvas canvas, Size size) {
    _streets(canvas, size);
    final pin = Offset(size.width / 2, size.height * 0.5);
    final reach = math.min(size.width, size.height) * 0.42;
    // Both the radius and the device always fit the drawing.
    final span = math.max(radiusM ?? 0, distanceM ?? 0);
    final scale = span <= 0 ? 0.0 : reach / span;

    final radius = (radiusM ?? 0) * scale;
    if (radius > 0) {
      canvas.drawCircle(pin, radius, Paint()..color = const Color(0x172A5AA8));
      _dashedCircle(canvas, pin, radius);
    }
    _pin(canvas, pin);
    // The device is drawn last, so the pin never hides a worker who stands at it.
    final distance = distanceM;
    if (distance != null) {
      final angle = ((bearingDegrees ?? 135) - 90) * math.pi / 180;
      // Keeps the device visible beside the pin when both coincide.
      final device = pin + Offset(math.cos(angle), math.sin(angle)) * math.max(distance * scale, 13);
      _dashedLine(canvas, pin, device);
      final halo = ((accuracyM ?? 0) * scale).clamp(13.0, reach);
      canvas
        ..drawCircle(device, halo, Paint()..color = const Color(0x30355CFE))
        ..drawCircle(device, 8, Paint()..color = Colors.white)
        ..drawCircle(device, 5.5, Paint()..color = const Color(0xFF326AF1));
    }
  }

  void _streets(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    Rect at(double x, double y, double width, double height) =>
        Rect.fromLTWH(w * x, h * y, w * width, h * height);
    canvas.drawRect(Offset.zero & size, Paint()..color = const Color(0xFFEDF0F5));
    final lot = Paint()..color = const Color(0xFFDDE3EC);
    for (final r in [at(.04, .06, .26, .3), at(.38, .06, .27, .3), at(.04, .64, .26, .3), at(.73, .64, .23, .3)]) {
      canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(4)), lot);
    }
    canvas.drawRRect(
      RRect.fromRectAndRadius(at(.73, .06, .23, .3), const Radius.circular(6)),
      Paint()..color = const Color(0xFFB6E0C6),
    );
    final road = Paint()
      ..color = Colors.white
      ..strokeWidth = 9;
    canvas
      ..drawLine(Offset(w * .34, 0), Offset(w * .34, h), road)
      ..drawLine(Offset(w * .69, 0), Offset(w * .69, h), road)
      ..drawLine(
        Offset(0, h * .5),
        Offset(w, h * .5),
        Paint()
          ..color = const Color(0xFFF6D587)
          ..strokeWidth = 13,
      );
  }

  void _dashedCircle(Canvas canvas, Offset centre, double radius) {
    final paint = Paint()
      ..color = const Color(0xFF2A5AA8)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5;
    final rect = Rect.fromCircle(center: centre, radius: radius);
    for (var a = 0.0; a < 2 * math.pi; a += 9 / radius) {
      canvas.drawArc(rect, a, 5 / radius, false, paint);
    }
  }

  void _dashedLine(Canvas canvas, Offset from, Offset to) {
    final paint = Paint()
      ..color = const Color(0xFF01193D)
      ..strokeWidth = 1.5;
    final length = (to - from).distance;
    final unit = (to - from) / length;
    for (var d = 0.0; d < length; d += 5) {
      canvas.drawLine(from + unit * d, from + unit * math.min(d + 3, length), paint);
    }
  }

  void _pin(Canvas canvas, Offset tip) {
    final paint = Paint()..color = const Color(0xFF01193D);
    final head = tip - const Offset(0, 17);
    canvas
      ..drawPath(
        Path()
          ..moveTo(head.dx - 9.5, head.dy + 5)
          ..lineTo(tip.dx, tip.dy)
          ..lineTo(head.dx + 9.5, head.dy + 5)
          ..close(),
        paint,
      )
      ..drawCircle(head, 11, paint)
      ..drawCircle(head, 4, Paint()..color = const Color(0xFFFE9110));
  }

  @override
  bool shouldRepaint(_MapPainter old) =>
      old.radiusM != radiusM ||
      old.distanceM != distanceM ||
      old.bearingDegrees != bearingDegrees ||
      old.accuracyM != accuracyM;
}
