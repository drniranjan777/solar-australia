import 'package:flutter/foundation.dart';

import '../network/json_reader.dart';
import 'signature_strokes.dart';

/// State of one signature request, in the list of a job or on its own.
enum SignatureStatus {
  notRequested('not_requested'),
  blocked('blocked'),
  pending('pending'),
  requested('requested'),
  awaiting('awaiting'),
  linkSent('link_sent'),
  sent('sent'),
  viewed('viewed'),
  signed('signed'),
  declined('declined'),
  expired('expired'),
  invalidated('invalidated'),
  cancelled('cancelled'),
  notRequired('not_required'),
  unknown('');

  const SignatureStatus(this.wire);

  final String wire;

  static SignatureStatus parse(String? wire) => values.firstWhere((v) => v.wire == wire, orElse: () => unknown);
}

enum SignerRole {
  installer,
  designer,
  electrician,
  customer,
  unknown;

  static SignerRole parse(String? wire) => values.firstWhere((v) => v.name == wire, orElse: () => unknown);

  /// Wire codes of "Report incorrect details" the API accepts for this role.
  List<String> get reportReasons => switch (this) {
        installer => const ['equipment_details', 'customer_details', 'evidence_attribution', 'other'],
        designer => const ['equipment_details', 'design_revision', 'other'],
        electrician => const ['electrical_details', 'equipment_details', 'other'],
        customer || unknown => const [],
      };
}

/// Decimals arrive as strings, so nothing is lost on the way.
double? _decimal(Map<String, Object?> json, String key) =>
    switch (json[key]) { final num n => n.toDouble(), final String s => double.tryParse(s), _ => null };

@immutable
class JobSigner {
  const JobSigner({
    required this.role,
    required this.roleLabel,
    required this.status,
    required this.isCurrentUser,
    this.requestId,
    this.signerName,
    this.signedAt,
    this.channel,
    this.linkExpiresAt,
    this.reason,
  });

  factory JobSigner.fromJson(Map<String, Object?> json) => JobSigner(
        requestId: json.optString('requestId'),
        role: SignerRole.parse(json.optString('role')),
        roleLabel: json.optString('roleLabel') ?? '',
        signerName: json.optString('signerName'),
        status: SignatureStatus.parse(json.optString('status')),
        signedAt: json.optDateTime('signedAt'),
        channel: json.optString('channel'),
        linkExpiresAt: json.optDateTime('linkExpiresAt'),
        isCurrentUser: json.optBool('isCurrentUser'),
        reason: json.optString('reason'),
      );

  final String? requestId;
  final SignerRole role;
  final String roleLabel;
  final String? signerName;
  final SignatureStatus status;
  final DateTime? signedAt;
  final String? channel;
  final DateTime? linkExpiresAt;
  final bool isCurrentUser;
  final String? reason;
}

@immutable
class ActiveSigningLink {
  const ActiveSigningLink({
    required this.channel,
    required this.expiresAt,
    this.isHandover = false,
    this.sentAt,
    this.sentToEmailMasked,
    this.sentToMobileMasked,
  });

  static ActiveSigningLink? of(Map<String, Object?>? json) => json == null
      ? null
      : ActiveSigningLink(
          channel: json.optString('channel') ?? '',
          expiresAt: json.requireDateTime('expiresAt'),
          isHandover: json.optString('mode') == 'handover',
          sentAt: json.optDateTime('sentAt'),
          sentToEmailMasked: json.optString('sentToEmailMasked'),
          sentToMobileMasked: json.optString('sentToMobileMasked'),
        );

  final String channel;
  final DateTime expiresAt;

  /// A session on a technician's phone, not a link that was sent.
  final bool isHandover;
  final DateTime? sentAt;
  final String? sentToEmailMasked;
  final String? sentToMobileMasked;
}

@immutable
class CustomerSigning {
  const CustomerSigning({
    required this.unlocked,
    this.name,
    this.requestId,
    this.lockReason,
    this.exception,
    this.activeLink,
  });

