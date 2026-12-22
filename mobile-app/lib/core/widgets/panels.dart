import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// White card with a 1 px border and 16 px radius (`.mob .panel`).
/// [dark] renders the navy variant used for status panels.
class Panel extends StatelessWidget {
  const Panel({
    super.key,
    required this.children,
    this.title,
    this.trailing,
    this.dark = false,
    this.divided = false,
    this.padding = const EdgeInsets.all(16),
    this.spacing = 0,
  });

  final List<Widget> children;

  /// Optional `h2` heading.
  final String? title;

  /// Widget shown at the end of the heading row, usually a [Pill].
  final Widget? trailing;
  final bool dark;

  /// Inserts dividers between [children] (item and key/value lists).
  final bool divided;
  final EdgeInsetsGeometry padding;
  final double spacing;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final body = <Widget>[];
    for (var i = 0; i < children.length; i++) {
      if (i > 0) {
        if (divided) {
          body.add(Divider(height: 1, thickness: 1, color: dark ? Colors.white.withValues(alpha: 0.15) : tokens.border));
        } else if (spacing > 0) {
          body.add(SizedBox(height: spacing));
        }
      }
      body.add(children[i]);
    }
    return DecoratedBox(
      decoration: BoxDecoration(
        color: dark ? tokens.nav : tokens.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: dark ? tokens.nav : tokens.border),
      ),
      child: Padding(
        padding: padding,
        child: DefaultTextStyle.merge(
          style: TextStyle(color: dark ? Colors.white : tokens.ink),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (title != null || trailing != null) ...[
                Row(
                  children: [
                    if (title != null)
                      Expanded(
                        child: Semantics(
                          header: true,
                          child: Text(
                            title!,
                            style: Theme.of(context).textTheme.titleMedium?.copyWith(
                                  color: dark ? Colors.white : tokens.ink,
                                ),
                          ),
                        ),
                      )
                    else
                      const Spacer(),
                    ?trailing,
                  ],
                ),
                const SizedBox(height: 12),
              ],
              ...body,
            ],
          ),
        ),
      ),
    );
  }
}

/// Rounded-square status icon (`.mob .mark`: 35 px, radius 11, 18 px icon).
class Mark extends StatelessWidget {
  const Mark({super.key, required this.icon, this.tone, this.size = 35});

  final IconData icon;

  /// Status colour; the pale brand tile when null.
  final Tone? tone;
  final double size;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final tone = this.tone;
    final colours = tone == null ? ToneColors(tokens.soft, tokens.brand) : tokens.tone(tone);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: colours.background, borderRadius: BorderRadius.circular(11)),
        alignment: Alignment.center,
        child: Icon(icon, size: size * 18 / 35, color: colours.foreground),
      ),
    );
  }
}

/// Status pill with icon and text (`.mob .pill`). The icon is decorative; the
/// text carries the meaning, so status never relies on colour alone.
class Pill extends StatelessWidget {
  const Pill({super.key, required this.label, required this.tone, this.icon, this.elevated = false});

  final String label;
  final Tone tone;
  final IconData? icon;

  /// Adds the white-on-photo shadow style used over images.
  final bool elevated;

