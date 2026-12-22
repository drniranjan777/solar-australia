import 'package:flutter/foundation.dart';

import '../../../core/network/json_reader.dart';

/// Published terms of the platform (`GET /auth/terms`, invitation summary).
/// Shown word for word; the app never writes or shortens them.
@immutable
class TermsDocument {
  const TermsDocument({
    required this.id,
    required this.kindLabel,
    required this.audience,
    required this.title,
    required this.versionNo,
    required this.body,
    required this.bodySha256,
    required this.accepted,
    this.effectiveFrom,
  });

  factory TermsDocument.fromJson(Map<String, Object?> json) => TermsDocument(
        id: json.requireString('id'),
        kindLabel: json.requireString('kindLabel'),
        audience: json.optString('audience') ?? '',
        title: json.requireString('title'),
        versionNo: json.requireInt('versionNo'),
        body: json.requireString('body'),
        bodySha256: json.requireString('bodySha256'),
        effectiveFrom: json.optDateTime('effectiveFrom'),
        accepted: json.optBool('accepted'),
      );

  static List<TermsDocument> listOf(Map<String, Object?>? json) =>
      json == null ? const [] : json.objectList('documents').map(TermsDocument.fromJson).toList();

  final String id;

  /// E.g. `Terms of use`.
  final String kindLabel;

  /// `all`, `platform_staff`, `company_users` or `field_users`.
  final String audience;
  final String title;
  final int versionNo;
  final String body;
  final String bodySha256;
  final DateTime? effectiveFrom;
  final bool accepted;

  /// Waiting for this user, and acceptable in the field app. The server refuses
  /// documents of another audience here.
  bool get isOpenForField => !accepted && const {'all', 'field_users'}.contains(audience);

  /// What the server compares: the version is accepted by its exact text.
  Map<String, Object?> toAcceptance() => {'documentId': id, 'bodySha256': bodySha256};
}
