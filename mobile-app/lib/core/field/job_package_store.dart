import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:flutter/foundation.dart';

import '../database/app_database.dart';
import '../database/watch_tables.dart';
import '../network/json_reader.dart';
import 'models/job_package.dart';
import 'user_scope.dart';

/// A downloaded package and how fresh it is.
@immutable
class StoredPackage {
  const StoredPackage({
    required this.package,
    required this.fetchedAt,
    required this.checkedAt,
    this.etag,
    this.knownServerVersion,
  });

  final JobPackage package;
  final String? etag;

  /// When this content was downloaded.
  final DateTime fetchedAt;

  /// When the server last confirmed it ("Updated {HH:mm}").
  final DateTime checkedAt;
  final int? knownServerVersion;

  /// The server has mentioned a newer version than the one stored here.
  bool get isStale => (knownServerVersion ?? 0) > package.packageVersion;
}

/// Offline copy of job packages, split into rows per task, slot, equipment
/// line, serial, issue and signature, partitioned by user and company.
class JobPackageStore {
  JobPackageStore(this._db);

  final AppDatabase _db;

  static const List<String> _listKeys = ['equipment', 'tasks', 'knownSerials', 'myIssues', 'signatures'];

  List<TableInfo<Table, Object?>> get _tables => [_db.cachedJobs, ..._db.packageParts];

  /// Replaces the stored package in one transaction. [json] must already have
  /// been read successfully with [JobPackage.fromJson].
  Future<void> save(UserScope scope, Map<String, Object?> json, {String? etag, required DateTime now}) async {
    final job = json.requireObject('job');
    final jobId = job.requireString('jobId');
    final header = {for (final e in json.entries) if (!_listKeys.contains(e.key)) e.key: e.value};
    final at = now.toUtc();
    await _db.transaction(() async {
      // Children go with their job (ON DELETE CASCADE).
      await _deleteJob(scope, jobId);
      await _db.into(_db.cachedJobs).insert(CachedJobsCompanion.insert(
            userId: scope.userId,
            companyId: scope.companyId,
            id: jobId,
            jobNumber: job.requireString('jobNumber'),
            status: job.requireString('status'),
            packageVersion: json.requireInt('packageVersion'),
            materialVersion: json.requireInt('materialVersion'),
            etag: Value(etag),
            payloadJson: jsonEncode(header),
            generatedAt: json.requireDateTime('generatedAt').toUtc(),
            checkedAt: at,
            fetchedAt: at,
          ));
      await _db.batch((batch) {
        for (final (i, task) in json.objectList('tasks').indexed) {
          final taskId = task.requireString('taskId');
          batch.insert(
            _db.cachedTasks,
            CachedTasksCompanion.insert(
              userId: scope.userId,
              companyId: scope.companyId,
              jobId: jobId,
              id: taskId,
              sortOrder: Value(i),
              code: task.requireString('code'),
              state: task.optString('state') ?? '',
              payloadJson: jsonEncode({...task}..remove('slots')),
            ),
          );
          for (final (j, slot) in task.objectList('slots').indexed) {
            batch.insert(
              _db.cachedSlots,
              CachedSlotsCompanion.insert(
                userId: scope.userId,
                companyId: scope.companyId,
                jobId: jobId,
                id: slot.requireString('slotId'),
                sortOrder: Value(j),
                taskId: taskId,
                state: slot.optString('state') ?? '',
                payloadJson: jsonEncode(slot),
              ),
            );
          }
        }
        for (final (i, line) in json.objectList('equipment').indexed) {
          batch.insert(
            _db.cachedEquipmentLines,
            CachedEquipmentLinesCompanion.insert(
              userId: scope.userId,
              companyId: scope.companyId,
              jobId: jobId,
              id: line.requireString('equipmentLineId'),
              sortOrder: Value(i),
              payloadJson: jsonEncode(line),
            ),
          );
        }
        for (final (i, serial) in json.objectList('knownSerials').indexed) {
          batch.insert(
            _db.cachedSerials,
            CachedSerialsCompanion.insert(
              userId: scope.userId,
              companyId: scope.companyId,
              jobId: jobId,
              id: '$i',
              sortOrder: Value(i),
              taskId: serial.requireString('taskId'),
              value: serial.requireString('value'),
              payloadJson: jsonEncode(serial),
            ),
          );
        }
        for (final (i, issue) in json.objectList('myIssues').indexed) {
          batch.insert(
            _db.cachedIssues,
            CachedIssuesCompanion.insert(
              userId: scope.userId,
              companyId: scope.companyId,
              jobId: jobId,
              id: issue.requireString('issueId'),
              sortOrder: Value(i),
              taskId: Value(issue.optString('taskId')),
              payloadJson: jsonEncode(issue),
            ),
          );
        }
        for (final (i, signature) in json.objectList('signatures').indexed) {
          batch.insert(
            _db.cachedSignatures,
            CachedSignaturesCompanion.insert(
              userId: scope.userId,
              companyId: scope.companyId,
              jobId: jobId,
              id: signature.requireString('requestId'),
              sortOrder: Value(i),
              payloadJson: jsonEncode(signature),
            ),
          );
        }
      });
    });
  }