  factory CustomerSigning.fromJson(Map<String, Object?> json) {
    final exception = json.optObject('exceptionApproved');
    return CustomerSigning(
      name: json.optString('name'),
      requestId: json.optString('requestId'),
      unlocked: json.optBool('unlocked'),
      lockReason: json.optString('lockReason'),
      exception: exception == null ? null : (by: exception.optString('by'), reason: exception.optString('reason') ?? ''),
      activeLink: ActiveSigningLink.of(json.optObject('activeLink')),
    );
  }

  final String? name;
  final String? requestId;

  /// Decided by the server: professional signatures come first.
  final bool unlocked;
  final String? lockReason;

  /// The office allowed the customer to sign first.
  final ({String? by, String reason})? exception;
  final ActiveSigningLink? activeLink;
}

/// `GET /field/jobs/{id}/signatures` (M54, M39).
@immutable
class JobSignatures {
  const JobSignatures({
    required this.jobNumber,
    required this.jobVersion,
    required this.signedCount,
    required this.requiredCount,
    required this.signers,
    required this.customer,
    required this.timezone,
    this.declarationVersion,
  });

  factory JobSignatures.fromJson(Map<String, Object?> json) => JobSignatures(
        jobNumber: json.requireString('jobNumber'),
        jobVersion: json.requireInt('jobVersion'),
        declarationVersion: json.optInt('declarationVersion'),
        signedCount: json.requireInt('signedCount'),
        requiredCount: json.requireInt('requiredCount'),
        signers: json.objectList('signers').map(JobSigner.fromJson).toList(),
        customer: CustomerSigning.fromJson(json.requireObject('customer')),
        timezone: json.requireString('timezone'),
      );

  final String jobNumber;
  final int jobVersion;

  /// Null until the office generated the declaration.
  final int? declarationVersion;
  final int signedCount;
  final int requiredCount;

  /// In signing order.
  final List<JobSigner> signers;
  final CustomerSigning customer;
  final String timezone;

  /// What the signed-in user still has to sign.
  JobSigner? get ownOpenRequest => signers
      .where((s) => s.isCurrentUser && s.requestId != null && s.status == SignatureStatus.awaiting)
      .firstOrNull;
}

/// `GET /field/signature-requests/{id}` (M18, M38, M44, M53): the exact
/// published text the signer agrees to.
@immutable
class SignatureRequest {
  const SignatureRequest({
    required this.requestId,
    required this.jobId,
    required this.jobNumber,
    required this.jobName,
    required this.timezone,
    required this.minInk,
    required this.role,
    required this.roleLabel,
    required this.signerName,
    required this.status,
    required this.canSign,
    required this.declarationVersion,
    required this.wordingVersion,
    required this.declarationText,
    required this.consentText,
    required this.consentTextVersion,
    required this.documentHash,
    this.credential,
    this.blockedReason,
    this.signedAt,
  });

  factory SignatureRequest.fromJson(Map<String, Object?> json) {
    final credential = json.optObject('credential');
    return SignatureRequest(
      requestId: json.requireString('requestId'),
      jobId: json.requireString('jobId'),
      jobNumber: json.requireString('jobNumber'),
      jobName: json.optString('jobName') ?? '',
      timezone: json.requireString('timezone'),
      minInk: MinimumInk.fromJson(json.requireObject('minInk')),
      role: SignerRole.parse(json.optString('role')),
      roleLabel: json.optString('roleLabel') ?? '',
      signerName: json.optString('signerName') ?? '',
      status: SignatureStatus.parse(json.optString('status')),
      canSign: json.optBool('canSign'),
      declarationVersion: json.requireInt('declarationVersion'),
      wordingVersion: json.requireInt('wordingVersion'),
      declarationText: json.requireString('declarationText'),
      consentText: json.requireString('consentText'),
      consentTextVersion: json.requireInt('consentTextVersion'),
      documentHash: json.requireString('documentHash'),
      credential: credential == null
          ? null
          : (
              number: credential.optString('number'),
              validTo: credential.optString('validTo'),
              status: credential.optString('status'),
            ),
      blockedReason: json.optString('blockedReason'),
      signedAt: json.optDateTime('signedAt'),
    );
  }

  final String requestId;
  final String jobId;
  final String jobNumber;
  final String jobName;
  final String timezone;
  final MinimumInk minInk;
  final SignerRole role;
  final String roleLabel;
  final String signerName;
  final SignatureStatus status;
  final bool canSign;
  final int declarationVersion;
  final int wordingVersion;
  final String declarationText;
  final String consentText;
  final int consentTextVersion;
  final String documentHash;
  final ({String? number, String? validTo, String? status})? credential;

