import 'package:crypto/crypto.dart';
import 'package:drift/drift.dart';
import 'package:uuid/uuid.dart';

import '../capture/originals_vault.dart';
import '../capture/storage_gateway.dart';
import '../database/app_database.dart';
import '../database/watch_tables.dart';
import '../field/feed_repository.dart';
import '../field/models/field_profile.dart';
import '../field/user_scope.dart';
import '../network/api_client.dart';
import '../network/json_reader.dart';
import '../network/object_storage_client.dart';
import '../sync/queue_kinds.dart';
import '../sync/sync_queue.dart';
import 'document_models.dart';
import 'document_picker.dart';

enum DocumentFailure { unsupportedType, tooLarge, empty, storageFull, notSaved }

class DocumentException implements Exception {
  const DocumentException(this.failure, {this.maxBytes});

  final DocumentFailure failure;

  /// Limit of the office, with [DocumentFailure.tooLarge].
  final int? maxBytes;
}

/// Job documents (M52, M56): chosen with the system picker, encrypted at once,
/// queued when sent. Separate from evidence in every respect.
class DocumentService {
  DocumentService({
    required this._scope,
    required this._db,
    required this._queue,
    required this._vault,
    required this._storage,
    required this._picker,
    required this._client,
    required this._files,
    required this._feeds,
    required this._clock,
  });

  static const Uuid _uuid = Uuid();

  /// Same pattern as the server.
  static final RegExp certificateReferencePattern = RegExp(r'^[A-Za-z0-9][A-Za-z0-9 /-]{1,58}[A-Za-z0-9]$');

  final UserScope _scope;
  final AppDatabase _db;
  final SyncQueue _queue;
  final OriginalsVault _vault;
  final StorageGateway _storage;
  final DocumentPicker _picker;
  final ApiClient _client;
  final ObjectStorageClient _files;
  final FeedRepository _feeds;
  final DateTime Function() _clock;

  /// Server documents of a job, newest first; cached.
  Stream<Feed<List<JobDocument>>> documents(String jobId) => _feeds.read(
        'documents.$jobId',
        () async => {'items': await _client.send('GET', '/field/jobs/$jobId/documents')},
        (json) => [for (final d in json['items']! as List) JobDocument.fromJson(ApiClient.asJsonObject(d))],
      );

  /// PDF or image of a server document, through a short-lived link.
  Future<Uint8List> download(String documentId) async {
    final link = await _client.getJson('/field/documents/$documentId/download-url');
    return _files.get(link.requireString('url'));
  }

  /// Limits the office set, from the last profile saved here. While they are
  /// not known the server alone checks them.
  Future<FieldAppSettings> limits() => FeedRepository.savedSettings(_db, _scope);

  /// Opens the picker and stores the chosen file encrypted as a draft. Null
  /// when the user chose nothing. A previous draft of the task is replaced.
  Future<DocumentRecord?> choose({required String jobId, required String jobNumber, String? taskId}) async {
    final picked = await _picker.pick();
    if (picked == null) return null;
    try {
      final limits = await this.limits();
      final size = await picked.length();
      if (size <= 0) throw const DocumentException(DocumentFailure.empty);
      final maxBytes = limits.documentMaxBytes;
      if (maxBytes != null && size > maxBytes) {
        throw DocumentException(DocumentFailure.tooLarge, maxBytes: maxBytes);
      }
      if (StorageLimits.levelOf(await _storage.freeBytes()) == StorageLevel.full) {
        throw const DocumentException(DocumentFailure.storageFull);
      }
      final bytes = await picked.read();
      final mimeType = documentMimeType(bytes);
      final allowed = limits.documentMimeTypes;
      if (mimeType == null || (allowed.isNotEmpty && !allowed.contains(mimeType))) {
        throw const DocumentException(DocumentFailure.unsupportedType);
      }
      final id = _uuid.v4();
      final now = _clock().toUtc();
      final vaultFile = await _vault.write(id, bytes);
      try {
        await _db.into(_db.localDocuments).insert(LocalDocumentsCompanion.insert(
              id: id,
              userId: _scope.userId,
              companyId: _scope.companyId,
              jobId: jobId,
              jobNumber: jobNumber,
              taskId: Value(taskId),
              state: LocalDocumentState.draft,
              fileName: picked.name,
              mimeType: mimeType,
              sizeBytes: bytes.length,
              sha256: sha256.convert(bytes).toString(),
              vaultFile: Value(vaultFile),
              createdAt: now,
              updatedAt: now,
            ));
      } catch (_) {
        await _vault.delete(vaultFile);
        rethrow;
      }
      for (final old in await _drafts(jobId, taskId)) {
        if (old.id != id) await discard(old.id);
      }
      return await find(id);
    } on DocumentException {
      rethrow;
    } on Exception {
      throw const DocumentException(DocumentFailure.notSaved);
    } finally {
      await picked.discardTemp();
    }
  }

