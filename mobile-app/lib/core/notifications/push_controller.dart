import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' show AppLifecycleListener;

import '../../features/auth/application/auth_controller.dart';
import '../logging/app_logger.dart';
import '../network/api_error.dart';
import '../providers.dart';
import '../routing/app_router.dart';
import '../routing/routes.dart';
import '../sync/sync_controller.dart';
import 'push_gateway.dart';

/// Registers this phone for push while somebody is signed in, gives the
/// address up at sign-out, and opens Alerts when a notification is tapped.
class PushController extends Notifier<void> {
  static final AppLogger _log = AppLogger('push');

  /// Registration the server already has, so it is sent only when it changes.
  static const String _registeredKey = 'push.registered';

  String? _token;
  bool _sending = false;
  bool _openAlerts = false;
  StreamSubscription<String>? _tokens;

  /// Sign-out still giving up the old address; the next sign-in waits for it.
  Future<void> _forgetting = Future.value();

  PushGateway get _gateway => ref.read(pushGatewayProvider);

  @override
  void build() {
    final opened = _gateway.opened.listen(
      (_) {
        _openAlerts = true;
        _showAlerts();
      },
      onError: (Object error) => _log.warning('Opened notification was not read', error.runtimeType),
    );
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (next is AuthSignedIn) {
        unawaited(_forgetting.then((_) => _watchTokens()));
        if (previous is! AuthSignedIn || previous.me.company?.id != next.me.company?.id) unawaited(_register());
        _showAlerts();
      } else if (next is AuthSignedOut) {
        _openAlerts = false;
        if (previous is AuthSignedIn) _forgetting = _forget();
      }
    }, fireImmediately: true);
    ref.listen<AsyncValue<bool>>(onlineProvider, (previous, next) {
      if (next.value == true && previous?.value != true) unawaited(_register());
    });
    final lifecycle = AppLifecycleListener(onResume: () => unawaited(_register()));
    ref.onDispose(() {
      lifecycle.dispose();
      unawaited(opened.cancel());
      unawaited(_tokens?.cancel());
    });
  }

  void _watchTokens() {
    if (!ref.mounted || ref.read(authControllerProvider) is! AuthSignedIn) return;
    _tokens ??= _gateway.tokens.listen((token) {
      _token = token;
      unawaited(_register());
    });
  }

  /// A failed registration is repeated when the connection or the app returns.
  Future<void> _register() async {
    final auth = ref.read(authControllerProvider);
    final token = _token;
    if (_sending || token == null || auth is! AuthSignedIn) return;
    final registration = '${auth.me.user.id}|${auth.me.company?.id}|$token';
    _sending = true;
    var again = false;
    try {
      final store = ref.read(preferencesStoreProvider);
      if (await store.read(_registeredKey) == registration) return;
      if (!ref.mounted) return;
      await ref.read(apiClientProvider).putNoContent('/auth/device', body: {'pushToken': token});
      if (!ref.mounted) return;
      final now = ref.read(authControllerProvider);
      if (now is AuthSignedIn && now.me.user.id == auth.me.user.id && now.me.company?.id == auth.me.company?.id) {
        await store.write(_registeredKey, registration);
      }
      again = _token != token;
    } on ApiError catch (error) {
      _log.warning('Phone was not registered for push', error.kind);
    } finally {
      _sending = false;
    }
    if (again && ref.mounted) await _register();
  }

  Future<void> _forget() async {
    unawaited(_tokens?.cancel());
    _tokens = null;
    _token = null;
    final store = ref.read(preferencesStoreProvider);
    final gateway = _gateway;
    await store.delete(_registeredKey);
    await gateway.forget();
  }

  void _showAlerts() {
    final auth = ref.read(authControllerProvider);
    if (!_openAlerts || auth is! AuthSignedIn) return;
    _openAlerts = false;
    if (auth.needsDeviceSetup) return;
    // After the router has seen the new session. Customer mode keeps its own screen.
    Timer.run(() {
      if (!ref.mounted) return;
      ref.read(appRouterProvider).go(Routes.alerts);
      unawaited(ref.read(syncControllerProvider.notifier).refreshNotifications());
    });
  }
}

final pushControllerProvider = NotifierProvider<PushController, void>(PushController.new);
