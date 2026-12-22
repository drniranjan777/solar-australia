import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/serials/presentation/scan/serial_scan_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/screenshots.dart';
import 'serials_harness.dart';

/// M10, M50 and the server view of M14.
void main() {
  setUpAll(loadAppFonts);

  // Thin lines between the rows of one panel, as in the design.
  Finder linesAround(String key) => find.descendant(
        of: find.ancestor(of: find.byKey(ValueKey(key)), matching: find.byType(Panel)),
        matching: find.byType(Divider),
      );

  final batteryList = Routes.equipment(jobId, lineId('battery'));
  final inverter = Routes.equipment(jobId, lineId('inverter'));

  Map<String, Object?> batteries(List<Map<String, Object?>> slots, {Map<String, Object?>? issue, bool mine = true}) =>
      packageJson(tasks: [
        taskJson(
          'BAT-03',
          label: 'Battery serials',
          evidenceType: 'serial_scan',
          correctionPolicy: 'serial_correction',
          equipmentLineId: lineId('battery'),
          isMine: mine,
          openIssue: issue,
          received: slots.where((s) => s['state'] == 'received').length,
          slots: slots,
        ),
      ]);

  Map<String, Object?> received(int n) =>
      slotJson('BAT-03', n, state: 'received', serialValue: 'BYD00000$n', assetId: 'asset-$n');

  group('M10', () {
    testWidgets('synced, queued and missing modules', (tester) async {
      final app = SerialsApp(tester, package: batteries([received(1), received(2), slotJson('BAT-03', 3), slotJson('BAT-03', 4)]));
      await app.start();
      await app.save('BAT-03', 3, 'BYD000003');
      await app.open(batteryList);

      expect(find.text('Battery serials'), findsOneWidget);
      expect(find.text('BYD Battery-Box HVM'), findsOneWidget);
      expect(find.text('5 modules / 13.8 kWh usable'), findsOneWidget);
      expect(find.text('2 of 4 synced'), findsOneWidget);
      expect(find.text('50%'), findsOneWidget);
      expect(find.text('BYD000001'), findsOneWidget);
      expect(find.text('Queued'), findsOneWidget);
      expect(find.text('Not scanned'), findsOneWidget);
      expect(find.text('Module 03 is waiting to upload.'), findsOneWidget);
      expect(find.text('One serial outstanding'), findsOneWidget);
      expect(find.textContaining('Offline • updated'), findsOneWidget);
      expect(linesAround('slot.1'), findsNWidgets(3), reason: 'between four rows, none under the summary');
      await saveScreenshot(tester, 'M10');

      await app.tapText('Scan during installation');
      expect(find.text('Battery module 04 of 04'), findsOneWidget);
      await app.open(batteryList);
      await app.tapText('Check saved scans');
      expect(app.location, Routes.jobSync(jobId));
      await app.close();
    });

    testWidgets('all received', (tester) async {
      final app = SerialsApp(tester, online: true, package: batteries([received(1), received(2)]));
      await app.start();
      await app.open(batteryList);
      expect(find.text('All 2 serials received'), findsOneWidget);
      expect(find.text('Scan during installation'), findsNothing);
      await app.close();
    });

    testWidgets('returned to the user: red, and no camera without the correction', (tester) async {
      final app = SerialsApp(tester, package: batteries([received(1), slotJson('BAT-03', 2)], issue: issueRefJson()));
      await app.start();
      await app.open(batteryList);
      expect(find.text('Missing'), findsOneWidget);
      expect(find.text('This task was returned'), findsOneWidget);
      expect(find.text('Scan during installation'), findsNothing);
      await app.tapText('Module 02');
      expect(find.byType(SerialScanScreen), findsNothing);
      await app.tapText('Open correction request');
      expect(app.location, Routes.correction(jobId, issueRefJson()['issueId']! as String));
      await app.close();
    });

    testWidgets('no saved job while offline, then a retry', (tester) async {
      final app = SerialsApp(tester);
      await app.start();
      await app.env.resolve(tester, app.env.db.delete(app.env.db.cachedJobs).go());
      await app.open(batteryList);
      expect(find.byKey(const Key('job.notSaved')), findsOneWidget);
      await app.close();
    });

    testWidgets('unknown equipment', (tester) async {
      final app = SerialsApp(tester);
      await app.start();
      await app.open(Routes.equipment(jobId, 'gone'));
      expect(find.text('Equipment not found'), findsOneWidget);
      await app.close();
    });

    testWidgets('small phone with large text', (tester) async {
      final app = SerialsApp(tester, package: batteries([received(1), slotJson('BAT-03', 2)]));
      await app.start(size: const Size(320, 568), textScale: 2);
      await app.open(batteryList);
      expect(tester.takeException(), isNull);
      await app.close();
    });
  });

  group('M14 for a scan of another phone', () {
    Map<String, Object?> asset() => {
          'assetId': 'asset-1',
          'capturedAtLocal': '17 Dec • 09:10 AEDT',
          'serverReceivedAtLocal': '17 Dec • 09:12 AEDT',
          'distanceM': 18.2,
          'accuracyM': 6,
        };

    testWidgets('loads the details, or says that a connection is needed', (tester) async {
      final app = SerialsApp(tester, online: true, package: batteries([received(1)]))
        ..answer = (r) => r.path == '/field/assets/asset-1' ? FakeResponse(200, asset()) : null;
      await app.start();
      await app.open(batteryList);
      await app.tapText('Module 01');
      expect(find.text('17 Dec • 09:10 AEDT'), findsOneWidget);
      expect(find.text('18 m • ±6 m'), findsOneWidget);
      await app.close();

      final unknown = SerialsApp(tester, online: true, package: batteries([received(1)]))
        ..answer = (r) => r.path == '/field/assets/asset-1'
            ? FakeResponse(200, {...asset(), 'distanceM': null, 'accuracyM': null, 'locationStatus': 'poor_accuracy'})
            : null;
      await unknown.start();
      await unknown.open(batteryList);
      await unknown.tapText('Module 01');
      expect(find.text('No site pin • Accuracy not known'), findsOneWidget);
      await unknown.close();

      final offline = SerialsApp(tester, package: batteries([received(1)]));
      await offline.start();
      await offline.open(batteryList);
      await offline.tapText('Module 01');
      expect(find.text('BYD000001'), findsOneWidget);
      expect(find.text('The photo is stored with the job. Connect to see it.'), findsOneWidget);
      await offline.close();
    });
  });

  group('M50', () {
    testWidgets('missing items, then label and serial from one scan', (tester) async {
      final app = SerialsApp(tester, package: inverterPackage());
      await app.start();
      await app.open(inverter);
      expect(find.text('Inverter evidence'), findsOneWidget);
      expect(find.text('Sungrow SH10RT'), findsOneWidget);
      expect(find.text('1 inverter / 10 kW AC'), findsOneWidget);
      expect(find.text('No photo yet'), findsOneWidget);
      expect(find.text('3 items missing'), findsOneWidget);
      expect(linesAround('photo.${slotId('INV-02', 1)}'), findsNWidgets(2));
      await app.tapText('Inverter serial');
      expect(find.text('Inverter 01 of 01'), findsOneWidget);
      await app.scan(['KPD-01048']);
      await app.tapText('Save serial');
      expect(find.text('Serial KPD-01048'), findsOneWidget);
      expect(find.text('Queued'), findsNWidgets(2));
      expect(find.text('1 item missing'), findsOneWidget);
      await saveScreenshot(tester, 'M50');
      await app.close();
    });

    testWidgets('all received', (tester) async {
      final app = SerialsApp(tester, online: true, package: inverterPackage(serial: 'KPD-01048', received: 1));
      await app.start();
      await app.open(inverter);
      expect(find.text('All items received'), findsOneWidget);
      expect(find.text('1 / 1'), findsNWidgets(3));
      await app.tapText('Return to equipment');
      expect(app.location, Routes.jobs);
      await app.close();
    });

    testWidgets('small phone with large text', (tester) async {
      final app = SerialsApp(tester, package: inverterPackage(mine: false));
      await app.start(size: const Size(320, 568), textScale: 2);
      await app.open(inverter);
      await app.scrollTo(find.text('Assigned to Ravi Shah'));
      expect(find.text('Assigned to Ravi Shah'), findsWidgets);
      expect(tester.takeException(), isNull);
      await app.close();
    });
  });
}
