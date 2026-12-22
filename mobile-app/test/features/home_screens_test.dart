import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_queue.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/jobs/presentation/home/today_screen.dart';
import 'package:solara_field/features/jobs/presentation/profile/profile_screen.dart';

import '../support/fakes.dart';
import '../support/field_fixtures.dart';
import '../support/harness.dart';

void main() {
  /// 09:05 AEDT on 17 December, whatever zone the test machine is in.
  DateTime morning() => DateTime.utc(2026, 12, 16, 22, 5);

  Future<void> pumpSignedIn(WidgetTester tester, TestEnv env, Widget screen) async {
    await tester.binding.setSurfaceSize(const Size(400, 1400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await env.storeSession(me: env.me);
    await tester.pumpWidget(env.wrap(screen));
    for (var i = 0; i < 30 && env.authState(tester) is! AuthSignedIn; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
  }

  group('M03 My day', () {
    testWidgets('without the jobs API it says no jobs are assigned yet, never sample jobs', (tester) async {
      final env = TestEnv()..clock = morning;
      env.adapter.handler = (request) =>
          request.path == '/auth/me' ? FakeResponse(200, meJson()) : FakeResponse.error(404, 'NOT_FOUND');
      await pumpSignedIn(tester, env, const TodayScreen());

      expect(find.text('THU 17 DEC • MELBOURNE'), findsOneWidget);
      expect(find.text('Good morning, Leo'), findsOneWidget);
      expect(find.byKey(const Key('today.noJobsYet')), findsOneWidget);
      expect(find.text('New assignments appear here.'), findsOneWidget);
      expect(find.text('All synced'), findsOneWidget);
      expect(find.byKey(const Key('today.priority')), findsNothing);

      await env.dispose(tester);
    });

    testWidgets('renders the priority job and counts from /field/home', (tester) async {
      final env = TestEnv()..clock = morning;
      env.adapter.handler = (request) => switch (request.path) {
            '/auth/me' => FakeResponse(200, meJson()),
            '/field/home' => FakeResponse(200, homeJson()),
            _ => const FakeResponse(404),
          };
      await pumpSignedIn(tester, env, const TodayScreen());

      expect(find.text('2 jobs today • 1 correction'), findsOneWidget);
      expect(find.text('Linden Road solar'), findsOneWidget);
      expect(find.text('Correction needed'), findsOneWidget);
      expect(find.text('9 / 10'), findsOneWidget);
      expect(find.text('Cypress Road • Kew'), findsOneWidget);
      expect(find.text('17 Dec • 14:30 AEDT / PV inspection'), findsOneWidget);
      expect(find.byTooltip('Alerts, 3 unread alerts'), findsOneWidget);

      await env.dispose(tester);
    });

    testWidgets('a restricted company and failed uploads are shown', (tester) async {
      final env = TestEnv()
        ..me = meJson(restricted: true)
        ..clock = morning;
      env.adapter.handler = (request) =>
          request.path == '/auth/me' ? FakeResponse(200, meJson(restricted: true)) : const FakeResponse(404);
      final queue = SyncQueue(env.db);
      final id = await queue.enqueue(
        userId: 'user-1',
        draft: const QueueItemDraft(kind: QueueKinds.locationConsent, label: 'Location notice', method: 'POST', path: '/auth/consents'),
      );
      await queue.markFailed(id, code: 'SERVER', message: 'Try again', nextAttemptAt: DateTime.now().toUtc().add(const Duration(hours: 1)));

      await pumpSignedIn(tester, env, const TodayScreen());

      expect(find.text('Bayline Solar access is restricted. Saved evidence can still upload.'), findsOneWidget);
      expect(find.text('1 upload needs retry'), findsOneWidget);

      await env.dispose(tester);
    });
  });

  group('M24 My profile', () {
    testWidgets('shows who is signed in and the app version', (tester) async {
      final env = TestEnv();
      env.adapter.handler = (request) => FakeResponse(200, meJson());
      await pumpSignedIn(tester, env, const ProfileScreen());

      expect(find.byKey(const Key('profile.name')), findsOneWidget);
      expect(find.text('Leo Chen'), findsOneWidget);
      expect(find.text('Installer • Bayline Solar'), findsOneWidget);
      expect(find.text('1.0.0 (7)'), findsOneWidget);
      expect(find.text('Permissions'), findsOneWidget);

      await env.dispose(tester);
    });

    testWidgets('signing out with unsent items asks first, then signs out locally', (tester) async {
      final env = TestEnv();
      env.adapter.handler = (request) => switch (request.path) {
            '/auth/me' => FakeResponse(200, meJson()),
            '/auth/logout' => const FakeResponse(204),
            _ => const FakeResponse(404),
          };
      await SyncQueue(env.db).enqueue(
        userId: 'user-1',
        draft: const QueueItemDraft(kind: QueueKinds.deviceUpdate, label: 'Device permissions', method: 'PUT', path: '/auth/device'),
      );
      await pumpSignedIn(tester, env, const ProfileScreen());

      await tester.ensureVisible(find.byKey(const Key('profile.signOut')));
      await tester.tap(find.byKey(const Key('profile.signOut')));
      await tester.pumpAndSettle(const Duration(milliseconds: 50));
      expect(
        find.text("1 item hasn't uploaded. It stays encrypted on this device and uploads after you sign in again."),
        findsOneWidget,
      );

      await tester.tap(find.text('Stay signed in'));
      await tester.pumpAndSettle(const Duration(milliseconds: 50));
      expect(env.authState(tester), isA<AuthSignedIn>());

      await tester.tap(find.byKey(const Key('profile.signOut')));
      await tester.pumpAndSettle(const Duration(milliseconds: 50));
      await tester.tap(find.text('Sign out').last);
      for (var i = 0; i < 20 && env.authState(tester) is! AuthSignedOut; i++) {
        await tester.pump(const Duration(milliseconds: 20));
      }

      expect(env.authState(tester), isA<AuthSignedOut>());
      expect(env.adapter.to('/auth/logout'), hasLength(1));
      final items = await env.db.select(env.db.captureQueueItems).get();
      expect(items, hasLength(1), reason: 'the encrypted queue is kept for the next sign-in');

      await env.dispose(tester);
    });
  });
}
