import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';

import '../../capture/originals_vault.dart';
import '../../database/app_database.dart';
import '../../network/api_client.dart';
import '../../network/api_error.dart';
import '../../network/json_reader.dart';
import '../../network/object_storage_client.dart';
import '../sync_engine.dart';
import '../sync_queue.dart';

/// `document`: uploads a chosen file and registers it as a new version (M52).
///
/// The server finds the upload by the document id, so every attempt asks for
/// the plan again and continues with the parts that are missing. Registration
/// completes the upload and verifies the checksum.
class DocumentUploadHandler implements QueueItemHandler {
  DocumentUploadHandler({
    required this._client,
    required this._storage,
    required this._db,
    required this._queue,
    required this._vault,
    required this._clock,
  });

  static const Uuid _uuid = Uuid();

  /// The server saw other bytes than were sent: the file goes again.
  static const Set<String> _resendCodes = {
    'CHECKSUM_MISMATCH', 'SIZE_MISMATCH', 'UPLOAD_INCOMPLETE', 'PART_MISSING', ...SyncQueue.closedUploadCodes,
  };

  final ApiClient _client;
  final ObjectStorageClient _storage;
  final AppDatabase _db;
  final SyncQueue _queue;
  final OriginalsVault _vault;
  final DateTime Function() _clock;

  @override
  Future<QueueItemOutcome> send(QueueItem item) async {
    final client = _client.forOwner(item.userId, item.companyId);
    final document =
        await (_db.select(_db.localDocuments)..where((d) => d.id.equals(item.id))).getSingleOrNull();
    final file = document?.vaultFile;
    if (document == null || file == null) {
      return const ItemRejected(code: 'ORIGINAL_MISSING', message: 'The document is no longer on this device.');
    }
    try {
      for (var round = 0;; round++) {
        try {
          final (uploadId, duplicate) = await _upload(client, item, document, file);
          return await _register(client, item, document, uploadId, duplicate);
        } on ApiError catch (error) {
          // Expired links need a fresh plan.
          final expired = error.statusCode == 403 && !error.fromApi;
          final resend = _resendCodes.contains(error.code);
          if (!expired && !resend) rethrow;
          if (resend) await _checkFile(document, file);
          if (round == 0) continue;
          // The file itself was not judged: kept and tried again later.
          return ItemRetryLater(ApiError(kind: ApiErrorKind.server, code: error.code, message: error.message));
        }
      }
    } on ApiError catch (error) {
      final outcome = outcomeOf(error);
      if (outcome is ItemRejected && error.code == 'DUPLICATE_FILE') {
        await _update(document.id, LocalDocumentsCompanion(duplicateJson: Value(jsonEncode(error.details))));
      }
      return outcome;
    } on VaultException {
      return const ItemRejected(
        code: 'ORIGINAL_DAMAGED',
        message: 'The saved document could not be read. Choose the file again.',
      );
    }
  }

  /// Sends what the server does not have yet. Returns the upload id, and the
  /// `DUPLICATE_FILE` answer when it may be about this very document.
  Future<(String, ApiError?)> _upload(ApiClient client, QueueItem item, LocalDocument document, String file) async {
    final Map<String, Object?> plan;
    try {
      plan = await client.postJson(
        '/field/jobs/${document.jobId}/documents/uploads',
        body: {
          'clientDocumentId': document.id,
          'fileName': document.fileName,
          'mimeType': document.mimeType,
          'sizeBytes': document.sizeBytes,
          'sha256': document.sha256,
          'group': document.docGroup,
        },
        headers: {'Idempotency-Key': _uuid.v4()},
      );
    } on ApiError catch (error) {
      // An earlier attempt may have registered it and lost the answer.
      // Registering again settles it.
      if (error.code == 'DUPLICATE_FILE' && item.uploadId != null) return (item.uploadId!, error);
      rethrow;
    }
    final uploadId = plan.requireString('uploadId');
    final parts = plan.objectList('parts');
    if (item.uploadId != uploadId) {
      await _queue.startUpload(
        item.id,
        uploadId: uploadId,
        parts: [for (final p in parts) (p.requireInt('partNo'), p.requireInt('sizeBytes'))],
      );
    }
    if (plan.requireString('status') != 'open') return (uploadId, null);

    final url = plan.optString('putUrl');
    if (url != null) {
      final bytes = await _vault.read(file);
      await _storage.put(url, bytes: bytes, headers: _headers(plan), onProgress: _progress(item.id, 0, document.sizeBytes));
    } else {
      final partSize = plan.requireInt('partSize');
      var done = plan.objectList('uploadedParts').fold(0, (sum, p) => sum + p.requireInt('size'));
      for (final part in parts) {
        final start = (part.requireInt('partNo') - 1) * partSize;
        final bytes = await _vault.readRange(file, start, min(partSize, document.sizeBytes - start));
        final etag = await _storage.put(
          part.requireString('url'),
          bytes: bytes,
          headers: _headers(part),
          onProgress: _progress(item.id, done, document.sizeBytes),
        );
        await _queue.markPartUploaded(item.id, part.requireInt('partNo'), etag);
        done += bytes.length;
      }
    }
    await _queue.setProgress(item.id, 0.99);
    return (uploadId, null);
  }

  Future<QueueItemOutcome> _register(
    ApiClient client,
    QueueItem item,
    LocalDocument document,
    String uploadId,
    ApiError? duplicate,
  ) async {
    final Map<String, Object?> response;
    try {
      response = await client.postJson(
        '/field/jobs/${document.jobId}/documents',
        body: {
          'clientDocumentId': document.id,
          'uploadId': uploadId,
          'group': document.docGroup,
          'certificateReference': ?document.certificateReference,
          'issueDate': ?document.issueDate,
          'taskId': ?document.taskId,
          'clientAttemptCount': item.attempts + 1,
          'clientLastErrorCode': ?item.lastErrorCode,
        },
        headers: {'Idempotency-Key': _uuid.v4()},
      );
    } on ApiError catch (error) {
      if (duplicate != null && error.refusedByApi) throw duplicate;
      rethrow;
    }
    await _update(
      document.id,
      LocalDocumentsCompanion(
        state: const Value(LocalDocumentState.received),
        serverDocumentId: Value(response.requireString('documentId')),
        resultJson: Value(jsonEncode(response)),
        duplicateJson: const Value(null),
        // The server verified the checksum, so the copy here is not needed.
        vaultFile: const Value(null),
      ),
    );
    await _vault.delete(document.vaultFile!);
    return const ItemSynced();
  }

  void Function(int) _progress(String id, int done, int total) {
    var reported = 0.0;
    return (sent) {
      final value = (done + sent) / max(1, total);
      if (value - reported < 0.05 && value < 1) return;
      reported = value;
      _queue.setProgress(id, min(value, 0.99)).ignore();
    };
  }

  static Map<String, String> _headers(Map<String, Object?> target) =>
      {for (final e in (target.optObject('headers') ?? const {}).entries) e.key: '${e.value}'};

  Future<void> _checkFile(LocalDocument document, String file) async {
    if (sha256.convert(await _vault.read(file)).toString() != document.sha256) {
      throw const VaultException('checksum differs');
    }
  }

  Future<void> _update(String id, LocalDocumentsCompanion changes) =>
      (_db.update(_db.localDocuments)..where((d) => d.id.equals(id)))
          .write(changes.copyWith(updatedAt: Value(_clock().toUtc())));
}
