import 'dart:async';
import 'dart:io';

import 'package:drift/drift.dart' show driftRuntimeOptions;
import 'package:drift/native.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/app.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/capture/storage_gateway.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/user_scope.dart';
import 'package:solara_field/core/notifications/push_gateway.dart';
import 'package:solara_field/core/documents/document_picker.dart';
import 'package:solara_field/core/documents/pdf_view.dart';
import 'package:solara_field/core/documents/renderer_copies.dart';
import 'package:solara_field/core/platform/device_auth.dart';
import 'package:solara_field/core/platform/external_apps.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/routing/app_router.dart';
import 'package:solara_field/core/storage/device_stores.dart';
import 'package:solara_field/core/storage/token_store.dart';
import 'package:solara_field/core/sync/background_sync.dart';
import 'package:solara_field/core/sync/sync_engine.dart';
import 'package:solara_field/core/theme/app_theme.dart';
import 'package:solara_field/core/time/server_clock.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/auth/data/auth_repository.dart';
import 'package:solara_field/features/auth/domain/auth_models.dart';
import 'package:solara_field/features/permissions/application/device_setup_service.dart';
import 'package:solara_field/features/permissions/domain/device_permission.dart';

import 'fakes.dart';
import 'field_fakes.dart';
import 'field_fixtures.dart' as fixtures;

/// Everything a widget test needs: in-memory secure storage and database,
/// a fake HTTP adapter, network status and permission gateway.
class TestEnv {
  TestEnv({Map<DevicePermission, PermissionAccess>? permissions, bool online = true})
      : network = FakeNetworkStatus(online: online),
        permissions = FakePermissionsGateway(
          permissions ??
              const {
                DevicePermission.camera: PermissionAccess.allowed,
                DevicePermission.location: PermissionAccess.allowed,
                DevicePermission.notifications: PermissionAccess.allowed,
              },
        ) {
    driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  }

  final InMemorySecureStore secure = InMemorySecureStore();
  final AppDatabase db = AppDatabase(NativeDatabase.memory());
  late final PreferencesStore prefs = PreferencesStore(secure);
  final FakeHttpAdapter adapter = FakeHttpAdapter();
  final FakeNetworkStatus network;
  final FakePermissionsGateway permissions;
  final FakeCameraGateway camera = FakeCameraGateway();
  final FakeLocationGateway location = FakeLocationGateway();
  final FakeBarcodeGateway barcodes = FakeBarcodeGateway();
  final FakeStorageGateway storage = FakeStorageGateway();
  final InMemoryVault vault = InMemoryVault();
  final FakeExternalApps externalApps = FakeExternalApps();
  final FakeBackgroundSync backgroundSync = FakeBackgroundSync();
  final FakePushGateway push = FakePushGateway();
  final FakeDeviceAuth deviceAuth = FakeDeviceAuth();
  final FakeScreenProtection screenProtection = FakeScreenProtection();
  final FakeDocumentPicker documentPicker = FakeDocumentPicker();
  final FakePdfRenderer pdf = FakePdfRenderer();
  RendererCopies rendererCopies = RendererCopies(cache: () async => Directory('build/no-such-cache'));

  /// Answers every request when [useServer] was called.
  FakeFieldServer? server;

  /// Device clock; override to freeze time.
  DateTime Function() clock = DateTime.now;

  /// Owner of the fixture session.
  static const UserScope scope = UserScope(userId: 'user-1', companyId: 'company-1');

  /// Profile stored by [storeSession]; defaults to [meJson].
  Map<String, Object?>? me;

