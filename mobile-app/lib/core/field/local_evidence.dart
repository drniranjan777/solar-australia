import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:flutter/foundation.dart';

import '../database/app_database.dart';
import '../database/watch_tables.dart';
import '../network/json_reader.dart';
import '../theme/solara_tokens.dart';
import 'models/field_feeds.dart';
import 'user_scope.dart';

/// Where an item recorded on this device stands on its way to the server
/// (§0.8). [synced] is the only state shown in green.
enum LocalSyncState {
  /// Taken, not yet accepted by the user.
  draft('Not saved', Tone.yellow, 'clock-3'),
  queued('Queued', Tone.yellow, 'clock-3'),
  uploading('Uploading', Tone.blue, 'loader'),
  failed('Retry', Tone.red, 'alert-circle'),

  /// Refused by the server: the office does not have it.
  refused('Not received', Tone.red, 'alert-circle'),

  /// Received by the server and kept for restricted review.
  held('Held for review', Tone.yellow, 'shield-alert'),
  duplicate('Duplicate', Tone.red, 'alert-circle'),
  synced('Synced', Tone.green, 'circle-check');

  const LocalSyncState(this.label, this.tone, this.icon);

  final String label;
  final Tone tone;
  final String icon;

  bool get isAcknowledged => this == synced;

  /// Still on its way, with nothing wrong.
  bool get isWaiting => this == queued || this == uploading || this == failed;

  /// State of any queue item, as labelled in the Sync centre.
  static LocalSyncState ofQueueItem(QueueItem item) => switch (item.state) {
        QueueItemState.queued => queued,
        QueueItemState.uploading => uploading,
        QueueItemState.failed => failed,
        QueueItemState.held => item.lastErrorCode == 'DUPLICATE_SERIAL' ? duplicate : refused,
        QueueItemState.synced => switch (item.reviewReason) {
            null => synced,
            'duplicate_serial' => duplicate,
            _ => held,
          },
      };
}

/// An original on this device with its frozen metadata and upload state.
@immutable
class CaptureRecord {
  const CaptureRecord({required this.row, this.queueItem});

  final LocalCapture row;
  final QueueItem? queueItem;

  String get id => row.id;

  LocalSyncState get syncState => switch (row.state) {
        LocalCaptureState.draft || LocalCaptureState.discarded => LocalSyncState.draft,
        LocalCaptureState.received => LocalSyncState.synced,
        LocalCaptureState.restricted => LocalSyncState.held,
        LocalCaptureState.queued => queueItem == null ? LocalSyncState.queued : LocalSyncState.ofQueueItem(queueItem!),
      };

  /// Upload progress 0–1.
  double get progress => queueItem?.progress ?? (syncState.isAcknowledged ? 1 : 0);

  /// The encrypted original is still on this device.
  bool get hasOriginal => row.fileName != null;

  Map<String, Object?> get metadata => jsonDecode(row.metadataJson) as Map<String, Object?>;

  /// Unrounded distance frozen at the shutter; null without a fix or pin.
  double? get distanceM => metadata.optDouble('distanceMDevice');

  Map<String, Object?>? get _fix => metadata.optObject('fix');

  double? get accuracyM => _fix?.optDouble('accuracyM');
  double? get lat => _fix?.optDouble('lat');
  double? get lng => _fix?.optDouble('lng');
}

@immutable
class SerialRecord {
  const SerialRecord({required this.row, this.queueItem, this.frameItem});

  final LocalSerial row;
  final QueueItem? queueItem;

  /// Upload of the photo the serial was read from.
  final QueueItem? frameItem;

  String get id => row.id;

  LocalSyncState get syncState => switch (row.state) {
        LocalSerialState.received => LocalSyncState.synced,
        LocalSerialState.duplicate => LocalSyncState.duplicate,
        LocalSerialState.restricted => LocalSyncState.held,
        LocalSerialState.withdrawn => LocalSyncState.draft,
        // A serial is sent after its photo, so it cannot go while that is refused.
        LocalSerialState.queued when frameItem?.state == QueueItemState.held => LocalSyncState.refused,
        LocalSerialState.queued => queueItem == null ? LocalSyncState.queued : LocalSyncState.ofQueueItem(queueItem!),
      };

  /// What the server disclosed about the record that already has this value.
  DuplicateRecord? get existing {
    final json = row.duplicateJson;
    return json == null ? null : DuplicateRecord.fromJson(jsonDecode(json) as Map<String, Object?>);
  }
}

@immutable
class CheckInRecord {
  const CheckInRecord({required this.row, this.review, this.queueItem});

  final LocalCheckIn row;

  /// Site review raised for this arrival.
  final LocalSiteReview? review;
  final QueueItem? queueItem;

  LocalSyncState get syncState => row.acknowledgedAt != null
      ? LocalSyncState.synced
      : queueItem == null
          ? LocalSyncState.queued
          : LocalSyncState.ofQueueItem(queueItem!);

