import 'package:drift/drift.dart';

import '../../database/app_database.dart';
import '../../network/api_error.dart';
import '../../network/json_reader.dart';
import 'api_outcome.dart';

/// `compliance_hold`, `escalation`, `signature_issue`: keeps the reference of
/// the issue the server opened, or what it said instead.
class ReportHandler extends RecordingHandler {
  ReportHandler(super.client, this._db, this._clock);

  final AppDatabase _db;
  final DateTime Function() _clock;

  @override
  Future<String?> onAccepted(QueueItem item, Map<String, Object?> response) async {
    await _write(
      item.id,
      LocalReportsCompanion(
        resultIssueId: Value(response.optString('issueId') ?? response.optString('holdIssueId')),
        reference: Value(response.optString('reference') ?? response.optString('holdReference')),
        status: Value(response.optString('status')),
        acknowledgedAt: Value(_clock().toUtc()),
      ),
    );
    return null;
  }

  @override
  Future<void> onRejected(QueueItem item, ApiError error) async {
    switch (error.code) {
      case 'HOLD_EXISTS':
        await _write(
          item.id,
          LocalReportsCompanion(
            resultIssueId: Value(error.details.optString('issueId')),
            reference: Value(error.details.optString('reference')),
          ),
        );
      case 'TASK_COMPLETE':
        await _write(item.id, LocalReportsCompanion(originalReceivedAt: Value(error.details.optDateTime('receivedAt'))));
    }
  }

  Future<void> _write(String id, LocalReportsCompanion changes) =>
      (_db.update(_db.localReports)..where((r) => r.id.equals(id))).write(changes);
}