  List<Override> get overrides => [
        appConfigProvider.overrideWithValue(testConfig),
        appInfoProvider.overrideWithValue(testAppInfo),
        secureStoreProvider.overrideWithValue(secure),
        appDatabaseProvider.overrideWithValue(db),
        httpClientAdapterProvider.overrideWithValue(adapter),
        networkStatusProvider.overrideWithValue(network),
        devicePermissionsGatewayProvider.overrideWithValue(permissions),
        clockProvider.overrideWithValue(() => clock()),
        originalsVaultProvider.overrideWithValue(vault),
        cameraGatewayProvider.overrideWithValue(camera),
        locationGatewayProvider.overrideWithValue(location),
        barcodeGatewayProvider.overrideWithValue(barcodes),
        storageGatewayProvider.overrideWithValue(storage),
        externalAppsProvider.overrideWithValue(externalApps),
        backgroundSyncSchedulerProvider.overrideWithValue(backgroundSync),
        pushGatewayProvider.overrideWithValue(push),
        deviceAuthProvider.overrideWithValue(deviceAuth),
        screenProtectionProvider.overrideWithValue(screenProtection),
        documentPickerProvider.overrideWithValue(documentPicker),
        pdfRendererProvider.overrideWithValue(pdf),
        rendererCopiesProvider.overrideWithValue(rendererCopies),
      ];

  /// Routes all requests to an in-memory field API.
  FakeFieldServer useServer({int? partSize}) {
    final created = server = FakeFieldServer(partSize: partSize)
      ..me = me
      ..now = (() => clock());
    adapter.handler = created.handle;
    return created;
  }

  /// Saves a package as if it had been downloaded before.
  Future<void> seedPackage({Map<String, Object?>? package, DateTime? at}) {
    final body = package ?? server?.packages.values.first ?? fixtures.packageJson();
    return JobPackageStore(db).save(scope, body, etag: body['etag'] as String?, now: at ?? clock());
  }

  /// Marks the device set-up (M02) as done, so the app opens its home screen.
  Future<void> completeDeviceSetup() => prefs.write('device_setup.${scope.userId}', LocationNotice.version);

