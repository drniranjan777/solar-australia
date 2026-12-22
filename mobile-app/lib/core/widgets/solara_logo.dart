import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// The Solara sun mark from the prototype (`data-logo="solara-sun"`), drawn
/// from its 42×42 SVG so it stays sharp at any size.
class SolaraLogo extends StatelessWidget {
  const SolaraLogo({super.key, this.size = 33});

  final double size;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return ExcludeSemantics(
      child: CustomPaint(
        size: Size.square(size),
        painter: _SolaraSunPainter(background: tokens.yellow, ink: tokens.nav),
      ),
    );
  }
}

class _SolaraSunPainter extends CustomPainter {
  const _SolaraSunPainter({required this.background, required this.ink});

  final Color background;
  final Color ink;

  static const List<(Offset, Offset)> _rays = [
    (Offset(6, 25), Offset(36, 25)),
    (Offset(10, 30), Offset(32, 30)),
    (Offset(16, 35), Offset(26, 35)),
    (Offset(21, 6), Offset(21, 10)),
    (Offset(10, 11), Offset(13, 14)),
    (Offset(32, 11), Offset(29, 14)),
    (Offset(6, 19), Offset(9, 20)),
    (Offset(36, 19), Offset(33, 20)),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    final scale = size.shortestSide / 42;
    canvas.save();
    canvas.scale(scale);
    canvas.drawRRect(
      RRect.fromRectAndRadius(const Rect.fromLTWH(0, 0, 42, 42), const Radius.circular(12)),
      Paint()..color = background,
    );
    final stroke = Paint()
      ..color = ink
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.5
      ..strokeCap = StrokeCap.round;
    for (final (start, end) in _rays) {
      canvas.drawLine(start, end, stroke);
    }
    final sun = Path()
      ..moveTo(13, 24)
      ..arcToPoint(const Offset(29, 24), radius: const Radius.circular(8))
      ..close();
    canvas.drawPath(sun, Paint()..color = ink);
    canvas.drawPath(sun, stroke);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_SolaraSunPainter oldDelegate) =>
      oldDelegate.background != background || oldDelegate.ink != ink;
}

/// Logo mark and "Solara" word mark (`.mob .logo`: 22 px bold, 33 px mark).
class BrandLockup extends StatelessWidget {
  const BrandLockup({super.key, this.onDark = false});

  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return Semantics(
      label: 'Solara',
      header: true,
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const SolaraLogo(),
          const SizedBox(width: 9),
          Text(
            'Solara',
            style: TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w700,
              letterSpacing: -1,
              color: onDark ? Colors.white : tokens.ink,
            ),
          ),
        ],
      ),
    );
  }
}
