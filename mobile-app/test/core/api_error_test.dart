import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/network/session.dart';

void main() {
  final request = RequestOptions(path: '/auth/login');

  group('ApiError.fromResponse', () {
    test('reads the standard error body', () {
      final error = ApiError.fromResponse(400, {
        'statusCode': 400,
        'code': 'PASSWORD_POLICY',
        'message': 'Password does not meet the policy.',
        'fieldErrors': {
          'password': ['Use at least 12 characters.'],
        },
        'requestId': 'req-42',
      });
      expect(error.kind, ApiErrorKind.client);
      expect(error.code, 'PASSWORD_POLICY');
      expect(error.fieldError('password'), 'Use at least 12 characters.');
      expect(error.fieldError('login'), isNull);
      expect(error.requestId, 'req-42');
    });

    test('exposes attemptsLeft from details', () {
      final error = ApiError.fromResponse(422, {
        'code': 'INVALID_CODE',
        'message': 'Invalid code',
        'details': {'attemptsLeft': 3},
      });
      expect(error.attemptsLeft, 3);
    });

    test('maps status codes to kinds', () {
      expect(ApiError.fromResponse(401, {'code': 'TOKEN_EXPIRED'}).kind, ApiErrorKind.unauthorised);
      expect(ApiError.fromResponse(403, {'code': 'NO_APP_ACCESS'}).kind, ApiErrorKind.client);
      expect(ApiError.fromResponse(503, null).kind, ApiErrorKind.server);
      expect(ApiError.fromResponse(503, null).isTransient, isTrue);
      expect(ApiError.fromResponse(429, null).isTransient, isTrue);
      expect(ApiError.fromResponse(422, null).isTransient, isFalse);
    });

    test('falls back to a code for the status when the body is not JSON', () {
      final error = ApiError.fromResponse(502, '<html>Bad gateway</html>');
      expect(error.kind, ApiErrorKind.server);
      expect(error.code, isNotEmpty);
    });

    test('user messages: rate limit and server errors with a reference', () {
      expect(ApiError.fromResponse(429, {'code': 'TOO_MANY_REQUESTS'}).userMessage,
          'Too many attempts. Wait a minute and try again.');
      expect(
        ApiError.fromResponse(500, {'code': 'INTERNAL', 'requestId': 'req-9'}).userMessage,
        'Something went wrong on our side. Try again shortly. Reference req-9.',
      );
    });
  });

  group('ApiError.fromDioException', () {
    test('socket failures are offline', () {
      final error = ApiError.fromDioException(
        DioException(requestOptions: request, error: const SocketException('Network is unreachable')),
      );
      expect(error.kind, ApiErrorKind.offline);
      expect(error.isNetworkProblem, isTrue);
      expect(error.userMessage, 'No connection. Check your internet connection and try again.');
    });

    test('connection errors are offline and timeouts are timeouts', () {
      expect(
        ApiError.fromDioException(DioException.connectionError(requestOptions: request, reason: 'refused')).kind,
        ApiErrorKind.offline,
      );
      expect(
        ApiError.fromDioException(DioException.receiveTimeout(timeout: const Duration(seconds: 1), requestOptions: request)).kind,
        ApiErrorKind.timeout,
      );
      expect(
        ApiError.fromDioException(DioException.connectionTimeout(timeout: const Duration(seconds: 1), requestOptions: request)).kind,
        ApiErrorKind.timeout,
      );
    });

    test('responses are parsed from the body', () {
      final error = ApiError.fromDioException(
        DioException(
          requestOptions: request,
          type: DioExceptionType.badResponse,
          response: Response(requestOptions: request, statusCode: 423, data: {'code': 'ACCOUNT_LOCKED', 'message': 'Locked'}),
        ),
      );
      expect(error.code, 'ACCOUNT_LOCKED');
      expect(error.statusCode, 423);
    });

    test('an ended session becomes an unauthorised error with the reason code', () {
      final error = ApiError.fromDioException(
        DioException(requestOptions: request, error: const SessionEndedException(SessionEndReason.deviceRevoked)),
      );
      expect(error.kind, ApiErrorKind.unauthorised);
      expect(error.code, 'DEVICE_REVOKED');
    });
  });
}
