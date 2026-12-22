import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/capture/location_policy.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/theme/solara_tokens.dart';
import 'package:solara_field/features/capture/domain/capture_access.dart';
import 'package:solara_field/features/capture/domain/capture_assessment.dart';
import 'package:solara_field/features/capture/domain/evidence_flow.dart';
import 'package:solara_field/features/capture/domain/evidence_stage.dart';
import 'package:solara_field/features/capture/domain/location_copy.dart';

import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';

final DateTime _now = DateTime.utc(2026, 12, 16, 21, 36);

JobView _view(List<Map<String, Object?>> tasks, {Map<String, Object?>? job}) => buildJobView(
      StoredPackage(
        package: JobPackage.fromJson(packageJson(tasks: tasks, job: job)),
        fetchedAt: _now,
        checkedAt: _now,
      ),
      const LocalEvidence(),
    );

LocationEvaluation _evaluate({
  LocationAccess access = LocationAccess.granted,
  LocationReading? at,
  bool withPin = true,
}) =>
    evaluateLocation(
      location: LocationSnapshot(access: access, reading: at),
      pin: withPin ? const SitePin(pinVersionId: 'p', versionNo: 2, lat: pinLat, lng: pinLng) : null,
      policy: const LocationPolicy(radiusM: 100, accuracyLimitM: 25, maxFixAgeS: 30),
      now: _now,
    );

