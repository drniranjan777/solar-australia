import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' show AppLifecycleListener;

import '../../features/auth/application/auth_controller.dart';
import '../../features/auth/domain/auth_models.dart';
import '../database/app_database.dart';
import '../field/feed_repository.dart';
import '../field/field_api.dart';
import '../field/field_providers.dart';
import '../field/user_scope.dart';
import '../logging/app_logger.dart';
import '../network/api_error.dart';
import '../notifications/push_gateway.dart';
import '../providers.dart';
import '../time/server_clock.dart';
import 'background_sync.dart';
import 'backoff.dart';
import 'sync_engine.dart';
import 'sync_queue.dart';

/// What the Sync centre shows about the engine.
@immutable
class SyncStatus {
  const SyncStatus({this.running = false, this.lastReport});

  final bool running;
  final SyncRunReport? lastReport;

  SyncStatus copyWith({bool? running, SyncRunReport? lastReport}) =>
      SyncStatus(running: running ?? this.running, lastReport: lastReport ?? this.lastReport);
}

/// Decides when the outbox runs: after sign-in, when the connection returns,
/// when the app resumes, after new items are queued, on retry timers and on
/// request ("Retry uploads"). Also keeps stored packages and notifications
/// current, and hands unfinished work to the background task.
class SyncController extends Notifier<SyncStatus> {
  static final AppLogger _log = AppLogger('sync-controller');

  /// The app keeps its lease this long between renewals, so a crash blocks the
  /// background task only briefly.
  static const Duration _appLease = Duration(minutes: 2);
  static const Duration _appLeaseRenewal = Duration(minutes: 1);

  static const Duration _minRetryDelay = Duration(seconds: 5);
  static const ExponentialBackoff _offlineBackoff = ExponentialBackoff();

  Timer? _retryTimer;
  Timer? _leaseTimer;
  StreamSubscription<void>? _push;
  Future<SyncRunReport?>? _active;
  bool _again = false;
  bool _againIgnoringBackoff = false;
  final Set<String> _seen = {};

  /// Runs in a row that did not reach the server.
  int _unreached = 0;

