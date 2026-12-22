import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_queue.dart';

import '../../support/harness.dart';

void main() {
  testWidgets('after a run without the server the app tries again by itself', (tester) async {
    final env = TestEnv()..useServer();
    env.network.serverReachable = false;
    await env.pumpApp(tester);
    final queue = env.container(tester).read(syncQueueProvider);
    final id = await env.resolve(
      tester,
      queue.enqueue(
        userId: 'user-1',
        companyId: 'company-1',
        draft: const QueueItemDraft(kind: QueueKinds.deviceUpdate, label: 'x', method: 'PUT', path: '/auth/device'),
      ),
    );
    await env.settle(tester);
    expect(await env.resolve(tester, queue.isSynced(id)), isFalse);

    // The phone reports no change of its network: only the timer can notice.
    env.network.serverReachable = true;
    await tester.pump(const Duration(minutes: 3));
    await env.settle(tester);
    expect(await env.resolve(tester, queue.isSynced(id)), isTrue);
    await env.dispose(tester);
  });
}
