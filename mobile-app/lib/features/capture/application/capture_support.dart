import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/field/field_providers.dart';
import '../../../core/field/models/server_asset.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/field/user_scope.dart';
import '../../../core/time/server_clock.dart';

/// Re-evaluates the age of the GPS reading and the clock once a second.
final captureTickProvider =
    StreamProvider.autoDispose<int>((ref) => Stream.periodic(const Duration(seconds: 1), (i) => i));

/// Device time, refreshed every second while watched.
DateTime watchNow(WidgetRef ref) {
  ref.watch(captureTickProvider);
  return ref.watch(clockProvider)();
}

/// The job as stored right now. After a write, the watched view may be one
/// event behind, which would offer the step that was just finished.
Future<JobView?> readJobView(WidgetRef ref, String jobId) async {
  final scope = ref.read(userScopeProvider);
  if (scope == null) return null;
  final packages = ref.read(jobPackageRepositoryProvider);
  final evidence = ref.read(localEvidenceStoreProvider);
  final stored = await packages.load(jobId);
  return stored == null ? null : buildJobView(stored, await evidence.loadJob(scope, jobId));
}

/// An original that is on the server but not on this device.
final serverAssetProvider = FutureProvider.autoDispose.family<ServerAsset, String>(
  (ref, assetId) => ref.watch(fieldApiProvider).asset(assetId),
);