  /// Why [canSign] is false, in the server's words.
  final String? blockedReason;
  final DateTime? signedAt;

  /// Same document and wording as [other]: a signature drawn for one is valid
  /// for the other.
  bool bindsLike(SignatureRequest other) =>
      documentHash == other.documentHash && consentTextVersion == other.consentTextVersion;
}

/// `POST /field/signature-requests/{id}/signatures`.
@immutable
class SignatureReceipt {
  const SignatureReceipt({required this.signatureId, required this.signedAt, required this.declarationVersion});

  factory SignatureReceipt.fromJson(Map<String, Object?> json) => SignatureReceipt(
        signatureId: json.requireString('signatureId'),
        signedAt: json.requireDateTime('signedAt'),
        declarationVersion: json.requireInt('declarationVersion'),
      );

  final String signatureId;
  final DateTime signedAt;
  final int declarationVersion;
}

@immutable
class DesignDocument {
  const DesignDocument({
    required this.id,
    required this.fileName,
    required this.versionLabel,
    required this.uploadedAt,
    required this.sizeBytes,
  });

  factory DesignDocument.fromJson(Map<String, Object?> json) => DesignDocument(
        id: json.requireString('id'),
        fileName: json.requireString('fileName'),
        versionLabel: json.requireString('versionLabel'),
        uploadedAt: json.requireDateTime('uploadedAt'),
        sizeBytes: json.requireInt('sizeBytes'),
      );

  final String id;
  final String fileName;
  final String versionLabel;
  final DateTime uploadedAt;
  final int sizeBytes;
}

/// `GET /field/jobs/{id}/design-review` (M25). Values nobody entered are null.
@immutable
class DesignReview {
  const DesignReview({
    required this.jobId,
    required this.jobNumber,
    required this.designerName,
    required this.panelLines,
    required this.jobVersion,
    required this.status,
    this.dcKw,
    this.inverterAcKw,
    this.hasStorage = false,
    this.batteryUsableKwh,
    this.document,
    this.signatureRequestId,
    this.reSignRequired = false,
    this.openMismatchReference,
  });

  factory DesignReview.fromJson(Map<String, Object?> json) {
    final document = json.optObject('designDocument');
    return DesignReview(
      jobId: json.requireString('jobId'),
      jobNumber: json.requireString('jobNumber'),
      designerName: json.requireObject('designer').requireString('name'),
      panelLines: [for (final l in json.objectList('panelLines')) (quantity: l.requireInt('qty'), watts: l.optDouble('w'))],
      dcKw: _decimal(json, 'dcKw'),
      inverterAcKw: _decimal(json, 'inverterAcKw'),
      hasStorage: json.optBool('hasStorage'),
      batteryUsableKwh: _decimal(json, 'batteryUsableKwh'),
      jobVersion: json.requireInt('jobVersion'),
      document: document == null ? null : DesignDocument.fromJson(document),
      signatureRequestId: json.optString('signatureRequestId'),
      status: SignatureStatus.parse(json.optString('status')),
      reSignRequired: json.optBool('reSignRequired'),
      openMismatchReference: json.optString('openMismatchReference'),
    );
  }

  final String jobId;
  final String jobNumber;
  final String designerName;
  final List<({int quantity, double? watts})> panelLines;
  final double? dcKw;
  final double? inverterAcKw;
  final bool hasStorage;
  final double? batteryUsableKwh;
  final int jobVersion;
  final DesignDocument? document;

  /// Null while there is no declaration to sign.
  final String? signatureRequestId;

  /// [SignatureStatus.unknown] while there is no request.
  final SignatureStatus status;

  /// The designer signed an earlier revision that a job change invalidated, and
  /// has not signed the current one. False in copies saved by earlier versions.
  final bool reSignRequired;
  final String? openMismatchReference;
}

@immutable
class LinkChannel {
  const LinkChannel({required this.value, required this.label, required this.available, this.unavailableReason});

  final String value;
  final String label;
  final bool available;
  final String? unavailableReason;
}

