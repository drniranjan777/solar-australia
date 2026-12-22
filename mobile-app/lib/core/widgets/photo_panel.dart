import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// Rounded photo (`.photo`): image cropped to cover the panel, with an
/// optional overlay (usually a [Pill]) in the bottom-left corner.
class PhotoPanel extends StatelessWidget {
  const PhotoPanel({
    super.key,
    required this.image,
    this.height = 202,
    this.semanticLabel,
    this.overlay,
    this.alignment = Alignment.center,
  });

  final ImageProvider image;
  final double height;

  /// Null marks the image as decorative.
  final String? semanticLabel;
  final Widget? overlay;
  final Alignment alignment;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(11),
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: ColoredBox(
          color: tokens.photoPlaceholder,
          child: Stack(
            fit: StackFit.expand,
            children: [
              Image(
                image: image,
                fit: BoxFit.cover,
                alignment: alignment,
                semanticLabel: semanticLabel,
                excludeFromSemantics: semanticLabel == null,
                gaplessPlayback: true,
                errorBuilder: (context, error, stackTrace) => const SizedBox.shrink(),
              ),
              if (overlay != null) Positioned(left: 12, bottom: 12, child: overlay!),
            ],
          ),
        ),
      ),
    );
  }
}
