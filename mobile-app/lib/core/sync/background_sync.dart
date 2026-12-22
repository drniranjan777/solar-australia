import 'dart:io' show Platform;

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:workmanager/workmanager.dart';

import '../../bootstrap.dart';
import '../logging/app_logger.dart';
import '../providers.dart';
import '../storage/token_store.dart';
import 'sync_queue.dart';

/// Asks the operating system to finish uploads after the app was left.
abstract interface class BackgroundSyncScheduler {
  /// [initialDelay] is honoured on iOS only; Android spaces retries itself.
  Future<void> schedule({Duration? initialDelay});
}

/// Same identifier as in Info.plist and AppDelegate.swift.
const String backgroundSyncTask = 'au.com.solara.field.sync';

/// WorkManager on Android, BGProcessingTask on iOS. The system decides when
/// (and, on iOS, whether) the task runs; the app sends everything itself as
/// soon as it is opened again.
class WorkmanagerSyncScheduler implements BackgroundSyncScheduler {
  const WorkmanagerSyncScheduler();

  static final AppLogger _log = AppLogger('background-sync');

  static Future<void> initialise() async {
    try {
      await Workmanager().initialize(backgroundSyncDispatcher);
    } catch (error) {
      // Uploads still run whenever the app is open.
      _log.warning('Background sync is not available', error.runtimeType);
    }
  }

  @override
  Future<void> schedule({Duration? initialDelay}) async {
    final constraints = Constraints(networkType: NetworkType.connected);
    try {
      if (Platform.isIOS) {
        await Workmanager().registerProcessingTask(
          backgroundSyncTask,
          backgroundSyncTask,
          initialDelay: initialDelay,
          constraints: constraints,
        );
      } else {
        await Workmanager().registerOneOffTask(
          backgroundSyncTask,
          backgroundSyncTask,
          constraints: constraints,
          existingWorkPolicy: ExistingWorkPolicy.replace,
          backoffPolicy: BackoffPolicy.exponential,
          backoffPolicyDelay: const Duration(minutes: 1),
        );
      }
    } catch (error) {
      _log.warning('Background sync could not be scheduled', error.runtimeType);
    }
  }
}

final backgroundSyncSchedulerProvider =
    Provider<BackgroundSyncScheduler>((ref) => const WorkmanagerSyncScheduler());

@pragma('vm:entry-point')
void backgroundSyncDispatcher() {
  Workmanager().executeTask((_, _) async {
    final done = await runBackgroundSync(openAppServices);
    // iOS does not repeat an unfinished task by itself.
    if (!done && Platform.isIOS) {
      await const WorkmanagerSyncScheduler().schedule(initialDelay: _iosRetryDelay);
    }
    return done;
  });
}

const Duration _iosRetryDelay = Duration(minutes: 5);

/// One background run. Returns false while there is something left to send, so
/// that the task runs again.
///
/// Sends only the queue of the stored session, never signs anyone in, and
/// stays out of the way while the app is on screen. A revoked session is
/// cleared here as in the app; unsent evidence is kept.
Future<bool> runBackgroundSync(
  Future<AppServices> Function() open, {
  List<Override> overrides = const [],
}) async {
  WidgetsFlutterBinding.ensureInitialized();
  final log = AppLogger('background-sync');
  AppServices? services;
  ProviderContainer? container;
  try {
    services = await open();
    container = ProviderContainer(
      retry: (_, _) => null,
      overrides: [...services.overrides, syncOwnerProvider.overrideWithValue('background'), ...overrides],
    );
    final session = await TokenStore(services.secureStore).read();
    if (session == null) return true;
    final queue = container.read(syncQueueProvider);
    if (await queue.isLeased(SyncQueue.appLease(session.userId))) return true;
    final report = await container
        .read(syncEngineProvider)
        .run(userId: session.userId, companyId: session.companyId);
    // Nothing can be sent until somebody signs in again.
    if (report.sessionEnded) return true;
    if (report.busyElsewhere || report.stoppedOffline || report.failed > 0) return false;
    final left = await queue.dueItems(
      userId: session.userId,
      companyId: session.companyId,
      ignoreBackoff: true,
      limit: 1,
    );
    return left.isEmpty;
  } catch (error, stackTrace) {
    log.error('Background sync failed', error.runtimeType, stackTrace);
    return false;
  } finally {
    container?.dispose();
    await services?.database.close();
  }
}
