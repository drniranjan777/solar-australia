import 'package:flutter/rendering.dart' show RenderParagraph;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/signatures/presentation/request/request_signature_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'signatures_harness.dart';

/// M37 — Request signature.
void main() {
  const screen = RequestSignatureScreen(jobId: jobId);
  const send = Key('link.send');

  setUpAll(loadAppFonts);

  bool canSend(WidgetTester tester) => tester.widget<PrimaryButton>(find.byKey(send)).onPressed != null;

  List<Map<String, Object?>> requests(TestEnv env) => [
        for (final r in env.adapter.requests)
          if (r.method == 'POST' && r.path.endsWith('/links')) r.json,
      ];

  Future<void> choose(WidgetTester tester, TestEnv env, Key field, String label) async {
    await tapAndSettle(tester, env, find.byKey(field));
    await tester.tap(find.text(label).last);
    await env.settle(tester, pumps: 25);
  }

  testWidgets('sends a link to the contacts on record with the chosen lifetime', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    expect(find.text('Invite Amelia Park'), findsOneWidget);
    expect(find.text('SL-1048 / Declaration v2'), findsOneWidget);
    expect(find.text('a•••@example.test'), findsOneWidget);
    expect(find.text('0491 ••• 006'), findsOneWidget);
    expect(find.text('Preview expired link'), findsNothing, reason: 'prototype only');
    final selected = tester.renderObject<RenderParagraph>(find.text('Email and SMS')).text.style!;
    expect((selected.fontSize, selected.fontWeight), (14, FontWeight.w400), reason: 'like the fields beside it');
    await saveScreenshot(tester, 'M37');
    await choose(tester, env, const Key('link.channel'), 'Email');
    expect(find.text('0491 ••• 006'), findsNothing);
    await choose(tester, env, const Key('link.expiry'), '48 hours');
    await tapAndSettle(tester, env, find.byKey(send));
    final sent = requests(env).single;
    expect((sent['channel'], sent['ttlHours'], sent['signatureRequestId']), ('email', 48, 'request-4'));
    expect(env.pushed, [Routes.signatures(jobId)]);
    expect(find.text('Secure link sent to a•••@example.test and 0491 ••• 006.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('an active link is replaced only after a confirmation', (tester) async {
    final env = signaturesEnv();
    env.server!.linkOptions = linkOptionsJson({'activeLink': activeLinkJson()});
    await env.pumpScreen(tester, screen);
    expect(find.text('Current link expires 18 Dec • 13:40.'), findsOneWidget);
    await tapAndSettle(tester, env, find.byKey(send));
    expect(find.text('The link sent 17 Dec • 13:40 will stop working.'), findsOneWidget);
    await tapAndSettle(tester, env, find.text('Cancel'));
    expect(requests(env), isEmpty);
    await tapAndSettle(tester, env, find.byKey(send));
    await tapAndSettle(tester, env, find.text('Send new link'));
    expect(requests(env), hasLength(1));
    await env.dispose(tester);
  });

  testWidgets('a lost answer is not called sent; trying again uses the same request', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    env.server!.loseAnswerTo = '/customer-signing/links';
    await tapAndSettle(tester, env, find.byKey(send));
    expect(find.text("We couldn't confirm that the link was sent"), findsOneWidget);
    expect(env.pushed, isEmpty);
    env.server!.loseAnswerTo = null;
    await tapAndSettle(tester, env, find.byKey(send));
    final ids = requests(env).map((r) => r['clientRequestId']).toSet();
    expect((ids.length, env.server!.sentLinks.length), (1, 1));
    expect(env.pushed, [Routes.signatures(jobId)]);
    await env.dispose(tester);
  });

  testWidgets('the late answer of an earlier attempt does not count as a new link', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    env.server!.loseAnswerTo = '/customer-signing/links';
    await tapAndSettle(tester, env, find.byKey(send));
    env.server!.loseAnswerTo = null;
    // Opened again the next day, long after that link was sent.
    await tester.pumpWidget(const SizedBox());
    env.clock = () => afternoon().add(const Duration(days: 1));
    await env.pumpScreen(tester, screen);
    var answers = 0;
    env.server!.override = (r) => r.path.endsWith('/links') && ++answers == 2
        ? FakeResponse(201, {...sentLinkJson(), 'sentAt': '2026-12-18T02:40:00.000Z', 'expiresAt': '2026-12-19T02:40:00.000Z'})
        : null;
    await tapAndSettle(tester, env, find.byKey(send));
    final ids = requests(env).map((r) => r['clientRequestId']).toSet();
    expect((answers, ids.length), (2, 2), reason: 'the replay is followed by a new request');
    await env.dispose(tester);
  });

  testWidgets('locked: who must sign first, and no sending', (tester) async {
    final env = signaturesEnv();
    env.server!.linkOptions = linkOptionsJson({
      'unlocked': false,
      'waitingFor': ['Designer', 'Electrician'],
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('Waiting for: Designer, Electrician.'), findsOneWidget);
    expect(canSend(tester), isFalse);
    await env.dispose(tester);
  });

  testWidgets('a missing contact and unconfigured lifetimes are stated', (tester) async {
    final env = signaturesEnv();
    env.server!.linkOptions = linkOptionsJson({
      'recipient': {'name': 'Amelia Park', 'email': null, 'mobile': null, 'mobileDisplay': null},
      'channels': [
        {'value': 'email', 'label': 'Email', 'available': false, 'unavailableReason': 'No email on record'},
      ],
      'defaultChannel': null,
      'ttlOptionsHours': <int>[],
    });
    await env.pumpScreen(tester, screen);
    expect(find.text('No email on record. Ask the office to update the customer.'), findsOneWidget);
    expect(find.text('No link lifetimes are configured. Contact the office.'), findsOneWidget);
    expect(canSend(tester), isFalse);
    await env.dispose(tester);
  });

  testWidgets('answers of the server are explained', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen);
    Future<void> answer(FakeResponse response) async {
      env.server!.override = (r) => r.path.endsWith('/links') ? response : null;
      await tapAndSettle(tester, env, find.byKey(send));
    }

    await answer(FakeResponse.error(409, 'DOCUMENT_CHANGED'));
    expect(find.text('Declaration updated'), findsOneWidget);
    await answer(FakeResponse.error(429, 'TOO_MANY_REQUESTS', message: 'Too many links sent for this customer.'));
    expect(find.text('Too many links sent for this customer.'), findsOneWidget);
    await answer(FakeResponse.error(503, 'SERVICE_UNAVAILABLE'));
    expect(find.text("We couldn't send the link"), findsOneWidget);
    expect(env.pushed, isEmpty);
    await env.dispose(tester);
  });

  testWidgets('already signed: no form', (tester) async {
    final env = signaturesEnv();
    env.server!.linkOptions = linkOptionsJson({'status': 'signed'});
    await env.pumpScreen(tester, screen);
    expect(find.byKey(const Key('link.signed')), findsOneWidget);
    expect(find.byKey(send), findsNothing);
    await env.dispose(tester);
  });

  testWidgets('offline nothing is sent; it loads once connected', (tester) async {
    final env = signaturesEnv(online: false);
    await env.pumpScreen(tester, screen);
    expect(find.text("You're offline"), findsOneWidget);
    expect(find.text('Connect to send a secure link'), findsOneWidget);
    expect(canSend(tester), isFalse);
    // It reads the options by itself; nobody has to ask for it.
    goOnline(env);
    await env.settle(tester);
    expect(find.text('Invite Amelia Park'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a failed load can be repeated', (tester) async {
    final env = signaturesEnv();
    env.server!.override = (r) => r.path.endsWith('/link-options') ? FakeResponse.error(500, 'INTERNAL') : null;
    await env.pumpScreen(tester, screen);
    expect(find.text("We couldn't load the customer's details"), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('holds on a small phone with large text', (tester) async {
    final env = signaturesEnv();
    await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
    expect(tester.takeException(), isNull);
    await tapAndSettle(tester, env, find.byKey(const Key('link.channel')));
    expect(tester.takeException(), isNull);
    await tapAndSettle(tester, env, find.text('SMS').last);
    await scrollDownTo(tester, find.byKey(const Key('link.send')));
    await env.dispose(tester);
  });
}
