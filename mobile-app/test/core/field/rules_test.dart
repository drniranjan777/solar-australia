import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/capture/serial_rules.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/core/field/rules/policies.dart';

import '../../support/field_fixtures.dart';

final DateTime _fetched = DateTime.utc(2026, 12, 16, 20);

JobPackage _package({List<Map<String, Object?>>? tasks, Map<String, Object?>? job}) =>
    JobPackage.fromJson(packageJson(tasks: tasks, job: job));

JobView _view({
  List<Map<String, Object?>>? tasks,
  Map<String, Object?>? job,
  LocalEvidence local = const LocalEvidence(),
}) =>
    buildJobView(
      StoredPackage(package: _package(tasks: tasks, job: job), fetchedAt: _fetched, checkedAt: _fetched),
      local,
    );

CaptureRecord _capture(
  String code, {
  int slotNo = 1,
  LocalCaptureState state = LocalCaptureState.queued,
  DateTime? acknowledgedAt,
  String id = 'c1',
}) =>
    CaptureRecord(
      row: LocalCapture(
        id: id,
        userId: 'user-1',
        companyId: 'company-1',
        jobId: jobId,
        jobNumber: 'SL-1048',
        taskId: taskId(code),
        taskCode: code,
        slotId: slotId(code, slotNo),
        label: 'x',
        attemptId: 'a1',
        kind: 'photo',
        state: state,
        metadataJson: '{"fix":null}',
        sha256: 's',
        sizeBytes: 1,
        mimeType: 'image/jpeg',
        capturedAt: _fetched,
        siteTimezone: companyTimezone,
        acknowledgedAt: acknowledgedAt,
        updatedAt: _fetched,
      ),
    );

SerialRecord _serial(String value, int slotNo, {LocalSerialState state = LocalSerialState.queued, DateTime? acknowledgedAt}) =>
    SerialRecord(
      row: LocalSerial(
        id: 'serial-$slotNo',
        userId: 'user-1',
        companyId: 'company-1',
        jobId: jobId,
        taskId: taskId('BAT-03'),
        slotId: slotId('BAT-03', slotNo),
        equipmentLineId: lineId('battery'),
        value: value,
        decodeMethod: 'barcode_1d',
        sourceCaptureId: 'c1',
        state: state,
        capturedAt: _fetched,
        acknowledgedAt: acknowledgedAt,
        updatedAt: _fetched,
      ),
    );

CheckInRecord _arrival({bool accepted = true, DateTime? acknowledgedAt, bool? serverAccepted}) => CheckInRecord(
      row: LocalCheckIn(
        id: 'arrival',
        userId: 'user-1',
        companyId: 'company-1',
        jobId: jobId,
        taskId: taskId('CHK-01'),
        deviceCode: 'ok',
        deviceAccepted: accepted,
        payloadJson: '{}',
        serverAccepted: serverAccepted,
        capturedAt: _fetched,
        acknowledgedAt: acknowledgedAt,
      ),
    );

