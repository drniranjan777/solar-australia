import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/documents/document_providers.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/features/handoff/presentation/upload_document_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'handoff_harness.dart';

/// M52 — Upload COES.
void main() {
  final task = taskId('PV-04');
  final screen = UploadDocumentScreen(jobId: jobId, taskId: task);
  final choose = find.byKey(const Key('document.choose'));
  final send = find.byKey(const Key('document.send'));
  final reference = find.byKey(const Key('document.reference'));

  setUpAll(loadAppFonts);

  Future<void> pick(WidgetTester tester, TestEnv env, FakePickedDocument file) async {
    env.documentPicker.next = file;
    await tapAndSettle(tester, env, choose);
  }

  Future<void> pickToday(WidgetTester tester, TestEnv env) async {
    await tapAndSettle(tester, env, find.byKey(const Key('document.issueDate')));
    await tapAndSettle(tester, env, find.text('OK'));
  }

  Future<List<LocalDocument>> rows(WidgetTester tester, TestEnv env) =>
      env.resolve(tester, env.db.select(env.db.localDocuments).get());

  testWidgets('chosen, described and sent for review', (tester) async {
    final env = handoffEnv();
    env.server!.jobDocuments.add(jobDocumentJson());
    await env.pumpScreen(tester, screen);
    expect(find.text('Certificate of Electrical Safety'), findsOneWidget);
    expect(find.text('Issued document / SL-1048'), findsOneWidget);
    expect(find.text('Choose the issued document'), findsOneWidget);
    expect(find.text('This will be v2. Earlier versions are kept.'), findsOneWidget);
    expect(find.text('This upload cannot replace mandatory in-app field photos.'), findsOneWidget);

    await tapAndSettle(tester, env, send);
    expect(find.text('Choose the issued document first.'), findsOneWidget);
    expect(find.text('Enter the certificate reference.'), findsOneWidget);
    expect(find.text('Enter the issue date.'), findsOneWidget);

    await pick(tester, env, pdfNamed('COES-1048.pdf'));
    expect(find.text('COES-1048.pdf'), findsOneWidget);
    expect(find.text('1.4 MB • From device files'), findsOneWidget);
    await tester.enterText(reference, 'DEMO-COES-1048');
    await pickToday(tester, env);
    expect(find.text('17/12/2026'), findsOneWidget);
    await saveScreenshot(tester, 'M52');

    await tapAndSettle(tester, env, send);
    final row = (await rows(tester, env)).single;
    expect(
      (row.state, row.docGroup, row.certificateReference, row.issueDate, row.taskId),
      (LocalDocumentState.queued, 'coes', 'DEMO-COES-1048', '2026-12-17', task),
    );
    expect(env.pushed, [Routes.submissionReceipt(jobId, row.id)]);
    expect(env.camera.sessions, isEmpty);
    await env.dispose(tester);
  });

  testWidgets('a wrong file type and an empty file are explained', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    await pick(tester, env, FakePickedDocument('notes.txt', testPdf.sublist(5)));
    expect(find.text('Choose a PDF, JPG or PNG file.'), findsOneWidget);
    expect(await rows(tester, env), isEmpty);
    await pick(tester, env, FakePickedDocument('empty.pdf', testPdf.sublist(0, 0)));
    expect(find.text('This file is empty. Choose another file.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('offline the document is queued, and the screen says so', (tester) async {
    final env = handoffEnv(online: false);
    await env.seedPackage();
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('document.offline')), findsOneWidget);
    await pick(tester, env, pdfNamed('COES-1048.pdf'));
    await tester.enterText(reference, 'DEMO-COES-1048');
    await pickToday(tester, env);
    await tapAndSettle(tester, env, send);
    expect((await rows(tester, env)).single.state, LocalDocumentState.queued);
    await env.dispose(tester);
  });

  testWidgets('leaving asks before a chosen file is dropped', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    await pick(tester, env, pdfNamed('COES-1048.pdf'));
    await tapAndSettle(tester, env, find.byTooltip('Back'));
    expect(find.text('Discard this upload?'), findsOneWidget);
    await tapAndSettle(tester, env, find.text('Keep'));
    expect(await rows(tester, env), hasLength(1));
    await tapAndSettle(tester, env, find.byTooltip('Back'));
    await tapAndSettle(tester, env, find.text('Discard'));
    expect(await rows(tester, env), isEmpty);
    expect(env.vault.files, isEmpty);
    expect(env.pushed, [Routes.job(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('a draft survives an app restart', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    await pick(tester, env, pdfNamed('COES-1048.pdf'));
    await closeScreen(tester);
    await env.pumpScreen(tester, screen);
    expect(find.text('COES-1048.pdf'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a file that is already on the job is not sent again', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    await pick(tester, env, pdfNamed('copy.pdf'));
    env.server!.documents['other'] = {...documentReceiptJson(), 'sha256': (await rows(tester, env)).single.sha256};
    await tester.enterText(reference, 'DEMO-COES-1048');
    await pickToday(tester, env);
    await tapAndSettle(tester, env, send);
    await closeScreen(tester);
    await env.pumpScreen(tester, screen);
    await sync(tester, env);

    expect(find.byKey(const Key('document.duplicate')), findsOneWidget);
    expect(find.text('This file is already on the job as COES-1048.pdf (v1).'), findsOneWidget);
    expect(find.text('DEMO-COES-1048'), findsOneWidget, reason: 'the details typed before are kept');
    expect(isEnabled(tester, 'document.send'), isFalse);

    await tapAndSettle(tester, env, find.byKey(const Key('document.remove')));
    await tapAndSettle(tester, env, find.text('Discard'));
    expect(await rows(tester, env), isEmpty);
    expect(find.text('Choose the issued document'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a refused document can be corrected and sent again', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen);
    await pick(tester, env, pdfNamed('COES-1048.pdf'));
    final id = (await rows(tester, env)).single.id;
    env.server!.override = (r) => r.method == 'POST' && r.path.endsWith('/documents')
        ? FakeResponse.error(422, 'VALIDATION_FAILED', message: 'Check the certificate reference.')
        : null;
    await tester.enterText(reference, 'WRONG-1');
    await pickToday(tester, env);
    await tapAndSettle(tester, env, send);
    await closeScreen(tester);
    await env.pumpScreen(tester, screen);
    await sync(tester, env);
    expect(find.text('Not received by the office'), findsOneWidget);
    expect(find.text('Check the certificate reference.'), findsOneWidget);

    env.server!.override = null;
    await tester.enterText(reference, 'DEMO-COES-1048');
    await tapAndSettle(tester, env, send);
    await sync(tester, env);
    expect((env.server!.documents[id]!['request']! as Map)['certificateReference'], 'DEMO-COES-1048');
    final record = await env.resolve(tester, env.container(tester).read(documentServiceProvider).find(id));
    expect(record!.syncState.isAcknowledged, isTrue);
    await env.dispose(tester);
  });

  testWidgets('an early issue date is a warning only', (tester) async {
    final env = handoffEnv(job: {...jobJson(), 'installationDate': '2026-12-20'});
    await env.pumpScreen(tester, screen);
    await pickToday(tester, env);
    expect(find.textContaining('before the installation date (20 Dec 2026)'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a returned certificate gives the reason', (tester) async {
    final env = handoffEnv();
    env.server!.jobDocuments.add(jobDocumentJson({'displayState': 'returned', 'returnReason': 'Page 2 is missing.'}));
    await env.pumpScreen(tester, screen);
    expect(find.text('COES-1048.pdf (v1): Page 2 is missing.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('no form without the permission', (tester) async {
    final env = handoffEnv(canUpload: false);
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('document.notAllowed')), findsOneWidget);
    expect(choose, findsNothing);
    expect(send, findsNothing);
    await env.dispose(tester);
  });

  testWidgets('no form on an approved job', (tester) async {
    final env = handoffEnv(job: jobJson(status: 'approved'));
    await env.pumpScreen(tester, screen);
    expect(find.text('Locked record'), findsOneWidget);
    expect(send, findsNothing);
    await env.dispose(tester);
  });

  testWidgets('fits a small phone with large text', (tester) async {
    final env = handoffEnv();
    await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
    await pick(tester, env, pdfNamed('Certificate-of-Electrical-Safety-SL-1048-final.pdf'));
    await tester.scrollUntilVisible(send, 200, scrollable: find.byType(Scrollable).first);
    await tapAndSettle(tester, env, send);
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });
}
