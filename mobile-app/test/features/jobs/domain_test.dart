import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/field_feeds.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/core/field/rules/way_forward.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/sync_queue.dart';
import 'package:solara_field/core/theme/solara_tokens.dart';
import 'package:solara_field/core/time/site_time.dart';
import 'package:solara_field/features/jobs/domain/alerts.dart';
import 'package:solara_field/features/jobs/domain/checklist_rows.dart';
import 'package:solara_field/features/jobs/domain/job_lists.dart';
import 'package:solara_field/features/jobs/domain/job_text.dart';
import 'package:solara_field/features/jobs/presentation/sync/sync_status_row.dart';

import '../../support/field_fixtures.dart';

JobView viewOf({
  List<Map<String, Object?>>? tasks,
  Map<String, Object?>? job,
  List<Map<String, Object?>>? equipment,
  List<Map<String, Object?>> issues = const [],
}) {
  final at = DateTime.utc(2026, 12, 16, 22);
  return buildJobView(
    StoredPackage(
      package: JobPackage.fromJson(packageJson(tasks: tasks, job: job, equipment: equipment, myIssues: issues)),
      fetchedAt: at,
      checkedAt: at,
    ),
    const LocalEvidence(),
  );
}

JobListItem item(String number, {String? date, String? startsAt, Map<String, Object?>? status}) {
  final json = jobListItemJson(id: 'id-$number', jobNumber: number, fieldStatus: status);
  json['installationDate'] = date;
  json['visit'] = startsAt == null ? null : visitJson(startsAt: startsAt);
  return JobListItem.fromJson(json);
}

FieldNotification note({
  String type = 'job.assigned',
  String category = 'job',
  String? job = jobId,
  String state = 'open',
  String? entityId,
}) =>
    FieldNotification.fromJson({
      ...notificationJson('n', category: category, jobRef: job),
      'type': type,
      'entityType': type.split('.').first,
      'entityId': entityId,
      'actionState': state,
    });

