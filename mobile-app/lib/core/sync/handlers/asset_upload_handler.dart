import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';

import '../../capture/local_work_store.dart';
import '../../capture/originals_vault.dart';
import '../../database/app_database.dart';
import '../../network/api_client.dart';
import '../../network/api_error.dart';
import '../../network/json_reader.dart';
import '../../network/object_storage_client.dart';
import '../sync_engine.dart';
import '../sync_queue.dart';

/// `asset`: uploads an encrypted original and registers it (§0.8).
///
/// Upload session, parts and progress are stored after every step, so a kill
/// at any point continues where it stopped. The bytes always come from the
/// encrypted original and are never re-encoded.
class AssetUploadHandler implements QueueItemHandler {
  AssetUploadHandler({
    required this._client,
    required this._storage,
    required this._db,
    required this._queue,
    required this._vault,
    required this._work,
    required this._clock,
  });

  static const Uuid _uuid = Uuid();

  /// Server answers after which the file is sent again from the original.
  static const Set<String> _resendCodes = {'CHECKSUM_MISMATCH', 'SIZE_MISMATCH', 'UPLOAD_INCOMPLETE'};

  /// The session is gone, not the photo: a new one is started. Never a refusal.
  static const Set<String> _closedCodes = SyncQueue.closedUploadCodes;

  final ApiClient _client;
  final ObjectStorageClient _storage;
  final AppDatabase _db;
  final SyncQueue _queue;
  final OriginalsVault _vault;
  final LocalWorkStore _work;
  final DateTime Function() _clock;

  @override
  Future<QueueItemOutcome> send(QueueItem item) => AssetUploadHandler(
        client: _client.forOwner(item.userId, item.companyId),
        storage: _storage,
        db: _db,
        queue: _queue,
        vault: _vault,
        work: _work,
        clock: _clock,
      )._send(item);

  Future<QueueItemOutcome> _send(QueueItem item) async {
    final capture = await _capture(item.id);
    if (capture == null || capture.fileName == null) {
      return const ItemRejected(code: 'ORIGINAL_MISSING', message: 'The original is no longer on this device.');
    }
    try {
      final uploadId = await _upload(item, capture);
      return await _register(capture, uploadId);
    } on ApiError catch (error) {
      if (!_closedCodes.contains(error.code)) return outcomeOf(error);
      await _queue.clearUpload(item.id);
      return ItemRetryLater(_retryable(error));
    } on VaultException {
      return _damaged;
    }
  }

  static const ItemRejected _damaged = ItemRejected(
    code: 'ORIGINAL_DAMAGED',
    message: 'The saved original could not be read. Contact your administrator before taking it again.',
  );

  /// Kept and retried with backoff instead of being held: the original is fine.
  static ApiError _retryable(ApiError error) =>
      ApiError(kind: ApiErrorKind.server, code: error.code, message: error.message);

  Future<LocalCapture?> _capture(String id) =>
      (_db.select(_db.localCaptures)..where((c) => c.id.equals(id))).getSingleOrNull();

  /// Brings the file to `verified` and returns the upload id.
  Future<String> _upload(QueueItem item, LocalCapture capture) async {
    var plan = await _plan(item.id, capture, item.uploadId);
    for (var round = 0;; round++) {
      final uploadId = plan.requireString('uploadId');
      final status = plan.requireString('status');
      if (status == 'verified') {
        await _markVerified(capture.id);
        return uploadId;
      }
      try {
        if (status == 'open') await _sendParts(item, capture, plan);
        await _complete(item, capture, uploadId);
        await _markVerified(capture.id);
        return uploadId;
      } on ApiError catch (error) {
        // Expired links need a fresh plan; a failed check or a closed session needs the whole file again.
        final expired = error.statusCode == 403 && !error.fromApi;
        final resend = _resendCodes.contains(error.code);
        final closed = _closedCodes.contains(error.code);
        if (round > 0 || !(expired || resend || closed)) {
          if (!resend) rethrow;
          await _queue.clearUpload(item.id);
          throw _retryable(error);
        }
        if (resend) await _checkOriginal(capture);
        plan = await _plan(item.id, capture, expired ? uploadId : null);
      }
    }
  }

  /// Continues the stored session when it is still usable, else starts one.
  Future<Map<String, Object?>> _plan(String itemId, LocalCapture capture, String? uploadId) async {
    if (uploadId != null) {
      try {
        final plan = await _client.getJson('/field/uploads/$uploadId');
        if (const {'open', 'completed', 'verified'}.contains(plan.optString('status'))) return plan;
      } on ApiError catch (error) {
        if (error.statusCode != 404 && !_closedCodes.contains(error.code)) rethrow;
      }
    }
    await _queue.clearUpload(itemId);
    return _start(capture);
  }

  /// The client asset id identifies the upload; the header key is new each
  /// time, so a stored answer with expired links is never replayed.
  Future<Map<String, Object?>> _start(LocalCapture capture) async {
    final plan = await _client.postJson(
      '/field/uploads',
      body: {
        'clientAssetId': capture.id,
        'sha256': capture.sha256,
        'sizeBytes': capture.sizeBytes,
        'mimeType': capture.mimeType,
        'taskId': capture.taskId,
      },
      headers: {'Idempotency-Key': _uuid.v4()},
    );
    if (plan.optString('uploadId') == null) throw ApiError.invalidResponse('upload session missing');
    await _queue.startUpload(
      capture.id,
      uploadId: plan.requireString('uploadId'),
      parts: [for (final p in plan.objectList('parts')) (p.requireInt('partNo'), p.requireInt('sizeBytes'))],
    );
    return plan;
  }

