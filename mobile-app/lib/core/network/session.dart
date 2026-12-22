import 'dart:async';

import '../logging/app_logger.dart';
import '../storage/token_store.dart';
import 'api_error.dart';

/// Why a session stopped. Server codes come from the auth contract.
enum SessionEndReason {
  /// The user signed out on this device.
  signedOut(null),

  /// An administrator revoked this device (401 `DEVICE_REVOKED`).
  deviceRevoked('DEVICE_REVOKED'),

  /// The session was revoked, e.g. after a password reset (401 `SESSION_REVOKED`).
  sessionRevoked('SESSION_REVOKED'),

  /// The refresh token is no longer valid (401 `REFRESH_INVALID`).
  refreshInvalid('REFRESH_INVALID'),

  /// Idle or absolute expiry (401 `SESSION_EXPIRED`).
  sessionExpired('SESSION_EXPIRED'),

  /// The app was offline for longer than the allowed offline session.
  offlineLimitReached(null);

  const SessionEndReason(this.code);

  final String? code;

  /// Maps a 401 error code to a reason; null for codes that do not end the session.
  static SessionEndReason? fromCode(String code) {
    for (final reason in values) {
      if (reason.code == code) return reason;
    }
    return null;
  }
}

/// Raised to callers when the session ended while they were waiting.
class SessionEndedException implements Exception {
  const SessionEndedException(this.reason);

  final SessionEndReason reason;

  @override
  String toString() => 'SessionEndedException(${reason.name})';
}

/// Result of `POST /auth/refresh` (field): `{accessToken, expiresIn, refreshToken?}`.
class RefreshedTokens {
  const RefreshedTokens({required this.accessToken, required this.expiresIn, this.refreshToken});

  final String accessToken;

  /// Seconds until the access token expires.
  final int expiresIn;

  /// The rotated refresh token (the old one is now spent).
  final String? refreshToken;
}

/// Keeps the app and the background task from spending the same single-use
/// refresh token, or changing the stored session, at once.
abstract interface class RefreshLock {
  Future<bool> acquire();
  Future<void> release();
}

typedef RefreshCall = Future<RefreshedTokens> Function(String refreshToken);

/// Owns the stored field session: hands out access tokens, refreshes them
/// (single-flight, so concurrent 401s trigger one refresh) and ends the
/// session when the server says it is no longer valid.
class SessionManager {
  SessionManager({
    required TokenStore tokenStore,
    required RefreshCall refresh,
    this._lock,
    this._storeLock,
    DateTime Function()? clock,
  })  : _tokens = tokenStore,
        _refreshCall = refresh,
        _clock = clock ?? DateTime.now;

  static final AppLogger _log = AppLogger('session');

  static const Duration _lockPoll = Duration(milliseconds: 250);
  static const int _lockPolls = 60;

  /// Outlasts a [_storeLock] left by a crash.
  static const int _storePolls = 48;

  final TokenStore _tokens;
  final RefreshCall _refreshCall;
  final RefreshLock? _lock;

  /// Guards a change of the stored session; never held during a request.
  final RefreshLock? _storeLock;
  final DateTime Function() _clock;
  final StreamController<SessionEndReason> _ended = StreamController<SessionEndReason>.broadcast();
  Future<StoredSession>? _inflight;
  Future<void> _storeTurn = Future.value();
  String? _lastEndedRefreshToken;

  /// Emits when the server ends the session (revocation, expiry). User
  /// sign-out does not emit; the caller already knows.
  Stream<SessionEndReason> get onSessionEnded => _ended.stream;

  DateTime now() => _clock().toUtc();

  Future<StoredSession?> current() => _tokens.read();

  /// Takes over what the background task stored while the app was away, and
  /// reports a session that it found revoked.
  Future<StoredSession?> syncWithStore() async {
    final known = await _tokens.read();
    final StoredSession? stored;
    try {
      stored = await _tokens.reload();
    } catch (error) {
      // The keystore can be briefly unavailable; the copy in memory still works.
      _log.warning('Session storage could not be read', error.runtimeType);
      return known;
    }
    if (stored == null && known != null) _announceEnd(known, SessionEndReason.sessionExpired);
    return stored;
  }

  /// Runs [change] while nobody else, here or in the background task, changes
  /// the stored session.
  Future<T> _changeStore<T>(Future<T> Function() change) {
    final result = _storeTurn.then((_) async {
      final lock = _storeLock;
      if (lock == null) return change();
      // Signing in or out must not fail because of the lock.
      for (var poll = 0; poll < _storePolls && !await lock.acquire(); poll++) {
        await Future<void>.delayed(_lockPoll);
      }
      try {
        return await change();
      } finally {
        await lock.release();
      }
    });
    _storeTurn = result.then<void>((_) {}, onError: (Object _) {});
    return result;
  }

