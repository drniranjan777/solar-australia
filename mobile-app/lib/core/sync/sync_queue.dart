import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../database/app_database.dart';

/// An item that must reach the server first; see [QueueDependencies].
@immutable
class QueueAfter {
  /// Waits until the item is acknowledged.
  const QueueAfter(this.itemId) : hard = true;

  /// Keeps the order only: released when the item is held, or when nothing but
  /// held items keeps it back.
  const QueueAfter.soft(this.itemId) : hard = false;

  final String itemId;
  final bool hard;
}

/// A write to send later. [payload] must be JSON-encodable.
@immutable
class QueueItemDraft {
  const QueueItemDraft({
    required this.kind,
    required this.label,
    required this.method,
    required this.path,
    this.id,
    this.payload,
    this.jobId,
    this.jobNumber,
    this.taskId,
    this.dependsOnId,
    this.after = const [],
    this.filePath,
    this.sha256,
    this.sizeBytes,
    this.capturedAt,
    this.priority = 100,
  });

  /// Client UUID of the record being sent, when it has one (captures, serials,
  /// check-ins). Generated otherwise.
  final String? id;
  final String kind;
  final String label;
  final String method;
  final String path;
  final Map<String, Object?>? payload;
  final String? jobId;
  final String? jobNumber;
  final String? taskId;
  final String? dependsOnId;
  final List<QueueAfter> after;
  final String? filePath;
  final String? sha256;
  final int? sizeBytes;
  final DateTime? capturedAt;
  final int priority;
}

/// Counts shown by the Sync centre, M03 sync row and the sign-out dialog.
@immutable
class QueueSummary {
  const QueueSummary({
    this.queued = 0,
    this.uploading = 0,
    this.failed = 0,
    this.held = 0,
    this.recentlySynced = 0,
    this.inReview = 0,
  });

  /// [blocked] are items that cannot go until a refused one is resolved
  /// ([SyncQueue.watchBlocked]): no retry sends them, so they need attention too.
  factory QueueSummary.fromItems(Iterable<QueueItem> items, {Set<String> blocked = const {}}) {
    var queued = 0, uploading = 0, failed = 0, held = 0, synced = 0, inReview = 0;
    for (final item in items) {
      if (blocked.contains(item.id) && item.state != QueueItemState.synced) {
        held++;
        continue;
      }
      switch (item.state) {
        case QueueItemState.queued:
          queued++;
        case QueueItemState.uploading:
          uploading++;
        case QueueItemState.failed:
          failed++;
        case QueueItemState.held:
          held++;
        case QueueItemState.synced:
          item.reviewReason == null ? synced++ : inReview++;
      }
    }
    return QueueSummary(queued: queued, uploading: uploading, failed: failed, held: held, recentlySynced: synced, inReview: inReview);
  }

  final int queued;
  final int uploading;
  final int failed;

  /// Refused by the server, or waiting for something it refused.
  final int held;
  final int recentlySynced;

  /// Received by the server but kept for restricted review ("Held for review").
  final int inReview;

  /// Items not yet acknowledged by the server.
  int get waiting => queued + uploading + failed + held;

  /// Still on their way: a retry can send them. Held items need a decision.
  int get sending => queued + uploading + failed;

  bool get isEmpty => waiting == 0;
}

/// Repository over the encrypted outbox tables.
class SyncQueue {
  SyncQueue(this._db, {Uuid? uuid, DateTime Function()? clock})
      : _uuid = uuid ?? const Uuid(),
        _clock = clock ?? DateTime.now;

  /// Synced items stay visible ("Recently synced") for this long.
  static const Duration syncedRetention = Duration(hours: 24);

  /// Sync log entries older than this are removed.
  static const Duration logRetention = Duration(days: 30);

  /// Longer than any lease taken, with room for small corrections of the
  /// device clock.
  static const Duration _longestLease = Duration(minutes: 5);

  /// Answers about an upload session that has ended. The API did not judge the
  /// photo itself.
  static const Set<String> closedUploadCodes = {'UPLOAD_EXPIRED', 'UPLOAD_CLOSED'};

