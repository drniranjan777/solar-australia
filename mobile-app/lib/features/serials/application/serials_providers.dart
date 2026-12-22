import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/capture/local_work_store.dart';
import '../../../core/field/field_providers.dart';
import '../../../core/field/models/field_feeds.dart';
import '../../../core/field/models/server_asset.dart';
import '../../../core/network/api_error.dart';
import '../../../core/providers.dart';
import '../../../core/time/server_clock.dart';
import '../../auth/application/auth_controller.dart';
import '../domain/manual_serial.dart';

/// One serial to look up for one slot.
typedef SerialQuery = ({String taskId, String slotId, String value});

/// Server duplicate check across jobs. Null while there is no connection; the
/// server repeats the check when the scan is sent and its answer is final.
final serverDuplicateProvider = FutureProvider.autoDispose.family<DuplicateCheck?, SerialQuery>((ref, query) async {
  final online = await ref.watch(onlineProvider.future);
  if (!online) return null;
  try {
    return await ref
        .watch(fieldApiProvider)
        .duplicateCheck(taskId: query.taskId, value: query.value, slotId: query.slotId);
  } on ApiError {
    return null;
  }
});

/// A registered original with its short-lived preview link.
final serverAssetProvider = FutureProvider.autoDispose.family<ServerAsset, String>(
  (ref, assetId) => ref.watch(fieldApiProvider).asset(assetId),
);

/// `01 / original` for an attempt the server numbered; null until then.
final attemptLabelProvider = FutureProvider.autoDispose.family<String?, String>((ref, attemptId) async {
  final attempt =
      await LocalWorkStore(ref.watch(appDatabaseProvider), clock: ref.watch(clockProvider)).attempt(attemptId);
  final number = attempt?.attemptNo;
  if (number == null) return null;
  return '${'$number'.padLeft(2, '0')} / ${attempt!.issueId == null ? 'original' : 'resubmission'}';
});

/// The signed-in user may type a serial that cannot be scanned.
final canTypeSerialProvider = Provider<bool>((ref) {
  final auth = ref.watch(authControllerProvider);
  return auth is AuthSignedIn && auth.me.can(manualSerialPermission);
});