/// `GET /field/jobs/{id}/customer-signing/link-options` (M37, M39).
@immutable
class LinkOptions {
  const LinkOptions({
    required this.signatureRequestId,
    required this.jobNumber,
    required this.declarationVersion,
    required this.status,
    required this.recipientName,
    required this.channels,
    required this.ttlHours,
    required this.unlocked,
    required this.waitingFor,
    required this.timezone,
    this.recipientEmail,
    this.recipientMobile,
    this.defaultChannel,
    this.defaultTtlHours,
    this.activeLink,
    this.lockReason,
  });

  factory LinkOptions.fromJson(Map<String, Object?> json) {
    final recipient = json.requireObject('recipient');
    return LinkOptions(
      signatureRequestId: json.requireString('signatureRequestId'),
      jobNumber: json.requireString('jobNumber'),
      declarationVersion: json.requireInt('declarationVersion'),
      status: SignatureStatus.parse(json.optString('status')),
      recipientName: recipient.requireString('name'),
      recipientEmail: recipient.optString('email'),
      recipientMobile: recipient.optString('mobileDisplay'),
      channels: [
        for (final c in json.objectList('channels'))
          LinkChannel(
            value: c.requireString('value'),
            label: c.requireString('label'),
            available: c.optBool('available'),
            unavailableReason: c.optString('unavailableReason'),
          ),
      ],
      defaultChannel: json.optString('defaultChannel'),
      ttlHours: [for (final h in json['ttlOptionsHours'] as List? ?? const []) (h as num).toInt()],
      defaultTtlHours: json.optInt('defaultTtlHours'),
      activeLink: ActiveSigningLink.of(json.optObject('activeLink')),
      unlocked: json.optBool('unlocked'),
      lockReason: json.optString('lockReason'),
      waitingFor: json.stringList('waitingFor'),
      timezone: json.requireString('timezone'),
    );
  }

  final String signatureRequestId;
  final String jobNumber;
  final int declarationVersion;
  final SignatureStatus status;
  final String recipientName;

  /// Masked by the server unless the user may see contact details.
  final String? recipientEmail;
  final String? recipientMobile;
  final List<LinkChannel> channels;
  final String? defaultChannel;
  final List<int> ttlHours;
  final int? defaultTtlHours;
  final ActiveSigningLink? activeLink;
  final bool unlocked;
  final String? lockReason;

  /// Labels of the professional roles still to sign.
  final List<String> waitingFor;
  final String timezone;
}

/// `POST /field/jobs/{id}/customer-signing/links`.
@immutable
class SentLink {
  const SentLink({required this.sentAt, required this.expiresAt, this.sentToEmailMasked, this.sentToMobileMasked});

  factory SentLink.fromJson(Map<String, Object?> json) => SentLink(
        sentAt: json.requireDateTime('sentAt'),
        expiresAt: json.requireDateTime('expiresAt'),
        sentToEmailMasked: json.optString('sentToEmailMasked'),
        sentToMobileMasked: json.optString('sentToMobileMasked'),
      );

  final DateTime sentAt;
  final DateTime expiresAt;
  final String? sentToEmailMasked;
  final String? sentToMobileMasked;
}

/// State of the customer's signing session.
enum SigningSessionState {
  verify,
  ready,
  signed,
  declined,
  closed,
  unknown;

  static SigningSessionState parse(String? wire) => values.firstWhere((v) => v.name == wire, orElse: () => unknown);
}

@immutable
class SigningDeclaration {
  const SigningDeclaration({
    required this.version,
    required this.wordingVersion,
    required this.summaryText,
    required this.consentText,
    required this.consentTextVersion,
    required this.documentHash,
    required this.hasFullDocument,
  });

  factory SigningDeclaration.fromJson(Map<String, Object?> json) => SigningDeclaration(
        version: json.requireInt('version'),
        wordingVersion: json.requireInt('wordingVersion'),
        summaryText: json.requireString('summaryText'),
        consentText: json.requireString('consentText'),
        consentTextVersion: json.requireInt('consentTextVersion'),
        documentHash: json.requireString('documentHash'),
        hasFullDocument: json.optBool('hasFullDocument'),
      );

  final int version;
  final int wordingVersion;
  final String summaryText;
  final String consentText;
  final int consentTextVersion;
  final String documentHash;

