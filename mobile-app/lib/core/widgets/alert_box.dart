import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// Tinted message box (`.mob .alert`): icon, optional bold title, message and
/// an optional action. Errors set [liveRegion] so screen readers announce them.
class AlertBox extends StatelessWidget {
  const AlertBox({
    super.key,
    required this.tone,
    required this.icon,
    this.title,
    this.message,
    this.action,
    this.onTap,
    this.liveRegion = false,
  }) : assert(title != null || message != null);

  final Tone tone;
  final IconData icon;
  final String? title;
  final String? message;

  /// Widget below the text, e.g. a "Retry" button.
  final Widget? action;

  /// Makes the whole box a link (adds a chevron).
  final VoidCallback? onTap;
  final bool liveRegion;

  @override
  Widget build(BuildContext context) {
    final colours = SolaraTokens.of(context).tone(tone);
    final content = Padding(
      padding: const EdgeInsets.all(13),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(icon, size: 18, color: colours.foreground),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (title != null)
                  Padding(
                    padding: EdgeInsets.only(bottom: message == null ? 0 : 2),
                    child: Text(
                      title!,
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: colours.foreground, height: 1.4),
                    ),
                  ),
                if (message != null)
                  Text(message!, style: TextStyle(fontSize: 12.5, color: colours.foreground, height: 1.45)),
                if (action != null) ...[const SizedBox(height: 8), action!],
              ],
            ),
          ),
          if (onTap != null) ...[
            const SizedBox(width: 8),
            Icon(LucideIcons.chevronRight, size: 18, color: colours.foreground),
          ],
        ],
      ),
    );
    final box = Material(
      color: colours.background,
      borderRadius: BorderRadius.circular(11),
      clipBehavior: Clip.antiAlias,
      child: onTap == null
          ? content
          : InkWell(onTap: onTap, child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 48), child: content)),
    );
    return Semantics(
      container: true,
      liveRegion: liveRegion,
      button: onTap != null,
      child: box,
    );
  }
}