  /// The server confirmed the stored copy (304).
  Future<void> markChecked(UserScope scope, String jobId, DateTime now) =>
      (_db.update(_db.cachedJobs)..where((j) => _owned(j, scope) & j.id.equals(jobId))).write(
        CachedJobsCompanion(checkedAt: Value(now.toUtc()), knownServerVersion: const Value(null)),
      );

  /// Versions seen in a job list; a higher one marks the stored copy stale.
  Future<void> recordServerVersions(UserScope scope, Map<String, int> versions) => _db.transaction(() async {
        for (final MapEntry(key: jobId, value: version) in versions.entries) {
          await (_db.update(_db.cachedJobs)
                ..where((j) => _owned(j, scope) & j.id.equals(jobId) & j.packageVersion.isSmallerThanValue(version)))
              .write(CachedJobsCompanion(knownServerVersion: Value(version)));
        }
      });

  Future<void> remove(UserScope scope, String jobId) => _db.transaction(() async {
        await _deleteJob(scope, jobId);
        await (_db.delete(_db.cachedContactSheets)
              ..where((c) => c.userId.equals(scope.userId) & c.companyId.equals(scope.companyId) & c.jobId.equals(jobId)))
            .go();
      });

  Future<String?> etag(UserScope scope, String jobId) async => (await _row(scope, jobId))?.etag;

  Future<StoredPackage?> load(UserScope scope, String jobId) async {
    final row = await _row(scope, jobId);
    if (row == null) return null;
    final slots = <String, List<Object?>>{};
    for (final slot in await _part(_db.cachedSlots, scope, jobId)) {
      slots.putIfAbsent(slot.read<String>('task_id'), () => []).add(jsonDecode(slot.read<String>('payload_json')));
    }
    Future<List<Object?>> list(TableInfo<Table, Object?> table) async =>
        [for (final r in await _part(table, scope, jobId)) jsonDecode(r.read<String>('payload_json'))];
    final json = {
      ...jsonDecode(row.payloadJson) as Map<String, Object?>,
      'tasks': [
        for (final task in await _part(_db.cachedTasks, scope, jobId))
          {
            ...jsonDecode(task.read<String>('payload_json')) as Map<String, Object?>,
            'slots': slots[task.read<String>('id')] ?? const <Object?>[],
          },
      ],
      'equipment': await list(_db.cachedEquipmentLines),
      'knownSerials': await list(_db.cachedSerials),
      'myIssues': await list(_db.cachedIssues),
      'signatures': await list(_db.cachedSignatures),
    };
    return StoredPackage(
      package: JobPackage.fromJson(json),
      etag: row.etag,
      fetchedAt: row.fetchedAt,
      checkedAt: row.checkedAt,
      knownServerVersion: row.knownServerVersion,
    );
  }

  Stream<StoredPackage?> watch(UserScope scope, String jobId) =>
      watchTables(_db, _tables, () => load(scope, jobId));

  /// Job id → stored version and staleness, for "Saved offline" labels.
  Stream<Map<String, SavedPackageInfo>> watchSaved(UserScope scope) =>
      (_db.select(_db.cachedJobs)..where((j) => _owned(j, scope))).watch().map((rows) => {
            for (final r in rows)
              r.id: SavedPackageInfo(
                packageVersion: r.packageVersion,
                checkedAt: r.checkedAt,
                isStale: (r.knownServerVersion ?? 0) > r.packageVersion,
              ),
          });

  Future<Set<String>> savedIds(UserScope scope) async =>
      {for (final r in await (_db.select(_db.cachedJobs)..where((j) => _owned(j, scope))).get()) r.id};

  Expression<bool> _owned($CachedJobsTable j, UserScope scope) =>
      j.userId.equals(scope.userId) & j.companyId.equals(scope.companyId);

  Future<CachedJob?> _row(UserScope scope, String jobId) =>
      (_db.select(_db.cachedJobs)..where((j) => _owned(j, scope) & j.id.equals(jobId))).getSingleOrNull();

  Future<void> _deleteJob(UserScope scope, String jobId) =>
      (_db.delete(_db.cachedJobs)..where((j) => _owned(j, scope) & j.id.equals(jobId))).go();

  /// Rows of one package list in their original order.
  Future<List<QueryRow>> _part(TableInfo<Table, Object?> table, UserScope scope, String jobId) => _db.customSelect(
        'SELECT * FROM ${table.actualTableName} WHERE user_id = ? AND company_id = ? AND job_id = ? ORDER BY sort_order',
        variables: [
          Variable.withString(scope.userId),
          Variable.withString(scope.companyId),
          Variable.withString(jobId),
        ],
        readsFrom: {table},
      ).get();
}

@immutable
class SavedPackageInfo {
  const SavedPackageInfo({required this.packageVersion, required this.checkedAt, required this.isStale});

  final int packageVersion;
  final DateTime checkedAt;
  final bool isStale;
}