  @override
  Widget build(BuildContext context) {
    final colours = SolaraTokens.of(context).tone(tone);
    return Semantics(
      label: label,
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
        decoration: BoxDecoration(
          color: colours.background,
          borderRadius: BorderRadius.circular(20),
          boxShadow: elevated ? const [BoxShadow(color: Color(0x33223344), blurRadius: 8, offset: Offset(0, 2))] : null,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 13, color: colours.foreground),
              const SizedBox(width: 5),
            ],
            Flexible(
              child: Text(
                label,
                // A second line at large text, so the state stays readable.
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 11, height: 1.5, fontWeight: FontWeight.w700, color: colours.foreground),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Tappable list row: mark, title, small text and a trailing pill or chevron
/// (`.mob .item`). Rows are at least 48 px tall.
class ListItemRow extends StatelessWidget {
  const ListItemRow({
    super.key,
    required this.title,
    this.subtitle,
    this.leading,
    this.trailing,
    this.onTap,
    this.showChevron,
    this.semanticLabel,
  });

  final String title;
  final String? subtitle;
  final Widget? leading;
  final Widget? trailing;
  final VoidCallback? onTap;

  /// Defaults to true when the row is tappable and has no [trailing] widget.
  final bool? showChevron;

  /// Full screen-reader label; replaces the row's texts when given.
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final chevron = showChevron ?? (onTap != null && trailing == null);
    final row = ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 48),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(
          children: [
            if (leading != null) ...[leading!, const SizedBox(width: 9)],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(title, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: tokens.ink, height: 1.4)),
                  if (subtitle != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 1),
                      child: Text(subtitle!, style: TextStyle(fontSize: 11.5, color: tokens.muted, height: 1.4)),
                    ),
                ],
              ),
            ),
            if (trailing != null) ...[const SizedBox(width: 6), trailing!],
            if (chevron) ...[
              const SizedBox(width: 6),
              Icon(LucideIcons.chevronRight, size: 18, color: tokens.muted),
            ],
          ],
        ),
      ),
    );
    // A custom [semanticLabel] replaces the visible texts for screen readers.
    final content = semanticLabel == null ? MergeSemantics(child: row) : ExcludeSemantics(child: row);
    if (onTap == null) {
      return semanticLabel == null ? content : Semantics(container: true, label: semanticLabel, child: content);
    }
    return Semantics(
      button: true,
      label: semanticLabel,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: content,
      ),
    );
  }
}

/// Label/value row (`.mob .key`): muted label, bold value aligned right.
class KeyValueRow extends StatelessWidget {
  const KeyValueRow({super.key, required this.label, required this.value, this.dark = false});

  final String label;
  final String value;
  final bool dark;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return MergeSemantics(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 9),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: TextStyle(fontSize: 13, color: dark ? const Color(0xFFC3CCDB) : tokens.muted)),
            const SizedBox(width: 15),
            Expanded(
              child: Text(
                value,
                textAlign: TextAlign.right,
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: dark ? Colors.white : tokens.ink),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Section heading row with an optional trailing action (`.between > h2`).
class SectionHeader extends StatelessWidget {
  const SectionHeader({super.key, required this.title, this.trailing});

  final String title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: Semantics(
            header: true,
            child: Text(title, style: Theme.of(context).textTheme.titleMedium),
          ),
        ),
        ?trailing,
      ],
    );
  }
}

/// Initials avatar (`.mob .avatar`: 35 px circle).
class UserAvatar extends StatelessWidget {
  const UserAvatar({super.key, required this.initials, this.size = 35});

  final String initials;
  final double size;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: tokens.avatarBackground, shape: BoxShape.circle),
        child: Text(
          initials,
          style: TextStyle(fontSize: size * 13 / 35, fontWeight: FontWeight.w700, color: tokens.brand),
        ),
      ),
    );
  }
}

/// 8 px progress bar (`.progress`).
class ProgressBar extends StatelessWidget {
  const ProgressBar({super.key, required this.value, this.dark = false, this.semanticLabel});

  /// 0.0 – 1.0
  final double value;
  final bool dark;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final clamped = value.clamp(0.0, 1.0);
    return Semantics(
      label: semanticLabel,
      value: '${(clamped * 100).round()}%',
      child: ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: SizedBox(
          height: 8,
          child: Stack(
            fit: StackFit.expand,
            children: [
              ColoredBox(color: dark ? tokens.darkProgressTrack : tokens.progressTrack),
              FractionallySizedBox(
                alignment: Alignment.centerLeft,
                widthFactor: clamped,
                child: ColoredBox(color: dark ? tokens.action : tokens.progressFill),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Teal uppercase eyebrow (`.eyebrow`).
class Eyebrow extends StatelessWidget {
  const Eyebrow(this.text, {super.key, this.onDark = false});

  final String text;
  final bool onDark;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return Text(
      text.toUpperCase(),
      style: TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.w700,
        letterSpacing: 1.35,
        color: onDark ? tokens.darkEyebrow : tokens.brand,
      ),
    );
  }
}
