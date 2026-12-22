import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/documents/document_models.dart';
import '../../../core/documents/document_providers.dart';
import '../../../core/database/app_database.dart';
import '../../../core/field/field_providers.dart';
import '../../../core/field/models/field_profile.dart';
import '../../../core/handoff/handoff_providers.dart';
import '../../../core/providers.dart';
import '../../../core/sync/field_actions.dart';
import '../../../core/sync/sync_controller.dart';
import '../../auth/application/auth_controller.dart';
import '../../jobs/application/jobs_providers.dart';
import '../domain/leave_summary.dart';

/// Outbox of one job.
final leaveQueueProvider = Provider.autoDispose.family<LeaveQueue, String>(
  (ref, jobId) => LeaveQueue.of(
    ref.watch(queueItemsProvider).value ?? const <QueueItem>[],
    jobId: jobId,
    blocked: ref.watch(blockedItemsProvider).value ?? const {},
  ),
);

/// M51; null until the job is on this device.
final leaveSummaryProvider = Provider.autoDispose.family<LeaveSummary?, String>((ref, jobId) {
  final view = ref.watch(jobViewProvider(jobId)).value;
  if (view == null) return null;
  final feed = ref.watch(handoffProvider(jobId)).value;
  return LeaveSummary.of(
    view: view,
    handoff: feed?.data,
    queue: ref.watch(leaveQueueProvider(jobId)),
    online: ref.watch(isOnlineProvider),
    stale: feed != null && (feed.error != null || feed.refreshing),
  );
});

/// A submission was sent and its answer never arrived. It may be at the office.
final submissionUnconfirmedProvider = StreamProvider.autoDispose.family<bool, String>(
  (ref, jobId) => ref
      .watch(pendingActionStoreProvider)
      .watchUnconfirmed(requireUserScope(ref), FieldAction.fieldSubmission, jobId),
);

/// Whether the office lets this user upload documents.
final canUploadDocumentsProvider = Provider.autoDispose<bool>((ref) {
  final auth = ref.watch(authControllerProvider);
  return auth is AuthSignedIn && auth.me.can('documents.upload');
});

/// Upload limits the office set; empty until the profile was read once.
final documentLimitsProvider = FutureProvider.autoDispose<FieldAppSettings>(
  (ref) => ref.watch(documentServiceProvider).limits(),
);

/// Document of a task that M52 continues with: a draft, or one the office
/// refused and that can be corrected.
DocumentRecord? openDocument(List<DocumentRecord> documents, String taskId) {
  final own = documents.where((d) => d.row.taskId == taskId);
  return own.where((d) => d.row.state == LocalDocumentState.draft).firstOrNull ??
      own.where((d) => d.queueItem?.state == QueueItemState.held).firstOrNull;
}
