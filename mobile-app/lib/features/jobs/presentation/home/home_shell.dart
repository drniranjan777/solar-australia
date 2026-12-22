import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/widgets/widgets.dart';

/// Signed-in shell: five tabs, each with its own navigator stack, and the
/// `FootNav` (field-app-1 §0.1).
class HomeShell extends StatelessWidget {
  const HomeShell({super.key, required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  static const List<FootNavItem> items = [
    FootNavItem(icon: LucideIcons.layoutDashboard, label: 'Today'),
    FootNavItem(icon: LucideIcons.briefcaseBusiness, label: 'Jobs'),
    FootNavItem(icon: LucideIcons.cloudUpload, label: 'Sync'),
    FootNavItem(icon: LucideIcons.bell, label: 'Alerts'),
    FootNavItem(icon: LucideIcons.userRound, label: 'Profile'),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: navigationShell,
      bottomNavigationBar: FootNav(
        items: items,
        currentIndex: navigationShell.currentIndex,
        onSelected: (index) => navigationShell.goBranch(index, initialLocation: index == navigationShell.currentIndex),
      ),
    );
  }
}
