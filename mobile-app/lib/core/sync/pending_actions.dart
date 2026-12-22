import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';

import '../database/app_database.dart';
import '../field/user_scope.dart';
import '../network/api_error.dart';
import 'field_actions.dart';

/// Sends actions that need a connection, with a client id that outlives the
/// app until the API has answered.
class PendingActionStore {
  PendingActionStore(this._db, {required this._clock});

  static const Uuid _uuid = Uuid();

  final AppDatabase _db;
  final DateTime Function() _clock;

  static Expression<bool> _matches($PendingActionsTable a, UserScope scope, FieldAction action, String subjectId) =>
      a.userId.equals(scope.userId) &
      a.companyId.equals(scope.companyId) &
      a.action.equals(action.name) &
      a.subjectId.equals(subjectId);

  /// Calls [send] with the client id of this action. The id is kept when the
  /// outcome is unknown (no answer, server trouble, app killed) and dropped as
  /// soon as the API accepted or refused the request.
  Future<T> run<T>(
    UserScope scope,
    FieldAction action,
    String subjectId,
    Future<T> Function(String clientId) send,
  ) async {
    assert(action.needsConnection, '${action.name} goes through the sync queue');
    final id = await _obtain(scope, action, subjectId);
    try {
      final result = await send(id);
      await _forget(scope, action, subjectId);
      return result;
    } on ApiError catch (error) {
      if (error.refusedByApi) await _forget(scope, action, subjectId);
      rethrow;
    }
  }

  /// Drops the client id of an action sent before [knownAt], for callers that
  /// have read its outcome from the server since. Returns whether there was one.
  Future<bool> settle(UserScope scope, FieldAction action, String subjectId, {required DateTime knownAt}) async {
    final settled = await (_db.delete(_db.pendingActions)
          ..where((a) => _matches(a, scope, action, subjectId) & a.createdAt.isSmallerThanValue(knownAt)))
        .go();
    return settled > 0;
  }

  /// True while an earlier attempt was sent and never answered. It may have arrived.
  Stream<bool> watchUnconfirmed(UserScope scope, FieldAction action, String subjectId) =>
      (_db.select(_db.pendingActions)..where((a) => _matches(a, scope, action, subjectId)))
          .watchSingleOrNull()
          .map((row) => row != null);

  Future<String> _obtain(UserScope scope, FieldAction action, String subjectId) => _db.transaction(() async {
        final row = await (_db.select(_db.pendingActions)..where((a) => _matches(a, scope, action, subjectId)))
            .getSingleOrNull();
        if (row != null) return row.id;
        final id = _uuid.v4();
        await _db.into(_db.pendingActions).insert(PendingActionsCompanion.insert(
              id: id,
              userId: scope.userId,
              companyId: scope.companyId,
              action: action.name,
              subjectId: subjectId,
              createdAt: _clock().toUtc(),
            ));
        return id;
      });

  Future<void> _forget(UserScope scope, FieldAction action, String subjectId) =>
      (_db.delete(_db.pendingActions)..where((a) => _matches(a, scope, action, subjectId))).go();
}
