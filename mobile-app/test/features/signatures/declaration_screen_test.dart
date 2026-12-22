import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/routing/app_router.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/signatures/presentation/declaration_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'signatures_harness.dart';

/// M18, M44 and M53 with M38, and their way back to M17.
void main() {
  const screen = DeclarationScreen(jobId: jobId, requestId: 'request-1');

  setUpAll(loadAppFonts);

  /// The PNG is drawn outside the fake clock.
  Future<void> sign(WidgetTester tester, TestEnv env) async {
    await env.drawSignature(tester);
    await tapAndSettle(tester, env, find.byKey(const Key('declaration.consent')));
    await tapAndSettle(tester, env, find.byKey(const Key('declaration.confirm')));
    for (var i = 0; i < 100 && tester.any(find.byType(CircularProgressIndicator)); i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
      await tester.pump(const Duration(milliseconds: 20));
    }
    await env.settle(tester, pumps: 40);
  }

  Map<String, Object?> requestFor(String role, String label, String name) =>
      signatureRequestJson({'role': role, 'roleLabel': label, 'signerName': name});

  for (final (id, role, label, name, title, report, date) in const [
    ('M18', 'installer', 'Installer', 'Leo Chen', 'Installer declaration', 'Report incorrect details', '17 Dec 2026'),
    ('M44', 'designer', 'Designer', 'Zoe Lin', 'Designer sign-off', 'Request a correction', '17 December 2026'),
    ('M53', 'electrician', 'Electrician', 'Jack Smith', 'Electrician sign-off', 'Request a correction', '17 December 2026'),
  ]) {
    testWidgets('$id: $title with the published wording, version and hash', (tester) async {
      final env = signaturesEnv();
      env.server!.signatureRequests['request-1'] = requestFor(role, label, name);
      await env.pumpScreen(tester, screen);
      expect(find.text(title), findsOneWidget);
      expect(find.text(name), findsOneWidget);
      expect(find.text('$label / SL-1048 / v2'), findsOneWidget);
      expect(find.text('Test declaration wording.'), findsOneWidget);
      expect(find.text('Document hash ${'a' * 64}'), findsOneWidget);
      expect(find.text(report), findsOneWidget);
      expect(find.text('$date • 13:36 AEDT'), findsOneWidget);
      expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isFalse);
      await env.drawSignature(tester);
      await saveScreenshot(tester, id);
      await tapAndSettle(tester, env, find.byKey(const Key('signature.clear')));
      expect(find.text('A signature is required'), findsOneWidget);
      await env.dispose(tester);
    });
  }

  testWidgets('signing in the app leads back to the signatures', (tester) async {
    final env = signaturesEnv();
    await env.pumpApp(tester, location: Routes.signatures(jobId));
    await tapAndSettle(tester, env, find.byKey(const Key('signatures.own')));
    expect(find.text('Installer declaration'), findsOneWidget);
    env.server!.jobSignatures = unlockedSignatures();
    await sign(tester, env);
    expect(env.server!.signatures, hasLength(1));
    expect(find.text('SL-1048 / 3 of 4 signatures'), findsOneWidget);
    expect(env.container(tester).read(appRouterProvider).canPop(), isFalse, reason: 'the open M17, not a second one');
    await env.dispose(tester);
  });

  testWidgets('a report goes to the office and the declaration stays open', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    await tapAndSettle(tester, env, find.byKey(const Key('declaration.report')));
    await tapAndSettle(tester, env, find.byKey(const Key('report.send')));
    expect(find.text('Choose a reason.'), findsOneWidget);
    expect(find.byKey(const Key('report.reason.evidence_attribution')), findsOneWidget);
    expect(find.byKey(const Key('report.reason.electrical_details')), findsNothing);
    await tapAndSettle(tester, env, find.byKey(const Key('report.reason.equipment_details')));
    await tester.enterText(find.byKey(const Key('report.note')), '  The inverter model is wrong.  ');
    await tapAndSettle(tester, env, find.byKey(const Key('report.send')));
    await sync(tester, env);
    final sent = env.server!.reports.values.single;
    expect((sent['type'], sent['reason'], sent['note']),
        ('declaration_issue', 'equipment_details', 'The inverter model is wrong.'));
    expect(find.text('REQ-0001 • The inverter model is wrong.'), findsOneWidget);
    expect(find.byKey(const Key('declaration.confirm')), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a replaced declaration leads to the new one', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    env.server!.signatureRequests['request-1'] = signatureRequestJson(
        {'status': 'invalidated', 'canSign': false, 'blockedReason': 'The job changed. Open the new declaration.'});
    env.server!.jobSignatures = jobSignaturesJson({
      'declarationVersion': 3,
      'signers': [signerJson('installer', 'Leo Chen', isCurrentUser: true, requestId: 'request-9')],
    });
    env.server!.override = (r) =>
        r.method == 'POST' && r.path.endsWith('/signatures') ? FakeResponse.error(409, 'DOCUMENT_CHANGED') : null;
    await sign(tester, env);
    expect(find.text('Re-sign required'), findsOneWidget);
    expect(find.textContaining('Declaration updated to v3.'), findsOneWidget);
    expect(find.byKey(const Key('declaration.confirm')), findsNothing);
    expect(find.byKey(const Key('declaration.report')), findsNothing);
    await tapAndSettle(tester, env, find.byKey(const Key('declaration.openCurrent')));
    expect(env.pushed, [Routes.declaration(jobId, 'request-9')]);
    await env.dispose(tester);
  });

  testWidgets('after a lost answer the next visit says the signature is not recorded', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    env.server!.override = (r) => r.method == 'POST' ? const FakeResponse.offline() : null;
    await sign(tester, env);
    expect(find.byKey(const Key('declaration.error')), findsOneWidget);
    expect(find.byKey(const Key('declaration.unconfirmed')), findsNothing);
    env.server!.override = null;
    await tester.pumpWidget(const SizedBox());
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('declaration.unconfirmed')), findsOneWidget);
    expect(tester.widget<PrimaryButton>(find.byKey(const Key('declaration.confirm'))).onPressed, isNull);
    await env.dispose(tester);
  });
}