void main() {
  group('correction policies', () {
    test('known values, and the strictest rule for unknown ones', () {
      expect(CorrectionPolicy.parse('retake_any_time'), CorrectionPolicy.anyTime);
      expect(CorrectionPolicy.parse('retake_current_stage'), CorrectionPolicy.currentStageOnly);
      expect(CorrectionPolicy.parse('serial_correction'), CorrectionPolicy.serialCorrection);
      expect(CorrectionPolicy.parse('escalate_historic'), CorrectionPolicy.originalOnly);
      expect(CorrectionPolicy.parse('reissue'), CorrectionPolicy.notCaptured);
      expect(CorrectionPolicy.parse('something_new'), CorrectionPolicy.originalOnly);
    });

    PackageTask task(String policy) =>
        PackageTask.fromJson(taskJson('T-1', label: 'Task', correctionPolicy: policy));

    test('a passed stage never leads back to the camera', () {
      for (final policy in ['retake_any_time', 'retake_current_stage', 'serial_correction']) {
        expect(retakeDecision(task(policy), block: CaptureBlock.stageClosed, stageClosed: true), RetakeDecision.escalate);
      }
      expect(
        retakeDecision(task('escalate_historic'), block: null, stageClosed: false),
        RetakeDecision.restoreOriginal,
      );
    });

    test('open stage', () {
      expect(retakeDecision(task('retake_any_time'), block: null, stageClosed: false), RetakeDecision.allowed);
      expect(retakeDecision(task('serial_correction'), block: null, stageClosed: false), RetakeDecision.allowed);
      expect(retakeDecision(task('retake_any_time'), block: CaptureBlock.onHold, stageClosed: false), RetakeDecision.blocked);
      expect(retakeDecision(task('reissue'), block: null, stageClosed: false), RetakeDecision.blocked);
    });
  });

  group('stage closure', () {
    bool closed(List<Map<String, Object?>> tasks, String code, {String status = 'in_progress'}) {
      final package = _package(tasks: tasks, job: jobJson(status: status));
      return isStageClosed(package.task(taskId(code))!, job: package.job, tasks: package.tasks);
    }

    final later = taskJson('PV-04', label: 'Panels', stage: 'installation', displayOrder: 50, slots: [
      slotJson('PV-04', 1, state: 'accepted'),
    ]);

    test('time-sensitive evidence closes with accepted later work, the hand-off or the server', () {
      final selfie = taskJson('ARR-01', label: 'Selfie', timeSensitive: true, displayOrder: 20);
      expect(closed([selfie], 'ARR-01'), isFalse);
      expect(closed([selfie, later], 'ARR-01'), isTrue);
      expect(closed([selfie], 'ARR-01', status: 'field_submitted'), isTrue);
      expect(closed([{...selfie, 'stageClosedAt': '2026-12-16T00:00:00.000Z'}], 'ARR-01'), isTrue);
    });

    test('the property view stays open', () {
      final property = taskJson('ARR-02', label: 'Property photo', displayOrder: 20);
      expect(closed([property, later], 'ARR-02', status: 'field_submitted'), isFalse);
    });
  });

  group('dependency locks', () {
    test('name the first unmet prerequisite and open with local work', () {
      expect(_view().taskByCode('ARR-02')!.lockedReason, 'Complete Site check-in first');
      expect(_view().taskByCode('ARR-02')!.block, CaptureBlock.dependency);
      final arrived = _view(local: LocalEvidence(checkIns: [_arrival()]));
      expect(arrived.isCheckedIn, isTrue);
      expect(arrived.taskByCode('ARR-02')!.canCapture, isTrue);
      // Waiting, not green: the server has not confirmed it.
      expect(arrived.checkInTask!.state, RequirementState.inProgress);
    });

    test('a rejected arrival does not count', () {
      expect(_view(local: LocalEvidence(checkIns: [_arrival(accepted: false)])).isCheckedIn, isFalse);
      final refused = _arrival(acknowledgedAt: _fetched.add(const Duration(minutes: 1)), serverAccepted: false);
      expect(_view(local: LocalEvidence(checkIns: [refused])).isCheckedIn, isFalse);
    });

    test('a prerequisite that is not required does not lock', () {
      final tasks = defaultTasks()..[0] = {...defaultTasks()[0], 'applicability': 'not_required'};
      expect(_view(tasks: tasks).taskByCode('ARR-02')!.lockedReason, isNull);
    });
  });

  group('overlay', () {
    final tasks = [taskJson('ARR-02', label: 'Property photo')];

    test('a queued capture covers the slot but never completes it', () {
      final task = _view(tasks: tasks, local: LocalEvidence(captures: [_capture('ARR-02')])).taskByCode('ARR-02')!;
      expect(task.slots.single.status, SlotStatus.queued);
      expect((task.synced, task.covered, task.waiting, task.missing), (0, 1, 1, 0));
      expect(task.isCoveredLocally, isTrue);
      expect(task.state, RequirementState.inProgress);
    });

    test('a draft is not evidence yet', () {
      final local = LocalEvidence(captures: [_capture('ARR-02', state: LocalCaptureState.draft)]);
      expect(_view(tasks: tasks, local: local).taskByCode('ARR-02')!.covered, 0);
    });

    test('an acknowledgement counts until a newer package arrives', () {
      final recent = _capture('ARR-02', state: LocalCaptureState.received, acknowledgedAt: _fetched.add(const Duration(minutes: 1)));
      expect(_view(tasks: tasks, local: LocalEvidence(captures: [recent])).taskByCode('ARR-02')!.state, RequirementState.complete);

      // The office withdrew it since: the newer package wins.
      final old = _capture('ARR-02', state: LocalCaptureState.received, acknowledgedAt: _fetched.subtract(const Duration(hours: 1)));
      final task = _view(tasks: tasks, local: LocalEvidence(captures: [old])).taskByCode('ARR-02')!;
      expect(task.slots.single.status, SlotStatus.missing);
      expect(task.state, RequirementState.notStarted);
    });

    test('restricted review shows as held', () {
      final held = _capture('ARR-02', state: LocalCaptureState.restricted, acknowledgedAt: _fetched.add(const Duration(minutes: 1)));
      final task = _view(tasks: tasks, local: LocalEvidence(captures: [held])).taskByCode('ARR-02')!;
      expect(task.slots.single.status, SlotStatus.held);
      expect(task.held, 1);
      expect(task.state, isNot(RequirementState.complete));
    });

    test('an accepted slot is not reopened by a local record', () {
      final accepted = [taskJson('ARR-02', label: 'Property photo', slots: [slotJson('ARR-02', 1, state: 'accepted')])];
      final view = _view(tasks: accepted, local: LocalEvidence(captures: [_capture('ARR-02')]));
      expect(view.taskByCode('ARR-02')!.slots.single.status, SlotStatus.accepted);
    });

    test('a serial task needs the serial, not only the frame; duplicates do not count', () {
      final frameOnly = _view(local: LocalEvidence(captures: [_capture('BAT-03')])).taskByCode('BAT-03')!;
      expect(frameOnly.covered, 0);
      final local = LocalEvidence(serials: [
        _serial('BYD000001', 1),
        _serial('BYD000002', 2, state: LocalSerialState.duplicate),
      ]);
      final task = _view(local: local).taskByCode('BAT-03')!;
      expect(task.covered, 1);
      expect(task.slots[1].status, SlotStatus.duplicate);
      expect(task.nextEmptySlot!.slot.slotNo, 2);
      expect(task.slotPosition(task.slots[4].slot), '05 of 5');
    });
  });

  group('job view', () {
    test('groups share a code, keep order and leave out non-field tasks', () {
      final view = _view(tasks: [
        taskJson('ARR-03', label: 'Switchboard', displayOrder: 30, groupCode: 'site', groupLabel: 'Site photos'),
        taskJson('ARR-02', label: 'Property photo', displayOrder: 20, groupCode: 'site', groupLabel: 'Site photos', slots: [
          slotJson('ARR-02', 1, state: 'received'),
        ]),
        taskJson('DOC-01', label: 'Invoice', displayOrder: 60, handoffGroup: 'none'),
        taskJson('BAT-01', label: 'Battery', displayOrder: 40, applicability: 'not_required', notRequiredReason: 'No battery'),
      ]);
      final groups = view.groups();
      expect(groups.map((g) => g.label), ['Site photos', 'Battery']);
      expect((groups.first.synced, groups.first.required, groups.first.state), (1, 2, RequirementState.inProgress));
      expect(groups.last.state, RequirementState.notRequired);
      expect(view.groupProgress().applicable, 1);
      expect(view.progress.complete, 1);
      expect(view.progress.applicable, 2);
    });

    test('mine only keeps the shared arrival check', () {
      final view = _view(tasks: [
        taskJson('CHK-01', label: 'Site check-in', evidenceType: 'location', isMine: false),
        taskJson('ARR-02', label: 'Property photo', displayOrder: 20, isMine: false),
        taskJson('ARR-03', label: 'Switchboard', displayOrder: 30),
      ]);
      expect(view.groups(mineOnly: true).map((g) => g.key), ['CHK-01', 'ARR-03']);
    });

    test('next action: check in, correction, capture, hand-off, nothing', () {
      expect(_view().nextAction.type, NextActionType.checkIn);
      final arrived = LocalEvidence(checkIns: [_arrival()]);
      expect(_view(local: arrived).nextAction.label, 'Capture Start selfie');
      final returned = [taskJson('ARR-02', label: 'Property photo', status: 'returned', openIssue: issueRefJson())];
      expect(_view(tasks: returned).nextAction.type, NextActionType.resubmit);
      expect(_view(tasks: returned).taskByCode('ARR-02')!.block, CaptureBlock.needsCorrection);
      final done = [taskJson('ARR-02', label: 'Property photo', slots: [slotJson('ARR-02', 1, state: 'received')])];
      expect(_view(tasks: done).nextAction.type, NextActionType.handoff);
      expect(_view(tasks: done, job: jobJson(isLead: false)).nextAction.type, NextActionType.none);
      expect(_view(job: jobJson(readOnly: true)).nextAction.type, NextActionType.none);
    });

    test('equipment lines list the slots that belong to them', () {
      final lines = _view().equipment(category: EquipmentCategory.battery);
      expect(lines.single.line.title, 'BYD Battery-Box HVM');
      expect(lines.single.tasks.single.required, 5);
      expect(_view().equipment().first.tasks.single.slots, hasLength(2));
    });

    test('a held task blocks the camera', () {
      final held = [taskJson('ARR-02', label: 'Property photo', openIssue: issueRefJson(kind: 'hold'))];
      expect(_view(tasks: held).taskByCode('ARR-02')!.block, CaptureBlock.onHold);
      expect(_view(tasks: held).taskByCode('ARR-02')!.state, RequirementState.onHold);
    });
  });

  group('serial rules', () {
    test('normalisation keeps leading zeros', () {
      expect(normaliseSerial(' 00 ab-12\n'), '00AB-12');
    });

    test('format check is advisory', () {
      expect(serialFormatCheck('BYD000001', r'^BYD[0-9]{6}$'), SerialFormatCheck.matched);
      expect(serialFormatCheck('X', r'^BYD[0-9]{6}$'), SerialFormatCheck.mismatch);
      expect(serialFormatCheck('X', null), SerialFormatCheck.noPattern);
      expect(serialFormatCheck('X', '('), SerialFormatCheck.noPattern);
    });

    test('a value already on another slot of the same product is found', () {
      final package = JobPackage.fromJson(packageJson(knownSerials: [
        {'taskId': taskId('BAT-03'), 'slotNo': 1, 'value': 'BYD000009', 'status': 'accepted'},
      ]));
      final battery = package.task(taskId('BAT-03'))!;
      final panel = package.task(taskId('PV-04'))!;
      LocalDuplicate? find(String value, PackageTask task, int slot, [LocalEvidence local = const LocalEvidence()]) =>
          findLocalDuplicate(value: value, package: package, local: local, task: task, slot: task.slots[slot - 1]);

      expect(find('byd000009', battery, 2)!.slotLabel, 'Module 1');
      expect(find('BYD000009', battery, 1), isNull, reason: 'its own slot');
      expect(find('BYD000009', panel, 1), isNull, reason: 'another product');
      final local = LocalEvidence(serials: [_serial('BYD000001', 3)]);
      expect(find('BYD000001', battery, 2, local)!.serialId, 'serial-3');
    });
  });
}
