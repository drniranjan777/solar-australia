import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:flutter/foundation.dart';

import '../database/app_database.dart';
import '../network/api_error.dart';
import 'field_api.dart';
import 'models/field_feeds.dart';
import 'models/field_profile.dart';
import 'user_scope.dart';

/// Contents of a list or aggregate: the last copy on this device, then the
/// server's answer.
@immutable
class Feed<T> {
  const Feed({this.data, this.fetchedAt, this.error, this.refreshing = false});

  /// Newest known content; null when none was ever loaded.
  final T? data;

  /// When [data] came from the server ("Offline • updated {HH:mm}").
  final DateTime? fetchedAt;

  /// Why the last refresh failed, if it did.
  final ApiError? error;
  final bool refreshing;

  bool get isOffline => error?.isNetworkProblem ?? false;

  /// First load: nothing to show yet.
  bool get isLoading => data == null && refreshing;
}

/// Cached reads of `home`, job lists and contacts.
class FeedRepository {
  FeedRepository({required this._api, required this._db, required this._scope, required this._clock});

  final FieldApi _api;
  final AppDatabase _db;
  final UserScope _scope;
  final DateTime Function() _clock;

  static const String _profileKey = 'me';

  Stream<Feed<FieldProfile>> profile() => _feed(_profileKey, _api.me, FieldProfile.fromJson);

  /// Settings of the last profile saved on this device; empty before the first
  /// download.
  static Future<FieldAppSettings> savedSettings(AppDatabase db, UserScope scope) async {
    final row = await (db.select(db.cachedFeeds)
          ..where((f) =>
              f.userId.equals(scope.userId) & f.companyId.equals(scope.companyId) & f.key.equals(_profileKey)))
        .getSingleOrNull();
    if (row == null) return const FieldAppSettings();
    try {
      return FieldProfile.fromJson(jsonDecode(row.payloadJson) as Map<String, Object?>).settings;
    } on Object {
      return const FieldAppSettings();
    }
  }

  Stream<Feed<FieldHome>> home() => _feed('home', _api.home, FieldHome.fromJson);

  Stream<Feed<JobListPage>> jobs(JobScope scope) =>
      _feed('jobs.${scope.name}', () => _api.jobs(scope), JobListPage.fromJson);

  /// Server-side search or next page; not cached.
  Future<JobListPage> jobsPage(JobScope scope, {String? query, String? cursor}) =>
      FieldApi.parse(() => _api.jobs(scope, query: query, cursor: cursor), JobListPage.fromJson);

  /// Contacts of a job. The copy is dropped as soon as the server refuses it.
  Stream<Feed<JobContacts>> contacts(String jobId) async* {
    final table = _db.cachedContactSheets;
    Expression<bool> mine($CachedContactSheetsTable c) =>
        c.userId.equals(_scope.userId) & c.companyId.equals(_scope.companyId) & c.jobId.equals(jobId);
    final row = await (_db.select(table)..where(mine)).getSingleOrNull();
    yield* _load(
      cachedJson: row?.payloadJson,
      cachedAt: row?.fetchedAt,
      fetch: () => _api.contacts(jobId),
      parse: JobContacts.fromJson,
      save: (json, at) => _db.into(table).insertOnConflictUpdate(CachedContactSheetsCompanion.insert(
            userId: _scope.userId,
            companyId: _scope.companyId,
            jobId: jobId,
            payloadJson: json,
            fetchedAt: at,
          )),
      forget: () => (_db.delete(table)..where(mine)).go(),
    );
  }

  /// Cached read of any aggregate that may be shown offline. [key] names it
  /// within the user's data, e.g. `issue.{id}`.
  Stream<Feed<T>> read<T>(
    String key,
    Future<Map<String, Object?>> Function() fetch,
    T Function(Map<String, Object?>) parse,
  ) =>
      _feed(key, fetch, parse);

  Stream<Feed<T>> _feed<T>(
    String key,
    Future<Map<String, Object?>> Function() fetch,
    T Function(Map<String, Object?>) parse,
  ) async* {
    final table = _db.cachedFeeds;
    Expression<bool> mine($CachedFeedsTable f) =>
        f.userId.equals(_scope.userId) & f.companyId.equals(_scope.companyId) & f.key.equals(key);
    final row = await (_db.select(table)..where(mine)).getSingleOrNull();
    yield* _load(
      cachedJson: row?.payloadJson,
      cachedAt: row?.fetchedAt,
      fetch: fetch,
      parse: parse,
      save: (json, at) => _db.into(table).insertOnConflictUpdate(CachedFeedsCompanion.insert(
            userId: _scope.userId,
            companyId: _scope.companyId,
            key: key,
            payloadJson: json,
            fetchedAt: at,
          )),
      forget: () => (_db.delete(table)..where(mine)).go(),
    );
  }

  Stream<Feed<T>> _load<T>({
    required String? cachedJson,
    required DateTime? cachedAt,
    required Future<Map<String, Object?>> Function() fetch,
    required T Function(Map<String, Object?>) parse,
    required Future<void> Function(String json, DateTime at) save,
    required Future<void> Function() forget,
  }) async* {
    T? cached;
    if (cachedJson != null) {
      try {
        cached = parse(jsonDecode(cachedJson) as Map<String, Object?>);
      } on Object {
        // Written by another app version: reload it from the server.
        await forget();
      }
    }
    yield Feed(data: cached, fetchedAt: cached == null ? null : cachedAt, refreshing: true);
    try {
      Map<String, Object?> json = const {};
      final fresh = await FieldApi.parse(() async => json = await fetch(), parse);
      final at = _clock().toUtc();
      await save(jsonEncode(json), at);
      yield Feed(data: fresh, fetchedAt: at);
    } on ApiError catch (error) {
      if (error.statusCode == 403 || error.statusCode == 404) {
        await forget();
        cached = null;
      }
      yield Feed(data: cached, fetchedAt: cached == null ? null : cachedAt, error: error);
    }
  }
}
