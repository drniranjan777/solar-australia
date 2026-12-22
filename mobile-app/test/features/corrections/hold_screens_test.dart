import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/database/app_database.dart' show LocalReport;
import 'package:solara_field/core/issues/issue_providers.dart';
import 'package:solara_field/core/issues/report_service.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/features/corrections/presentation/hold/compliance_review_screen.dart';
import 'package:solara_field/features/corrections/presentation/hold/evidence_on_hold_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../jobs/jobs_harness.dart';
import 'corrections_harness.dart';

/// M30 and M48.
void main() {
  const submit = Key('review.submit');
  const details = Key('issue.details');
  const text = 'No synced original appears in the queue.';

  setUpAll(loadAppFonts);

  /// ARR-01 still missing after its stage closed.
  Map<String, Object?> missedStage() => packageJson(tasks: [
        for (final task in defaultTasks())
          task['code'] == 'ARR-01' ? {...task, 'stageClosedAt': returnedBefore} : task,
      ]);

  Future<List<LocalReport>> reports(WidgetTester tester, TestEnv env) =>
      env.resolve(tester, env.db.select(env.db.localReports).get());

  group('M30', () {
    final screen = ComplianceReviewScreen(jobId: jobId, taskId: taskId('ARR-01'));

    testWidgets('sends a hold with its reason, details and what the search found', (tester) async {
      final env = await correctionsEnv(package: missedStage());
      await show(tester, env, screen);
      for (final label in const [
        'Do not recreate a past stage',
        'The original installation stage has passed. Do not return to recreate a photo or change a timestamp.',
        'Held task',
        'SL-1048',
        'Start selfie',
        'Review required',
        'Original unavailable',
        'Check saved files',
      ]) {
        expect(find.text(label), findsOneWidget, reason: label);
      }
      await tapAndSettle(tester, env, find.byKey(submit));
      expect(find.textContaining('Describe what happened'), findsOneWidget);
      expect(await reports(tester, env), isEmpty);

      await tester.enterText(find.byKey(details), text);
      await env.settle(tester);
      await saveScreenshot(tester, 'M30');
      await tapAndSettle(tester, env, find.byKey(submit));
      await syncAll(tester, env);
      final report = (await reports(tester, env)).single;
      expect(env.pushed, [Routes.evidenceOnHold(jobId, report.id)]);
      final sent = env.server!.reports[report.id]!;
      expect((sent['reasonCode'], sent['details']), ('original_unavailable', text));
      expect(sent['localSearch'], {'originalFound': false, 'queueCount': 0});
      await env.dispose(tester);
    });

    testWidgets('offline the request is kept and sent later', (tester) async {
      final env = await correctionsEnv(package: missedStage(), online: false);
      await show(tester, env, screen);
      await tester.enterText(find.byKey(details), text);
      await tapAndSettle(tester, env, find.byKey(submit));
      final report = (await reports(tester, env)).single;
      expect(report.acknowledgedAt, isNull);
      expect(env.pushed, [Routes.evidenceOnHold(jobId, report.id)]);
      goOnline(env);
      await syncAll(tester, env);
      expect((await reports(tester, env)).single.acknowledgedAt, isNotNull);
      await env.dispose(tester);
    });

    testWidgets('an open stage is not called passed', (tester) async {
      final env = await correctionsEnv(package: packageJson());
      await show(tester, env, screen);
      expect(find.textContaining('has passed. Do not return'), findsNothing);
      expect(find.textContaining('Capture evidence only while its stage is still underway'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('an original on this device comes first', (tester) async {
      final env = await correctionsEnv(package: packageJson());
      final photo = ComplianceReviewScreen(jobId: jobId, taskId: taskId('ARR-02'));
      await show(tester, env, photo);
      goOffline(env);
      await env.settle(tester);
      await keepPhoto(tester, env, 'ARR-02');
      expect(find.text('Original found on this device'), findsOneWidget);
      expect(find.text('Property photo was captured at 09:05. Sync it instead of requesting a review.'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('review.openSync')));
      expect(env.pushed, [Routes.jobSync(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('a correction that cannot be met is escalated', (tester) async {
      final env = await correctionsEnv(issue: photoIssue());
      final review = ComplianceReviewScreen(jobId: jobId, taskId: taskId('ARR-02'), issueId: 'issue-1');
      await show(tester, env, review);
      expect(find.text('AUD-79'), findsOneWidget);
      await tester.enterText(find.byKey(details), text);
      await tapAndSettle(tester, env, find.byKey(submit));
      await syncAll(tester, env);
      final request = env.adapter.requests.singleWhere((r) => r.path.endsWith('/escalations'));
      expect(request.path, contains('issue-1'));
      expect(request.json['details'], text);

      env.pushed.clear();
      await show(tester, env, review);
      expect(find.byKey(const Key('review.reported')), findsOneWidget, reason: 'never filed twice');
      await tapAndSettle(tester, env, find.byKey(const Key('review.openHold')));
      expect(env.pushed, [Routes.evidenceOnHold(jobId, (await reports(tester, env)).single.id)]);
      await env.dispose(tester);
    });

    testWidgets('without a task the user chooses among missing time-sensitive work', (tester) async {
      final env = await correctionsEnv(package: missedStage());
      await show(tester, env, const ComplianceReviewScreen(jobId: jobId));
      await tester.enterText(find.byKey(details), text);
      await tapAndSettle(tester, env, find.byKey(submit));
      expect(find.text('Choose a task.'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('review.task')));
      expect(find.textContaining('Property photo'), findsNothing);
      await tapAndSettle(tester, env, find.textContaining('Start selfie').last);
      await tapAndSettle(tester, env, find.byKey(submit));
      expect((await reports(tester, env)).single.taskId, taskId('ARR-01'));
      await env.dispose(tester);
    });

    testWidgets('states without a form each lead somewhere', (tester) async {
      final env = await correctionsEnv(package: missedStage());
      Future<void> expectBlock(String key, Map<String, Object?> package, Widget screen, String button, String to) async {
        await env.resolve(tester, env.seedPackage(package: package));
        env.server!.packages[jobId] = package;
        env.pushed.clear();
        await show(tester, env, screen);
        expect(find.byKey(Key('review.$key')), findsOneWidget, reason: key);
        expect(find.byKey(submit), findsNothing, reason: key);
        await tapAndSettle(tester, env, find.byKey(Key('review.$button')));
        expect(env.pushed.single, startsWith(to), reason: key);
      }

      Map<String, Object?> only(Map<String, Object?> change) => packageJson(tasks: [
            for (final t in defaultTasks()) t['code'] == 'ARR-01' ? {...t, ...change} : t,
          ]);
      await tester.pumpWidget(const SizedBox());
      await env.pumpScreen(tester, const SizedBox());
      await expectBlock('onHold', returnedPackage(code: 'ARR-01', kind: 'hold'), screen, 'openHold',
          Routes.evidenceOnHold(jobId, 'issue-1'));
      await expectBlock('notMine', only({'isMine': false}), screen, 'contacts', Routes.contacts(jobId));
      await expectBlock('notNeeded', only({'status': 'accepted'}), screen, 'checklist', '/');
      await expectBlock('unknownTask', packageJson(), const ComplianceReviewScreen(jobId: jobId, taskId: 'gone'),
          'checklist', '/');
      await expectBlock('empty', only({'timeSensitive': false}), const ComplianceReviewScreen(jobId: jobId),
          'checklist', '/');
      final job = Map<String, Object?>.of(packageJson()['job']! as Map<String, Object?>);
      job['permissions'] = {...job['permissions']! as Map<String, Object?>, 'canRaiseIssue': false};
      await expectBlock('noPermission', packageJson(job: job), screen, 'contacts', Routes.contacts(jobId));
      env.server!.issues['issue-1'] = photoIssue({'status': 'resolved', 'canAct': false});
      await expectBlock('closed', packageJson(), const ComplianceReviewScreen(jobId: jobId, issueId: 'issue-1'),
          'openRequest', Routes.correction(jobId, 'issue-1'));
      await env.dispose(tester);
    });

    testWidgets('fits a small phone at 200% text', (tester) async {
      final env = await correctionsEnv(package: missedStage());
      await show(tester, env, screen, size: smallPhone, textScale: 2);
      await scrollThrough(tester, env);
      await env.dispose(tester);
    });
  });

  group('M48', () {
    const hold = EvidenceOnHoldScreen(jobId: jobId, holdId: 'hold-1');

    testWidgets('an assessment, and what the office decided', (tester) async {
      final env = await correctionsEnv(package: packageJson(), issue: holdIssue());
      await show(tester, env, hold);
      for (final label in const [
        'Review requested',
        'The compliance team has received your note. The historical stage remains locked.',
        'HOLD-184',
        'SL-1048',
        'Under assessment',
        'Blocked',
      ]) {
        expect(find.text(label), findsOneWidget, reason: label);
      }
      await saveScreenshot(tester, 'M48');
      await tapAndSettle(tester, env, find.byKey(const Key('hold.jobs')));
      expect(env.pushed, [Routes.jobs]);

      env.server!.issues['hold-1'] = holdIssue({
        'status': 'resolved',
        'resolution': 'records_accepted',
        'resolutionNote': 'Records on file.',
        'submissionBlocked': false,
      });
      await show(tester, env, hold);
      expect(find.text('Assessment complete'), findsOneWidget);
      expect(find.text('Released'), findsOneWidget);
      expect(find.text('Records on file.'), findsOneWidget);
      env.server!.issues['hold-1'] = holdIssue({'status': 'resolved', 'resolution': 'eligibility_unresolved'});
      await show(tester, env, hold);
      expect(find.text('Eligibility unresolved'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a correction opened here leads to M15; an unknown one is gone', (tester) async {
      final env = await correctionsEnv(issue: photoIssue());
      await show(tester, env, const EvidenceOnHoldScreen(jobId: jobId, holdId: 'issue-1'));
      await tapAndSettle(tester, env, find.byKey(const Key('hold.openCorrection')));
      expect(env.pushed, [Routes.correction(jobId, 'issue-1')]);
      await show(tester, env, hold);
      expect(find.byKey(const Key('issue.gone')), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('server trouble can be retried', (tester) async {
      final env = await correctionsEnv(package: packageJson(), issue: holdIssue());
      env.server!.override = (r) => r.path.contains('/issues/') ? FakeResponse.error(500, 'INTERNAL') : null;
      await show(tester, env, hold);
      expect(find.text("Couldn't load this request."), findsOneWidget);
      env.server!.override = null;
      await tapAndSettle(tester, env, find.text('Retry'));
      expect(find.text('Review requested'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a waiting request says so and becomes received', (tester) async {
      final env = await correctionsEnv(package: missedStage(), online: false);
      await show(tester, env, const SizedBox());
      final id = await raiseHold(tester, env);
      await show(tester, env, EvidenceOnHoldScreen(jobId: jobId, holdId: id));
      expect(find.text('Saved on this device'), findsOneWidget);
      expect(find.text('Assigned when sent'), findsOneWidget);
      expect(find.text('Under assessment'), findsNothing);
      goOnline(env);
      env.server!.issues['hold-1'] = holdIssue({'reference': 'CMP-0001'});
      await syncAll(tester, env);
      expect(find.text('Review requested'), findsOneWidget);
      expect(find.text('CMP-0001'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a refused request can be sent again, or set aside and repeated', (tester) async {
      final env = await correctionsEnv(package: missedStage());
      await show(tester, env, const SizedBox());
      FakeResponse? refuse(RecordedRequest r) => r.path.endsWith('/compliance-holds')
          ? FakeResponse.error(403, 'NOT_ASSIGNED_TASK', message: 'This task is assigned to someone else.')
          : null;
      env.server!.override = refuse;
      final id = await raiseHold(tester, env);
      await syncAll(tester, env);
      await show(tester, env, EvidenceOnHoldScreen(jobId: jobId, holdId: id));
      expect(find.text('The office has not received this request'), findsOneWidget);
      expect(find.textContaining('This task is assigned to someone else.'), findsOneWidget);
      expect(find.textContaining('has received your note'), findsNothing);

      env.server!.override = null;
      await tapAndSettle(tester, env, find.byKey(const Key('hold.resend')));
      await syncAll(tester, env);
      expect(env.server!.reports, contains(id));

      env.server!.override = refuse;
      final second = await raiseHold(tester, env);
      await syncAll(tester, env);
      await show(tester, env, EvidenceOnHoldScreen(jobId: jobId, holdId: second));
      await tapAndSettle(tester, env, find.byKey(const Key('hold.setAside')));
      await tapAndSettle(tester, env, find.text('Set aside').last);
      expect(find.text('Request set aside'), findsWidgets);
      await tapAndSettle(tester, env, find.byKey(const Key('hold.again')));
      expect(env.pushed, [
        Routes.complianceReview(jobId, taskId: taskId('ARR-01'), reason: 'original_unavailable'),
      ]);
      await env.dispose(tester);
    });

    testWidgets('a task already held, and an original that arrived', (tester) async {
      final env = await correctionsEnv(package: missedStage());
      await show(tester, env, const SizedBox());
      FakeResponse Function() answer = () => FakeResponse.error(409, 'HOLD_EXISTS', extra: {
            'details': {'issueId': 'hold-9', 'reference': 'HOLD-9'},
          });
      env.server!.override = (r) => r.path.endsWith('/compliance-holds') ? answer() : null;
      final covered = await raiseHold(tester, env);
      await syncAll(tester, env);
      await show(tester, env, EvidenceOnHoldScreen(jobId: jobId, holdId: covered));
      expect(find.text('Already under assessment'), findsOneWidget);
      expect(find.text('Covered by HOLD-9'), findsOneWidget);
      expect(find.byKey(const Key('hold.contacts')), findsOneWidget);
      expect(find.byKey(const Key('hold.setAside')), findsOneWidget);

      answer = () => FakeResponse.error(409, 'TASK_COMPLETE', extra: {
            'details': {'receivedAt': '2026-12-16T22:01:00.000Z'},
          });
      final late = await raiseHold(tester, env);
      await syncAll(tester, env);
      await show(tester, env, EvidenceOnHoldScreen(jobId: jobId, holdId: late));
      expect(find.text('Original received'), findsOneWidget);
      expect(find.textContaining('09:01 AEDT'), findsOneWidget);
      expect(find.byKey(const Key('hold.checklist')), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a declaration report names no installation stage', (tester) async {
      final env = await correctionsEnv(package: packageJson());
      await show(tester, env, const SizedBox());
      final id = await env.resolve(
        tester,
        env.container(tester).read(reportServiceProvider).reportSignatureIssue(
              jobId: jobId,
              jobNumber: 'SL-1048',
              requestId: 'request-1',
              targetLabel: 'Installer declaration',
              type: SignatureIssueType.declarationIssue,
              reason: 'equipment_details',
              note: 'The inverter model is wrong.',
            ),
      );
      await syncAll(tester, env);
      await show(tester, env, EvidenceOnHoldScreen(jobId: jobId, holdId: id));
      expect(find.text('Your report'), findsOneWidget);
      expect(find.text('REQ-0001'), findsOneWidget);
      expect(find.textContaining('historical stage'), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('fits a small phone at 200% text', (tester) async {
      final env = await correctionsEnv(package: packageJson(), issue: holdIssue());
      await show(tester, env, hold, size: smallPhone, textScale: 2);
      await scrollThrough(tester, env);
      await env.dispose(tester);
    });
  });
}
