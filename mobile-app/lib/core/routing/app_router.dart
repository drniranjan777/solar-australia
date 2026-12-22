import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../features/auth/application/auth_controller.dart';
import '../../features/auth/presentation/activate_account_screen.dart';
import '../../features/auth/presentation/mfa_screen.dart';
import '../../features/auth/presentation/password_reset_screen.dart';
import '../../features/auth/presentation/sign_in_flow.dart';
import '../../features/auth/presentation/sign_in_screen.dart';
import '../../features/auth/presentation/splash_screen.dart';
import '../../features/capture/capture_routes.dart';
import '../../features/corrections/corrections_routes.dart';
import '../../features/customer_signing/customer_signing_routes.dart';
import '../../features/handoff/handoff_routes.dart';
import '../../features/jobs/jobs_routes.dart';
import '../../features/jobs/presentation/home/home_shell.dart';
import '../../features/permissions/presentation/permissions_screen.dart';
import '../../features/serials/serials_routes.dart';
import '../../features/signatures/signatures_routes.dart';
import '../providers.dart';
import '../signing/customer_mode.dart';
import '../widgets/widgets.dart';
import 'redirect.dart';
import 'routes.dart';

/// What the redirect rules depend on, as a [Listenable] for
/// `GoRouter.refreshListenable`.
typedef _Access = ({AuthState auth, CustomerModeState customerMode});

final appRouterProvider = Provider<GoRouter>((ref) {
  final config = ref.watch(appConfigProvider);
  final access = ValueNotifier<_Access>((auth: ref.read(authControllerProvider), customerMode: ref.read(customerModeProvider)));
  ref.listen<CustomerModeState>(
    customerModeProvider,
    (_, next) => access.value = (auth: access.value.auth, customerMode: next),
  );
  ref.listen<AuthState>(
    authControllerProvider,
    (_, next) => access.value = (auth: next, customerMode: access.value.customerMode),
  );

  final router = GoRouter(
    initialLocation: Routes.splash,
    refreshListenable: access,
    redirect: (context, state) => resolveRedirect(
      auth: access.value.auth,
      customerMode: access.value.customerMode,
      uri: state.uri,
      appLinkScheme: config.appLinkScheme,
    ),
    errorBuilder: (context, state) => const _UnknownRouteScreen(),
    routes: [
      GoRoute(path: Routes.splash, builder: (context, state) => const SplashScreen()),
      GoRoute(
        path: Routes.signIn,
        builder: (context, state) => const SignInScreen(),
        routes: [
          GoRoute(
            path: 'mfa',
            redirect: (context, state) => state.extra is MfaChallengeArgs ? null : Routes.signIn,
            builder: (context, state) => MfaScreen(args: state.extra! as MfaChallengeArgs),
          ),
        ],
      ),
      GoRoute(
        path: Routes.resetPassword,
        builder: (context, state) => PasswordResetScreen(
          initialLogin: state.uri.queryParameters['login'],
          token: state.uri.queryParameters['token'],
        ),
      ),
      GoRoute(
        path: Routes.activate,
        builder: (context, state) => ActivateAccountScreen(token: state.uri.queryParameters['token']),
      ),
      GoRoute(
        path: Routes.permissions,
        builder: (context, state) => PermissionsScreen(fromProfile: state.uri.queryParameters['from'] == 'profile'),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, shell) => HomeShell(navigationShell: shell),
        branches: jobsTabBranches,
      ),
      ...jobsRoutes,
      ...captureRoutes,
      ...serialsRoutes,
      ...correctionsRoutes,
      ...signaturesRoutes,
      ...customerSigningRoutes,
      ...handoffRoutes,
    ],
  );
  ref.onDispose(() {
    router.dispose();
    access.dispose();
  });
  return router;
});

class _UnknownRouteScreen extends StatelessWidget {
  const _UnknownRouteScreen();

  @override
  Widget build(BuildContext context) {
    return ScreenScaffold(
      body: ScreenBody(
        content: const [
          SizedBox(height: 24),
          Align(alignment: Alignment.centerLeft, child: Mark(icon: LucideIcons.circleAlert)),
          ScreenTitle(title: "This page isn't available", subtitle: 'The link may be out of date.'),
        ],
        bottom: [
          PrimaryButton(label: 'Continue', icon: LucideIcons.arrowRight, onPressed: () => context.go(Routes.splash)),
        ],
      ),
    );
  }
}