  /// "Send for review": queues the upload. Also sends a refused document again
  /// with corrected details.
  Future<void> send(
    String documentId, {
    required DocumentGroup group,
    String? certificateReference,
    String? issueDate,
  }) =>
      _db.transaction(() async {
        final record = await find(documentId);
        if (record == null) throw StateError('Document of another user');
        final row = record.row;
        final refused = record.queueItem?.state == QueueItemState.held;
        if (row.state != LocalDocumentState.draft && !refused) return;
        if (refused) await _queue.cancelUnsent(documentId);
        await (_db.update(_db.localDocuments)..where((d) => d.id.equals(documentId))).write(LocalDocumentsCompanion(
          state: const Value(LocalDocumentState.queued),
          docGroup: Value(group.wire),
          certificateReference: Value(certificateReference),
          issueDate: Value(issueDate),
          duplicateJson: const Value(null),
          updatedAt: Value(_clock().toUtc()),
        ));
        await _queue.enqueue(
          userId: _scope.userId,
          companyId: _scope.companyId,
          draft: QueueItemDraft(
            id: documentId,
            kind: QueueKinds.document,
            label: row.fileName,
            method: 'POST',
            path: '/field/jobs/${row.jobId}/documents',
            jobId: row.jobId,
            jobNumber: row.jobNumber,
            taskId: row.taskId,
            filePath: row.vaultFile,
            sha256: row.sha256,
            sizeBytes: row.sizeBytes,
            capturedAt: row.createdAt,
            priority: QueuePriority.document,
          ),
        );
      });

  /// Deletes a draft, or a document the server refused. Returns false when it
  /// is on its way or received.
  Future<bool> discard(String documentId) async {
    final record = await find(documentId);
    if (record == null) return true;
    final refused = record.queueItem?.state == QueueItemState.held;
    if (record.row.state != LocalDocumentState.draft && !refused) return false;
    await _db.transaction(() async {
      if (refused) await _queue.cancelUnsent(documentId);
      await (_db.delete(_db.localDocuments)..where((d) => d.id.equals(documentId))).go();
    });
    final file = record.row.vaultFile;
    if (file != null) await _vault.delete(file);
    return true;
  }

  Expression<bool> _mine($LocalDocumentsTable d) =>
      d.userId.equals(_scope.userId) & d.companyId.equals(_scope.companyId);

  Future<List<LocalDocument>> _drafts(String jobId, String? taskId) => (_db.select(_db.localDocuments)
        ..where((d) =>
            _mine(d) &
            d.jobId.equals(jobId) &
            (taskId == null ? d.taskId.isNull() : d.taskId.equals(taskId)) &
            d.state.equalsValue(LocalDocumentState.draft)))
      .get();

  Future<DocumentRecord?> find(String documentId) async {
    final row = await (_db.select(_db.localDocuments)..where((d) => _mine(d) & d.id.equals(documentId)))
        .getSingleOrNull();
    return row == null ? null : DocumentRecord(row: row, queueItem: await _queue.findById(documentId));
  }

  Stream<DocumentRecord?> watch(String documentId) =>
      watchTables(_db, [_db.localDocuments, _db.captureQueueItems], () => find(documentId));

  /// Documents of a job chosen on this device, newest first, drafts included.
  Stream<List<DocumentRecord>> watchJob(String jobId) =>
      watchTables(_db, [_db.localDocuments, _db.captureQueueItems], () async {
        final rows = await (_db.select(_db.localDocuments)
              ..where((d) => _mine(d) & d.jobId.equals(jobId))
              ..orderBy([(d) => OrderingTerm.desc(d.createdAt)]))
            .get();
        return [for (final r in rows) DocumentRecord(row: r, queueItem: await _queue.findById(r.id))];
      });
}
