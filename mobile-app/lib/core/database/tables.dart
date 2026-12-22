import 'package:drift/drift.dart';

part 'cache_tables.dart';
part 'local_tables.dart';

/// Lifecycle of an offline queue item (M13 states).
enum QueueItemState {
  /// Waiting for a connection or its next attempt.
  queued,

  /// Being sent now.
  uploading,

  /// Acknowledged by the server.
  synced,

  /// Last attempt failed; retried with backoff.
  failed,

  /// Rejected by the server; kept for review and never retried automatically.
  held,
}

/// State of one part of a multipart upload.
enum UploadPartState { pending, uploaded }

/// Durable outbox: every write made offline (consents, device updates and,
/// from Phase 4, captures) waits here until the server acknowledges it.
/// Items are bound to the user who created them and survive sign-out.
@DataClassName('QueueItem')
class CaptureQueueItems extends Table {
  /// Client id (UUID v4); also sent as the `Idempotency-Key`.
  TextColumn get id => text()();
  TextColumn get userId => text()();
  TextColumn get companyId => text().nullable()();

  /// Handler key, e.g. `consent.location_notice`.
  TextColumn get kind => text()();

  /// Display label for the Sync centre.
  TextColumn get label => text()();
  TextColumn get jobId => text().nullable()();
  TextColumn get jobNumber => text().nullable()();
  TextColumn get taskId => text().nullable()();

  /// Item that must sync first (e.g. the asset before its serial).
  TextColumn get dependsOnId => text().nullable()();
  TextColumn get method => text()();
  TextColumn get path => text()();
  TextColumn get payloadJson => text().nullable()();

  /// Encrypted file for media items.
  TextColumn get filePath => text().nullable()();
  TextColumn get sha256 => text().nullable()();
  IntColumn get sizeBytes => integer().nullable()();
  TextColumn get state => textEnum<QueueItemState>()();
  IntColumn get attempts => integer().withDefault(const Constant(0))();
  DateTimeColumn get nextAttemptAt => dateTime().nullable()();
  TextColumn get lastErrorCode => text().nullable()();
  TextColumn get lastErrorMessage => text().nullable()();

  /// Set when the server acknowledged the item but keeps it for restricted
  /// review (HTTP 202, e.g. `job_version_changed`): shown as "Held for review".
  TextColumn get reviewReason => text().nullable()();

  /// Upload progress 0–1 for media items.
  RealColumn get progress => real().withDefault(const Constant(0))();

  /// Server upload session for resumable uploads.
  TextColumn get uploadId => text().nullable()();

  /// Lower numbers go first.
  IntColumn get priority => integer().withDefault(const Constant(100))();

  /// Original capture time (never changed by retries).
  DateTimeColumn get capturedAt => dateTime().nullable()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get updatedAt => dateTime()();
  DateTimeColumn get syncedAt => dateTime().nullable()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

/// Items that must reach the server before [itemId].
///
/// A hard dependency must be acknowledged. A soft dependency only fixes the
/// order: the item waits while it is pending, but is released when it is held,
/// so one rejected arrival never strands the evidence behind it.
@DataClassName('QueueDependency')
class QueueDependencies extends Table {
  TextColumn get itemId => text().references(CaptureQueueItems, #id, onDelete: KeyAction.cascade)();
  TextColumn get dependsOnId => text()();
  BoolColumn get hard => boolean().withDefault(const Constant(true))();

  @override
  Set<Column<Object>> get primaryKey => {itemId, dependsOnId};
}

/// Which engine (foreground app or background task) is sending a user's queue.
@DataClassName('SyncLease')
class SyncLeases extends Table {
  TextColumn get userId => text()();
  TextColumn get owner => text()();
  DateTimeColumn get expiresAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {userId};
}

/// Parts of a resumable upload.
@DataClassName('UploadPart')
class UploadParts extends Table {
  TextColumn get queueItemId => text().references(CaptureQueueItems, #id, onDelete: KeyAction.cascade)();
  IntColumn get partNumber => integer()();
  IntColumn get sizeBytes => integer()();
  TextColumn get etag => text().nullable()();
  TextColumn get state => textEnum<UploadPartState>()();
  IntColumn get attempts => integer().withDefault(const Constant(0))();
  DateTimeColumn get updatedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {queueItemId, partNumber};
}

/// Append-only record of sync activity (support diagnostics and "last sync").
@DataClassName('SyncLogEntry')
class SyncLog extends Table {
  @override
  String get tableName => 'sync_log';

  IntColumn get id => integer().autoIncrement()();
  DateTimeColumn get at => dateTime()();
  TextColumn get userId => text().nullable()();
  TextColumn get queueItemId => text().nullable()();

  /// `enqueued`, `attempt_failed`, `synced`, `held`, `run_completed`, …
  TextColumn get event => text()();
  TextColumn get code => text().nullable()();
  TextColumn get message => text().nullable()();
}
