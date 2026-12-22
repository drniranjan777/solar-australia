import 'dart:async';
import 'dart:convert';

import '../../../core/logging/app_logger.dart';
import '../../../core/network/api_error.dart';
import '../../../core/network/session.dart';
import '../../../core/storage/secure_store.dart';
import '../domain/auth_models.dart';
import '../domain/terms_document.dart';
import 'auth_api.dart';

/// Next step of a sign-in, MFA, company selection or activation call.
sealed class SignInStep {
  const SignInStep();
}

/// Tokens are stored; the user is signed in.
final class SignInComplete extends SignInStep {
  const SignInComplete(this.me, {this.firstRun = false});

  final Me me;
  final bool firstRun;
}

/// The user belongs to several companies and must pick one.
final class SignInNeedsCompany extends SignInStep {
  const SignInNeedsCompany({required this.selectionToken, required this.companies});

  final String selectionToken;
  final List<CompanyChoice> companies;
}

/// A second factor is required.
final class SignInNeedsMfa extends SignInStep {
  const SignInNeedsMfa({required this.challengeToken});

  final String challengeToken;
}

/// The invitation is accepted and the session stored, but current terms are
/// still to be accepted (M32).
final class SignInNeedsTerms extends SignInStep {
  const SignInNeedsTerms({required this.documents, required this.signedIn});

  final List<TermsDocument> documents;
  final SignInComplete signedIn;
}

/// Last known profile, used when the app starts offline.
class MeCache {
  MeCache(this._store);

  static const String storageKey = 'auth.me.v1';

  final SecureStore _store;

  Future<Me?> read() async {
    final raw = await _store.read(storageKey);
    if (raw == null) return null;
    try {
      return Me.fromJson(jsonDecode(raw) as Map<String, Object?>);
    } on Object {
      await _store.delete(storageKey);
      return null;
    }
  }

  Future<void> write(Me me) => _store.write(storageKey, jsonEncode(me.toJson()));

  Future<void> clear() => _store.delete(storageKey);
}

/// Refresh token of a session signed out while offline; revoked on the
/// server once the device is back online (M24 "the revoke call is queued").
class PendingRevocationStore {
  PendingRevocationStore(this._store);

  static const String storageKey = 'auth.pending_revocation.v1';

  final SecureStore _store;

  Future<String?> read() => _store.read(storageKey);

  Future<void> write(String refreshToken) => _store.write(storageKey, refreshToken);

  Future<void> clear() => _store.delete(storageKey);
}

/// Sign-in, activation and session operations of the field app.
class AuthRepository {
  AuthRepository({
    required this._api,
    required this._sessions,
    required this._meCache,
    required this._pendingRevocations,
    required this._device,
  });

  static final AppLogger _log = AppLogger('auth');

  final AuthApi _api;
  final SessionManager _sessions;
  final MeCache _meCache;
  final PendingRevocationStore _pendingRevocations;
  final Future<DevicePayload> Function() _device;

  Future<SignInStep> signIn({required String login, required String password, required bool rememberMe}) async {
    final result = await _api.login(
      login: login,
      password: password,
      rememberMe: rememberMe,
      device: await _device(),
    );
    return _complete(result, rememberMe: rememberMe);
  }

  Future<SignInStep> verifyMfa({
    required String challengeToken,
    String? code,
    String? recoveryCode,
    required bool rememberMe,
  }) async {
    final result = await _api.verifyMfa(challengeToken: challengeToken, code: code, recoveryCode: recoveryCode);
    return _complete(result, rememberMe: rememberMe);
  }

  Future<SignInStep> selectCompany({
    required String selectionToken,
    required String companyId,
    required bool rememberMe,
  }) async {
    final result = await _api.selectCompany(selectionToken: selectionToken, companyId: companyId);
    return _complete(result, rememberMe: rememberMe);
  }

  Future<InvitationSummary> invitation(String token) => _api.invitation(token);

  Future<SignInStep> acceptInvitation({
    String? token,
    String? login,
    required String code,
    required String password,
    required bool existingAccount,
    String? mfaCode,
    List<TermsDocument> acceptedTerms = const [],
  }) async {
    final result = await _api.acceptInvitation(
      token: token,
      login: login,
      code: code,
      password: password,
      existingAccount: existingAccount,
      mfaCode: mfaCode,
      acceptedTerms: acceptedTerms,
      device: await _device(),
    );
    final step = await _complete(result, rememberMe: true);
    if (step is! SignInComplete) return step;
    // `Me.terms` stays empty for field sessions, and the invitation lists the
    // web terms of members who also have web access: only this list is complete.
    final open = await _openTermsOrNone();
    return open.isEmpty ? step : SignInNeedsTerms(documents: open, signedIn: step);
  }

