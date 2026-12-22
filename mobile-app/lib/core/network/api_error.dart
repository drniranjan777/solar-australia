import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';

import 'session.dart';

/// Broad category of an [ApiError], used to choose retry and copy.
enum ApiErrorKind {
  /// No route to the server (no network, DNS failure, refused connection).
  offline,

  /// The server did not answer in time.
  timeout,

  /// 401 — the session is missing, expired or revoked.
  unauthorised,

  /// Other 4xx responses.
  client,

  /// 5xx responses.
  server,

  /// A 2xx response the app could not read.
  invalidResponse,

  /// The request was cancelled by the app.
  cancelled,

  unknown,
}

/// Error raised by every API call. Mirrors the backend error body
/// `{statusCode, code, message, fieldErrors?, details?, requestId, retryReference?}`.
class ApiError implements Exception {
  const ApiError({
    required this.kind,
    required this.code,
    required this.message,
    this.statusCode,
    this.fieldErrors = const {},
    this.details = const {},
    this.requestId,
    this.retryReference,
    this.fromApi = false,
  });

  factory ApiError.offline() => const ApiError(
        kind: ApiErrorKind.offline,
        code: 'NETWORK_UNAVAILABLE',
        message: 'No connection. Check your internet connection and try again.',
      );

  factory ApiError.timeout() => const ApiError(
        kind: ApiErrorKind.timeout,
        code: 'TIMEOUT',
        message: 'The server took too long to respond. Try again.',
      );

  factory ApiError.invalidResponse([String? detail]) => ApiError(
        kind: ApiErrorKind.invalidResponse,
        code: 'INVALID_RESPONSE',
        message: 'The server sent a response the app could not read.${detail == null ? '' : ' ($detail)'}',
      );

  /// Another machine answered, or nobody we can trust: a sign-in page of a
  /// public network, a proxy, a wrong device date. The API never saw the request.
  factory ApiError.badCertificate() => const ApiError(
        kind: ApiErrorKind.offline,
        code: 'BAD_CERTIFICATE',
        message: "The server's security certificate could not be verified.",
      );

  factory ApiError.sessionEnded(SessionEndReason reason) => ApiError(
        kind: ApiErrorKind.unauthorised,
        statusCode: 401,
        code: reason.code ?? 'UNAUTHENTICATED',
        message: 'Please sign in to continue.',
        fromApi: true,
      );

  /// Builds an error from an HTTP status and (possibly empty) error body.
  factory ApiError.fromResponse(int statusCode, Object? body, {String? requestIdHeader}) {
    Map<String, Object?>? json;
    if (body is Map) {
      json = body.map((key, value) => MapEntry(key.toString(), value));
    } else if (body is String && body.trim().startsWith('{')) {
      try {
        final decoded = jsonDecode(body);
        if (decoded is Map) json = decoded.map((key, value) => MapEntry(key.toString(), value));
      } on FormatException {
        json = null;
      }
    }
    final code = (json?['code'] is String && (json!['code'] as String).isNotEmpty)
        ? json['code'] as String
        : _codeForStatus(statusCode);
    final message = json?['message'] is String ? json!['message'] as String : '';
    return ApiError(
      kind: _kindForStatus(statusCode),
      statusCode: statusCode,
      code: code,
      message: message,
      fieldErrors: _parseFieldErrors(json?['fieldErrors']),
      details: json?['details'] is Map
          ? (json!['details'] as Map).map((key, value) => MapEntry(key.toString(), value))
          : const {},
      requestId: json?['requestId'] as String? ?? requestIdHeader,
      retryReference: json?['retryReference'] as String?,
      fromApi: json?['code'] is String && json?['requestId'] is String,
    );
  }

  /// Maps any [DioException] into an [ApiError].
  factory ApiError.fromDioException(DioException exception) {
    final cause = exception.error;
    if (cause is ApiError) return cause;
    if (cause is SessionEndedException) return ApiError.sessionEnded(cause.reason);
    final response = exception.response;
    if (response != null && response.statusCode != null) {
      return ApiError.fromResponse(
        response.statusCode!,
        response.data,
        requestIdHeader: response.headers.value('x-request-id'),
      );
    }
    switch (exception.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.transformTimeout:
        return ApiError.timeout();
      case DioExceptionType.connectionError:
        return ApiError.offline();
      case DioExceptionType.cancel:
        return const ApiError(kind: ApiErrorKind.cancelled, code: 'CANCELLED', message: 'The request was cancelled.');
      case DioExceptionType.badCertificate:
        return ApiError.badCertificate();
      case DioExceptionType.badResponse:
      case DioExceptionType.unknown:
        if (cause is SocketException || cause is HttpException) return ApiError.offline();
        if (cause is TimeoutException) return ApiError.timeout();
        if (cause is HandshakeException || cause is TlsException) {
          return ApiError.badCertificate();
        }
        if (cause is FormatException) return ApiError.invalidResponse(cause.message);
        return const ApiError(kind: ApiErrorKind.unknown, code: 'UNKNOWN', message: 'Something went wrong. Try again.');
    }
  }

