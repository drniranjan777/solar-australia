import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/sync/sync_controller.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';

const Size smallPhone = Size(320, 568);

/// 09:05 AEDT on Thursday 17 December 2026.
DateTime morning() => DateTime.utc(2026, 12, 16, 22, 5);

TestEnv jobsEnv({bool online = true, Map<String, Object?>? package}) {
  final env = TestEnv(online: online)
    ..clock = morning
    ..useServer();
  if (package != null) env.server!.packages[jobId] = package;
  if (!online) goOffline(env);
  return env;
}

void goOffline(TestEnv env) {
  env.network.online = false;
  env.server!.override = (_) => const FakeResponse.offline();
}

void goOnline(TestEnv env) {
  env.server!.override = null;
  env.network.online = true;
}

/// Takes and keeps a photo through the real capture pipeline, about 18 m from
/// the pin. The package must be on the device.
Future<CaptureRecord> keepPhoto(
  WidgetTester tester,
  TestEnv env,
  String code, {
  bool withFix = true,
  double? accuracyM = 6,
}) async {
  final container = env.container(tester);
  final package = (await env.resolve(tester, JobPackageStore(env.db).load(TestEnv.scope, jobId)))!.package;
  final task = package.task(taskId(code))!;
  final target = CaptureTarget(package: package, task: task, slot: task.slots.first);
  final camera = await env.camera.open(target.defaultFacing);
  final service = container.read(captureServiceProvider);
  final record = await env.resolve(
    tester,
    service.capture(
      target: target,
      camera: camera,
      location: LocationSnapshot(access: LocationAccess.granted, reading: withFix ? reading(at: env.clock(), accuracyM: accuracyM) : null),
    ),
  );
  await env.resolve(tester, service.accept(record.id));
  await env.settle(tester);
  return record;
}

/// Scans a serial that another record already has; the server answers with the duplicate.
Future<CaptureRecord> keepTakenSerial(WidgetTester tester, TestEnv env, String code, String value) async {
  env.server!.takenSerials.add(value);
  final container = env.container(tester);
  final package = (await env.resolve(tester, JobPackageStore(env.db).load(TestEnv.scope, jobId)))!.package;
  final task = package.task(taskId(code))!;
  final target = CaptureTarget(package: package, task: task, slot: task.slots.last);
  final camera = await env.camera.open(target.defaultFacing);
  final service = container.read(captureServiceProvider);
  final frame = await env.resolve(tester, service.capture(target: target, camera: camera, location: null));
  await env.resolve(tester, service.saveSerial(target: target, captureId: frame.id, value: value));
  // Only the app shell starts the sync by itself.
  await env.resolve(tester, container.read(syncControllerProvider.notifier).kick(), maxPumps: 600);
  await env.settle(tester);
  return frame;
}

/// Checks in at the site through the real service.
Future<void> checkInNearby(WidgetTester tester, TestEnv env) async {
  final package = (await env.resolve(tester, JobPackageStore(env.db).load(TestEnv.scope, jobId)))!.package;
  final service = env.container(tester).read(checkInServiceProvider);
  await env.resolve(
    tester,
    service.checkIn(
      package: package,
      arrivalId: service.newArrivalId(),
      location: LocationSnapshot(access: LocationAccess.granted, reading: reading(at: env.clock())),
    ),
  );
  await env.settle(tester);
}

/// Server state after the site check-in.
Map<String, Object?> checkedInTask() =>
    taskJson('CHK-01', label: 'Site check-in', evidenceType: 'location', cameraDefault: null, received: 1, status: 'accepted');

Map<String, Object?> jobForRoles(List<String> roles) => {...jobJson(), 'myRoles': roles};

Future<void> tapAndSettle(WidgetTester tester, TestEnv env, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pump();
  await tester.tap(finder);
  await env.settle(tester, pumps: 25);
}
