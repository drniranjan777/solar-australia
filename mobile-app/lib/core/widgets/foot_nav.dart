import 'package:material_ui/material_ui.dart';

import '../theme/solara_tokens.dart';

/// One destination of the [FootNav].
@immutable
class FootNavItem {
  const FootNavItem({required this.icon, required this.label, IconData? activeIcon}) : activeIcon = activeIcon ?? icon;

  final IconData icon;

  /// Heavier stroke used for the selected destination.
  final IconData activeIcon;
  final String label;
}

/// Bottom navigation of the field app (`.mob .footnav`, M03): five
/// destinations, navy when active, 48 px minimum targets.
class FootNav extends StatelessWidget {
  const FootNav({super.key, required this.items, required this.currentIndex, required this.onSelected});

  final List<FootNavItem> items;
  final int currentIndex;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tokens.surface,
        border: Border(top: BorderSide(color: tokens.border)),
      ),
      child: SafeArea(
        top: false,
        minimum: const EdgeInsets.only(bottom: 8),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 7, 12, 0),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: [
              for (var i = 0; i < items.length; i++)
                Expanded(
                  child: _FootNavButton(
                    item: items[i],
                    selected: i == currentIndex,
                    position: i + 1,
                    count: items.length,
                    onTap: () => onSelected(i),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _FootNavButton extends StatelessWidget {
  const _FootNavButton({
    required this.item,
    required this.selected,
    required this.position,
    required this.count,
    required this.onTap,
  });

  final FootNavItem item;
  final bool selected;
  final int position;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    final colour = selected ? tokens.brand : tokens.navInactive;
    return Semantics(
      button: true,
      selected: selected,
      label: item.label,
      hint: 'Tab $position of $count',
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 55, minHeight: 52),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(selected ? item.activeIcon : item.icon, size: 21, color: colour),
              const SizedBox(height: 5),
              Text(
                item.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: colour),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
