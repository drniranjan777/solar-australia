import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';
import 'panels.dart';

/// Serial number in large tabular figures (`.serial`). Not selectable, so a
/// serial does not end up on the clipboard by accident.
class SerialText extends StatelessWidget {
  const SerialText(this.value, {super.key, this.size = 21, this.color});

  final String value;
  final double size;
  final Color? color;

  @override
  Widget build(BuildContext context) => Text(
        value,
        semanticsLabel: 'Serial ${value.split('').join(' ')}',
        style: TextStyle(
          fontSize: size,
          height: 1.3,
          fontWeight: FontWeight.w700,
          letterSpacing: size * 1.2 / 21,
          fontFeatures: const [FontFeature.tabularFigures()],
          color: color ?? SolaraTokens.of(context).ink,
        ),
      );
}

/// One numbered slot of an equipment line (`.slot`): label, value or
/// placeholder, status pill.
class EvidenceSlotRow extends StatelessWidget {
  const EvidenceSlotRow({
    super.key,
    required this.label,
    required this.tone,
    required this.icon,
    required this.statusLabel,
    this.value,
    this.placeholder = 'Not captured',
    this.onTap,
  });

  /// `Module 1`
  final String label;

  /// Serial or capture time.
  final String? value;
  final String placeholder;
  final Tone tone;
  final IconData icon;
  final String statusLabel;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return Semantics(
      button: onTap != null,
      container: true,
      label: '$label, ${value ?? placeholder}, $statusLabel',
      child: Material(
        color: const Color(0xFFF8F9FC),
        borderRadius: BorderRadius.circular(9),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(9),
          child: ExcludeSemantics(
            child: Container(
              constraints: const BoxConstraints(minHeight: 48),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(label, style: TextStyle(fontSize: 11.5, color: tokens.muted)),
                        Text(
                          value ?? placeholder,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: value == null ? tokens.muted : tokens.ink,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 150),
                    child: Pill(label: statusLabel, tone: tone, icon: icon),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
