import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/issues/issue_providers.dart';
import 'package:solara_field/core/issues/report_service.dart';
import 'package:solara_field/core/sync/sync_controller.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';

/// A phone width with room for the whole page: content below the fold is built lazily.
const Size tallPhone = Size(375, 1700);

/// 09:00 AEDT, five minutes before [morning].
const String returnedBefore = '2026-12-16T22:00:00.000Z';

/// 09:30 AEDT, after a photo taken in the [morning].
const String returnedAfter = '2026-12-16T22:30:00.000Z';

/// 09:40 AEDT.
DateTime later() => DateTime.utc(2026, 12, 16, 22, 40);

/// The fixture job with `issue-1` on slot [slotNo] of task [code].
Map<String, Object?> returnedPackage({
  String code = 'ARR-02',
  int slotNo = 1,
  String policy = 'retake_any_time',
  String kind = 'correction',
  String status = 'open',
  String? stageClosedAt,
  Map<String, Object?>? job,
  List<Map<String, Object?>> otherIssues = const [],
  String etag = '"pkg-8"',
}) {
  final id = slotId(code, slotNo);
  return packageJson(
    job: job,
    etag: etag,
    tasks: [
      for (final task in defaultTasks())
        if (task['code'] == code)
          {
            ...task,
            'status': kind == 'hold' ? 'held' : 'returned',
            'correctionPolicy': policy,
            'stageClosedAt': stageClosedAt,
            'openIssue': {'issueId': 'issue-1', 'reference': 'AUD-79', 'kind': kind, 'status': status},
            'slots': [
              for (final slot in task['slots']! as List<Map<String, Object?>>)
                if (slot['slotId'] == id) {...slot, 'state': 'missing'} else {...slot, 'state': 'accepted'},
            ],
          }
        else
          task,
    ],
    myIssues: [packageIssue(code, slotNo: slotNo, kind: kind, status: status), ...otherIssues],
  );
}

Map<String, Object?> packageIssue(
  String code, {
  int slotNo = 1,
  String kind = 'correction',
  String status = 'open',
  String id = 'issue-1',
  String reference = 'AUD-79',
}) =>
    {
      'issueId': id,
      'reference': reference,
      'kind': kind,
      'taskId': taskId(code),
      'slotIds': [slotId(code, slotNo)],
      'reasonCode': 'unreadable_label',
      'instructions': 'The house number is not visible.',
      'dueAt': '2026-12-17T03:30:00.000Z',
      'status': status,
    };

/// The same request as `GET /field/issues/issue-1`.
Map<String, Object?> photoIssue([Map<String, Object?> overrides = const {}]) => issueJson({
      'reference': 'AUD-79',
      'taskId': taskId('ARR-02'),
      'slotId': slotId('ARR-02', 1),
      'slotIds': [slotId('ARR-02', 1)],
      'targetLabel': 'Property photo',
      'taskLabel': 'Property photo',
      'instructions': 'The house number is not visible.',
      'requestedBy': {'name': 'Nina Patel'},
      'reviewer': {'firstName': 'Nina'},
      'requestedAt': returnedBefore,
      'dueAt': '2026-12-17T03:30:00.000Z',
      'countLabel': 'Accepted photos',
      'acceptedCount': 0,
      'requiredCount': 1,
      'correctionPolicy': 'retake_any_time',
      ...overrides,
    });

/// Module 05 of the battery serials.
Map<String, Object?> serialIssue([Map<String, Object?> overrides = const {}]) => photoIssue({
      'taskId': taskId('BAT-03'),
      'slotId': slotId('BAT-03', 5),
      'slotIds': [slotId('BAT-03', 5)],
      'targetLabel': 'Module 5',
      'taskLabel': 'Battery serials',
      'instructions': 'Check whether the original scan of module 05 is waiting to upload.',
      'countLabel': 'Accepted serials',
      'acceptedCount': 4,
      'requiredCount': 5,
      'correctionPolicy': 'serial_correction',
      ...overrides,
    });

/// A compliance hold as the server describes it.
Map<String, Object?> holdIssue([Map<String, Object?> overrides = const {}]) => photoIssue({
      'issueId': 'hold-1',
      'reference': 'HOLD-184',
      'type': 'compliance_hold',
      'status': 'under_assessment',
      'canAct': false,
      ...overrides,
    });

