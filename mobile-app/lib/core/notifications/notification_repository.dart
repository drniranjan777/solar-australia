import 'dart:convert';

import 'package:drift/drift.dart';

import '../database/app_database.dart';
import '../field/field_api.dart';
import '../field/models/field_feeds.dart';
import '../field/user_scope.dart';
import '../network/json_reader.dart';
import '../sync/queue_kinds.dart';
import '../sync/sync_queue.dart';

/// Notifications of the signed-in user, kept for offline reading (M23).
class NotificationRepository {
  NotificationRepository({
    required this._api,
    required this._db,
    required this._queue,
    required this._scope,
    required this._clock,
  });

  final FieldApi _api;
  final AppDatabase _db;
  final SyncQueue _queue;
  final UserScope _scope;
  final DateTime Function() _clock;

  Expression<bool> _mine($CachedNotificationsTable n) =>
      n.userId.equals(_scope.userId) & n.companyId.equals(_scope.companyId);

  /// Newest first. Items read here stay read before the server knows.
  Stream<List<FieldNotification>> watch() => (_db.select(_db.cachedNotifications)
        ..where(_mine)
        ..orderBy([(n) => OrderingTerm(expression: n.createdAt, mode: OrderingMode.desc)]))
      .watch()
      .map((rows) => [
            for (final r in rows)
              FieldNotification.fromJson(jsonDecode(r.payloadJson) as Map<String, Object?>, readAt: r.readAt?.toUtc()),
          ]);

  /// When the list last came from the server; null before the first load.
  Future<DateTime?> lastFetchedAt() async {
    final column = _db.cachedNotifications.fetchedAt.max();
    final query = _db.selectOnly(_db.cachedNotifications)
      ..addColumns([column])
      ..where(_mine(_db.cachedNotifications));
    return (await query.getSingle()).read(column);
  }

  static const int pageSize = 50;

  Future<(List<FieldNotification>, List<Map<String, Object?>>)> _page(int page) =>
      FieldApi.parse(() => _api.notifications(page: page, pageSize: pageSize), (json) {
        final rows = json.objectList('items');
        return (rows.map(FieldNotification.fromJson).toList(), rows);
      });

  /// Loads the newest page and returns the items not seen on this device
  /// before. Throws `ApiError`; the stored list is kept then.
  Future<List<FieldNotification>> refresh() async {
    final (items, raw) = await _page(1);
    final now = _clock().toUtc();
    return _db.transaction(() async {
      final known = {for (final r in await (_db.select(_db.cachedNotifications)..where(_mine)).get()) r.id: r.readAt};
      // The server list replaces ours, except older pages loaded by [loadOlder]
      // and reads the server has not received yet.
      final oldest = items.length < pageSize ? null : items.last.createdAt.toUtc();
      await (_db.delete(_db.cachedNotifications)
            ..where((n) => oldest == null ? _mine(n) : _mine(n) & n.createdAt.isBiggerOrEqualValue(oldest)))
          .go();
      await _store(items, raw, known, now);
      return [for (final item in items) if (!known.containsKey(item.id)) item];
    });
  }

  /// Adds the page after the stored ones. Returns false when the server has no
  /// older items. Throws `ApiError`.
  Future<bool> loadOlder() async {
    final count = _db.cachedNotifications.id.count();
    final stored = await (_db.selectOnly(_db.cachedNotifications)
          ..addColumns([count])
          ..where(_mine(_db.cachedNotifications)))
        .map((row) => row.read(count) ?? 0)
        .getSingle();
    final (items, raw) = await _page(stored ~/ pageSize + 1);
    await _db.transaction(() async {
      final known = {for (final r in await (_db.select(_db.cachedNotifications)..where(_mine)).get()) r.id: r.readAt};
      await _store(items, raw, known, _clock().toUtc());
    });
    return items.length == pageSize;
  }

  Future<void> _store(
    List<FieldNotification> items,
    List<Map<String, Object?>> raw,
    Map<String, DateTime?> known,
    DateTime now,
  ) async {
    for (final (i, item) in items.indexed) {
      await _db.into(_db.cachedNotifications).insertOnConflictUpdate(CachedNotificationsCompanion.insert(
            userId: _scope.userId,
            companyId: _scope.companyId,
            id: item.id,
            category: item.category,
            payloadJson: jsonEncode(raw[i]),
            createdAt: item.createdAt.toUtc(),
            readAt: Value(item.readAt?.toUtc() ?? known[item.id]),
            fetchedAt: now,
          ));
    }
  }

  /// Marks one item read now and tells the server through the sync queue.
  Future<void> markRead(FieldNotification item) async {
    if (item.isRead) return;
    await _db.transaction(() async {
      final changed = await (_db.update(_db.cachedNotifications)
            ..where((n) => _mine(n) & n.id.equals(item.id) & n.readAt.isNull()))
          .write(CachedNotificationsCompanion(readAt: Value(_clock().toUtc())));
      if (changed > 0) await _enqueue('/field/notifications/${item.id}/read');
    });
  }

  Future<void> markAllRead() => _db.transaction(() async {
        final changed = await (_db.update(_db.cachedNotifications)..where((n) => _mine(n) & n.readAt.isNull()))
            .write(CachedNotificationsCompanion(readAt: Value(_clock().toUtc())));
        if (changed > 0) await _enqueue('/field/notifications/read-all');
      });

  Future<void> _enqueue(String path) => _queue.enqueue(
        userId: _scope.userId,
        companyId: _scope.companyId,
        draft: QueueItemDraft(
          kind: QueueKinds.notificationRead,
          label: 'Alert read',
          method: 'POST',
          path: path,
          priority: QueuePriority.notificationRead,
        ),
      );
}
