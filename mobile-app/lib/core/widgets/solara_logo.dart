import 'package:material_ui/material_ui.dart';

/// The stacked Solara Bridge logo (client artwork, docs/brand/logo-mobile-original.webp).
/// [onTile] puts it on a white rounded tile, for dark surfaces.
class SolaraLogo extends StatelessWidget {
  const SolaraLogo({super.key, this.height = 64, this.onTile = false});

  final double height;
  final bool onTile;

  @override
  Widget build(BuildContext context) {
    final inset = onTile ? height * 0.1 : 0.0;
    final image = Image.asset(
      'assets/images/logo.png',
      height: height - inset * 2,
      fit: BoxFit.contain,
      filterQuality: FilterQuality.medium,
      excludeFromSemantics: true,
    );
    if (!onTile) return image;
    return Container(
      width: height,
      height: height,
      padding: EdgeInsets.all(inset),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(height * 0.22)),
      child: image,
    );
  }
}

/// Screen-header logo, announced as "Solara Bridge".
class BrandLockup extends StatelessWidget {
  const BrandLockup({super.key, this.onDark = false});

  final bool onDark;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Solara Bridge',
      header: true,
      excludeSemantics: true,
      child: SolaraLogo(onTile: onDark),
    );
  }
}
