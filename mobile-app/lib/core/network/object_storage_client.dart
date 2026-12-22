import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import 'api_error.dart';

/// Sends file parts to, and reads documents from, presigned storage URLs.
///
/// Uses its own HTTP client: API tokens and device headers must never reach
/// the storage host, and URLs are never logged (they are credentials).
class ObjectStorageClient {
  ObjectStorageClient({HttpClientAdapter? adapter, Duration timeout = const Duration(minutes: 5)})
      : _dio = Dio(BaseOptions(
          connectTimeout: const Duration(seconds: 20),
          sendTimeout: timeout,
          receiveTimeout: const Duration(minutes: 1),
          responseType: ResponseType.plain,
        )) {
    if (adapter != null) _dio.httpClientAdapter = adapter;
  }

  final Dio _dio;
  CancelToken _cancel = CancelToken();

  /// Stops uploads under way; the caller sees them as cancelled.
  void cancelUploads() {
    _cancel.cancel();
    _cancel = CancelToken();
  }

  /// Sends [bytes] and returns the ETag of the stored part.
  Future<String?> put(
    String url, {
    required Uint8List bytes,
    Map<String, String> headers = const {},
    void Function(int sent)? onProgress,
  }) async {
    try {
      final response = await _dio.put<Object?>(
        url,
        data: bytes,
        cancelToken: _cancel,
        options: Options(headers: {Headers.contentLengthHeader: bytes.length, ...headers}),
        onSendProgress: onProgress == null ? null : (sent, _) => onProgress(sent),
      );
      return response.headers.value('etag');
    } on DioException catch (error) {
      throw ApiError.fromDioException(error);
    }
  }

  /// Reads a file into memory (a design or job document).
  Future<Uint8List> get(String url) async {
    try {
      final response = await _dio.get<List<int>>(url, options: Options(responseType: ResponseType.bytes));
      return Uint8List.fromList(response.data ?? const []);
    } on DioException catch (error) {
      throw ApiError.fromDioException(error);
    }
  }

  void close() => _dio.close();
}
