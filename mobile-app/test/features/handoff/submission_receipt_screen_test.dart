import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/documents/document_models.dart';
import 'package:solara_field/core/documents/document_providers.dart';
import 'package:solara_field/core/handoff/handoff_models.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_queue.dart';
import 'package:solara_field/features/handoff/presentation/submission_receipt_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'handoff_harness.dart';

/// M56 — Sent to the office.
void main() {
  const latest = SubmissionReceiptScreen(jobId: jobId, submissionId: 'latest');

  setUpAll(loadAppFonts);

  Future<String> chosenDocument(WidgetTester tester, TestEnv env, {bool sent = true}) async {
    await env.seedPackage();
    await env.pumpScreen(tester, const SizedBox());
    env.documentPicker.next = pdfNamed('COES-1048.pdf');
    final service = env.container(tester).read(documentServiceProvider);
    final record = await env.resolve(
      tester,
      service.choose(jobId: jobId, jobNumber: 'SL-1048', taskId: taskId('PV-04')),
    );
    if (sent) {
      await env.resolve(
        tester,
        service.send(record!.id, group: DocumentGroup.coes, certificateReference: 'DEMO-1', issueDate: '2026-12-17'),
      );
    }
    await closeScreen(tester);
    return record!.id;
  }

  testWidgets('the field work is with the office', (tester) async {
    final env = handoffEnv();
    env.server!.submissions['a'] = submissionJson({
      'heldReferences': ['CMP-0001'],
    });
    await env.seedPackage();
    await env.pumpScreen(tester, latest);
    for (final text in const [
      'Sent to the office', 'Submission received', 'The office can now review your work.', 'SL-1048', 'Brighton', //
      'Complete', 'Pending', 'Mia Hart', 'CMP-0001', 'Keep an eye on alerts',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    await saveScreenshot(tester, 'M56');
    await tapAndSettle(tester, env, find.byKey(const Key('receipt.jobs')));
    expect(env.pushed, [Routes.jobs]);
    await env.dispose(tester);
  });

  testWidgets('a record the office refused is not called complete', (tester) async {
    final env = handoffEnv();
    env.server!.submissions['a'] = submissionJson();
    await env.pumpScreen(tester, latest);
    final queue = env.container(tester).read(syncQueueProvider);
    final id = await env.resolve(
      tester,
      queue.enqueue(
        userId: 'user-1',
        companyId: 'company-1',
        draft: const QueueItemDraft(kind: QueueKinds.document, label: 'Handover.pdf', method: 'POST', path: '/x', jobId: jobId),
      ),
    );
    await env.settle(tester);
    expect(find.text('1 record waiting to upload'), findsOneWidget);
    await env.resolve(tester, queue.markHeld(id, code: 'VALIDATION_FAILED', message: 'Refused'));
    await env.settle(tester);
    expect(find.text('Submission received'), findsOneWidget);
    expect(find.text('Complete'), findsNothing);
    expect(find.text('1 record not received'), findsNWidgets(2));
    await tapAndSettle(tester, env, find.byKey(const Key('receipt.refused')));
    expect(env.pushed, [Routes.jobSync(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('no reviewer yet, and back leads to the jobs', (tester) async {
    final env = handoffEnv();
    env.server!.submissions['a'] = submissionJson({
      'review': {'status': 'waiting', 'reviewerName': null},
    });
    await env.pumpScreen(tester, latest);
    expect(find.text('Office review team'), findsOneWidget);
    await tapAndSettle(tester, env, find.byTooltip('Back to jobs'));
    expect(env.pushed, [Routes.jobs]);
    await env.dispose(tester);
  });

  testWidgets('a returned submission leads to the job', (tester) async {
    final env = handoffEnv();
    env.server!.submissions['a'] = submissionJson({
      'review': {'status': 'changes_requested', 'reviewerName': null},
    });
    await env.pumpScreen(tester, latest);
    await tapAndSettle(tester, env, find.byKey(const Key('receipt.returned')));
    expect(env.pushed, [Routes.job(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('nothing sent yet', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, latest);
    expect(find.text('Nothing sent yet'), findsOneWidget);
    expect(find.text('Submission received'), findsNothing);
    await env.dispose(tester);
  });

  testWidgets('offline without a saved receipt is not taken for "nothing sent"', (tester) async {
    final env = handoffEnv(online: false);
    await env.pumpScreen(tester, latest);
    expect(find.text('Nothing sent yet'), findsNothing);
    expect(find.text('Submission received'), findsNothing);
    expect(find.text('Retry'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('the connection drops right after sending: the answer is shown', (tester) async {
    final env = handoffEnv(online: false);
    await env.pumpScreen(
      tester,
      SubmissionReceiptScreen(
        jobId: jobId,
        submissionId: 'submission-1',
        answer: SubmissionReceipt.fromJson(submissionJson()),
      ),
    );
    expect(find.text('Submission received'), findsOneWidget);
    expect(find.text('Mia Hart'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a queued document turns into a received one', (tester) async {
    final env = handoffEnv(online: false);
    final id = await chosenDocument(tester, env);
    await env.pumpScreen(tester, SubmissionReceiptScreen(jobId: jobId, submissionId: id));
    expect(find.text('Waiting to upload'), findsOneWidget);
    expect(find.text('Your document will upload when you reconnect.'), findsOneWidget);
    expect(find.text('Not started'), findsOneWidget);
    expect(find.text('Do not clear storage until the upload finishes.'), findsOneWidget);
    await saveScreenshot(tester, 'M56-queued');

    goOnline(env);
    await env.settle(tester);
    await sync(tester, env);
    expect(find.text('Submission received'), findsOneWidget);
    expect(find.text('COES-1048.pdf (v1)'), findsOneWidget);
    expect(find.text('Mia Hart'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a refused document is never shown as sent and can be opened', (tester) async {
    final env = handoffEnv();
    final id = await chosenDocument(tester, env);
    env.server!.override = (r) => r.method == 'POST' && r.path.endsWith('/documents')
        ? FakeResponse.error(422, 'VALIDATION_FAILED', message: 'Check the certificate reference.')
        : null;
    await env.pumpScreen(tester, SubmissionReceiptScreen(jobId: jobId, submissionId: id));
    await sync(tester, env);
    expect(find.text('The office did not accept this document.'), findsOneWidget);
    expect(find.text('Check the certificate reference.'), findsOneWidget);
    expect(find.text('Submission received'), findsNothing);
    await tapAndSettle(tester, env, find.byKey(const Key('receipt.openUpload')));
    expect(env.pushed, [Routes.uploadDocument(jobId, taskId('PV-04'))]);
    await env.dispose(tester);
  });

  testWidgets('a draft is not a submission', (tester) async {
    final env = handoffEnv();
    final id = await chosenDocument(tester, env, sent: false);
    await env.pumpScreen(tester, SubmissionReceiptScreen(jobId: jobId, submissionId: id));
    expect(find.text('Not sent yet'), findsOneWidget);
    expect(find.text('Finish the upload'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('fits a small phone with large text', (tester) async {
    final env = handoffEnv();
    env.server!.submissions['a'] = submissionJson({
      'heldReferences': ['CMP-0001', 'CMP-0002'],
    });
    await env.pumpScreen(tester, latest, size: smallPhone, textScale: 2);
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });
}
