import '../network/api_client.dart';
import '../network/api_error.dart';
import 'models/field_feeds.dart';
import 'models/server_asset.dart';

/// Why a package was downloaded (`trigger`, field-app-1 §0.6).
enum PackageTrigger {
  assignmentPush('assignment_push'),
  jobOpened('job_opened'),
  prepareOffline('prepare_offline'),
  appStart('app_start');

  const PackageTrigger(this.wire);

  final String wire;
}

/// Answer to a conditional package download.
sealed class PackageDownload {
  const PackageDownload();
}

final class PackageNotModified extends PackageDownload {
  const PackageNotModified();
}

final class PackageBody extends PackageDownload {
  const PackageBody(this.json, this.etag);

  final Map<String, Object?> json;
  final String? etag;
}

/// Reads of the field API (`/field/*`). Writes go through the sync queue.
class FieldApi {
  FieldApi(this._client);

  final ApiClient _client;

  /// Runs [call], turning unreadable bodies into an `INVALID_RESPONSE` error.
  static Future<T> parse<T>(Future<Map<String, Object?>> Function() call, T Function(Map<String, Object?>) read) async {
    final json = await call();
    try {
      return read(json);
    } on FormatException catch (error) {
      throw ApiError.invalidResponse(error.message);
    } on TypeError {
      throw ApiError.invalidResponse();
    }
  }

  /// Own credentials and the app settings of the office.
  Future<Map<String, Object?>> me() => _client.getJson('/field/me');

  Future<Map<String, Object?>> home() => _client.getJson('/field/home');

  Future<Map<String, Object?>> jobs(JobScope scope, {String? query, String? cursor}) => _client.getJson(
        '/field/jobs',
        query: {'scope': scope.name, if (query != null && query.isNotEmpty) 'q': query, 'cursor': ?cursor},
      );

  Future<PackageDownload> package(String jobId, {required PackageTrigger trigger, String? etag}) async {
    final response = await _client.sendFull(
      'GET',
      '/field/jobs/$jobId/package',
      query: {'trigger': trigger.wire},
      headers: {'If-None-Match': ?etag},
      acceptStatuses: const {304},
    );
    if (response.statusCode == 304) return const PackageNotModified();
    final json = response.json;
    return PackageBody(json, response.headers['etag'] ?? json['etag'] as String?);
  }

  Future<Map<String, Object?>> contacts(String jobId) => _client.getJson('/field/jobs/$jobId/contacts');

  Future<List<AttemptHistoryItem>> taskHistory(String taskId) => parse(
        () => _client.getJson('/field/tasks/$taskId/history'),
        (json) => [for (final a in json['attempts'] as List) AttemptHistoryItem.fromJson(ApiClient.asJsonObject(a))],
      );

  Future<ServerAsset> asset(String assetId) =>
      parse(() => _client.getJson('/field/assets/$assetId'), ServerAsset.fromJson);

  Future<DuplicateCheck> duplicateCheck({required String taskId, required String value, String? slotId}) => parse(
        () => _client.getJson(
          '/field/serials/duplicate-check',
          query: {'taskId': taskId, 'value': value, 'slotId': ?slotId},
          timeout: const Duration(seconds: 5),
        ),
        DuplicateCheck.fromJson,
      );

  Future<Map<String, Object?>> notifications({int page = 1, int pageSize = 50}) =>
      _client.getJson('/field/notifications', query: {'category': 'all', 'page': page, 'pageSize': pageSize});

  /// `GET /field/time`: also anchors the server clock through the `Date` header.
  Future<bool> reachable() async {
    try {
      await _client.getJson('/field/time', timeout: const Duration(seconds: 5));
      return true;
    } on ApiError {
      return false;
    }
  }
}
