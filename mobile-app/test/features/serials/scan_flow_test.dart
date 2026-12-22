import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/features/permissions/domain/device_permission.dart';
import 'package:solara_field/features/serials/presentation/duplicate/duplicate_serial_screen.dart';
import 'package:solara_field/features/serials/presentation/equipment/equipment_screen.dart';
import 'package:solara_field/features/serials/presentation/panel/panel_captured_screen.dart';
import 'package:solara_field/features/serials/presentation/result/scan_result_screen.dart';
import 'package:solara_field/features/serials/presentation/scan/serial_scan_screen.dart';
import 'package:solara_field/features/serials/presentation/scan_args.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/screenshots.dart';
import 'serials_harness.dart';

/// M11, M49, M14 and M12 in the running app, with fake camera, GPS and decoder.
void main() {
  setUpAll(loadAppFonts);

  final batteryScan = Routes.scan(jobId, taskId('BAT-03'));
  final batteryList = Routes.equipment(jobId, lineId('battery'));
  final panelScan = Routes.scan(jobId, taskId('PV-04'));

  testWidgets('M11 shows the unit, live GPS and the distance, and releases camera and GPS', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(batteryScan);

    expect(find.text('Scan serial'), findsOneWidget);
    expect(find.text('Battery module 01 of 05'), findsOneWidget);
    expect(find.text('SL-1048'), findsOneWidget);
    expect(find.text('GPS ±6 m'), findsOneWidget);
    expect(find.textContaining('from site'), findsOneWidget);
    expect(app.env.location.listeners, 1);
    await saveScreenshot(tester, 'M11');

    app.env.location.emit(reading(lat: farLat, accuracyM: 38));
    await app.env.settle(tester);
    expect(find.text('GPS ±38 m'), findsOneWidget);
    expect(tester.widget<InkResponse>(_shutter()).onTap, isNotNull, reason: 'poor GPS never blocks the shutter');

    await tester.binding.handlePopRoute();
    await app.env.settle(tester, pumps: 40);
    expect(find.byType(SerialScanScreen), findsNothing);
    expect(app.env.camera.last.disposed, isTrue);
    expect(app.env.location.listeners, 0);
    await app.close();
  });

  testWidgets('the camera is released while the app is hidden', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(batteryScan);
    for (final state in [AppLifecycleState.inactive, AppLifecycleState.hidden]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await app.env.settle(tester);
    expect(app.env.camera.sessions.single.disposed, isTrue);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await app.env.settle(tester);
    expect(app.env.camera.sessions, hasLength(2));
    expect(app.env.camera.last.disposed, isFalse);
    await app.close();
  });

  testWidgets('torch and camera switch; the torch is hidden when there is none', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(batteryScan);
    await app.tap(find.byTooltip('Turn torch on'));
    expect(app.env.camera.last.torch, isTrue);
    expect(find.byTooltip('Turn torch off'), findsOneWidget);
    await app.tap(find.byTooltip('Switch camera'));
    expect(app.env.camera.last.facing, CameraFacing.front);
    expect(find.byTooltip('Turn torch on'), findsNothing);
    await app.close();
  });

  testWidgets('scan, confirm on M14 and save with the photo; the list shows it as queued', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(batteryList);
    await app.tapText('Scan during installation');
    await app.scan(['BYD000123']);

    expect(find.byType(ScanResultScreen), findsOneWidget);
    expect(find.text('BYD000123'), findsOneWidget);
    expect(find.text('Read'), findsOneWidget);
    expect(find.text('Battery module 01 / BYD Battery-Box HVM'), findsOneWidget);
    expect(find.text('19 m • ±6 m'), findsWidgets);
    expect(find.textContaining('Offline: checked against this job only'), findsOneWidget);
    expect(find.text('Correct manually'), findsNothing, reason: 'the user may not type serials');
    expect((await app.evidence()).serials, isEmpty, reason: 'nothing is saved before the user confirms');
    await saveScreenshot(tester, 'M14');

    await app.tapText('Save serial');
    expect(find.byType(EquipmentScreen), findsOneWidget);
    expect(find.text('Battery module 01 saved. It is waiting to upload.'), findsOneWidget);
    expect(find.text('Queued'), findsOneWidget);
    expect(find.text('BYD000123'), findsOneWidget);
    final saved = (await app.evidence()).serials.single;
    expect((saved.row.decodeMethod, saved.row.symbology), ('barcode', 'code128'));
    expect(app.env.vault.files, hasLength(1), reason: 'the label photo is kept');
    await app.close();
  });

  testWidgets('the server confirms the serial together with its frame', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    final saved = await app.save('BAT-03', 1, 'BYD000123');
    await app.goOnlineAndSync();
    final sent = app.env.server!.serials[saved.id]!;
    expect((sent['value'], sent['sourceClientAssetId']), ('BYD000123', saved.row.sourceCaptureId));
    await app.open(Routes.scanResult(jobId, taskId('BAT-03'), saved.row.sourceCaptureId));
    expect(find.text('Synced'), findsOneWidget);
    expect(find.text('Uploaded'), findsOneWidget);
    expect(find.text('Save serial'), findsNothing);
    await app.close();
  });

  testWidgets('no code: nothing is kept and the user scans again', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(batteryScan);
    await app.scan([]);
    expect(find.text('No serial found'), findsOneWidget);
    expect(find.text('Type the serial'), findsNothing);
    expect(await app.discardReasons(), ['no_code_found']);
    await app.scan(['BYD000123']);
    expect(find.byType(ScanResultScreen), findsOneWidget);
    await app.close();
  });

  testWidgets('an unreadable label is typed with a reason, a note and its photo', (tester) async {
    final app = SerialsApp(tester, canType: true);
    await app.start();
    await app.open(batteryScan);
    await app.scan([]);
    await app.tapText('Type the serial');
    expect(find.text('This scan has no serial yet'), findsOneWidget);
    await app.tapText('Type the serial');

    await app.tapText('Use this serial');
    expect(find.text('Enter the serial from the label.'), findsOneWidget);
    expect(find.text('Choose why the serial was typed.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('manual.value')), 'byd000777');
    await app.tapText('Label damaged');
    await tester.enterText(find.byKey(const Key('manual.note')), 'Code scratched on the left side');
    await saveScreenshot(tester, 'M14-manual');
    await app.tapText('Use this serial');
    expect(find.text('BYD000777'), findsOneWidget);
    expect(find.text('Typed'), findsOneWidget);

    await app.tapText('Save serial');
    final saved = (await app.evidence()).serials.single.row;
    expect((saved.value, saved.decodeMethod, saved.correctionReason), ('BYD000777', 'manual_correction', 'label_damaged'));
    expect(saved.note, 'Code scratched on the left side');
    expect(app.env.vault.files, hasLength(1));
    await app.close();
  });

  testWidgets('leaving after an unreadable label drops the kept photo', (tester) async {
    final app = SerialsApp(tester, canType: true);
    await app.start();
    await app.open(batteryScan);
    await app.scan([]);
    expect(app.env.vault.files, hasLength(1));
    await tester.binding.handlePopRoute();
    await app.env.settle(tester, pumps: 40);
    expect(app.env.vault.files, isEmpty);
    expect(await app.discardReasons(), ['no_code_found']);
    await app.close();
  });

  testWidgets('several codes: the user chooses, or scans again', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(batteryScan);
    await app.scan(['BYD000123', 'MODEL-77']);
    expect(find.text('Choose the serial'), findsOneWidget);
    expect(find.text('Matches the expected format'), findsOneWidget);
    await app.tapText('Scan again');
    expect(find.byType(SerialScanScreen), findsOneWidget);
    expect(await app.discardReasons(), ['rescan']);

    await app.scan(['BYD000123', 'MODEL-77']);
    await app.tapText('MODEL-77');
    expect(find.text('Check format'), findsWidgets);
    expect(_enabled(tester, 'Save serial'), isTrue, reason: 'a format difference warns only');
    await app.close();
  });

  testWidgets('an unsaved scan is not left by accident', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(batteryScan);
    await app.scan(['BYD000123']);
    await tester.binding.handlePopRoute();
    await app.env.settle(tester);
    expect(find.text('Discard this photo?'), findsOneWidget);
    await app.tapText('Keep');
    expect(find.byType(ScanResultScreen), findsOneWidget);
    await app.tapText('Rescan');
    expect(find.byType(SerialScanScreen), findsOneWidget);
    expect(await app.discardReasons(), ['rescan']);
    await app.close();
  });

  testWidgets('M14 reopened after a restart does not invent a value', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    final draft = await app.draft('BAT-03', 2);
    await app.open(batteryList);
    expect(find.text('Unfinished scan'), findsOneWidget);
    await app.tapText('Finish scan');
    expect(app.location, Routes.scanResult(jobId, taskId('BAT-03'), draft.id));
    expect(find.text('This scan has no serial yet'), findsOneWidget);
    expect(_enabled(tester, 'Save serial'), isFalse);
    await app.close();
  });

  testWidgets('a duplicate in this job opens M12 and cannot be saved', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.save('BAT-03', 1, 'BYD000123');
    await app.open(batteryScan);
    expect(find.text('Battery module 02 of 05'), findsOneWidget);
    await app.scan(['BYD000123']);

    expect(find.byType(DuplicateSerialScreen), findsOneWidget);
    expect(find.text('BYD000123 belongs to module 01. Module 02 is still missing.'), findsOneWidget);
    expect(find.text('You, on this device'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
    await saveScreenshot(tester, 'M12');
    expect((await app.evidence()).serials, hasLength(1));

    await app.tapText('Review module 01');
    expect(find.byType(ScanResultScreen), findsOneWidget);
    expect(find.text('Queued'), findsOneWidget);
    expect(await app.discardReasons(), ['duplicate_abandoned']);
    await app.close();
  });

  testWidgets('a unit recorded by another phone shows the copy of the server', (tester) async {
    final app = SerialsApp(
      tester,
      package: packageJson(tasks: [
        for (final task in defaultTasks())
          if (task['code'] != 'BAT-03')
            task
          else
            {
              ...task,
              'slots': [
                slotJson(
                  'BAT-03',
                  1,
                  label: 'Module 1',
                  equipmentLineId: lineId('battery'),
                  state: 'received',
                  serialValue: 'BYD000123',
                  assetId: 'asset-1',
                ),
                for (var i = 2; i <= 5; i++)
                  slotJson('BAT-03', i, label: 'Module $i', equipmentLineId: lineId('battery')),
              ],
            },
      ], knownSerials: [
        {'taskId': taskId('BAT-03'), 'slotNo': 1, 'value': 'BYD000123'},
      ]),
    );
    await app.start();
    await app.open(batteryScan);
    await app.scan(['BYD000123']);
    expect(find.byType(DuplicateSerialScreen), findsOneWidget);
    expect(find.text('RECORDED'), findsOneWidget);
    expect(find.text('The photo is stored with the job. Connect to see it.'), findsOneWidget);
    expect(app.env.adapter.requests.map((r) => r.path), contains(contains('asset-1')));
    await app.close();
  });

  group('server answer while online', () {
    FakeResponse? Function(RecordedRequest) check(Map<String, Object?> body) =>
        (r) => r.path.endsWith('/duplicate-check') ? FakeResponse(200, body) : null;

    testWidgets('another job of the company blocks saving and shows that record', (tester) async {
      final app = SerialsApp(tester, online: true)
        ..answer = check({
          'duplicate': true,
          'scope': 'tenant',
          'existing': {
            'jobNumber': 'SL-1021',
            'slotLabel': 'Module 03',
            'capturedAtLocal': '2 Dec • 10:14 AEDT',
            'recordedByName': 'Ravi Shah',
            'status': 'accepted',
          },
        });
      await app.start();
      await app.open(batteryScan);
      await app.scan(['BYD000123']);
      expect(find.text('Duplicate'), findsOneWidget);
      expect(_enabled(tester, 'Save serial'), isFalse);
      await app.tapText('See duplicate warning');
      expect(
        find.text('BYD000123 is recorded on SL-1021 (Module 03). Check the label before continuing.'),
        findsOneWidget,
      );
      expect(find.text('Ravi Shah'), findsOneWidget);
      await app.tapText('Scan module 01 again');
      expect(find.byType(SerialScanScreen), findsOneWidget);
      await app.close();
    });

    testWidgets('another company: only the fact, even if the server said more', (tester) async {
      final app = SerialsApp(tester, online: true)
        ..answer = check({
          'duplicate': true,
          'scope': 'platform',
          'existing': {'jobNumber': 'ZZ-9', 'recordedByName': 'Someone Else'},
        });
      await app.start();
      await app.open(batteryScan);
      await app.scan(['BYD000123']);
      expect(find.text('Already registered on another record'), findsOneWidget);
      expect(_enabled(tester, 'Save serial'), isTrue);
      await app.tapText('See duplicate warning');
      expect(find.textContaining('This serial is already registered on another record.'), findsOneWidget);
      expect(find.textContaining('has been notified'), findsNothing, reason: 'nothing was sent yet');
      expect(find.text('Existing record'), findsNothing);
      expect(find.textContaining('ZZ-9'), findsNothing);
      expect(find.textContaining('Someone'), findsNothing);
      await app.tapText('Back to the scan');
      expect(_enabled(tester, 'Save serial'), isTrue);
      await app.close();
    });

    testWidgets('a failed check does not stop the scan', (tester) async {
      final app = SerialsApp(tester, online: true)
        ..answer = (r) => r.path.endsWith('/duplicate-check') ? FakeResponse.error(503, 'DOWN') : null;
      await app.start();
      await app.open(batteryScan);
      await app.scan(['BYD000123']);
      expect(find.text('Read'), findsOneWidget);
      expect(_enabled(tester, 'Save serial'), isTrue);
      await app.close();
    });
  });

  testWidgets('a duplicate found at upload is shown from the list', (tester) async {
    final app = SerialsApp(tester);
    app.env.server!.takenSerials.add('BYD000123');
    await app.start();
    final saved = await app.save('BAT-03', 1, 'BYD000123');
    await app.goOnlineAndSync();
    expect((await app.evidence()).serials.single.syncState, LocalSyncState.duplicate);
    await app.open(batteryList);
    await app.tapText('Module 01');
    expect(find.textContaining('is recorded on SL-1021 (Module 3)'), findsOneWidget);
    expect(find.text('Scan module 01 again'), findsOneWidget);
    expect(app.env.vault.files, contains('${saved.row.sourceCaptureId}.slrv'), reason: 'the original is never dropped');
    await app.close();
  });

  testWidgets('M49 and M55: panels are saved at once and scanned in turn', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(panelScan);
    expect(find.text('Scan PV label'), findsOneWidget);
    expect(find.text('Panel 01 of 02'), findsOneWidget);
    await saveScreenshot(tester, 'M49');
    await app.scan(['JK-0001']);

    expect(find.byType(PanelCapturedScreen), findsOneWidget);
    expect(find.text('1 of 2 panels'), findsOneWidget);
    expect(find.text('Panel 01 saved'), findsOneWidget);
    await app.tapText('Scan panel 02');
    expect(find.text('Panel 02 of 02'), findsOneWidget);
    await app.scan(['JK-0002']);
    expect(find.text('2 of 2 panels'), findsOneWidget);
    expect(find.text('All panels scanned'), findsOneWidget);
    expect(find.text('2 scans are waiting to upload.'), findsOneWidget);
    await saveScreenshot(tester, 'M55');

    await app.open(panelScan);
    expect(find.byType(PanelCapturedScreen), findsOneWidget, reason: 'nothing is left to scan');

    await app.goOnlineAndSync();
    expect(find.text('All panel serials received'), findsOneWidget);
    expect(find.text('2 distinct records match 2 expected units.'), findsOneWidget);
    await app.close();
  });

  testWidgets('M55 and scan details: a position without accuracy is not called No GPS', (tester) async {
    for (final withPin in [true, false]) {
      final app = SerialsApp(tester, package: packageJson(job: jobJson(withPin: withPin)));
      app.env.location.current = reading(accuracyM: null);
      await app.start();
      await app.open(panelScan);
      await app.scan(['JK-0001']);
      expect(find.byType(PanelCapturedScreen), findsOneWidget);
      expect(find.text('Not known'), findsOneWidget);
      expect(find.text('No GPS'), findsNothing);
      expect(find.text('No site pin'), withPin ? findsNothing : findsOneWidget);

      await app.open(batteryScan);
      await app.scan(['BYD000123']);
      expect(find.textContaining('Accuracy not known'), findsOneWidget);
      expect(find.textContaining('No GPS'), findsNothing);
      await app.close();
    }
  });

  testWidgets('rescan of an unsent panel takes the scan back after a confirmation', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    final saved = await app.save('PV-04', 1, 'JK-0001');
    await app.open(Routes.panelCaptured(jobId, saved.id));
    await app.tapText('Rescan this panel');
    await app.tapText('Keep');
    expect((await app.evidence()).serials, hasLength(1));
    await app.tapText('Rescan this panel');
    await app.tapText('Discard and rescan');
    expect(find.text('Panel 01 of 02'), findsOneWidget);
    expect((await app.evidence()).serials, isEmpty);
    await app.close();
  });

  testWidgets('camera refused: explains it and opens the settings', (tester) async {
    final app = SerialsApp(tester);
    app.env.camera.problem = CameraProblem.permissionDenied;
    await app.start();
    await app.open(batteryScan);
    expect(find.text('Camera access needed'), findsOneWidget);
    expect(tester.widget<InkResponse>(_shutter()).onTap, isNull);
    await app.tapText('Open settings');
    expect(app.env.permissions.settingsOpened, 1);
    expect(app.env.permissions.statuses[DevicePermission.camera], PermissionAccess.allowed);
    await app.close();
  });

  testWidgets('a full phone blocks the shutter; missing GPS does not', (tester) async {
    final app = SerialsApp(tester);
    app.env.storage.free = 1000;
    app.env.location
      ..current = null
      ..granted = LocationAccess.denied;
    await app.start();
    await app.open(batteryScan);
    expect(find.text('Device storage is full'), findsOneWidget);
    expect(find.text('No GPS'), findsWidgets);
    expect(tester.widget<InkResponse>(_shutter()).onTap, isNull);
    await app.close();

    final open = SerialsApp(tester);
    open.env.location
      ..current = null
      ..granted = LocationAccess.denied;
    await open.start();
    await open.open(batteryScan);
    await open.scan(['BYD000123']);
    expect(find.text('Not recorded'), findsOneWidget);
    expect(find.text('No GPS'), findsOneWidget);
    await open.close();
  });

  testWidgets('without a check-in the scanner stays closed', (tester) async {
    final tasks = defaultTasks()..[3]['dependsOn'] = [taskId('CHK-01')];
    final app = SerialsApp(tester, package: packageJson(tasks: tasks));
    await app.start();
    await app.open(batteryScan);
    expect(find.text('Check in at the site first.'), findsOneWidget);
    expect(app.env.camera.sessions, isEmpty);
    expect(app.env.location.listeners, 0);
    await app.close();
  });

  testWidgets('small phone with large text', (tester) async {
    final app = SerialsApp(tester, canType: true);
    await app.start(size: const Size(320, 568), textScale: 2);
    await app.open(batteryScan);
    expect(tester.takeException(), isNull);
    await app.scan([]);
    expect(tester.takeException(), isNull);
    await app.scan(['WRONG-FORMAT']);
    expect(find.byType(ScanResultScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
    await app.tapText('Correct manually');
    expect(tester.takeException(), isNull);
    await app.close();
  });

  testWidgets('M12 without its warning says so', (tester) async {
    final app = SerialsApp(tester);
    await app.start();
    await app.open(Routes.duplicate(jobId, taskId('BAT-03'), 'unknown'), extra: const ScanResultArgs());
    expect(find.text('Warning closed'), findsOneWidget);
    await app.open(Routes.scanResult(jobId, taskId('BAT-03'), 'unknown'));
    expect(find.text('Scan not found'), findsOneWidget);
    await app.open(Routes.panelCaptured(jobId, 'unknown'));
    expect(find.text('Scan not found'), findsOneWidget);
    await app.close();
  });
}

Finder _shutter() =>
    find.descendant(of: find.byKey(const Key('scan.shutter')), matching: find.byWidgetPredicate((w) => w is InkResponse));

bool _enabled(WidgetTester tester, String label) => tester
    .widget<ButtonStyleButton>(
      find.ancestor(of: find.text(label), matching: find.byWidgetPredicate((w) => w is ButtonStyleButton)),
    )
    .enabled;
