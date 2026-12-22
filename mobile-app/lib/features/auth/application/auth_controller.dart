import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/documents/renderer_copies.dart';
import '../../../core/field/feed_repository.dart';
import '../../../core/field/models/field_profile.dart';
import '../../../core/field/user_scope.dart';
import '../../../core/logging/app_logger.dart';
import '../../../core/network/api_error.dart';
import '../../../core/network/session.dart';
import '../../../core/providers.dart';
import '../../../core/signing/customer_mode.dart';
import '../../../core/time/server_clock.dart';
import '../../permissions/application/device_setup_service.dart';
import '../data/auth_api.dart';
import '../data/auth_repository.dart';
import '../domain/auth_models.dart';
import '../domain/terms_document.dart';

enum AuthNoticeKind { success, warning, error }

/// Message shown on M01 after the app returns to sign-in.
@immutable
class AuthNotice {
  const AuthNotice({required this.kind, required this.message});

  static const AuthNotice passwordUpdated = AuthNotice(
    kind: AuthNoticeKind.success,
    message: 'Password updated. Sign in with your new password.',
  );

  factory AuthNotice.forSessionEnd(SessionEndReason reason, {Duration? offlineAllowance}) => switch (reason) {
        SessionEndReason.deviceRevoked => const AuthNotice(
            kind: AuthNoticeKind.error,
            message: 'This device was signed out by your administrator. Sign in again.',
          ),
        SessionEndReason.sessionRevoked =>
          const AuthNotice(kind: AuthNoticeKind.warning, message: 'Your session has ended. Sign in again.'),
        SessionEndReason.refreshInvalid || SessionEndReason.sessionExpired =>
          const AuthNotice(kind: AuthNoticeKind.warning, message: 'Your session has expired. Sign in again.'),
        SessionEndReason.offlineLimitReached => AuthNotice(
            kind: AuthNoticeKind.warning,
            message: 'You have been offline for more than ${offlineAllowance?.inHours ?? 72} hours. '
                'Connect to the internet and sign in to keep working. Saved work stays on this device.',
          ),
        SessionEndReason.signedOut => const AuthNotice(kind: AuthNoticeKind.success, message: 'You have signed out.'),
      };

  final AuthNoticeKind kind;
  final String message;
}

/// Authentication state that drives routing.
sealed class AuthState {
  const AuthState();
}

/// Restoring the stored session at start-up.
final class AuthRestoring extends AuthState {
  const AuthRestoring();
}

final class AuthSignedOut extends AuthState {
  const AuthSignedOut({this.notice});

  final AuthNotice? notice;
}

final class AuthSignedIn extends AuthState {
  const AuthSignedIn({required this.me, this.offline = false, this.needsDeviceSetup = false});

  final Me me;

  /// Working from the cached profile because the server could not be reached.
  final bool offline;

  /// M02 must be completed before the home screen.
  final bool needsDeviceSetup;

  AuthSignedIn copyWith({Me? me, bool? offline, bool? needsDeviceSetup}) => AuthSignedIn(
        me: me ?? this.me,
        offline: offline ?? this.offline,
        needsDeviceSetup: needsDeviceSetup ?? this.needsDeviceSetup,
      );
}

final meCacheProvider = Provider<MeCache>((ref) => MeCache(ref.watch(secureStoreProvider)));

final pendingRevocationStoreProvider =
    Provider<PendingRevocationStore>((ref) => PendingRevocationStore(ref.watch(secureStoreProvider)));

final authApiProvider = Provider<AuthApi>((ref) => AuthApi(ref.watch(apiClientProvider)));

/// Builds the `device` object of sign-in and activation requests.
final devicePayloadProvider = Provider<Future<DevicePayload> Function()>((ref) {
  final info = ref.watch(appInfoProvider);
  final installationIds = ref.watch(installationIdStoreProvider);
  return () async => DevicePayload(
        installationId: await installationIds.get(),
        platform: info.platform.wireValue,
        model: info.model,
        osVersion: info.osVersion,
        appVersion: info.wireVersion,
      );
});

final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => AuthRepository(
    api: ref.watch(authApiProvider),
    sessions: ref.watch(sessionManagerProvider),
    meCache: ref.watch(meCacheProvider),
    pendingRevocations: ref.watch(pendingRevocationStoreProvider),
    device: ref.watch(devicePayloadProvider),
  ),
);

