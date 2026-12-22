import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'config/app_config.dart';
import 'config/app_info.dart';
import 'database/app_database.dart';
import 'network/api_client.dart';
import 'network/auth_interceptor.dart';
import 'network/session.dart';
import 'network/token_refresh.dart';
import 'storage/device_stores.dart';
import 'storage/secure_store.dart';
import 'storage/token_store.dart';
import 'capture/local_work_store.dart';
import 'capture/originals_vault.dart';
import 'network/object_storage_client.dart';
import 'sync/handlers/asset_upload_handler.dart';
import 'sync/handlers/document_upload_handler.dart';
import 'sync/handlers/field_handlers.dart';
import 'sync/handlers/report_handler.dart';
import 'time/server_clock.dart';
import 'sync/network_status.dart';
import 'sync/pending_actions.dart';
import 'sync/queue_kinds.dart';
import 'sync/queue_refresh_lock.dart';
import 'sync/sync_engine.dart';
import 'sync/sync_queue.dart';

/// Values created during start-up (see `bootstrap.dart`) and injected with
/// `ProviderScope.overrides`. Reading them without an override is a bug.
Never _missingOverride(String name) => throw StateError('$name must be overridden at start-up.');

final appConfigProvider = Provider<AppConfig>((ref) => _missingOverride('appConfigProvider'));
final appInfoProvider = Provider<AppInfo>((ref) => _missingOverride('appInfoProvider'));
final secureStoreProvider = Provider<SecureStore>((ref) => _missingOverride('secureStoreProvider'));
final appDatabaseProvider = Provider<AppDatabase>((ref) => _missingOverride('appDatabaseProvider'));
final originalsVaultProvider = Provider<OriginalsVault>((ref) => _missingOverride('originalsVaultProvider'));

/// Optional HTTP adapter override (tests use an in-memory adapter).
final httpClientAdapterProvider = Provider<HttpClientAdapter?>((ref) => null);

final tokenStoreProvider = Provider<TokenStore>((ref) => TokenStore(ref.watch(secureStoreProvider)));

final installationIdStoreProvider =
    Provider<InstallationIdStore>((ref) => InstallationIdStore(ref.watch(secureStoreProvider)));

final preferencesStoreProvider = Provider<PreferencesStore>((ref) => PreferencesStore(ref.watch(secureStoreProvider)));

final Provider<SessionManager> sessionManagerProvider = Provider<SessionManager>((ref) {
  final manager = SessionManager(
    tokenStore: ref.watch(tokenStoreProvider),
    refresh: (refreshToken) => requestTokenRefresh(ref.read(apiClientProvider), refreshToken),
    lock: QueueRefreshLock(ref.watch(syncQueueProvider), ref.watch(syncOwnerProvider)),
    storeLock: QueueRefreshLock.store(ref.watch(syncQueueProvider), ref.watch(syncOwnerProvider)),
  );
  ref.onDispose(manager.dispose);
  return manager;
});

final Provider<Dio> apiDioProvider = Provider<Dio>((ref) {
  final dio = createApiDio(
    config: ref.watch(appConfigProvider),
    appInfo: ref.watch(appInfoProvider),
    installationId: ref.watch(installationIdStoreProvider).get,
    sessions: ref.watch(sessionManagerProvider),
    adapter: ref.watch(httpClientAdapterProvider),
    serverClock: ref.watch(serverClockProvider),
  );
  ref.onDispose(dio.close);
  return dio;
});

final Provider<ApiClient> apiClientProvider = Provider<ApiClient>((ref) => ApiClient(ref.watch(apiDioProvider)));

final networkStatusProvider = Provider<NetworkStatus>((ref) {
  final config = ref.watch(appConfigProvider);
  return PlatformNetworkStatus(probe: () => probeApiHealth(ref.read(apiClientProvider), config.probeTimeout));
});

/// Live "has a network" flag; starts with the current state.
final onlineProvider = StreamProvider<bool>((ref) async* {
  final status = ref.watch(networkStatusProvider);
  yield await status.isOnline();
  yield* status.watchOnline();
});

