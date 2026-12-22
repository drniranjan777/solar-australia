import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';

import '../database/app_database.dart';
import '../field/user_scope.dart';
import '../sync/queue_kinds.dart';
import '../sync/sync_queue.dart';
import '../time/site_time.dart';
import 'capture_service.dart';

/// Attempts and arrivals recorded on this device, and the queue items that
/// tie captures to them.
class LocalWorkStore {
  LocalWorkStore(this._db, {required this._clock});

  static const Uuid _uuid = Uuid();

  final AppDatabase _db;
  final DateTime Function() _clock;

  DateTime _now() => _clock().toUtc();

  /// Queue id of an attempt's submission; fixed, so it is queued only once.
  static String submissionId(String attemptId) => _uuid.v5(Namespace.url.value, 'solara:attempt-submit:$attemptId');

  Future<LocalAttempt?> attempt(String id) =>
      (_db.select(_db.localAttempts)..where((a) => a.id.equals(id))).getSingleOrNull();

  /// The attempt new captures of this task belong to; started when there is none open.
  Future<LocalAttempt> openAttempt(
    UserScope scope,
    SyncQueue queue,
    CaptureTarget target, {
    CorrectionContext? correction,
  }) =>
      _db.transaction(() async {
        final attempts = await (_db.select(_db.localAttempts)
              ..where((a) =>
                  a.userId.equals(scope.userId) &
                  a.companyId.equals(scope.companyId) &
                  a.taskId.equals(target.task.taskId) &
                  (correction == null ? a.issueId.isNull() : a.issueId.equals(correction.issueId)))
              ..orderBy([(a) => OrderingTerm.desc(a.createdAt)]))
            .get();
        final open = attempts.where((a) => a.state == LocalAttemptState.open).firstOrNull;
        if (open != null) return open;
        // A refused item stops the submission of its attempt. The new capture
        // joins that attempt, so the rest of it can still be submitted.
        for (final attempt in attempts) {
          if ((await queue.refusedBefore(submissionId(attempt.id))).isNotEmpty) return attempt;
        }
        return _db.into(_db.localAttempts).insertReturning(LocalAttemptsCompanion.insert(
              id: _uuid.v4(),
              userId: scope.userId,
              companyId: scope.companyId,
              jobId: target.package.job.jobId,
              taskId: target.task.taskId,
              state: LocalAttemptState.open,
              jobVersion: Value(target.package.materialVersion),
              templateVersionId: Value(target.package.job.template?.templateVersionId),
              issueId: Value(correction?.issueId),
              reasonText: Value(correction?.reasonText),
              createdAt: _now(),
              updatedAt: _now(),
            ));
      });

  /// Body of `POST …/attempts`.
  static Map<String, Object?> attemptBody(LocalAttempt attempt) => {
        'clientAttemptId': attempt.id,
        'jobVersion': ?attempt.jobVersion,
        'templateVersionId': ?attempt.templateVersionId,
        'issueId': ?attempt.issueId,
        'reasonText': ?attempt.reasonText,
      };

  /// Queues `POST …/attempts` for the capture's attempt on its first use.
  Future<LocalAttempt> ensureAttemptQueued(UserScope scope, SyncQueue queue, LocalCapture capture) async {
    final attempt = (await this.attempt(capture.attemptId))!;
    if (attempt.serverAttemptId != null || await queue.findById(attempt.id) != null) return attempt;
    await queue.enqueue(
      userId: scope.userId,
      companyId: scope.companyId,
      draft: QueueItemDraft(
        id: attempt.id,
        kind: QueueKinds.attempt,
        label: 'Attempt for ${capture.label}',
        method: 'POST',
        path: '/field/tasks/${attempt.taskId}/attempts',
        payload: attemptBody(attempt),
        jobId: attempt.jobId,
        jobNumber: capture.jobNumber,
        taskId: attempt.taskId,
        after: [for (final id in await pendingArrivalIds(scope, attempt.jobId)) QueueAfter.soft(id)],
        capturedAt: attempt.createdAt,
        priority: QueuePriority.attempt,
      ),
    );
    return attempt;
  }

