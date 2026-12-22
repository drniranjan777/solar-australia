import 'dart:convert';

import '../../database/app_database.dart';
import '../../network/api_client.dart';
import '../../network/api_error.dart';
import '../sync_engine.dart';

/// Base of handlers that send the stored JSON and keep something from the
/// answer. The item id is the `Idempotency-Key`.
abstract class RecordingHandler implements QueueItemHandler {
  RecordingHandler(this.client);

  final ApiClient client;

  /// Request path; override when part of it is only known at send time.
  Future<String> pathOf(QueueItem item) async => item.path;

  /// Request body. The API refuses unknown fields, so override this when the
  /// stored payload has some that only this device needs.
  Map<String, Object?>? bodyOf(QueueItem item) =>
      item.payloadJson == null ? null : jsonDecode(item.payloadJson!) as Map<String, Object?>;

  /// Stores what the server answered and returns the review reason, if the
  /// record is kept for restricted review.
  Future<String?> onAccepted(QueueItem item, Map<String, Object?> response);

  /// Called before the item is held.
  Future<void> onRejected(QueueItem item, ApiError error) async {}

  @override
  Future<QueueItemOutcome> send(QueueItem item) async {
    try {
      final response = await client.forOwner(item.userId, item.companyId).sendFull(
        item.method,
        await pathOf(item),
        body: bodyOf(item),
        headers: {'Idempotency-Key': item.id},
      );
      return ItemSynced(reviewReason: await onAccepted(item, response.json));
    } on ApiError catch (error) {
      final outcome = outcomeOf(error);
      if (outcome is ItemRejected) await onRejected(item, error);
      return outcome;
    }
  }
}
