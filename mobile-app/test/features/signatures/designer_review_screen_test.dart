import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/signatures/presentation/design/designer_review_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'signatures_harness.dart';

/// M25 — Designer review, its document and "Report mismatch".
void main() {
  const screen = DesignerReviewScreen(jobId: jobId);
  const declaration = Key('design.declaration');

  setUpAll(loadAppFonts);

  bool canOpen(WidgetTester tester) => tester.widget<PrimaryButton>(find.byKey(declaration)).onPressed != null;

  FakeResponse? document(RecordedRequest r, List<int> bytes) =>
      r.uri.host == 'storage.test' ? FakeResponse(200, bytes, const {'content-type': 'application/octet-stream'}) : null;

  testWidgets('shows the design figures and leads to the declaration', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    expect(find.text('Zoe Lin'), findsOneWidget);
    expect(find.text('Designer / SL-1048'), findsOneWidget);
    for (final value in const ['22 × 500 W', '11 kW', '10 kW AC', '30 kWh', 'v2']) {
      expect(find.text(value), findsOneWidget);
    }
    expect(find.text('Uploaded 10 Dec • 1.4 MB'), findsOneWidget);
    expect(find.text('Review this revision'), findsOneWidget);
    await saveScreenshot(tester, 'M25');
    await tapAndSettle(tester, env, find.byKey(declaration));
    expect(env.pushed, [Routes.declaration(jobId, 'request-2')]);
    await env.dispose(tester);
  });

  testWidgets('the document opens inside the app', (tester) async {
    final env = signaturesEnv();
    env.server!.override = (r) => document(r, testPdf);
    await env.pumpScreen(tester, screen);
    await tapAndSettle(tester, env, find.byKey(const Key('design.document')));
    expect(find.bySemanticsLabel('Design-1048.pdf v2, page 1 of 2'), findsOneWidget);
    await tapAndSettle(tester, env, find.byTooltip('Back').last);
    expect(find.text('Design summary'), findsOneWidget);
    expect(env.pdf.openCount, 0);
    await env.dispose(tester);
  });

  testWidgets('an image document is shown too; offline it needs a connection', (tester) async {
    final env = signaturesEnv();
    env.server!.override = (r) => document(r, testJpeg);
    await env.pumpScreen(tester, screen);
    await tapAndSettle(tester, env, find.byKey(const Key('design.document')));
    expect(find.bySemanticsLabel('Design-1048.pdf v2'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    goOffline(env);
    await env.pumpScreen(tester, screen);
    expect(find.text('Design summary'), findsOneWidget, reason: 'saved on this device');
    expect(find.byKey(const Key('signatures.saved')), findsOneWidget);
    await tapAndSettle(tester, env, find.byKey(const Key('design.document')));
    expect(find.byKey(const Key('document.offline')), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('without a design document the declaration waits', (tester) async {
    final env = signaturesEnv();
    env.server!.designReview = designReviewJson({'designDocument': null});
    await env.pumpScreen(tester, screen);
    expect(find.text('No design document yet'), findsOneWidget);
    expect(find.text('Waiting for design document'), findsOneWidget);
    expect(canOpen(tester), isFalse);
    await env.dispose(tester);
  });

  testWidgets('no request, signed, invalidated, reported', (tester) async {
    final env = signaturesEnv();
    Future<void> show(Map<String, Object?> overrides) async {
      env.server!.designReview = designReviewJson(overrides);
      await tester.pumpWidget(const SizedBox());
      await env.pumpScreen(tester, screen);
    }

    await show({'signatureRequestId': null, 'status': null});
    expect(find.text('No declaration to sign yet'), findsOneWidget);
    expect(find.byKey(declaration), findsNothing);
    await show({'status': 'signed'});
    expect(find.text('View signed declaration'), findsOneWidget);
    expect(find.byKey(const Key('design.report')), findsNothing);
    await show({'status': 'invalidated'});
    expect(find.text('Re-sign required'), findsOneWidget);
    expect(find.byKey(const Key('design.report')), findsNothing);
    await show({'reSignRequired': true});
    expect(find.text('Re-sign required'), findsOneWidget, reason: 'the new request is open, the earlier signature is void');
    expect(find.textContaining('after you signed'), findsOneWidget);
    expect(canOpen(tester), isTrue);
    for (final missing in const [null, 'yes']) {
      await show({'reSignRequired': missing});
      expect(find.text('Re-sign required'), findsNothing);
      expect(find.text('Review this revision'), findsOneWidget);
    }
    await show({'openMismatchReference': 'REQ-0007'});
    expect(find.text('Mismatch reported • REQ-0007'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a mismatch is checked, saved offline and sent later', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    goOffline(env);
    await env.settle(tester);
    await tapAndSettle(tester, env, find.byKey(const Key('design.report')));
    await tapAndSettle(tester, env, find.byKey(const Key('report.send')));
    expect(find.text('Choose what does not match the design.'), findsOneWidget);
    expect(find.textContaining('in at least 10 characters'), findsOneWidget);
    await tapAndSettle(tester, env, find.byKey(const Key('report.field.battery')));
    await tapAndSettle(tester, env, find.byKey(const Key('report.field.panels')));
    await tester.enterText(find.byKey(const Key('report.note')), 'The battery on site is another model.');
    await saveScreenshot(tester, 'M25_report');
    await tapAndSettle(tester, env, find.byKey(const Key('report.send')));
    expect(find.byKey(const Key('signatures.reports')), findsOneWidget);
    expect(env.server!.reports, isEmpty);
    goOnline(env);
    await sync(tester, env);
    final sent = env.server!.reports.values.single;
    expect((sent['type'], sent['reason']), ('design_mismatch', null));
    expect(sent['fields'], ['panels', 'battery']);
    expect(sent['note'], 'The battery on site is another model.');
    expect(find.text('Sent to office'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('another role is told so; a failure can be repeated', (tester) async {
    final env = signaturesEnv();
    env.server!.designReview = null;
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('design.notDesigner')), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    env.server!.override = (r) => r.path.endsWith('/design-review') ? FakeResponse.error(500, 'INTERNAL') : null;
    await env.pumpScreen(tester, screen);
    expect(find.text("We couldn't load the design review"), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('holds on a small phone with large text', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
    expect(tester.takeException(), isNull);
    await scrollDownTo(tester, find.byKey(const Key('design.report')));
    await tapAndSettle(tester, env, find.byKey(const Key('design.report')));
    expect(find.byKey(const Key('report.note')), findsOneWidget);
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });
}
