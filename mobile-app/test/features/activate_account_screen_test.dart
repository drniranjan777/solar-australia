import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/auth/presentation/activate_account_screen.dart';

import '../support/fakes.dart';
import '../support/harness.dart';

Map<String, Object?> _invitation({
  String loginAccess = 'mobile',
  String codeChannel = 'email',
  bool existingAccount = false,
  bool requiresMfa = false,
}) =>
    {
      'kind': 'company',
      'firstName': 'Leo',
      'lastName': 'Chen',
      'companyName': 'Bayline Solar',
      'roleNames': ['Installer'],
      'invitedByName': 'Nina Patel',
      'expiresAt': '2026-12-20T09:00:00Z',
      'loginAccess': loginAccess,
      'codeChannel': codeChannel,
      'requiresMfa': requiresMfa,
      'existingAccount': existingAccount,
    };

void main() {
  Future<void> pumpActivate(WidgetTester tester, TestEnv env, {String? token}) async {
    await tester.binding.setSurfaceSize(const Size(400, 1400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(env.wrap(ActivateAccountScreen(token: token)));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pump(const Duration(milliseconds: 50));
  }

  Future<void> submit(WidgetTester tester) async {
    await tester.ensureVisible(find.byKey(const Key('activate.submit')));
    await tester.tap(find.byKey(const Key('activate.submit')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pump(const Duration(milliseconds: 50));
  }

  Future<void> fillForm(WidgetTester tester, {String code = '472039', String password = 'harbour-lights-2026'}) async {
    await tester.enterText(find.byKey(const Key('activate.code')), code);
    await tester.enterText(find.byKey(const Key('activate.password')), password);
    final confirm = find.byKey(const Key('activate.confirm'));
    if (confirm.evaluate().isNotEmpty) await tester.enterText(confirm, password);
  }

  testWidgets('link mode shows the invitation summary', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse(200, _invitation(loginAccess: 'web_and_mobile', codeChannel: 'sms'));
    await pumpActivate(tester, env, token: 'tok-1');

    expect(env.adapter.requests.single.path, '/auth/invitations/tok-1');
    expect(find.text('Verify your invitation'), findsOneWidget);
    expect(find.text('Bayline Solar has invited you as an installer.'), findsOneWidget);
    expect(find.text('Leo Chen'), findsOneWidget);
    expect(find.text('Mobile app and web'), findsOneWidget);
    expect(
      find.descendant(of: find.widgetWithText(Panel, 'Your account'), matching: find.byType(Divider)),
      findsNWidgets(2),
      reason: 'a line between the three rows',
    );
    expect(find.text('Code from your text message'), findsOneWidget);
    expect(find.text('Set a password'), findsOneWidget);
    expect(find.text('Activate account'), findsWidgets);

    await env.dispose(tester);
  });

  testWidgets('validates the code and passwords', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse(200, _invitation());
    await pumpActivate(tester, env, token: 'tok-1');

    await submit(tester);
    expect(find.text('Enter the 6-digit code from your invitation.'), findsOneWidget);
    expect(find.text('Enter a password.'), findsOneWidget);

    await fillForm(tester, password: 'short');
    await submit(tester);
    expect(find.text('Use at least 12 characters.'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('activate.password')), 'harbour-lights-2026');
    await tester.enterText(find.byKey(const Key('activate.confirm')), 'harbour-lights-2025');
    await submit(tester);
    expect(find.text("Passwords don't match."), findsOneWidget);
    expect(env.adapter.to('/auth/invitations/accept'), isEmpty);

    await env.dispose(tester);
  });

  testWidgets('a wrong code shows the attempts left', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => request.path == '/auth/invitations/accept'
        ? FakeResponse.error(422, 'INVALID_CODE', extra: {'details': {'attemptsLeft': 4}})
        : FakeResponse(200, _invitation());
    await pumpActivate(tester, env, token: 'tok-1');

    await fillForm(tester);
    await submit(tester);

    expect(find.text('That code is incorrect. 4 attempts left.'), findsOneWidget);
    final body = env.adapter.to('/auth/invitations/accept').single.json;
    expect(body['token'], 'tok-1');
    expect(body['code'], '472039');
    expect(body['mode'], 'activate');
    expect(body['surface'], 'field');
    expect(body['device'], isA<Map<String, Object?>>());

    await env.dispose(tester);
  });

  testWidgets('a successful activation signs in for the first run', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => request.path == '/auth/invitations/accept'
        ? FakeResponse(201, authenticatedJson(firstRun: true))
        : FakeResponse(200, _invitation());
    await pumpActivate(tester, env, token: 'tok-1');

    await fillForm(tester);
    await submit(tester);

    final state = env.authState(tester);
    expect(state, isA<AuthSignedIn>());
    expect(find.text('Account activated for Bayline Solar'), findsOneWidget);

    await env.dispose(tester);
  });

  testWidgets('an existing Solara user accepts with their current password', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => request.path == '/auth/invitations/accept'
        ? FakeResponse(201, authenticatedJson())
        : FakeResponse(200, _invitation(existingAccount: true));
    await pumpActivate(tester, env, token: 'tok-1');

    expect(find.text('Your Solara password'), findsOneWidget);
    expect(find.byKey(const Key('activate.confirm')), findsNothing);
    expect(find.text('Accept invitation'), findsOneWidget);

    await fillForm(tester, password: 'existing');
    await submit(tester);

    expect(env.adapter.to('/auth/invitations/accept').single.json['mode'], 'accept');
    await env.dispose(tester);
  });

  testWidgets('an expired invitation cannot be used', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse.error(410, 'INVITATION_EXPIRED');
    await pumpActivate(tester, env, token: 'tok-1');

    expect(find.text("This invitation can't be used"), findsOneWidget);
    expect(find.text('Ask your company administrator to send a new invitation.'), findsOneWidget);
    expect(find.text('Back to sign in'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('an active account is sent to sign in', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse.error(409, 'ALREADY_ACTIVE');
    await pumpActivate(tester, env, token: 'tok-1');

    expect(find.text('Your account is already active'), findsOneWidget);
    expect(find.text('Sign in with your password.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a web-only invitation points to the web portal', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse(200, _invitation(loginAccess: 'web'));
    await pumpActivate(tester, env, token: 'tok-1');

    expect(find.text('This invitation is for the web portal'), findsOneWidget);
    expect(find.text('Sign in on a computer.'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('manual mode asks for the login and hides details on failure', (tester) async {
    final env = TestEnv();
    env.adapter.handler = (request) => FakeResponse.error(422, 'INVALID_DETAILS');
    await pumpActivate(tester, env);

    expect(find.text('Enter the details from your invitation.'), findsOneWidget);
    expect(find.text('Work email or mobile'), findsOneWidget);
    expect(find.text('Code from your invitation'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('activate.login')), '0412 345 678');
    await fillForm(tester);
    await submit(tester);

    expect(find.text('Check your details and code.'), findsOneWidget);
    final body = env.adapter.to('/auth/invitations/accept').single.json;
    expect(body['login'], '+61412345678');
    expect(body.containsKey('token'), isFalse);
    await env.dispose(tester);
  });

  testWidgets('offline: activation is disabled with the M32 message', (tester) async {
    final env = TestEnv(online: false);
    await pumpActivate(tester, env);

    expect(find.text('Connect to the internet to activate your account.'), findsOneWidget);
    final button = tester.widget<FilledButton>(
      find.descendant(of: find.byKey(const Key('activate.submit')), matching: find.byType(FilledButton)),
    );
    expect(button.onPressed, isNull);
    await env.dispose(tester);
  });
}
