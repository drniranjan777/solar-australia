import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/sync/sync_controller.dart';
import 'package:solara_field/core/widgets/widgets.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';

/// 12:20 AEDT on 17 December 2026.
DateTime midday() => DateTime.utc(2026, 12, 17, 1, 20);

/// Every group of M51 is on the server, except what the flags say otherwise.
List<Map<String, Object?>> handoffTasks({bool selfie = true, bool panels = true, bool mine = true}) => [
      {...checkedInTask(), 'handoffGroup': 'none'},
      taskJson(
        'ARR-01',
        label: 'Start selfie',
        evidenceType: 'selfie',
        handoffGroup: 'installation_stages',
        received: selfie ? 1 : 0,
        isMine: mine,
        slots: [slotJson('ARR-01', 1, label: 'Start selfie', state: selfie ? 'received' : 'missing')],
      ),
      taskJson(
        'PV-04',
        label: 'Panel serials',
        evidenceType: 'serial_scan',
        handoffGroup: 'panel_serials',
        equipmentLineId: lineId('panel'),
        received: panels ? 2 : 0,
        slots: [
          for (var i = 1; i <= 2; i++)
            slotJson('PV-04', i,
                label: 'Panel $i', equipmentLineId: lineId('panel'), state: panels ? 'received' : 'missing'),
        ],
      ),
    ];

/// Server rows for [handoffTasks].
Map<String, Object?> readyHandoff([Map<String, Object?> overrides = const {}]) => handoffJson({
      'rows': [
        handoffRowJson('installation_stages', 'Installation stages'),
        handoffRowJson('panel_serials', 'Panel serials', captured: 2, required: 2),
      ],
      ...overrides,
    });

Map<String, Object?> blockedHandoff(List<String> reasons, [Map<String, Object?> overrides = const {}]) =>
    readyHandoff({'canSubmit': false, 'blockedReasons': reasons, ...overrides});

TestEnv handoffEnv({
  bool online = true,
  bool canUpload = true,
  List<Map<String, Object?>>? tasks,
  Map<String, Object?>? job,
}) {
  final env = jobsEnv(online: online, package: packageJson(tasks: tasks ?? handoffTasks(), job: job))..clock = midday;
  env.me = {
    ...meJson(),
    'permissions': [
      {'code': 'jobs.read', 'scope': 'assigned'},
      {'code': 'evidence.capture', 'scope': 'assigned'},
      if (canUpload) {'code': 'documents.upload', 'scope': 'assigned'},
    ],
  };
  env.server!
    ..me = env.me
    ..handoff = readyHandoff();
  return env;
}

/// A PDF of [size] bytes.
FakePickedDocument pdfNamed(String name, {int size = 1400000}) {
  final head = utf8.encode('%PDF-1.4');
  return FakePickedDocument(name, Uint8List(size)..setRange(0, head.length, head));
}

bool isEnabled(WidgetTester tester, String key) => switch (tester.widget(find.byKey(Key(key)))) {
      final PrimaryButton b => b.onPressed != null,
      final SecondaryButton b => b.onPressed != null,
      _ => throw StateError('not a button'),
    };

/// Runs the sync queue as the app shell does.
Future<void> sync(WidgetTester tester, TestEnv env) async {
  await env.resolve(tester, env.container(tester).read(syncControllerProvider.notifier).kick(), maxPumps: 600);
  await env.settle(tester, pumps: 25);
}

/// Closes the screen but keeps the database, as when the app is stopped.
Future<void> closeScreen(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pump(const Duration(milliseconds: 10));
}
