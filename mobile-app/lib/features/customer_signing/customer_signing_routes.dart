import 'package:go_router/go_router.dart';

import '../../core/routing/routes.dart';
import 'application/customer_flow.dart';
import 'presentation/customer_signing_screen.dart';

/// M19 at `Routes.customerReviewPath`, with M20/M40, M39, M21, M41 and M54 as
/// steps below it.
///
/// The steps share one [CustomerSigningShell], so the session has a single
/// lock and a single idle timer, whichever step is on screen.
final List<RouteBase> customerSigningRoutes = [
  ShellRoute(
    builder: (context, state, child) => CustomerSigningShell(child: child),
    routes: [
      for (final step in CustomerStep.values)
        GoRoute(
          path: step.segment == null ? Routes.customerReviewPath : '${Routes.customerReviewPath}/${step.segment}',
          builder: (context, state) =>
              CustomerSigningScreen(requestId: state.pathParameters['requestId']!, step: step),
        ),
    ],
  ),
];
