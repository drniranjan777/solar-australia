import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/auth/presentation/sign_in_screen.dart';

import '../support/fakes.dart';
import '../support/harness.dart';

void main() {
  Future<TestEnv> pumpSignIn(WidgetTester tester, {TestEnv? env}) async {
    final testEnv = env ?? TestEnv();
    await tester.binding.setSurfaceSize(const Size(400, 1000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(testEnv.wrap(const SignInScreen()));
    await tester.pump();
    await tester.pump();
    return testEnv;
  }

  Future<void> enterCredentials(WidgetTester tester, {String login = '0412 345 678', String password = 'correct horse'}) async {
    await tester.enterText(find.byKey(const Key('signIn.login')), login);
    await tester.enterText(find.byKey(const Key('signIn.password')), password);
  }

  Future<void> submit(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('signIn.submit')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pump(const Duration(milliseconds: 50));
  }

  testWidgets('shows the M01 layout with the non-production footer', (tester) async {
    final env = await pumpSignIn(tester);

    expect(find.text('Welcome to Solara'), findsOneWidget);
    expect(find.text('Sign in with your company invitation.'), findsOneWidget);
    expect(find.text('Field app'), findsOneWidget);
    expect(find.text('Work email or mobile'), findsOneWidget);
    expect(find.text('Remember me'), findsOneWidget);
    expect(find.text('Reset password'), findsOneWidget);
    expect(find.text('Activate invitation'), findsOneWidget);
    expect(find.text('Staging • 1.0.0 (7)'), findsOneWidget);

    await env.dispose(tester);
  });

  testWidgets('validates the fields before calling the API', (tester) async {
    final env = await pumpSignIn(tester);

    await submit(tester);
    expect(find.text('Enter your work email or mobile number.'), findsOneWidget);
    expect(find.text('Enter your password.'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('signIn.login')), '12345');
    await submit(tester);
    expect(find.text('Enter a valid Australian mobile number, for example 0412 345 678.'), findsOneWidget);

    expect(env.adapter.requests, isEmpty);
    await env.dispose(tester);
  });

  testWidgets('wrong credentials show the M01 error above the button', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse.error(401, 'INVALID_CREDENTIALS');
    await pumpSignIn(tester, env: env);

    await enterCredentials(tester);
    await submit(tester);

    expect(find.descendant(of: find.byKey(const Key('signIn.error')), matching: find.text('Check your email or mobile and password.')),
        findsOneWidget);
    final request = env.adapter.to('/auth/login').single;
    expect(request.json['login'], '+61412345678', reason: 'mobile is sent in E.164');
    expect(request.json['surface'], 'field');
    expect(request.json['rememberMe'], isTrue);
    final device = (request.json['device']! as Map).cast<String, Object?>();
    expect(device['platform'], 'android');
    expect(device['installationId'], isNotEmpty);
    expect(device['appVersion'], '1.0.0+7');

    await env.dispose(tester);
  });

  testWidgets('a locked account explains the wait', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse.error(423, 'ACCOUNT_LOCKED');
    await pumpSignIn(tester, env: env);

    await enterCredentials(tester, login: 'leo.chen@bayline.example');
    await submit(tester);

    expect(find.text('Too many attempts. Try again in 15 minutes or reset your password.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('no connection shows the offline message', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => const FakeResponse.offline();
    await pumpSignIn(tester, env: env);

    await enterCredentials(tester);
    await submit(tester);

    expect(find.text('No connection'), findsOneWidget);
    expect(find.text('Connect to the internet to sign in.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a successful sign-in stores the session and signs in', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => request.path == '/auth/login'
        ? FakeResponse(200, authenticatedJson())
        : const FakeResponse(404);
    await pumpSignIn(tester, env: env);

    await enterCredentials(tester, login: 'Leo.Chen@Bayline.Example');
    await tester.tap(find.byKey(const Key('signIn.rememberMe')));
    await submit(tester);

    final request = env.adapter.to('/auth/login').single;
    expect(request.json['login'], 'leo.chen@bayline.example');
    expect(request.json['rememberMe'], isFalse);
    final state = env.authState(tester);
    expect(state, isA<AuthSignedIn>());
    expect((state as AuthSignedIn).me.user.firstName, 'Leo');
    await env.dispose(tester);
  });
}
