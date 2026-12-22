import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/signing/customer_mode.dart';
import 'package:solara_field/core/signing/customer_mode_frame.dart';

import '../../support/field_fixtures.dart';
import '../../support/harness.dart';

void main() {
  testWidgets('screenshots stay blocked until the last frame has left', (tester) async {
    final env = TestEnv()..useServer();
    const second = CustomerModeFrame(key: Key('second'), child: SizedBox());
    await env.pumpScreen(tester, const Stack(children: [CustomerModeFrame(key: Key('first'), child: SizedBox()), second]));
    expect(env.screenProtection.on, isTrue);
    await env.pumpScreen(tester, const Stack(children: [second]));
    expect(env.screenProtection.on, isTrue);
    await env.pumpScreen(tester, const SizedBox());
    expect(tester.takeException(), isNull);
    expect(env.screenProtection.on, isFalse);
    await env.dispose(tester);
  });

  testWidgets('typing counts as activity, silence ends the session', (tester) async {
    var now = DateTime.utc(2026, 12, 17, 2);
    final env = TestEnv()
      ..clock = (() => now)
      ..useServer();
    late BuildContext inside;
    await env.pumpScreen(
      tester,
      CustomerModeFrame(
        idle: const Duration(minutes: 5),
        child: Builder(builder: (context) {
          inside = context;
          return const SizedBox();
        }),
      ),
    );
    final container = env.container(tester);
    await env.resolve(tester, container.read(customerModeProvider.notifier).start(jobId: jobId, requestId: 'request-4'));
    CustomerSession? session() => switch (container.read(customerModeProvider)) {
          CustomerModeLocked(:final session) => session,
          _ => null,
        };
    Future<void> pass(Duration time) async {
      now = now.add(time);
      await tester.pump(time);
    }

    await pass(const Duration(minutes: 4));
    CustomerModeFrame.reportActivity(inside);
    await pass(const Duration(minutes: 4));
    expect(session(), isNotNull, reason: 'the last activity was four minutes ago');
    await pass(const Duration(minutes: 2));
    expect(session(), isNull);
    await env.dispose(tester);
  });
}