  @override
  SyncStatus build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (next is AuthSignedIn && previous is! AuthSignedIn) {
        _enterForeground();
      } else if (next is! AuthSignedIn) {
        _seen.clear();
        _stopTimers();
      }
    }, fireImmediately: true);
    ref.listen<AsyncValue<bool>>(onlineProvider, (previous, next) {
      if (next.value == true && previous?.value != true) unawaited(_refreshAll());
    });
    ref.listen<AsyncValue<List<QueueItem>>>(queueItemsProvider, (_, next) {
      final fresh = [
        for (final item in next.value ?? const <QueueItem>[])
          if (item.state == QueueItemState.queued && item.attempts == 0 && _seen.add(item.id)) item,
      ];
      if (fresh.isNotEmpty) unawaited(kick());
    });
    final lifecycle = AppLifecycleListener(
      onShow: () => ref.read(serverClockProvider).returnedToApp(),
      onResume: _enterForeground,
      onHide: _leaveForeground,
    );
    ref.onDispose(() {
      lifecycle.dispose();
      _stopTimers();
    });
    return const SyncStatus();
  }

  void _stopTimers() {
    _retryTimer?.cancel();
    _leaseTimer?.cancel();
    unawaited(_push?.cancel());
    _push = null;
  }

  void _enterForeground() {
    if (ref.read(authControllerProvider) is! AuthSignedIn) return;
    _leaseTimer?.cancel();
    _leaseTimer = Timer.periodic(_appLeaseRenewal, (_) => unawaited(_holdAppLease()));
    _unreached = 0;
    _push ??= ref.read(pushGatewayProvider).signals.listen((_) => unawaited(refreshNotifications()));
    unawaited(() async {
      await _holdAppLease();
      if (!ref.mounted) return;
      // The background task may have rotated the tokens or lost the session.
      await ref.read(sessionManagerProvider).syncWithStore();
      if (ref.mounted) await _refreshAll();
    }());
  }

  void _leaveForeground() {
    final auth = ref.read(authControllerProvider);
    _stopTimers();
    if (auth is! AuthSignedIn) return;
    final userId = auth.me.user.id;
    final queue = ref.read(syncQueueProvider);
    unawaited(() async {
      await queue.releaseLease(SyncQueue.appLease(userId), 'foreground');
      if (await queue.pendingCount(userId) > 0) await ref.read(backgroundSyncSchedulerProvider).schedule();
    }());
  }

  Future<void> _holdAppLease() async {
    final auth = ref.read(authControllerProvider);
    if (auth is! AuthSignedIn) return;
    await ref.read(syncQueueProvider).acquireLease(SyncQueue.appLease(auth.me.user.id), 'foreground', _appLease);
  }

  Future<void> _refreshAll() async {
    await kick();
    if (!ref.mounted) return;
    await refreshNotifications();
    if (!ref.mounted || ref.read(userScopeProvider) == null) return;
    // Keeps the retention and offline limits of the office current.
    await ref.read(feedRepositoryProvider).profile().drain<void>();
    if (!ref.mounted || ref.read(userScopeProvider) == null) return;
    final saved = await ref.read(jobPackageRepositoryProvider).savedIds();
    await _refreshPackages(saved, PackageTrigger.appStart);
  }

  /// Runs the queue for the signed-in user. Returns null when there is no
  /// user or no network. A call during a run makes it run once more.
  Future<SyncRunReport?> kick({bool ignoreBackoff = false}) {
    final active = _active;
    if (active != null) {
      _again = true;
      _againIgnoringBackoff = _againIgnoringBackoff || ignoreBackoff;
      return active;
    }
    final run = _run(ignoreBackoff);
    _active = run;
    return run.whenComplete(() {
      _active = null;
      final again = _again && ref.mounted;
      final ignore = _againIgnoringBackoff;
      _again = _againIgnoringBackoff = false;
      if (again) unawaited(kick(ignoreBackoff: ignore));
    });
  }

  Future<SyncRunReport?> _run(bool ignoreBackoff) async {
    final auth = ref.read(authControllerProvider);
    if (auth is! AuthSignedIn) return null;
    if (!await ref.read(networkStatusProvider).isOnline()) return null;
    if (!ref.mounted) return null;
    state = state.copyWith(running: true);
    try {
      final report = await ref.read(syncEngineProvider).run(
            userId: auth.me.user.id,
            companyId: auth.me.company?.id,
            ignoreBackoff: ignoreBackoff,
          );
      if (!ref.mounted) return report;
      final now = ref.read(authControllerProvider);
      if (now is! AuthSignedIn || now.me.user.id != auth.me.user.id || now.me.company?.id != auth.me.company?.id) {
        // The run belonged to someone who has left: nothing of it concerns the next user.
        state = const SyncStatus();
        return report;
      }
      state = SyncStatus(lastReport: report);
      _unreached = report.stoppedOffline ? _unreached + 1 : 0;
      await _armRetryTimer(auth.me, report);
      if (report.busyElsewhere && ref.mounted) {
        // New items have no retry time of their own: look again once the other run may be done.
        _retryTimer?.cancel();
        _retryTimer = Timer(_minRetryDelay, () => unawaited(kick()));
      }
      if (report.syncedJobIds.isNotEmpty && ref.mounted) {
        unawaited(_refreshPackages(report.syncedJobIds, PackageTrigger.appStart));
      }
      return report;
    } catch (error, stackTrace) {
      _log.error('Sync run failed', error, stackTrace);
      if (ref.mounted) state = state.copyWith(running: false);
      return null;
    }
  }

  /// "Retry now" on one failed item.
  Future<SyncRunReport?> retryItem(String itemId) async {
    await ref.read(syncQueueProvider).retryNow(itemId);
    return kick();
  }

  /// "Send again" on an item the server refused.
  Future<SyncRunReport?> resendHeld(String itemId) async {
    await ref.read(captureServiceProvider).resend(itemId);
    return kick();
  }

  /// Reads the notifications; new ones about a saved job refresh its package.
  /// Returns the problem when the list could not be loaded.
  Future<ApiError?> refreshNotifications() async {
    final scope = ref.read(userScopeProvider);
    if (scope == null) return null;
    try {
      final fresh = await ref.read(notificationRepositoryProvider).refresh();
      if (!ref.mounted) return null;
      final saved = await ref.read(jobPackageRepositoryProvider).savedIds();
      if (!ref.mounted) return null;
      await _refreshPackages(
        {for (final n in fresh) ?n.jobId}.where(saved.contains),
        PackageTrigger.assignmentPush,
      );
      return null;
    } on ApiError catch (error) {
      return error;
    }
  }

  Future<void> _refreshPackages(Iterable<String> jobIds, PackageTrigger trigger) async {
    final scope = ref.read(userScopeProvider);
    if (scope == null) return;
    final repository = ref.read(jobPackageRepositoryProvider);
    final purge = ref.read(originalsPurgeProvider);
    for (final jobId in jobIds) {
      final result = await repository.refresh(jobId, trigger: trigger);
      if (!ref.mounted || !result.isReady && !(result.error?.statusCode == 404)) return;
    }
    try {
      final settings = await FeedRepository.savedSettings(ref.read(appDatabaseProvider), scope);
      await purge.run(scope, purgeAfterDays: settings.localPurgeDays);
    } catch (error) {
      _log.warning('Original could not be removed', error.runtimeType);
    }
  }

  Future<void> _armRetryTimer(Me me, SyncRunReport report) async {
    _retryTimer?.cancel();
    if (report.stoppedOffline) {
      // The phone may never announce that the server is back, only that it has a network.
      _retryTimer = Timer(_offlineBackoff.delayFor(_unreached), () => unawaited(kick()));
      return;
    }
    final next = await ref.read(syncQueueProvider).nextScheduledAttempt(me.user.id, companyId: me.company?.id);
    if (next == null || !ref.mounted) return;
    final delay = next.difference(ref.read(clockProvider)().toUtc());
    // An item can be due and still not sendable, e.g. while the background
    // task holds the queue; never spin on it.
    _retryTimer = Timer(delay < _minRetryDelay ? _minRetryDelay : delay, () => unawaited(kick()));
  }
}

