import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/models/field_feeds.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_controller.dart';
import 'package:solara_field/core/sync/sync_queue.dart';
import 'package:solara_field/features/jobs/presentation/alerts/alerts_screen.dart';
import 'package:solara_field/features/jobs/presentation/home/today_screen.dart';
import 'package:solara_field/features/jobs/presentation/list/jobs_screen.dart';
import 'package:solara_field/features/jobs/presentation/sync/sync_centre_screen.dart';

import '../support/fakes.dart';
import '../support/field_fixtures.dart';
import '../support/harness.dart';
import '../support/screenshots.dart';

void main() {
  setUpAll(loadAppFonts);

  TestEnv build() => TestEnv()
    ..clock = (() => DateTime.utc(2026, 12, 16, 22, 5))
    ..useServer();

  group('whole app', () {
    testWidgets('opens the tabs signed in and refreshes saved jobs', (tester) async {
      final env = build();
      await env.seedPackage();
      await env.pumpApp(tester);
      expect(find.byType(TodayScreen), findsOneWidget);
      await env.resolve(tester, env.container(tester).read(syncControllerProvider.notifier).kick());
      await env.settle(tester);
      expect(env.adapter.requests.map((r) => r.path), contains('/field/jobs/$jobId/package'));
      expect(env.adapter.to('/field/notifications'), isNotEmpty);
      await env.dispose(tester);
    });

    testWidgets('leaving the app hands unsent work to the background task', (tester) async {
      final env = build();
      env.server!.override = (r) => r.path == '/auth/device' ? FakeResponse.error(503, 'DOWN') : null;
      await env.pumpApp(tester);
      final container = env.container(tester);
      await env.resolve(
        tester,
        container.read(syncQueueProvider).enqueue(
              userId: 'user-1',
              draft: const QueueItemDraft(kind: QueueKinds.deviceUpdate, label: 'x', method: 'PUT', path: '/auth/device'),
            ),
      );
      await env.settle(tester);
      for (final state in [AppLifecycleState.inactive, AppLifecycleState.hidden]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await env.settle(tester);
      expect(env.backgroundSync.scheduled, 1);
      expect(
        await env.resolve(tester, container.read(syncQueueProvider).isLeased(SyncQueue.appLease('user-1'))),
        isFalse,
      );
      for (final state in [AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await env.dispose(tester);
    });

    testWidgets('a queue held by the background task is not polled in a loop', (tester) async {
      final env = build();
      final queue = SyncQueue(env.db, clock: () => env.clock());
      final id = await queue.enqueue(
        userId: 'user-1',
        draft: const QueueItemDraft(kind: QueueKinds.deviceUpdate, label: 'x', method: 'PUT', path: '/auth/device'),
      );
      await queue.markFailed(id, code: 'E', message: 'm', nextAttemptAt: DateTime.utc(2026, 12, 1));
      await queue.acquireLease('user-1', 'background', const Duration(minutes: 3));
      await env.pumpApp(tester);
      expect(env.adapter.to('/auth/device'), isEmpty);
      await env.resolve(tester, queue.releaseLease('user-1', 'background'));
      await tester.pump(const Duration(seconds: 6));
      await env.settle(tester);
      expect(env.adapter.to('/auth/device'), hasLength(1));
      await env.dispose(tester);
    });

    testWidgets('a push signal reads the notifications', (tester) async {
      final env = build();
      await env.pumpApp(tester);
      env.server!.notifications = [notificationJson('n1')];
      env.push.signal();
      await env.settle(tester);
      final container = env.container(tester)..listen(notificationsProvider, (_, _) {});
      await env.settle(tester);
      expect(container.read(unreadNotificationsProvider), 1);
      await env.dispose(tester);
    });

    testWidgets('coming back online sends what is waiting', (tester) async {
      final env = build();
      env.network.online = false;
      await env.pumpApp(tester);
      await env.resolve(
        tester,
        env.container(tester).read(syncQueueProvider).enqueue(
              userId: 'user-1',
              draft: const QueueItemDraft(kind: QueueKinds.deviceUpdate, label: 'x', method: 'PUT', path: '/auth/device'),
            ),
      );
      await env.settle(tester);
      expect(env.adapter.to('/auth/device'), isEmpty);
      env.network.online = true;
      await env.settle(tester);
      expect(env.adapter.to('/auth/device'), hasLength(1));
      await env.dispose(tester);
    });
  });

  group('M22 jobs', () {
    testWidgets('lists the jobs of today', (tester) async {
      final env = build();
      await env.pumpScreen(tester, const JobsScreen());
      expect(find.text('Today 1'), findsOneWidget);
      expect(find.text('18 Linden Road, Brighton'), findsOneWidget);
      expect(find.text('1 of 5'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('empty, offline without a copy, offline with a copy', (tester) async {
      final env = build();
      env.server!.jobLists['today'] = jobListJson([]);
      await env.pumpScreen(tester, const JobsScreen());
      expect(find.text('No jobs today'), findsOneWidget);

      env.server!.override = (_) => const FakeResponse.offline();
      env.container(tester).invalidate(jobsFeedProvider(JobScope.today));
      await env.settle(tester);
      expect(find.textContaining('Offline • updated 09:05 AEDT'), findsOneWidget);
      await env.dispose(tester);

      final fresh = build();
      fresh.server!.override = (r) => r.path == '/field/jobs' ? const FakeResponse.offline() : null;
      await fresh.pumpScreen(tester, const JobsScreen());
      expect(find.text("You're offline"), findsOneWidget);
      await fresh.dispose(tester);
    });
  });

  group('M23 alerts', () {
    testWidgets('shows, groups and reads notifications', (tester) async {
      final env = build();
      env.server!.notifications = [
        notificationJson('n1'),
        notificationJson('n2', title: 'New assignment', createdAt: '2026-12-15T22:00:00.000Z', readAt: '2026-12-15T23:00:00.000Z'),
      ];
      await env.pumpScreen(tester, const AlertsScreen());
      expect(find.text('Today'), findsOneWidget);
      expect(find.text('Yesterday'), findsOneWidget);
      await tester.tap(find.text('Battery serials returned'));
      await env.settle(tester);
      expect(env.server!.readNotifications, ['n1']);
      await env.dispose(tester);
    });

    testWidgets('empty', (tester) async {
      final env = build();
      await env.pumpScreen(tester, const AlertsScreen());
      expect(find.byKey(const Key('alerts.empty')), findsOneWidget);
      await env.dispose(tester);
    });
  });

  testWidgets('M13 labels every state in words', (tester) async {
    final env = build()..network.online = false;
    final queue = SyncQueue(env.db, clock: () => env.clock());
    Future<String> add(String label) => queue.enqueue(
          userId: 'user-1',
          companyId: 'company-1',
          draft: QueueItemDraft(kind: QueueKinds.asset, label: label, method: 'POST', path: '/x', jobNumber: 'SL-1048'),
        );
    final uploading = await add('One');
    await queue.markUploading(uploading);
    await queue.setProgress(uploading, 0.4);
    await queue.markFailed(await add('Two'), code: 'E', message: 'Server busy', nextAttemptAt: env.clock().add(const Duration(minutes: 10)));
    await queue.markHeld(await add('Three'), code: 'STAGE_CLOSED', message: 'This stage is closed.');
    await queue.markHeld(await add('Four'), code: 'DUPLICATE_SERIAL', message: 'Already recorded.');
    await env.pumpScreen(tester, const SyncCentreScreen());
    for (final text in ['Uploading 40%', 'Retry', 'Not received', 'Duplicate', '2 items waiting', '2 items need attention']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    await env.dispose(tester);
  });

  for (final (id, screen) in <(String, Widget)>[
    ('M03', const TodayScreen()),
    ('M22', const JobsScreen()),
    ('M23', const AlertsScreen()),
    ('M13', const SyncCentreScreen()),
  ]) {
    testWidgets('$id fits a small phone at 200% text', (tester) async {
      final env = build();
      env.server!.notifications = [notificationJson('n1')];
      await env.pumpScreen(tester, screen, size: const Size(320, 568), textScale: 2);
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  }

  test('paths with ids are escaped and recognised as signed-in', () {
    expect(Routes.job('a/b?c'), '/job/a%2Fb%3Fc');
    expect(Routes.camera('j', 't', slotId: 's'), '/job/j/task/t/camera?slot=s');
    expect(Routes.camera('j', 't'), '/job/j/task/t/camera');
    expect(Routes.scanResult('j', 't', 'c'), '/job/j/task/t/scan/c');
    expect(Routes.isSignedIn(Routes.checklist('j')), isTrue);
    expect(Routes.isSignedIn('/jobber'), isFalse);
  });
}