final authControllerProvider = NotifierProvider<AuthController, AuthState>(AuthController.new);

/// Owns the signed-in state: restores the session at start-up, completes
/// sign-in flows, reacts to revocation and signs out.
class AuthController extends Notifier<AuthState> {
  static final AppLogger _log = AppLogger('auth-controller');

  bool _awaitingConnection = false;

  @override
  AuthState build() {
    final sessions = ref.watch(sessionManagerProvider);
    final subscription = sessions.onSessionEnded.listen(_handleSessionEnded);
    ref.onDispose(subscription.cancel);
    ref.listen<AsyncValue<bool>>(onlineProvider, (previous, next) {
      if (next.value == true && previous?.value != true) unawaited(_connectionRestored());
    });
    Future.microtask(restore);
    return const AuthRestoring();
  }

  AuthRepository get _repository => ref.read(authRepositoryProvider);

  /// Restores the stored session: online via `GET /auth/me` (refreshing the
  /// token when needed), offline from the cached profile within the offline
  /// allowance.
  Future<void> restore() async {
    unawaited(_flushPendingRevocation());
    final sessions = ref.read(sessionManagerProvider);
    final session = await sessions.current();
    if (session == null) {
      _set(const AuthSignedOut());
      return;
    }
    try {
      final me = await _repository.fetchMe();
      _set(await _signedIn(me, offline: false));
    } on ApiError catch (error) {
      if (error.kind == ApiErrorKind.unauthorised) {
        final reason = SessionEndReason.fromCode(error.code) ?? SessionEndReason.sessionExpired;
        _set(AuthSignedOut(notice: AuthNotice.forSessionEnd(reason)));
        return;
      }
      await _restoreOffline(error);
    }
  }

  Future<void> _restoreOffline(ApiError error) async {
    final sessions = ref.read(sessionManagerProvider);
    final cached = await _repository.cachedMe();
    final current = await sessions.current();
    if (cached != null && current != null && cached.user.id == current.userId) {
      final companyId = current.companyId;
      final settings = companyId == null
          ? const FieldAppSettings()
          : await FeedRepository.savedSettings(
              ref.read(appDatabaseProvider),
              UserScope(userId: current.userId, companyId: companyId),
            );
      // The office's limit; the build's value applies until the app has read it once.
      final hours = settings.offlineSessionMaxHours;
      final allowance = hours == null ? ref.read(appConfigProvider).offlineSessionMaxAge : Duration(hours: hours);
      _awaitingConnection = true;
      if (sessions.now().difference(current.lastRefreshedAt) <= allowance) {
        _set(await _signedIn(cached, offline: true));
      } else {
        _set(AuthSignedOut(
          notice: AuthNotice.forSessionEnd(SessionEndReason.offlineLimitReached, offlineAllowance: allowance),
        ));
      }
      return;
    }
    _set(AuthSignedOut(
      notice: AuthNotice(
        kind: AuthNoticeKind.warning,
        message: error.isNetworkProblem ? 'No connection. Connect to the internet to sign in.' : error.userMessage,
      ),
    ));
  }

  Future<SignInStep> signIn({required String login, required String password, required bool rememberMe}) =>
      _complete(() => _repository.signIn(login: login, password: password, rememberMe: rememberMe));

  Future<SignInStep> verifyMfa({
    required String challengeToken,
    String? code,
    String? recoveryCode,
    required bool rememberMe,
  }) =>
      _complete(() => _repository.verifyMfa(
            challengeToken: challengeToken,
            code: code,
            recoveryCode: recoveryCode,
            rememberMe: rememberMe,
          ));

  Future<SignInStep> selectCompany({
    required String selectionToken,
    required String companyId,
    required bool rememberMe,
  }) =>
      _complete(() => _repository.selectCompany(
            selectionToken: selectionToken,
            companyId: companyId,
            rememberMe: rememberMe,
          ));

  Future<SignInStep> acceptInvitation({
    String? token,
    String? login,
    required String code,
    required String password,
    required bool existingAccount,
    String? mfaCode,
    List<TermsDocument> acceptedTerms = const [],
  }) =>
      _complete(() => _repository.acceptInvitation(
            token: token,
            login: login,
            code: code,
            password: password,
            existingAccount: existingAccount,
            mfaCode: mfaCode,
            acceptedTerms: acceptedTerms,
          ));