final syncControllerProvider = NotifierProvider<SyncController, SyncStatus>(SyncController.new);

/// Signed-in user's queue (unsynced plus recently synced), newest first, with
/// live upload progress.
final queueItemsProvider = StreamProvider<List<QueueItem>>((ref) {
  final auth = ref.watch(authControllerProvider);
  if (auth is! AuthSignedIn) return Stream.value(const []);
  return ref.watch(syncQueueProvider).watchItems(auth.me.user.id, companyId: auth.me.company?.id);
});

/// Ids of unsent items that wait for an item the server refused. A retry does
/// not send them: they need attention like the refused item itself.
final blockedItemsProvider = StreamProvider<Set<String>>((ref) {
  final auth = ref.watch(authControllerProvider);
  if (auth is! AuthSignedIn) return Stream.value(const {});
  return ref.watch(syncQueueProvider).watchBlocked(auth.me.user.id);
});

final queueSummaryProvider = Provider<QueueSummary>((ref) {
  final items = ref.watch(queueItemsProvider).value ?? const <QueueItem>[];
  return QueueSummary.fromItems(items, blocked: ref.watch(blockedItemsProvider).value ?? const {});
});

/// Time of the last completed sync run (M03 sync row, M13 dark panel).
final lastSyncProvider = StreamProvider<DateTime?>((ref) {
  final auth = ref.watch(authControllerProvider);
  if (auth is! AuthSignedIn) return Stream.value(null);
  return ref.watch(syncQueueProvider).watchLastSuccessfulRun(auth.me.user.id);
});
