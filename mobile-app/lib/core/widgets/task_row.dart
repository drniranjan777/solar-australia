import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';
import 'panels.dart';

/// Checklist row (`.mob .tightrows .item`): status icon, bold label, count
/// pill. Place several in a `Panel(divided: true)`.
class TaskRow extends StatelessWidget {
  const TaskRow({
    super.key,
    required this.label,
    required this.tone,
    required this.icon,
    required this.stateLabel,
    this.pill,
    this.detail,
    this.onTap,
  });

  final String label;

  /// Colours the icon and pill; red rows also colour the label.
  final Tone tone;
  final IconData icon;

  /// State in words for screen readers, e.g. `Complete`.
  final String stateLabel;

  /// Text of the pill (`5 / 5`); [stateLabel] when null.
  final String? pill;

  /// Small line below the label, e.g. `Complete Start selfie first`.
  final String? detail;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final colour = switch (tone) {
      Tone.green => tokens.tone(Tone.green).foreground,
      Tone.neutral => tokens.muted,
      _ => tokens.tone(tone).foreground,
    };
    return Semantics(
      button: onTap != null,
      container: true,
      label: [label, stateLabel, if (pill != null && pill != stateLabel) pill!, ?detail].join(', '),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: ExcludeSemantics(
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(
                children: [
                  Icon(icon, size: 20, color: colour),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          label,
                          style: TextStyle(
                            fontSize: 13,
                            height: 1.4,
                            fontWeight: FontWeight.w700,
                            color: tone == Tone.neutral ? tokens.ink : colour,
                          ),
                        ),
                        if (detail != null)
                          Text(detail!, style: TextStyle(fontSize: 11.5, height: 1.4, color: tokens.muted)),
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 150),
                    child: Pill(label: pill ?? stateLabel, tone: tone),
                  ),
                  if (onTap != null) ...[
                    const SizedBox(width: 4),
                    Icon(LucideIcons.chevronRight, size: 16, color: tokens.muted),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