void main() {
  group('arrival state', () {
    ArrivalState state(LocationEvaluation? e, {bool searching = false, bool reviewed = false, bool hasPin = true}) =>
        arrivalState(evaluation: e, hasPin: hasPin, searching: searching, reviewRequested: reviewed);

    final cases = <String, (LocationEvaluation?, ArrivalStep, String)>{
      'not answered yet': (null, ArrivalStep.wait, 'Locating…'),
      'in range': (_evaluate(at: reading(at: _now)), ArrivalStep.start, 'In range'),
      'low accuracy': (_evaluate(at: reading(at: _now, accuracyM: 38)), ArrivalStep.wait, 'Low accuracy'),
      'stale': (
        _evaluate(at: reading(at: _now.subtract(const Duration(minutes: 2)))),
        ArrivalStep.retry,
        'Stale reading'
      ),
      'out of range': (_evaluate(at: reading(at: _now, lat: farLat)), ArrivalStep.retry, 'Out of range'),
      'no fix': (_evaluate(), ArrivalStep.retry, 'No GPS'),
      'denied': (_evaluate(access: LocationAccess.denied), ArrivalStep.openSettings, 'Location off'),
      'approximate': (_evaluate(access: LocationAccess.preciseOff), ArrivalStep.openSettings, 'Approximate only'),
      'simulated': (_evaluate(at: reading(at: _now, mock: true)), ArrivalStep.unavailable, 'Location anomaly'),
    };
    for (final MapEntry(:key, value: (evaluation, step, pill)) in cases.entries) {
      test(key, () {
        final result = state(evaluation);
        expect((result.step, result.pill.label), (step, pill));
      });
    }

    test('poor accuracy and out of range explain their own numbers', () {
      expect(state(cases['low accuracy']!.$1).alert.message, contains('±38 m. The limit is ±25 m.'));
      expect(state(cases['out of range']!.$1).alert.message,
          'You are 130 m from the confirmed pin. The site radius is 100 m.');
      expect(state(cases['stale']!.$1).alert.message, 'The last reading is 2 min old.');
    });

    test('a review request opens the arrival, but never for a simulated location', () {
      expect(state(cases['out of range']!.$1, reviewed: true).step, ArrivalStep.start);
      expect(state(cases['out of range']!.$1, reviewed: true).pill.tone, Tone.yellow);
      expect(state(cases['no fix']!.$1, reviewed: true).step, ArrivalStep.start);
      expect(state(cases['simulated']!.$1, reviewed: true).step, ArrivalStep.unavailable);
    });

    test('a missing first fix is a search until the timeout; without a pin nothing can be judged', () {
      expect(state(_evaluate(), searching: true).pill.label, 'Locating…');
      expect(state(cases['in range']!.$1, hasPin: false).step, ArrivalStep.unavailable);
    });
  });

  test('GPS pill shows accuracy, staleness and absence', () {
    expect(gpsPill(null).label, 'No GPS');
    expect(gpsPill(_evaluate(at: reading(at: _now, accuracyM: 5.2))).label, 'GPS ±6 m');
    expect(gpsPill(_evaluate(at: reading(at: _now, accuracyM: 38))).tone, Tone.yellow);
    expect(gpsPill(_evaluate(at: reading(at: _now.subtract(const Duration(minutes: 1))))).label, 'GPS stale');
  });

  test('an unknown accuracy is named as unknown, never as a number', () {
    final evaluation = evaluateLocation(
      location: LocationSnapshot(access: LocationAccess.granted, reading: reading(accuracyM: null)),
      pin: SitePin.fromJson({'pinVersionId': 'p', 'versionNo': 1, 'lat': pinLat, 'lng': pinLng}),
      policy: const LocationPolicy(radiusM: 100, accuracyLimitM: 25, maxFixAgeS: 30),
      now: DateTime.now(),
    );
    expect(gpsPill(evaluation).label, 'GPS accuracy unknown');
    expect(locationAlert(evaluation).title, 'GPS accuracy is not known');
    final arrival =
        arrivalState(evaluation: evaluation, hasPin: true, searching: false, reviewRequested: false);
    expect((arrival.pill.label, arrival.step), ('Accuracy unknown', ArrivalStep.wait));
    final photo = assessCapture(
      {'fix': reading(accuracyM: null).toWire(DateTime.now()), 'distanceMDevice': 10},
      policy: const LocationPolicy(radiusM: 100, accuracyLimitM: 25, maxFixAgeS: 30),
      clockDriftToleranceS: 60,
    );
    expect(photo.pill!.label, 'Accuracy unknown');
  });

  group('capture assessment', () {
    const policy = LocationPolicy(radiusM: 50, accuracyLimitM: 20, maxFixAgeS: 30);
    CaptureAssessment assess({
      double? accuracy = 6,
      double? distance = 14,
      double age = 1,
      bool mock = false,
      num? drift,
      LocationPolicy? limits = policy,
    }) =>
        assessCapture(
          {
            'fix': accuracy == null ? null : {'accuracyM': accuracy, 'fixAgeS': age, 'mock': mock},
            'distanceMDevice': ?distance,
            'clockDriftS': ?drift,
          },
          policy: limits,
          clockDriftToleranceS: 120,
        );

    test('a good capture has no findings and names the configured radius', () {
      final result = assess(drift: 100);
      expect((result.pill!.label, result.pill!.tone), ('Inside 50 m', Tone.green));
      expect(result.alerts, isEmpty);
    });

    test('a missing fix is stated, never filled in', () {
      final result = assess(accuracy: null, distance: null);
      expect(result.pill!.label, 'No GPS fix');
      expect(result.alerts.single.message, contains('No location was available'));
    });

    test('every finding is explained', () {
      final result = assess(accuracy: 38, distance: 112, age: 130);
      expect(result.pill!.label, 'Stale reading');
      expect(result.alerts.map((a) => a.title),
          ['Reading was out of date', 'GPS accuracy was low', 'Outside the site radius']);
      expect(result.alerts.last.message, startsWith('This photo was taken 112 m from the site pin.'));
      expect(assess(mock: true).pill!.label, 'Location anomaly');
    });

    test('a wrong clock is flagged only beyond the tolerance of the package', () {
      final result = assess(drift: -185);
      expect(result.pill!.label, 'Check time');
      expect(result.alerts.single.message, contains('by 3 min'));
    });

    test('without limits nothing is called inside', () {
      expect(assess(limits: null).pill, isNull);
    });
  });

  group('titles', () {
    PackageTask task(String stage, {String type = 'selfie'}) =>
        PackageTask.fromJson(taskJson('X', label: 'Site overview', stage: stage, evidenceType: type));

    test('follow type and stage of the task', () {
      expect((cameraTitle(task('arrival')), reviewTitle(task('arrival'))), ('Start selfie', 'Start evidence'));
      expect((cameraTitle(task('installation')), reviewTitle(task('installation'))),
          ('Mid-stage selfie', 'Mid-stage evidence'));
      expect((cameraTitle(task('completion')), reviewTitle(task('completion'))),
          ('Completion selfie', 'Completion evidence'));
      expect((cameraTitle(task('arrival', type: 'photo')), reviewTitle(task('arrival', type: 'photo'))),
          ('Site overview', 'Review photo'));
    });

    test('several installers each see their own position', () {
      final mine = {...taskJson('ARR-01', label: 'Selfie', evidenceType: 'selfie'), 'subjectMemberId': 'member-1'};
      final other = {
        ...taskJson('ARR-01', label: 'Selfie', evidenceType: 'selfie', isMine: false),
        'taskId': 'other',
        'subjectMemberId': 'member-2',
      };
      final both = _view([mine, other]);
      expect(installerPosition(both.package, both.tasks.first.task), 'Installer 1 of 2: Leo Chen');
      final alone = _view([mine]);
      expect(installerPosition(alone.package, alone.tasks.first.task), isNull);
    });
  });

  group('camera access', () {
    CaptureNotice? notice(Map<String, Object?> task, {List<Map<String, Object?>> others = const []}) {
      final view = _view([task, ...others]);
      final own = view.task(task['taskId']! as String)!;
      return captureNotice(view, own, own.nextEmptySlot ?? own.slots.firstOrNull);
    }

    test('an open task has no notice', () {
      expect(notice(taskJson('ARR-02', label: 'Property photo')), isNull);
    });

    test('check-in comes first', () {
      final arrival = defaultTasks().first;
      final result = notice(taskJson('ARR-02', label: 'P', displayOrder: 30, dependsOn: ['CHK-01']), others: [arrival]);
      expect(result!.action, NoticeAction.checkIn);
    });

    test('a locked stage names its prerequisite', () {
      final result = notice(
        taskJson('MID-01', label: 'Mid', stage: 'installation', displayOrder: 60, dependsOn: ['ARR-01']),
        others: [taskJson('ARR-01', label: 'Start selfie')],
      );
      expect((result!.title, result.message), ('Locked', 'Complete Start selfie first'));
    });

    test('a passed stage is never recreated', () {
      final result = notice(taskJson(
        'MID-01',
        label: 'Mid',
        stage: 'installation',
        evidenceType: 'selfie',
        correctionPolicy: 'escalate_historic',
        timeSensitive: true,
        stageClosedAt: '2026-12-16T22:00:00.000Z',
      ));
      expect(result!.title, 'The mid-installation stage has passed');
      expect(result.message, startsWith('Do not recreate it.'));
      expect(result.action, isNull);
    });

    test('returned, held and foreign tasks stay closed', () {
      expect(notice(taskJson('A', label: 'A', openIssue: issueRefJson()))!.title, 'This task was returned');
      expect(notice(taskJson('A', label: 'A', openIssue: issueRefJson(kind: 'hold')))!.title, 'On hold');
      expect(notice(taskJson('A', label: 'A', isMine: false))!.message, 'Assigned to Ravi Shah.');
    });

    test('a recorded original that counts alone cannot be replaced', () {
      Map<String, Object?> recorded(String policy) =>
          taskJson('A', label: 'A', correctionPolicy: policy, received: 1, slots: [slotJson('A', 1, state: 'received')]);
      expect(notice(recorded('escalate_historic'))!.title, 'Photo already taken');
      expect(notice(recorded('retake_any_time')), isNull);
    });

    test('serial tasks go to the scanner', () {
      expect(notice(taskJson('S', label: 'S', evidenceType: 'serial_scan'))!.action, NoticeAction.openScanner);
    });
  });

  group('guided sequence', () {
    test('continues in the stage, then ends at the checklist', () {
      final selfie = taskJson('ARR-01', label: 'Selfie', evidenceType: 'selfie', slots: [
        slotJson('ARR-01', 1, state: 'received'),
      ]);
      final photo = taskJson('ARR-02', label: 'Photo', displayOrder: 20);
      final later = taskJson('END-01', label: 'End', stage: 'completion', displayOrder: 30);
      final view = _view([selfie, photo, later]);
      expect(nextCaptureAfter(view, view.tasks.first.task),
          Routes.camera(jobId, taskId('ARR-02'), slotId: slotId('ARR-02', 1)));
      final done = _view([selfie, later]);
      expect(nextCaptureAfter(done, done.tasks.first.task), isNull);
      expect(nextCaptureLocation(done), contains(taskId('END-01')));
    });

    test('the mid-stage selfie hands over to any open task, scans use the scanner', () {
      final mid = taskJson('MID-01', label: 'Mid', stage: 'installation', evidenceType: 'selfie', slots: [
        slotJson('MID-01', 1, state: 'received'),
      ]);
      final serials = taskJson('BAT-03', label: 'B', stage: 'storage', displayOrder: 20, evidenceType: 'serial_scan');
      final view = _view([mid, serials]);
      expect(nextCaptureAfter(view, view.tasks.first.task),
          Routes.scan(jobId, taskId('BAT-03'), slotId: slotId('BAT-03', 1)));
    });

    test('the checklist follows the role', () {
      FieldJob job(List<String> roles) => FieldJob.fromJson({...jobJson(), 'myRoles': roles});
      expect(checklistLocation('j', job(['installer', 'technician'])), '/job/j/checklist');
      expect(checklistLocation('j', job(['technician'])), '/job/j/checklist?view=technician');
      expect(checklistLocation('j', job(['electrician'])), '/job/j/checklist?view=electrician');
      // Technician and electrician: neither focused layout has all the work.
      expect(checklistLocation('j', job(['technician', 'electrician'])), '/job/j/checklist');
      expect(checklistLocation('j', null), '/job/j/checklist');
    });
  });
}