/// A signed-in device with the job of [package] saved on it.
Future<TestEnv> correctionsEnv({
  Map<String, Object?>? package,
  Map<String, Object?>? issue,
  bool online = true,
}) async {
  final env = jobsEnv(online: online, package: package ?? returnedPackage());
  if (issue != null) env.server!.issues[issue['issueId']! as String] = issue;
  if (online) env.server!.override = (r) => receiveNow(env, r);
  await env.seedPackage();
  return env;
}

/// Replaces the job on the server and on the device.
Future<void> usePackage(WidgetTester tester, TestEnv env, Map<String, Object?> package) async {
  env.server!.packages[jobId] = package;
  await env.resolve(tester, env.seedPackage(package: package));
  await env.settle(tester);
}

/// Runs the sync queue as the app shell does.
Future<void> syncAll(WidgetTester tester, TestEnv env) async {
  await env.resolve(
    tester,
    env.container(tester).read(syncControllerProvider.notifier).kick(ignoreBackoff: true),
    maxPumps: 900,
  );
  await env.settle(tester, pumps: 25);
}

/// Scans [value] for a slot through the real capture pipeline.
Future<SerialRecord> keepSerial(WidgetTester tester, TestEnv env, String code, int slotNo, String value) async {
  final package = (await env.resolve(tester, JobPackageStore(env.db).load(TestEnv.scope, jobId)))!.package;
  final task = package.task(taskId(code))!;
  final target = CaptureTarget(package: package, task: task, slot: task.slots[slotNo - 1]);
  final camera = await env.camera.open(target.defaultFacing);
  final service = env.container(tester).read(captureServiceProvider);
  final frame = await env.resolve(tester, service.capture(target: target, camera: camera, location: null));
  final serial = await env.resolve(tester, service.saveSerial(
      target: target,
      captureId: frame.id,
      value: value,
      code: DecodedCode(value: value, symbology: 'code128'),
    ));
  await env.settle(tester);
  return serial;
}

/// Registers photos with the current time as the server receipt; the shared
/// fake always answers with the same early morning.
FakeResponse? receiveNow(TestEnv env, RecordedRequest r) {
  if (r.method != 'POST' || !r.path.endsWith('/assets')) return null;
  final server = env.server!;
  final id = r.json['clientAssetId']! as String;
  return FakeResponse(
    201,
    server.assets[id] ??= {
      ...r.json,
      'assetId': 'asset-$id',
      'reference': 'EV-${server.assets.length + 1}',
      'reviewState': 'pending',
      'restrictedReason': null,
      'serverReceivedAt': env.clock().toIso8601String(),
      'attemptId': server.attempts[r.json['clientAttemptId']],
      'existing': false,
    },
  );
}

/// The API refuses every registration of a photo.
FakeResponse? refuseAssets(RecordedRequest r) => r.method == 'POST' && r.path.endsWith('/assets')
    ? FakeResponse.error(422, 'VALIDATION_FAILED', message: 'This photo cannot be used.')
    : null;

Future<String> raiseHold(WidgetTester tester, TestEnv env, {String code = 'ARR-01', String target = 'Start selfie'}) async {
  final id = await env.resolve(
    tester,
    env.container(tester).read(reportServiceProvider).raiseHold(
          jobId: jobId,
          jobNumber: 'SL-1048',
          taskId: taskId(code),
          targetLabel: target,
          reason: HoldReason.originalUnavailable,
          details: 'No synced original appears in the queue.',
        ),
  );
  await env.settle(tester);
  return id;
}

/// Shows [screen] with room for all of it.
Future<void> show(WidgetTester tester, TestEnv env, Widget screen, {Size size = tallPhone, double textScale = 1}) async {
  await tester.pumpWidget(const SizedBox());
  await env.pumpScreen(tester, screen, size: size, textScale: textScale);
  await env.settle(tester, pumps: 20);
}

/// Scrolls a small screen to its end; an overflow on the way fails the test.
Future<void> scrollThrough(WidgetTester tester, TestEnv env) async {
  for (var i = 0; i < 8; i++) {
    await tester.drag(find.byType(Scrollable).first, const Offset(0, -350));
    await env.settle(tester, pumps: 3);
  }
  expect(tester.takeException(), isNull);
}
