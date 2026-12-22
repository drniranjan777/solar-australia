import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:solara_field/core/theme/app_theme.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/auth/presentation/activate_account_screen.dart';

import '../../support/fakes.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';

Map<String, Object?> _terms({String id = 'terms-1', int version = 3, String audience = 'all', bool accepted = false}) => {
      'id': id,
      'kind': 'terms_of_use',
      'kindLabel': 'Terms of use',
      'audience': audience,
      'title': 'Test terms',
      'versionNo': version,
      'body': 'Exact test wording, version $version.',
      'bodySha256': '$version' * 64,
      'effectiveFrom': '2026-12-01T00:00:00Z',
      'publishedAt': '2026-12-01T00:00:00Z',
      'accepted': accepted,
      'acceptedAt': null,
    };

Map<String, Object?> _status(List<Map<String, Object?>> documents) =>
    {'required': false, 'enforced': false, 'documents': documents};

Map<String, Object?> _invitation(List<Map<String, Object?>> documents, {bool existingAccount = false}) => {
      'kind': 'company',
      'firstName': 'Leo',
      'lastName': 'Chen',
      'companyName': 'Bayline Solar',
      'roleNames': ['Installer'],
      'expiresAt': '2026-12-20T09:00:00Z',
      'loginAccess': 'web_and_mobile',
      'codeChannel': 'email',
      'requiresMfa': false,
      'existingAccount': existingAccount,
      if (documents.isNotEmpty) 'terms': {'documents': documents, 'required': true},
    };

