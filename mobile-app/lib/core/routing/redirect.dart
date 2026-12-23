import '../../features/auth/application/auth_controller.dart';
import '../signing/customer_mode.dart';
import 'routes.dart';

/// Converts an app link such as `solara://activate?token=abc` into the
/// in-app location `/activate?token=abc`. Unknown targets open the start route.
String appLinkLocation(Uri uri) {
  final target = '/${uri.host}${uri.path}'.replaceAll(RegExp('/+'), '/');
  final path = target.length > 1 && target.endsWith('/') ? target.substring(0, target.length - 1) : target;
  if (!Routes.deepLinkable.contains(path)) return Routes.splash;
  return Uri(path: path, queryParameters: uri.queryParameters.isEmpty ? null : uri.queryParameters).toString();
}

/// Top-level routing rules, as a pure function so they can be unit tested.
///
/// * App links (`solara://…`) are rewritten to in-app paths.
/// * While the session is restoring, only the splash and deep-linkable
///   public screens (activation, password reset) are shown.
/// * Signed out: public screens only. The requested path is dropped, so job
///   and record ids never end up in the sign-in location or a log.
/// * Signed in: M02 first when device setup is pending, otherwise public
///   screens and unknown paths lead home. Whether the user may see the job
///   in a path is decided by the screen from the local store and the server.
/// * Customer mode: the signing screens only, whatever is asked for, until a
///   staff member unlocks the app; without a running session, the closed
///   screen. A signed-out phone without a session shows sign-in, which is
///   an authentication of its own.
String? resolveRedirect({
  required AuthState auth,
  required Uri uri,
  required String appLinkScheme,
  CustomerModeState customerMode = const CustomerModeOff(),
}) {
  if (customerMode case CustomerModeLocked(:final requestId, :final session)
      when session != null || auth is! AuthSignedOut) {
    if (session == null) {
      final closed = Routes.customerReview(requestId, step: Routes.customerClosedStep);
      return '$uri' == closed ? null : closed;
    }
    final signing = Routes.customerReview(requestId);
    return uri.path == signing || uri.path.startsWith('$signing/') ? null : signing;
  }
  if (uri.scheme.toLowerCase() == appLinkScheme) return appLinkLocation(uri);
  final path = uri.path.isEmpty ? Routes.splash : uri.path;
  if (customerMode is CustomerModeRestoring) return path == Routes.splash ? null : Routes.splash;
  switch (auth) {
    case AuthRestoring():
      if (path == Routes.splash || Routes.deepLinkable.contains(path)) return null;
      return Routes.splash;
    case AuthSignedOut():
      return Routes.public.contains(path) ? null : Routes.signIn;
    case AuthSignedIn(:final needsDeviceSetup):
      if (needsDeviceSetup) return path == Routes.permissions ? null : Routes.permissions;
      if (path.startsWith(Routes.customerPrefix)) return Routes.home;
      // Device setup has just been finished: leave M02, unless it was opened from Profile or Help.
      if (path == Routes.permissions && uri.queryParameters['from'] != 'profile') return Routes.home;
      if (Routes.isSignedIn(path)) return null;
      return Routes.home;
  }
}