  Future<void> _sendParts(QueueItem item, LocalCapture capture, Map<String, Object?> plan) async {
    final total = max(1, capture.sizeBytes);
    var reported = 0.0;
    var done = 0;
    void progress(int sent) {
      final value = (done + sent) / total;
      // Registration follows the upload, so the bar stays below 100 %.
      if (value - reported < 0.05 && value < 1) return;
      reported = value;
      _queue.setProgress(item.id, min(value, 0.99)).ignore();
    }

    final single = plan.optObject('single');
    if (single != null) {
      final bytes = await _vault.read(capture.fileName!);
      await _storage.put(single.requireString('url'), bytes: bytes, headers: _headers(single), onProgress: progress);
      done = bytes.length;
    } else {
      final partSize = plan.requireInt('partSize');
      final uploaded = {for (final n in plan['uploadedParts'] as List? ?? const []) (n as num).toInt()};
      final targets = [...plan.objectList('parts')]..sort((a, b) => a.requireInt('partNo').compareTo(b.requireInt('partNo')));
      done = uploaded.length * partSize;
      for (final target in targets) {
        final number = target.requireInt('partNo');
        if (uploaded.contains(number)) continue;
        final start = (number - 1) * partSize;
        final size = min(partSize, capture.sizeBytes - start);
        final bytes = await _vault.readRange(capture.fileName!, start, size);
        final etag = await _storage.put(
          target.requireString('url'),
          bytes: bytes,
          headers: _headers(target),
          onProgress: progress,
        );
        await _queue.markPartUploaded(item.id, number, etag);
        done += size;
      }
    }
    await _queue.setProgress(item.id, 0.99);
  }

  static Map<String, String> _headers(Map<String, Object?> target) =>
      {for (final e in (target.optObject('headers') ?? const {}).entries) e.key: '${e.value}'};

  Future<void> _complete(QueueItem item, LocalCapture capture, String uploadId) async {
    final parts = await _queue.uploadParts(item.id);
    final known = parts.isNotEmpty && parts.every((p) => p.etag != null);
    await _client.postJson('/field/uploads/$uploadId/complete', body: {
      // Without every ETag the server lists the stored parts itself.
      if (known) 'parts': [for (final p in parts) {'partNo': p.partNumber, 'etag': p.etag}],
      'clientAttemptCount': item.attempts + 1,
      'clientLastErrorCode': ?item.lastErrorCode,
    });
  }

  Future<void> _markVerified(String id) => _update(id, LocalCapturesCompanion(verifiedAt: Value(_clock().toUtc())));

  Future<void> _update(String id, LocalCapturesCompanion changes) =>
      (_db.update(_db.localCaptures)..where((c) => c.id.equals(id)))
          .write(changes.copyWith(updatedAt: Value(_clock().toUtc())));

  /// The server saw other bytes than were captured: make sure ours are intact.
  Future<void> _checkOriginal(LocalCapture capture) async {
    final bytes = await _vault.read(capture.fileName!);
    if (sha256.convert(bytes).toString() != capture.sha256) throw const VaultException('checksum differs');
  }

  /// An attempt that took over from a closed one has no queue item of its own.
  /// For a correction the server must hear first which request it answers;
  /// registering a photo alone would open an ordinary attempt.
  Future<void> _announceCorrection(String attemptId) async {
    final attempt = await _work.attempt(attemptId);
    if (attempt == null || attempt.issueId == null || attempt.serverAttemptId != null) return;
    if (await _queue.findById(attemptId) != null) return;
    final answer = await _client.postJson(
      '/field/tasks/${attempt.taskId}/attempts',
      body: LocalWorkStore.attemptBody(attempt),
      headers: {'Idempotency-Key': attemptId},
    );
    await _work.recordServerAttempt(
      attemptId,
      serverAttemptId: answer.requireString('attemptId'),
      attemptNo: answer.optInt('attemptNo'),
    );
  }

  Future<QueueItemOutcome> _register(LocalCapture capture, String uploadId) async {
    var attemptId = capture.attemptId;
    var key = capture.id;
    for (var round = 0;; round++) {
      try {
        await _announceCorrection(attemptId);
        final response = await _client.sendFull(
          'POST',
          '/field/tasks/${capture.taskId}/assets',
          body: {
            ...jsonDecode(capture.metadataJson) as Map<String, Object?>,
            'clientAttemptId': attemptId,
            'uploadId': uploadId,
          },
          headers: {'Idempotency-Key': key},
        );
        final json = response.json;
        final restricted = response.statusCode == 202 ? (json.optString('restrictedReason') ?? 'restricted_review') : null;
        await _db.transaction(() async {
          await _update(
            capture.id,
            LocalCapturesCompanion(
              state: Value(restricted == null ? LocalCaptureState.received : LocalCaptureState.restricted),
              serverAssetId: Value(json.requireString('assetId')),
              reference: Value(json.optString('reference')),
              reviewState: Value(json.optString('reviewState')),
              restrictedReason: Value(restricted),
              serverReceivedAt: Value(json.optDateTime('serverReceivedAt')),
              acknowledgedAt: Value(_clock().toUtc()),
            ),
          );
          final serverAttempt = json.optString('attemptId');
          if (serverAttempt != null) await _work.recordServerAttempt(attemptId, serverAttemptId: serverAttempt);
        });
        return ItemSynced(reviewReason: restricted);
      } on ApiError catch (error) {
        if (round > 1) rethrow;
        switch (error.code) {
          case 'ATTEMPT_CLOSED':
            attemptId = await _work.moveToNewAttempt(capture);
            key = _uuid.v4();
          case 'IDEMPOTENCY_KEY_REUSED':
            // Same capture, other upload session: the client asset id in the body still prevents a second record.
            key = _uuid.v4();
          default:
            rethrow;
        }
      }
    }
  }
}
