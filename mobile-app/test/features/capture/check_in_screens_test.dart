import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/routing/app_router.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/features/capture/presentation/check_in/check_in_screen.dart';
import 'package:solara_field/features/capture/presentation/check_in/location_alert_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import 'capture_test_support.dart';

void main() {
  setUpAll(loadAppFonts);

  late TestEnv env;
  // 08:36 AEDT on the day of the visit.
  DateTime now = DateTime.utc(2026, 12, 16, 21, 36);

  setUp(() {
    now = DateTime.utc(2026, 12, 16, 21, 36);
    env = TestEnv()..clock = () => now;
    env.useServer();
  });

  Future<List<QueueItem>> queued(WidgetTester tester, String kind) async {
    final items = await env.resolve(tester, env.db.select(env.db.captureQueueItems).get());
    return [for (final i in items) if (i.kind == kind) i];
  }

  Future<void> tap(WidgetTester tester, String key) => tapOn(tester, env, find.byKey(Key(key)));

  Finder enabledButton(String key) => find.descendant(
        of: find.byKey(Key(key)),
        matching: find.byWidgetPredicate((w) => w is FilledButton && w.enabled),
      );

  group('M06 site check-in', () {
    const screen = CheckInScreen(jobId: jobId);

    testWidgets('in range: shows the reading, records the arrival and opens the first task', (tester) async {
      env.location.current = reading(at: now);
      await env.pumpScreen(tester, screen);
      expect(find.text('Linden Road solar'), findsOneWidget);
      expect(find.text('SL-1048 / Brighton, VIC'), findsOneWidget);
      expect(find.text('In range'), findsOneWidget);
      expect(find.text('19 m'), findsOneWidget);
      expect(find.text('±6 m'), findsOneWidget);
      expect(find.text('08:36 AEDT'), findsOneWidget);
      expect(find.text('\u221237.90543, 144.99420'), findsOneWidget);
      expect(find.text('Within site radius'), findsOneWidget);
      await saveScreenshot(tester, 'M06');

      await tap(tester, 'checkIn.start');
      expect(env.pushed.single, Routes.camera(jobId, taskId('ARR-01'), slotId: slotId('ARR-01', 1)));
      expect(await queued(tester, QueueKinds.checkIn), hasLength(1));
      expect(env.location.listeners, 0, reason: 'GPS stops with the screen');
      await env.dispose(tester);
    });

    testWidgets('out of range: explained, not recorded, retry and location problem offered', (tester) async {
      env.location.current = reading(at: now, lat: farLat);
      await env.pumpScreen(tester, screen);
      expect(find.text('Out of range'), findsOneWidget);
      expect(find.text('You are 130 m from the confirmed pin. The site radius is 100 m.'), findsOneWidget);
      expect(find.byKey(const Key('checkIn.start')), findsNothing);

      env.location.current = reading(at: now);
      await tap(tester, 'checkIn.retry');
      expect(find.text('In range'), findsOneWidget);

      await tap(tester, 'checkIn.problem');
      expect(env.pushed.single, matches('^/job/$jobId/check-in/[0-9a-f-]{36}/alert\$'));
      expect(await queued(tester, QueueKinds.checkIn), isEmpty);
      await env.dispose(tester);
    });

    testWidgets('a reading that goes stale closes the start button', (tester) async {
      env.location.current = reading(at: now);
      await env.pumpScreen(tester, screen);
      expect(enabledButton('checkIn.start'), findsOneWidget);
      now = now.add(const Duration(seconds: 45));
      await tester.pump(const Duration(seconds: 1));
      await tester.pump();
      expect(find.text('Stale reading'), findsOneWidget);
      expect(find.byKey(const Key('checkIn.retry')), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('no fix: searching first, then says there is no reading', (tester) async {
      await env.pumpScreen(tester, screen);
      expect(find.text('Locating…'), findsOneWidget);
      expect(enabledButton('checkIn.wait'), findsNothing);
      expect(find.text('—'), findsNWidgets(3), reason: 'no value is made up');
      now = now.add(const Duration(seconds: 31));
      await tester.pump(const Duration(seconds: 1));
      await tester.pump();
      expect(find.text('No GPS reading'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('location denied opens the settings', (tester) async {
      env.location.granted = LocationAccess.denied;
      await env.pumpScreen(tester, screen);
      expect(find.text('Precise location is required for check-in.'), findsOneWidget);
      await tap(tester, 'checkIn.settings');
      expect(env.permissions.settingsOpened, 1);
      await env.dispose(tester);
    });

    testWidgets('a simulated location and a missing pin cannot be checked in', (tester) async {
      env.location.current = reading(at: now, mock: true);
      await env.pumpScreen(tester, screen);
      expect(find.text('Location anomaly'), findsWidgets);
      expect(enabledButton('checkIn.blocked'), findsNothing);
      await env.dispose(tester);

      env = TestEnv()..clock = () => now;
      env.useServer().packages[jobId] = packageJson(job: jobJson(withPin: false));
      env.location.current = reading(at: now);
      await env.pumpScreen(tester, screen);
      expect(find.text('No confirmed site pin'), findsOneWidget);
      expect(enabledButton('checkIn.blocked'), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('offline: works from the saved job and says the check-in syncs later', (tester) async {
      env.network.online = false;
      env.server!.override = (_) => const FakeResponse.offline();
      await env.seedPackage(package: packageJson());
      env.location.current = reading(at: now);
      await env.pumpScreen(tester, screen);
      expect(find.text("You're offline"), findsOneWidget);
      await tap(tester, 'checkIn.start');
      expect(env.pushed, hasLength(1));
      expect((await queued(tester, QueueKinds.checkIn)).single.state, isNot(QueueItemState.synced));
      await env.dispose(tester);
    });

    testWidgets('offline without a saved job asks for the download', (tester) async {
      env.server!.override = (r) => r.uri.path.contains('package') ? const FakeResponse.offline() : null;
      await env.pumpScreen(tester, screen);
      expect(find.byKey(const Key('job.notSaved')), findsOneWidget);
      env.server!.override = null;
      env.location.current = reading(at: now);
      await tester.tap(find.text('Retry'));
      await env.settle(tester, pumps: 25);
      expect(find.text('In range'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('no longer assigned and server errors are told apart', (tester) async {
      env.server!.packages.clear();
      await env.pumpScreen(tester, screen);
      expect(find.text("You're no longer assigned to this job"), findsOneWidget);
      await tester.tap(find.text('Back to jobs'));
      await env.settle(tester);
      expect(env.pushed.single, Routes.jobs);
      await env.dispose(tester);

      env = TestEnv()..clock = () => now;
      env.useServer().override =
          (r) => r.uri.path.contains('package') ? FakeResponse.error(503, 'UNAVAILABLE') : null;
      await env.pumpScreen(tester, screen);
      expect(find.text("Couldn't load this job."), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('an arrival of today is shown, and another one can be recorded', (tester) async {
      env.location.current = reading(at: now);
      useTallPhone(tester);
      await env.pumpApp(tester, location: Routes.checkIn(jobId));
      await tap(tester, 'checkIn.start');
      expect(find.text('Start selfie'), findsOneWidget);
      env.container(tester).read(appRouterProvider).go(Routes.checkIn(jobId));
      await env.settle(tester, pumps: 40);
      expect(find.text('Arrival recorded'), findsOneWidget);
      expect(find.text('17 Dec • 08:36 AEDT'), findsOneWidget);
      expect(env.location.listeners, 0);
      await tap(tester, 'checkIn.again');
      expect(find.text('In range'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('an arrival on a job without a site pin does not claim that GPS was missing', (tester) async {
      await env.seedPackage(package: packageJson(job: jobJson(withPin: false)));
      env.server!.packages[jobId] = packageJson(job: jobJson(withPin: false));
      env.location.current = reading(at: now);
      await env.resolve(
        tester,
        env.db.into(env.db.localCheckIns).insert(LocalCheckInsCompanion.insert(
              id: 'arrival-1',
              userId: 'user-1',
              companyId: 'company-1',
              jobId: jobId,
              deviceCode: 'ok',
              deviceAccepted: true,
              payloadJson: '{"fix":{"lat":$nearLat,"lng":$pinLng}}',
              capturedAt: now,
            )),
      );
      await env.pumpScreen(tester, screen);
      expect(find.text('No site pin'), findsOneWidget);
      expect(find.text('No GPS'), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('an arrival the server refuses is explained and a new one is offered', (tester) async {
      useTallPhone(tester);
      env.server!.override = (r) => r.method == 'POST' && r.uri.path.endsWith('/check-ins')
          ? const FakeResponse(200, {
              'checkInId': 'server-1',
              'status': 'out_of_range',
              'accepted': false,
              'flags': ['OUT_OF_RADIUS'],
              'receivedLocal': '17 Dec 2026 • 08:36 AEDT',
            })
          : null;
      env.location.current = reading(at: now);
      await env.pumpApp(tester, location: Routes.checkIn(jobId));
      await tap(tester, 'checkIn.start');
      await env.resolve(tester, env.syncNow(env.container(tester), ignoreBackoff: true));
      env.container(tester).read(appRouterProvider).go(Routes.checkIn(jobId));
      await env.settle(tester, pumps: 40);
      expect(find.text('Arrival recorded'), findsNothing);
      expect(find.byKey(const Key('checkIn.refused')), findsOneWidget);
      expect(find.textContaining('It was outside the site radius.'), findsOneWidget);
      expect(enabledButton('checkIn.start'), findsOneWidget);
      await tap(tester, 'checkIn.start');
      expect(await env.resolve(tester, env.db.select(env.db.localCheckIns).get()), hasLength(2));
      await env.dispose(tester);
    });

    testWidgets('holds at 320 x 568 with text at 200%', (tester) async {
      env.location.current = reading(at: now, lat: farLat, accuracyM: 12);
      await env.pumpScreen(tester, screen, size: const Size(320, 568), textScale: 2);
      await reveal(tester, find.byKey(const Key('checkIn.problem')));
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  });

  group('M09 location alert', () {
    const arrivalId = '12121212-1212-4212-8212-121212121212';
    const screen = LocationAlertScreen(jobId: jobId, arrivalId: arrivalId);

    final reasons = <String, (LocationAccess, LocationReading? Function(), String, String)>{
      'denied': (LocationAccess.denied, () => null, 'Location is turned off', 'alert.settings'),
      'approximate': (
        LocationAccess.preciseOff,
        () => reading(at: now),
        'Precise location is off',
        'alert.settings',
      ),
      'no fix': (LocationAccess.granted, () => null, 'No GPS reading', 'alert.retry'),
      'simulated': (
        LocationAccess.granted,
        () => reading(at: now, mock: true),
        "Location can't be trusted",
        'alert.retry',
      ),
      'stale': (
        LocationAccess.granted,
        () => reading(at: now.subtract(const Duration(minutes: 2))),
        'Reading is out of date',
        'alert.retry',
      ),
      'low accuracy': (
        LocationAccess.granted,
        () => reading(at: now, accuracyM: 38),
        'GPS accuracy is too low',
        'alert.retry',
      ),
      'out of range': (
        LocationAccess.granted,
        () => reading(at: now, lat: farLat),
        'Location needs attention',
        'alert.retry',
      ),
    };
    for (final MapEntry(:key, value: (access, current, title, action)) in reasons.entries) {
      testWidgets('$key has its own copy and action', (tester) async {
        env.location
          ..granted = access
          ..current = current();
        await env.pumpScreen(tester, screen);
        expect(find.text(title), findsOneWidget);
        expect(find.byKey(Key(action)), findsOneWidget);
        expect(find.byKey(const Key('alert.review')), key == 'simulated' ? findsNothing : findsOneWidget);
        if (key == 'out of range') await saveScreenshot(tester, 'M09');
        await env.dispose(tester);
      });
    }

    testWidgets('retry waits for a new reading and leaves when it is in range', (tester) async {
      env.location.current = reading(at: now, accuracyM: 38);
      await env.pumpScreen(tester, screen);
      env.location.current = null;
      await tap(tester, 'alert.retry');
      expect(find.text('Getting a new reading…'), findsOneWidget);
      env.location.emit(reading(at: now));
      await env.settle(tester);
      expect(env.pushed.single, Routes.checkIn(jobId));
      await env.dispose(tester);
    });

    testWidgets('retry gives up after the timeout', (tester) async {
      await env.pumpScreen(tester, screen);
      await tap(tester, 'alert.retry');
      now = now.add(const Duration(seconds: 31));
      await tester.pump(const Duration(seconds: 1));
      await env.settle(tester);
      expect(find.text('No GPS reading'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('site review: validates, is queued for this arrival and opens the check-in', (tester) async {
      env.network.online = false;
      env.server!.override = (_) => const FakeResponse.offline();
      await env.seedPackage(package: packageJson());
      env.location.current = reading(at: now, lat: farLat);
      useTallPhone(tester);
      await env.pumpApp(tester, location: Routes.checkIn(jobId));
      await tap(tester, 'checkIn.problem');
      await tap(tester, 'alert.review');
      await tap(tester, 'review.send');
      expect(find.text('Choose a reason.'), findsOneWidget);
      expect(find.text('Describe the problem in at least 10 characters.'), findsOneWidget);
      expect(await queued(tester, QueueKinds.siteReview), isEmpty);

      await tap(tester, 'review.pinIncorrect');
      await tester.enterText(find.byKey(const Key('review.note')), 'The pin is on the neighbour block.');
      await tap(tester, 'review.send');
      expect(await queued(tester, QueueKinds.siteReview), hasLength(1));
      // Back on M06: the same arrival may now be recorded, still flagged.
      expect(find.text('Site check-in'), findsOneWidget);
      expect(find.text('Site review requested'), findsWidgets);
      expect(enabledButton('checkIn.start'), findsOneWidget);
      final review = (await env.resolve(tester, env.db.select(env.db.localSiteReviews).get())).single;
      await tap(tester, 'checkIn.start');
      expect((await queued(tester, QueueKinds.checkIn)).single.id, review.checkInId);
      await env.dispose(tester);
    });

    testWidgets('holds at 320 x 568 with text at 200%, form included', (tester) async {
      env.location.current = reading(at: now, lat: farLat, accuracyM: 38);
      await env.pumpScreen(tester, screen, size: const Size(320, 568), textScale: 2);
      await tap(tester, 'alert.review');
      await tester.ensureVisible(find.text('Cancel'));
      await tester.pump();
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  });
}
