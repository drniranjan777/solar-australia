import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/sync/sync_controller.dart';

import '../../support/fakes.dart';
import '../../support/harness.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';

/// 13:36 AEDT on 17 December 2026, after the professionals signed.
DateTime afternoon() => DateTime.utc(2026, 12, 17, 2, 36);

/// [canRequest]: the user may hand over the device and send links.
TestEnv signaturesEnv({bool online = true, bool canRequest = true}) {
  final env = jobsEnv(online: online)..clock = afternoon;
  env.me = {
    ...meJson(),
    'permissions': [
      {'code': 'jobs.read', 'scope': 'assigned'},
      {'code': 'signatures.sign_installer', 'scope': 'assigned'},
      if (canRequest) {'code': 'signatures.request', 'scope': 'assigned'},
    ],
  };
  env.server!.me = env.me;
  return env;
}

/// The three professionals have signed; the customer may.
Map<String, Object?> unlockedSignatures({Map<String, Object?> customer = const {}, String customerStatus = 'awaiting'}) =>
    jobSignaturesJson({
      'signedCount': 3,
      'signers': [
        signerJson('installer', 'Leo Chen', status: 'signed', isCurrentUser: true, requestId: 'request-1'),
        signerJson('designer', 'Zoe Lin', status: 'signed', requestId: 'request-2'),
        signerJson('electrician', 'Jack Smith', status: 'signed', requestId: 'request-3'),
        signerJson('customer', 'Amelia Park', status: customerStatus, requestId: 'request-4'),
      ],
      'customer': customerJson({'unlocked': true, 'lockReason': null, ...customer}),
    });

/// Scrolls the page down to [target], which a long page has not built yet, and
/// checks that nothing overflowed on the way.
Future<void> scrollDownTo(WidgetTester tester, Finder target) async {
  await tester.scrollUntilVisible(target, 120, scrollable: find.byType(Scrollable).first, maxScrolls: 60);
  await tester.pump();
  expect(tester.takeException(), isNull);
}

/// Runs the sync queue as the app shell does.
Future<void> sync(WidgetTester tester, TestEnv env) async {
  await env.resolve(tester, env.container(tester).read(syncControllerProvider.notifier).kick(), maxPumps: 600);
  await env.settle(tester);
}
