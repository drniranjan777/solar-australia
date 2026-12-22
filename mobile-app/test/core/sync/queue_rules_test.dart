import 'dart:async';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/bootstrap.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/storage/token_store.dart';
import 'package:solara_field/core/sync/background_sync.dart';
import 'package:solara_field/core/sync/sync_engine.dart';
import 'package:solara_field/core/sync/sync_queue.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';

class _Handler implements QueueItemHandler {
  final List<String> sent = [];
  Future<QueueItemOutcome> Function(QueueItem item)? answer;

  @override
  Future<QueueItemOutcome> send(QueueItem item) async {
    sent.add(item.id);
    return await answer?.call(item) ?? const ItemSynced();
  }
}

void main() {
  late AppDatabase db;
  late SyncQueue queue;
  late _Handler handler;
  var now = DateTime.utc(2026, 12, 16, 21);

  setUp(() {
    db = AppDatabase(NativeDatabase.memory());
    now = DateTime.utc(2026, 12, 16, 21);
    queue = SyncQueue(db, clock: () => now);
    handler = _Handler();
  });
  tearDown(() => db.close());

  SyncEngine engine({
    String owner = 'foreground',
    Future<bool> Function()? reach,
    Future<bool> Function(String, String?)? signedIn,
    void Function()? cancel,
  }) =>
      SyncEngine(
        queue: queue,
        handlers: {'k': handler},
        owner: owner,
        clock: () => now,
        canReachServer: reach,
        isSignedIn: signedIn,
        cancelRequests: cancel,
      );

  Future<void> add(String id, {List<QueueAfter> after = const [], int priority = 100, String? company = 'c1'}) =>
      queue.enqueue(
        userId: 'u1',
        companyId: company,
        draft: QueueItemDraft(
          id: id,
          kind: 'k',
          label: id,
          method: 'POST',
          path: '/$id',
          after: after,
          priority: priority,
          jobId: 'job-$id',
        ),
      );

  Future<SyncRunReport> run() => engine().run(userId: 'u1', companyId: 'c1');

  group('dependencies', () {
    test('an item follows what it depends on, whatever the priority', () async {
      await add('photo');
      await add('serial', after: const [QueueAfter('photo')], priority: 1);
      expect((await run()).synced, 2);
      expect(handler.sent, ['photo', 'serial']);
    });

    test('a hard dependency that is held keeps the item waiting; a soft one lets it go', () async {
      await add('arrival', priority: 1);
      await add('photo', after: const [QueueAfter.soft('arrival')]);
      await add('serial', after: const [QueueAfter('arrival')]);
      handler.answer = (i) async =>
          i.id == 'arrival' ? const ItemRejected(code: 'X', message: 'no') : const ItemSynced();
      final report = await run();
      expect(handler.sent, ['arrival', 'photo']);
      expect((report.synced, report.held), (1, 1));
      expect((await queue.findById('serial'))!.state, QueueItemState.queued);

      handler.answer = null;
      await queue.requeueHeld('arrival');
      await run();
      expect(await queue.isSynced('serial'), isTrue);
    });

    group('a report queued behind evidence', () {
      Future<void> refusePhoto() async => handler.answer = (i) async =>
          i.id == 'photo' ? const ItemRejected(code: 'ORIGINAL_DAMAGED', message: 'no') : const ItemSynced();

      test('goes once that evidence is itself stuck behind a refused item', () async {
        await add('photo');
        await add('serial', after: const [QueueAfter('photo')]);
        await add('submit', after: const [QueueAfter('serial')]);
        await refusePhoto();
        await run();
        // Stored like this by earlier versions too: no repair of the rows is needed.
        await add('hold', after: const [QueueAfter.soft('serial'), QueueAfter.soft('submit')]);
        await run();
        expect(handler.sent, ['photo', 'hold']);
        expect(await queue.watchBlocked('u1').first, {'serial', 'submit'});
      });

      test('goes in the run in which the evidence is refused', () async {
        await add('photo');
        await add('submit', after: const [QueueAfter('photo')]);
        await add('hold', after: const [QueueAfter.soft('photo'), QueueAfter.soft('submit')], priority: 1);
        await refusePhoto();
        await run();
        expect(handler.sent, ['photo', 'hold']);
      });

      test('waits while the stuck item also waits for evidence on its way', () async {
        await add('photo');
        await add('submit', after: const [QueueAfter('photo')]);
        await add('hold', after: const [QueueAfter.soft('submit')], priority: 1);
        await refusePhoto();
        await add('second');
        await queue.markHeld('photo', code: 'ORIGINAL_DAMAGED', message: 'no');
        await queue.replaceDependencies('submit', drop: const [], add: const ['second']);
        List<String> ids(List<QueueItem> items) => [for (final i in items) i.id];
        expect(ids(await queue.dueItems(userId: 'u1')), ['second']);
        await run();
        expect(handler.sent, ['second', 'hold']);
      });

      test('waits for evidence that is only delayed, however long', () async {
        await add('photo');
        await add('submit', after: const [QueueAfter('photo')]);
        await add('hold', after: const [QueueAfter.soft('submit')], priority: 1);
        await queue.markFailed('photo', code: 'X', message: 'later', nextAttemptAt: now.add(const Duration(hours: 1)));
        await run();
        expect(handler.sent, isEmpty);
        now = now.add(const Duration(hours: 1));
        await run();
        expect(handler.sent, ['photo', 'submit', 'hold']);
      });
    });

    test('a failed item holds back even soft dependants until it was retried', () async {
      await add('arrival', priority: 1);
      await add('photo', after: const [QueueAfter.soft('arrival')]);
      await queue.markFailed('arrival', code: 'E', message: 'm', nextAttemptAt: now.add(const Duration(minutes: 5)));
      await run();
      expect(handler.sent, isEmpty);
      now = now.add(const Duration(minutes: 6));
      await run();
      expect(handler.sent, ['arrival', 'photo']);
    });

    test('a removed (long acknowledged) item does not block', () async {
      await add('serial', after: const [QueueAfter('purged-long-ago')]);
      await run();
      expect(handler.sent, ['serial']);
    });
  });

  test('evidence of another company waits for a session there', () async {
    await add('mine');
    await add('other', company: 'c2');
    await add('personal', company: null);
    await run();
    expect(handler.sent, unorderedEquals(['mine', 'personal']));
    expect(await queue.pendingCount('u1'), 1);
    expect(await queue.watchItems('u1', companyId: 'c1').first, hasLength(2));
  });

  test('jobs to refresh are reported; restricted items are counted apart', () async {
    await add('a');
    handler.answer = (_) async => const ItemSynced(reviewReason: 'outside_radius');
    expect((await run()).syncedJobIds, {'job-a'});
    final summary = QueueSummary.fromItems(await queue.watchItems('u1').first);
    expect((summary.inReview, summary.recentlySynced, summary.isEmpty), (1, 0, true));
  });

  test('items queued during a run are sent in the same run', () async {
    await add('a');
    handler.answer = (i) async {
      if (i.id == 'a') await add('b');
      return const ItemSynced();
    };
    expect((await run()).synced, 2);
  });

  test('a throwing handler keeps the item for a retry', () async {
    await add('a');
    handler.answer = (_) => throw StateError('bug');
    expect((await run()).failed, 1);
    expect((await queue.findById('a'))!.state, QueueItemState.failed);
  });

  test('only an unsent item can be cancelled', () async {
    await add('a');
    await add('b');
    await queue.markUploading('a');
    expect(await queue.cancelUnsent('a'), isFalse);
    expect(await queue.cancelUnsent('b'), isTrue);
    expect(await queue.findById('b'), isNull);
  });

  group('a connection without our server', () {
    final certificate = ApiError.badCertificate();

    test('only an answer of the API holds an item', () {
      ApiError answer(int status, Object? body) => ApiError.fromResponse(status, body);
      final refused = answer(422, {'code': 'VALIDATION_FAILED', 'requestId': 'r'});
      expect(outcomeOf(refused), isA<ItemRejected>());
      for (final error in [
        certificate,
        ApiError.offline(),
        ApiError.timeout(),
        const ApiError(kind: ApiErrorKind.cancelled, code: 'CANCELLED', message: ''),
        const ApiError(kind: ApiErrorKind.unknown, code: 'UNKNOWN', message: ''),
        answer(403, '<html>'),
        answer(404, null),
        answer(503, null),
        answer(409, {'code': 'IDEMPOTENCY_IN_PROGRESS', 'requestId': 'r'}),
      ]) {
        expect(outcomeOf(error), isA<ItemRetryLater>(), reason: '$error');
      }
    });

    test('nothing is sent while the health check fails', () async {
      await add('a');
      final report = await engine(reach: () async => false).run(userId: 'u1', companyId: 'c1');
      expect((report.stoppedOffline, report.attempted), (true, 0));
      expect(handler.sent, isEmpty);
    });

    test('a certificate problem keeps the item queued and stops the run', () async {
      await add('a');
      await add('b');
      var reachable = true;
      handler.answer = (_) async {
        reachable = false;
        return ItemRetryLater(certificate);
      };
      final report = await engine(reach: () async => reachable).run(userId: 'u1', companyId: 'c1');
      expect(report.stoppedOffline, isTrue);
      expect(handler.sent, ['a']);
      final item = (await queue.findById('a'))!;
      expect((item.state, item.attempts), (QueueItemState.queued, 0));
    });

    test('one stuck item does not block the others while the server answers', () async {
      await add('a');
      await add('b');
      handler.answer = (i) async => i.id == 'a' ? ItemRetryLater(ApiError.timeout()) : const ItemSynced();
      final report = await engine(reach: () async => true).run(userId: 'u1', companyId: 'c1');
      expect((report.stoppedOffline, report.failed, report.synced), (false, 1, 1));
      final stuck = (await queue.findById('a'))!;
      expect(stuck.state, QueueItemState.failed);
      expect(stuck.nextAttemptAt!.isAfter(now), isTrue);
    });

    test('items held by earlier versions for such problems are released', () async {
      for (final code in ['BAD_CERTIFICATE', 'UNKNOWN', 'VALIDATION_FAILED']) {
        await add(code);
        await queue.markHeld(code, code: code, message: 'm');
      }
      await run();
      expect(handler.sent, unorderedEquals(['BAD_CERTIFICATE', 'UNKNOWN']));
      expect((await queue.findById('VALIDATION_FAILED'))!.state, QueueItemState.held);
    });
  });

  group('one run, one session', () {
    test('a run never continues in the session of someone else', () async {
      await add('a');
      await add('b');
      var signedIn = 'u1';
      handler.answer = (_) async {
        signedIn = 'u2';
        return const ItemSynced();
      };
      final report =
          await engine(signedIn: (user, _) async => user == signedIn).run(userId: 'u1', companyId: 'c1');
      expect(report.sessionEnded, isTrue);
      expect(handler.sent, ['a']);
    });

    test('another user waits for the active run and gets a run of their own', () async {
      await add('a');
      final gate = Completer<void>();
      handler.answer = (_) async {
        await gate.future;
        return const ItemSynced();
      };
      final shared = engine();
      final first = shared.run(userId: 'u1', companyId: 'c1');
      final second = shared.run(userId: 'u2', companyId: 'c1');
      gate.complete();
      expect((await first).synced, 1);
      expect((await second).attempted, 0);
    });

    test('stopping cancels the request, waits for the run and blocks new ones', () async {
      await add('a');
      await add('b');
      final cancelled = Completer<void>();
      handler.answer = (_) async {
        await cancelled.future;
        return const ItemRetryLater(ApiError(kind: ApiErrorKind.cancelled, code: 'CANCELLED', message: ''));
      };
      final stoppable = engine(reach: () async => true, cancel: cancelled.complete);
      final running = stoppable.run(userId: 'u1', companyId: 'c1');
      await pumpEventQueue();
      await stoppable.whileStopped(() async {
        expect(stoppable.isRunning, isFalse);
        expect((await stoppable.run(userId: 'u1')).sessionEnded, isTrue);
      });
      expect((await running).sessionEnded, isTrue);
      expect(handler.sent, ['a']);
      expect((await queue.findById('a'))!.state, QueueItemState.queued);
      handler.answer = null;
      expect((await stoppable.run(userId: 'u1', companyId: 'c1')).synced, 2);
    });
  });

  group('leases', () {
    test('two engines never send the same queue at once', () async {
      await add('a');
      final gate = Completer<void>();
      handler.answer = (_) async {
        await gate.future;
        return const ItemSynced();
      };
      final foreground = run();
      await pumpEventQueue();
      final background = await engine(owner: 'background').run(userId: 'u1', companyId: 'c1');
      expect(background.busyElsewhere, isTrue);
      gate.complete();
      await foreground;
      expect(handler.sent, ['a']);
      expect((await engine(owner: 'background').run(userId: 'u1')).busyElsewhere, isFalse);
    });

    test('a lease left by a crash expires', () async {
      expect(await queue.acquireLease('u1', 'background', const Duration(minutes: 3)), isTrue);
      expect(await queue.acquireLease('u1', 'foreground', const Duration(minutes: 3)), isFalse);
      now = now.add(const Duration(minutes: 4));
      expect(await queue.isLeased('u1'), isFalse);
      expect(await queue.acquireLease('u1', 'foreground', const Duration(minutes: 3)), isTrue);
    });
  });

  group('after the device date was a day ahead', () {
    test('a lease left by a killed process does not lock anyone out', () async {
      now = now.add(const Duration(days: 1));
      for (final key in ['u1', SyncQueue.appLease('u1')]) {
        await queue.acquireLease(key, 'background', const Duration(minutes: 3));
      }
      now = now.subtract(const Duration(days: 1));
      expect(await queue.isLeased(SyncQueue.appLease('u1')), isFalse);
      await add('a');
      expect((await run()).synced, 1);
    });

    test('a small correction does not take a lease from its owner', () async {
      await queue.acquireLease('u1', 'background', const Duration(minutes: 3));
      now = now.subtract(const Duration(seconds: 30));
      expect(await queue.isLeased('u1'), isTrue);
      expect(await queue.acquireLease('u1', 'foreground', const Duration(minutes: 3)), isFalse);
    });

    test('a retry planned then is due now', () async {
      await add('a');
      now = now.add(const Duration(days: 1));
      await queue.markFailed('a', code: 'E', message: 'm', nextAttemptAt: now.add(const Duration(minutes: 2)));
      now = now.subtract(const Duration(days: 1));
      expect(await queue.nextScheduledAttempt('u1'), now);
      // Killed while it was being sent again: still not bound to the wrong date.
      await queue.markUploading('a');
      expect((await run()).synced, 1);
    });

    test('a retry planned with the right date keeps its time', () async {
      await add('a');
      final planned = now.add(const Duration(days: 1));
      await queue.markFailed('a', code: 'E', message: 'm', nextAttemptAt: planned);
      expect(await queue.nextScheduledAttempt('u1'), planned);
      expect((await run()).attempted, 0);
    });
  });

  group('an item that waits for a failed one', () {
    setUp(() async {
      await add('arrival', priority: 1);
      await add('photo', after: const [QueueAfter.soft('arrival')]);
      await queue.markFailed('photo', code: 'E', message: 'm', nextAttemptAt: now.add(const Duration(minutes: 1)));
      await queue.markFailed('arrival', code: 'E', message: 'm', nextAttemptAt: now.add(const Duration(minutes: 10)));
      now = now.add(const Duration(minutes: 2));
    });

    test('does not ask for a run of its own', () async {
      expect(await queue.nextScheduledAttempt('u1'), now.add(const Duration(minutes: 8)));
    });

    test('a run that could send nothing is not a completed sync', () async {
      expect((await run()).attempted, 0);
      expect(await queue.watchLastSuccessfulRun('u1').first, isNull);
      now = now.add(const Duration(minutes: 9));
      expect((await run()).synced, 2);
      expect(await queue.watchLastSuccessfulRun('u1').first, isNotNull);
    });
  });

  test('a run with nothing left to send is a completed sync', () async {
    await run();
    expect(await queue.watchLastSuccessfulRun('u1').first, isNotNull);
  });

  group('background task', () {
    late Directory directory;
    late InMemorySecureStore secure;

    setUp(() {
      directory = Directory.systemTemp.createTempSync('solara_bg');
      secure = InMemorySecureStore();
    });
    tearDown(() => directory.deleteSync(recursive: true));

    AppDatabase openFile() => AppDatabase(NativeDatabase(File('${directory.path}/db.sqlite')));

    Future<AppServices> open() async => AppServices(
          config: testConfig,
          appInfo: testAppInfo,
          secureStore: secure,
          database: openFile(),
          vault: InMemoryVault(),
        );

    List<Override> network({bool reachable = true}) =>
        [networkStatusProvider.overrideWithValue(FakeNetworkStatus(online: reachable))];

    Future<int> pending() async {
      final file = openFile();
      final count = await SyncQueue(file).pendingCount('u1');
      await file.close();
      return count;
    }

    Future<void> prepare({bool appOpen = false}) async {
      final file = openFile();
      final q = SyncQueue(file);
      await q.enqueue(
        userId: 'u1',
        companyId: 'c1',
        draft: const QueueItemDraft(id: 'x', kind: 'unknown-kind', label: 'x', method: 'POST', path: '/x'),
      );
      if (appOpen) await q.acquireLease(SyncQueue.appLease('u1'), 'foreground', const Duration(minutes: 2));
      await file.close();
    }

    Future<void> signIn() => TokenStore(secure).write(StoredSession(
          accessToken: 'a',
          accessTokenExpiresAt: DateTime.now().toUtc().add(const Duration(minutes: 15)),
          refreshToken: 'r',
          userId: 'u1',
          companyId: 'c1',
          rememberMe: true,
          lastRefreshedAt: DateTime.now().toUtc(),
        ));

    test('does nothing without a session and keeps the items', () async {
      await prepare();
      expect(await runBackgroundSync(open), isTrue);
      expect(await pending(), 1);
    });

    test('runs the queue of the stored session', () async {
      await prepare();
      await signIn();
      expect(await runBackgroundSync(open, overrides: network()), isTrue);
      final file = openFile();
      // Unknown to this app version: held, never dropped.
      expect((await SyncQueue(file).findById('x'))!.state, QueueItemState.held);
      await file.close();
    });

    test('stays out of the way while the app is open', () async {
      await prepare(appOpen: true);
      await signIn();
      expect(await runBackgroundSync(open), isTrue);
      final file = openFile();
      expect((await SyncQueue(file).findById('x'))!.state, QueueItemState.queued);
      await file.close();
    });

    test('asks to be run again while another engine holds the queue', () async {
      await prepare();
      await signIn();
      final file = openFile();
      await SyncQueue(file).acquireLease('u1', 'foreground', const Duration(minutes: 3));
      await file.close();
      expect(await runBackgroundSync(open, overrides: network()), isFalse);
      expect(await pending(), 1);
    });

    test('asks to be run again while items are left', () async {
      await prepare();
      await signIn();
      expect(await runBackgroundSync(open, overrides: network(reachable: false)), isFalse);
      expect(await pending(), 1);
    });

    test('asks to be run again when the store cannot be opened', () async {
      expect(await runBackgroundSync(() async => throw StateError('locked')), isFalse);
    });
  });
}