  final AppDatabase _db;
  final Uuid _uuid;
  final DateTime Function() _clock;

  DateTime _now() => _clock().toUtc();

  $CaptureQueueItemsTable get _items => _db.captureQueueItems;

  /// Adds an item and returns its id (also its `Idempotency-Key`).
  ///
  /// With [replacePending], older unsent items of the same kind for the user
  /// are dropped first (used for "latest state wins" updates such as device
  /// permissions).
  Future<String> enqueue({
    required String userId,
    String? companyId,
    required QueueItemDraft draft,
    bool replacePending = false,
  }) async {
    final id = draft.id ?? _uuid.v4();
    final now = _now();
    await _db.transaction(() async {
      if (replacePending) {
        await (_db.delete(_items)
              ..where((q) =>
                  q.userId.equals(userId) &
                  q.kind.equals(draft.kind) &
                  q.state.isInValues(const [QueueItemState.queued, QueueItemState.failed])))
            .go();
      }
      await _db.into(_items).insert(
            CaptureQueueItemsCompanion.insert(
              id: id,
              userId: userId,
              companyId: Value(companyId),
              kind: draft.kind,
              label: draft.label,
              jobId: Value(draft.jobId),
              jobNumber: Value(draft.jobNumber),
              taskId: Value(draft.taskId),
              dependsOnId: Value(draft.dependsOnId),
              method: draft.method,
              path: draft.path,
              payloadJson: Value(draft.payload == null ? null : jsonEncode(draft.payload)),
              filePath: Value(draft.filePath),
              sha256: Value(draft.sha256),
              sizeBytes: Value(draft.sizeBytes),
              state: QueueItemState.queued,
              priority: Value(draft.priority),
              capturedAt: Value(draft.capturedAt?.toUtc()),
              createdAt: now,
              updatedAt: now,
            ),
          );
      for (final dependency in draft.after) {
        await _db.into(_db.queueDependencies).insert(
              QueueDependenciesCompanion.insert(
                itemId: id,
                dependsOnId: dependency.itemId,
                hard: Value(dependency.hard),
              ),
            );
      }
      await _log(userId: userId, itemId: id, event: 'enqueued');
    });
    return id;
  }

  Future<QueueItem?> findById(String id) =>
      (_db.select(_items)..where((q) => q.id.equals(id))).getSingleOrNull();

  Future<bool> isSynced(String id) async => (await findById(id))?.state == QueueItemState.synced;

  /// Common table expressions: `needs` pairs each item with those it must
  /// follow, `stuck` are the items that wait, directly or not, for a held one.
  static const String _stuck = '''
needs(item_id, needed_id) AS (
  SELECT item_id, depends_on_id FROM queue_dependencies WHERE hard = 1
  UNION
  SELECT id, depends_on_id FROM capture_queue_items WHERE depends_on_id IS NOT NULL
),
stuck(id) AS (
  SELECT n.item_id FROM needs n JOIN capture_queue_items p ON p.id = n.needed_id WHERE p.state = 'held'
  UNION
  SELECT n.item_id FROM needs n JOIN stuck s ON s.id = n.needed_id
)''';

  /// True while something this item depends on has not been sent yet. Items
  /// already purged were acknowledged long ago.
  ///
  /// A stuck item releases its soft dependants, or a report about refused
  /// evidence would wait for it for ever. It still holds them back while it also
  /// waits for something that is on its way (`moving`).
  static const Expression<bool> _isBlocked = CustomExpression<bool>('''
(EXISTS (SELECT 1 FROM queue_dependencies d JOIN capture_queue_items p ON p.id = d.depends_on_id
  WHERE d.item_id = capture_queue_items.id AND p.state <> 'synced' AND (d.hard = 1 OR p.state <> 'held' AND p.id NOT IN (
    WITH RECURSIVE $_stuck,
    moving(id) AS (
      SELECT n.item_id FROM needs n JOIN capture_queue_items w ON w.id = n.needed_id
        WHERE w.state NOT IN ('synced', 'held') AND w.id NOT IN (SELECT id FROM stuck)
      UNION
      SELECT n.item_id FROM needs n JOIN moving m ON m.id = n.needed_id
    )
    SELECT id FROM stuck WHERE id NOT IN (SELECT id FROM moving))))
OR EXISTS (SELECT 1 FROM capture_queue_items p WHERE p.id = capture_queue_items.depends_on_id AND p.state <> 'synced'))''');

