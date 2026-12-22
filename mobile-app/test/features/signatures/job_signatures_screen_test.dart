import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/issues/issue_providers.dart';
import 'package:solara_field/core/issues/report_service.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/signing/customer_mode.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/signatures/presentation/overview/job_signatures_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'signatures_harness.dart';

/// M17 — Signatures.
void main() {
  const screen = JobSignaturesScreen(jobId: jobId);
  const handover = Key('signatures.handover');
  const sendLink = Key('signatures.sendLink');

  setUpAll(loadAppFonts);

  bool enabled(WidgetTester tester, Key key) => switch (tester.widget(find.byKey(key))) {
        final PrimaryButton b => b.onPressed != null,
        final SecondaryButton b => b.onPressed != null,
        _ => throw StateError('not a button'),
      };

  Future<void> confirmHandover(WidgetTester tester, TestEnv env) async {
    await tapAndSettle(tester, env, find.byKey(handover));
    await tapAndSettle(tester, env, find.text('Start handover'));
  }

  testWidgets('three of four signed: the customer can sign', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = unlockedSignatures();
    await env.pumpScreen(tester, screen);
    expect(find.text('Declaration v2'), findsOneWidget);
    expect(find.text('SL-1048 / 3 of 4 signatures'), findsOneWidget);
    expect(find.text('Leo Chen • 13:04'), findsOneWidget);
    expect(find.text('Signed'), findsNWidgets(3));
    expect(find.text('Pending'), findsOneWidget);
    expect(find.text('Customer signing unlocked'), findsOneWidget);
    expect(find.textContaining('The three professional declarations are complete.'), findsOneWidget);
    expect((enabled(tester, handover), enabled(tester, sendLink)), (true, true));
    await saveScreenshot(tester, 'M17');
    await tapAndSettle(tester, env, find.byKey(sendLink));
    expect(env.pushed, [Routes.requestSignature(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('locked while a professional is missing; the own declaration is one tap away', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('customer.locked')), findsOneWidget);
    expect(find.text('Waiting for: Installer.'), findsOneWidget);
    expect((enabled(tester, handover), enabled(tester, sendLink)), (false, false));
    await tapAndSettle(tester, env, find.byKey(const Key('signatures.own')));
    expect(env.pushed, [Routes.declaration(jobId, 'request-1')]);
    await env.dispose(tester);
  });

  testWidgets("another signer's row shows the status only", (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    await tapAndSettle(tester, env, find.text('Zoe Lin • 13:04'));
    expect(find.byKey(const Key('signer.status')), findsOneWidget);
    expect(find.text('17 Dec 2026 • 13:04 AEDT'), findsOneWidget);
    expect(env.pushed, isEmpty);
    expect(env.adapter.requests.where((r) => r.path.contains('signature-requests')), isEmpty);
    await env.dispose(tester);
  });

  testWidgets('a designer reviews the design before the declaration', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = jobSignaturesJson({
      'signers': [signerJson('designer', 'Zoe Lin', isCurrentUser: true, requestId: 'request-2')],
    });
    await env.pumpScreen(tester, screen);
    await tapAndSettle(tester, env, find.byKey(const Key('signer.designer.0')));
    expect(env.pushed, [Routes.designReview(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('handover asks first and locks the app to the customer', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = unlockedSignatures(customer: {'activeLink': activeLinkJson()}, customerStatus: 'link_sent');
    await env.pumpScreen(tester, screen);
    env.container(tester).listen(customerModeProvider, (_, _) {});
    await env.settle(tester);
    await tapAndSettle(tester, env, find.byKey(handover));
    expect(find.text('Hand the device to Amelia Park?'), findsOneWidget);
    expect(find.textContaining('The link sent 17 Dec • 13:40 will stop working.'), findsOneWidget);
    await tapAndSettle(tester, env, find.text('Cancel'));
    expect(env.container(tester).read(customerModeProvider), isA<CustomerModeOff>());
    await confirmHandover(tester, env);
    final state = env.container(tester).read(customerModeProvider) as CustomerModeLocked;
    expect((state.jobId, state.requestId, state.session == null), (jobId, 'request-4', false));
    await env.dispose(tester);
  });

  testWidgets('a refused handover says who must sign and changes nothing', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = unlockedSignatures();
    await env.pumpScreen(tester, screen);
    env.container(tester).listen(customerModeProvider, (_, _) {});
    await env.settle(tester);
    env.server!.override = (r) => r.path.endsWith('/handover')
        ? FakeResponse.error(409, 'CUSTOMER_LOCKED', extra: {
            'details': {
              'waitingFor': ['Designer'],
            },
          })
        : null;
    await confirmHandover(tester, env);
    expect(find.text('Customer signing is locked. Waiting for: Designer.'), findsOneWidget);
    expect(env.container(tester).read(customerModeProvider), isA<CustomerModeOff>());

    env.server!.override = (r) => r.path.endsWith('/handover') ? const FakeResponse.offline() : null;
    await confirmHandover(tester, env);
    expect(find.textContaining("Customer signing wasn't started."), findsOneWidget);
    expect(enabled(tester, handover), isTrue);
    await env.dispose(tester);
  });

  testWidgets('an active link can be resent and says when it expires', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = unlockedSignatures(customer: {'activeLink': activeLinkJson()}, customerStatus: 'link_sent');
    await env.pumpScreen(tester, screen);
    expect(find.text('Link sent'), findsOneWidget);
    expect(find.text('Resend secure link'), findsOneWidget);
    expect(find.text('Current link expires 18 Dec • 13:40. Sending a new link cancels it.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('an approved exception, a declined request and a complete set', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = jobSignaturesJson({
      'customer': customerJson({
        'unlocked': true,
        'lockReason': null,
        'exceptionApproved': {'by': 'Mia Hart', 'reason': 'Customer travelling'},
      }),
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('Customer may sign first'), findsOneWidget);
    expect(find.text('Approved by Mia Hart: Customer travelling.'), findsOneWidget);
    expect(enabled(tester, handover), isTrue);

    env.server!.jobSignatures = jobSignaturesJson({
      'customer': customerJson({
        'unlocked': true,
        'lockReason': null,
        'exceptionApproved': {'by': 'Mia Hart', 'reason': 'Customer travels on Friday.'},
      }),
    });
    await tester.pumpWidget(const SizedBox());
    await env.pumpScreen(tester, screen);
    expect(find.text('Approved by Mia Hart: Customer travels on Friday.'), findsOneWidget);

    env.server!.jobSignatures = unlockedSignatures(customerStatus: 'declined');
    await tester.pumpWidget(const SizedBox());
    await env.pumpScreen(tester, screen);
    expect(find.text('The customer asked for a change'), findsOneWidget);
    expect(find.text('Change requested'), findsOneWidget);

    env.server!.jobSignatures = {...unlockedSignatures(customerStatus: 'signed'), 'signedCount': 4};
    await tester.pumpWidget(const SizedBox());
    await env.pumpScreen(tester, screen);
    expect(find.text('All signatures received'), findsOneWidget);
    expect(find.byKey(handover), findsNothing);
    await env.dispose(tester);
  });

  testWidgets('a new declaration version says that signatures must be repeated', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = unlockedSignatures();
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('signatures.updated')), findsNothing);
    env.server!.jobSignatures = jobSignaturesJson({'declarationVersion': 3, 'signedCount': 0});
    await tester.pumpWidget(const SizedBox());
    await env.pumpScreen(tester, screen);
    expect(find.text('Declaration updated to v3'), findsOneWidget);
    expect(find.text('Earlier signatures must be repeated.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('without the permission there are no buttons', (tester) async {
    final env = signaturesEnv(canRequest: false);
    env.server!.jobSignatures = unlockedSignatures();
    await env.pumpScreen(tester, screen);
    expect(find.byKey(handover), findsNothing);
    expect(find.byKey(sendLink), findsNothing);
    expect(find.textContaining('Your role cannot start customer signing.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('offline: the saved statuses are dated and nothing can start', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = unlockedSignatures();
    await env.pumpScreen(tester, screen);
    await tester.pumpWidget(const SizedBox());
    goOffline(env);
    await env.pumpScreen(tester, screen);
    expect(find.text('Offline • updated 17 Dec • 13:36 AEDT'), findsOneWidget);
    expect(find.text('Statuses may be out of date.'), findsOneWidget);
    expect(find.text('Connect to start customer signing'), findsOneWidget);
    expect(find.text('Connect to send a secure link'), findsOneWidget);
    expect((enabled(tester, handover), enabled(tester, sendLink)), (false, false));
    await env.dispose(tester);
  });

  testWidgets('empty, failed and never loaded', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = jobSignaturesJson({
      'declarationVersion': null,
      'signers': <Object?>[],
      'signedCount': 0,
      'requiredCount': 0,
      'customer': customerJson({'requestId': null}),
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('No declaration yet'), findsOneWidget);
    expect(find.text('No signatures to collect'), findsOneWidget);
    expect(find.text('All signatures received'), findsNothing);
    await env.dispose(tester);

    final failing = signaturesEnv();
    failing.server!.override = (r) => r.path.endsWith('/signatures') ? FakeResponse.error(500, 'INTERNAL') : null;
    await failing.pumpScreen(tester, screen);
    expect(find.text("We couldn't load the signatures"), findsOneWidget);
    failing.server!.override = null;
    await tapAndSettle(tester, failing, find.text('Retry'));
    expect(find.text('Declaration v2'), findsOneWidget);
    await failing.dispose(tester);

    final offline = signaturesEnv(online: false);
    await offline.pumpScreen(tester, screen);
    expect(find.text("You're offline"), findsOneWidget);
    await offline.dispose(tester);
  });

  testWidgets('a refused report can be sent again or set aside', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    env.server!.override = (r) =>
        r.path.endsWith('/issues') ? FakeResponse.error(409, 'REQUEST_CLOSED', message: 'This request is closed.') : null;
    final id = await env.resolve(
      tester,
      env.container(tester).read(reportServiceProvider).reportSignatureIssue(
            jobId: jobId,
            jobNumber: 'SL-1048',
            requestId: 'request-1',
            targetLabel: 'Installer declaration v2',
            type: SignatureIssueType.declarationIssue,
            reason: 'other',
            note: 'The inverter is not the one installed.',
          ),
    );
    await sync(tester, env);
    expect(find.text('Not received'), findsOneWidget);
    expect(find.text('This request is closed.'), findsOneWidget);
    env.server!.override = null;
    await tapAndSettle(tester, env, find.byKey(Key('report.setAside.$id')));
    await tapAndSettle(tester, env, find.text('Cancel'));
    await tapAndSettle(tester, env, find.byKey(Key('report.resend.$id')));
    await sync(tester, env);
    expect(env.server!.reports, hasLength(1));
    expect(find.byKey(const Key('signatures.reports')), findsNothing, reason: 'the office has it now');
    await env.dispose(tester);
  });

  testWidgets('holds on a small phone with large text', (tester) async {
    final env = signaturesEnv();
    env.server!.jobSignatures = unlockedSignatures(customer: {'activeLink': activeLinkJson()}, customerStatus: 'link_sent');
    await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
    expect(tester.takeException(), isNull);
    await scrollDownTo(tester, find.byKey(const Key('signatures.activeLink')));
    await env.dispose(tester);
  });
}
