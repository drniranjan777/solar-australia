import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../field/feed_repository.dart';
import '../field/field_providers.dart';
import '../providers.dart';
import '../time/server_clock.dart';
import 'handoff_models.dart';
import 'handoff_repository.dart';

final handoffRepositoryProvider = Provider<HandoffRepository>(
  (ref) => HandoffRepository(
    client: ref.watch(apiClientProvider),
    feeds: ref.watch(feedRepositoryProvider),
    actions: ref.watch(pendingActionStoreProvider),
    scope: requireUserScope(ref),
    clock: ref.watch(clockProvider),
  ),
);

/// M51, by job id. Invalidate to refresh.
final handoffProvider = StreamProvider.autoDispose.family<Feed<Handoff>, String>(
  (ref, jobId) => ref.watch(handoffRepositoryProvider).handoff(jobId),
);

/// The server's rows with the work of this device laid over them.
final handoffLinesProvider = Provider.autoDispose.family<List<HandoffLine>?, String>((ref, jobId) {
  final handoff = ref.watch(handoffProvider(jobId)).value?.data;
  return handoff == null ? null : handoffLines(handoff, ref.watch(jobViewProvider(jobId)).value);
});

/// Latest submission (M56), by job id. Invalidate to refresh.
final submissionReceiptProvider = StreamProvider.autoDispose.family<Feed<SubmissionReceipt>, String>(
  (ref, jobId) => ref.watch(handoffRepositoryProvider).receipt(jobId),
);
