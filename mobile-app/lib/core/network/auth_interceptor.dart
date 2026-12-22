import 'package:dio/dio.dart';

import '../logging/app_logger.dart';
import '../storage/token_store.dart';
import 'api_error.dart';
import 'session.dart';

/// Request option keys understood by the interceptors.
abstract final class RequestFlags {
  /// `false` for public endpoints (sign-in, refresh, invitations…).
  static const String authenticated = 'solara.auth';

  /// Set on the single retry after a token refresh.
  static const String retriedAfterRefresh = 'solara.retried';

  /// [RequestOwner] of saved work; unset for requests of the current screen.
  static const String owner = 'solara.owner';
}

/// Whose work a queued request carries. It may only be sent in their session:
/// evidence must never reach the server under another person's name.
class RequestOwner {
  const RequestOwner(this.userId, this.companyId);

  final String userId;

  /// Null for work that belongs to the person, not to a company.
  final String? companyId;

  bool matches(StoredSession session) =>
      session.userId == userId && (companyId == null || session.companyId == companyId);
}

/// Attaches the bearer token and recovers from expired access tokens.
///
/// * Proactively refreshes when the access token expires within 30 s.
/// * On 401 `TOKEN_EXPIRED`, refreshes once (single-flight through
///   [SessionManager]) and retries the original request once.
/// * On 401 `DEVICE_REVOKED`, `SESSION_REVOKED`, `SESSION_EXPIRED` or
///   `REFRESH_INVALID`, ends the session so the app returns to sign-in.
class AuthInterceptor extends Interceptor {
  AuthInterceptor({required this._sessions, required this._dio});

  static final AppLogger _log = AppLogger('auth-interceptor');

  final SessionManager _sessions;
  final Dio _dio;

  static bool _mayUse(RequestOptions options, StoredSession session) {
    final owner = options.extra[RequestFlags.owner];
    return owner is! RequestOwner || owner.matches(session);
  }

  static DioException _notSignedIn(RequestOptions options) => DioException(
        requestOptions: options,
        type: DioExceptionType.unknown,
        error: const SessionEndedException(SessionEndReason.signedOut),
      );

  static bool _isAuthenticated(RequestOptions options) => options.extra[RequestFlags.authenticated] != false;

  @override
  Future<void> onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    if (!_isAuthenticated(options)) return handler.next(options);
    var session = await _sessions.current();
    if (session == null || !_mayUse(options, session)) return handler.reject(_notSignedIn(options));
    if (session.accessTokenExpiresSoon(_sessions.now())) {
      try {
        session = await _sessions.refresh();
      } on SessionEndedException catch (ended) {
        return handler.reject(DioException(requestOptions: options, type: DioExceptionType.unknown, error: ended));
      } on ApiError catch (error) {
        // Offline or server trouble: try with the current token; the request
        // itself reports the real problem.
        _log.debug('Proactive refresh skipped: ${error.code}');
      }
    }
    // The refresh may have found the session of someone who signed in meanwhile.
    if (!_mayUse(options, session!)) return handler.reject(_notSignedIn(options));
    options.headers['Authorization'] = 'Bearer ${session.accessToken}';
    handler.next(options);
  }

  @override
  Future<void> onError(DioException err, ErrorInterceptorHandler handler) async {
    final response = err.response;
    final options = err.requestOptions;
    if (response?.statusCode != 401 || !_isAuthenticated(options)) return handler.next(err);

    final answer = ApiError.fromResponse(401, response!.data);
    // A proxy or public network asking for its own sign-in says nothing about this session.
    if (!answer.fromApi) return handler.next(err);
    final code = answer.code;
    final sentToken = '${options.headers['Authorization']}'.replaceFirst('Bearer ', '');
    if (code == 'TOKEN_EXPIRED' && options.extra[RequestFlags.retriedAfterRefresh] != true) {
      try {
        final current = await _sessions.current();
        if (current == null || !_mayUse(options, current)) return handler.next(_notSignedIn(options));
        // Another request may have refreshed while this one was under way.
        final session = current.accessToken == sentToken ? await _sessions.refresh() : current;
        final retry = options.copyWith(
          headers: {...options.headers, 'Authorization': 'Bearer ${session.accessToken}'},
          extra: {...options.extra, RequestFlags.retriedAfterRefresh: true},
          data: options.data is FormData ? (options.data as FormData).clone() : options.data,
        );
        final retried = await _dio.fetch<Object?>(retry);
        return handler.resolve(retried);
      } on SessionEndedException catch (ended) {
        return handler.next(
          DioException(requestOptions: options, response: response, type: DioExceptionType.badResponse, error: ended),
        );
      } on DioException catch (retryError) {
        return handler.next(retryError);
      } on ApiError catch (refreshError) {
        // Refresh failed for a network or server reason: surface that problem.
        return handler.next(
          DioException(requestOptions: options, type: DioExceptionType.unknown, error: refreshError),
        );
      }
    }

    final reason = SessionEndReason.fromCode(code) ??
        (code == 'TOKEN_EXPIRED' || code == 'UNAUTHENTICATED' ? SessionEndReason.sessionExpired : null);
    if (reason != null) {
      await _sessions.end(reason, accessToken: sentToken);
      return handler.next(
        DioException(requestOptions: options, response: response, type: DioExceptionType.badResponse, error: SessionEndedException(reason)),
      );
    }
    handler.next(err);
  }
}
