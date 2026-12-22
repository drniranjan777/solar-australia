import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/app_database.dart';
import '../../../core/field/field_providers.dart';
import '../../../core/field/job_package_repository.dart';
import '../../../core/providers.dart';
import '../../../core/sync/queue_kinds.dart';
import '../../../core/sync/sync_controller.dart';
import '../../../core/time/site_time.dart';
import '../../auth/application/auth_controller.dart';

/// Times in the company's zone, for lists that span several sites.
final companyTimeProvider = Provider<SiteTime>((ref) {
  final auth = ref.watch(authControllerProvider);
  return SiteTime(auth is AuthSignedIn ? auth.me.company?.timezone : null);
});

/// Times on the site of a job; the company's zone until the job is saved here.
final jobTimeProvider = Provider.autoDispose.family<SiteTime, String?>((ref, jobId) {
  final zone = jobId == null ? null : ref.watch(storedPackageProvider(jobId)).value?.package.job.site?.timezone;
  return zone == null ? ref.watch(companyTimeProvider) : SiteTime(zone);
});

final isOnlineProvider = Provider<bool>((ref) => ref.watch(onlineProvider).value ?? true);

/// The job is shown from this device because the server could not be reached.
final jobOfflineProvider = Provider.autoDispose.family<bool, String>(
  (ref, jobId) =>
      !ref.watch(isOnlineProvider) || ref.watch(jobRefreshProvider(jobId)).value?.outcome == PackageRefresh.offline,
);

/// Uploads of a job that need a retry.
final failedUploadsProvider = Provider.autoDispose.family<int, String>(
  (ref, jobId) => (ref.watch(queueItemsProvider).value ?? const <QueueItem>[])
      .where((i) => i.jobId == jobId && i.state == QueueItemState.failed)
      .length,
);

/// Records of a job still on their way to the server (M03, M22). One it
/// refused, or one that waits for it, does not upload by waiting.
final waitingRecordsProvider = Provider.autoDispose.family<int, String>(
  (ref, jobId) {
    final blocked = ref.watch(blockedItemsProvider).value ?? const {};
    return ref
        .watch(unsentEvidenceProvider)
        .where((i) => i.jobId == jobId && i.state != QueueItemState.held && !blocked.contains(i.id))
        .length;
  },
);

/// Evidence on this device the server has not acknowledged, oldest first (M31).
final unsentEvidenceProvider = Provider.autoDispose<List<QueueItem>>((ref) {
  const evidence = {QueueKinds.asset, QueueKinds.serial, QueueKinds.checkIn, QueueKinds.siteReview};
  DateTime taken(QueueItem i) => i.capturedAt ?? i.createdAt;
  return [
    for (final item in ref.watch(queueItemsProvider).value ?? const <QueueItem>[])
      if (evidence.contains(item.kind) && item.state != QueueItemState.synced) item,
  ]..sort((a, b) => taken(a).compareTo(taken(b)));
});
