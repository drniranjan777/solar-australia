import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_queue.dart';
import 'package:solara_field/features/handoff/presentation/before_you_leave_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'handoff_harness.dart';

/// M51 — Before you leave.
void main() {
  const screen = BeforeYouLeaveScreen(jobId: jobId);
  const submit = 'leave.submit';
  final submitButton = find.byKey(const Key(submit));

  setUpAll(loadAppFonts);

  testWidgets('everything received: the lead submits and sees the receipt', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    expect(find.text('Linden Road solar'), findsOneWidget);
    expect(find.text('SL-1048 / Installation summary'), findsOneWidget);
    expect(find.text('Field evidence'), findsOneWidget);
    expect(find.text('2 / 2'), findsOneWidget);
    expect(find.text('None'), findsOneWidget);
    expect(find.text('Ready for office checks'), findsOneWidget);
    expect(find.text('Submitting records your departure from the site.'), findsOneWidget);
    await saveScreenshot(tester, 'M51');

    await tapAndSettle(tester, env, submitButton);
    final body = env.adapter.requests.singleWhere((r) => r.path.endsWith('/field-submissions')).json;
    final summary = body['deviceSummary']! as Map;
    expect(summary['queueCount'], 0);
    expect([for (final r in summary['rows'] as List) (r as Map)['key']], ['installation_stages', 'panel_serials']);
    expect(env.pushed, [Routes.submissionReceipt(jobId, 'submission-1')]);
    await env.dispose(tester);
  });

  testWidgets('declarations stay reachable', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    await tapAndSettle(tester, env, find.byKey(const Key('leave.declarations')));
    expect(env.pushed, [Routes.signatures(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('records the office refused are named and confirmed before the work goes out', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    final queue = env.container(tester).read(syncQueueProvider);
    final id = await env.resolve(
      tester,
      queue.enqueue(
        userId: 'user-1',
        companyId: 'company-1',
        draft: const QueueItemDraft(kind: QueueKinds.document, label: 'Handover.pdf', method: 'POST', path: '/x', jobId: jobId),
      ),
    );
    await env.resolve(tester, queue.markHeld(id, code: 'VALIDATION_FAILED', message: 'Refused'));
    await env.settle(tester);
    expect(find.byKey(const Key('leave.refused')), findsOneWidget);
    expect(find.textContaining('You are asked to confirm'), findsOneWidget);

    await tapAndSettle(tester, env, submitButton);
    expect(find.text('Handover.pdf'), findsOneWidget);
    expect(env.server!.submissions, isEmpty);
    await saveScreenshot(tester, 'M51-refused');
    await tapAndSettle(tester, env, find.text('Close'));
    expect(env.server!.submissions, isEmpty, reason: 'closing the question sends nothing');

    await tapAndSettle(tester, env, submitButton);
    await tapAndSettle(tester, env, find.byKey(const Key('leave.confirmSubmit')));
    final body = env.adapter.requests.singleWhere((r) => r.path.endsWith('/field-submissions')).json;
    expect((body['deviceSummary']! as Map)['queueCount'], 1);
    expect(env.pushed, [Routes.submissionReceipt(jobId, 'submission-1')]);
    await env.dispose(tester);
  });

  testWidgets('no review is offered for the missing work of a team mate', (tester) async {
    final env = handoffEnv(tasks: [
      for (final task in handoffTasks(selfie: false, mine: false))
        task['code'] == 'ARR-01' ? {...task, 'timeSensitive': true, 'assigneeName': 'Ravi Shah'} : task,
    ]);
    env.server!.handoff = blockedHandoff(['FIELD_WORK_INCOMPLETE'], {
      'rows': [handoffRowJson('installation_stages', 'Installation stages', captured: 0)],
      'otherIncomplete': [
        {'taskId': taskId('ARR-01'), 'label': 'Start selfie', 'captured': 0, 'required': 1, 'assigneeName': 'Ravi Shah'},
      ],
    });
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('leave.missing')), findsOneWidget);
    expect(find.byKey(const Key('leave.requestReview')), findsNothing);
    expect(find.textContaining('compliance review'), findsNothing);
    await tapAndSettle(tester, env, find.byKey(const Key('leave.contacts')));
    expect(env.pushed, [Routes.contacts(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('own photos still uploading are no reason to ask for a review', (tester) async {
    final env = handoffEnv(tasks: [
      for (final task in handoffTasks(selfie: false, panels: false))
        switch (task['code']) {
          'ARR-01' => {...task, 'timeSensitive': true},
          'PV-04' => {...task, 'isMine': false, 'assigneeName': 'Ravi Shah'},
          _ => task,
        },
    ]);
    env.server!.handoff = blockedHandoff(['FIELD_WORK_INCOMPLETE'], {
      'rows': [
        handoffRowJson('installation_stages', 'Installation stages', captured: 0),
        handoffRowJson('panel_serials', 'Panel serials', captured: 0, required: 2),
      ],
      'otherIncomplete': [
        {'taskId': taskId('PV-04'), 'label': 'Panel serials', 'captured': 0, 'required': 2, 'assigneeName': 'Ravi Shah'},
      ],
    });
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('leave.requestReview')), findsOneWidget, reason: 'the selfie is missing');
    await keepPhoto(tester, env, 'ARR-01');
    await env.settle(tester);
    expect(find.byKey(const Key('leave.missing')), findsOneWidget);
    expect(find.byKey(const Key('leave.requestReview')), findsNothing);
    expect(find.textContaining('Ask the person each item is assigned to.'), findsOneWidget);
    await tapAndSettle(tester, env, find.byKey(const Key('leave.contacts')));
    expect(env.pushed, [Routes.contacts(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('missing items name the group and lead to the checklist or a review', (tester) async {
    final env = handoffEnv(tasks: [
      for (final task in handoffTasks(panels: false)) task['code'] == 'PV-04' ? {...task, 'timeSensitive': true} : task,
    ]);
    env.server!.handoff = blockedHandoff(['FIELD_WORK_INCOMPLETE'], {
      'rows': [handoffRowJson('panel_serials', 'Panel serials', captured: 0, required: 2)],
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('2 items missing'), findsOneWidget);
    expect(find.text('Capture the missing items'), findsOneWidget);
    expect(isEnabled(tester, submit), isFalse);
    await saveScreenshot(tester, 'M51-missing');
    await tapAndSettle(tester, env, find.byKey(const Key('leave.requestReview')));
    expect(env.pushed, [Routes.complianceReview(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('a photo still on this device is waiting, not missing', (tester) async {
    final env = handoffEnv(tasks: handoffTasks(selfie: false));
    env.server!.handoff = blockedHandoff(['FIELD_WORK_INCOMPLETE'], {
      'rows': [
        handoffRowJson('installation_stages', 'Installation stages', captured: 0),
        handoffRowJson('panel_serials', 'Panel serials', captured: 2, required: 2),
      ],
    });
    await env.pumpScreen(tester, screen);
    await keepPhoto(tester, env, 'ARR-01');
    await env.settle(tester);
    expect(find.text('1 waiting to upload'), findsOneWidget);
    expect(find.byKey(const Key('leave.missing')), findsNothing);
    expect(find.text('Wait for uploads to finish'), findsOneWidget);
    expect(isEnabled(tester, submit), isFalse);
    await tapAndSettle(tester, env, find.byKey(const Key('leave.waiting')));
    expect(env.pushed, [Routes.jobSync(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('offline without an earlier answer: counted here, submit says why it is off', (tester) async {
    final env = handoffEnv(online: false);
    await env.seedPackage();
    await env.pumpScreen(tester, screen);
    expect(find.text('Offline'), findsOneWidget);
    expect(find.byKey(const Key('leave.fromDevice')), findsOneWidget);
    expect(find.text('2 / 2'), findsOneWidget);
    expect(find.text('Connect to submit'), findsOneWidget);
    expect(find.text('Ready for office checks'), findsNothing);
    expect(isEnabled(tester, submit), isFalse);
    await saveScreenshot(tester, 'M51-offline');
    await tapAndSettle(tester, env, find.byKey(const Key('leave.offlineHelp')));
    expect(env.pushed, [Routes.offline]);
    await env.dispose(tester);
  });

  testWidgets('a job that is not on this device says so', (tester) async {
    final env = handoffEnv(online: false);
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('job.notSaved')), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('the office check fails: the rows stay and it can be tried again', (tester) async {
    final env = handoffEnv();
    env.server!.override = (r) => r.path.endsWith('/handoff') ? FakeResponse.error(422, 'BROKEN') : null;
    await env.pumpScreen(tester, screen);
    expect(find.text("Couldn't check with the office."), findsOneWidget);
    expect(find.text('Panel serials'), findsOneWidget);
    expect(isEnabled(tester, submit), isFalse);
    env.server!.override = null;
    await tapAndSettle(tester, env, find.text('Retry'));
    expect(isEnabled(tester, submit), isTrue);
    await env.dispose(tester);
  });

  testWidgets('a lost answer: submitting again records the work once', (tester) async {
    final env = handoffEnv();
    env.server!.loseAnswerTo = '/field-submissions';
    await env.pumpScreen(tester, screen);
    await tapAndSettle(tester, env, submitButton);
    expect(find.byKey(const Key('leave.unconfirmed')), findsOneWidget);
    expect(find.byKey(const Key('leave.error')), findsNothing);
    expect(env.pushed, isEmpty);
    env.server!.loseAnswerTo = null;
    await tapAndSettle(tester, env, submitButton);
    expect(env.server!.submissions, hasLength(1));
    expect(env.pushed, [Routes.submissionReceipt(jobId, 'submission-1')]);
    await env.dispose(tester);
  });

  testWidgets('a refusal explains itself and refreshes the rows', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    env.server!.handoff = blockedHandoff(['OPEN_CORRECTION'], {
      'openCorrections': [
        {'issueId': 'issue-1', 'reference': 'COR-0007', 'status': 'open', 'taskLabel': 'Property photo', 'dueAt': null},
      ],
    });
    await tapAndSettle(tester, env, submitButton);
    expect(find.byKey(const Key('leave.error')), findsOneWidget);
    expect(find.text('Resolve COR-0007 for Property photo first.'), findsOneWidget);
    expect(isEnabled(tester, submit), isFalse);
    await tapAndSettle(tester, env, find.byKey(const Key('leave.correction')));
    expect(env.pushed, [Routes.correction(jobId, 'issue-1')]);
    await env.dispose(tester);
  });

  testWidgets('pull to refresh asks the office again', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    env.server!.handoff = readyHandoff({
      'rows': [handoffRowJson('battery_modules', 'Battery modules', captured: 5, required: 5)],
    });
    await tester.drag(find.text('Field evidence'), const Offset(0, 300));
    await env.settle(tester, pumps: 60);
    expect(find.text('5 / 5'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('back online: checked with the office by itself', (tester) async {
    final env = handoffEnv(online: false);
    await env.seedPackage();
    await env.pumpScreen(tester, screen);
    goOnline(env);
    await env.settle(tester, pumps: 30);
    expect(find.text('Offline'), findsNothing);
    expect(find.text('Ready for office checks'), findsOneWidget);
    expect(isEnabled(tester, submit), isTrue);
    await env.dispose(tester);
  });

  testWidgets('already submitted: the time, the review and the receipt', (tester) async {
    final env = handoffEnv(job: jobJson(status: 'field_submitted'));
    env.server!.handoff = blockedHandoff(['ALREADY_SUBMITTED'], {
      'submittedAt': '2026-12-17T01:30:00.000Z',
      'review': {'status': 'in_review', 'reviewerName': 'Nina Patel'},
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('Field work submitted'), findsOneWidget);
    expect(find.textContaining('17 Dec • 12:30. Review: In review.'), findsOneWidget);
    expect(submitButton, findsNothing);
    await tapAndSettle(tester, env, find.byKey(const Key('leave.receipt')));
    expect(env.pushed, [Routes.submissionReceipt(jobId, 'latest')]);
    await env.dispose(tester);
  });

  testWidgets('a team mate can look but not submit', (tester) async {
    final env = handoffEnv(job: jobJson(isLead: false));
    env.server!.handoff = blockedHandoff(['NOT_FIELD_LEAD'], {
      'isLead': false,
      'lead': {'userId': 'user-2', 'name': 'Ravi Shah'},
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('Only the field lead (Ravi Shah) can submit field work.'), findsOneWidget);
    expect(isEnabled(tester, submit), isFalse);
    await env.dispose(tester);
  });

  testWidgets('a hold is named and does not stop the rest', (tester) async {
    final env = handoffEnv();
    env.server!.handoff = readyHandoff({
      'rows': [
        handoffRowJson('panel_serials', 'Panel serials', captured: 2, required: 2, holds: ['CMP-0001']),
      ],
      'holds': [
        {'issueId': 'hold-1', 'reference': 'CMP-0001', 'status': 'open', 'taskLabel': 'Panel serials', 'dueAt': null},
      ],
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('1 item on hold'), findsOneWidget);
    expect(find.text('On hold • CMP-0001'), findsOneWidget);
    expect(isEnabled(tester, submit), isTrue);
    await env.dispose(tester);
  });

  testWidgets('fits a small phone with large text', (tester) async {
    final env = handoffEnv(tasks: handoffTasks(panels: false));
    env.server!.handoff = blockedHandoff(['FIELD_WORK_INCOMPLETE'], {
      'rows': [handoffRowJson('panel_serials', 'Panel serials', captured: 0, required: 2)],
    });
    await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });
}
