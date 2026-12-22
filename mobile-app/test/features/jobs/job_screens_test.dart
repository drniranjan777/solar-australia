import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/documents/document_models.dart';
import 'package:solara_field/core/documents/document_providers.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/features/jobs/domain/checklist_rows.dart';
import 'package:solara_field/features/jobs/presentation/checklist/checklist_screen.dart';
import 'package:solara_field/features/jobs/presentation/job/job_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import 'jobs_harness.dart';

/// M04 Job details, M05 Job checklist, M34 Technician and M36 Electrical views.
void main() {
  setUpAll(loadAppFonts);

  group('M04 job details', () {
    testWidgets('shows the installation and opens the next screens', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      for (final text in ['Linden Road solar', '18 Linden Road, Brighton VIC 3186', 'Leo Chen', 'Amelia Hart']) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
      expect(find.text('0.88 kW / 13.8 kWh'), findsOneWidget);
      expect(find.text('Side gate is unlocked.'), findsOneWidget);
      await saveScreenshot(tester, 'M04');

      await tapAndSettle(tester, env, find.byKey(const Key('job.directions')));
      expect(env.externalApps.maps.single.lat, pinLat);
      await tapAndSettle(tester, env, find.byKey(const Key('job.contact')));
      expect(env.pushed, [Routes.contacts(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('the checklist and check-in buttons open their routes', (tester) async {
      for (final (key, route) in [('job.checklist', Routes.checklist(jobId)), ('job.checkIn', Routes.checkIn(jobId))]) {
        final env = jobsEnv();
        await env.pumpScreen(tester, const JobScreen(jobId: jobId));
        await tapAndSettle(tester, env, find.byKey(Key(key)));
        expect(env.pushed.single, startsWith(route));
        await env.dispose(tester);
      }
    });

    testWidgets('a designer goes to the design review, not to a checklist', (tester) async {
      final env = jobsEnv(package: packageJson(job: jobForRoles(['designer'])));
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      expect(find.byKey(const Key('job.checklist')), findsNothing);
      expect(find.byKey(const Key('job.checkIn')), findsNothing);
      await tapAndSettle(tester, env, find.byKey(const Key('job.designReview')));
      expect(env.pushed, [Routes.designReview(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('returned work and the own declaration are offered', (tester) async {
      Map<String, Object?> package() => packageJson(
            tasks: [
              checkedInTask(),
              taskJson('ARR-02', label: 'Property photo', status: 'returned', openIssue: issueRefJson()),
            ],
            signatures: [
              {'requestId': 'r1', 'signerRole': 'installer', 'signerName': 'Leo', 'status': 'requested', 'isMine': true},
            ],
          );
      for (final (key, route) in [
        ('job.next', Routes.correction(jobId, issueRefJson()['issueId']! as String)),
        ('job.sign', Routes.declaration(jobId, 'r1')),
      ]) {
        final env = jobsEnv(package: package());
        await env.pumpScreen(tester, const JobScreen(jobId: jobId));
        await tapAndSettle(tester, env, find.byKey(Key(key)));
        expect(env.pushed, [route]);
        await env.dispose(tester);
      }
    });

    testWidgets('without a confirmed pin directions show the address, never a guess', (tester) async {
      final env = jobsEnv(package: packageJson(job: jobJson(withPin: false)));
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      await tapAndSettle(tester, env, find.byKey(const Key('job.directions')));
      expect(env.externalApps.maps, isEmpty);
      expect(find.textContaining("hasn't confirmed a site pin"), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('offline: the saved copy with its age, or the reason it is missing', (tester) async {
      final env = jobsEnv(online: false);
      await env.seedPackage();
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      expect(find.text('Linden Road solar'), findsOneWidget);
      expect(find.text('Offline'), findsOneWidget);
      await env.dispose(tester);

      final empty = jobsEnv(online: false);
      await empty.pumpScreen(tester, const JobScreen(jobId: jobId));
      expect(find.byKey(const Key('job.notSaved')), findsOneWidget);
      goOnline(empty);
      await empty.settle(tester);
      final retry = find.text('Retry');
      if (retry.evaluate().isNotEmpty) await tapAndSettle(tester, empty, retry);
      expect(find.text('Linden Road solar'), findsOneWidget);
      await empty.dispose(tester);
    });

    testWidgets('an unassigned job and a server error are stated', (tester) async {
      final env = jobsEnv();
      env.server!.packages.clear();
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      expect(find.byKey(const Key('job.removed')), findsOneWidget);
      await env.dispose(tester);

      final broken = jobsEnv();
      broken.server!.override = (r) => r.path.endsWith('/package') ? FakeResponse.error(500, 'INTERNAL') : null;
      await broken.pumpScreen(tester, const JobScreen(jobId: jobId));
      expect(find.text("Couldn't load this job."), findsOneWidget);
      broken.server!.override = null;
      await tapAndSettle(tester, broken, find.text('Retry'));
      expect(find.text('Linden Road solar'), findsOneWidget);
      await broken.dispose(tester);
    });

    testWidgets('an approved job is locked and offers no check-in', (tester) async {
      final env = jobsEnv(package: packageJson(job: jobJson(status: 'approved', readOnly: true)));
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      expect(find.byKey(const Key('job.locked')), findsOneWidget);
      expect(find.byKey(const Key('job.checkIn')), findsNothing);
      for (final key in ['job.directions', 'job.contact', 'job.checklist']) {
        expect(find.byKey(Key(key)), findsNothing, reason: key);
      }
      expect(find.textContaining('Amelia'), findsNothing, reason: 'no customer details');
      expect(find.text('Side gate is unlocked.'), findsNothing);
      expect(find.text('17 Dec 2026'), findsOneWidget);
      expect(find.byKey(const Key('job.lockedChecklist')), findsOneWidget);
      expect(find.textContaining('first'), findsNothing, reason: 'nothing can be unlocked on a closed job');
      expect(find.text('Battery serials'), findsOneWidget);
      await tapAndSettle(tester, env, find.text('Battery serials'));
      expect(env.pushed, isEmpty, reason: 'the counts are read only');
      await saveScreenshot(tester, 'M43_locked');
      await env.dispose(tester);
    });

    testWidgets('a cancelled job says so', (tester) async {
      final env = jobsEnv(package: packageJson(job: jobJson(status: 'cancelled', readOnly: true)));
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      expect(find.byKey(const Key('job.cancelled')), findsOneWidget);
      expect(find.byKey(const Key('job.contact')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('the newest site photo of this device is the cover', (tester) async {
      final env = jobsEnv(package: packageJson(tasks: [checkedInTask(), ...defaultTasks().skip(1)]));
      await env.pumpScreen(tester, const JobScreen(jobId: jobId));
      final semantics = tester.ensureSemantics();
      await keepPhoto(tester, env, 'ARR-02');
      expect(find.bySemanticsLabel(RegExp('Property photo')), findsWidgets);
      semantics.dispose();
      await env.dispose(tester);
    });
  });

  group('M05 checklist', () {
    Map<String, Object?> package() => packageJson(
          tasks: [
            checkedInTask(),
            taskJson('ARR-01', label: 'Start selfie', displayOrder: 20, evidenceType: 'selfie', received: 1),
            taskJson('ARR-02', label: 'Property photo', displayOrder: 30),
            taskJson(
              'BAT-03',
              label: 'Battery serials',
              displayOrder: 40,
              evidenceType: 'serial_scan',
              equipmentLineId: lineId('battery'),
              received: 4,
              status: 'returned',
              openIssue: issueRefJson(),
              slots: [for (var i = 1; i <= 5; i++) slotJson('BAT-03', i, equipmentLineId: lineId('battery'))],
            ),
            taskJson(
              'MTR-01',
              label: 'Meter',
              displayOrder: 50,
              applicability: 'not_required',
              notRequiredReason: 'Meter shares the switchboard enclosure',
            ),
          ],
          myIssues: [
            {
              ...issueRefJson(),
              'taskId': taskId('BAT-03'),
              'instructions': 'Module 5 is out of focus. Scan it again.',
              'dueAt': null,
            },
          ],
        );
    const screen = ChecklistScreen(jobId: jobId, kind: ChecklistKind.installer);

    testWidgets('lists groups with their state in words', (tester) async {
      final env = jobsEnv(package: package());
      await env.pumpScreen(tester, screen);
      expect(find.byKey(const Key('checklist.summary')), findsOneWidget);
      expect(find.text('1 alert'), findsOneWidget);
      expect(find.text('4 / 5'), findsOneWidget);
      expect(find.textContaining('Meter shares the switchboard enclosure'), findsOneWidget);
      expect(find.text('0 / 0'), findsNothing);
      await saveScreenshot(tester, 'M05');
      final semantics = tester.ensureSemantics();
      await tester.pump();
      expect(find.bySemanticsLabel(RegExp('Battery serials[^]*4 / 5')), findsWidgets);
      expect(find.bySemanticsLabel(RegExp('Meter[^]*Not required')), findsWidgets);
      semantics.dispose();
      await env.dispose(tester);
    });

    testWidgets('returned work leads to the correction request', (tester) async {
      final request = Routes.correction(jobId, issueRefJson()['issueId']! as String);
      for (final target in [find.text('Battery serials'), find.text('Resolve battery serials')]) {
        final env = jobsEnv(package: package());
        await env.pumpScreen(tester, screen);
        await tapAndSettle(tester, env, target);
        expect(env.pushed, [request]);
        await env.dispose(tester);
      }
    });

    testWidgets('returned work of someone else shows what the office asked for', (tester) async {
      final issue = {...issueRefJson(), 'taskId': taskId('ARR-02'), 'instructions': 'The roof is cut off.', 'dueAt': null};
      final env = jobsEnv(
        package: packageJson(
          tasks: [
            checkedInTask(),
            taskJson('ARR-02', label: 'Property photo', isMine: false, status: 'returned', openIssue: issueRefJson()),
          ],
          myIssues: [issue],
        ),
      );
      await env.pumpScreen(tester, screen);
      await tapAndSettle(tester, env, find.text('Property photo'));
      expect(env.pushed, isEmpty);
      expect(find.text('The roof is cut off.'), findsOneWidget);
      expect(find.byKey(const Key('task.forward')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('a passed stage offers the compliance review', (tester) async {
      final env = jobsEnv(
        package: packageJson(tasks: [
          checkedInTask(),
          taskJson('PRE-01', label: 'Site before', timeSensitive: true, stageClosedAt: '2026-12-15T00:00:00Z'),
        ]),
      );
      await env.pumpScreen(tester, screen);
      await tapAndSettle(tester, env, find.text('Site before'));
      await tapAndSettle(tester, env, find.byKey(const Key('task.forward')));
      expect(env.pushed, [Routes.complianceReview(jobId, taskId: taskId('PRE-01'), reason: 'stage_missed')]);
      await env.dispose(tester);
    });

    testWidgets('signatures and the hand-off check are one tap away', (tester) async {
      for (final (key, route) in [
        ('checklist.signatures', Routes.signatures(jobId)),
        ('checklist.leave', Routes.beforeYouLeave(jobId)),
      ]) {
        final env = jobsEnv(package: package());
        await env.pumpScreen(tester, screen);
        await tapAndSettle(tester, env, find.byKey(Key(key)));
        expect(env.pushed, [route]);
        await env.dispose(tester);
      }
    });

    testWidgets('everything recorded: the next step is the hand-off, then its receipt', (tester) async {
      for (final (status, route) in [
        ('in_progress', Routes.beforeYouLeave(jobId)),
        ('field_submitted', Routes.submissionReceipt(jobId, 'latest')),
      ]) {
        final env = jobsEnv(package: packageJson(job: jobJson(status: status), tasks: [checkedInTask()]));
        await env.pumpScreen(tester, screen);
        await tapAndSettle(tester, env, find.byKey(const Key('checklist.next')));
        expect(env.pushed, [route], reason: status);
        await env.dispose(tester);
      }
    });

    testWidgets('rows open the screen of their capture type', (tester) async {
      final env = jobsEnv(package: package());
      await env.pumpScreen(tester, screen);
      await tapAndSettle(tester, env, find.text('Property photo'));
      expect(env.pushed, [Routes.camera(jobId, taskId('ARR-02'), slotId: slotId('ARR-02', 1))]);
      await env.dispose(tester);
    });

    testWidgets('before the check-in photos stay locked and the next step is the check-in', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, screen);
      await tapAndSettle(tester, env, find.text('Property photo'));
      expect(env.pushed, isEmpty);
      expect(find.byKey(const Key('task.reason')), findsOneWidget);
      await tester.tapAt(const Offset(180, 20));
      await env.settle(tester, pumps: 25);
      await tapAndSettle(tester, env, find.byKey(const Key('checklist.next')));
      expect(env.pushed, [Routes.checkIn(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('a photo kept offline counts as waiting, not as complete', (tester) async {
      final env = jobsEnv(online: false, package: package());
      await env.seedPackage(package: package());
      await env.pumpScreen(tester, screen);
      await keepPhoto(tester, env, 'ARR-02');
      expect(find.textContaining('waiting to upload'), findsOneWidget);
      expect(find.text('Offline'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('no tasks of my own is said', (tester) async {
      final env = jobsEnv(package: packageJson(tasks: [taskJson('ARR-02', label: 'Property photo', isMine: false)]));
      await env.pumpScreen(tester, screen);
      expect(find.byKey(const Key('checklist.noneMine')), findsOneWidget);
      await env.dispose(tester);
    });
  });

  group('M34 technician tasks', () {
    Map<String, Object?> package({required int scanned}) => packageJson(
          job: jobForRoles(['technician']),
          tasks: [
            checkedInTask(),
            taskJson(
              'PV-04',
              label: 'Panel serials',
              evidenceType: 'serial_scan',
              timeSensitive: true,
              equipmentLineId: lineId('panel'),
              received: scanned,
              slots: [
                for (var i = 1; i <= 2; i++)
                  slotJson('PV-04', i, equipmentLineId: lineId('panel'), state: i <= scanned ? 'received' : 'missing'),
              ],
            ),
          ],
        );
    const screen = ChecklistScreen(jobId: jobId, kind: ChecklistKind.technician);

    testWidgets('names what remains and scans the next unit', (tester) async {
      final env = jobsEnv(package: package(scanned: 1));
      await env.pumpScreen(tester, screen);
      expect(find.text('One panel remains'), findsOneWidget);
      expect(find.text('1 / 2'), findsOneWidget);
      await saveScreenshot(tester, 'M34');
      await tapAndSettle(tester, env, find.text('Scan panel 02'));
      expect(env.pushed, [Routes.scan(jobId, taskId('PV-04'), slotId: slotId('PV-04', 2))]);
      await env.dispose(tester);
    });

    testWidgets('a row opens the serial list of its equipment', (tester) async {
      final env = jobsEnv(package: package(scanned: 1));
      await env.pumpScreen(tester, screen);
      await tapAndSettle(tester, env, find.byKey(Key('equipment.${taskId('PV-04')}.${lineId('panel')}')));
      expect(env.pushed, [Routes.equipment(jobId, lineId('panel'))]);
      await env.dispose(tester);
    });

    testWidgets('two lines of the same panel model are listed apart', (tester) async {
      Map<String, Object?> panel(String id, int lineNo) =>
          {...equipmentJson('panel'), 'equipmentLineId': lineId(id), 'lineNo': lineNo};
      final env = jobsEnv(
        package: packageJson(
          job: jobForRoles(['technician']),
          equipment: [panel('panel-a', 1), panel('panel-b', 2)],
          tasks: [
            checkedInTask(),
            taskJson('PV-04', label: 'Panel serials', displayOrder: 20, evidenceType: 'serial_scan', slots: [
              slotJson('PV-04', 1, equipmentLineId: lineId('panel-a')),
              slotJson('PV-04', 2, equipmentLineId: lineId('panel-b')),
            ]),
          ],
        ),
      );
      await env.pumpScreen(tester, screen);
      expect(tester.takeException(), isNull);
      await tapAndSettle(tester, env, find.text('Panel serials • Tiger Neo 440 • Line 2'));
      expect(env.pushed, [Routes.equipment(jobId, lineId('panel-b'))]);
      await env.dispose(tester);
    });

    testWidgets('returned work is the next step when nothing is left to scan', (tester) async {
      final env = jobsEnv(
        package: packageJson(
          job: {...jobJson(status: 'correction'), 'myRoles': ['technician']},
          tasks: [
            checkedInTask(),
            taskJson(
              'PV-04',
              label: 'Panel serials',
              evidenceType: 'serial_scan',
              status: 'returned',
              equipmentLineId: lineId('panel'),
              openIssue: {'issueId': 'issue-1', 'reference': 'AUD-79', 'kind': 'correction', 'status': 'open'},
              slots: [slotJson('PV-04', 1, equipmentLineId: lineId('panel'))],
            ),
          ],
          myIssues: [
            {
              'issueId': 'issue-1',
              'reference': 'AUD-79',
              'kind': 'correction',
              'taskId': taskId('PV-04'),
              'slotIds': [slotId('PV-04', 1)],
              'reasonCode': 'unreadable_label',
              'instructions': 'Scan it again.',
              'dueAt': null,
              'status': 'open',
            },
          ],
        ),
      );
      await env.pumpScreen(tester, screen);
      expect(find.text('Return to job'), findsNothing);
      await tapAndSettle(tester, env, find.byKey(const Key('checklist.next')));
      expect(env.pushed, [Routes.correction(jobId, 'issue-1')]);
      await env.dispose(tester);
    });

    testWidgets('complete, and nothing assigned', (tester) async {
      final env = jobsEnv(package: package(scanned: 2));
      await env.pumpScreen(tester, screen);
      expect(find.byKey(const Key('technician.complete')), findsOneWidget);
      await env.dispose(tester);

      final none = jobsEnv(package: packageJson(job: jobForRoles(['technician']), tasks: [checkedInTask()]));
      await none.pumpScreen(tester, screen);
      expect(find.byKey(const Key('technician.none')), findsOneWidget);
      await none.dispose(tester);
    });
  });

  group('M36 electrical checks', () {
    final package = packageJson(
      job: jobForRoles(['electrician']),
      tasks: [
        checkedInTask(),
        taskJson('ELE-01', label: 'Switchboard photo', stage: 'electrical', displayOrder: 20),
        taskJson('DOC-01', label: 'Certificate of electrical safety', evidenceType: 'document', displayOrder: 90),
      ],
    );
    const screen = ChecklistScreen(jobId: jobId, kind: ChecklistKind.electrician);

    testWidgets('lists the records and never offers to issue a certificate', (tester) async {
      final env = jobsEnv(package: package);
      await env.pumpScreen(tester, screen);
      expect(find.text('Switchboard photo'), findsOneWidget);
      expect(find.textContaining('This app cannot authorise connection or issue a certificate.'), findsOneWidget);
      expect(find.byKey(const Key('electrical.upload')), findsNothing, reason: 'no permission to upload');
      await saveScreenshot(tester, 'M36');
      await tapAndSettle(tester, env, find.byKey(const Key('checklist.next')));
      expect(env.pushed, [Routes.camera(jobId, taskId('ELE-01'), slotId: slotId('ELE-01', 1))]);
      await env.dispose(tester);
    });

    TestEnv uploader(Map<String, Object?> package) {
      final env = jobsEnv(package: package);
      env.me = {
        ...meJson(),
        'permissions': [
          {'code': 'documents.upload', 'scope': 'assigned'},
        ],
      };
      env.server!.me = env.me;
      return env;
    }

    testWidgets('the certificate is uploaded and the declaration signed from here', (tester) async {
      final signed = {
        ...package,
        'signatures': [
          {'requestId': 'r3', 'signerRole': 'electrician', 'signerName': 'Jack', 'status': 'requested', 'isMine': true},
        ],
      };
      for (final (key, route) in [
        ('electrical.upload', Routes.uploadDocument(jobId, taskId('DOC-01'))),
        ('electrical.DOC-01', Routes.uploadDocument(jobId, taskId('DOC-01'))),
        ('electrical.declaration', Routes.declaration(jobId, 'r3')),
      ]) {
        final env = uploader(signed);
        await env.pumpScreen(tester, screen);
        if (key == 'electrical.upload') await saveScreenshot(tester, 'M36');
        await tapAndSettle(tester, env, find.byKey(Key(key)));
        expect(env.pushed, [route], reason: key);
        await env.dispose(tester);
      }
    });

    testWidgets('a returned certificate asks for a new version, one in review for nothing', (tester) async {
      Map<String, Object?> certificate(String status) => packageJson(
            job: jobForRoles(['electrician']),
            tasks: [
              checkedInTask(),
              taskJson('DOC-01', label: 'Certificate', evidenceType: 'document', status: status),
            ],
          );
      final returned = uploader(certificate('returned'));
      await returned.pumpScreen(tester, screen);
      expect(find.text('Upload new version'), findsOneWidget);
      await returned.dispose(tester);

      final review = uploader(certificate('submitted'));
      await review.pumpScreen(tester, screen);
      expect(find.text('In review'), findsOneWidget);
      expect(find.byKey(const Key('electrical.upload')), findsNothing);
      await review.dispose(tester);
    });

    testWidgets('the certificate on record: file, version, state and the file itself', (tester) async {
      Map<String, Object?> certificate(String status) => packageJson(
            job: jobForRoles(['electrician']),
            tasks: [checkedInTask(), taskJson('DOC-01', label: 'Certificate', evidenceType: 'document', status: status)],
          );
      Future<TestEnv> open(String status, Map<String, Object?> document) async {
        final env = uploader(certificate(status));
        env.server!.jobDocuments.add(jobDocumentJson({'versionLabel': 'v2', ...document}));
        await env.pumpScreen(tester, screen);
        return env;
      }

      final accepted = await open('accepted', {'displayState': 'reviewed'});
      expect(find.text('Certificate reviewed'), findsOneWidget);
      expect(find.text('The office accepted COES-1048.pdf (v2).'), findsOneWidget);
      await tapAndSettle(tester, accepted, find.byKey(const Key('electrical.DOC-01')));
      for (final text in ['COES-1048.pdf', 'v2', 'Jack Smith', 'Reviewed']) {
        expect(find.text(text), findsWidgets, reason: text);
      }
      await saveScreenshot(tester, 'M36-document');
      await tapAndSettle(tester, accepted, find.byKey(const Key('document.open')));
      await accepted.settle(tester, pumps: 30);
      expect(accepted.pdf.openCount, 1);
      await accepted.dispose(tester);

      final returned = await open('returned', {'displayState': 'returned', 'returnReason': 'The address is wrong.'});
      expect(find.text('Certificate returned'), findsOneWidget);
      expect(find.text('The address is wrong. Upload a corrected file.'), findsOneWidget);
      await tapAndSettle(tester, returned, find.byKey(const Key('electrical.upload')));
      expect(returned.pushed, [Routes.uploadDocument(jobId, taskId('DOC-01'))]);
      await returned.dispose(tester);

      // Uploaded from another device; this one still has the older job.
      final elsewhere = await open('not_started', {'displayState': 'pending'});
      expect(find.text('In review'), findsOneWidget);
      expect(find.byKey(const Key('electrical.upload')), findsNothing);
      await elsewhere.dispose(tester);

      final blocked = await open('submitted', {'displayState': 'blocked', 'scanStatus': 'infected'});
      expect(find.text('File rejected'), findsWidgets);
      expect(find.byKey(const Key('electrical.upload')), findsOneWidget);
      await tapAndSettle(tester, blocked, find.byKey(const Key('electrical.DOC-01')));
      expect(find.byKey(const Key('document.status')), findsOneWidget);
      expect(find.byKey(const Key('document.open')), findsNothing);
      await blocked.dispose(tester);
    });

    testWidgets('a corrected certificate waiting to upload is not asked for again', (tester) async {
      final env = uploader(packageJson(
        job: jobForRoles(['electrician']),
        tasks: [checkedInTask(), taskJson('DOC-01', label: 'Certificate', evidenceType: 'document', status: 'returned')],
      ));
      env.server!.jobDocuments.add(jobDocumentJson({'displayState': 'returned', 'returnReason': 'The address is wrong'}));
      await env.pumpScreen(tester, screen);
      final service = env.container(tester).read(documentServiceProvider);
      Future<String> send(String name) async {
        env.documentPicker.next = FakePickedDocument(name, Uint8List.fromList([...testPdf, ...name.codeUnits]));
        final chosen =
            await env.resolve(tester, service.choose(jobId: jobId, jobNumber: 'SL-1048', taskId: taskId('DOC-01')));
        await env.resolve(tester, service.send(chosen!.id, group: DocumentGroup.coes, certificateReference: 'DEMO-1'));
        return chosen.id;
      }

      final first = await send('v1.pdf');
      await env.resolve(tester, env.container(tester).read(syncQueueProvider).markSynced(first));
      await env.settle(tester);
      expect(find.text('Certificate returned'), findsOneWidget);
      expect(find.byKey(const Key('electrical.upload')), findsOneWidget);

      env.clock = () => DateTime.utc(2026, 12, 18);
      goOffline(env);
      final second = await send('v2.pdf');
      await env.settle(tester);
      expect(find.text('Certificate returned'), findsNothing);
      expect(find.byKey(const Key('electrical.upload')), findsNothing);
      expect(find.text('Queued'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('electrical.DOC-01')));
      expect(env.pushed, [Routes.submissionReceipt(jobId, second)]);
      await env.dispose(tester);
    });

    testWidgets('the certificate sheet fits a small phone with large text', (tester) async {
      final env = uploader(packageJson(
        job: jobForRoles(['electrician']),
        tasks: [checkedInTask(), taskJson('DOC-01', label: 'Certificate', evidenceType: 'document', status: 'returned')],
      ));
      env.server!.jobDocuments.add(jobDocumentJson({'displayState': 'returned', 'returnReason': 'The address is wrong'}));
      await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
      await tester.ensureVisible(find.byKey(const Key('electrical.DOC-01')));
      await tapAndSettle(tester, env, find.byKey(const Key('electrical.DOC-01')));
      expect(find.byKey(const Key('document.reason')), findsOneWidget);
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });

    testWidgets('nothing assigned', (tester) async {
      final env = jobsEnv(package: packageJson(job: jobForRoles(['electrician']), tasks: [checkedInTask()]));
      await env.pumpScreen(tester, screen);
      expect(find.byKey(const Key('electrical.none')), findsOneWidget);
      await env.dispose(tester);
    });
  });

  for (final (name, screen) in <(String, Widget)>[
    ('M04', const JobScreen(jobId: jobId)),
    for (final kind in ChecklistKind.values) ('Checklist ${kind.name}', ChecklistScreen(jobId: jobId, kind: kind)),
  ]) {
    testWidgets('$name fits a small phone at 200% text', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  }
}
