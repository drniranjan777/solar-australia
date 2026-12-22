import 'dart:convert';

import 'package:drift/drift.dart';

import '../../../core/capture/capture_service.dart';
import '../../../core/database/app_database.dart';
import '../../../core/field/local_evidence.dart';
import '../../../core/field/user_scope.dart';
import '../../../core/sync/queue_kinds.dart';
import '../../../core/sync/sync_queue.dart';
import '../../../core/time/site_time.dart';
import '../domain/set_aside.dart';

/// Takes a refused record out of the sync queue once another one took its
/// place. Nothing is deleted: the photo and its frozen details stay encrypted
/// on this device, and the step is written to the sync log and reported to the
/// server without the photo.
class SetAsideService {
  SetAsideService({
    required this._scope,
    required this._db,
    required this._queue,
    required this._clock,
    required this._appVersion,
  });

  static const String logEvent = 'set_aside';

  final UserScope _scope;
  final AppDatabase _db;
  final SyncQueue _queue;
  final DateTime Function() _clock;
  final String _appVersion;

  /// Returns false, changing nothing, when the record may not be set aside (any
  /// more): it was sent meanwhile, or its replacement was refused as well.
  /// [itemId] is the queue item of the photo or of its serial.
  Future<bool> setAside(String jobId, String itemId) async {
    try {
      return await _db.transaction(() async {
        // Decided on the current records, not on what the screen showed.
        final local = await LocalEvidenceStore(_db).loadJob(_scope, jobId);
        final option = setAsideOptions(local).where((o) => o.itemIds.contains(itemId)).firstOrNull;
        if (option == null) return false;
        final refusal = option.refusalCode;
        for (final id in option.itemIds) {
          if (await _queue.findById(id) != null && !await _queue.cancelUnsent(id)) throw const _Changed();
        }
        final now = _clock().toUtc();
        final capture = option.capture?.row;
        if (capture != null) {
          // The file name stays, so the original is kept and never purged.
          await (_db.update(_db.localCaptures)..where((c) => c.id.equals(capture.id)))
              .write(LocalCapturesCompanion(state: const Value(LocalCaptureState.discarded), updatedAt: Value(now)));
          await _report(capture);
        }
        if (option.serial case final serial?) {
          await (_db.update(_db.localSerials)..where((s) => s.id.equals(serial.id)))
              .write(LocalSerialsCompanion(state: const Value(LocalSerialState.withdrawn), updatedAt: Value(now)));
        }
        for (final id in option.itemIds) {
          await _db.into(_db.syncLog).insert(SyncLogCompanion.insert(
                at: now,
                event: logEvent,
                userId: Value(_scope.userId),
                queueItemId: Value(id),
                code: Value(refusal),
                message: const Value('Recorded again. The original is kept on this device.'),
              ));
        }
        return true;
      });
    } on _Changed {
      return false;
    }
  }

  Future<void> _report(LocalCapture capture) {
    final metadata = jsonDecode(capture.metadataJson) as Map<String, Object?>;
    return _queue.enqueue(
      userId: _scope.userId,
      companyId: _scope.companyId,
      draft: QueueItemDraft(
        kind: QueueKinds.captureEvent,
        label: '${capture.label} (set aside)',
        method: 'POST',
        path: '/field/tasks/${capture.taskId}/capture-events',
        payload: {
          'clientAssetId': capture.id,
          'type': 'discarded',
          'reason': DiscardReason.other.wire,
          'kind': capture.kind,
          'slotId': capture.slotId,
          'clientAttemptId': capture.attemptId,
          'sha256': capture.sha256,
          'deviceTime': isoWithOffset(_clock()),
          'deviceCapturedAt': metadata['deviceCapturedAt'],
          'fix': metadata['fix'],
          'appVersion': _appVersion,
        },
        jobId: capture.jobId,
        jobNumber: capture.jobNumber,
        taskId: capture.taskId,
        capturedAt: capture.capturedAt,
        priority: QueuePriority.captureEvent,
      ),
    );
  }
}

/// Rolls the transaction back.
class _Changed implements Exception {
  const _Changed();
}
