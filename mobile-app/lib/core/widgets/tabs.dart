import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// Underlined tabs (`.mob .tabs`), e.g. Today / Upcoming / Completed.
class AppTabs extends StatelessWidget {
  const AppTabs({super.key, required this.labels, required this.selected, required this.onSelected});

  final List<String> labels;
  final int selected;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return DecoratedBox(
      decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Color(0xFFD5DBE5)))),
      child: Row(
        children: [
          for (final (i, label) in labels.indexed)
            Expanded(
              child: _Choice(
                label: label,
                position: i,
                count: labels.length,
                selected: i == selected,
                onTap: () => onSelected(i),
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: i == selected ? tokens.brand : tokens.muted,
                ),
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(width: 3, color: i == selected ? tokens.action : Colors.transparent)),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Two or three choices in one rounded bar (job / my tasks).
class SegmentedPill extends StatelessWidget {
  const SegmentedPill({super.key, required this.labels, required this.selected, required this.onSelected});

  final List<String> labels;
  final int selected;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: const Color(0xFFE6EAF2), borderRadius: BorderRadius.circular(12)),
      child: Row(
        children: [
          for (final (i, label) in labels.indexed)
            Expanded(
              child: _Choice(
                label: label,
                position: i,
                count: labels.length,
                selected: i == selected,
                onTap: () => onSelected(i),
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                  color: i == selected ? tokens.ink : tokens.muted,
                ),
                decoration: BoxDecoration(
                  color: i == selected ? tokens.surface : null,
                  borderRadius: BorderRadius.circular(9),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Choice extends StatelessWidget {
  const _Choice({
    required this.label,
    required this.position,
    required this.count,
    required this.selected,
    required this.onTap,
    required this.style,
    required this.decoration,
  });

  final String label;
  final int position;
  final int count;
  final bool selected;
  final VoidCallback onTap;
  final TextStyle style;
  final BoxDecoration decoration;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        selected: selected,
        label: label,
        hint: '${position + 1} of $count',
        excludeSemantics: true,
        child: InkWell(
          onTap: onTap,
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            alignment: Alignment.center,
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 8),
            decoration: decoration,
            child: Text(label, textAlign: TextAlign.center, style: style),
          ),
        ),
      );
}

/// Two buttons side by side (`.mob .grid2`); they stack at a large text size.
class ButtonPair extends StatelessWidget {
  const ButtonPair({super.key, required this.first, required this.second});

  final Widget first;
  final Widget second;

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.textScalerOf(context).scale(13) > 13 * 1.4) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [first, const SizedBox(height: 11), second],
      );
    }
    return Row(
      children: [
        Expanded(child: first),
        const SizedBox(width: 11),
        Expanded(child: second),
      ],
    );
  }
}
