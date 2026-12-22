import 'dart:convert';

import 'package:drift/drift.dart';

import '../../capture/local_work_store.dart';
import '../../database/app_database.dart';
import '../../network/api_error.dart';
import '../../network/json_reader.dart';
import 'api_outcome.dart';

/// `check_in`: keeps the server's evaluation of the arrival.
class CheckInHandler extends RecordingHandler {
  CheckInHandler(super.client, this._db, this._clock);

  final AppDatabase _db;
  final DateTime Function() _clock;

  @override
  Future<String?> onAccepted(QueueItem item, Map<String, Object?> response) async {
    await (_db.update(_db.localCheckIns)..where((c) => c.id.equals(item.id))).write(LocalCheckInsCompanion(
      resultJson: Value(jsonEncode(response)),
      serverAccepted: Value(response.optBool('accepted')),
      acknowledgedAt: Value(_clock().toUtc()),
    ));
    return null;
  }
}

/// `site_review`: keeps the REQ reference.
class SiteReviewHandler extends RecordingHandler {
  SiteReviewHandler(super.client, this._db, this._clock);

  final AppDatabase _db;
  final DateTime Function() _clock;

  @override
  Future<String?> onAccepted(QueueItem item, Map<String, Object?> response) async {
    await (_db.update(_db.localSiteReviews)..where((r) => r.id.equals(item.id))).write(LocalSiteReviewsCompanion(
      reference: Value(response.optString('reference')),
      status: Value(response.optString('status')),
      acknowledgedAt: Value(_clock().toUtc()),
    ));
    return null;
  }
}

/// `attempt`: keeps the server attempt id needed to submit it.
class AttemptHandler extends RecordingHandler {
  AttemptHandler(super.client, this._work);

  final LocalWorkStore _work;

  @override
  Future<String?> onAccepted(QueueItem item, Map<String, Object?> response) async {
    await _work.recordServerAttempt(
      item.id,
      serverAttemptId: response.requireString('attemptId'),
      attemptNo: response.optInt('attemptNo'),
    );
    return null;
  }
}

/// `attempt_submit`: sent after every capture and serial of the attempt.
class AttemptSubmitHandler extends RecordingHandler {
  AttemptSubmitHandler(super.client, this._work);

  final LocalWorkStore _work;

  @override
  Future<String> pathOf(QueueItem item) async {
    final clientId = (jsonDecode(item.payloadJson!) as Map<String, Object?>).requireString('clientAttemptId');
    final serverId = (await _work.attempt(clientId))?.serverAttemptId;
    if (serverId == null) {
      throw const ApiError(
        kind: ApiErrorKind.client,
        code: 'ATTEMPT_UNKNOWN',
        message: 'The evidence of this attempt is not on the server yet.',
      );
    }
    return item.path.replaceFirst('{attemptId}', serverId);
  }

  /// The attempt is named by the path.
  @override
  Map<String, Object?>? bodyOf(QueueItem item) => super.bodyOf(item)?..remove('clientAttemptId');

  @override
  Future<String?> onAccepted(QueueItem item, Map<String, Object?> response) async => null;
}

/// `serial`: registers the value read from an uploaded frame. A refused
/// duplicate is kept with the record the server disclosed, so M12 can show it.
class SerialHandler extends RecordingHandler {
  SerialHandler(super.client, this._db, this._clock);

  final AppDatabase _db;
  final DateTime Function() _clock;

  @override
  Future<String?> onAccepted(QueueItem item, Map<String, Object?> response) async {
    final status = response.optString('status');
    final restricted = response.optString('restrictedReason');
    final duplicate = status == 'duplicate';
    final existing = response.optObject('duplicateOf');
    await _write(
      item.id,
      LocalSerialsCompanion(
        state: Value(duplicate
            ? LocalSerialState.duplicate
            : restricted != null
                ? LocalSerialState.restricted
                : LocalSerialState.received),
        serverSerialId: Value(response.requireString('serialId')),
        serverStatus: Value(status),
        duplicateScope: Value(response.optString('duplicateScope')),
        duplicateJson: Value(existing == null ? null : jsonEncode(existing)),
        acknowledgedAt: Value(_clock().toUtc()),
      ),
    );
    return duplicate ? 'duplicate_serial' : restricted;
  }

  @override
  Future<void> onRejected(QueueItem item, ApiError error) async {
    if (error.code != 'DUPLICATE_SERIAL') return;
    final existing = error.details.optObject('existing');
    await _write(
      item.id,
      LocalSerialsCompanion(
        state: const Value(LocalSerialState.duplicate),
        duplicateScope: Value(error.details.optString('scope')),
        duplicateJson: Value(existing == null ? null : jsonEncode(existing)),
      ),
    );
  }

  Future<void> _write(String id, LocalSerialsCompanion changes) => (_db.update(_db.localSerials)
        ..where((s) => s.id.equals(id)))
      .write(changes.copyWith(updatedAt: Value(_clock().toUtc())));
}