  /// Queues the submission of an attempt after everything captured in it,
  /// except refused items whose slot was recorded again since.
  Future<void> queueSubmission(UserScope scope, SyncQueue queue, String attemptId) async {
    final attempt = await this.attempt(attemptId);
    if (attempt == null || attempt.state != LocalAttemptState.open) return;
    final captures = await (_db.select(_db.localCaptures)
          ..where((c) => c.attemptId.equals(attemptId) & c.state.equalsValue(LocalCaptureState.queued)))
        .get();
    final captureIds = captures.map((c) => c.id).toList();
    final replaced = await _replacedRefusals(queue, attemptId);
    // A serial can still be on its way after its photo was received.
    final ofAttempt = _db.selectOnly(_db.localCaptures)
      ..addColumns([_db.localCaptures.id])
      ..where(_db.localCaptures.attemptId.equals(attemptId));
    final serials = await (_db.select(_db.localSerials)
          ..where((s) => s.sourceCaptureId.isInQuery(ofAttempt) & s.state.equalsValue(LocalSerialState.queued)))
        .get();
    await queue.enqueue(
      userId: scope.userId,
      companyId: scope.companyId,
      draft: QueueItemDraft(
        id: submissionId(attemptId),
        kind: QueueKinds.attemptSubmit,
        label: 'Submit ${captures.isEmpty ? 'evidence' : captures.last.label}',
        method: 'POST',
        // The server attempt id is filled in when the item is sent.
        path: '/field/tasks/${attempt.taskId}/attempts/{attemptId}/submit',
        payload: {'clientAttemptId': attemptId, 'deviceSubmittedAt': isoWithOffset(_clock())},
        jobId: attempt.jobId,
        jobNumber: captures.lastOrNull?.jobNumber,
        taskId: attempt.taskId,
        after: [
          for (final id in [...captureIds, for (final s in serials) s.id])
            if (!replaced.contains(id)) QueueAfter(id),
        ],
        capturedAt: _now(),
        priority: QueuePriority.attemptSubmit,
      ),
    );
    await _setAttemptState(attemptId, LocalAttemptState.submitted);
  }

  /// Lets a submission that is already queued wait for [capture] (and the
  /// serial read from it) instead of the refused items of the same slot.
  Future<void> joinSubmission(SyncQueue queue, LocalCapture capture, {String? serialId}) async {
    final id = submissionId(capture.attemptId);
    final item = await queue.findById(id);
    if (item == null || (item.state != QueueItemState.queued && item.state != QueueItemState.failed)) return;
    await queue.replaceDependencies(
      id,
      drop: await _replacedRefusals(queue, capture.attemptId, by: capture),
      add: [capture.id, ?serialId],
    );
  }

  /// Submissions queued by earlier versions may wait for a refused item that
  /// had already been replaced: lets them go.
  Future<void> releaseReplacedRefusals(SyncQueue queue, String userId) async {
    final waiting = await (_db.select(_db.captureQueueItems)
          ..where((q) =>
              q.userId.equals(userId) &
              q.kind.equals(QueueKinds.attemptSubmit) &
              q.state.isInValues(const [QueueItemState.queued, QueueItemState.failed])))
        .get();
    for (final item in waiting) {
      if ((await queue.refusedBefore(item.id)).isEmpty) continue;
      final attemptId = (jsonDecode(item.payloadJson!) as Map<String, Object?>)['clientAttemptId']! as String;
      await queue.replaceDependencies(item.id, drop: await _replacedRefusals(queue, attemptId), add: const []);
    }
  }

  /// Refused captures of the attempt whose slot was recorded again later, and
  /// the serials read from such older captures when they or their photo were
  /// refused. With [by], only what that capture replaces.
  Future<Set<String>> _replacedRefusals(SyncQueue queue, String attemptId, {LocalCapture? by}) async {
    // In the order they were stored: the device clock may have been corrected in between.
    final captures = await (_db.select(_db.localCaptures)
          ..where((c) =>
              c.attemptId.equals(attemptId) &
              c.state.isInValues(const [
                LocalCaptureState.queued,
                LocalCaptureState.received,
                LocalCaptureState.restricted,
              ]))
          ..orderBy([(c) => OrderingTerm.asc(c.rowId)]))
        .get();
    final latest = by == null ? {for (final c in captures) c.slotId: c.id} : {by.slotId: by.id};
    final older = [
      for (final c in captures)
        if (latest.containsKey(c.slotId) && latest[c.slotId] != c.id) c.id,
    ];
    if (older.isEmpty) return const {};
    final serials = await (_db.select(_db.localSerials)..where((s) => s.sourceCaptureId.isIn(older))).get();
    final held = await queue.heldAmong([...older, for (final s in serials) s.id]);
    return {
      for (final id in older)
        if (held.contains(id)) id,
      for (final s in serials)
        if (held.contains(s.id) || held.contains(s.sourceCaptureId)) s.id,
    };
  }