  /// Terms the signed-in user still has to accept.
  Future<List<TermsDocument>> openTerms() async =>
      (await _api.terms()).where((d) => d.isOpenForField).toList();

  /// Accepts [documents]; returns what is open after it.
  Future<List<TermsDocument>> acceptTerms(
    List<TermsDocument> documents, {
    required String clientRequestId,
    required DateTime recordedAt,
  }) async =>
      (await _api.acceptTerms(documents, clientRequestId: clientRequestId, recordedAt: recordedAt))
          .where((d) => d.isOpenForField)
          .toList();

  /// The invitation is used up by now. When the terms can't be loaded the user
  /// is let in, as the server does not hold field sessions back for them.
  Future<List<TermsDocument>> _openTermsOrNone() async {
    try {
      return await openTerms();
    } on ApiError catch (error) {
      _log.warning('Terms not loaded after activation: ${error.code}');
      return const [];
    }
  }

  Future<void> requestPasswordResetCode(String login) => _api.forgotPassword(login: login);

  Future<void> resetPassword({String? token, String? login, String? code, required String newPassword}) =>
      _api.resetPassword(token: token, login: login, code: code, newPassword: newPassword);

  /// Fetches `GET /auth/me` (refreshing the token if needed) and caches it.
  Future<Me> fetchMe() async {
    final me = await _api.me();
    await _meCache.write(me);
    return me;
  }

  Future<Me?> cachedMe() => _meCache.read();

  /// Signs out: revokes the session on the server when reachable, otherwise
  /// remembers the refresh token so the revocation happens once online.
  /// Local tokens and the cached profile are always cleared.
  Future<void> signOut() async {
    final session = await _sessions.current();
    if (session != null) {
      try {
        await _api.logout().timeout(const Duration(seconds: 8));
      } on ApiError catch (error) {
        if (error.isNetworkProblem || error.kind == ApiErrorKind.server) {
          await _pendingRevocations.write(session.refreshToken);
        }
        _log.info('Sign-out revocation deferred or skipped: ${error.code}');
      } on TimeoutException {
        await _pendingRevocations.write(session.refreshToken);
      }
    }
    await _sessions.end(SessionEndReason.signedOut);
    await _meCache.clear();
  }

  /// Revokes a session that was signed out while offline. Safe to call often.
  Future<void> flushPendingRevocation() async {
    final refreshToken = await _pendingRevocations.read();
    if (refreshToken == null) return;
    try {
      final tokens = await _api.refresh(refreshToken);
      await _api.logout(accessToken: tokens.accessToken);
      await _pendingRevocations.clear();
    } on ApiError catch (error) {
      if (!error.isTransient) {
        // Already revoked or expired: nothing left to do.
        await _pendingRevocations.clear();
      }
    }
  }

  /// Clears locally cached identity after the server ended the session.
  Future<void> clearLocalProfile() => _meCache.clear();

  Future<SignInStep> _complete(AuthResult result, {required bool rememberMe}) async {
    switch (result) {
      case AuthAuthenticated(:final refreshToken):
        if (refreshToken == null || refreshToken.isEmpty) {
          throw ApiError.invalidResponse('no refresh token for the field app');
        }
        await _sessions.start(
          accessToken: result.accessToken,
          expiresIn: result.expiresIn,
          refreshToken: refreshToken,
          userId: result.me.user.id,
          companyId: result.me.company?.id,
          rememberMe: rememberMe,
        );
        await _meCache.write(result.me);
        return SignInComplete(result.me, firstRun: result.firstRun);
      case AuthSelectCompany(:final selectionToken, :final companies):
        return SignInNeedsCompany(selectionToken: selectionToken, companies: companies);
      case AuthMfaRequired(:final challengeToken):
        return SignInNeedsMfa(challengeToken: challengeToken);
      case AuthHandoff():
        throw const ApiError(
          kind: ApiErrorKind.client,
          code: 'WORKSPACE_DENIED',
          message: 'This account signs in on the web portal.',
        );
    }
  }
}