  /// Items ready to send for [userId], highest priority and oldest first.
  /// Items waiting for another item are left out.
  ///
  /// [companyId] is the company the session is signed in to: evidence of
  /// another company waits until the user signs in there again.
  Future<List<QueueItem>> dueItems({required String userId, String? companyId, bool ignoreBackoff = false, int limit = 50}) {
    final now = _now();
    final query = _db.select(_items)
      ..where((q) {
        var condition = q.userId.equals(userId) &
            q.state.isInValues(const [QueueItemState.queued, QueueItemState.failed]) &
            _ofCompany(q, companyId) &
            _isBlocked.not();
        if (!ignoreBackoff) {
          condition = condition &
              (q.nextAttemptAt.isNull() |
                  q.nextAttemptAt.isSmallerOrEqualValue(now) |
                  // Failed "later than now": planned while the device date was ahead.
                  q.updatedAt.isBiggerThanValue(now));
        }
        return condition;
      })
      ..orderBy([
        (q) => OrderingTerm(expression: q.priority),
        (q) => OrderingTerm(expression: q.createdAt),
      ])
      ..limit(limit);
    return query.get();
  }

  static Expression<bool> _ofCompany($CaptureQueueItemsTable q, String? companyId) =>
      companyId == null ? const Constant(true) : q.companyId.isNull() | q.companyId.equals(companyId);

  /// Earliest scheduled retry among failed items, used to arm a timer. Items
  /// waiting for another item are left out: that one has to go first.
  Future<DateTime?> nextScheduledAttempt(String userId, {String? companyId}) async {
    final query = _db.select(_items)
      ..where((q) =>
          q.userId.equals(userId) &
          _ofCompany(q, companyId) &
          q.state.equalsValue(QueueItemState.failed) &
          q.nextAttemptAt.isNotNull() &
          _isBlocked.not())
      ..orderBy([(q) => OrderingTerm(expression: q.nextAttemptAt)])
      ..limit(1);
    final next = await query.getSingleOrNull();
    final now = _now();
    return next != null && next.updatedAt.isAfter(now) ? now : next?.nextAttemptAt;
  }

  /// True while items of this session are still on their way, including those
  /// that wait for another item.
  Future<bool> hasUnsent(String userId, {String? companyId}) async {
    final query = _db.select(_items)
      ..where((q) =>
          q.userId.equals(userId) &
          _ofCompany(q, companyId) &
          q.state.isInValues(const [QueueItemState.queued, QueueItemState.failed]))
      ..limit(1);
    return await query.getSingleOrNull() != null;
  }

  Future<void> markUploading(String id) => _update(
        id,
        CaptureQueueItemsCompanion(state: const Value(QueueItemState.uploading), updatedAt: Value(_now())),
      );

  /// Acknowledged. [reviewReason] is set when the server keeps the item for
  /// restricted review.
  Future<void> markSynced(String id, {String? reviewReason}) async {
    final now = _now();
    await _update(
      id,
      CaptureQueueItemsCompanion(
        state: const Value(QueueItemState.synced),
        progress: const Value(1),
        reviewReason: Value(reviewReason),
        syncedAt: Value(now),
        lastErrorCode: const Value(null),
        lastErrorMessage: const Value(null),
        nextAttemptAt: const Value(null),
        updatedAt: Value(now),
      ),
    );
    await _logFor(id, 'synced');
  }

  /// No connection: back to the queue, eligible as soon as the device is online.
  Future<void> markDeferred(String id, {required String code}) => _update(
        id,
        CaptureQueueItemsCompanion(
          state: const Value(QueueItemState.queued),
          lastErrorCode: Value(code),
          nextAttemptAt: const Value(null),
          updatedAt: Value(_now()),
        ),
      );

