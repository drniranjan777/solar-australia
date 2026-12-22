import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/features/corrections/presentation/correction/correction_request_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../jobs/jobs_harness.dart';
import 'corrections_harness.dart';

/// M15 — the correction policy, the stage and the records decide the actions.
void main() {
  const screen = CorrectionRequestScreen(jobId: jobId, issueId: 'issue-1');
  const primary = Key('correction.primary');
  const noOriginal = Key('correction.noOriginal');
  final escalation = Routes.complianceReview(
    jobId,
    taskId: taskId('ARR-02'),
    slotId: slotId('ARR-02', 1),
    issueId: 'issue-1',
  );

  setUpAll(loadAppFonts);

  testWidgets('shows the request; a retake that is allowed opens the camera', (tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    await show(tester, env, screen);
    for (final text in const [
      'Action required',
      'SL-1048',
      'Property photo',
      'Requested by Nina Patel at 09:00 AEDT',
      'The house number is not visible.',
      'Leo Chen',
      'Due today',
      '14:30 AEDT',
      '0 of 1',
      '01',
      'No saved original on this device',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    await tapAndSettle(tester, env, find.byKey(primary));
    expect(env.pushed, [Routes.camera(jobId, taskId('ARR-02'), slotId: slotId('ARR-02', 1))]);
    await env.dispose(tester);
  });

  testWidgets('no original available leads to M30 with the correction', (tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    await show(tester, env, screen);
    await tapAndSettle(tester, env, find.byKey(noOriginal));
    expect(env.pushed, [escalation]);
    await env.dispose(tester);
  });

  testWidgets('an original waiting on the device is found and synced, not taken again', (tester) async {
    final env = await correctionsEnv(package: packageJson());
    await show(tester, env, screen);
    goOffline(env);
    await env.settle(tester);
    await keepSerial(tester, env, 'BAT-03', 5, 'BYD000005');
    env.clock = later;
    env.server!.issues['issue-1'] = serialIssue({'requestedAt': returnedAfter});
    await usePackage(tester, env, returnedPackage(code: 'BAT-03', slotNo: 5, policy: 'serial_correction'));
    env.server!.override = (r) => r.method == 'POST' ? const FakeResponse.offline() : null;
    env.network.online = true;
    await show(tester, env, screen);
    expect(find.text('Original found on device'), findsOneWidget);
    expect(find.text('Module 5 was captured at 09:05. Sync the file and resubmit this task.'), findsOneWidget);
    expect(find.text('Open saved scan'), findsOneWidget);
    await saveScreenshot(tester, 'M15');
    await tapAndSettle(tester, env, find.byKey(primary));
    expect(env.pushed, [Routes.resubmit(jobId, 'issue-1')]);
    await env.dispose(tester);
  });

  for (final (name, package, issue, title) in [
    (
      'a passed stage',
      returnedPackage(policy: 'retake_current_stage', stageClosedAt: returnedBefore),
      photoIssue({'correctionPolicy': 'retake_current_stage'}),
      'This stage has passed',
    ),
    (
      'an original-only task',
      returnedPackage(policy: 'escalate_historic'),
      photoIssue({'correctionPolicy': 'escalate_historic'}),
      'Only the original can be used',
    ),
  ]) {
    testWidgets('$name offers a compliance review and no camera', (tester) async {
      final env = await correctionsEnv(package: package, issue: issue);
      await show(tester, env, screen);
      expect(find.text(title), findsOneWidget);
      expect(find.text('Request a compliance review. Do not recreate earlier evidence.'), findsOneWidget);
      expect(find.textContaining('Capture property'), findsNothing);
      await tapAndSettle(tester, env, find.byKey(primary));
      expect(env.pushed, [escalation]);
      await env.dispose(tester);
    });
  }

  testWidgets('evidence the server refused is never shown as found or received', (tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    await show(tester, env, screen);
    env.server!.override = refuseAssets;
    await keepPhoto(tester, env, 'ARR-02');
    await syncAll(tester, env);
    expect(find.text('The office has not received it'), findsOneWidget);
    expect(find.text('Original found on device'), findsNothing);
    await tapAndSettle(tester, env, find.byKey(primary));
    expect(env.pushed, [Routes.resubmit(jobId, 'issue-1')]);
    await env.dispose(tester);
  });

  testWidgets('resubmitted, resolved and a colleague\'s request are read only', (tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    Future<void> state(Map<String, Object?> overrides) {
      env.server!.issues['issue-1'] = photoIssue({'canAct': false, ...overrides});
      return show(tester, env, screen);
    }

    final latest = {
      'attemptLabel': '02',
      'serverReceivedAt': returnedAfter,
      'decision': 'pending',
      'task': {'label': 'Property photo', 'received': 1, 'required': 1},
    };
    await state({'status': 'resubmitted', 'latestResubmission': latest});
    expect(find.text('Resubmitted'), findsOneWidget);
    expect(find.text('View submission receipt'), findsOneWidget);
    expect(find.byKey(noOriginal), findsNothing);

    await state({'status': 'resolved'});
    expect(find.text('This correction was closed'), findsOneWidget);
    await state({'status': 'resolved', 'resolvedBy': {'name': 'Nina Patel'}, 'resolvedAt': '2026-12-16T22:02:00.000Z'});
    expect(find.text('This correction was closed by Nina Patel at 09:02'), findsOneWidget);
    expect(find.byKey(primary), findsNothing);

    await state({'assignee': {'name': 'Ravi Shah'}});
    expect(find.text('Assigned to Ravi Shah'), findsOneWidget);
    expect(find.byKey(primary), findsNothing);
    await env.dispose(tester);
  });

  testWidgets('offline it opens from the saved job and says so', (tester) async {
    final env = await correctionsEnv(online: false);
    await show(tester, env, screen);
    expect(find.byKey(const Key('issue.fromJob')), findsOneWidget);
    expect(find.text('Property photo'), findsOneWidget);
    expect(find.text('The house number is not visible.'), findsOneWidget);
    expect(find.byKey(primary), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('not found and server trouble', (tester) async {
    final env = await correctionsEnv();
    await show(tester, env, screen);
    expect(find.byKey(const Key('issue.gone')), findsOneWidget);
    await tapAndSettle(tester, env, find.text('Back to jobs'));
    expect(env.pushed, [Routes.jobs]);

    env.server!.issues['issue-1'] = photoIssue();
    env.server!.override = (r) => r.path.contains('/issues/') ? FakeResponse.error(500, 'INTERNAL') : null;
    await show(tester, env, screen);
    expect(find.text("Couldn't load this request."), findsOneWidget);
    env.server!.override = null;
    await tapAndSettle(tester, env, find.text('Retry'));
    expect(find.text('Action required'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('opening it reads its alert, not the others', (tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    env.server!.notifications = [
      {...notificationJson('n-1'), 'entityId': 'issue-1'},
      {...notificationJson('n-2'), 'entityId': 'issue-2'},
    ];
    await show(tester, env, screen);
    await loadAlerts(tester, env);
    await syncAll(tester, env);
    expect(env.server!.readNotifications, ['n-1']);
    await env.dispose(tester);
  });

  testWidgets('the history lists every attempt', (tester) async {
    final env = await correctionsEnv(issue: photoIssue({'canAct': false, 'status': 'resubmitted'}));
    env.server!.override = (r) => r.path.endsWith('/history')
        ? FakeResponse(200, {
            'attempts': [
              {
                'attemptId': 'a-1',
                'attemptNo': 1,
                'kind': 'original',
                'label': '01 / original',
                'status': 'returned',
                'receivedAt': returnedBefore,
                'byName': 'Leo Chen',
                'receivedCount': 0,
                'requiredCount': 1,
              },
            ],
          })
        : null;
    await show(tester, env, screen);
    await tapAndSettle(tester, env, find.byKey(const Key('correction.history')));
    expect(find.text('Attempt 01 / original'), findsOneWidget);
    expect(find.text('0 of 1 received'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('fits a small phone at 200% text', (tester) async {
    final env = await correctionsEnv(issue: photoIssue({'dueAt': returnedBefore}));
    await show(tester, env, screen, size: smallPhone, textScale: 2);
    await scrollThrough(tester, env);
    await env.dispose(tester);
  });
}

Future<void> loadAlerts(WidgetTester tester, TestEnv env) async {
  await env.resolve(tester, env.container(tester).read(notificationRepositoryProvider).refresh());
  await env.settle(tester);
}
