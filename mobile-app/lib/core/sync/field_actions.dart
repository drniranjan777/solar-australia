/// Every write of the field app and whether it may wait for a connection.
///
/// The rule follows `docs/contracts/field-api.md` and the field specs: what is
/// a record of the past (an arrival, a photo, a report, a chosen document) is
/// queued; what depends on the current state of the server (a declaration
/// version, the signing order, the completeness of the job) is sent only while
/// connected and never queued.
///
/// There is no departure action: the server records the departure when the
/// field work is submitted, and no endpoint takes one from the device.
enum FieldAction {
  checkIn.queued(),
  siteReview.queued(),
  evidence.queued(),
  serial.queued(),

  /// M30 → M48 "Waiting to send".
  complianceHold.queued(),
  escalation.queued(),

  /// M18, M25, M44, M53 "Report incorrect details".
  signatureIssue.queued(),

  /// M52 → M56 "Queued".
  documentUpload.queued(),

  /// M16. The evidence of the correction itself is queued.
  resubmission.connected('Connect to resubmit'),

  /// M18, M44, M53: the signer must see the current version.
  professionalSignature.connected('Connect to sign'),

  /// M37.
  signingLink.connected('Connect to send a secure link'),

  /// M17.
  customerHandover.connected('Connect to start customer signing'),

  /// M51.
  fieldSubmission.connected('Connect to submit');

  const FieldAction.queued() : connectLabel = null;
  const FieldAction.connected(String this.connectLabel);

  /// Button label while offline; null when the action may be queued.
  final String? connectLabel;

  bool get needsConnection => connectLabel != null;
  bool get mayBeQueued => connectLabel == null;
}
