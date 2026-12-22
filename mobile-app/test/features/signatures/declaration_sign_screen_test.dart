import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/documents/pdf_view.dart';
import 'package:solara_field/core/signing/customer_mode.dart';
import 'package:solara_field/core/signing/customer_mode_frame.dart';
import 'package:solara_field/core/signing/signing_models.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/signatures/presentation/shared/declaration_sign_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'signatures_harness.dart';

/// Base of M18, M44, M53 with M38, the Customer mode frame and the PDF pages.
void main() {
  SignatureReceipt? receipt;

  Widget screen() => DeclarationSignScreen(
        jobId: jobId,
        requestId: 'request-1',
        copyOf: (_) => const DeclarationCopy(
          title: 'Installer declaration',
          panelTitle: 'Review before signing',
          reportLabel: 'Report incorrect details',
        ),
        onSigned: (_, r) => receipt = r,
        onReport: (_, _) {},
      );

  setUpAll(loadAppFonts);
  setUp(() => receipt = null);

  bool canConfirm(WidgetTester tester) =>
      tester.widget<PrimaryButton>(find.byKey(const Key('declaration.confirm'))).onPressed != null;

  Future<void> consent(WidgetTester tester, TestEnv env) =>
      tapAndSettle(tester, env, find.byKey(const Key('declaration.consent')));

  /// The PNG is drawn outside the fake clock.
  Future<void> confirm(WidgetTester tester, TestEnv env) async {
    await tapAndSettle(tester, env, find.byKey(const Key('declaration.confirm')));
    for (var i = 0; i < 100 && tester.any(find.byType(CircularProgressIndicator)); i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
      await tester.pump(const Duration(milliseconds: 20));
    }
    await env.settle(tester, pumps: 30);
  }

  testWidgets('shows the published wording and signs it with consent and ink', (tester) async {
    final env = jobsEnv();
    await env.pumpScreen(tester, screen());
    expect(find.text('Test declaration wording.'), findsOneWidget);
    expect(find.text('Test consent wording.'), findsOneWidget);
    expect(find.text('Wording v1'), findsOneWidget);
    expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isFalse, reason: 'never ticked in advance');
    await env.drawSignature(tester);
    expect(canConfirm(tester), isFalse, reason: 'no consent');
    await consent(tester, env);
    expect(canConfirm(tester), isTrue);
    await saveScreenshot(tester, 'M18_base');
    await confirm(tester, env);
    expect(receipt?.declarationVersion, 2);
    final sent = env.adapter.requests.lastWhere((r) => r.path.endsWith('/signatures') && r.method == 'POST').json;
    expect((sent['consent'], sent['consentTextVersion'], sent['documentHash']), (true, 4, 'a' * 64));
    expect(find.byKey(const Key('declaration.signed')), findsOneWidget);
    expect(find.byKey(const Key('declaration.confirm')), findsNothing);
    await env.dispose(tester);
  });

  testWidgets('clearing shows M38 and comes back without drawing or consent', (tester) async {
    final env = jobsEnv();
    await env.pumpScreen(tester, screen());
    await env.drawSignature(tester);
    await consent(tester, env);
    await tapAndSettle(tester, env, find.byKey(const Key('signature.clear')));
    expect(find.text('Sign again'), findsOneWidget);
    expect(find.text('SL-1048 / Declaration v2'), findsOneWidget);
    await saveScreenshot(tester, 'M38');
    await tapAndSettle(tester, env, find.byKey(const Key('signature.return')));
    expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isFalse);
    expect(canConfirm(tester), isFalse);
    await env.dispose(tester);
  });

  testWidgets('a changed document stops the signature and shows the new version', (tester) async {
    final env = jobsEnv();
    await env.pumpScreen(tester, screen());
    await env.drawSignature(tester);
    await consent(tester, env);
    env.server!.signatureRequests['request-1'] = signatureRequestJson({
      'declarationVersion': 3,
      'documentHash': 'd' * 64,
      'declarationText': 'Test declaration wording, third version.',
    });
    await confirm(tester, env);
    expect(receipt, isNull);
    expect(find.byKey(const Key('declaration.changed')), findsOneWidget);
    expect(find.textContaining('Review version v3 before signing.'), findsOneWidget);
    expect(find.text('Test declaration wording, third version.'), findsOneWidget);
    expect(canConfirm(tester), isFalse);
    expect(env.server!.signatures, isEmpty);
    await env.dispose(tester);
  });

  testWidgets('a lost connection keeps the drawing', (tester) async {
    final env = jobsEnv();
    await env.pumpScreen(tester, screen());
    await env.drawSignature(tester);
    await consent(tester, env);
    env.server!.override = (r) => r.method == 'POST' ? const FakeResponse.offline() : null;
    await confirm(tester, env);
    expect(find.byKey(const Key('declaration.error')), findsOneWidget);
    expect(canConfirm(tester), isTrue);
    await env.dispose(tester);
  });

  testWidgets('offline: the saved declaration can be read but not signed', (tester) async {
    final env = jobsEnv();
    await env.pumpScreen(tester, screen());
    await tester.pumpWidget(const SizedBox());
    goOffline(env);
    await env.pumpScreen(tester, screen());
    expect(find.text('Test declaration wording.'), findsOneWidget);
    expect(find.text('Connect to sign'), findsOneWidget);
    await env.drawSignature(tester);
    await consent(tester, env);
    expect(canConfirm(tester), isFalse);
    await env.dispose(tester);
  });

  testWidgets('who may not sign sees why and no pad', (tester) async {
    final env = jobsEnv();
    env.server!.signatureRequests['request-1'] =
        signatureRequestJson({'canSign': false, 'blockedReason': 'Your accreditation has expired.'});
    await env.pumpScreen(tester, screen());
    expect(find.text('Your accreditation has expired.'), findsOneWidget);
    expect(find.byKey(const Key('signature.pad')), findsNothing);
    expect(find.byKey(const Key('declaration.confirm')), findsNothing);
    await env.dispose(tester);
  });

  testWidgets('a declaration that cannot be loaded says so', (tester) async {
    final env = jobsEnv();
    env.server!.override = (r) => r.path.contains('signature-requests') ? FakeResponse.error(500, 'INTERNAL') : null;
    await env.pumpScreen(tester, screen());
    expect(find.text("We couldn't load this declaration"), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('holds on a small phone with large text', (tester) async {
    final env = jobsEnv();
    await env.pumpScreen(tester, screen(), size: smallPhone, textScale: 2);
    expect(tester.takeException(), isNull);
    await scrollDownTo(tester, find.byKey(const Key('signature.pad')));
    await env.drawSignature(tester);
    await tapAndSettle(tester, env, find.byKey(const Key('signature.clear')));
    expect(find.text('Sign again'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });

  testWidgets('Customer mode frame: protected, no way back, ends after idling', (tester) async {
    final env = jobsEnv();
    var now = morning();
    env.clock = () => now;
    await env.pumpScreen(
      tester,
      const CustomerModeFrame(idle: Duration(minutes: 5), child: Scaffold(body: Text('Customer'))),
    );
    final container = env.container(tester)..listen(customerModeProvider, (_, _) {});
    await env.settle(tester);
    await env.resolve(
      tester,
      container.read(customerModeProvider.notifier).start(jobId: jobId, requestId: 'request-4'),
    );
    expect(env.screenProtection.on, isTrue);
    await tester.binding.handlePopRoute();
    await tester.pump();
    expect(find.text('Customer'), findsOneWidget);

    Future<void> wait(Duration time) async {
      now = now.add(time);
      await tester.pump(time);
    }

    CustomerModeLocked state() => container.read(customerModeProvider) as CustomerModeLocked;
    await wait(const Duration(minutes: 4));
    await tester.tap(find.text('Customer'));
    await wait(const Duration(minutes: 4));
    expect(state().session, isNotNull, reason: 'a touch starts the time again');
    await wait(const Duration(minutes: 1, seconds: 1));
    expect(state().session, isNull);
    await env.settle(tester);
    await tester.pumpWidget(const SizedBox());
    await tester.pump();
    expect(env.screenProtection.on, isFalse);
    await env.dispose(tester);
  });

  testWidgets('PDF pages are labelled and closed; a broken file says so', (tester) async {
    final env = jobsEnv();
    await env.pumpScreen(tester, Scaffold(body: PdfPagesView(bytes: testPdf, title: 'Declaration')));
    expect(find.bySemanticsLabel('Declaration, page 1 of 2'), findsOneWidget);
    expect(env.pdf.openCount, 1);
    await tester.pumpWidget(const SizedBox());
    await tester.pump();
    expect(env.pdf.openCount, 0);
    await env.pumpScreen(tester, Scaffold(body: PdfPagesView(bytes: testJpeg, title: 'Declaration')));
    expect(find.byKey(const Key('pdf.error')), findsOneWidget);
    await env.dispose(tester);
  });
}