  /// A failed attempt; retried automatically at [nextAttemptAt].
  Future<void> markFailed(String id, {required String code, required String message, required DateTime nextAttemptAt}) async {
    await _db.transaction(() async {
      final item = await findById(id);
      if (item == null) return;
      await _update(
        id,
        CaptureQueueItemsCompanion(
          state: const Value(QueueItemState.failed),
          attempts: Value(item.attempts + 1),
          lastErrorCode: Value(code),
          lastErrorMessage: Value(message),
          nextAttemptAt: Value(nextAttemptAt.toUtc()),
          updatedAt: Value(_now()),
        ),
      );
      await _log(userId: item.userId, itemId: id, event: 'attempt_failed', code: code, message: message);
    });
  }

  /// Rejected by the server: kept for review, not retried automatically.
  Future<void> markHeld(String id, {required String code, required String message}) async {
    await _update(
      id,
      CaptureQueueItemsCompanion(
        state: const Value(QueueItemState.held),
        lastErrorCode: Value(code),
        lastErrorMessage: Value(message),
        nextAttemptAt: const Value(null),
        updatedAt: Value(_now()),
      ),
    );
    await _logFor(id, 'held', code: code, message: message);
  }

  /// Sends a held item again after the user resolved the reason.
  Future<void> requeueHeld(String id) => (_db.update(_items)
        ..where((q) => q.id.equals(id) & q.state.equalsValue(QueueItemState.held)))
      .write(CaptureQueueItemsCompanion(
        state: const Value(QueueItemState.queued),
        lastErrorCode: const Value(null),
        lastErrorMessage: const Value(null),
        updatedAt: Value(_now()),
      ));

  /// Items [id] waits for that the server refused: it cannot go without a
  /// resend or a replacement of them.
  Future<Set<String>> refusedBefore(String id) async {
    final rows = await (_db.select(_db.queueDependencies).join([
      innerJoin(_items, _items.id.equalsExp(_db.queueDependencies.dependsOnId)),
    ])
          ..where(_db.queueDependencies.itemId.equals(id) &
              _db.queueDependencies.hard.equals(true) &
              _items.state.equalsValue(QueueItemState.held)))
        .get();
    return {for (final row in rows) row.readTable(_db.queueDependencies).dependsOnId};
  }

  /// Those of [ids] that the server refused.
  Future<Set<String>> heldAmong(Iterable<String> ids) async {
    final rows =
        await (_db.select(_items)..where((q) => q.id.isIn(ids) & q.state.equalsValue(QueueItemState.held))).get();
    return {for (final row in rows) row.id};
  }

  /// Makes an unsent item wait for [add] instead of [drop].
  Future<void> replaceDependencies(String id, {required Iterable<String> drop, required Iterable<String> add}) =>
      _db.transaction(() async {
        await (_db.delete(_db.queueDependencies)..where((d) => d.itemId.equals(id) & d.dependsOnId.isIn(drop))).go();
        for (final other in add) {
          await _db.into(_db.queueDependencies).insert(
                QueueDependenciesCompanion.insert(itemId: id, dependsOnId: other),
                mode: InsertMode.insertOrIgnore,
              );
        }
      });

  /// Removes an item that was never sent. Returns false when it is being sent
  /// or already reached the server.
  Future<bool> cancelUnsent(String id) async {
    final removed = await (_db.delete(_items)
          ..where((q) =>
              q.id.equals(id) &
              q.state.isInValues(const [QueueItemState.queued, QueueItemState.failed, QueueItemState.held])))
        .go();
    return removed > 0;
  }

  /// Upload progress 0–1 of a media item.
  Future<void> setProgress(String id, double progress) =>
      _update(id, CaptureQueueItemsCompanion(progress: Value(progress.clamp(0, 1).toDouble()), updatedAt: Value(_now())));

