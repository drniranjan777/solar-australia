import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';
import 'solara_logo.dart';

/// Screen header (`.mob .phoneTop`): back button, centred bold title and an
/// optional trailing action. Icon buttons keep a 48 px touch target.
class AppHeader extends StatelessWidget {
  const AppHeader({super.key, required this.title, this.onBack, this.backTooltip = 'Back', this.trailing});

  final String title;
  final VoidCallback? onBack;
  final String backTooltip;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 4, 6, 8),
      child: Row(
        children: [
          SizedBox.square(
            dimension: 48,
            child: onBack == null
                ? null
                : IconButton(
                    tooltip: backTooltip,
                    onPressed: onBack,
                    icon: const Icon(LucideIcons.arrowLeft, size: 21),
                  ),
          ),
          Expanded(
            child: Semantics(
              header: true,
              child: Text(
                title,
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.titleSmall,
              ),
            ),
          ),
          SizedBox.square(dimension: 48, child: trailing),
        ],
      ),
    );
  }
}

/// Brand header of M01 (`.phoneTop` with logo): lock-up on the left and an
/// optional widget on the right, which moves to a second line at a large text
/// size.
class BrandHeader extends StatelessWidget {
  const BrandHeader({super.key, this.trailing});

  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 10, 18, 14),
      child: SizedBox(
        width: double.infinity,
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 6,
          children: [const BrandLockup(), ?trailing],
        ),
      ),
    );
  }
}

/// Navy hero (`.mob .hero`) with eyebrow, large title and summary. Content
/// placed in [lift] overlaps the hero's lower edge by 32 px like `.hero + .lift`.
class DarkHero extends StatelessWidget {
  const DarkHero({
    super.key,
    required this.eyebrow,
    required this.title,
    this.summary,
    this.lift,
  });

  final String eyebrow;
  final String title;
  final String? summary;
  final Widget? lift;

  static const double _overlap = 32;
  static const double _bottomPadding = 30;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final textBlock = Padding(
      padding: const EdgeInsets.fromLTRB(18, 2, 18, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(eyebrow, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: 0.4, color: tokens.heroMuted)),
          const SizedBox(height: 4),
          Semantics(
            header: true,
            child: Text(
              title,
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: Colors.white),
            ),
          ),
          if (summary != null) ...[
            const SizedBox(height: 4),
            Text(summary!, style: TextStyle(fontSize: 14, color: tokens.heroMuted, height: 1.48)),
          ],
        ],
      ),
    );
    final bottomShape = BoxDecoration(
      color: tokens.nav,
      borderRadius: const BorderRadius.vertical(bottom: Radius.circular(24)),
    );
    if (lift == null) {
      return DecoratedBox(
        decoration: bottomShape,
        child: Padding(padding: const EdgeInsets.only(bottom: _bottomPadding), child: textBlock),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ColoredBox(color: tokens.nav, child: textBlock),
        Stack(
          children: [
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              height: _bottomPadding + _overlap,
              child: DecoratedBox(decoration: bottomShape),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, _bottomPadding, 18, 0),
              child: lift,
            ),
          ],
        ),
      ],
    );
  }
}
