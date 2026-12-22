import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../config/app_config.dart';
import '../config/app_info.dart';
import '../logging/app_logger.dart';
import '../time/server_clock.dart';
import 'api_error.dart';
import 'auth_interceptor.dart';
import 'session.dart';

/// Creates the API [Dio] client: base URL, timeouts, device headers,
/// idempotency keys and the [AuthInterceptor].
Dio createApiDio({
  required AppConfig config,
  required AppInfo appInfo,
  required Future<String> Function() installationId,
  required SessionManager sessions,
  HttpClientAdapter? adapter,
  ServerClock? serverClock,
}) {
  final dio = Dio(
    BaseOptions(
      baseUrl: config.apiBaseUrl,
      connectTimeout: config.connectTimeout,
      receiveTimeout: config.receiveTimeout,
      sendTimeout: config.receiveTimeout,
      responseType: ResponseType.json,
      contentType: Headers.jsonContentType,
      headers: {
        'Accept': 'application/json',
        'Accept-Language': 'en-AU',
        'X-App-Version': appInfo.wireVersion,
        // CSRF guard header the auth module expects on refresh and logout.
        'X-Requested-With': 'solara',
      },
    ),
  );
  if (adapter != null) dio.httpClientAdapter = adapter;
  if (serverClock != null) dio.interceptors.add(ServerClockInterceptor(serverClock));
  dio.interceptors
    ..add(DeviceHeadersInterceptor(installationId: installationId))
    ..add(AuthInterceptor(sessions: sessions, dio: dio));
  if (kDebugMode) dio.interceptors.add(_RequestLogInterceptor());
  return dio;
}

/// Adds `X-Device-Id` to every request and an `Idempotency-Key` to POSTs that
/// do not already carry one (queued items set their own persisted key).
class DeviceHeadersInterceptor extends Interceptor {
  DeviceHeadersInterceptor({required this._installationId, Uuid? uuid}) : _uuid = uuid ?? const Uuid();

  final Future<String> Function() _installationId;
  final Uuid _uuid;

  @override
  Future<void> onRequest(RequestOptions options, RequestInterceptorHandler handler) async {
    options.headers['X-Device-Id'] = await _installationId();
    if (options.method.toUpperCase() == 'POST' && !options.headers.containsKey('Idempotency-Key')) {
      options.headers['Idempotency-Key'] = _uuid.v4();
    }
    handler.next(options);
  }
}

/// [path] for the debug log. A signing token opens a customer's record and a
/// query can hold a signature, so neither is logged; nor is another host.
@visibleForTesting
String loggablePath(String path) =>
    path.replaceFirst(RegExp(r'^[A-Za-z][A-Za-z0-9+.-]*://[^/?#]*'), '').split(RegExp('[?#]')).first.replaceAll(RegExp('/signing/[^/]+'), '/signing/***');

class _RequestLogInterceptor extends Interceptor {
  static final AppLogger _log = AppLogger('http');

  @override
  void onResponse(Response<dynamic> response, ResponseInterceptorHandler handler) {
    _log.debug('${response.requestOptions.method} ${loggablePath(response.requestOptions.path)} → ${response.statusCode}');
    handler.next(response);
  }

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    _log.debug('${err.requestOptions.method} ${loggablePath(err.requestOptions.path)} → '
        '${err.response?.statusCode ?? err.type.name}');
    handler.next(err);
  }
}

/// Status, headers and decoded body of an API response.
@immutable
class ApiResponse {
  const ApiResponse({required this.statusCode, required this.headers, this.data});

  final int statusCode;

  /// First value of each header, by lower-case name.
  final Map<String, String> headers;
  final Object? data;

  Map<String, Object?> get json => ApiClient.asJsonObject(data);
}

/// Thin JSON wrapper over [Dio] that turns every failure into an [ApiError].
class ApiClient {
  ApiClient(this.dio, {this._owner, this._cancelToken});

  final Dio dio;
  final RequestOwner? _owner;

  /// Read for each request, so a replaced token applies to the next one.
  final CancelToken Function()? _cancelToken;