  final ApiErrorKind kind;

  /// Backend error code, e.g. `INVALID_CREDENTIALS`.
  final String code;

  /// Server message (already user-facing for 4xx responses).
  final String message;
  final int? statusCode;

  /// Field name → messages, from validation and password-policy errors.
  final Map<String, List<String>> fieldErrors;
  final Map<String, Object?> details;
  final String? requestId;
  final String? retryReference;

  /// The error body has the shape of our API (`code` and `requestId`), so the
  /// API itself answered and not a proxy or the file store.
  final bool fromApi;

  /// Nothing shows that the API received and judged the request. Saved work
  /// must stay queued; only a [refusedByApi] answer may hold it.
  bool get serverNotReached {
    if (isNetworkProblem || kind == ApiErrorKind.cancelled || kind == ApiErrorKind.unknown) return true;
    final status = statusCode;
    return status != null && status >= 400 && status < 500 && !fromApi && !isTransient;
  }

  /// The API refused this request and would refuse it again unchanged.
  bool get refusedByApi =>
      kind == ApiErrorKind.client && fromApi && !isTransient && !_temporaryCodes.contains(code);

  /// 409 answers that ask for the same request again.
  static const Set<String> _temporaryCodes = {'IDEMPOTENCY_IN_PROGRESS', 'RETRY'};

  /// No connection or no answer: the action can be retried later unchanged.
  bool get isNetworkProblem => kind == ApiErrorKind.offline || kind == ApiErrorKind.timeout;

  /// Worth retrying automatically (sync queue backoff).
  bool get isTransient =>
      isNetworkProblem || kind == ApiErrorKind.server || statusCode == 408 || statusCode == 429;

  /// First message for [field], if the server reported one.
  String? fieldError(String field) {
    final messages = fieldErrors[field];
    return messages == null || messages.isEmpty ? null : messages.first;
  }

  /// `details.attemptsLeft` of code-verification errors.
  int? get attemptsLeft {
    final value = details['attemptsLeft'];
    return value is int ? value : (value is num ? value.toInt() : null);
  }

  /// Safe text to show when a screen has no specific copy for [code].
  String get userMessage {
    if (statusCode == 429) return 'Too many attempts. Wait a minute and try again.';
    switch (kind) {
      case ApiErrorKind.offline:
      case ApiErrorKind.timeout:
      case ApiErrorKind.invalidResponse:
        return message;
      case ApiErrorKind.server:
        return requestId == null
            ? 'Something went wrong on our side. Try again shortly.'
            : 'Something went wrong on our side. Try again shortly. Reference $requestId.';
      case ApiErrorKind.unauthorised:
      case ApiErrorKind.client:
      case ApiErrorKind.cancelled:
      case ApiErrorKind.unknown:
        return message.isNotEmpty ? message : 'Something went wrong. Try again.';
    }
  }

  static ApiErrorKind _kindForStatus(int status) {
    if (status == 401) return ApiErrorKind.unauthorised;
    if (status >= 500) return ApiErrorKind.server;
    if (status >= 400) return ApiErrorKind.client;
    return ApiErrorKind.invalidResponse;
  }

  static String _codeForStatus(int status) => switch (status) {
        400 => 'BAD_REQUEST',
        401 => 'UNAUTHENTICATED',
        403 => 'FORBIDDEN',
        404 => 'NOT_FOUND',
        405 => 'METHOD_NOT_ALLOWED',
        409 => 'CONFLICT',
        410 => 'GONE',
        422 => 'UNPROCESSABLE_ENTITY',
        423 => 'LOCKED',
        429 => 'TOO_MANY_REQUESTS',
        501 => 'NOT_IMPLEMENTED',
        502 => 'BAD_GATEWAY',
        503 => 'SERVICE_UNAVAILABLE',
        504 => 'GATEWAY_TIMEOUT',
        _ => 'HTTP_$status',
      };

  static Map<String, List<String>> _parseFieldErrors(Object? raw) {
    if (raw is! Map) return const {};
    final result = <String, List<String>>{};
    raw.forEach((key, value) {
      if (value is List) {
        final messages = value.whereType<String>().toList();
        if (messages.isNotEmpty) result[key.toString()] = messages;
      } else if (value is String && value.isNotEmpty) {
        result[key.toString()] = [value];
      }
    });
    return result;
  }

  @override
  String toString() => 'ApiError($code, status: $statusCode, kind: ${kind.name}, requestId: $requestId)';
}
