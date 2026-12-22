import 'dart:convert';

import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/sync/backoff.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_engine.dart';
import 'package:solara_field/core/sync/sync_queue.dart';

/// Handler answering from a script, recording what it was asked to send.
class _ScriptedHandler implements QueueItemHandler {
  _ScriptedHandler(this.outcomes);

  final List<QueueItemOutcome> outcomes;
  final List<QueueItem> sent = [];

  @override
  Future<QueueItemOutcome> send(QueueItem item) async {
    sent.add(item);
    return outcomes.length > 1 ? outcomes.removeAt(0) : outcomes.first;
  }
}

QueueItemDraft _draft(String label, {String kind = QueueKinds.locationConsent, int priority = 100, Map<String, Object?>? payload}) =>
    QueueItemDraft(
      kind: kind,
      label: label,
      method: 'POST',
      path: '/auth/consents',
      payload: payload ?? {'type': 'location_notice', 'version': '1', 'outcome': 'accepted'},
      capturedAt: DateTime.utc(2026, 12, 17, 8, 30),
      priority: priority,
    );

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;

  late AppDatabase db;
  late DateTime now;
  late SyncQueue queue;

  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    now = DateTime.utc(2026, 12, 17, 9);
    queue = SyncQueue(db, clock: () => now);
  });

  tearDown(() => db.close());

  group('SyncQueue', () {
    test('enqueue stores the request, payload and original capture time', () async {
      final id = await queue.enqueue(userId: 'user-1', companyId: 'company-1', draft: _draft('Location notice'));
      final item = (await queue.findById(id))!;

      expect(item.state, QueueItemState.queued);
      expect(item.kind, QueueKinds.locationConsent);
      expect(item.method, 'POST');
      expect(item.path, '/auth/consents');
      expect(jsonDecode(item.payloadJson!), {'type': 'location_notice', 'version': '1', 'outcome': 'accepted'});
      expect(item.capturedAt, DateTime.utc(2026, 12, 17, 8, 30));
      expect(item.attempts, 0);
    });

    test('due items are per user, by priority then age', () async {
      await queue.enqueue(userId: 'user-1', draft: _draft('Later', priority: 50));
      now = now.add(const Duration(minutes: 1));
      await queue.enqueue(userId: 'user-1', draft: _draft('First', priority: 10));
      await queue.enqueue(userId: 'user-2', draft: _draft('Other user'));

      final due = await queue.dueItems(userId: 'user-1');
      expect(due.map((i) => i.label), ['First', 'Later']);
    });

    test('replacePending keeps only the latest unsent item of a kind', () async {
      final device = _draft('Device permissions', kind: QueueKinds.deviceUpdate);
      final first = await queue.enqueue(userId: 'user-1', draft: device, replacePending: true);
      final second = await queue.enqueue(userId: 'user-1', draft: device, replacePending: true);

      expect(await queue.findById(first), isNull);
      expect(await queue.findById(second), isNotNull);
    });

    test('failures back off; retryNow clears the wait', () async {
      final id = await queue.enqueue(userId: 'user-1', draft: _draft('Location notice'));
      await queue.markFailed(id, code: 'SERVER', message: 'Try again', nextAttemptAt: now.add(const Duration(minutes: 1)));

      final failed = (await queue.findById(id))!;
      expect(failed.state, QueueItemState.failed);
      expect(failed.attempts, 1);
      expect(await queue.dueItems(userId: 'user-1'), isEmpty);
      expect(await queue.dueItems(userId: 'user-1', ignoreBackoff: true), hasLength(1));
      expect(await queue.nextScheduledAttempt('user-1'), now.add(const Duration(minutes: 1)));

      await queue.retryNow(id);
      expect(await queue.dueItems(userId: 'user-1'), hasLength(1));
    });

    test('items interrupted mid-upload go back to the queue', () async {
      final id = await queue.enqueue(userId: 'user-1', draft: _draft('Location notice'));
      await queue.markUploading(id);
      await queue.recoverInterrupted('user-1');
      expect((await queue.findById(id))!.state, QueueItemState.queued);
    });

    test('summary counts each state and synced items stay visible for 24 hours', () async {
      final a = await queue.enqueue(userId: 'user-1', draft: _draft('A'));
      final b = await queue.enqueue(userId: 'user-1', draft: _draft('B'));
      await queue.enqueue(userId: 'user-1', draft: _draft('C'));
      await queue.markSynced(a);
      await queue.markHeld(b, code: 'CONFLICT', message: 'Job changed while offline');

      final summary = await queue.watchSummary('user-1').first;
      expect(summary.queued, 1);
      expect(summary.held, 1);
      expect(summary.recentlySynced, 1);
      expect(summary.waiting, 2);

      now = now.add(const Duration(hours: 25));
      await queue.purge();
      final later = await queue.watchSummary('user-1').first;
      expect(later.recentlySynced, 0);
      expect(await queue.findById(a), isNull);
    });
  });

  group('SyncEngine', () {
    test('sends due items and marks them synced', () async {
      final handler = _ScriptedHandler([const ItemSynced()]);
      final engine = SyncEngine(queue: queue, handlers: {QueueKinds.locationConsent: handler}, clock: () => now);
      final id = await queue.enqueue(userId: 'user-1', draft: _draft('Location notice'));

      final report = await engine.run(userId: 'user-1');

      expect(report.synced, 1);
      expect(handler.sent.single.id, id);
      expect((await queue.findById(id))!.state, QueueItemState.synced);
      expect(await queue.watchLastSuccessfulRun('user-1').first, isNotNull);
    });

    test('no connection: the run stops and nothing counts as an attempt', () async {
      final handler = _ScriptedHandler([ItemRetryLater(ApiError.offline())]);
      final engine = SyncEngine(queue: queue, handlers: {QueueKinds.locationConsent: handler}, clock: () => now);
      final first = await queue.enqueue(userId: 'user-1', draft: _draft('First'));
      await queue.enqueue(userId: 'user-1', draft: _draft('Second'));

      final report = await engine.run(userId: 'user-1');

      expect(report.stoppedOffline, isTrue);
      expect(handler.sent, hasLength(1), reason: 'stops at the first network failure');
      final item = (await queue.findById(first))!;
      expect(item.state, QueueItemState.queued);
      expect(item.attempts, 0);
    });

    test('server errors fail with exponential backoff', () async {
      final handler = _ScriptedHandler([
        ItemRetryLater(ApiError.fromResponse(503, {'code': 'UNAVAILABLE'})),
      ]);
      final engine = SyncEngine(
        queue: queue,
        handlers: {QueueKinds.locationConsent: handler},
        backoff: const ExponentialBackoff(jitter: 0),
        clock: () => now,
      );
      final id = await queue.enqueue(userId: 'user-1', draft: _draft('Location notice'));

      final report = await engine.run(userId: 'user-1');

      expect(report.failed, 1);
      final item = (await queue.findById(id))!;
      expect(item.state, QueueItemState.failed);
      expect(item.attempts, 1);
      expect(item.nextAttemptAt, now.add(const Duration(seconds: 30)));
      expect(item.lastErrorCode, 'UNAVAILABLE');
    });

    test('rejected items are held for review, not retried', () async {
      final handler = _ScriptedHandler([const ItemRejected(code: 'VALIDATION_FAILED', message: 'Invalid')]);
      final engine = SyncEngine(queue: queue, handlers: {QueueKinds.locationConsent: handler}, clock: () => now);
      final id = await queue.enqueue(userId: 'user-1', draft: _draft('Location notice'));

      await engine.run(userId: 'user-1');
      await engine.run(userId: 'user-1');

      expect(handler.sent, hasLength(1));
      expect((await queue.findById(id))!.state, QueueItemState.held);
    });

    test('unknown kinds are held instead of dropped', () async {
      final engine = SyncEngine(queue: queue, handlers: const {}, clock: () => now);
      final id = await queue.enqueue(userId: 'user-1', draft: _draft('Future item', kind: 'evidence.photo'));

      final report = await engine.run(userId: 'user-1');

      expect(report.held, 1);
      expect((await queue.findById(id))!.lastErrorCode, 'UNSUPPORTED_ITEM');
    });

    test('concurrent runs share one pass', () async {
      final handler = _ScriptedHandler([const ItemSynced()]);
      final engine = SyncEngine(queue: queue, handlers: {QueueKinds.locationConsent: handler}, clock: () => now);
      await queue.enqueue(userId: 'user-1', draft: _draft('Location notice'));

      final reports = await Future.wait([engine.run(userId: 'user-1'), engine.run(userId: 'user-1')]);

      expect(handler.sent, hasLength(1));
      expect(identical(reports[0], reports[1]), isTrue);
    });
  });
}
