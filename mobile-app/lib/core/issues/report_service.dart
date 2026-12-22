import 'package:drift/drift.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../database/app_database.dart';
import '../database/watch_tables.dart';
import '../field/local_evidence.dart';
import '../field/user_scope.dart';
import '../sync/queue_kinds.dart';
import '../sync/sync_queue.dart';
import '../time/site_time.dart';

/// Reasons of a compliance hold or escalation (M30).
enum HoldReason {
  originalUnavailable('original_unavailable'),
  originalPendingUpload('original_pending_upload'),
  originalDamaged('original_damaged'),
  stageMissed('stage_missed'),
  other('other');

  const HoldReason(this.wire);

  final String wire;

  static HoldReason? parse(String? wire) => values.where((v) => v.wire == wire).firstOrNull;
}

/// What a declaration report is about.
enum SignatureIssueType {
  declarationIssue('declaration_issue'),
  designMismatch('design_mismatch');

  const SignatureIssueType(this.wire);

  final String wire;
}

/// Result of "Check sync queue" at the moment of the report.
typedef OriginalSearch = ({bool originalFound, int queueCount});

/// A report of this device with its way to the server.
@immutable
class ReportRecord {
  const ReportRecord({required this.row, this.queueItem});

  final LocalReport row;
  final QueueItem? queueItem;

  String get id => row.id;

  LocalSyncState get syncState => row.acknowledgedAt != null
      ? LocalSyncState.synced
      : queueItem == null
          // Set aside by the user after a refusal.
          ? LocalSyncState.refused
          : LocalSyncState.ofQueueItem(queueItem!);

  bool get isAcknowledged => row.acknowledgedAt != null;

  bool get isRefused => syncState == LocalSyncState.refused;

  /// `HOLD_EXISTS`: the report was not added, because this hold already
  /// covers the task.
  bool get coveredByExistingHold => !isAcknowledged && row.resultIssueId != null;

  /// `TASK_COMPLETE`: the server has the original after all.
  bool get originalArrived => row.originalReceivedAt != null;
}

/// Records reports offline first and queues them. Reports never touch evidence.
class ReportService {
  ReportService({required this._scope, required this._db, required this._queue, required this._clock});

  static const Uuid _uuid = Uuid();

  final UserScope _scope;
  final AppDatabase _db;
  final SyncQueue _queue;
  final DateTime Function() _clock;

  /// `POST /field/tasks/{id}/compliance-holds`. [search] is the result of the
  /// queue check, when the user ran it. Returns the report id.
  Future<String> raiseHold({
    required String jobId,
    required String jobNumber,
    required String taskId,
    required String targetLabel,
    required HoldReason reason,
    required String details,
    List<String> slotIds = const [],
    OriginalSearch? search,
  }) {
    final id = _uuid.v4();
    return _record(
      _row(
        id: id,
        jobId: jobId,
        kind: LocalReportKind.complianceHold,
        details: details,
        targetLabel: targetLabel,
        reasonCode: reason.wire,
      ).copyWith(taskId: Value(taskId)),
      jobNumber: jobNumber,
      queueKind: QueueKinds.complianceHold,
      path: '/field/tasks/$taskId/compliance-holds',
      payload: {
        'clientRequestId': id,
        'reasonCode': reason.wire,
        'details': details,
        if (slotIds.isNotEmpty) 'slotIds': slotIds,
        'deviceTime': isoWithOffset(_clock()),
        if (search != null) 'localSearch': {'originalFound': search.originalFound, 'queueCount': search.queueCount},
      },
    );
  }

  /// `POST /field/issues/{id}/escalations`: the correction can't be met.
  Future<String> escalate({
    required String jobId,
    required String jobNumber,
    required String issueId,
    required String targetLabel,
    required HoldReason reason,
    required String details,
    String? taskId,
  }) {
    final id = _uuid.v4();
    return _record(
      _row(
        id: id,
        jobId: jobId,
        kind: LocalReportKind.escalation,
        details: details,
        targetLabel: targetLabel,
        reasonCode: reason.wire,
      ).copyWith(taskId: Value(taskId), issueId: Value(issueId)),
      jobNumber: jobNumber,
      queueKind: QueueKinds.escalation,
      path: '/field/issues/$issueId/escalations',
      payload: {'clientRequestId': id, 'reasonCode': reason.wire, 'details': details},
    );
  }