  /// `GET /signing/{token}/document` has the complete PDF.
  final bool hasFullDocument;

  bool bindsLike(SigningDeclaration other) =>
      documentHash == other.documentHash && consentTextVersion == other.consentTextVersion;
}

/// `GET /signing/{token}`: everything the customer may see, and nothing else.
@immutable
class SigningView {
  const SigningView({
    required this.state,
    required this.tenantName,
    required this.expiresAt,
    required this.idleMinutes,
    required this.equipment,
    required this.declineReasons,
    required this.locked,
    this.signerFirstName,
    this.signerName,
    this.jobName,
    this.jobNumber,
    this.customerName,
    this.addressShort,
    this.hasSolar = false,
    this.hasStorage = false,
    this.solarKw,
    this.storageKwh,
    this.installationDate,
    this.declaration,
    this.privacyNotice,
    this.minInk,
    this.timezone,
  });

  factory SigningView.fromJson(Map<String, Object?> json) {
    final declaration = json.optObject('declaration');
    final notice = json.optObject('privacyNotice');
    final ink = json.optObject('minInk');
    return SigningView(
      state: SigningSessionState.parse(json.requireString('state')),
      tenantName: json.requireString('tenantTradingName'),
      expiresAt: json.requireDateTime('expiresAt'),
      idleMinutes: json.requireInt('idleMinutes'),
      signerFirstName: json.optString('signerFirstName'),
      signerName: json.optString('signerName'),
      jobName: json.optString('jobName'),
      jobNumber: json.optString('jobNumber'),
      customerName: json.optString('customerName'),
      addressShort: json.optString('addressShort'),
      hasSolar: json.optBool('hasSolar'),
      hasStorage: json.optBool('hasStorage'),
      solarKw: _decimal(json, 'solarKw'),
      storageKwh: _decimal(json, 'storageKwh'),
      installationDate: json.optString('installationDate'),
      equipment: json.stringList('equipment'),
      declaration: declaration == null ? null : SigningDeclaration.fromJson(declaration),
      privacyNotice: notice == null
          ? null
          : (title: notice.requireString('title'), body: notice.requireString('body'), versionNo: notice.requireInt('versionNo')),
      declineReasons: [
        for (final r in json.objectList('declineReasons')) (code: r.requireString('code'), label: r.requireString('label')),
      ],
      locked: json.optBool('locked'),
      minInk: ink == null ? null : MinimumInk.fromJson(ink),
      timezone: json.optString('timezone'),
    );
  }

  final SigningSessionState state;

  /// Trading name of the installation company.
  final String tenantName;
  final DateTime expiresAt;

  /// The session ends after this long without use.
  final int idleMinutes;
  final String? signerFirstName;
  final String? signerName;
  final String? jobName;
  final String? jobNumber;
  final String? customerName;
  final String? addressShort;
  /// The job has panels or batteries, also when a capacity below is missing.
  final bool hasSolar;
  final bool hasStorage;
  final double? solarKw;
  final double? storageKwh;

  /// `yyyy-MM-dd`.
  final String? installationDate;
  final List<String> equipment;
  final SigningDeclaration? declaration;
  final ({String title, String body, int versionNo})? privacyNotice;
  final List<({String code, String label})> declineReasons;

  /// Waiting for professional signatures.
  final bool locked;
  final MinimumInk? minInk;
  final String? timezone;
}

/// `POST /signing/{token}/signature` (M19, M55).
@immutable
class CustomerSignatureReceipt {
  const CustomerSignatureReceipt({
    required this.reference,
    required this.signedAt,
    required this.declarationVersion,
    this.copySentToMasked,
    this.signerFirstName,
  });

  factory CustomerSignatureReceipt.fromJson(Map<String, Object?> json) => CustomerSignatureReceipt(
        reference: json.requireString('reference'),
        signedAt: json.requireDateTime('signedAt'),
        declarationVersion: json.requireInt('declarationVersion'),
        copySentToMasked: json.optString('copySentToMasked'),
        signerFirstName: json.optString('signerFirstName'),
      );

  final String reference;
  final DateTime signedAt;
  final int declarationVersion;
  final String? copySentToMasked;
  final String? signerFirstName;
}
