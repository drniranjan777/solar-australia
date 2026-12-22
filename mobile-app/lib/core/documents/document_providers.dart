import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../capture/storage_gateway.dart';
import '../field/feed_repository.dart';
import '../field/field_providers.dart';
import '../providers.dart';
import '../time/server_clock.dart';
import 'document_models.dart';
import 'document_picker.dart';
import 'document_service.dart';

final documentServiceProvider = Provider<DocumentService>(
  (ref) => DocumentService(
    scope: requireUserScope(ref),
    db: ref.watch(appDatabaseProvider),
    queue: ref.watch(syncQueueProvider),
    vault: ref.watch(originalsVaultProvider),
    storage: ref.watch(storageGatewayProvider),
    picker: ref.watch(documentPickerProvider),
    client: ref.watch(apiClientProvider),
    files: ref.watch(objectStorageClientProvider),
    feeds: ref.watch(feedRepositoryProvider),
    clock: ref.watch(clockProvider),
  ),
);

/// Server documents of a job. Invalidate to refresh.
final jobDocumentsProvider = StreamProvider.autoDispose.family<Feed<List<JobDocument>>, String>(
  (ref, jobId) => ref.watch(documentServiceProvider).documents(jobId),
);

/// Content of a server document, only while its screen is open.
final documentBytesProvider = FutureProvider.autoDispose.family<Uint8List, String>(
  (ref, documentId) => ref.watch(documentServiceProvider).download(documentId),
);

/// Documents of a job chosen on this device, drafts included.
final localDocumentsProvider = StreamProvider.autoDispose.family<List<DocumentRecord>, String>(
  (ref, jobId) => ref.watch(documentServiceProvider).watchJob(jobId),
);

/// One document of this device, by its client id; null for unknown ids.
final localDocumentProvider = StreamProvider.autoDispose.family<DocumentRecord?, String>(
  (ref, documentId) => ref.watch(documentServiceProvider).watch(documentId),
);
