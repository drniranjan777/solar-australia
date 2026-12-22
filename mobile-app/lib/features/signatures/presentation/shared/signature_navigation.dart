import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/routing/routes.dart';

/// Back to M17: to the one already open below this screen, otherwise to a new one.
void backToSignatures(BuildContext context, String jobId) {
  final router = GoRouter.of(context);
  final target = Routes.signatures(jobId);
  final open = router.routerDelegate.currentConfiguration.matches;
  if (open.length > 1 && open[open.length - 2].matchedLocation == target) {
    router.pop();
  } else {
    router.go(target);
  }
}
