import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/routing/app_router.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_controller.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';

DecodedCode code(String value) => DecodedCode(value: value, symbology: 'code128');

/// An inverter line with its label task (serial read from the label) and the
/// installed view, next to the default tasks.
Map<String, Object?> inverterPackage({bool mine = true, String? serial, int received = 0}) => packageJson(tasks: [
      ...defaultTasks(),
      {
        ...taskJson(
          'INV-01',
          label: 'Inverter model label',
          stage: 'installation',
          displayOrder: 60,
          evidenceType: 'label_photo',
          correctionPolicy: 'serial_correction',
          equipmentLineId: lineId('inverter'),
          isMine: mine,
          received: received,
          slots: [
            slotJson(
              'INV-01',
              1,
              label: 'Inverter 1',
              equipmentLineId: lineId('inverter'),
              state: serial == null ? 'missing' : 'received',
              serialValue: serial,
              assetId: serial == null ? null : 'asset-inv',
            ),
          ],
        ),
        'acceptsBarcode': true,
      },
      taskJson(
        'INV-02',
        label: 'Installed inverter',
        stage: 'installation',
        displayOrder: 70,
        equipmentLineId: lineId('inverter'),
        slots: [
          slotJson(
            'INV-02',
            1,
            label: 'Installed inverter',
            equipmentLineId: lineId('inverter'),
            state: serial == null ? 'missing' : 'received',
            assetId: serial == null ? null : 'asset-view',
          ),
        ],
      ),
    ]);

/// The whole app on the serials screens, with a package on the device.
class SerialsApp {
  SerialsApp(this.tester, {bool online = false, bool canType = false, Map<String, Object?>? package})
      : env = TestEnv(online: online),
        _online = online {
    env.useServer();
    if (package != null) env.server!.packages[jobId] = package;
    if (canType) {
      env.me = {
        ...meJson(),
        'permissions': [
          {'code': 'jobs.read', 'scope': 'assigned'},
          {'code': 'evidence.manual_serial', 'scope': 'assigned'},
        ],
      };
      env.server!.me = env.me;
    }
    env.location.current = reading();
    env.server!.override = (request) => _online ? answer?.call(request) : const FakeResponse.offline();
  }

  final WidgetTester tester;
  final TestEnv env;
  bool _online;
  FakeResponse? Function(RecordedRequest request)? answer;

  CaptureService get captures => env.container(tester).read(captureServiceProvider);
  String get location => env.container(tester).read(appRouterProvider).routerDelegate.currentConfiguration.last.matchedLocation;

  Future<void> start({Size size = const Size(375, 812), double textScale = 1}) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    tester.platformDispatcher.textScaleFactorTestValue = textScale;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await env.seedPackage();
    await env.pumpApp(tester);
  }

  /// Opens [path] on top of the job list, so there is something to go back to.
  Future<void> open(String path, {Object? extra}) async {
    final router = env.container(tester).read(appRouterProvider)..go(Routes.jobs);
    await env.settle(tester);
    router.push(path, extra: extra);
    await env.settle(tester, pumps: 25);
  }

  Future<CaptureTarget> target(String taskCode, int slot) async {
    final stored = await env.resolve(tester, JobPackageStore(env.db).load(TestEnv.scope, jobId));
    final task = stored!.package.task(taskId(taskCode))!;
    return CaptureTarget(package: stored.package, task: task, slot: task.slots[slot - 1]);
  }

  Future<CaptureRecord> draft(String taskCode, int slot) async {
    final to = await target(taskCode, slot);
    final service = captures;
    return env.resolve(
      tester,
      () async {
        final camera = await env.camera.open(to.defaultFacing);
        return service.capture(
          target: to,
          camera: camera,
          location: LocationSnapshot(access: LocationAccess.granted, reading: reading()),
        );
      }(),
    );
  }

  Future<SerialRecord> save(String taskCode, int slot, String value) async {
    final to = await target(taskCode, slot);
    final frame = await draft(taskCode, slot);
    final record = await env.resolve(
      tester,
      captures.saveSerial(target: to, captureId: frame.id, value: value, code: code(value)),
    );
    await env.settle(tester);
    return record;
  }

  Future<void> goOnlineAndSync() async {
    _online = true;
    env.network.online = true;
    await env.settle(tester);
    await env.resolve(tester, env.container(tester).read(syncControllerProvider.notifier).kick(), maxPumps: 600);
    await env.settle(tester, pumps: 25);
  }

  /// Content below the fold is only built when scrolled to.
  Future<void> scrollTo(Finder finder) async {
    for (var i = 0; i < 20 && finder.evaluate().isEmpty; i++) {
      await tester.drag(find.byType(Scrollable).first, const Offset(0, -200));
      await env.settle(tester, pumps: 3);
    }
  }

  Future<void> tap(Finder finder) async {
    await scrollTo(finder);
    await tester.ensureVisible(finder);
    await env.settle(tester, pumps: 4);
    await tester.tap(finder);
    await env.settle(tester, pumps: 40);
  }

  Future<void> tapText(String text) => tap(find.text(text));

  /// Presses the shutter with [codes] in the picture.
  Future<void> scan(List<String> codes) async {
    env.barcodes.codes = [for (final c in codes) code(c)];
    await tap(find.byKey(const Key('scan.shutter')));
  }

  Future<LocalEvidence> evidence() =>
      env.resolve(tester, LocalEvidenceStore(env.db).loadJob(TestEnv.scope, jobId));

  /// Reasons of discarded photos, as reported to the server without the photo.
  Future<List<Object?>> discardReasons() async {
    final items = await env.resolve(tester, env.db.select(env.db.captureQueueItems).get());
    return [
      for (final item in items)
        if (item.kind == QueueKinds.captureEvent) (jsonDecode(item.payloadJson!) as Map<String, Object?>)['reason'],
    ];
  }

  Future<void> close() => env.dispose(tester);
}
