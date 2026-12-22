part of 'tables.dart';

/// Server copies for offline use. Every row carries its owner ([userId]) and
/// tenant ([companyId]) in the primary key, so one user's download can never
/// be read or overwritten by another. Removed on sign-out and revocation.
mixin _CacheOwner on Table {
  TextColumn get userId => text()();
  TextColumn get companyId => text()();
}

/// Rows of one downloaded job package, replaced together with it.
mixin _PackagePart on Table, _CacheOwner {
  TextColumn get jobId => text()();

  /// Server id of the row, unique within the job.
  TextColumn get id => text()();
  IntColumn get sortOrder => integer().withDefault(const Constant(0))();

  /// The package object exactly as received.
  TextColumn get payloadJson => text()();

  @override
  Set<Column<Object>> get primaryKey => {userId, companyId, jobId, id};

  @override
  List<String> get customConstraints => [
        'FOREIGN KEY (user_id, company_id, job_id) REFERENCES cached_jobs (user_id, company_id, id) ON DELETE CASCADE',
      ];
}

/// Job header of `GET /field/jobs/{id}/package` (job, capture defaults, versions).
@DataClassName('CachedJob')
class CachedJobs extends Table with _CacheOwner {
  TextColumn get id => text()();
  TextColumn get jobNumber => text()();
  TextColumn get status => text()();
  IntColumn get packageVersion => integer()();
  IntColumn get materialVersion => integer()();

  /// Sent back as `If-None-Match`.
  TextColumn get etag => text().nullable()();
  TextColumn get payloadJson => text()();
  DateTimeColumn get generatedAt => dateTime()();

  /// Last time the server confirmed this copy (200 or 304).
  DateTimeColumn get checkedAt => dateTime()();

  /// Last time the content was downloaded.
  DateTimeColumn get fetchedAt => dateTime()();

  /// Newest package version the server mentioned in a list; newer than
  /// [packageVersion] means this copy is out of date.
  IntColumn get knownServerVersion => integer().nullable()();

  @override
  Set<Column<Object>> get primaryKey => {userId, companyId, id};
}

@DataClassName('CachedTask')
class CachedTasks extends Table with _CacheOwner, _PackagePart {
  TextColumn get code => text()();
  TextColumn get state => text()();
}

@DataClassName('CachedSlot')
class CachedSlots extends Table with _CacheOwner, _PackagePart {
  TextColumn get taskId => text()();
  TextColumn get state => text()();
}

@DataClassName('CachedEquipmentLine')
class CachedEquipmentLines extends Table with _CacheOwner, _PackagePart {}

/// Serials already on the job (offline duplicate pre-check, M12).
@DataClassName('CachedSerial')
class CachedSerials extends Table with _CacheOwner, _PackagePart {
  TextColumn get taskId => text()();
  TextColumn get value => text()();
}

@DataClassName('CachedIssue')
class CachedIssues extends Table with _CacheOwner, _PackagePart {
  TextColumn get taskId => text().nullable()();
}

@DataClassName('CachedSignature')
class CachedSignatures extends Table with _CacheOwner, _PackagePart {}

/// `GET /field/jobs/{id}/contacts`, stored only while the server permits it.
@DataClassName('CachedContacts')
class CachedContactSheets extends Table with _CacheOwner {
  TextColumn get jobId => text()();
  TextColumn get payloadJson => text()();
  DateTimeColumn get fetchedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {userId, companyId, jobId};
}

/// Last response of a list or aggregate (`home`, `jobs.today`, …).
@DataClassName('CachedFeed')
class CachedFeeds extends Table with _CacheOwner {
  TextColumn get key => text()();
  TextColumn get payloadJson => text()();
  DateTimeColumn get fetchedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {userId, companyId, key};
}

@DataClassName('CachedNotification')
class CachedNotifications extends Table with _CacheOwner {
  TextColumn get id => text()();
  TextColumn get category => text()();
  TextColumn get payloadJson => text()();
  DateTimeColumn get createdAt => dateTime()();

  /// Read on the server or on this device (the read receipt may still be queued).
  DateTimeColumn get readAt => dateTime().nullable()();
  DateTimeColumn get fetchedAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {userId, companyId, id};
}
