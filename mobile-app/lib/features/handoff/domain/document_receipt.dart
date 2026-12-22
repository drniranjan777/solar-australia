import '../../../core/documents/document_models.dart';
import '../../../core/field/local_evidence.dart';

/// Stage of a sent document (M56).
enum DocumentStage {
  /// Never sent: only a draft on this device.
  draft,
  queued,
  uploading,

  /// The last try failed; the app tries again by itself.
  failed,
  received,

  /// Refused: the office does not have it.
  refused;

  static DocumentStage of(DocumentRecord record) => switch (record.syncState) {
        LocalSyncState.draft => draft,
        LocalSyncState.uploading => uploading,
        LocalSyncState.failed => failed,
        LocalSyncState.refused || LocalSyncState.duplicate => refused,
        LocalSyncState.synced || LocalSyncState.held => received,
        LocalSyncState.queued => queued,
      };

  bool get isOnItsWay => this == queued || this == uploading || this == failed;
}

/// "Review" of a received document. [current] is the same document in the
/// office's list, when that is known: newer than the receipt.
String documentReviewLabel(DocumentReceipt receipt, JobDocument? current) {
  switch (current?.displayState) {
    case 'reviewed':
      return 'Approved';
    case 'returned':
      return 'Correction requested';
    case 'superseded':
      return 'Replaced by a newer version';
    case 'blocked':
      return 'File rejected: failed safety check';
  }
  return switch (receipt.reviewStatus) {
    'accepted' => 'Approved',
    'returned' => 'Correction requested',
    _ => 'Pending',
  };
}

/// Why the office did not take the document, as far as it said.
String refusalText(DocumentRecord record) {
  final message = record.queueItem?.lastErrorMessage?.trim() ?? '';
  return message.isEmpty ? 'Check the details, or choose the file again.' : message;
}

/// Whether the office sent the document back, so a new version is needed.
bool needsNewVersion(DocumentReceipt receipt, JobDocument? current) =>
    const {'returned', 'blocked'}.contains(current?.displayState) ||
    (current == null && receipt.reviewStatus == 'returned');