final syncQueueProvider =
    Provider<SyncQueue>((ref) => SyncQueue(ref.watch(appDatabaseProvider), clock: ref.watch(clockProvider)));

final objectStorageClientProvider = Provider<ObjectStorageClient>((ref) {
  final client = ObjectStorageClient(adapter: ref.watch(httpClientAdapterProvider));
  ref.onDispose(client.close);
  return client;
});

/// Cancels the API requests of the outbox, and only those.
class OutboxRequests {
  CancelToken token = CancelToken();

  void cancel() {
    token.cancel();
    token = CancelToken();
  }
}

final outboxRequestsProvider = Provider<OutboxRequests>((ref) => OutboxRequests());

final localWorkStoreProvider =
    Provider<LocalWorkStore>((ref) => LocalWorkStore(ref.watch(appDatabaseProvider), clock: ref.watch(clockProvider)));

/// Client ids of actions that need a connection (`FieldAction`).
final pendingActionStoreProvider = Provider<PendingActionStore>(
  (ref) => PendingActionStore(ref.watch(appDatabaseProvider), clock: ref.watch(clockProvider)),
);

/// Handlers by queue kind. New kinds are added here: plain JSON writes use
/// [JsonRequestHandler]; writes that keep something from the answer extend
/// `RecordingHandler`.
final queueHandlersProvider = Provider<Map<String, QueueItemHandler>>((ref) {
  final requests = ref.watch(outboxRequestsProvider);
  final client = ApiClient(ref.watch(apiDioProvider), cancelToken: () => requests.token);
  final db = ref.watch(appDatabaseProvider);
  final clock = ref.watch(clockProvider);
  final work = ref.watch(localWorkStoreProvider);
  final json = JsonRequestHandler(client);
  final report = ReportHandler(client, db, clock);
  return {
    QueueKinds.locationConsent: json,
    QueueKinds.deviceUpdate: json,
    QueueKinds.captureEvent: json,
    QueueKinds.notificationRead: json,
    QueueKinds.siteReview: SiteReviewHandler(client, db, clock),
    QueueKinds.checkIn: CheckInHandler(client, db, clock),
    QueueKinds.attempt: AttemptHandler(client, work),
    QueueKinds.attemptSubmit: AttemptSubmitHandler(client, work),
    QueueKinds.serial: SerialHandler(client, db, clock),
    QueueKinds.complianceHold: report,
    QueueKinds.escalation: report,
    QueueKinds.signatureIssue: report,
    QueueKinds.document: DocumentUploadHandler(
      client: client,
      storage: ref.watch(objectStorageClientProvider),
      db: db,
      queue: ref.watch(syncQueueProvider),
      vault: ref.watch(originalsVaultProvider),
      clock: clock,
    ),
    QueueKinds.asset: AssetUploadHandler(
      client: client,
      storage: ref.watch(objectStorageClientProvider),
      db: db,
      queue: ref.watch(syncQueueProvider),
      vault: ref.watch(originalsVaultProvider),
      work: work,
      clock: clock,
    ),
  };
});

/// Lease name of this process's engine; the background task overrides it.
final syncOwnerProvider = Provider<String>((ref) => 'foreground');

final syncEngineProvider = Provider<SyncEngine>(
  (ref) => SyncEngine(
    queue: ref.watch(syncQueueProvider),
    handlers: ref.watch(queueHandlersProvider),
    owner: ref.watch(syncOwnerProvider),
    clock: ref.watch(clockProvider),
    canReachServer: () => ref.read(networkStatusProvider).canReachServer(),
    isSignedIn: (userId, companyId) async {
      final session = await ref.read(sessionManagerProvider).current();
      return session != null && RequestOwner(userId, companyId).matches(session);
    },
    cancelRequests: () {
      ref.read(outboxRequestsProvider).cancel();
      ref.read(objectStorageClientProvider).cancelUploads();
    },
    repairQueue: (userId) =>
        ref.read(localWorkStoreProvider).releaseReplacedRefusals(ref.read(syncQueueProvider), userId),
  ),
);
