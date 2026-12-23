import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/jobs/presentation/home/today_screen.dart';
import 'package:solara_field/features/permissions/domain/device_permission.dart';
import 'package:solara_field/features/permissions/presentation/permissions_screen.dart';

import '../support/fakes.dart';
import '../support/harness.dart';

void main() {
  Future<void> pumpPermissions(WidgetTester tester, TestEnv env) async {
    await tester.binding.setSurfaceSize(const Size(400, 1200));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(env.wrap(const PermissionsScreen()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
  }

  Finder pillIn(String row, String label) =>
      find.descendant(of: find.byKey(Key('permission.$row')), matching: find.text(label));

  testWidgets('shows the live status of each permission', (tester) async {
    final env = TestEnv(permissions: {
      DevicePermission.camera: PermissionAccess.allowed,
      DevicePermission.location: PermissionAccess.notRequested,
      DevicePermission.notifications: PermissionAccess.blocked,
    });
    await pumpPermissions(tester, env);

    expect(find.text('Ready for site work'), findsOneWidget);
    expect(pillIn('camera', 'Allowed'), findsOneWidget);
    expect(pillIn('location', 'Allow'), findsOneWidget);
    expect(pillIn('notifications', 'Not allowed'), findsOneWidget);
    expect(find.text('You control access'), findsOneWidget);
    expect(find.text('Location is recorded for work events. Continuous tracking is off.'), findsOneWidget);

    await env.dispose(tester);
  });

  testWidgets('approximate location is flagged and can be upgraded', (tester) async {
    final env = TestEnv(permissions: {
      DevicePermission.camera: PermissionAccess.allowed,
      DevicePermission.location: PermissionAccess.approximate,
      DevicePermission.notifications: PermissionAccess.allowed,
    });
    await pumpPermissions(tester, env);

    expect(pillIn('location', 'Approximate only'), findsOneWidget);
    await tester.tap(find.byKey(const Key('permission.location')));
    await tester.pump();
    await tester.pump();

    expect(env.permissions.requested, [DevicePermission.location]);
    expect(pillIn('location', 'Allowed'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a blocked permission opens the system settings', (tester) async {
    final env = TestEnv(permissions: {
      DevicePermission.camera: PermissionAccess.blocked,
      DevicePermission.location: PermissionAccess.allowed,
      DevicePermission.notifications: PermissionAccess.allowed,
    });
    await pumpPermissions(tester, env);

    await tester.tap(find.byKey(const Key('permission.camera')));
    await tester.pump();

    expect(env.permissions.settingsOpened, 1);
    expect(env.permissions.requested, isEmpty);
    await env.dispose(tester);
  });

  testWidgets('Allow and continue asks in turn, records consent and device state, then finishes setup',
      (tester) async {
    final env = TestEnv(permissions: {
      DevicePermission.camera: PermissionAccess.notRequested,
      DevicePermission.location: PermissionAccess.notRequested,
      DevicePermission.notifications: PermissionAccess.blocked,
    });
    await env.storeSession();
    env.adapter.handler = (request) => switch (request.path) {
          '/auth/me' => FakeResponse(200, meJson()),
          '/auth/consents' => const FakeResponse(201),
          '/auth/device' => const FakeResponse(204),
          _ => const FakeResponse(404),
        };
    await pumpPermissions(tester, env);

    // Restore the stored session first (normally done before M02 is shown).
    env.container(tester).read(authControllerProvider);
    for (var i = 0; i < 20 && env.authState(tester) is! AuthSignedIn; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    final signedIn = env.authState(tester);
    expect(signedIn, isA<AuthSignedIn>());
    expect((signedIn as AuthSignedIn).needsDeviceSetup, isTrue);

    await tester.tap(find.byKey(const Key('permissions.continue')));
    for (var i = 0; i < 40 && env.adapter.to('/auth/device').isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }

    expect(env.permissions.requested, [DevicePermission.camera, DevicePermission.location],
        reason: 'only undecided permissions are requested, in order');
    expect((env.authState(tester) as AuthSignedIn).needsDeviceSetup, isFalse);

    final consent = env.adapter.to('/auth/consents').single;
    expect(consent.json, {'type': 'location_notice', 'version': '1', 'outcome': 'accepted'});
    expect(consent.authorization, 'Bearer access-1');
    expect(consent.headers['Idempotency-Key'], isNotNull);

    final device = env.adapter.to('/auth/device').single;
    expect(device.method, 'PUT');
    expect(device.json, {
      'appVersion': '1.0.0+7',
      'osVersion': 'Android 15 (API 35)',
      'permissions': {
        'camera': 'granted',
        'location': 'granted',
        'preciseLocation': 'granted',
        'notifications': 'blocked',
      },
    });

    for (var i = 0; i < 20; i++) {
      final items = await env.db.select(env.db.captureQueueItems).get();
      if (items.every((item) => item.state == QueueItemState.synced)) break;
      await tester.pump(const Duration(milliseconds: 20));
    }
    final items = await env.db.select(env.db.captureQueueItems).get();
    expect(items.map((i) => i.kind).toSet(), {QueueKinds.locationConsent, QueueKinds.deviceUpdate});
    expect(items.every((i) => i.state == QueueItemState.synced), isTrue);

    await env.dispose(tester);
  });

  testWidgets('offline: choices are queued and setup still completes', (tester) async {
    final env = TestEnv(online: false);
    await env.storeSession();
    env.adapter.handler = (request) => const FakeResponse.offline();
    await pumpPermissions(tester, env);

    env.container(tester).read(authControllerProvider);
    for (var i = 0; i < 20 && env.authState(tester) is! AuthSignedIn; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(env.authState(tester), isA<AuthSignedIn>().having((s) => s.offline, 'offline', isTrue));

    await tester.tap(find.byKey(const Key('permissions.continue')));
    for (var i = 0; i < 20 && (env.authState(tester) as AuthSignedIn).needsDeviceSetup; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }

    expect((env.authState(tester) as AuthSignedIn).needsDeviceSetup, isFalse);
    final items = await env.db.select(env.db.captureQueueItems).get();
    expect(items, hasLength(2));
    expect(items.every((i) => i.state == QueueItemState.queued), isTrue);
    expect(env.adapter.to('/auth/consents'), isEmpty);

    await env.dispose(tester);
  });

  testWidgets('first run: the home screen opens once everything is allowed', (tester) async {
    final env = TestEnv(permissions: {
      for (final permission in DevicePermission.values) permission: PermissionAccess.notRequested,
    })
      ..useServer();
    await env.storeSession();
    await tester.binding.setSurfaceSize(const Size(400, 1200));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(env.wrapApp());
    await pumpUntilFound(tester, find.byType(PermissionsScreen));

    // Allowed one by one on the rows, then Continue.
    for (final permission in DevicePermission.values) {
      await tester.tap(find.byKey(Key('permission.${permission.name}')));
      await env.settle(tester);
    }
    await tester.tap(find.byKey(const Key('permissions.continue')));
    await env.settle(tester, pumps: 40);

    expect(find.byType(PermissionsScreen), findsNothing);
    expect(find.byType(TodayScreen), findsOneWidget);
    await env.dispose(tester);
  });
}