  /// The same client for saved work of one user: requests go out only while
  /// that user is signed in to that company.
  ApiClient forOwner(String userId, String? companyId) =>
      ApiClient(dio, owner: RequestOwner(userId, companyId), cancelToken: _cancelToken);

  Future<Object?> send(
    String method,
    String path, {
    Object? body,
    Map<String, Object?>? query,
    bool authenticated = true,
    Map<String, String>? headers,
    Duration? timeout,
  }) async =>
      (await sendFull(method, path,
              body: body, query: query, authenticated: authenticated, headers: headers, timeout: timeout))
          .data;

  /// Like [send], for callers that need the status or headers (ETag, 202, 304).
  Future<ApiResponse> sendFull(
    String method,
    String path, {
    Object? body,
    Map<String, Object?>? query,
    bool authenticated = true,
    Map<String, String>? headers,
    Duration? timeout,
    Set<int> acceptStatuses = const {},
  }) async {
    try {
      final response = await dio.request<Object?>(
        path,
        data: body,
        queryParameters: query,
        cancelToken: _cancelToken?.call(),
        options: Options(
          method: method,
          headers: headers,
          extra: {RequestFlags.authenticated: authenticated, RequestFlags.owner: ?_owner},
          receiveTimeout: timeout,
          sendTimeout: timeout,
          validateStatus: (status) =>
              status != null && (status >= 200 && status < 300 || acceptStatuses.contains(status)),
        ),
      );
      return ApiResponse(
        statusCode: response.statusCode ?? 0,
        headers: {
          for (final entry in response.headers.map.entries)
            if (entry.value.isNotEmpty) entry.key.toLowerCase(): entry.value.first,
        },
        data: response.data,
      );
    } on DioException catch (error) {
      throw ApiError.fromDioException(error);
    }
  }

  Future<Map<String, Object?>> getJson(String path, {Map<String, Object?>? query, bool authenticated = true, Duration? timeout}) async =>
      asJsonObject(await send('GET', path, query: query, authenticated: authenticated, timeout: timeout));

  Future<Map<String, Object?>> postJson(String path, {Object? body, bool authenticated = true, Map<String, String>? headers}) async =>
      asJsonObject(await send('POST', path, body: body ?? const <String, Object?>{}, authenticated: authenticated, headers: headers));

  /// For endpoints answering 201/202/204 without a body the app needs.
  Future<void> postNoContent(String path, {Object? body, bool authenticated = true, Map<String, String>? headers}) async {
    await send('POST', path, body: body ?? const <String, Object?>{}, authenticated: authenticated, headers: headers);
  }

  Future<void> putNoContent(String path, {Object? body, Map<String, String>? headers}) async {
    await send('PUT', path, body: body ?? const <String, Object?>{}, headers: headers);
  }

  /// Downloads a file of the API into memory (the declaration PDF). Files in
  /// the object store are read with `ObjectStorageClient`.
  Future<Uint8List> getBytes(String path, {bool authenticated = true, Duration? timeout}) async {
    try {
      final response = await dio.get<List<int>>(
        path,
        cancelToken: _cancelToken?.call(),
        options: Options(
          responseType: ResponseType.bytes,
          headers: const {'Accept': 'application/pdf, image/*, application/json'},
          extra: {RequestFlags.authenticated: authenticated, RequestFlags.owner: ?_owner},
          receiveTimeout: timeout,
        ),
      );
      return Uint8List.fromList(response.data ?? const []);
    } on DioException catch (error) {
      final response = error.response;
      final body = response?.data;
      if (response?.statusCode == null || body is! List<int>) throw ApiError.fromDioException(error);
      throw ApiError.fromResponse(
        response!.statusCode!,
        utf8.decode(body, allowMalformed: true),
        requestIdHeader: response.headers.value('x-request-id'),
      );
    }
  }

  /// Casts a decoded body to a JSON object or raises `INVALID_RESPONSE`.
  static Map<String, Object?> asJsonObject(Object? data) {
    if (data is Map) return data.map((key, value) => MapEntry(key.toString(), value));
    throw ApiError.invalidResponse('expected a JSON object');
  }
}
