import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:solara_field/core/config/app_config.dart';
import 'package:solara_field/core/config/app_info.dart';
import 'package:solara_field/core/storage/secure_store.dart';
import 'package:solara_field/core/sync/network_status.dart';
import 'package:solara_field/features/permissions/data/device_permissions_gateway.dart';
import 'package:solara_field/features/permissions/domain/device_permission.dart';

/// Secure storage kept in memory.
class InMemorySecureStore implements SecureStore {
  final Map<String, String> values = {};

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async => values[key] = value;

  @override
  Future<void> delete(String key) async => values.remove(key);

  @override
  Future<void> deleteAll() async => values.clear();
}

/// A request seen by [FakeHttpAdapter].
class RecordedRequest {
  RecordedRequest({required this.method, required this.path, required this.headers, required this.body, required this.uri});

  final String method;

  /// Path relative to the API base URL, e.g. `/auth/login`.
  final String path;
  final Map<String, dynamic> headers;
  /// Decoded JSON, or the raw `Uint8List` of a file upload.
  final Object? body;
  final Uri uri;

  Map<String, Object?> get json => (body as Map).cast<String, Object?>();

  String? get authorization => headers['Authorization'] as String?;

  @override
  String toString() => '$method $path';
}

/// Canned answer of [FakeHttpAdapter].
class FakeResponse {
  const FakeResponse(this.statusCode, [this.body, this.headers = const {}]) : offline = false;

  /// The connection fails before a response (no network).
  const FakeResponse.offline()
      : statusCode = 0,
        body = null,
        headers = const {},
        offline = true;

  final int statusCode;

  /// JSON, or a `Uint8List` for a file.
  final Object? body;
  final Map<String, String> headers;
  final bool offline;

  /// Error body in the API's shape: `{statusCode, code, message, fieldErrors?, details?, requestId}`.
  static FakeResponse error(int status, String code, {String message = 'Error', Map<String, Object?>? extra}) =>
      FakeResponse(status, {'statusCode': status, 'code': code, 'message': message, 'requestId': 'req-1', ...?extra});
}

typedef FakeHandler = FutureOr<FakeResponse> Function(RecordedRequest request);

/// Dio adapter answering from [handler] and recording every request.
class FakeHttpAdapter implements HttpClientAdapter {
  FakeHttpAdapter([FakeHandler? handler]) : handler = handler ?? ((request) => const FakeResponse(404));

  FakeHandler handler;
  final List<RecordedRequest> requests = [];