void main() {
  final melbourne = SiteTime(companyTimezone);

  group('job lists', () {
    test('search matches number, street, suburb and customer, every word', () {
      final job = item('SL-1048');
      for (final query in ['1048', 'linden', 'BRIGHTON', 'amelia', 'linden brighton']) {
        expect(jobMatches(job, query), isTrue, reason: query);
      }
      expect(jobMatches(job, 'linden kew'), isFalse);
    });

    test('corrections come first, otherwise the order of the server stays', () {
      final jobs = [
        item('A'),
        item('B', status: chipJson(code: 'correction', label: 'Correction needed', tone: 'r')),
        item('C'),
      ];
      expect(correctionsFirst(jobs).map((j) => j.jobNumber), ['B', 'A', 'C']);
    });

    test('visits are grouped by the day on site, not in UTC', () {
      // 08:30 AEDT on the 18th is still the 17th in UTC.
      final groups = groupByDay([
        item('A', startsAt: '2026-12-17T21:30:00.000Z'),
        item('B', startsAt: '2026-12-18T03:00:00.000Z'),
        item('C', date: '2026-12-19'),
        item('D'),
      ], melbourne);
      expect(groups.map((g) => g.label), ['Friday 18 December', 'Saturday 19 December', 'Date to be confirmed']);
      expect(groups.first.jobs, hasLength(2));
    });

    test('finished visits are grouped by Monday-based weeks, then months', () {
      // 17 December 2026 is a Thursday.
      final groups = groupByWeek([
        item('A', date: '2026-12-14'),
        item('B', date: '2026-12-13'),
        item('C', date: '2026-12-07'),
        item('D', date: '2026-12-06'),
        item('E', date: '2026-11-30'),
      ], melbourne, today: '2026-12-17');
      expect(groups.map((g) => g.label), ['This week', 'Last week', 'December 2026', 'November 2026']);
      expect(groups[1].jobs.map((j) => j.jobNumber), ['B', 'C']);
    });
  });

  group('checklist', () {
    test('the layout follows the role; mixed roles get the whole checklist', () {
      expect(ChecklistKind.forRoles(['technician']), ChecklistKind.technician);
      expect(ChecklistKind.forRoles(['electrician']), ChecklistKind.electrician);
      expect(ChecklistKind.forRoles(['installer']), ChecklistKind.installer);
      expect(ChecklistKind.forRoles(['technician', 'electrician']), ChecklistKind.installer);
      expect(ChecklistKind.forRoles([]), ChecklistKind.installer);
    });

    RowStatus status(RequirementState state, int synced, int covered, int required, {bool strict = false}) =>
        RowStatus.of(
          state: state,
          synced: synced,
          covered: covered,
          required: required,
          strict: strict,
          notRequiredReason: 'Meter shares the switchboard enclosure',
        );

    test('a row is green only when the server has everything', () {
      expect(status(RequirementState.complete, 5, 5, 5).tone, Tone.green);
      final waiting = status(RequirementState.inProgress, 3, 5, 5);
      expect((waiting.tone, waiting.count, waiting.detail), (Tone.yellow, '5 / 5', '2 waiting to upload'));
      final partly = status(RequirementState.inProgress, 3, 4, 5);
      expect((partly.tone, partly.count, partly.detail), (Tone.blue, '3 / 5', '1 waiting to upload'));
    });

    test('an item the office did not receive is red and said in words', () {
      final row = RowStatus.of(state: RequirementState.inProgress, synced: 4, covered: 4, required: 5, refused: 1);
      expect((row.tone, row.count, row.detail), (Tone.red, '4 / 5', '1 not received by the office'));
    });

    test('a not-required row shows its reason and never 0 / 0', () {
      final row = status(RequirementState.notRequired, 0, 0, 0);
      expect((row.count, row.state, row.detail), (null, 'Not required', 'Meter shares the switchboard enclosure'));
    });

    test('time-sensitive equipment is red while a unit is missing', () {
      expect(status(RequirementState.inProgress, 21, 21, 22, strict: true).tone, Tone.red);
      expect(status(RequirementState.complete, 22, 22, 22, strict: true).tone, Tone.green);
      expect(status(RequirementState.inProgress, 20, 22, 22, strict: true).tone, Tone.yellow);
    });

    test('tasks open the screen for their capture type', () {
      final view = viewOf(tasks: [
        taskJson('CHK-01', label: 'Site check-in', evidenceType: 'location', received: 1),
        ...defaultTasks().skip(1),
      ]);
      String? route(String code) => taskRoute(view, view.taskByCode(code)!);
      expect(route('CHK-01'), Routes.checkIn(jobId));
      expect(route('ARR-01'), Routes.camera(jobId, taskId('ARR-01'), slotId: slotId('ARR-01', 1)));
      expect(route('ARR-02'), Routes.camera(jobId, taskId('ARR-02'), slotId: slotId('ARR-02', 1)));
      expect(route('BAT-03'), Routes.equipment(jobId, lineId('battery')));
    });

    test('locked, not-required and other people’s tasks open no camera', () {
      final locked = viewOf();
      expect(taskRoute(locked, locked.taskByCode('ARR-02')!), isNull);
      for (final task in [
        taskJson('ARR-02', label: 'Property photo', isMine: false),
        taskJson('ARR-02', label: 'Property photo', applicability: 'not_required', notRequiredReason: 'No meter'),
      ]) {
        final view = viewOf(tasks: [task]);
        expect(taskRoute(view, view.tasks.single), isNull, reason: '${task['status']}');
      }
    });

    test('a serial task without an equipment line opens the scanner', () {
      final view = viewOf(tasks: [taskJson('INV-02', label: 'Inverter serial', evidenceType: 'serial_scan')]);
      expect(
        taskRoute(view, view.tasks.single),
        Routes.scan(jobId, taskId('INV-02'), slotId: slotId('INV-02', 1)),
      );
    });

    test('an approved job offers no check-in', () {
      expect(canCheckIn(viewOf()), isTrue);
      expect(canCheckIn(viewOf(job: jobJson(status: 'approved', readOnly: true))), isFalse);
    });

    test('equipment rows name the next unit and what remains', () {
      final view = viewOf(tasks: [
        taskJson(
          'PV-04',
          label: 'Panel serials',
          evidenceType: 'serial_scan',
          timeSensitive: true,
          equipmentLineId: lineId('panel'),
          slots: [
            for (var i = 1; i <= 22; i++)
              slotJson('PV-04', i, equipmentLineId: lineId('panel'), state: i == 22 ? 'missing' : 'received'),
          ],
          received: 21,
        ),
      ]);
      final row = equipmentRows(view).single;
      expect((row.status.count, row.status.tone), ('21 / 22', Tone.red));
      expect(captureLabel(nextEquipmentRow([row])!), 'Scan panel 22');
      expect(remainingTitle(row.missing, row.line), 'One panel remains');
      expect(remainingTitle(12, row.line), '12 panels remain');
      expect(remainingTitle(3, view.package.line(lineId('battery'))), 'Three modules remain');
    });

    test('one task over two equipment lines becomes two rows', () {
      final view = viewOf(tasks: [
        taskJson('INV-01', label: 'Label', evidenceType: 'label_photo', slots: [
          slotJson('INV-01', 1, equipmentLineId: lineId('inverter')),
          slotJson('INV-01', 2, equipmentLineId: lineId('battery')),
        ]),
      ]);
      expect(equipmentRows(view).map((r) => r.label), ['Label • SH10RT', 'Label • Battery-Box HVM']);
    });
  });

  test('two lines of the same model are told apart by their line number', () {
    Map<String, Object?> panel(String id, int lineNo) =>
        {...equipmentJson('panel'), 'equipmentLineId': lineId(id), 'lineNo': lineNo};
    final view = viewOf(
      equipment: [panel('panel-a', 1), panel('panel-b', 2)],
      tasks: [
        taskJson('PV-04', label: 'Panel serials', evidenceType: 'serial_scan', slots: [
          slotJson('PV-04', 1, equipmentLineId: lineId('panel-a')),
          slotJson('PV-04', 2, equipmentLineId: lineId('panel-b')),
        ]),
      ],
    );
    expect(equipmentRows(view).map((r) => r.label), [
      'Panel serials • Tiger Neo 440 • Line 1',
      'Panel serials • Tiger Neo 440 • Line 2',
    ]);
  });

  test('own returned and held work opens its request, that of others does not', () {
    TaskView only(Map<String, Object?> issue, {bool isMine = true}) =>
        viewOf(tasks: [taskJson('ARR-02', label: 'Property photo', isMine: isMine, status: 'returned', openIssue: issue)])
            .tasks
            .single;
    final issueId = issueRefJson()['issueId']! as String;
    final hold = issueRefJson(kind: 'hold');
    expect(taskRoute(viewOf(), only(issueRefJson())), Routes.correction(jobId, issueId));
    expect(taskRoute(viewOf(), only(hold)), Routes.evidenceOnHold(jobId, issueId));
    expect(taskRoute(viewOf(), only(issueRefJson(), isMine: false)), isNull);
    expect(wayForward(viewOf(), only(issueRefJson()))!.location, Routes.correction(jobId, issueId));
    expect(wayForward(viewOf(), only(hold))!.label, 'View compliance review');
    expect(wayForward(viewOf(), only(hold, isMine: false)), isNull);
  });

  test('a passed stage offers a compliance review only while something is missing', () {
    WayForward? of(List<Map<String, Object?>> slots, {int received = 0}) {
      final view = viewOf(tasks: [
        taskJson(
          'PRE-01',
          label: 'Site before',
          timeSensitive: true,
          stageClosedAt: '2026-12-15T00:00:00Z',
          received: received,
          slots: slots,
        ),
      ]);
      return wayForward(view, view.tasks.single);
    }

    expect(
      of([slotJson('PRE-01', 1)])!.location,
      Routes.complianceReview(jobId, taskId: taskId('PRE-01'), reason: 'stage_missed'),
    );
    expect(of([slotJson('PRE-01', 1, state: 'received')], received: 1), isNull);
  });

  group('alerts', () {
    test('tabs accept the categories of the API', () {
      expect(AlertFilter.tasks.accepts(note()), isTrue);
      expect(AlertFilter.tasks.accepts(note(category: 'signature')), isFalse);
      expect(AlertFilter.signatures.accepts(note(category: 'signature')), isTrue);
      expect(AlertFilter.all.accepts(note(category: 'team')), isTrue);
    });

    test('links follow the record, never the web path', () {
      expect(alertTarget(note()), (location: Routes.job(jobId), isTab: false));
      expect(alertTarget(note(type: 'team.credential_expiring', job: null)), (location: Routes.profile, isTab: true));
      expect(alertTarget(note(type: 'report.generated', job: null)), isNull);
    });

    test('an alert opens the screen that answers it', () {
      String to(String type, {String? entityId = 'e1', JobPackage? package}) =>
          alertTarget(note(type: type, entityId: entityId), package: package)!.location;
      JobPackage signer(String role) => JobPackage.fromJson(packageJson(signatures: [
            {'requestId': 'e1', 'signerRole': role, 'signerName': 'A', 'status': 'requested', 'isMine': true},
          ]));
      JobPackage documents(int count) => JobPackage.fromJson(packageJson(tasks: [
            for (var i = 1; i <= count; i++) taskJson('DOC-0$i', label: 'Document', evidenceType: 'document'),
          ]));

      expect(to('issue.correction_requested'), Routes.correction(jobId, 'e1'));
      expect(to('issue.resolved'), Routes.correction(jobId, 'e1'));
      expect(to('issue.hold_resolved'), Routes.evidenceOnHold(jobId, 'e1'));
      expect(to('signature.requested', package: signer('installer')), Routes.declaration(jobId, 'e1'));
      expect(to('signature.requested', package: signer('designer')), Routes.designReview(jobId));
      expect(to('signature.requested'), Routes.signatures(jobId), reason: 'the job is not on this device');
      expect(to('signature.declined', package: signer('installer')), Routes.signatures(jobId));
      expect(to('document.returned', package: documents(1)), Routes.uploadDocument(jobId, taskId('DOC-01')));
      expect(to('document.returned', package: documents(2)), Routes.checklist(jobId));
      expect(to('site_review.resolved'), Routes.checkIn(jobId));
      expect(to('evidence.recovery_granted'), Routes.jobSync(jobId));
    });

    test('records without a state have no pill', () {
      expect(alertState(note(state: 'none')), isNull);
      expect(alertState(note(state: 'closed'))!.label, 'Closed');
    });
  });

  test('the sync row keeps refused items apart from queued ones', () {
    ({Tone tone, String label}) row(QueueSummary summary) {
      final content = syncRowContent(summary, null, melbourne);
      return (tone: content.tone, label: content.label);
    }

    expect(row(const QueueSummary(queued: 2, uploading: 1)), (tone: Tone.yellow, label: '3 items queued'));
    expect(row(const QueueSummary(queued: 2, held: 1)), (tone: Tone.red, label: '1 item needs attention'));
    expect(
      row(const QueueSummary(failed: 2, held: 2)),
      (tone: Tone.red, label: '2 uploads need retry • 2 items need attention'),
    );
    expect(row(const QueueSummary()), (tone: Tone.green, label: 'All synced'));
  });

  test('capacity names only what is recorded', () {
    SystemSize size(Map<String, Object?> changes) {
      final job = jobJson();
      job['system'] = {...job['system']! as Map<String, Object?>, ...changes};
      return JobPackage.fromJson(packageJson(job: job)).job.system;
    }

    expect(capacityText(size({'dcKw': 11, 'batteryUsableKwh': 30})), '11 kW / 30 kWh');
    expect(capacityText(size({'dcKw': 6.6, 'batteryUsableKwh': null})), '6.6 kW');
    expect(capacityText(size({'dcKw': null, 'batteryUsableKwh': null})), isNull);
    const none = {'dcKw': null, 'acKw': null, 'batteryUsableKwh': null, 'batteryNominalKwh': null};
    final unknown = size(none);
    expect((unknown.dcKw, unknown.acKw, unknown.batteryUsableKwh, unknown.batteryNominalKwh), (null, null, null, null));
    expect(capacityText(size({'batteryNominalKwh': null})), '0.88 kW / 13.8 kWh', reason: 'the nominal size is optional');
  });
}
