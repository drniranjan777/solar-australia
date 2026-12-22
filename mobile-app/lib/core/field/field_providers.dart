import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../capture/capture_service.dart';
import '../capture/check_in_service.dart';
import '../capture/originals_purge.dart';
import '../capture/storage_gateway.dart';
import '../notifications/notification_repository.dart';
import '../providers.dart';
import '../time/server_clock.dart';
import 'feed_repository.dart';
import 'field_api.dart';
import 'job_package_repository.dart';
import 'job_package_store.dart';
import 'local_evidence.dart';
import 'models/field_feeds.dart';
import 'models/field_profile.dart';
import 'rules/job_view.dart';
import 'user_scope.dart';

/// Repositories and reads shared by every field feature. They belong to the
/// signed-in user and are rebuilt when the user or company changes.

/// Signed-in user and company; throws [NoUserScopeException] without one.
UserScope requireUserScope(Ref ref) => ref.watch(userScopeProvider) ?? (throw const NoUserScopeException());

final fieldApiProvider = Provider<FieldApi>((ref) => FieldApi(ref.watch(apiClientProvider)));

final jobPackageRepositoryProvider = Provider<JobPackageRepository>(
  (ref) => JobPackageRepository(
    api: ref.watch(fieldApiProvider),
    store: JobPackageStore(ref.watch(appDatabaseProvider)),
    scope: requireUserScope(ref),
    clock: ref.watch(clockProvider),
  ),
);

final feedRepositoryProvider = Provider<FeedRepository>(
  (ref) => FeedRepository(
    api: ref.watch(fieldApiProvider),
    db: ref.watch(appDatabaseProvider),
    scope: requireUserScope(ref),
    clock: ref.watch(clockProvider),
  ),
);

final notificationRepositoryProvider = Provider<NotificationRepository>(
  (ref) => NotificationRepository(
    api: ref.watch(fieldApiProvider),
    db: ref.watch(appDatabaseProvider),
    queue: ref.watch(syncQueueProvider),
    scope: requireUserScope(ref),
    clock: ref.watch(clockProvider),
  ),
);

final localEvidenceStoreProvider =
    Provider<LocalEvidenceStore>((ref) => LocalEvidenceStore(ref.watch(appDatabaseProvider)));

final captureServiceProvider = Provider<CaptureService>(
  (ref) => CaptureService(
    scope: requireUserScope(ref),
    db: ref.watch(appDatabaseProvider),
    queue: ref.watch(syncQueueProvider),
    vault: ref.watch(originalsVaultProvider),
    storage: ref.watch(storageGatewayProvider),
    serverClock: ref.watch(serverClockProvider),
    network: ref.watch(networkStatusProvider),
    clock: ref.watch(clockProvider),
    appVersion: ref.watch(appInfoProvider).wireVersion,
  ),
);

final checkInServiceProvider = Provider<CheckInService>(
  (ref) => CheckInService(
    scope: requireUserScope(ref),
    db: ref.watch(appDatabaseProvider),
    queue: ref.watch(syncQueueProvider),
    serverClock: ref.watch(serverClockProvider),
    network: ref.watch(networkStatusProvider),
    clock: ref.watch(clockProvider),
  ),
);

final originalsPurgeProvider = Provider<OriginalsPurge>(
  (ref) => OriginalsPurge(
    db: ref.watch(appDatabaseProvider),
    vault: ref.watch(originalsVaultProvider),
    clock: ref.watch(clockProvider),
  ),
);

/// M03 aggregate: cached copy, then the server's. Invalidate to refresh.
final homeFeedProvider = StreamProvider.autoDispose<Feed<FieldHome>>((ref) => ref.watch(feedRepositoryProvider).home());

/// Own credentials and app settings (M24, M42). Invalidate to refresh.
final fieldProfileProvider =
    StreamProvider.autoDispose<Feed<FieldProfile>>((ref) => ref.watch(feedRepositoryProvider).profile());

/// Job lists (M22, M42, M43). Also marks stored packages stale.
final jobsFeedProvider = StreamProvider.autoDispose.family<Feed<JobListPage>, JobScope>((ref, scope) async* {
  final packages = ref.watch(jobPackageRepositoryProvider);
  await for (final feed in ref.watch(feedRepositoryProvider).jobs(scope)) {
    if (feed.data != null && !feed.refreshing && feed.error == null) await packages.noteListVersions(feed.data!.items);
    yield feed;
  }
});

/// M33. Read only when the job's `permissions.canSeeContacts` allows it.
final contactsFeedProvider = StreamProvider.autoDispose.family<Feed<JobContacts>, String>(
  (ref, jobId) => ref.watch(feedRepositoryProvider).contacts(jobId),
);

/// Stored notifications, newest first. Refreshed by the sync controller.
final notificationsProvider = StreamProvider.autoDispose<List<FieldNotification>>(
  (ref) => ref.watch(notificationRepositoryProvider).watch(),
);

final unreadNotificationsProvider = Provider.autoDispose<int>(
  (ref) => (ref.watch(notificationsProvider).value ?? const []).where((n) => !n.isRead).length,
);

/// Packages saved on this device, by job id ("Saved offline").
final savedPackagesProvider = StreamProvider.autoDispose<Map<String, SavedPackageInfo>>(
  (ref) => ref.watch(jobPackageRepositoryProvider).watchSaved(),
);

final storedPackageProvider = StreamProvider.autoDispose.family<StoredPackage?, String>(
  (ref, jobId) => ref.watch(jobPackageRepositoryProvider).watch(jobId),
);

final localEvidenceProvider = StreamProvider.autoDispose.family<LocalEvidence, String>(
  (ref, jobId) => ref.watch(localEvidenceStoreProvider).watchJob(requireUserScope(ref), jobId),
);

/// The job with local work laid over it. Data is null when the job was never
/// downloaded to this device (or is no longer assigned).
final jobViewProvider = Provider.autoDispose.family<AsyncValue<JobView?>, String>((ref, jobId) {
  final stored = ref.watch(storedPackageProvider(jobId));
  final local = ref.watch(localEvidenceProvider(jobId));
  if (stored.hasError) return AsyncError(stored.error!, stored.stackTrace!);
  if (local.hasError) return AsyncError(local.error!, local.stackTrace!);
  if (!stored.hasValue || !local.hasValue) return const AsyncLoading();
  final package = stored.value;
  return AsyncData(package == null ? null : buildJobView(package, local.value!));
});

/// Downloads the job when a job screen opens; watch it next to
/// [jobViewProvider] and invalidate it to refresh. The stored copy stays
/// usable whatever the outcome.
final jobRefreshProvider = FutureProvider.autoDispose.family<PackageRefreshResult, String>(
  (ref, jobId) => ref.watch(jobPackageRepositoryProvider).refresh(jobId, trigger: PackageTrigger.jobOpened),
);

/// One capture of the signed-in user; null for unknown ids.
final captureProvider = StreamProvider.autoDispose.family<CaptureRecord?, String>(
  (ref, captureId) => ref.watch(localEvidenceStoreProvider).watchCapture(requireUserScope(ref), captureId),
);

/// Decrypted original for display, kept in memory only while it is shown.
/// Null when the original is no longer on this device.
final originalBytesProvider = FutureProvider.autoDispose.family<Uint8List?, String>(
  (ref, captureId) => ref.watch(captureServiceProvider).readOriginal(captureId),
);

/// Photos taken but neither used nor retaken (app closed on a review screen).
final draftCapturesProvider = StreamProvider.autoDispose<List<CaptureRecord>>(
  (ref) => ref.watch(localEvidenceStoreProvider).watchDrafts(requireUserScope(ref)),
);