  List<RecordedRequest> to(String path) => requests.where((r) => r.path == path).toList();

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    Object? body;
    if (requestStream != null) {
      final bytes = <int>[];
      await for (final chunk in requestStream) {
        bytes.addAll(chunk);
      }
      final isJson = '${options.headers[Headers.contentTypeHeader] ?? options.contentType ?? ''}'.contains('json');
      if (bytes.isNotEmpty) body = isJson ? jsonDecode(utf8.decode(bytes)) : Uint8List.fromList(bytes);
    }
    final basePath = Uri.parse(options.baseUrl).path;
    final fullPath = options.uri.path;
    final relative = fullPath.startsWith(basePath) ? fullPath.substring(basePath.length) : fullPath;
    final request = RecordedRequest(
      method: options.method,
      path: relative,
      headers: Map.of(options.headers),
      body: body,
      uri: options.uri,
    );
    requests.add(request);
    final response = await handler(request);
    if (response.offline) throw const SocketException('Network is unreachable');
    if (response.body case final Uint8List bytes) {
      return ResponseBody.fromBytes(bytes, response.statusCode, headers: {
        for (final entry in response.headers.entries) entry.key: [entry.value],
      });
    }
    return ResponseBody.fromString(
      response.body == null ? '' : jsonEncode(response.body),
      response.statusCode,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
        for (final entry in response.headers.entries) entry.key: [entry.value],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

/// Network status with a switchable online flag.
class FakeNetworkStatus implements NetworkStatus {
  FakeNetworkStatus({this._online = true});

  bool _online;
  final StreamController<bool> _changes = StreamController<bool>.broadcast();

  set online(bool value) {
    _online = value;
    _changes.add(value);
  }

  @override
  Future<bool> isOnline() async => _online;

  /// Answer of the health check; follows [online] when null.
  bool? serverReachable;
  int probes = 0;

  @override
  Future<bool> canReachServer() async {
    probes++;
    return serverReachable ?? _online;
  }

  @override
  Stream<bool> watchOnline() async* {
    yield _online;
    yield* _changes.stream;
  }
}

/// Permission gateway with scripted statuses and answers.
class FakePermissionsGateway implements DevicePermissionsGateway {
  FakePermissionsGateway(Map<DevicePermission, PermissionAccess> statuses, {Map<DevicePermission, PermissionAccess>? answers})
      : statuses = Map.of(statuses),
        answers = answers ?? const {};

  final Map<DevicePermission, PermissionAccess> statuses;

  /// Result of [request]; defaults to allowed.
  final Map<DevicePermission, PermissionAccess> answers;
  final List<DevicePermission> requested = [];
  int settingsOpened = 0;

  @override
  Future<PermissionAccess> status(DevicePermission permission) async =>
      statuses[permission] ?? PermissionAccess.notRequested;

  @override
  Future<PermissionAccess> request(DevicePermission permission) async {
    requested.add(permission);
    final result = answers[permission] ?? PermissionAccess.allowed;
    statuses[permission] = result;
    return result;
  }

  @override
  Future<bool> openSettings() async {
    settingsOpened++;
    return true;
  }
}

const AppConfig testConfig = AppConfig(
  environment: AppEnvironment.staging,
  apiBaseUrl: 'https://api.solara.test/api/v1',
);

const AppInfo testAppInfo = AppInfo(
  version: '1.0.0',
  buildNumber: '7',
  platform: DevicePlatform.android,
  model: 'Google Pixel 8',
  osVersion: 'Android 15 (API 35)',
);

/// `Me` payload as `GET /auth/me` returns it.
Map<String, Object?> meJson({
  String userId = 'user-1',
  String firstName = 'Leo',
  String lastName = 'Chen',
  String companyName = 'Bayline Solar',
  bool restricted = false,
}) =>
    {
      'user': {
        'id': userId,
        'email': 'leo.chen@bayline.example',
        'firstName': firstName,
        'lastName': lastName,
        'initials': '${firstName[0]}${lastName[0]}',
        'mobile': '+61412345678',
        'mfaEnabled': false,
      },
      'surface': 'field',
      'company': {
        'id': 'company-1',
        'code': 'AU-042',
        'tradingName': companyName,
        'status': restricted ? 'suspended' : 'active',
        'timezone': 'Australia/Melbourne',
        'restricted': restricted,
      },
      'membership': {
        'id': 'membership-1',
        'roles': [
          {'id': 'role-1', 'code': 'installer', 'name': 'Installer'},
        ],
      },
      'permissions': [
        {'code': 'jobs.read', 'scope': 'assigned'},
      ],
      'session': {'id': 'session-1', 'expiresAt': '2026-12-31T00:00:00Z', 'stepUpUntil': null, 'idleMinutes': 30},
      'environment': 'staging',
    };

/// `AuthResult` for a completed sign-in.
Map<String, Object?> authenticatedJson({
  String accessToken = 'access-1',
  String refreshToken = 'refresh-1',
  int expiresIn = 900,
  bool firstRun = false,
  Map<String, Object?>? me,
}) =>
    {
      'status': 'authenticated',
      'accessToken': accessToken,
      'expiresIn': expiresIn,
      'refreshToken': refreshToken,
      'me': me ?? meJson(),
      if (firstRun) 'firstRun': true,
    };