/// M32 — accepting the published terms while activating.
void main() {
  setUpAll(loadAppFonts);

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 30));
    }
  }

  Future<void> pump(
    WidgetTester tester,
    TestEnv env, {
    String? token,
    Size size = const Size(400, 1600),
    double textScale = 1,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    final router = GoRouter(
      initialLocation: '/activate',
      routes: [
        GoRoute(path: '/activate', builder: (_, _) => ActivateAccountScreen(token: token)),
        GoRoute(path: '/:rest(.*)', builder: (_, _) => const Scaffold(body: SizedBox(key: Key('test.otherRoute')))),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      overrides: env.overrides,
      retry: (_, _) => null,
      child: MaterialApp.router(
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light(),
        routerConfig: router,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)),
          child: child!,
        ),
      ),
    ));
    await settle(tester);
  }

  Future<void> tap(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await settle(tester);
  }

  Future<void> fill(WidgetTester tester) async {
    await tester.enterText(find.byKey(const Key('activate.code')), '472039');
    await tester.enterText(find.byKey(const Key('activate.password')), 'harbour-lights-2026');
    await tester.enterText(find.byKey(const Key('activate.confirm')), 'harbour-lights-2026');
  }

  testWidgets('link mode shows the exact text; nothing is ticked, and nothing is sent before it is', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (r) => switch (r.path) {
          '/auth/invitations/accept' => FakeResponse(201, authenticatedJson(firstRun: true)),
          '/auth/terms' => FakeResponse(200, _status([_terms(accepted: true)])),
          _ => FakeResponse(200, _invitation([_terms(), _terms(id: 'office', audience: 'company_users')])),
        };
    await pump(tester, env, token: 'tok-1');
    expect(find.text('Exact test wording, version 3.'), findsOneWidget, reason: 'web portal terms are not shown');
    expect(find.text('Document hash ${'3' * 64}'), findsOneWidget);
    await saveScreenshot(tester, 'M32-terms');

    await fill(tester);
    await tap(tester, 'activate.submit');
    expect(find.text('Tick the box to accept the terms of use.'), findsOneWidget);
    expect(env.adapter.to('/auth/invitations/accept'), isEmpty);

    await tap(tester, 'activate.accept.terms-1');
    await tap(tester, 'activate.submit');
    expect(env.adapter.to('/auth/invitations/accept').single.json['acceptTerms'], [
      {'documentId': 'terms-1', 'bodySha256': '3' * 64},
    ]);
    expect(env.authState(tester), isA<AuthSignedIn>());
    await env.dispose(tester);
  });

  testWidgets('terms published meanwhile are read and ticked again', (tester) async {
    final env = TestEnv();
    var version = 3;
    env.adapter.handler = (r) => r.path == '/auth/invitations/accept'
        ? FakeResponse.error(409, 'TERMS_CHANGED')
        : FakeResponse(200, _invitation([_terms(version: version)]));
    await pump(tester, env, token: 'tok-1');
    await fill(tester);
    await tap(tester, 'activate.accept.terms-1');
    version = 4;
    await tap(tester, 'activate.submit');
    expect(find.text('Exact test wording, version 4.'), findsOneWidget);
    expect(find.text('The terms were updated. Read the current version and accept it.'), findsOneWidget);
    await tap(tester, 'activate.submit');
    expect(env.adapter.to('/auth/invitations/accept'), hasLength(1), reason: 'the new version is not ticked');
    expect(env.authState(tester), isNot(isA<AuthSignedIn>()));
    await env.dispose(tester);
  });

  // Without the link the terms are not known beforehand, and `Me.terms` is
  // always empty for field sessions, so they follow the activation.
  testWidgets('manual mode asks for the terms after the activation', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (r) => switch (r.path) {
          '/auth/invitations/accept' => FakeResponse(201, authenticatedJson(firstRun: true)),
          '/auth/terms' => FakeResponse(200, _status([_terms()])),
          '/auth/terms/accept' => FakeResponse(200, _status([_terms(accepted: true)])),
          _ => const FakeResponse(204),
        };
    await pump(tester, env);
    await tester.enterText(find.byKey(const Key('activate.login')), '0412 345 678');
    await fill(tester);
    await tap(tester, 'activate.submit');
    expect(find.text('One last step'), findsOneWidget);
    expect(env.authState(tester), isNot(isA<AuthSignedIn>()));

    await tap(tester, 'activate.acceptTerms');
    expect(env.adapter.to('/auth/terms/accept'), isEmpty);
    await tap(tester, 'activate.accept.terms-1');
    await tap(tester, 'activate.acceptTerms');
    final body = env.adapter.to('/auth/terms/accept').single.json;
    expect(body['documents'], [
      {'documentId': 'terms-1', 'bodySha256': '3' * 64},
    ]);
    expect(body['clientRequestId'], isNotEmpty);
    expect(env.authState(tester), isA<AuthSignedIn>());
    await env.dispose(tester);
  });

  testWidgets('declining the terms signs out', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (r) => switch (r.path) {
          '/auth/invitations/accept' => FakeResponse(201, authenticatedJson(firstRun: true)),
          '/auth/terms' => FakeResponse(200, _status([_terms()])),
          _ => const FakeResponse(204),
        };
    await pump(tester, env);
    await tester.enterText(find.byKey(const Key('activate.login')), 'leo@bayline.example');
    await fill(tester);
    await tap(tester, 'activate.submit');
    await tester.tap(find.text('Sign out'));
    await settle(tester);
    expect(env.adapter.to('/auth/logout'), hasLength(1));
    expect(env.authState(tester), isA<AuthSignedOut>());
    expect(find.byKey(const Key('test.otherRoute')), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('an account with two-step verification confirms it once asked', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (r) => switch (r.path) {
          '/auth/invitations/accept' when r.json['mfa'] == null => FakeResponse.error(400, 'VALIDATION_FAILED', extra: {
              'fieldErrors': {
                'mfa.code': ['Enter the 6-digit code from your authenticator app.'],
              },
            }),
          '/auth/invitations/accept' => FakeResponse(201, authenticatedJson()),
          '/auth/terms' => FakeResponse(200, _status([])),
          _ => FakeResponse(200, _invitation([], existingAccount: true)),
        };
    await pump(tester, env, token: 'tok-1');
    await tester.enterText(find.byKey(const Key('activate.code')), '472039');
    await tester.enterText(find.byKey(const Key('activate.password')), 'existing');
    expect(find.byKey(const Key('activate.mfa')), findsNothing);
    await tap(tester, 'activate.submit');
    expect(find.byKey(const Key('activate.mfa')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('activate.mfaCode')), '123456');
    await tap(tester, 'activate.submit');
    expect(env.adapter.to('/auth/invitations/accept').last.json['mfa'], {'code': '123456'});
    expect(env.authState(tester), isA<AuthSignedIn>());
    await env.dispose(tester);
  });

  testWidgets('fits a small phone with large text', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (r) => FakeResponse(200, _invitation([_terms()]));
    await pump(tester, env, token: 'tok-1', size: const Size(320, 568), textScale: 2);
    await tester.scrollUntilVisible(
      find.byKey(const Key('activate.submit')),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tap(tester, 'activate.submit');
    expect(tester.takeException(), isNull);
    await env.dispose(tester);
  });
}