  /// Starts (or restarts) the upload session of a media item.
  Future<void> startUpload(String id, {required String uploadId, required List<(int, int)> parts}) =>
      _db.transaction(() async {
        final current = await findById(id);
        if (current?.uploadId != uploadId) await clearUpload(id);
        await _update(id, CaptureQueueItemsCompanion(uploadId: Value(uploadId), updatedAt: Value(_now())));
        for (final (number, size) in parts) {
          await _db.into(_db.uploadParts).insert(
                UploadPartsCompanion.insert(
                  queueItemId: id,
                  partNumber: number,
                  sizeBytes: size,
                  state: UploadPartState.pending,
                  updatedAt: _now(),
                ),
                mode: InsertMode.insertOrIgnore,
              );
        }
      });

  Future<void> clearUpload(String id) => _db.transaction(() async {
        await (_db.delete(_db.uploadParts)..where((p) => p.queueItemId.equals(id))).go();
        await _update(id, const CaptureQueueItemsCompanion(uploadId: Value(null), progress: Value(0)));
      });

  Future<List<UploadPart>> uploadParts(String id) => (_db.select(_db.uploadParts)
        ..where((p) => p.queueItemId.equals(id))
        ..orderBy([(p) => OrderingTerm(expression: p.partNumber)]))
      .get();

  Future<void> markPartUploaded(String id, int partNumber, String? etag) =>
      (_db.update(_db.uploadParts)..where((p) => p.queueItemId.equals(id) & p.partNumber.equals(partNumber))).write(
        UploadPartsCompanion(state: const Value(UploadPartState.uploaded), etag: Value(etag), updatedAt: Value(_now())),
      );

  /// Lease held while the app is on screen, so the background task stays out
  /// of its way (two sessions refreshing one token would end the session).
  static String appLease(String userId) => 'app:$userId';

  /// Makes [owner] the only engine sending [userId]'s queue for [duration].
  /// Keeps the app and the background task from sending the same item twice.
  Future<bool> acquireLease(String userId, String owner, Duration duration) => _db.transaction(() async {
        assert(duration < _longestLease, 'a longer lease would count as left over');
        final now = _now();
        final current =
            await (_db.select(_db.syncLeases)..where((l) => l.userId.equals(userId))).getSingleOrNull();
        if (current != null && current.owner != owner && _isValid(current, now)) return false;
        await _db.into(_db.syncLeases).insertOnConflictUpdate(
              SyncLeasesCompanion.insert(userId: userId, owner: owner, expiresAt: now.add(duration)),
            );
        return true;
      });

  /// A lease further ahead than any can be was taken while the device date was
  /// wrong, by a process that was killed before it could give it back.
  static bool _isValid(SyncLease lease, DateTime now) =>
      lease.expiresAt.isAfter(now) && !lease.expiresAt.isAfter(now.add(_longestLease));

  /// True while some owner holds the lease [key].
  Future<bool> isLeased(String key) async {
    final lease = await (_db.select(_db.syncLeases)..where((l) => l.userId.equals(key))).getSingleOrNull();
    return lease != null && _isValid(lease, _now());
  }

  Future<void> releaseLease(String userId, String owner) =>
      (_db.delete(_db.syncLeases)..where((l) => l.userId.equals(userId) & l.owner.equals(owner))).go();

  /// "Retry now" from the Sync centre: makes a failed item due immediately.
  Future<void> retryNow(String id) => (_db.update(_items)
        ..where((q) => q.id.equals(id) & q.state.equalsValue(QueueItemState.failed)))
      .write(CaptureQueueItemsCompanion(nextAttemptAt: const Value(null), updatedAt: Value(_now())));

  /// Items left in `uploading` by an interrupted run go back to the queue.
  Future<void> recoverInterrupted(String userId) => (_db.update(_items)
        ..where((q) => q.userId.equals(userId) & q.state.equalsValue(QueueItemState.uploading)))
      .write(CaptureQueueItemsCompanion(
        state: const Value(QueueItemState.queued),
        nextAttemptAt: const Value(null),
        updatedAt: Value(_now()),
      ));