  /// Signed-in providers without any widget, for service and sync tests. The
  /// sync controller does not run unless the test reads it; see [syncNow].
  Future<ProviderContainer> signedInContainer() async {
    await storeSession();
    final container = ProviderContainer(overrides: overrides, retry: (_, _) => null);
    addTearDown(() async {
      container.dispose();
      await db.close();
    });
    container.listen(authControllerProvider, (_, _) {});
    for (var i = 0; i < 100 && container.read(authControllerProvider) is! AuthSignedIn; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 5));
    }
    expect(container.read(authControllerProvider), isA<AuthSignedIn>());
    return container;
  }

  /// One run of the sync engine for the fixture user.
  Future<SyncRunReport> syncNow(ProviderContainer container, {bool ignoreBackoff = false}) => container
      .read(syncEngineProvider)
      .run(userId: scope.userId, companyId: scope.companyId, ignoreBackoff: ignoreBackoff);

  /// The whole app with the session the test stored, if any.
  Widget wrapApp() => ProviderScope(overrides: overrides, retry: (_, _) => null, child: const SolaraFieldApp());

  /// Starts the whole app signed in and opens [location].
  Future<void> pumpApp(WidgetTester tester, {String? location}) async {
    await storeSession();
    await completeDeviceSetup();
    await tester.pumpWidget(wrapApp());
    await settleSignedIn(tester);
    if (location != null) {
      container(tester).read(appRouterProvider).go(location);
      await settle(tester);
    }
  }

  /// Pumps [screen] on its own, signed in. [size] is in logical pixels.
  /// Routes pushed by the screen are recorded in [pushed] and shown as blank pages.
  Future<void> pumpScreen(
    WidgetTester tester,
    Widget screen, {
    Size size = const Size(375, 812),
    double textScale = 1,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    await storeSession();
    final router = GoRouter(
      initialLocation: '/__screen',
      routes: [
        GoRoute(path: '/__screen', builder: (_, _) => screen),
        GoRoute(
          path: '/:rest(.*)',
          builder: (context, state) {
            if (pushed.isEmpty || pushed.last != '${state.uri}') pushed.add('${state.uri}');
            return const Scaffold(body: SizedBox(key: Key('test.otherRoute')));
          },
        ),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      overrides: overrides,
      retry: (_, _) => null,
      child: MaterialApp.router(
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light(),
        locale: const Locale('en', 'AU'),
        supportedLocales: const [Locale('en', 'AU')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        routerConfig: router,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)),
          child: child!,
        ),
      ),
    ));
    await settleSignedIn(tester);
  }

  /// Locations opened by the screen under [pumpScreen].
  final List<String> pushed = [];

  Future<void> settleSignedIn(WidgetTester tester) async {
    container(tester).read(authControllerProvider);
    for (var i = 0; i < 50 && authState(tester) is! AuthSignedIn; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    await settle(tester);
  }

  /// Awaits [work] while moving the fake clock. Use it in widget tests for
  /// anything that touches the database or the API: a plain `await` can hang
  /// behind a transaction that is itself waiting for a timer.
  Future<T> resolve<T>(WidgetTester tester, Future<T> work, {int maxPumps = 200}) async {
    T? value;
    Object? error;
    StackTrace? trace;
    var done = false;
    unawaited(work.then<void>((v) => value = v, onError: (Object e, StackTrace s) {
      error = e;
      trace = s;
    }).whenComplete(() => done = true));
    for (var i = 0; i < maxPumps && !done; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    if (error != null) Error.throwWithStackTrace(error!, trace!);
    expect(done, isTrue, reason: 'the work did not finish');
    return value as T;
  }

  /// Draws a signature on the visible `SignaturePad` that meets [testMinInk].
  Future<void> drawSignature(WidgetTester tester) async {
    final pad = find.byKey(const Key('signature.pad'));
    await tester.ensureVisible(pad);
    await tester.pump();
    final start = tester.getTopLeft(pad) + const Offset(30, 90);
    for (final offset in const [Offset.zero, Offset(90, 0)]) {
      final gesture = await tester.startGesture(start + offset);
      for (final step in const [Offset(20, -50), Offset(20, 40), Offset(25, -45), Offset(20, 30)]) {
        await gesture.moveBy(step);
      }
      await gesture.up();
    }
    await tester.pump();
  }

  /// Lets database streams and requests finish without waiting for endless animations.
  Future<void> settle(WidgetTester tester, {int pumps = 12}) async {
    for (var i = 0; i < pumps; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
  }

  /// Stores a signed-in session and cached profile, as after a previous run.
  Future<void> storeSession({Map<String, Object?>? me}) async {
    final now = DateTime.now().toUtc();
    await TokenStore(secure).write(StoredSession(
      accessToken: 'access-1',
      accessTokenExpiresAt: now.add(const Duration(minutes: 15)),
      refreshToken: 'refresh-1',
      userId: 'user-1',
      companyId: 'company-1',
      rememberMe: true,
      lastRefreshedAt: now,
    ));
    await MeCache(secure).write(Me.fromJson(me ?? this.me ?? meJson()));
  }

  /// Wraps [child] in the providers, theme and an en-AU locale.
  Widget wrap(Widget child) => ProviderScope(
        overrides: overrides,
        retry: (_, _) => null,
        child: MaterialApp(
          theme: AppTheme.light(),
          locale: const Locale('en', 'AU'),
          supportedLocales: const [Locale('en', 'AU')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: child,
        ),
      );

  /// Provider container of the pumped app.
  ProviderContainer container(WidgetTester tester) =>
      ProviderScope.containerOf(tester.element(find.byType(MaterialApp)));

  AuthState authState(WidgetTester tester) => container(tester).read(authControllerProvider);

  /// Disposes the widget tree (and its providers) and the database so no
  /// stream or timer outlives the test.
  Future<void> dispose(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(milliseconds: 10));
    // Closing waits for work that needs the fake clock to move.
    await resolve(tester, db.close());
  }
}

/// Pumps until [finder] matches, for flows that cross a few async gaps.
Future<void> pumpUntilFound(WidgetTester tester, Finder finder, {int maxPumps = 50}) async {
  for (var i = 0; i < maxPumps; i++) {
    if (finder.evaluate().isNotEmpty) return;
    await tester.pump(const Duration(milliseconds: 20));
  }
  expect(finder, findsWidgets);
}
