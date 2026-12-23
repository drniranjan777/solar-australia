import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/jobs/presentation/alerts/alerts_screen.dart';
import 'package:solara_field/features/jobs/presentation/home/today_screen.dart';

import '../../support/fakes.dart';
import '../../support/harness.dart';

void main() {
  TestEnv build() => TestEnv()..useServer();

  /// Bodies of the registrations sent so far.
  List<Object?> registered(TestEnv env) => [for (final request in env.adapter.to('/auth/device')) request.body];

  testWidgets('registers the phone after sign-in, once per address', (tester) async {
    final env = build();
    env.push.token = 'token-1';
    await env.pumpApp(tester);
    await env.settle(tester);
    expect(registered(env), [
      {'pushToken': 'token-1'},
    ]);
    env.push.tokenChanges.add('token-1');
    await env.settle(tester);
    expect(registered(env), hasLength(1));
    env.push.tokenChanges.add('token-2');
    await env.settle(tester);
    expect(registered(env).last, {'pushToken': 'token-2'});
    await env.dispose(tester);
  });

  testWidgets('sends nothing without a push provider', (tester) async {
    final env = build();
    await env.pumpApp(tester);
    await env.settle(tester);
    expect(registered(env), isEmpty);
    await env.dispose(tester);
  });

  testWidgets('repeats a failed registration when the connection returns', (tester) async {
    final env = build();
    env.push.token = 'token-1';
    env.server!.override = (r) => r.path == '/auth/device' ? FakeResponse.error(503, 'DOWN') : null;
    await env.pumpApp(tester);
    await env.settle(tester);
    final failed = registered(env).length;
    expect(failed, greaterThan(0));
    env.server!.override = null;
    env.network.online = false;
    await env.settle(tester);
    env.network.online = true;
    await env.settle(tester);
    expect(registered(env).length, greaterThan(failed));
    await env.dispose(tester);
  });

  testWidgets('gives up the address at sign-out', (tester) async {
    final env = build();
    env.push.token = 'token-1';
    await env.pumpApp(tester);
    await env.settle(tester);
    await env.resolve(tester, env.container(tester).read(authControllerProvider.notifier).signOut());
    await env.settle(tester);
    expect(env.push.forgotten, 1);
    final sent = registered(env).length;
    env.push.tokenChanges.add('token-2');
    await env.settle(tester);
    expect(registered(env), hasLength(sent));
    await env.dispose(tester);
  });

  testWidgets('a tapped notification opens Alerts, also when it started the app', (tester) async {
    final env = build();
    env.push.openings.add(null);
    await env.pumpApp(tester);
    await env.settle(tester);
    expect(find.byType(AlertsScreen), findsOneWidget);
    expect(find.byType(TodayScreen), findsNothing);
    await env.dispose(tester);
  });
}