  /// Earlier versions held items after a failed connection, or when their upload
  /// session had ended. The API never refused those, so they are sent again.
  Future<void> releaseUnrefused(String userId) => (_db.update(_items)
        ..where((q) =>
            q.userId.equals(userId) &
            q.state.equalsValue(QueueItemState.held) &
            q.lastErrorCode.isIn(const ['BAD_CERTIFICATE', 'UNKNOWN', 'CANCELLED', ...closedUploadCodes])))
      .write(CaptureQueueItemsCompanion(
        state: const Value(QueueItemState.queued),
        lastErrorCode: const Value(null),
        lastErrorMessage: const Value(null),
        updatedAt: Value(_now()),
      ));

  /// Unsynced items plus those synced within [syncedRetention], newest first.
  Stream<List<QueueItem>> watchItems(String userId, {String? companyId}) {
    final cutoff = _now().subtract(syncedRetention);
    final query = _db.select(_items)
      ..where((q) =>
          q.userId.equals(userId) &
          _ofCompany(q, companyId) &
          (q.state.equalsValue(QueueItemState.synced).not() | q.syncedAt.isBiggerOrEqualValue(cutoff)))
      ..orderBy([(q) => OrderingTerm(expression: q.createdAt, mode: OrderingMode.desc)]);
    return query.watch();
  }

  Stream<QueueSummary> watchSummary(String userId) => watchItems(userId).map(QueueSummary.fromItems);

  /// Unsent items that wait, directly or not, for an item the server refused.
  Stream<Set<String>> watchBlocked(String userId) => _db
      .customSelect(
        '''
WITH RECURSIVE $_stuck
SELECT q.id AS id FROM capture_queue_items q JOIN stuck s ON s.id = q.id
  WHERE q.user_id = ?1 AND q.state IN ('queued', 'failed')''',
        variables: [Variable.withString(userId)],
        readsFrom: {_db.queueDependencies, _items},
      )
      .watch()
      .map((rows) => {for (final row in rows) row.read<String>('id')});

  /// Number of items not yet acknowledged (shown before sign-out).
  Future<int> pendingCount(String userId) async {
    final count = _items.id.count();
    final query = _db.selectOnly(_items)
      ..addColumns([count])
      ..where(_items.userId.equals(userId) & _items.state.equalsValue(QueueItemState.synced).not());
    return (await query.getSingle()).read(count) ?? 0;
  }

  /// Time of the last run that finished without connection problems.
  Stream<DateTime?> watchLastSuccessfulRun(String userId) {
    final log = _db.syncLog;
    final query = _db.select(log)
      ..where((l) => l.userId.equals(userId) & l.event.equals('run_completed'))
      ..orderBy([(l) => OrderingTerm(expression: l.id, mode: OrderingMode.desc)])
      ..limit(1);
    return query.watchSingleOrNull().map((entry) => entry?.at);
  }

  Future<void> recordRunCompleted(String userId, {required int synced, required int failed, required int held}) =>
      _log(userId: userId, event: 'run_completed', message: 'synced $synced, failed $failed, held $held');

  /// Housekeeping: drops synced items after the retention window and old log rows.
  Future<void> purge() async {
    final now = _now();
    await (_db.delete(_items)
          ..where((q) => q.state.equalsValue(QueueItemState.synced) & q.syncedAt.isSmallerThanValue(now.subtract(syncedRetention))))
        .go();
    await (_db.delete(_db.syncLog)..where((l) => l.at.isSmallerThanValue(now.subtract(logRetention)))).go();
  }

  Future<void> _update(String id, CaptureQueueItemsCompanion changes) =>
      (_db.update(_items)..where((q) => q.id.equals(id))).write(changes);

  Future<void> _logFor(String itemId, String event, {String? code, String? message}) async {
    final item = await findById(itemId);
    await _log(userId: item?.userId, itemId: itemId, event: event, code: code, message: message);
  }

  Future<void> _log({String? userId, String? itemId, required String event, String? code, String? message}) =>
      _db.into(_db.syncLog).insert(
            SyncLogCompanion.insert(
              at: _now(),
              userId: Value(userId),
              queueItemId: Value(itemId),
              event: event,
              code: Value(code),
              message: Value(message),
            ),
          );
}