  /// `POST /field/signature-requests/{id}/issues`: wrong details (M18, M44,
  /// M53) or a design that does not match the job (M25). [reason] is a wire
  /// code allowed for the signer's role; [fields] are `panels`, `inverter`,
  /// `battery` or `other`.
  Future<String> reportSignatureIssue({
    required String jobId,
    required String jobNumber,
    required String requestId,
    required String targetLabel,
    required SignatureIssueType type,
    required String note,
    String? reason,
    List<String> fields = const [],
  }) {
    final id = _uuid.v4();
    return _record(
      _row(
        id: id,
        jobId: jobId,
        kind: LocalReportKind.signatureIssue,
        details: note,
        targetLabel: targetLabel,
        reasonCode: reason,
      ).copyWith(requestId: Value(requestId), reportType: Value(type.wire)),
      jobNumber: jobNumber,
      queueKind: QueueKinds.signatureIssue,
      path: '/field/signature-requests/$requestId/issues',
      payload: {
        'clientRequestId': id,
        'type': type.wire,
        'reason': ?reason,
        if (fields.isNotEmpty) 'fields': fields,
        'note': note,
        'deviceTime': isoWithOffset(_clock()),
      },
    );
  }

  LocalReportsCompanion _row({
    required String id,
    required String jobId,
    required LocalReportKind kind,
    required String details,
    required String targetLabel,
    required String? reasonCode,
  }) =>
      LocalReportsCompanion.insert(
        id: id,
        userId: _scope.userId,
        companyId: _scope.companyId,
        jobId: jobId,
        kind: kind,
        reasonCode: Value(reasonCode),
        details: details,
        targetLabel: targetLabel,
        createdAt: _clock().toUtc(),
      );

  Future<String> _record(
    LocalReportsCompanion row, {
    required String jobNumber,
    required String queueKind,
    required String path,
    required Map<String, Object?> payload,
  }) =>
      _db.transaction(() async {
        await _db.into(_db.localReports).insert(row);
        final id = row.id.value;
        final taskId = row.taskId.present ? row.taskId.value : null;
        await _queue.enqueue(
          userId: _scope.userId,
          companyId: _scope.companyId,
          draft: QueueItemDraft(
            id: id,
            kind: queueKind,
            label: 'Report for ${row.targetLabel.value}',
            method: 'POST',
            path: path,
            payload: payload,
            jobId: row.jobId.value,
            jobNumber: jobNumber,
            taskId: taskId,
            after: [
              if (taskId != null && row.kind.value == LocalReportKind.complianceHold)
                for (final original in await _originalsOnTheWay(taskId)) QueueAfter.soft(original),
            ],
            capturedAt: row.createdAt.value,
            priority: QueuePriority.report,
          ),
        );
        return id;
      });

  /// An original still on its way goes first: once it arrived, the server
  /// answers that no hold is needed. A refused one does not stop the report,
  /// nor does what only waits for a refused one ([QueueAfter.soft]).
  Future<List<String>> _originalsOnTheWay(String taskId) async {
    final items = await (_db.select(_db.captureQueueItems)
          ..where((q) =>
              q.userId.equals(_scope.userId) &
              q.companyId.equals(_scope.companyId) &
              q.taskId.equals(taskId) &
              q.kind.isIn(const [QueueKinds.asset, QueueKinds.serial, QueueKinds.attemptSubmit]) &
              q.state.isInValues(const [QueueItemState.queued, QueueItemState.uploading, QueueItemState.failed])))
        .get();
    return [for (final item in items) item.id];
  }

  /// Sends a refused report again, unchanged.
  Future<void> resend(String reportId) => _queue.requeueHeld(reportId);

  /// Takes a refused report out of the queue. Its text stays readable here.
  Future<void> setAside(String reportId) async {
    final item = await _queue.findById(reportId);
    if (item?.state == QueueItemState.held) await _queue.cancelUnsent(reportId);
  }

  Expression<bool> _mine($LocalReportsTable r) =>
      r.userId.equals(_scope.userId) & r.companyId.equals(_scope.companyId);

  /// Reports of a job, newest first.
  Stream<List<ReportRecord>> watchJob(String jobId) => _watch((r) => _mine(r) & r.jobId.equals(jobId));

  Stream<ReportRecord?> watchReport(String reportId) =>
      _watch((r) => _mine(r) & r.id.equals(reportId)).map((rows) => rows.firstOrNull);

  Stream<List<ReportRecord>> _watch(Expression<bool> Function($LocalReportsTable) where) =>
      watchTables(_db, [_db.localReports, _db.captureQueueItems], () async {
        final rows = await (_db.select(_db.localReports)
              ..where(where)
              ..orderBy([(r) => OrderingTerm.desc(r.createdAt)]))
            .get();
        if (rows.isEmpty) return const <ReportRecord>[];
        final items = {
          for (final item
              in await (_db.select(_db.captureQueueItems)..where((q) => q.id.isIn([for (final r in rows) r.id]))).get())
            item.id: item,
        };
        return [for (final r in rows) ReportRecord(row: r, queueItem: items[r.id])];
      });
}
