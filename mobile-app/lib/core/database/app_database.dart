import 'package:drift/drift.dart';

import 'tables.dart';

export 'tables.dart';

part 'app_database.g.dart';

/// Encrypted offline store of the field app.
///
/// Schema changes: bump [schemaVersion], add a step to [_migrationSteps] and
/// export the schema (`dart run drift_dev make-migrations`) so the upgrade
/// path can be tested. Steps run in order, so a device several versions
/// behind upgrades through every intermediate schema.
@DriftDatabase(
  tables: [
    CachedJobs,
    CachedTasks,
    CachedSlots,
    CachedEquipmentLines,
    CachedSerials,
    CachedIssues,
    CachedSignatures,
    CachedContactSheets,
    CachedFeeds,
    CachedNotifications,
    LocalAttempts,
    LocalCaptures,
    LocalSerials,
    LocalCheckIns,
    LocalSiteReviews,
    LocalReports,
    LocalDocuments,
    PendingActions,
    CaptureQueueItems,
    QueueDependencies,
    SyncLeases,
    UploadParts,
    SyncLog,
  ],
)
class AppDatabase extends _$AppDatabase {
  AppDatabase(super.executor);

  @override
  int get schemaVersion => 3;

  /// `from` version → migration to `from + 1`.
  static final Map<int, Future<void> Function(Migrator m, AppDatabase db)> _migrationSteps = {
    1: _upgradeTo2,
    2: _upgradeTo3,
  };

  /// v2 (field capture): partitioned job packages and the local evidence
  /// tables. The v1 job cache was never written by a released build and is only
  /// a server copy, so it is recreated; the outbox is kept untouched.
  static Future<void> _upgradeTo2(Migrator m, AppDatabase db) async {
    await m.deleteTable('cached_tasks');
    await m.deleteTable('cached_jobs');
    final existing = {'capture_queue_items', 'upload_parts', 'sync_log', for (final t in db._addedInV3) t.actualTableName};
    for (final table in db.allTables) {
      if (!existing.contains(table.actualTableName)) await m.createTable(table);
    }
    await m.addColumn(db.captureQueueItems, db.captureQueueItems.reviewReason);
  }

  /// v3 (corrections, signatures, documents and hand-off): reports, chosen
  /// documents and unanswered online actions. Nothing existing changes.
  static Future<void> _upgradeTo3(Migrator m, AppDatabase db) async {
    for (final table in db._addedInV3) {
      await m.createTable(table);
    }
    await db._createIndexes();
    await db._createTriggers();
  }

  List<TableInfo<Table, Object?>> get _addedInV3 => [localReports, localDocuments, pendingActions];

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) async {
          await m.createAll();
          await _createIndexes();
          await _createTriggers();
        },
        onUpgrade: (m, from, to) async {
          if (from > to) {
            throw StateError('Database schema $from is newer than this app ($to).');
          }
          for (var version = from; version < to; version++) {
            final step = _migrationSteps[version];
            if (step == null) {
              throw StateError('No migration from schema $version to ${version + 1}.');
            }
            await step(m, this);
          }
        },
        beforeOpen: (details) async {
          await customStatement('PRAGMA foreign_keys = ON');
        },
      );

  Future<void> _createIndexes() async {
    await customStatement(
      'CREATE INDEX IF NOT EXISTS idx_queue_user_state ON capture_queue_items (user_id, state, next_attempt_at)',
    );
    for (final table in const ['cached_slots', 'cached_serials']) {
      await customStatement('CREATE INDEX IF NOT EXISTS idx_${table}_task ON $table (user_id, company_id, task_id)');
    }
    for (final table in const ['local_attempts', 'local_captures', 'local_serials', 'local_check_ins', 'local_site_reviews', 'local_reports', 'local_documents']) {
      await customStatement('CREATE INDEX IF NOT EXISTS idx_${table}_job ON $table (user_id, company_id, job_id)');
    }
    await customStatement('CREATE INDEX IF NOT EXISTS idx_queue_dependency ON queue_dependencies (depends_on_id)');
    await customStatement('CREATE INDEX IF NOT EXISTS idx_sync_log_at ON sync_log (at)');
  }

  /// Evidence metadata is immutable from the shutter onwards (BRD p9).
  Future<void> _createTriggers() async {
    await customStatement('''
CREATE TRIGGER IF NOT EXISTS trg_local_captures_frozen
BEFORE UPDATE OF id, user_id, company_id, job_id, task_id, slot_id, kind, metadata_json, sha256, size_bytes, captured_at
ON local_captures
WHEN OLD.id IS NOT NEW.id OR OLD.user_id IS NOT NEW.user_id OR OLD.company_id IS NOT NEW.company_id
  OR OLD.job_id IS NOT NEW.job_id OR OLD.task_id IS NOT NEW.task_id OR OLD.slot_id IS NOT NEW.slot_id
  OR OLD.kind IS NOT NEW.kind OR OLD.metadata_json IS NOT NEW.metadata_json OR OLD.sha256 IS NOT NEW.sha256
  OR OLD.size_bytes IS NOT NEW.size_bytes OR OLD.captured_at IS NOT NEW.captured_at
BEGIN SELECT RAISE(ABORT, 'capture metadata is immutable'); END''');
    await customStatement('''
CREATE TRIGGER IF NOT EXISTS trg_local_check_ins_frozen
BEFORE UPDATE OF payload_json, captured_at ON local_check_ins
WHEN OLD.payload_json IS NOT NEW.payload_json OR OLD.captured_at IS NOT NEW.captured_at
BEGIN SELECT RAISE(ABORT, 'check-in record is immutable'); END''');
    await customStatement('''
CREATE TRIGGER IF NOT EXISTS trg_local_documents_frozen
BEFORE UPDATE OF id, user_id, company_id, job_id, file_name, mime_type, sha256, size_bytes ON local_documents
WHEN OLD.id IS NOT NEW.id OR OLD.user_id IS NOT NEW.user_id OR OLD.company_id IS NOT NEW.company_id
  OR OLD.job_id IS NOT NEW.job_id OR OLD.file_name IS NOT NEW.file_name OR OLD.mime_type IS NOT NEW.mime_type
  OR OLD.sha256 IS NOT NEW.sha256 OR OLD.size_bytes IS NOT NEW.size_bytes
BEGIN SELECT RAISE(ABORT, 'a chosen document is immutable'); END''');
  }

  /// Server copies, safe to remove at any time. Children of [cachedJobs] go with it.
  List<TableInfo<Table, Object?>> get _serverCopies => [cachedJobs, cachedContactSheets, cachedFeeds, cachedNotifications];

  /// Removes downloaded job data (on sign-out, revocation or when another user
  /// signs in). Captures, serials, check-ins and the outbox are kept: they
  /// belong to their user and are only readable after that user signs in again.
  Future<void> clearJobCache({String? exceptUserId}) async {
    await transaction(() async {
      for (final table in _serverCopies) {
        await customUpdate(
          'DELETE FROM ${table.actualTableName}${exceptUserId == null ? '' : ' WHERE user_id <> ?'}',
          variables: [if (exceptUserId != null) Variable.withString(exceptUserId)],
          updates: {table, if (table == cachedJobs) ...packageParts},
          updateKind: UpdateKind.delete,
        );
      }
    });
  }

  /// Tables holding the lists of a package, deleted with their job.
  List<TableInfo<Table, Object?>> get packageParts =>
      [cachedTasks, cachedSlots, cachedEquipmentLines, cachedSerials, cachedIssues, cachedSignatures];
}
