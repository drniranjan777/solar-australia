import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/platform/device_auth.dart';
import 'package:solara_field/core/routing/app_router.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/signing/customer_mode.dart';
import 'package:solara_field/core/signing/signing_models.dart';
import 'package:solara_field/core/storage/token_store.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/customer_signing/application/customer_flow.dart';
import 'package:solara_field/features/customer_signing/presentation/review_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';

const String request = 'request-4';

/// M19, M20, M21, M39, M40, M41 and M54 in the whole app, so the lock of
/// Customer mode and the router take part.
void main() {
  setUpAll(loadAppFonts);

  Finder byKey(String value) => find.byKey(Key(value));

  String path(WidgetTester tester, TestEnv env) =>
      env.container(tester).read(appRouterProvider).routerDelegate.currentConfiguration.uri.path;

  CustomerModeState mode(WidgetTester tester, TestEnv env) => env.container(tester).read(customerModeProvider);

  Future<void> handOver(WidgetTester tester, TestEnv env, {Size size = const Size(375, 812), double scale = 1}) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    tester.platformDispatcher.textScaleFactorTestValue = scale;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    await env.pumpApp(tester);
    await env.resolve(
      tester,
      env.container(tester).read(customerModeProvider.notifier).start(jobId: jobId, requestId: request),
    );
    // The page transition has to end, or a leaving page is found as well.
    await env.settle(tester, pumps: 40);
  }

  /// Scrolls to a control that is not built yet because it is far off screen.
  Future<void> reveal(WidgetTester tester, String target) async {
    final scroll = tester.state<ScrollableState>(
      find.descendant(of: find.byType(CustomScrollView), matching: find.byType(Scrollable)).first,
    );
    // The length of the page is an estimate until its end was built.
    for (var step = 0; byKey(target).evaluate().isEmpty && step < 30; step++) {
      scroll.position.jumpTo(math.min(step * 150, scroll.position.maxScrollExtent));
      await tester.pump();
    }
  }

  Future<void> tap(WidgetTester tester, TestEnv env, String on) async {
    await reveal(tester, on);
    await tapAndSettle(tester, env, byKey(on));
    await env.settle(tester, pumps: 20);
  }

  /// Closes the database with the fake clock running: the streams of the app
  /// shell still have timers to finish.
  Future<void> finish(WidgetTester tester, TestEnv env) async {
    await tester.pumpWidget(const SizedBox());
    await env.settle(tester);
    await env.resolve(tester, env.db.close());
  }

  bool enabled(WidgetTester tester, String button) => tester.widget<PrimaryButton>(byKey(button)).onPressed != null;

  Future<void> signAndConfirm(WidgetTester tester, TestEnv env, {bool draw = true}) async {
    if (draw) {
      await reveal(tester, 'signature.pad');
      await env.drawSignature(tester);
      await tap(tester, env, 'customer.consent');
    }
    await reveal(tester, 'customer.confirm');
    await tapAndSettle(tester, env, byKey('customer.confirm'));
    // The PNG is drawn outside the fake clock.
    for (var i = 0; i < 100 && tester.any(find.byType(CircularProgressIndicator)); i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 10)));
      await tester.pump(const Duration(milliseconds: 20));
    }
    await env.settle(tester, pumps: 40);
  }

  Future<void> chooseReason(WidgetTester tester, TestEnv env, String label) async {
    await tap(tester, env, 'change.reason');
    await tester.tap(find.text(label).last);
    await env.settle(tester, pumps: 30);
  }

  Map<String, Object?> declarationWith(Map<String, Object?> changes) =>
      {...signingViewJson()['declaration']! as Map<String, Object?>, ...changes};

  group('rules', () {
    FlowReady ready(Map<String, Object?> json, {bool changed = false}) =>
        FlowReady(SigningView.fromJson(signingViewJson(json)), changed: changed);

    test('the state of the session decides which step is shown', () {
      expect(stepFor(ready({}), CustomerStep.sign), CustomerStep.sign);
      expect(stepFor(ready({}), CustomerStep.change), CustomerStep.change);
      expect(stepFor(ready({}), CustomerStep.complete), CustomerStep.review);
      expect(stepFor(ready({'locked': true}), CustomerStep.sign), CustomerStep.review);
      expect(stepFor(ready({'declaration': null}), CustomerStep.sign), CustomerStep.review);
      expect(stepFor(ready({}, changed: true), CustomerStep.sign), CustomerStep.review);
      expect(stepFor(const FlowSigned(), CustomerStep.sign), CustomerStep.complete);
      expect(stepFor(const FlowUnavailable(UnavailableReason.expired), CustomerStep.review), CustomerStep.unavailable);
      expect(stepFor(FlowFailed(ApiError.offline()), CustomerStep.change), CustomerStep.change);
    });

    test('the installation date is a calendar day, not a moment', () {
      expect(installedDate('2026-12-17'), '17 Dec 2026');
      expect(installedDate(null), isNull);
      expect(installedDate('soon'), isNull);
    });

    test('consent never comes ticked and goes with the drawing', () {
      final draft = SignatureDraft();
      expect(draft.consent, isFalse);
      draft
        ..consent = true
        ..reset();
      expect(draft.consent, isFalse);
      draft.dispose();
    });
  });

  testWidgets('M19 shows the record and the published declaration, and no staff navigation', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    expect(path(tester, env), Routes.customerReview(request));
    for (final text in [
      'Review your installation', 'Prepared by Bayline Solar', 'Linden Road solar', 'Amelia Park', //
      '18 Linden Rd, Brighton', '11 kW', '30 kWh', '17 Dec 2026', 'Declaration • v2',
      'Test customer declaration wording.', 'Wording v1', 'Secure link',
    ]) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.text('Document hash ${'b' * 64}'), findsOneWidget);
    expect(find.byType(FootNav), findsNothing);
    expect(find.byTooltip('Back'), findsNothing);
    await saveScreenshot(tester, 'M19');

    expect(find.textContaining('Test privacy notice.'), findsNothing);
    await tap(tester, env, 'customer.privacy');
    expect(find.textContaining('Test privacy notice.'), findsOneWidget);

    // No way out to staff screens.
    env.container(tester).read(appRouterProvider).go(Routes.home);
    await env.settle(tester, pumps: 30);
    expect(path(tester, env), Routes.customerReview(request));
    await tester.binding.handlePopRoute();
    await env.settle(tester);
    expect(byKey('customer.continue'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('M19 opens the full declaration and comes back', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.document');
    expect(find.bySemanticsLabel('Declaration, page 1 of 2'), findsOneWidget);
    await tester.tap(find.byTooltip('Back to summary'));
    await env.settle(tester);
    expect(find.text('Review your installation'), findsOneWidget);
    expect(env.pdf.openCount, 0);

    env.server!.override = (r) => r.path.endsWith('/document') ? const FakeResponse.offline() : null;
    await tap(tester, env, 'customer.document');
    expect(byKey('customer.documentError'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('M19 hides storage of a PV-only job and shows missing values as such', (tester) async {
    final env = jobsEnv();
    env.server!.signingView = signingViewJson({'storageKwh': null, 'hasStorage': false, 'installationDate': null});
    await handOver(tester, env);
    expect(find.text('Storage'), findsNothing);
    expect(find.text('Not recorded'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('M19 says when a capacity of the installation is not entered', (tester) async {
    final env = jobsEnv();
    env.server!.signingView = signingViewJson({'solarKw': null, 'storageKwh': null});
    await handOver(tester, env);
    expect(find.text('Solar'), findsOneWidget);
    expect(find.text('Storage'), findsOneWidget);
    expect(find.text('Capacity not entered'), findsNWidgets(2));
    await finish(tester, env);
  });

  testWidgets('M19 while professionals still have to sign: readable, not signable', (tester) async {
    final env = jobsEnv();
    env.server!.signingView = signingViewJson({'locked': true});
    await handOver(tester, env);
    expect(byKey('customer.locked'), findsOneWidget);
    await tester.scrollUntilVisible(byKey('customer.continue'), 120, scrollable: find.byType(Scrollable).first);
    expect(enabled(tester, 'customer.continue'), isFalse);
    env.container(tester).read(appRouterProvider).go(Routes.customerReview(request, step: 'sign'));
    await env.settle(tester, pumps: 30);
    expect(path(tester, env), Routes.customerReview(request));
    expect(byKey('signature.pad'), findsNothing);
    await finish(tester, env);
  });

  testWidgets('M19 without published wording cannot be signed', (tester) async {
    final env = jobsEnv();
    env.server!.signingView = signingViewJson({'declaration': null});
    await handOver(tester, env);
    expect(byKey('customer.noDeclaration'), findsOneWidget);
    expect(enabled(tester, 'customer.continue'), isFalse);
    await finish(tester, env);
  });

  testWidgets('M19 without a connection says so and loads when it is back', (tester) async {
    final env = jobsEnv();
    env.server!.override =
        (r) => r.path.endsWith('/signing/${FakeFieldServer.signingToken}') ? const FakeResponse.offline() : null;
    await handOver(tester, env);
    expect(find.text('No connection. Hand the device back to your installer.'), findsOneWidget);
    env.server!.override = null;
    await tap(tester, env, 'customer.retry');
    expect(find.text('Review your installation'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('M19 closed by the customer leaves nothing on screen', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.close');
    expect(path(tester, env), Routes.customerReview(request, step: 'closed'));
    expect(find.text('Session closed'), findsOneWidget);
    expect(find.textContaining('Amelia'), findsNothing);
    expect(byKey('closed.requestSent'), findsNothing);
    expect(env.server!.signingClosed, isTrue);
    await finish(tester, env);
  });

  testWidgets('M20 signs the version shown and M21 confirms it', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    expect(path(tester, env), Routes.customerReview(request, step: 'sign'));
    expect(find.text('Amelia Park'), findsOneWidget);
    expect(find.text('Linden Road solar / Declaration v2'), findsOneWidget);
    expect(find.text('Test customer consent wording.'), findsOneWidget);
    expect(find.text('17 December 2026 • 09:05 AEDT'), findsOneWidget);
    expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isFalse, reason: 'never ticked in advance');
    await env.drawSignature(tester);
    expect(enabled(tester, 'customer.confirm'), isFalse, reason: 'no consent');
    await tap(tester, env, 'customer.consent');
    expect(enabled(tester, 'customer.confirm'), isTrue);
    await saveScreenshot(tester, 'M20');

    await signAndConfirm(tester, env, draw: false);
    final sent = env.server!.customerSignature!;
    expect((sent['consent'], sent['consentTextVersion'], sent['documentHash']), (true, 5, 'b' * 64));
    expect(path(tester, env), Routes.customerReview(request, step: 'complete'));
    for (final text in ['Thank you, Amelia', 'SL-1048', '13:49 AEDT', 'v2', 'a•••@example.test']) {
      expect(find.text(text), findsOneWidget, reason: text);
    }
    expect(find.textContaining('18 Linden'), findsNothing);
    await saveScreenshot(tester, 'M21');
    await tap(tester, env, 'customer.close');
    expect(find.text('Session closed'), findsOneWidget);
    expect(find.text('SL-1048'), findsNothing);
    expect(env.screenProtection.on, isTrue);
    await tap(tester, env, 'return.device');
    expect(env.screenProtection.on, isFalse, reason: 'staff screens are not protected');
    await finish(tester, env);
  });

  testWidgets('M20 keeps the drawing for "Review details"', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    await env.drawSignature(tester);
    await tap(tester, env, 'customer.consent');
    await tap(tester, env, 'customer.review');
    expect(find.text('Review your installation'), findsOneWidget);
    await tap(tester, env, 'customer.continue');
    expect(enabled(tester, 'customer.confirm'), isTrue);
    await finish(tester, env);
  });

  testWidgets('M40 after Clear: back with an empty pad and no consent', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    await env.drawSignature(tester);
    await tap(tester, env, 'customer.consent');
    await tap(tester, env, 'signature.clear');
    expect(find.text('Sign again'), findsOneWidget);
    expect(find.text('SL-1048 / Declaration v2'), findsOneWidget);
    expect(find.text('Secure link'), findsOneWidget);
    await saveScreenshot(tester, 'M40');
    await tap(tester, env, 'signature.return');
    expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isFalse);
    expect(enabled(tester, 'customer.confirm'), isFalse);
    expect(env.server!.customerSignature, isNull);
    await finish(tester, env);
  });

  testWidgets('M20 says when there is too little ink', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    await tester.tapAt(tester.getCenter(byKey('signature.pad')));
    await tap(tester, env, 'customer.consent');
    expect(find.textContaining('Your signature is too short.'), findsOneWidget);
    expect(enabled(tester, 'customer.confirm'), isFalse);
    await finish(tester, env);
  });

  testWidgets('M20 without a connection keeps the drawing for another try', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    env.server!.override = (r) => r.path.endsWith('/signature') ? const FakeResponse.offline() : null;
    await signAndConfirm(tester, env);
    expect(byKey('customer.signError'), findsOneWidget);
    expect(enabled(tester, 'customer.confirm'), isTrue);
    env.server!.override = null;
    await signAndConfirm(tester, env, draw: false);
    expect(find.text('Thank you, Amelia'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('a signature whose answer was lost counts and is not asked for again', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    env.server!.loseAnswerTo = '/signature';
    await signAndConfirm(tester, env);
    expect(find.text("Your signature wasn't confirmed"), findsOneWidget);
    env.server!.loseAnswerTo = null;
    await signAndConfirm(tester, env, draw: false);
    expect(path(tester, env), Routes.customerReview(request, step: 'complete'));
    expect(byKey('customer.noReceipt'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('a lost answer that cannot be checked is not called expired', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    env.server!.loseAnswerTo = '/signature';
    await signAndConfirm(tester, env);
    env.server!
      ..loseAnswerTo = null
      ..override = (r) =>
          r.method == 'GET' && r.path.contains('/signing/') ? const FakeResponse.offline() : null;
    await signAndConfirm(tester, env, draw: false);
    expect(path(tester, env), Routes.customerReview(request, step: 'unavailable'));
    expect(find.text('We could not confirm whether your signature was received'), findsOneWidget);
    expect(find.text('This session has expired'), findsNothing);

    await tap(tester, env, 'customer.checkAgain');
    expect(find.text('We could not confirm whether your signature was received'), findsOneWidget);
    env.server!.override = null;
    await tap(tester, env, 'customer.checkAgain');
    expect(path(tester, env), Routes.customerReview(request, step: 'complete'));
    await finish(tester, env);
  });

  testWidgets('a session restored without credentials keeps the lock', (tester) async {
    final env = jobsEnv(online: false);
    await env.completeDeviceSetup();
    await env.storeSession();
    final stored = (await TokenStore(env.secure).read())!;
    await TokenStore(env.secure).write(StoredSession(
      accessToken: stored.accessToken,
      accessTokenExpiresAt: DateTime.now().toUtc().add(const Duration(minutes: 15)),
      refreshToken: stored.refreshToken,
      userId: stored.userId,
      companyId: stored.companyId,
      rememberMe: true,
      lastRefreshedAt: DateTime.now().toUtc().subtract(const Duration(hours: 100)),
    ));
    const lock = 'customer_mode.v1';
    await env.prefs.write(lock, '{"jobId":"$jobId","requestId":"$request"}');
    await tester.pumpWidget(env.wrapApp());
    await env.settle(tester, pumps: 40);
    expect(env.authState(tester), isA<AuthSignedOut>());
    expect(path(tester, env), Routes.signIn);

    goOnline(env);
    await env.settle(tester, pumps: 60);
    expect(env.authState(tester), isA<AuthSignedIn>());
    expect(mode(tester, env), isA<CustomerModeLocked>());
    expect(path(tester, env), Routes.customerReview(request, step: 'closed'));
    expect(await env.prefs.read(lock), isNotNull);
    await finish(tester, env);
  });

  testWidgets('signing in with credentials releases the lock', (tester) async {
    final env = jobsEnv();
    await env.completeDeviceSetup();
    await env.prefs.write('customer_mode.v1', '{"jobId":"$jobId","requestId":"$request"}');
    env.server!.override = (r) => r.path == '/auth/login' ? FakeResponse(200, authenticatedJson()) : null;
    await tester.pumpWidget(env.wrapApp());
    await env.settle(tester, pumps: 40);
    expect(mode(tester, env), isA<CustomerModeLocked>());
    expect(path(tester, env), Routes.signIn);
    await env.resolve(
      tester,
      env.container(tester).read(authControllerProvider.notifier).signIn(login: 'a@b.test', password: 'x', rememberMe: true),
    );
    await env.settle(tester, pumps: 40);
    expect(mode(tester, env), isA<CustomerModeOff>());
    expect(await env.prefs.read('customer_mode.v1'), isNull);
    expect(path(tester, env), Routes.home);
    await finish(tester, env);
  });

  testWidgets('a refused signature shows the reason', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    env.server!.override = (r) => r.path.endsWith('/signature')
        ? FakeResponse.error(422, 'SIGNATURE_TOO_SMALL', message: 'Draw a larger signature.')
        : null;
    await signAndConfirm(tester, env);
    expect(find.text("Your signature wasn't sent"), findsOneWidget);
    expect(find.text('Draw a larger signature.'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('a changed record stops the signature and shows the new version', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    env.server!.signingView = signingViewJson({
      'declaration': declarationWith({'version': 3, 'documentHash': 'c' * 64, 'summaryText': 'Third version.'}),
    });
    await signAndConfirm(tester, env);
    expect(env.server!.customerSignature, isNull);
    expect(path(tester, env), Routes.customerReview(request));
    expect(byKey('customer.changed'), findsOneWidget);
    expect(find.text('Third version.'), findsOneWidget);
    await tap(tester, env, 'customer.continue');
    expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isFalse);
    expect(enabled(tester, 'customer.confirm'), isFalse, reason: 'the old drawing is gone');
    await signAndConfirm(tester, env);
    expect(env.server!.customerSignature!['documentHash'], 'c' * 64);
    await finish(tester, env);
  });

  testWidgets('M54 when the change withdrew the session', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    env.server!.override = (r) => r.path.contains('/signing/') ? FakeResponse.error(409, 'DOCUMENT_CHANGED') : null;
    await signAndConfirm(tester, env);
    expect(path(tester, env), Routes.customerReview(request, step: 'unavailable'));
    expect(find.text('This record has changed'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('M54 for an expired session names nothing and leads the installer back', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    env.server!.override = (r) => r.path.contains('/signing/') ? FakeResponse.error(410, 'LINK_EXPIRED') : null;
    await signAndConfirm(tester, env);
    expect(find.text('This session has expired'), findsOneWidget);
    expect(find.textContaining('Amelia'), findsNothing);
    expect(find.textContaining('Bayline'), findsNothing);
    await saveScreenshot(tester, 'M54');
    await tap(tester, env, 'return.device');
    expect(mode(tester, env), isA<CustomerModeOff>());
    expect(path(tester, env), Routes.signatures(jobId));
    await finish(tester, env);
  });

  testWidgets('M39 checks the form, sends it and closes the session', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.incorrect');
    expect(path(tester, env), Routes.customerReview(request, step: 'change'));
    await tap(tester, env, 'change.send');
    expect(find.text('Choose what looks wrong.'), findsOneWidget);
    await chooseReason(tester, env, 'Something else');
    expect(find.text('Tell us what needs to change.'), findsOneWidget);
    await tester.enterText(byKey('change.comment'), 'Please check the battery capacity.');
    await env.settle(tester);
    await saveScreenshot(tester, 'M39');
    await tap(tester, env, 'change.send');
    expect(env.server!.decline, {'reasonCode': 'other', 'comment': 'Please check the battery capacity.'});
    expect(env.server!.customerSignature, isNull);
    expect(byKey('closed.requestSent'), findsOneWidget);
    await saveScreenshot(tester, 'M41');
    await finish(tester, env);
  });

  testWidgets('M39 goes back to the summary; a comment is optional for a named reason', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.incorrect');
    await tap(tester, env, 'change.back');
    expect(find.text('Review your installation'), findsOneWidget);
    await tap(tester, env, 'customer.incorrect');
    await chooseReason(tester, env, 'My details');
    await tap(tester, env, 'change.send');
    expect(env.server!.decline, {'reasonCode': 'customer_details'});
    await finish(tester, env);
  });

  testWidgets('M39 without a connection keeps the input; a lost answer is found out', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.incorrect');
    await chooseReason(tester, env, 'My details');
    await tester.enterText(byKey('change.comment'), 'Wrong spelling');
    env.server!.loseAnswerTo = '/decline';
    await tap(tester, env, 'change.send');
    expect(byKey('change.error'), findsOneWidget);
    expect(find.text('Wrong spelling'), findsOneWidget);
    env.server!.loseAnswerTo = null;
    await tap(tester, env, 'change.send');
    expect(byKey('closed.requestSent'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('the session ends after idling; typing counts as use', (tester) async {
    final env = jobsEnv();
    var now = morning();
    env.clock = () => now;
    await handOver(tester, env);
    await tap(tester, env, 'customer.incorrect');

    Future<void> wait(Duration time) async {
      now = now.add(time);
      await tester.pump(time);
    }

    CustomerSession? session() => (mode(tester, env) as CustomerModeLocked).session;
    await wait(const Duration(minutes: 4));
    await tester.enterText(byKey('change.comment'), 'Still writing');
    await tester.pump();
    await wait(const Duration(minutes: 4));
    expect(session(), isNotNull);
    await wait(const Duration(minutes: 1, seconds: 1));
    expect(session(), isNull);
    await env.settle(tester, pumps: 40);
    expect(find.text('Session closed'), findsOneWidget);
    expect(find.text('Still writing'), findsNothing);
    await finish(tester, env);
  });

  testWidgets('M21 closes by itself after two minutes', (tester) async {
    final env = jobsEnv();
    var now = morning();
    env.clock = () => now;
    await handOver(tester, env);
    await tap(tester, env, 'customer.continue');
    await signAndConfirm(tester, env);
    now = now.add(const Duration(minutes: 2, seconds: 1));
    await tester.pump(const Duration(minutes: 2, seconds: 1));
    await env.settle(tester, pumps: 40);
    expect(find.text('Session closed'), findsOneWidget);
    await finish(tester, env);
  });

  testWidgets('M41 lets only the installer back, to the signatures of the job', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env);
    await tap(tester, env, 'customer.close');
    env.deviceAuth.result = DeviceAuthResult.failed;
    await tap(tester, env, 'return.device');
    expect(find.textContaining("Your identity wasn't confirmed."), findsOneWidget);
    expect(mode(tester, env), isA<CustomerModeLocked>());

    await tap(tester, env, 'return.unlock');
    expect(find.text('Enter your password.'), findsOneWidget);
    await tester.enterText(byKey('return.password'), 'wrong');
    await tap(tester, env, 'return.unlock');
    expect(mode(tester, env), isA<CustomerModeLocked>());
    expect(tester.widget<TextField>(byKey('return.password')).controller!.text, isEmpty);

    env.server!.override = (r) => r.path.endsWith('/password/confirm') ? const FakeResponse.offline() : null;
    await tester.enterText(byKey('return.password'), env.server!.password);
    await tap(tester, env, 'return.unlock');
    expect(find.textContaining('only be checked with a connection'), findsOneWidget);

    env.server!.override = null;
    await tester.enterText(byKey('return.password'), env.server!.password);
    await tap(tester, env, 'return.unlock');
    expect(mode(tester, env), isA<CustomerModeOff>());
    expect(path(tester, env), Routes.signatures(jobId));
    await finish(tester, env);
  });

  testWidgets('M41 offers the password when the phone cannot confirm', (tester) async {
    for (final (result, text) in [
      (DeviceAuthResult.unavailable, 'has no fingerprint'),
      (DeviceAuthResult.lockedOut, 'Too many attempts.'),
    ]) {
      final env = jobsEnv();
      await handOver(tester, env);
      await tap(tester, env, 'customer.close');
      env.deviceAuth.result = result;
      await tap(tester, env, 'return.device');
      expect(find.textContaining(text), findsOneWidget);
      expect(byKey('return.password'), findsOneWidget);
      await finish(tester, env);
    }
  });

  testWidgets('every screen holds on a small phone with large text', (tester) async {
    final env = jobsEnv();
    await handOver(tester, env, size: smallPhone, scale: 2);
    expect(MediaQuery.textScalerOf(tester.element(find.byType(BrandHeader))).scale(10), greaterThan(10));
    expect(tester.takeException(), isNull);
    await tap(tester, env, 'customer.incorrect');
    await chooseReason(tester, env, 'Something else');
    await tap(tester, env, 'change.send');
    expect(tester.takeException(), isNull);
    await tap(tester, env, 'change.back');
    await tap(tester, env, 'customer.continue');
    await reveal(tester, 'signature.pad');
    await env.drawSignature(tester);
    await tap(tester, env, 'signature.clear');
    expect(tester.takeException(), isNull);
    await tap(tester, env, 'signature.return');
    await signAndConfirm(tester, env);
    expect(find.text('Thank you, Amelia'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tap(tester, env, 'customer.close');
    env.deviceAuth.result = DeviceAuthResult.unavailable;
    await tap(tester, env, 'return.device');
    await reveal(tester, 'return.unlock');
    expect(byKey('return.unlock'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await finish(tester, env);
  });

  testWidgets('touch targets and labels meet the guidelines', (tester) async {
    final handle = tester.ensureSemantics();
    final env = jobsEnv();
    await handOver(tester, env);
    for (final step in [null, 'customer.incorrect', 'change.back', 'customer.continue']) {
      if (step != null) await tap(tester, env, step);
      await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
      await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    }
    await finish(tester, env);
    handle.dispose();
  });
}
