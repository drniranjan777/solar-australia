/// Queue item kinds known to this app version. Each kind needs a handler in
/// `queueHandlersProvider`; unknown kinds are held, never dropped.
abstract final class QueueKinds {
  /// `POST /auth/consents` — location notice decision (M02).
  static const String locationConsent = 'consent.location_notice';

  /// `PUT /auth/device` — permission states and app version (M02).
  static const String deviceUpdate = 'device.update';

  /// `POST /field/jobs/{id}/site-review-requests` (M09).
  static const String siteReview = 'site_review';

  /// `POST /field/jobs/{id}/check-ins` (M06).
  static const String checkIn = 'check_in';

  /// `POST /field/tasks/{id}/attempts`.
  static const String attempt = 'attempt';

  /// Upload and registration of an original (M07–M11, M45–M47, M49).
  static const String asset = 'asset';

  /// `POST /field/tasks/{id}/serials` (M14, M55).
  static const String serial = 'serial';

  /// `POST /field/tasks/{id}/attempts/{id}/submit`.
  static const String attemptSubmit = 'attempt_submit';

  /// `POST /field/tasks/{id}/capture-events` (retake, rescan).
  static const String captureEvent = 'capture_event';

  /// `POST /field/tasks/{id}/compliance-holds` (M30, M48).
  static const String complianceHold = 'compliance_hold';

  /// `POST /field/issues/{id}/escalations` (M15, M30).
  static const String escalation = 'escalation';

  /// `POST /field/signature-requests/{id}/issues` (M18, M25, M44, M53).
  static const String signatureIssue = 'signature_issue';

  /// Upload and registration of a document (M52, M56).
  static const String document = 'document';

  /// `POST /field/notifications/{id}/read` (M23).
  static const String notificationRead = 'notification_read';
}

/// Queue order (lower first): arrival before its evidence, evidence before
/// what refers to it, receipts last.
abstract final class QueuePriority {
  static const int siteReview = 10;
  static const int checkIn = 20;
  static const int attempt = 30;
  static const int asset = 40;
  static const int serial = 50;
  static const int attemptSubmit = 60;
  static const int document = 65;

  /// After the evidence: an original that arrives first makes a hold needless.
  static const int report = 70;
  static const int captureEvent = 80;
  static const int notificationRead = 90;
}
