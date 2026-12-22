import 'package:flutter/foundation.dart';

import '../../network/json_reader.dart';

/// State of a credential, as decided by the server.
enum CredentialStatus {
  verified,
  expiring,
  expired,
  pending,
  rejected,
  unknown;

  static CredentialStatus parse(String? wire) => values.firstWhere((v) => v.name == wire, orElse: () => unknown);
}

/// Licence or accreditation of the signed-in user. Only the office edits it.
@immutable
class FieldCredential {
  const FieldCredential({
    required this.credentialId,
    required this.type,
    required this.typeLabel,
    required this.number,
    required this.status,
    this.scopeLabel,
    this.state,
    this.validTo,
  });

  factory FieldCredential.fromJson(Map<String, Object?> json) => FieldCredential(
        credentialId: json.requireString('credentialId'),
        type: json.optString('type') ?? '',
        typeLabel: json.requireString('typeLabel'),
        number: json.requireString('number'),
        status: CredentialStatus.parse(json.optString('status')),
        scopeLabel: json.optString('scopeLabel'),
        state: json.optString('state'),
        validTo: json.optDateTime('validTo'),
      );

  final String credentialId;
  final String type;
  final String typeLabel;
  final String number;
  final CredentialStatus status;

  /// `PV and storage`
  final String? scopeLabel;

  /// Issuing state of a licence.
  final String? state;

  /// Calendar date; the credential is valid through this day.
  final DateTime? validTo;
}

/// App limits set by the office. A missing value stays null: the app then says
/// nothing or keeps more, and never invents a limit.
@immutable
class FieldAppSettings {
  const FieldAppSettings({
    this.offlineSessionMaxHours,
    this.localPurgeDays,
    this.prepareOfflineMaxJobs,
    this.documentMaxBytes,
    this.documentMimeTypes = const [],
  });

  factory FieldAppSettings.fromJson(Map<String, Object?>? json) => FieldAppSettings(
        offlineSessionMaxHours: _positive(json?.optInt('offlineSessionMaxHours')),
        localPurgeDays: _positive(json?.optInt('localPurgeDays')),
        prepareOfflineMaxJobs: _positive(json?.optInt('prepareOfflineMaxJobs')),
        documentMaxBytes: _positive(json?.optInt('documentMaxBytes')),
        documentMimeTypes: json?.stringList('documentMimeTypes') ?? const [],
      );

  static int? _positive(int? value) => value == null || value < 1 ? null : value;

  final int? offlineSessionMaxHours;
  final int? localPurgeDays;
  final int? prepareOfflineMaxJobs;

  /// Limits of a job document (M52); unknown until the profile was read.
  final int? documentMaxBytes;
  final List<String> documentMimeTypes;
}

/// `GET /field/me` (M24, M42, retention of local originals).
@immutable
class FieldProfile {
  const FieldProfile({
    required this.credentials,
    required this.credentialsRequired,
    required this.settings,
    this.hasExpiredCredential = false,
  });

  factory FieldProfile.fromJson(Map<String, Object?> json) => FieldProfile(
        credentials: json.objectList('credentials').map(FieldCredential.fromJson).toList(),
        credentialsRequired: json.optBool('credentialsRequired', fallback: true),
        settings: FieldAppSettings.fromJson(json.optObject('settings')),
        hasExpiredCredential: json.optString('credentialStatus') == 'expired',
      );

  final List<FieldCredential> credentials;

  /// False when none of the user's roles needs one.
  final bool credentialsRequired;

  /// A credential one of the user's roles needs has expired and was not renewed.
  final bool hasExpiredCredential;
  final FieldAppSettings settings;
}
