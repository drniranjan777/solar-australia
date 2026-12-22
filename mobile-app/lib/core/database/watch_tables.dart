import 'dart:async';

import 'package:drift/drift.dart';

import 'app_database.dart';

/// Emits [load] now and again after every change to [tables]. Used for reads
/// assembled from several tables.
///
/// Listens before the first load, so a change made meanwhile is not missed.
/// Changes during a load lead to one more load.
Stream<T> watchTables<T>(AppDatabase db, List<TableInfo<Table, Object?>> tables, Future<T> Function() load) {
  late final StreamController<T> out;
  StreamSubscription<void>? updates;
  var loading = false;
  var again = false;

  Future<void> reload() async {
    if (loading) {
      again = true;
      return;
    }
    loading = true;
    do {
      again = false;
      try {
        final value = await load();
        if (updates != null) out.add(value);
      } catch (error, stackTrace) {
        if (updates != null) out.addError(error, stackTrace);
      }
    } while (again && updates != null);
    loading = false;
  }

  out = StreamController<T>(
    onListen: () {
      updates = db.tableUpdates(TableUpdateQuery.onAllTables(tables)).listen((_) => unawaited(reload()));
      unawaited(reload());
    },
    onCancel: () {
      final active = updates;
      updates = null;
      return active?.cancel();
    },
  );
  return out.stream;
}
