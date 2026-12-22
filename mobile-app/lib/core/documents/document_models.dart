import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../database/app_database.dart';
import '../field/local_evidence.dart';
import '../network/json_reader.dart';

/// Groups a field user may upload to; STC forms come from the office.
enum DocumentGroup {
  coes('coes', 'CES form'),
  other('other', 'Other');

  const DocumentGroup(this.wire, this.label);

  final String wire;
  final String label;

  static DocumentGroup? parse(String? wire) => values.where((v) => v.wire == wire).firstOrNull;
}

/// Document of a job on the server (`GET /field/jobs/{id}/documents`).
@immutable
class JobDocument {
  const JobDocument({
    required this.documentId,
    required this.group,
    required this.fileName,
    required this.versionLabel,
    required this.sizeBytes,
    required this.uploadedAt,
    required this.displayState,
    required this.scanStatus,
    required this.isDefault,
    this.uploadedByName,
    this.returnReason,
  });

  factory JobDocument.fromJson(Map<String, Object?> json) => JobDocument(
        documentId: json.requireString('documentId'),
        group: json.requireString('group'),
        fileName: json.requireString('fileName'),
        versionLabel: json.requireString('versionLabel'),
        sizeBytes: json.requireInt('sizeBytes'),
        uploadedAt: json.requireDateTime('uploadedAt'),
        uploadedByName: json.optString('uploadedByName'),
        scanStatus: json.optString('scanStatus') ?? '',
        displayState: json.optString('displayState') ?? '',
        returnReason: json.optString('returnReason'),
        isDefault: json.optBool('isDefault'),
      );

  final String documentId;

  /// `coes`, `stc_form` or `other`.
  final String group;
  final String fileName;
  final String versionLabel;
  final int sizeBytes;
  final DateTime uploadedAt;
  final String? uploadedByName;

  /// `pending`, `clean`, `infected` or `failed`.
  final String scanStatus;

  /// `reviewed`, `pending`, `returned`, `superseded`, `scanning` or `blocked`.
  final String displayState;
  final String? returnReason;
  final bool isDefault;

  /// The file passed the safety check and may be opened.
  bool get canOpen => scanStatus == 'clean';
}

/// What the server answered when the document was registered (M56).
@immutable
class DocumentReceipt {
  const DocumentReceipt({
    required this.documentId,
    required this.fileName,
    required this.versionLabel,
    required this.scanStatus,
    required this.reviewStatus,
    required this.uploadedAt,
    this.reviewerName,
  });

  factory DocumentReceipt.fromJson(Map<String, Object?> json) => DocumentReceipt(
        documentId: json.requireString('documentId'),
        fileName: json.requireString('fileName'),
        versionLabel: json.requireString('versionLabel'),
        scanStatus: json.requireString('scanStatus'),
        reviewStatus: json.requireString('reviewStatus'),
        uploadedAt: json.requireDateTime('uploadedAt'),
        reviewerName: json.optObject('reviewer')?.optString('name'),
      );

  final String documentId;
  final String fileName;
  final String versionLabel;
  final String scanStatus;
  final String reviewStatus;
  final DateTime uploadedAt;
  final String? reviewerName;
}

/// A document of this device with its way to the server.
@immutable
class DocumentRecord {
  const DocumentRecord({required this.row, this.queueItem});

  final LocalDocument row;
  final QueueItem? queueItem;

  String get id => row.id;

  LocalSyncState get syncState => switch (row.state) {
        LocalDocumentState.draft => LocalSyncState.draft,
        LocalDocumentState.received => LocalSyncState.synced,
        LocalDocumentState.queued => queueItem == null ? LocalSyncState.queued : LocalSyncState.ofQueueItem(queueItem!),
      };

  double get progress => queueItem?.progress ?? (syncState.isAcknowledged ? 1 : 0);

  DocumentReceipt? get receipt {
    final json = row.resultJson;
    return json == null ? null : DocumentReceipt.fromJson(jsonDecode(json) as Map<String, Object?>);
  }

  /// `DUPLICATE_FILE`: the document that already holds this file.
  ({String fileName, String versionLabel})? get duplicateOf {
    final json = row.duplicateJson;
    if (json == null) return null;
    final details = jsonDecode(json) as Map<String, Object?>;
    return (fileName: details.optString('fileName') ?? '', versionLabel: details.optString('versionLabel') ?? '');
  }
}
