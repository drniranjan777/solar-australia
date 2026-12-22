import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/auth/presentation/mfa_screen.dart';
import 'package:solara_field/features/auth/presentation/sign_in_flow.dart';

import '../support/fakes.dart';
import '../support/harness.dart';

void main() {
  const args = MfaChallengeArgs(challengeToken: 'ct_1', rememberMe: true);

  Future<TestEnv> pumpMfa(WidgetTester tester, TestEnv env) async {
    await tester.binding.setSurfaceSize(const Size(400, 1000));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(env.wrap(const MfaScreen(args: args)));
    await tester.pump();
    return env;
  }

  Future<void> submit(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('mfa.submit')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pump(const Duration(milliseconds: 50));
  }

  testWidgets('asks for all six digits before verifying', (tester) async {
    final env = await pumpMfa(tester, TestEnv());

    expect(find.text('Enter your code'), findsOneWidget);
    await submit(tester);
    expect(find.text('Enter the 6-digit code from your authenticator app.'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('mfa.code')), '1234');
    await submit(tester);
    expect(find.text('Enter all 6 digits.'), findsOneWidget);
    expect(env.adapter.requests, isEmpty);

    await env.dispose(tester);
  });

  testWidgets('the code field keeps digits only', (tester) async {
    final env = await pumpMfa(tester, TestEnv());

    await tester.enterText(find.byKey(const Key('mfa.code')), '12a34-5678');
    await tester.pump();
    final field = tester.widget<TextField>(find.byKey(const Key('mfa.code')));
    expect(field.controller!.text, '123456');

    await env.dispose(tester);
  });

  testWidgets('a wrong code shows the field error', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse.error(401, 'MFA_CODE_INVALID');
    await pumpMfa(tester, env);

    await tester.enterText(find.byKey(const Key('mfa.code')), '123456');
    await submit(tester);

    expect(find.text("That code didn't work. Check your authenticator app and try again."), findsOneWidget);
    final request = env.adapter.to('/auth/mfa/verify').single;
    expect(request.json, {'challengeToken': 'ct_1', 'code': '123456'});

    await env.dispose(tester);
  });

  testWidgets('an expired challenge sends the user back to sign in', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse.error(401, 'CHALLENGE_EXPIRED');
    await pumpMfa(tester, env);

    await tester.enterText(find.byKey(const Key('mfa.code')), '123456');
    await submit(tester);

    expect(find.text('That sign-in step expired. Sign in again.'), findsOneWidget);
    expect(find.byKey(const Key('mfa.submit')), findsNothing);
    expect(find.text('Back to sign in'), findsOneWidget);

    await env.dispose(tester);
  });

  testWidgets('a recovery code can be used instead', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse(200, authenticatedJson());
    await pumpMfa(tester, env);

    await tester.tap(find.text('Use a recovery code instead'));
    await tester.pump();
    expect(find.text('Recovery code'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('mfa.code')), 'ABCD-1234');
    await submit(tester);

    expect(env.adapter.to('/auth/mfa/verify').single.json, {'challengeToken': 'ct_1', 'recoveryCode': 'abcd-1234'});
    expect(env.authState(tester), isA<AuthSignedIn>());

    await env.dispose(tester);
  });
}