  /// Accepts the terms left open after an activation, then signs in. Returns a
  /// new [SignInNeedsTerms] when the published terms changed meanwhile.
  Future<SignInStep> acceptTerms(SignInNeedsTerms step, {required String clientRequestId}) => _complete(() async {
        List<TermsDocument> open;
        try {
          open = await _repository.acceptTerms(
            step.documents,
            clientRequestId: clientRequestId,
            recordedAt: ref.read(clockProvider)(),
          );
        } on ApiError catch (error) {
          if (error.code != 'TERMS_CHANGED' && error.statusCode != 404) rethrow;
          open = await _repository.openTerms();
        }
        return open.isEmpty ? step.signedIn : SignInNeedsTerms(documents: open, signedIn: step.signedIn);
      });

  /// M02 finished: continue to the home screen.
  void deviceSetupCompleted() {
    final current = state;
    if (current is AuthSignedIn) _set(current.copyWith(needsDeviceSetup: false));
  }

  /// Re-reads `GET /auth/me` (pull to refresh, connection restored).
  Future<void> refreshProfile() async {
    try {
      final me = await _repository.fetchMe();
      final current = state;
      if (current is AuthSignedIn) _set(current.copyWith(me: me, offline: false));
    } on ApiError catch (error) {
      final current = state;
      if (error.isNetworkProblem && current is AuthSignedIn) _set(current.copyWith(offline: true));
      if (error.kind != ApiErrorKind.unauthorised && !error.isNetworkProblem) rethrow;
    }
  }

  /// The outbox is stopped first: nothing of this user may still be on its way
  /// when someone else signs in.
  Future<void> signOut() => ref.read(syncEngineProvider).whileStopped(() async {
        await _repository.signOut();
        await ref.read(appDatabaseProvider).clearJobCache();
        _awaitingConnection = false;
        _set(const AuthSignedOut());
        await ref.read(rendererCopiesProvider).sweep();
      });

  /// Shows [notice] on the sign-in screen (e.g. after a password reset).
  void showNotice(AuthNotice? notice) {
    if (state is AuthSignedOut) _set(AuthSignedOut(notice: notice));
  }

  Future<SignInStep> _complete(Future<SignInStep> Function() action) async {
    final step = await action();
    if (step is SignInComplete) {
      _awaitingConnection = false;
      final signedIn = await _signedIn(step.me, offline: false);
      // Only here: a session restored without credentials proves nothing about
      // who holds the phone, so the lock stays.
      if (ref.mounted) await ref.read(customerModeProvider.notifier).releaseAfterSignIn();
      _set(signedIn);
    }
    return step;
  }

  Future<AuthSignedIn> _signedIn(Me me, {required bool offline}) async {
    await ref.read(appDatabaseProvider).clearJobCache(exceptUserId: me.user.id);
    var needsSetup = true;
    try {
      needsSetup = await ref.read(deviceSetupServiceProvider).needsSetup(me.user.id);
    } catch (error) {
      _log.warning('Could not read device setup state', error);
    }
    return AuthSignedIn(me: me, offline: offline, needsDeviceSetup: needsSetup);
  }

  Future<void> _handleSessionEnded(SessionEndReason reason) async {
    _log.info('Session ended: ${reason.name}');
    _awaitingConnection = false;
    unawaited(ref.read(syncEngineProvider).whileStopped(() async {}));
    await _repository.clearLocalProfile();
    await ref.read(appDatabaseProvider).clearJobCache();
    _set(AuthSignedOut(notice: AuthNotice.forSessionEnd(reason)));
    await ref.read(rendererCopiesProvider).sweep();
  }

  Future<void> _connectionRestored() async {
    unawaited(_flushPendingRevocation());
    if (!_awaitingConnection) return;
    _awaitingConnection = false;
    final current = state;
    if (current is AuthSignedIn) {
      await refreshProfile().catchError((Object _) {});
    } else if (current is AuthSignedOut && await ref.read(sessionManagerProvider).current() != null) {
      await restore();
    }
  }

  Future<void> _flushPendingRevocation() async {
    try {
      await _repository.flushPendingRevocation();
    } catch (error) {
      _log.warning('Pending revocation not sent', error);
    }
  }

  void _set(AuthState next) {
    if (ref.mounted) state = next;
  }
}
