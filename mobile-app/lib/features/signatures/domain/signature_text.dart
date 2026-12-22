import '../../../core/signing/signing_models.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/time/site_time.dart';
import '../../../core/utils/field_formatters.dart';

/// Pill of a signer row (M17).
typedef SignerPill = ({String label, Tone tone, String icon});

SignerPill signerPill(SignatureStatus status) => switch (status) {
      SignatureStatus.signed => (label: 'Signed', tone: Tone.green, icon: 'circle-check'),
      SignatureStatus.linkSent || SignatureStatus.sent || SignatureStatus.viewed =>
        (label: 'Link sent', tone: Tone.blue, icon: 'send'),
      SignatureStatus.declined => (label: 'Change requested', tone: Tone.red, icon: 'alert-circle'),
      SignatureStatus.expired => (label: 'Link expired', tone: Tone.red, icon: 'clock-3'),
      SignatureStatus.invalidated => (label: 'Re-sign required', tone: Tone.red, icon: 'alert-circle'),
      SignatureStatus.blocked => (label: 'Blocked', tone: Tone.neutral, icon: 'lock'),
      SignatureStatus.notRequired => (label: 'Not required', tone: Tone.neutral, icon: 'minus'),
      SignatureStatus.cancelled => (label: 'Cancelled', tone: Tone.neutral, icon: 'circle-x'),
      SignatureStatus.unknown => (label: 'Not known', tone: Tone.neutral, icon: 'circle-dashed'),
      SignatureStatus.notRequested ||
      SignatureStatus.pending ||
      SignatureStatus.requested ||
      SignatureStatus.awaiting =>
        (label: 'Pending', tone: Tone.yellow, icon: 'clock-3'),
    };

/// `Leo Chen • 13:04`, `Amelia Park • expires 18 Dec • 13:40`, or the reason of
/// a blocked row. The day is added when it is not today.
String? signerSubtitle(JobSigner signer, SiteTime time, DateTime now) {
  final name = signer.signerName;
  final detail = switch (signer.status) {
    SignatureStatus.signed when signer.signedAt != null => time.isSameDay(signer.signedAt!, now)
        ? time.time(signer.signedAt!)
        : dayAndTime(time, signer.signedAt!),
    SignatureStatus.linkSent when signer.linkExpiresAt != null => 'expires ${dayAndTime(time, signer.linkExpiresAt!)}',
    SignatureStatus.blocked || SignatureStatus.notRequired || SignatureStatus.invalidated => signer.reason,
    _ => null,
  };
  final parts = [?name, ?detail];
  return parts.isEmpty ? null : parts.join(' • ');
}

/// `18 Dec • 13:40`
String dayAndTime(SiteTime time, DateTime value) => '${time.dayMonth(value)} • ${time.time(value)}';

/// Still to be signed by the professional it is addressed to. The server lists
/// a request it has issued but not announced as `not_requested` or `pending`.
bool isOpenRequest(SignatureStatus status) => const {
      SignatureStatus.notRequested,
      SignatureStatus.pending,
      SignatureStatus.requested,
      SignatureStatus.awaiting,
    }.contains(status);

extension JobSignaturesText on JobSignatures {
  /// Requests that still count. The server leaves replaced ones out of its
  /// totals but goes on listing them.
  Iterable<JobSigner> get professionals => signers.where((s) =>
      s.role != SignerRole.customer &&
      !const {SignatureStatus.notRequired, SignatureStatus.invalidated, SignatureStatus.cancelled}.contains(s.status));

  /// What the signed-in user still has to sign.
  JobSigner? get ownRequest =>
      signers.where((s) => s.isCurrentUser && s.requestId != null && isOpenRequest(s.status)).firstOrNull;

  bool get isComplete => requiredCount > 0 && signedCount == requiredCount;

  bool get customerSigned => signers.any((s) => s.role == SignerRole.customer && s.status == SignatureStatus.signed);

  bool get professionalsComplete => professionals.every((s) => s.status == SignatureStatus.signed);

  /// `Waiting for: Designer, Electrician.`
  String? get waitingText => waitingForText([
        for (final s in professionals)
          if (s.status != SignatureStatus.signed) s.roleLabel,
      ]);
}

String? waitingForText(List<String> roles) => roles.isEmpty ? null : 'Waiting for: ${roles.toSet().join(', ')}.';

/// `24 hours`, `7 days`: a week and more reads better in days.
String linkLifetime(int hours) {
  if (hours >= 168 && hours % 24 == 0) return '${hours ~/ 24} days';
  return hours == 1 ? '1 hour' : '$hours hours';
}

/// `Secure link sent to a•••@example.test and 0491 ••• 006.`
String sentLinkText(SentLink link) {
  final targets = [?link.sentToEmailMasked, ?link.sentToMobileMasked];
  return targets.isEmpty ? 'Secure link sent.' : 'Secure link sent to ${targets.join(' and ')}.';
}

/// Labels of the declaration report reasons (M18, M44, M53).
String reportReasonLabel(String code) => switch (code) {
      'equipment_details' => 'Equipment details',
      'customer_details' => 'Customer details',
      'evidence_attribution' => 'Evidence attribution',
      'design_revision' => 'Design revision',
      'electrical_details' => 'Electrical details',
      _ => 'Other',
    };

/// Summary rows of M25. A rating nobody entered is said to be missing; the
/// server then sends no total.
extension DesignReviewText on DesignReview {
  static const String notEntered = 'Not entered';

  String get pvArray => panelLines.isEmpty
      ? notEntered
      : panelLines
          .map((l) => _positive(l.watts) == null
              ? '${l.quantity} panels, rating not entered'
              : FieldFormatters.panelArray(l.quantity, l.watts!))
          .join(' + ');

  String get dcCapacity {
    final kw = _positive(dcKw);
    return kw == null || panelLines.any((l) => _positive(l.watts) == null) ? notEntered : FieldFormatters.kw(kw);
  }

  String get inverter => switch (_positive(inverterAcKw)) {
        null => notEntered,
        final kw => '${FieldFormatters.kw(kw)} AC',
      };

  /// Null for a job without a battery.
  String? get usableStorage => !hasStorage
      ? null
      : switch (_positive(batteryUsableKwh)) {
          null => notEntered,
          final kwh => FieldFormatters.kwh(kwh),
        };

  static double? _positive(double? value) => value == null || value <= 0 ? null : value;
}
