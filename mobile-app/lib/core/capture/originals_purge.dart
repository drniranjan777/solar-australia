import 'package:drift/drift.dart';

import '../database/app_database.dart';
import '../field/job_package_store.dart';
import '../field/user_scope.dart';
import 'originals_vault.dart';

/// Whether a local original may be deleted (§0.6): the server has it and
/// verified its checksum, and it is no longer needed on site. Failed, held and
/// unsent originals are never deleted automatically.
bool mayPurgeOriginal({
  required LocalCapture capture,
  required bool taskAccepted,
  required bool jobApproved,
  required int? purgeAfterDays,
  required DateTime now,
}) {
  if (capture.fileName == null) return false;
  if (capture.state != LocalCaptureState.received && capture.state != LocalCaptureState.restricted) return false;
  final acknowledged = capture.acknowledgedAt;
  if (capture.verifiedAt == null || capture.serverAssetId == null || acknowledged == null) return false;
  if (taskAccepted || jobApproved) return true;
  return purgeAfterDays != null && now.difference(acknowledged) >= Duration(days: purgeAfterDays);
}

/// Frees space by deleting originals the server no longer needs from here.
class OriginalsPurge {
  OriginalsPurge({required this._db, required this._vault, required this._clock});

  final AppDatabase _db;
  final OriginalsVault _vault;
  final DateTime Function() _clock;

  /// [purgeAfterDays] comes from the server; while it is not provided (null),
  /// only accepted tasks and approved jobs release their originals.
  Future<int> run(UserScope scope, {int? purgeAfterDays}) async {
    final captures = await (_db.select(_db.localCaptures)
          ..where((c) =>
              c.userId.equals(scope.userId) & c.companyId.equals(scope.companyId) & c.fileName.isNotNull()))
        .get();
    final packages = <String, StoredPackage?>{};
    var removed = 0;
    for (final capture in captures) {
      final package = packages.containsKey(capture.jobId)
          ? packages[capture.jobId]
          : packages[capture.jobId] = await JobPackageStore(_db).load(scope, capture.jobId);
      final allowed = mayPurgeOriginal(
        capture: capture,
        taskAccepted: package?.package.task(capture.taskId)?.status == 'accepted',
        jobApproved: const {'approved', 'exported'}.contains(package?.package.job.status),
        purgeAfterDays: purgeAfterDays,
        now: _clock().toUtc(),
      );
      if (!allowed) continue;
      await _vault.delete(capture.fileName!);
      await (_db.update(_db.localCaptures)..where((c) => c.id.equals(capture.id)))
          .write(const LocalCapturesCompanion(fileName: Value(null)));
      removed++;
    }
    return removed;
  }
}
