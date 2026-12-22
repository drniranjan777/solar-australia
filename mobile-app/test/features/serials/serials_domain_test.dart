import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/field_feeds.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/features/serials/application/serial_scanner.dart';
import 'package:solara_field/features/serials/domain/duplicate_finding.dart';
import 'package:solara_field/features/serials/domain/inverter_rows.dart';
import 'package:solara_field/features/serials/domain/manual_serial.dart';
import 'package:solara_field/features/serials/domain/scan_access.dart';
import 'package:solara_field/features/serials/domain/serial_status.dart';
import 'package:solara_field/features/serials/domain/serial_units.dart';

import '../../support/field_fixtures.dart';
import 'serials_harness.dart';

JobView viewOf(Map<String, Object?> json) {
  final at = DateTime.utc(2026, 12, 16, 22);
  return buildJobView(
    StoredPackage(package: JobPackage.fromJson(json), fetchedAt: at, checkedAt: at),
    const LocalEvidence(),
  );
}

void main() {
  final view = viewOf(packageJson());
  final battery = view.task(taskId('BAT-03'))!;
  final panels = view.task(taskId('PV-04'))!;

  test('units are named and counted from the package', () {
    final batteryLine = view.package.line(lineId('battery'))!;
    final panelLine = view.package.line(lineId('panel'))!;
    final inverterLine = view.package.line(lineId('inverter'))!;
    expect(unitPosition(batteryLine, battery, battery.slots[4].slot), 'Battery module 05 of 05');
    expect(unitShortLabel(batteryLine, battery, battery.slots[4].slot), 'Module 05');
    expect(unitPosition(panelLine, panels, panels.slots[1].slot), 'Panel 02 of 02');
    expect(lineSummary(batteryLine), '5 modules / 13.8 kWh usable');
    expect(lineSummary(inverterLine), '1 inverter / 10 kW AC');
    expect(panelDcKw(panelLine), '0.88 kW DC');
  });

  group('scan access', () {
    Map<String, Object?> battery({bool mine = true, Map<String, Object?>? issue, List<String> dependsOn = const [], bool codes = true}) =>
        packageJson(tasks: [
          taskJson('CHK-01', label: 'Site check-in', evidenceType: 'location', cameraDefault: null),
          {
            ...taskJson(
              'BAT-03',
              label: 'Battery serials',
              evidenceType: 'serial_scan',
              displayOrder: 20,
              equipmentLineId: lineId('battery'),
              isMine: mine,
              openIssue: issue,
              dependsOn: dependsOn,
            ),
            'acceptsBarcode': codes,
          },
        ]);

    ScanNotice? notice(Map<String, Object?> json) {
      final v = viewOf(json);
      final task = v.task(taskId('BAT-03'))!;
      return scanNotice(v, task, task.slots.first);
    }

    test('is open for an own, unscanned unit', () => expect(notice(battery()), isNull));

    test('asks for the check-in first', () {
      final result = notice(battery(dependsOn: ['CHK-01']))!;
      expect(result.needsCheckIn, isTrue);
      expect(result.title, 'Check in at the site first.');
    });

    test('explains every other block', () {
      expect(notice(battery(mine: false))!.message, 'Assigned to Ravi Shah.');
      expect(notice(battery(issue: issueRefJson()))!.title, 'This task was returned');
      expect(notice(battery(issue: issueRefJson(kind: 'hold')))!.title, 'On hold');
      expect(notice(battery(codes: false))!.title, 'Code scanning is not set up');
    });
  });

  test('a serial known to the job is found, the same slot and other values are not', () {
    final v = viewOf(packageJson(knownSerials: [
      {'taskId': taskId('BAT-03'), 'slotNo': 1, 'value': 'BYD000001', 'status': 'accepted'},
    ]));
    final task = v.task(taskId('BAT-03'))!;
    final hit = localDuplicate(v, task: task.task, slot: task.slots[1].slot, value: ' byd000001 ');
    expect((hit!.scope, hit.slotId), (DuplicateScope.job, slotId('BAT-03', 1)));
    expect(localDuplicate(v, task: task.task, slot: task.slots[0].slot, value: 'BYD000001'), isNull);
    expect(localDuplicate(v, task: task.task, slot: task.slots[1].slot, value: 'BYD000002'), isNull);
  });

  test('a platform duplicate carries nothing about the other record and does not block', () {
    const check = DuplicateCheck(duplicate: true, scope: 'platform', existing: DuplicateRecord(jobNumber: 'XX-9'));
    final finding = DuplicateFinding.fromCheck('A1', check);
    expect(finding.existing, isNull);
    expect(finding.scope.blocksSaving, isFalse);
    expect(DuplicateFinding.fromCheck('A1', const DuplicateCheck(duplicate: true, scope: 'tenant')).scope.blocksSaving, isTrue);
    expect(DuplicateScope.parse('something_new').blocksSaving, isTrue);
  });

  test('a typed serial needs a value, and a note of 10 to 500 characters', () {
    expect(ManualSerial.valueError('  '), 'Enter the serial from the label.');
    expect(ManualSerial.valueError('AB'), isNotNull);
    expect(ManualSerial.valueError('0012'), isNull);
    expect(ManualSerial.valueError('A' * 41), isNotNull);
    expect(ManualSerial.noteError('too short'), isNotNull);
    expect(ManualSerial.noteError('Label torn at the corner'), isNull);
    expect(ManualSerial.noteError('x' * 501), isNotNull);
  });

  test('codes that cannot be a serial and repeats are dropped', () {
    final codes = SerialScanner.usableCodes([
      code('BYD1'),
      const DecodedCode(value: 'byd1', symbology: 'qr'),
      code('  '),
      code('https://example.test/${'x' * 200}'),
      code('BYD2'),
    ]);
    expect([for (final c in codes) c.value], ['BYD1', 'BYD2']);
  });

  group('inverter rows', () {
    List<InverterRow> rows(Map<String, Object?> json) {
      final v = viewOf(json);
      return inverterRows(v, v.equipment(category: EquipmentCategory.inverter).single);
    }

    test('label photo and serial are separate rows of one task', () {
      final result = rows(inverterPackage());
      expect([for (final r in result) r.label], ['Inverter model label', 'Inverter serial', 'Installed inverter']);
      expect([for (final r in result) r.target], [RowTarget.camera, RowTarget.scan, RowTarget.camera]);
    });

    test('received on the server', () {
      final result = rows(inverterPackage(serial: 'KPD-01048', received: 1));
      expect(result[1].label, 'Serial KPD-01048');
      expect(result.every((r) => r.status == SlotStatus.received), isTrue);
      expect(result[2].target, isNull, reason: 'a photo of another phone has no local review');
    });

    test('rows of a colleague cannot be recorded', () {
      final result = rows(inverterPackage(mine: false));
      expect((result[0].detail, result[0].target), ('Assigned to Ravi Shah', null));
      expect((result[1].detail, result[1].target), ('Assigned to Ravi Shah', null));
      expect(result[2].target, RowTarget.camera);
    });
  });

  test('counts separate what the server has from what is missing', () {
    final v = viewOf(packageJson(tasks: [
      taskJson('BAT-03', label: 'Battery serials', evidenceType: 'serial_scan', equipmentLineId: lineId('battery'), slots: [
        slotJson('BAT-03', 1, state: 'received', serialValue: 'A'),
        slotJson('BAT-03', 2, state: 'received', serialValue: 'A'),
        slotJson('BAT-03', 3, state: 'duplicate', serialValue: 'B'),
        slotJson('BAT-03', 4),
      ]),
    ]));
    final task = v.tasks.single;
    final counts = SerialCounts.of(task, task.slots);
    expect((counts.required, counts.synced, counts.missing, counts.distinctSynced), (4, 2, 2, 1));
    expect(counts.allSynced, isFalse);
  });
}