  /// The correction was resubmitted: its attempt is closed on the server, so a
  /// later capture must not join it.
  Future<void> closeCorrection(UserScope scope, String issueId) => (_db.update(_db.localAttempts)
        ..where((a) =>
            a.userId.equals(scope.userId) & a.companyId.equals(scope.companyId) & a.issueId.equals(issueId)))
      .write(LocalAttemptsCompanion(state: const Value(LocalAttemptState.submitted), updatedAt: Value(_now())));

  /// Takes back a submission that was not sent yet.
  Future<void> reopenAttempt(SyncQueue queue, String attemptId) async {
    if (await queue.cancelUnsent(submissionId(attemptId))) await _setAttemptState(attemptId, LocalAttemptState.open);
  }

  /// The office shows attempt [attemptNo] of the correction as handed in, so
  /// that one and earlier ones take no more captures, whatever answer was lost.
  Future<void> closeHandedIn(UserScope scope, String issueId, {required int attemptNo}) =>
      (_db.update(_db.localAttempts)
            ..where((a) =>
                a.userId.equals(scope.userId) &
                a.companyId.equals(scope.companyId) &
                a.issueId.equals(issueId) &
                a.state.equalsValue(LocalAttemptState.open) &
                a.attemptNo.isSmallerOrEqualValue(attemptNo)))
          .write(LocalAttemptsCompanion(state: const Value(LocalAttemptState.submitted), updatedAt: Value(_now())));

  Future<void> _setAttemptState(String id, LocalAttemptState state) =>
      (_db.update(_db.localAttempts)..where((a) => a.id.equals(id)))
          .write(LocalAttemptsCompanion(state: Value(state), updatedAt: Value(_now())));

  /// Arrival and site review items of a job that are still in the queue.
  Future<List<String>> pendingArrivalIds(UserScope scope, String jobId) async {
    final items = await (_db.select(_db.captureQueueItems)
          ..where((q) =>
              q.userId.equals(scope.userId) &
              q.jobId.equals(jobId) &
              q.kind.isIn(const [QueueKinds.checkIn, QueueKinds.siteReview]) &
              q.state.equalsValue(QueueItemState.synced).not()))
        .get();
    return items.map((q) => q.id).toList();
  }

  Future<void> recordServerAttempt(String clientAttemptId, {required String serverAttemptId, int? attemptNo}) =>
      (_db.update(_db.localAttempts)..where((a) => a.id.equals(clientAttemptId))).write(LocalAttemptsCompanion(
        serverAttemptId: Value(serverAttemptId),
        attemptNo: attemptNo == null ? const Value.absent() : Value(attemptNo),
        updatedAt: Value(_now()),
      ));

  /// The server closed the attempt before this capture arrived: continue in a
  /// new one. The frozen metadata keeps the attempt that was open at capture.
  Future<String> moveToNewAttempt(LocalCapture capture) => _db.transaction(() async {
        final closed = await attempt(capture.attemptId);
        await _setAttemptState(capture.attemptId, LocalAttemptState.submitted);
        final id = await _openCorrectionAttempt(closed) ?? _uuid.v4();
        if (await attempt(id) == null) {
          await _db.into(_db.localAttempts).insert(LocalAttemptsCompanion.insert(
              id: id,
              userId: capture.userId,
              companyId: capture.companyId,
              jobId: capture.jobId,
              taskId: capture.taskId,
              state: LocalAttemptState.open,
              jobVersion: Value(closed?.jobVersion),
              templateVersionId: Value(closed?.templateVersionId),
              issueId: Value(closed?.issueId),
              reasonText: Value(closed?.reasonText),
              createdAt: _now(),
              updatedAt: _now(),
            ));
        }
        await (_db.update(_db.localCaptures)..where((c) => c.id.equals(capture.id)))
            .write(LocalCapturesCompanion(attemptId: Value(id), updatedAt: Value(_now())));
        return id;
      });

  /// Photos of one correction are resubmitted together, so they move to the
  /// same attempt.
  Future<String?> _openCorrectionAttempt(LocalAttempt? closed) async {
    final issueId = closed?.issueId;
    if (issueId == null) return null;
    final open = await (_db.select(_db.localAttempts)
          ..where((a) =>
              a.userId.equals(closed!.userId) &
              a.companyId.equals(closed.companyId) &
              a.taskId.equals(closed.taskId) &
              a.issueId.equals(issueId) &
              a.state.equalsValue(LocalAttemptState.open))
          ..orderBy([(a) => OrderingTerm.desc(a.createdAt)])
          ..limit(1))
        .getSingleOrNull();
    return open?.id;
  }
}