  void _announceEnd(StoredSession session, SessionEndReason reason) {
    if (session.refreshToken == _lastEndedRefreshToken) return;
    _lastEndedRefreshToken = session.refreshToken;
    _ended.add(reason);
  }

  /// Saves the tokens of a new sign-in.
  Future<StoredSession> start({
    required String accessToken,
    required int expiresIn,
    required String refreshToken,
    required String userId,
    required bool rememberMe,
    String? companyId,
  }) async {
    final issuedAt = now();
    final session = StoredSession(
      accessToken: accessToken,
      accessTokenExpiresAt: issuedAt.add(Duration(seconds: expiresIn)),
      refreshToken: refreshToken,
      userId: userId,
      companyId: companyId,
      rememberMe: rememberMe,
      lastRefreshedAt: issuedAt,
    );
    await _changeStore(() => _tokens.write(session));
    return session;
  }

  /// Exchanges the refresh token for a new access token. Concurrent callers
  /// share the same in-flight request.
  ///
  /// Throws [SessionEndedException] when the server rejects the refresh token
  /// and [ApiError] for network or server problems (the session is kept).
  Future<StoredSession> refresh() {
    final inflight = _inflight;
    if (inflight != null) return inflight;
    final future = _refresh();
    _inflight = future;
    return future.whenComplete(() {
      if (identical(_inflight, future)) _inflight = null;
    });
  }

  Future<StoredSession> _refresh() async {
    final lock = _lock;
    if (lock == null) return _refreshStored();
    for (var poll = 0; !await lock.acquire(); poll++) {
      // The session is kept; the caller tries again later.
      if (poll >= _lockPolls) throw ApiError.timeout();
      await Future<void>.delayed(_lockPoll);
    }
    try {
      return await _refreshStored();
    } finally {
      await lock.release();
    }
  }

  Future<StoredSession> _refreshStored() async {
    final known = await _tokens.read();
    final session = await syncWithStore();
    if (session == null) throw const SessionEndedException(SessionEndReason.signedOut);
    // Already rotated by the background task (or a newer sign-in).
    if (known != null && session.refreshToken != known.refreshToken && !session.accessTokenExpiresSoon(now())) {
      return session;
    }
    final RefreshedTokens result;
    try {
      result = await _refreshCall(session.refreshToken);
    } on ApiError catch (error) {
      final reason = SessionEndReason.fromCode(error.code) ??
          (error.statusCode == 401 ? SessionEndReason.refreshInvalid : null);
      if (reason != null) {
        _log.info('Refresh rejected (${error.code}); ending session.');
        await end(reason, accessToken: session.accessToken);
        // The refused token was no longer the stored one: use the session that is.
        final other = await _tokens.read();
        if (other != null) return other;
        throw SessionEndedException(reason);
      }
      rethrow;
    }
    return _changeStore(() async {
      final latest = await _latest();
      if (latest == null) throw const SessionEndedException(SessionEndReason.signedOut);
      if (latest.refreshToken != session.refreshToken) {
        // Signed in again while refreshing; keep the newer session.
        return latest;
      }
      final refreshedAt = now();
      final updated = session.copyWith(
        accessToken: result.accessToken,
        accessTokenExpiresAt: refreshedAt.add(Duration(seconds: result.expiresIn)),
        refreshToken: result.refreshToken ?? session.refreshToken,
        lastRefreshedAt: refreshedAt,
      );
      await _tokens.write(updated);
      return updated;
    });
  }

  /// The session in storage, not the copy in memory: the app may have signed
  /// out, or someone else in, while the background task waited for its answer.
  Future<StoredSession?> _latest() async {
    try {
      return await _tokens.reload();
    } catch (error) {
      _log.warning('Session storage could not be read', error.runtimeType);
      return _tokens.read();
    }
  }

  /// Clears the tokens. Server-initiated endings are broadcast once per session.
  ///
  /// [accessToken] is the token the server refused. When another session is
  /// stored by now, a late answer must not end that one.
  Future<void> end(SessionEndReason reason, {String? accessToken}) => _changeStore(() async {
        final existing = accessToken == null ? await _tokens.read() : await syncWithStore();
        if (accessToken != null && existing != null && existing.accessToken != accessToken) return;
        await _tokens.clear();
        if (existing != null && reason != SessionEndReason.signedOut) _announceEnd(existing, reason);
      });

  Future<void> dispose() => _ended.close();
}