  CheckInResult? get result {
    final json = row.resultJson;
    return json == null ? null : CheckInResult.fromJson(jsonDecode(json) as Map<String, Object?>);
  }

  /// Sent with a position, whether or not its accuracy is known.
  bool get hasFix => (jsonDecode(row.payloadJson) as Map<String, Object?>)['fix'] != null;

  /// Satisfies CHK-01: the server's answer once known, the device evaluation until then.
  bool get isAccepted => row.serverAccepted ?? row.deviceAccepted;
}

/// Everything this user recorded for a job on this device (drafts excluded
/// from coverage, discarded and withdrawn records left out).
@immutable
class LocalEvidence {
  const LocalEvidence({
    this.captures = const [],
    this.serials = const [],
    this.checkIns = const [],
    this.siteReviews = const [],
  });

  /// Oldest first.
  final List<CaptureRecord> captures;
  final List<SerialRecord> serials;
  final List<CheckInRecord> checkIns;
  final List<LocalSiteReview> siteReviews;
}

/// Reads local evidence, always within one [UserScope].
class LocalEvidenceStore {
  LocalEvidenceStore(this._db);

  final AppDatabase _db;

  Stream<LocalEvidence> watchJob(UserScope scope, String jobId) => watchTables(
        _db,
        [_db.localCaptures, _db.localSerials, _db.localCheckIns, _db.localSiteReviews, _db.captureQueueItems],
        () => loadJob(scope, jobId),
      );

  Future<LocalEvidence> loadJob(UserScope scope, String jobId) async {
    final captures = await (_db.select(_db.localCaptures)
          ..where((c) =>
              c.userId.equals(scope.userId) &
              c.companyId.equals(scope.companyId) &
              c.jobId.equals(jobId) &
              c.state.equalsValue(LocalCaptureState.discarded).not())
          ..orderBy([(c) => OrderingTerm(expression: c.capturedAt)]))
        .get();
    final serials = await (_db.select(_db.localSerials)
          ..where((s) =>
              s.userId.equals(scope.userId) &
              s.companyId.equals(scope.companyId) &
              s.jobId.equals(jobId) &
              s.state.equalsValue(LocalSerialState.withdrawn).not())
          ..orderBy([(s) => OrderingTerm(expression: s.capturedAt)]))
        .get();
    final checkIns = await (_db.select(_db.localCheckIns)
          ..where((c) =>
              c.userId.equals(scope.userId) & c.companyId.equals(scope.companyId) & c.jobId.equals(jobId))
          ..orderBy([(c) => OrderingTerm(expression: c.capturedAt)]))
        .get();
    final reviews = await (_db.select(_db.localSiteReviews)
          ..where((r) =>
              r.userId.equals(scope.userId) & r.companyId.equals(scope.companyId) & r.jobId.equals(jobId))
          ..orderBy([(r) => OrderingTerm(expression: r.createdAt)]))
        .get();
    final items = {
      for (final item in await (_db.select(_db.captureQueueItems)
            ..where((q) => q.userId.equals(scope.userId) & q.jobId.equals(jobId)))
          .get())
        item.id: item,
    };
    return LocalEvidence(
      captures: [for (final c in captures) CaptureRecord(row: c, queueItem: items[c.id])],
      serials: [for (final s in serials) SerialRecord(row: s, queueItem: items[s.id], frameItem: items[s.sourceCaptureId])],
      checkIns: [
        for (final c in checkIns)
          CheckInRecord(
            row: c,
            queueItem: items[c.id],
            review: reviews.where((r) => r.checkInId == c.id).lastOrNull,
          ),
      ],
      siteReviews: reviews,
    );
  }

  /// One capture of this user; null for unknown ids and other users' files.
  Stream<CaptureRecord?> watchCapture(UserScope scope, String captureId) =>
      watchTables(_db, [_db.localCaptures, _db.captureQueueItems], () => findCapture(scope, captureId));

  Future<CaptureRecord?> findCapture(UserScope scope, String captureId) async {
    final row = await (_db.select(_db.localCaptures)
          ..where((c) =>
              c.id.equals(captureId) & c.userId.equals(scope.userId) & c.companyId.equals(scope.companyId)))
        .getSingleOrNull();
    if (row == null) return null;
    final item = await (_db.select(_db.captureQueueItems)..where((q) => q.id.equals(captureId))).getSingleOrNull();
    return CaptureRecord(row: row, queueItem: item);
  }

  /// Photos taken but neither used nor retaken, e.g. because the app closed on
  /// the review screen. They stay until the user decides.
  Stream<List<CaptureRecord>> watchDrafts(UserScope scope) => (_db.select(_db.localCaptures)
        ..where((c) =>
            c.userId.equals(scope.userId) &
            c.companyId.equals(scope.companyId) &
            c.state.equalsValue(LocalCaptureState.draft))
        ..orderBy([(c) => OrderingTerm(expression: c.capturedAt)]))
      .watch()
      .map((rows) => [for (final r in rows) CaptureRecord(row: r)]);
}
