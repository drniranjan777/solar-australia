import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/routing/app_router.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/time/server_clock.dart';
import 'package:solara_field/features/capture/presentation/camera/evidence_camera_screen.dart';
import 'package:solara_field/features/capture/presentation/review/evidence_review_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import 'capture_test_support.dart';

Map<String, Object?> _selfie(
  String code,
  String stage, {
  String? instruction,
  String? closedAt,
  List<Map<String, Object?>>? slots,
}) =>
    {
      ...taskJson(
        code,
        label: code,
        stage: stage,
        evidenceType: 'selfie',
        cameraDefault: 'front',
        correctionPolicy: stage == 'arrival' ? 'retake_current_stage' : 'escalate_historic',
        timeSensitive: true,
        stageClosedAt: closedAt,
        slots: slots,
      ),
      'instruction': ?instruction,
    };

final Map<String, Object?> _property =
    {...taskJson('ARR-02', label: 'Property photo', displayOrder: 30), 'instruction': 'Show the front of the property.'};

void main() {
  setUpAll(loadAppFonts);

  late TestEnv env;
  // 08:42 AEDT on the day of the visit.
  DateTime now = DateTime.utc(2026, 12, 16, 21, 42);

  void start(List<Map<String, Object?>> tasks) {
    now = DateTime.utc(2026, 12, 16, 21, 42);
    env = TestEnv()..clock = () => now;
    env.useServer().packages[jobId] = packageJson(tasks: tasks);
    env.location.current = reading(at: now);
  }

  EvidenceCameraScreen camera(String code) => EvidenceCameraScreen(jobId: jobId, taskId: taskId(code));

  Future<void> tap(WidgetTester tester, Finder target) => tapOn(tester, env, target);

  Finder key(String value) => find.byKey(Key(value));

  Future<List<LocalCapture>> captures(WidgetTester tester) =>
      env.resolve(tester, env.db.select(env.db.localCaptures).get());

  Future<List<String>> kinds(WidgetTester tester) async =>
      [for (final i in await env.resolve(tester, env.db.select(env.db.captureQueueItems).get())) i.kind];

  bool shutterEnabled(WidgetTester tester) =>
      tester.widget<InkWell>(find.descendant(of: key('camera.shutter'), matching: find.byType(InkWell))).onTap != null;

  /// A draft of [code], as left behind by the camera screen.
  Future<CaptureRecord> draft(
    WidgetTester tester,
    String code, {
    LocationReading? at,
    bool withFix = true,
  }) async {
    final package = JobPackage.fromJson(env.server!.packages[jobId]!);
    final task = package.task(taskId(code))!;
    final target = CaptureTarget(package: package, task: task, slot: task.slots.first);
    final service = env.container(tester).read(captureServiceProvider);
    return env.resolve(
      tester,
      env.camera.open(target.defaultFacing).then((session) => service.capture(
            target: target,
            camera: session,
            location: withFix
                ? LocationSnapshot(access: LocationAccess.granted, reading: at ?? reading(at: now))
                : const LocationSnapshot(access: LocationAccess.granted),
          )),
    );
  }

  /// The running app, then a draft opened for review.
  Future<CaptureRecord> openDraft(WidgetTester tester, String code, {LocationReading? at, bool withFix = true}) async {
    await env.seedPackage(package: env.server!.packages[jobId]);
    if (tester.view.physicalSize.width != 375) useTallPhone(tester);
    await env.pumpApp(tester);
    final record = await draft(tester, code, at: at, withFix: withFix);
    env.container(tester).read(appRouterProvider).go(Routes.review(jobId, record.id));
    await env.settle(tester, pumps: 30);
    return record;
  }

  for (final error in <Object>[
    const CameraGatewayException(CameraProblem.failed),
    const FileSystemException('No space left on device'),
    StateError('unforeseen'),
  ]) {
    testWidgets('a failed shutter (${error.runtimeType}) is told and can be tried again', (tester) async {
      start([_property]);
      await env.pumpScreen(tester, camera('ARR-02'));
      await env.settle(tester, pumps: 25);
      env.camera.pictureError = error;
      await tap(tester, key('camera.shutter'));
      expect(find.text('The photo was not taken. Try again.'), findsOneWidget);
      expect(await captures(tester), isEmpty);
      expect(shutterEnabled(tester), isTrue);

      env.camera.pictureError = null;
      await tap(tester, key('camera.shutter'));
      expect(await captures(tester), hasLength(1));
      await env.dispose(tester);
    });
  }

  testWidgets('a camera file that cannot be removed does not hide the saved photo', (tester) async {
    start([_property]);
    final folder = Directory.systemTemp.createTempSync('solara_temp');
    final stuck = File('${folder.path}/CAP1.jpg')..writeAsBytesSync([1, 2, 3]);
    final lock = stuck.openSync(mode: FileMode.append)..lockSync();
    addTearDown(() {
      lock.closeSync();
      folder.deleteSync(recursive: true);
    });
    env.camera.tempPath = stuck.path;
    await env.pumpScreen(tester, camera('ARR-02'));
    await env.settle(tester, pumps: 25);
    await tap(tester, key('camera.shutter'));
    final saved = (await captures(tester)).single;
    expect(env.pushed.single, Routes.review(jobId, saved.id));
    await env.dispose(tester);
  });

  group('camera', () {
    final variants = {
      'M07': ('ARR-02', _property, 'Property photo', 'Show the front of the property.', CameraFacing.rear),
      'M27': (
        'ARR-01',
        _selfie('ARR-01', 'arrival', instruction: 'Show your face and the letterbox.'),
        'Start selfie',
        'Show your face and the letterbox.',
        CameraFacing.front,
      ),
      'M28': (
        'MID-01',
        _selfie('MID-01', 'installation', instruction: 'Include the rails behind you.'),
        'Mid-stage selfie',
        'Include the rails behind you.',
        CameraFacing.front,
      ),
      'M29': (
        'END-02',
        _selfie('END-02', 'completion', instruction: 'Show the installed system. Follow site safety rules.'),
        'Completion selfie',
        'Show the installed system. Follow site safety rules.',
        CameraFacing.front,
      ),
    };
    for (final MapEntry(key: id, value: (code, task, title, instruction, facing)) in variants.entries) {
      testWidgets('$id: title, instruction, lens and live readings follow the task', (tester) async {
        start([task]);
        await env.pumpScreen(tester, camera(code));
        expect(find.text(title), findsOneWidget);
        expect(find.text(instruction), findsOneWidget);
        expect(find.text('SL-1048'), findsOneWidget);
        expect(find.text('GPS ±6 m'), findsOneWidget);
        expect(find.text('19 m from site'), findsOneWidget);
        expect(find.text('08:42 AEDT'), findsOneWidget);
        expect(find.text('Capture the actual stage. No gallery uploads.'), findsOneWidget);
        expect(env.camera.last.facing, facing);
        await saveScreenshot(tester, id);
        await env.dispose(tester);
        expect(env.camera.last.disposed, isTrue);
        expect(env.location.listeners, 0);
      });
    }

    testWidgets('shutter freezes the reading and opens the review', (tester) async {
      start([_property]);
      await env.pumpScreen(tester, camera('ARR-02'));
      await tap(tester, key('camera.shutter'));
      final saved = (await captures(tester)).single;
      expect(env.pushed.single, Routes.review(jobId, saved.id));
      expect(CaptureRecord(row: saved).accuracyM, 6);
      expect(await kinds(tester), isEmpty, reason: 'nothing is queued before "Use photo"');
      await env.dispose(tester);
    });

    testWidgets('no GPS never blocks the photo and is recorded as missing', (tester) async {
      start([_property]);
      env.location.current = null;
      await env.pumpScreen(tester, camera('ARR-02'));
      expect(find.text('No GPS'), findsWidgets);
      expect(find.text('You can still take the photo. It will be flagged for review.'), findsOneWidget);
      await tap(tester, key('camera.shutter'));
      final metadata = CaptureRecord(row: (await captures(tester)).single).metadata;
      expect(metadata.containsKey('fix') && metadata['fix'] == null, isTrue);
      await env.dispose(tester);
    });

    testWidgets('a bad reading links to the location alert with the camera off', (tester) async {
      start([_property]);
      env.location.current = reading(at: now, lat: farLat);
      await env.pumpScreen(tester, camera('ARR-02'));
      expect(find.text('130 m from site (out of range)'), findsOneWidget);
      await tap(tester, key('camera.gps'));
      expect(env.pushed.single, endsWith('/alert'));
      expect(env.camera.last.disposed, isTrue);
      await env.dispose(tester);
    });

    testWidgets('flash and lens controls', (tester) async {
      start([_property]);
      await env.pumpScreen(tester, camera('ARR-02'));
      await tap(tester, key('camera.torch'));
      expect(env.camera.last.torch, isTrue);
      await tap(tester, key('camera.switch'));
      expect(env.camera.last.facing, CameraFacing.front);
      expect(env.camera.sessions.first.disposed, isTrue);
      await tap(tester, key('camera.torch'));
      expect(find.text('This camera has no flash.'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('camera permission denied opens the settings', (tester) async {
      start([_property]);
      env.camera.problem = CameraProblem.permissionDenied;
      await env.pumpScreen(tester, camera('ARR-02'));
      expect(find.text('Camera access needed'), findsOneWidget);
      expect(shutterEnabled(tester), isFalse);
      await tap(tester, find.text('Open settings'));
      expect(env.permissions.settingsOpened, 1);
      await env.dispose(tester);
    });

    testWidgets('a camera that fails can be started again', (tester) async {
      start([_property]);
      env.camera.problem = CameraProblem.failed;
      await env.pumpScreen(tester, camera('ARR-02'));
      env.camera.problem = null;
      await tap(tester, find.text('Try again'));
      expect(shutterEnabled(tester), isTrue);
      await env.dispose(tester);
    });

    testWidgets('a full device blocks the shutter and says why; low storage only warns', (tester) async {
      start([_property]);
      env.storage.free = 50 * 1000 * 1000;
      await env.pumpScreen(tester, camera('ARR-02'));
      expect(key('camera.storageFull'), findsOneWidget);
      expect(shutterEnabled(tester), isFalse);
      await env.dispose(tester);

      start([_property]);
      env.storage.free = 300 * 1000 * 1000;
      await env.pumpScreen(tester, camera('ARR-02'));
      expect(find.textContaining('Device storage is low'), findsOneWidget);
      expect(shutterEnabled(tester), isTrue);
      await env.dispose(tester);
    });

    testWidgets('a passed stage never opens the camera', (tester) async {
      start([_selfie('MID-01', 'installation', closedAt: '2026-12-16T20:00:00.000Z')]);
      await env.pumpScreen(tester, camera('MID-01'));
      expect(find.text('The mid-installation stage has passed'), findsOneWidget);
      expect(env.camera.sessions, isEmpty);
      expect(shutterEnabled(tester), isFalse);
      await env.dispose(tester);
    });

    testWidgets('check-in comes first', (tester) async {
      start(defaultTasks());
      await env.pumpScreen(tester, camera('ARR-02'));
      expect(find.text('Check in at the site first.'), findsOneWidget);
      expect(env.camera.sessions, isEmpty);
      await tap(tester, find.text('Check in'));
      expect(env.pushed.single, Routes.checkIn(jobId));
      await env.dispose(tester);
    });

    testWidgets('an unfinished photo is offered instead of a second one', (tester) async {
      start([_property]);
      await env.seedPackage(package: env.server!.packages[jobId]);
      useTallPhone(tester);
      await env.pumpApp(tester);
      final record = await draft(tester, 'ARR-02');
      final opened = env.camera.sessions.length;
      env.container(tester).read(appRouterProvider).go(Routes.camera(jobId, taskId('ARR-02')));
      await env.settle(tester, pumps: 30);
      expect(key('camera.draft'), findsOneWidget);
      expect(env.camera.sessions, hasLength(opened));
      await tap(tester, find.text('Review photo'));
      expect(key('review.use'), findsOneWidget);
      expect((await captures(tester)).single.id, record.id);
      await env.dispose(tester);
    });

    testWidgets('offline from the saved job; a removed task is explained', (tester) async {
      start([_property]);
      await env.seedPackage(package: env.server!.packages[jobId]);
      env.network.online = false;
      env.server!.override = (_) => const FakeResponse.offline();
      await env.pumpScreen(tester, camera('ARR-02'));
      expect(find.textContaining("You're offline."), findsOneWidget);
      expect(shutterEnabled(tester), isTrue);
      await env.dispose(tester);

      start([_property]);
      await env.pumpScreen(tester, camera('GONE'));
      expect(find.text('This task is no longer in the job'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('the camera closes while the app is hidden', (tester) async {
      start([_property]);
      await env.pumpScreen(tester, camera('ARR-02'));
      for (final state in [AppLifecycleState.inactive, AppLifecycleState.hidden]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await env.settle(tester);
      expect(env.camera.last.disposed, isTrue);
      expect(env.location.listeners, 0);
      for (final state in [AppLifecycleState.inactive, AppLifecycleState.resumed]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await env.settle(tester);
      expect(env.camera.sessions, hasLength(2));
      expect(env.camera.last.disposed, isFalse);
      await env.dispose(tester);
    });

    testWidgets('controls are labelled, and the layout holds at 320 x 568 with text at 200%', (tester) async {
      final semantics = tester.ensureSemantics();
      start([_property]);
      env.location.current = reading(at: now, lat: farLat, accuracyM: 38);
      await env.pumpScreen(tester, camera('ARR-02'), size: const Size(320, 568), textScale: 2);
      expect(tester.takeException(), isNull);
      expect(find.bySemanticsLabel('Take photo'), findsOneWidget);
      expect(find.byTooltip('Switch camera'), findsOneWidget);
      expect(find.byTooltip('Flash off'), findsOneWidget);
      semantics.dispose();
      await env.dispose(tester);

      start([_property]);
      await env.pumpScreen(tester, camera('ARR-02'), size: const Size(320, 568));
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  });

  group('review', () {
    final variants = {
      'M08': ('ARR-02', _property, 'Review photo'),
      'M45': ('ARR-01', _selfie('ARR-01', 'arrival'), 'Start evidence'),
      'M46': ('MID-01', _selfie('MID-01', 'installation'), 'Mid-stage evidence'),
      'M47': ('END-02', _selfie('END-02', 'completion'), 'Completion evidence'),
    };
    for (final MapEntry(key: id, value: (code, task, title)) in variants.entries) {
      testWidgets('$id: image, place and time together; a draft may be retaken', (tester) async {
        tester.view
          ..devicePixelRatio = 1
          ..physicalSize = const Size(375, 812);
        addTearDown(tester.view.reset);
        start([task]);
        await openDraft(tester, code);
        expect(find.text(title), findsOneWidget);
        expect(find.text('Inside 100 m'), findsOneWidget);
        expect(find.text('19 m'), findsOneWidget);
        expect(find.text('±6 m'), findsOneWidget);
        expect(find.text('17 Dec • 08:42 AEDT'), findsOneWidget);
        expect(find.text('\u221237.90543, 144.99420'), findsOneWidget);
        expect(tester.widget<OutlinedButton>(
          find.descendant(of: key('review.retake'), matching: find.byType(OutlinedButton)),
        ).enabled, isTrue);
        await saveScreenshot(tester, id);
        await env.dispose(tester);
      });
    }

    testWidgets('use photo queues it once and opens the next task of the stage', (tester) async {
      start([_selfie('ARR-01', 'arrival'), _property]);
      final record = await openDraft(tester, 'ARR-01');
      await tap(tester, key('review.use'));
      expect(find.text('Show the front of the property.'), findsOneWidget);
      expect((await captures(tester)).single.state, isNot(LocalCaptureState.draft));
      expect((await kinds(tester)).where((k) => k == QueueKinds.asset), hasLength(1));
      expect(record.row.sha256, (await captures(tester)).single.sha256);
      await env.dispose(tester);
    });

    testWidgets('a returned photo is taken again from its correction and leads to the resubmission', (tester) async {
      final issue = issueRefJson();
      start([
        {..._property, 'status': 'returned', 'correctionPolicy': 'retake_any_time', 'openIssue': issue},
      ]);
      await env.pumpScreen(tester, camera('ARR-02'));
      await env.settle(tester, pumps: 25);
      expect(find.text('This task was returned'), findsOneWidget, reason: 'the correction belongs to somebody else');
      await env.dispose(tester);

      start([
        {..._property, 'status': 'returned', 'correctionPolicy': 'retake_any_time', 'openIssue': issue},
      ]);
      final package = env.server!.packages[jobId] = {
        ...env.server!.packages[jobId]!,
        'myIssues': [
          {...issue, 'taskId': taskId('ARR-02'), 'slotIds': <String>[], 'reasonCode': 'unclear'},
        ],
      };
      await env.seedPackage(package: package);
      await env.pumpScreen(tester, camera('ARR-02'));
      await env.settle(tester, pumps: 25);
      expect(shutterEnabled(tester), isTrue);
      await tap(tester, key('camera.shutter'));
      final saved = (await captures(tester)).single;
      await tester.pumpWidget(const SizedBox());
      await env.pumpScreen(tester, EvidenceReviewScreen(jobId: jobId, captureId: saved.id));
      await reveal(tester, key('review.use'));
      expect(find.textContaining('This photo answers COR-0007.'), findsOneWidget);
      await tap(tester, key('review.use'));
      expect(env.pushed.last, Routes.resubmit(jobId, issue['issueId']! as String));
      await env.dispose(tester);
    });

    testWidgets('after the last photo the checklist opens', (tester) async {
      start([_property]);
      await openDraft(tester, 'ARR-02');
      await tap(tester, key('review.use'));
      final router = env.container(tester).read(appRouterProvider);
      expect(router.routerDelegate.currentConfiguration.last.matchedLocation, Routes.checklist(jobId));
      await env.dispose(tester);
    });

    testWidgets('retake deletes the draft, keeps a record of it and reopens the camera', (tester) async {
      start([_property]);
      await openDraft(tester, 'ARR-02');
      await tap(tester, key('review.retake'));
      expect(key('camera.shutter'), findsOneWidget);
      expect((await captures(tester)).single.state, LocalCaptureState.discarded);
      expect(env.vault.files, isEmpty);
      expect(await kinds(tester), [QueueKinds.captureEvent]);
      await env.dispose(tester);
    });

    testWidgets('back asks first and can keep the photo', (tester) async {
      start([_property]);
      await openDraft(tester, 'ARR-02');
      await tester.binding.handlePopRoute();
      await env.settle(tester, pumps: 25);
      expect(find.text('Discard this photo?'), findsOneWidget);
      await tap(tester, find.text('Keep'));
      expect(key('review.use'), findsOneWidget);
      expect((await captures(tester)).single.state, LocalCaptureState.draft);
      await env.dispose(tester);
    });

    testWidgets('once the stage has passed the draft is usable but never deleted or retaken', (tester) async {
      start([_selfie('MID-01', 'installation')]);
      await env.seedPackage(package: env.server!.packages[jobId]);
      useTallPhone(tester);
      await env.pumpApp(tester);
      final record = await draft(tester, 'MID-01');
      await env.resolve(
        tester,
        env.seedPackage(
          package: packageJson(tasks: [_selfie('MID-01', 'installation', closedAt: '2026-12-16T21:43:00.000Z')]),
        ),
      );
      env.container(tester).read(appRouterProvider).go(Routes.review(jobId, record.id));
      await env.settle(tester, pumps: 30);
      expect(find.textContaining('The mid-installation stage has passed.'), findsOneWidget);
      await tap(tester, key('review.retake'));
      expect((await captures(tester)).single.state, LocalCaptureState.draft);
      await tester.tap(find.byTooltip('Back'));
      await env.settle(tester, pumps: 25);
      expect(find.text('Leave without using this photo?'), findsOneWidget);
      await tap(tester, find.text('Stay'));
      await tap(tester, key('review.use'));
      expect((await captures(tester)).single.state, isNot(LocalCaptureState.draft));
      await env.dispose(tester);
    });

    testWidgets('missing GPS, distance and clock problems are explained but do not block', (tester) async {
      start([_property]);
      await openDraft(tester, 'ARR-02', withFix: false);
      expect(find.text('No GPS fix'), findsOneWidget);
      expect(find.text('Not available'), findsNWidgets(3));
      await env.dispose(tester);

      start([_property]);
      await env.seedPackage(package: env.server!.packages[jobId]);
      useTallPhone(tester);
      await env.pumpApp(tester);
      env.container(tester).read(serverClockProvider).observe(now.subtract(const Duration(minutes: 5, seconds: 5)));
      final record = await draft(tester, 'ARR-02', at: reading(at: now, lat: farLat));
      env.container(tester).read(appRouterProvider).go(Routes.review(jobId, record.id));
      await env.settle(tester, pumps: 30);
      expect(find.text('Outside 100 m'), findsOneWidget);
      expect(find.textContaining('differs from server time by 5 min'), findsOneWidget);
      expect(key('review.use'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('view mode: amber until the server has it, green with the receipt time after', (tester) async {
      start([_property]);
      env.network.online = false;
      final record = await openDraft(tester, 'ARR-02');
      final container = env.container(tester);
      await env.resolve(tester, container.read(captureServiceProvider).accept(record.id));
      container.read(appRouterProvider).go(Routes.home);
      await env.settle(tester);
      container.read(appRouterProvider).go(Routes.review(jobId, record.id));
      await env.settle(tester, pumps: 30);
      expect(find.text('Queued'), findsOneWidget);
      expect(find.text('Synced'), findsNothing);
      expect(key('review.done'), findsOneWidget);

      env.network.online = true;
      await env.resolve(tester, env.syncNow(container, ignoreBackoff: true));
      await env.settle(tester, pumps: 30);
      expect(find.text('Synced'), findsOneWidget);
      expect(find.text('Uploaded'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('an original that only the server has needs a connection', (tester) async {
      start([_property]);
      env.server!.override = (r) => r.uri.path.contains('/field/assets/') ? const FakeResponse.offline() : null;
      const screen = EvidenceReviewScreen(jobId: jobId, captureId: 'asset-9');
      await env.pumpScreen(tester, screen);
      expect(find.text("You're offline"), findsOneWidget);
      env.server!.override = (r) => r.uri.path.contains('/field/assets/')
          ? const FakeResponse(200, {
              'assetId': 'asset-9',
              'capturedAtLocal': '17 Dec 2026 • 08:42 AEDT',
              'serverReceivedAtLocal': '17 Dec 2026 • 08:44 AEDT',
              'distanceM': 14.2,
              'withinRadius': true,
              'accuracyM': 5.1,
            })
          : null;
      await tap(tester, find.text('Retry'));
      expect(find.text('On the server'), findsOneWidget);
      expect(find.text('17 Dec 2026 • 08:44 AEDT'), findsOneWidget);
      await env.dispose(tester);

      start([_property]);
      await env.pumpScreen(tester, screen);
      expect(find.text('This photo is not available'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('holds at 320 x 568 with text at 200%', (tester) async {
      start([_property]);
      await env.pumpScreen(tester, camera('ARR-02'));
      final record = await draft(tester, 'ARR-02', at: reading(at: now, lat: farLat, accuracyM: 38));
      await tester.pumpWidget(const SizedBox());
      await env.settle(tester);
      await env.pumpScreen(
        tester,
        EvidenceReviewScreen(jobId: jobId, captureId: record.id),
        size: const Size(320, 568),
        textScale: 2,
      );
      await reveal(tester, find.text('Outside the site radius'));
      await reveal(tester, key('review.use'));
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  });
}
