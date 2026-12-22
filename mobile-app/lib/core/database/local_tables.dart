part of 'tables.dart';

/// Work recorded on this device. These rows are evidence: they survive
/// sign-out, revocation and cache clearing, stay locked to the user who made
/// them, and are never removed before the server has them.
mixin _LocalOwner on Table {
  /// Client id (UUID v4), also the idempotency key.
  TextColumn get id => text()();
  TextColumn get userId => text()();
  TextColumn get companyId => text()();
  TextColumn get jobId => text()();

  @override
  Set<Column<Object>> get primaryKey => {id};
}

enum LocalAttemptState {
  /// Collecting captures.
  open,

  /// Submission is queued; later captures start a new attempt.
  submitted,
}

@DataClassName('LocalAttempt')
class LocalAttempts extends Table with _LocalOwner {
  TextColumn get taskId => text()();
  TextColumn get state => textEnum<LocalAttemptState>()();

  /// Server attempt id, known once the attempt or its first asset is acknowledged.
  TextColumn get serverAttemptId => text().nullable()();
  IntColumn get attemptNo => integer().nullable()();
  IntColumn get jobVersion => integer().nullable()();
  TextColumn get templateVersionId => text().nullable()();

  /// Correction answered by this attempt, if any.
  TextColumn get issueId => text().nullable()();
  TextColumn get reasonText => text().nullable()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get updatedAt => dateTime()();
}

enum LocalCaptureState {
  /// Taken, waiting for "Use photo" or "Retake".
  draft,

  /// Accepted by the user; its upload is in the queue.
  queued,

  /// Registered on the server.
  received,

  /// Registered, kept by the server for restricted review.
  restricted,

  /// Retaken: the file is deleted, the metadata event is queued.
  discarded,
}

/// One original taken with the in-app camera. `metadata_json`, `sha256`,
/// `size_bytes` and `captured_at` are frozen at the shutter; a database
/// trigger rejects any later change.
@DataClassName('LocalCapture')
class LocalCaptures extends Table with _LocalOwner {
  TextColumn get jobNumber => text()();
  TextColumn get taskId => text()();
  TextColumn get taskCode => text()();
  TextColumn get slotId => text()();

  /// Slot or task label shown in lists.
  TextColumn get label => text()();
  TextColumn get attemptId => text()();

  /// Asset kind sent to the API: `photo`, `selfie`, `label`, `serial_frame`.
  TextColumn get kind => text()();
  TextColumn get state => textEnum<LocalCaptureState>()();

  /// File name inside the originals vault; null after a purge or discard.
  TextColumn get fileName => text().nullable()();
  TextColumn get metadataJson => text()();
  TextColumn get sha256 => text()();
  IntColumn get sizeBytes => integer()();
  TextColumn get mimeType => text()();
  DateTimeColumn get capturedAt => dateTime()();
  TextColumn get siteTimezone => text()();

  TextColumn get serverAssetId => text().nullable()();
  TextColumn get reference => text().nullable()();
  TextColumn get reviewState => text().nullable()();
  TextColumn get restrictedReason => text().nullable()();

  /// The server verified the checksum of the uploaded original.
  DateTimeColumn get verifiedAt => dateTime().nullable()();

  /// Device time at which the registration was acknowledged.
  DateTimeColumn get acknowledgedAt => dateTime().nullable()();
  DateTimeColumn get serverReceivedAt => dateTime().nullable()();
  DateTimeColumn get updatedAt => dateTime()();
}

enum LocalSerialState {
  queued,
  received,

  /// Refused or marked as a duplicate by the server.
  duplicate,

  /// Accepted into restricted review.
  restricted,

  /// Withdrawn by the user before it was sent.
  withdrawn,
}

@DataClassName('LocalSerial')
class LocalSerials extends Table with _LocalOwner {
  TextColumn get taskId => text()();
  TextColumn get slotId => text()();
  TextColumn get equipmentLineId => text().nullable()();

  /// Normalised value: no spaces, upper case, leading zeros kept.
  TextColumn get value => text()();
  TextColumn get decodedValue => text().nullable()();
  TextColumn get symbology => text().nullable()();
  TextColumn get decodeMethod => text()();

  /// Capture the value was read from.
  TextColumn get sourceCaptureId => text()();
  TextColumn get correctionReason => text().nullable()();
  TextColumn get note => text().nullable()();
  TextColumn get state => textEnum<LocalSerialState>()();
  DateTimeColumn get capturedAt => dateTime()();
  TextColumn get serverSerialId => text().nullable()();
  TextColumn get serverStatus => text().nullable()();
  TextColumn get duplicateScope => text().nullable()();

  /// Existing record the server disclosed for a duplicate, as JSON.
  TextColumn get duplicateJson => text().nullable()();
  DateTimeColumn get acknowledgedAt => dateTime().nullable()();
  DateTimeColumn get updatedAt => dateTime()();
}

@DataClassName('LocalCheckIn')
class LocalCheckIns extends Table with _LocalOwner {
  TextColumn get taskId => text().nullable()();

  /// Device evaluation code (`LocationCode.name`).
  TextColumn get deviceCode => text()();

  /// The device expects the arrival to satisfy CHK-01.
  BoolColumn get deviceAccepted => boolean()();
  RealColumn get distanceM => real().nullable()();
  RealColumn get accuracyM => real().nullable()();

  /// Frozen request body.
  TextColumn get payloadJson => text()();

  /// `FieldCheckInResponse`, once acknowledged.
  TextColumn get resultJson => text().nullable()();
  BoolColumn get serverAccepted => boolean().nullable()();
  DateTimeColumn get capturedAt => dateTime()();
  DateTimeColumn get acknowledgedAt => dateTime().nullable()();
}

/// Site review requests raised for an arrival (M09).
@DataClassName('LocalSiteReview')
class LocalSiteReviews extends Table with _LocalOwner {
  TextColumn get checkInId => text().nullable()();
  TextColumn get reason => text()();
  TextColumn get reference => text().nullable()();
  TextColumn get status => text().nullable()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get acknowledgedAt => dateTime().nullable()();
}

/// What a local report answers (M30).
enum LocalReportKind {
  /// `POST /field/tasks/{id}/compliance-holds`
  complianceHold,

  /// `POST /field/issues/{id}/escalations`
  escalation,

  /// `POST /field/signature-requests/{id}/issues`
  signatureIssue,
}

/// Holds, escalations and declaration reports raised on this device. Whether
/// one was received is read from [acknowledgedAt] and its queue item (same id).
@DataClassName('LocalReport')
class LocalReports extends Table with _LocalOwner {
  TextColumn get kind => textEnum<LocalReportKind>()();
  TextColumn get taskId => text().nullable()();

  /// Correction that was escalated.
  TextColumn get issueId => text().nullable()();

  /// Signature request the report is about.
  TextColumn get requestId => text().nullable()();

  /// `declaration_issue` or `design_mismatch`.
  TextColumn get reportType => text().nullable()();
  TextColumn get reasonCode => text().nullable()();
  TextColumn get details => text()();

  /// Task, correction or declaration shown with the report.
  TextColumn get targetLabel => text()();

  /// Issue the server created. After `HOLD_EXISTS` the hold that was already
  /// there, while the report itself stays refused.
  TextColumn get resultIssueId => text().nullable()();
  TextColumn get reference => text().nullable()();
  TextColumn get status => text().nullable()();

  /// `TASK_COMPLETE`: when the server had received the original.
  DateTimeColumn get originalReceivedAt => dateTime().nullable()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get acknowledgedAt => dateTime().nullable()();
}

enum LocalDocumentState {
  /// Chosen and encrypted, not sent for review yet.
  draft,
  queued,
  received,
}

/// A document chosen with the system file picker (M52). Never evidence.
@DataClassName('LocalDocument')
class LocalDocuments extends Table with _LocalOwner {
  TextColumn get jobNumber => text()();
  TextColumn get taskId => text().nullable()();
  TextColumn get state => textEnum<LocalDocumentState>()();

  /// `coes` or `other`; null until the form is sent.
  TextColumn get docGroup => text().nullable()();
  TextColumn get fileName => text()();
  TextColumn get mimeType => text()();
  IntColumn get sizeBytes => integer()();
  TextColumn get sha256 => text()();

  /// Encrypted copy in the originals vault; null once the server verified it.
  TextColumn get vaultFile => text().nullable()();
  TextColumn get certificateReference => text().nullable()();

  /// `yyyy-MM-dd`.
  TextColumn get issueDate => text().nullable()();
  TextColumn get serverDocumentId => text().nullable()();

  /// `FieldDocumentRegistered`, once acknowledged.
  TextColumn get resultJson => text().nullable()();

  /// `DUPLICATE_FILE` details of the server.
  TextColumn get duplicateJson => text().nullable()();
  DateTimeColumn get createdAt => dateTime()();
  DateTimeColumn get updatedAt => dateTime()();
}

/// Client id of an action that needs a connection and whose outcome is not
/// known yet. A retry sends the same id, so a lost answer or a killed app
/// never produces a second record. Holds no signature and no request body.
@DataClassName('PendingAction')
class PendingActions extends Table {
  TextColumn get id => text()();
  TextColumn get userId => text()();
  TextColumn get companyId => text()();

  /// `FieldAction.name`.
  TextColumn get action => text()();

  /// Issue, signature request or job the action is about.
  TextColumn get subjectId => text()();
  DateTimeColumn get createdAt => dateTime()();

  @override
  Set<Column<Object>> get primaryKey => {userId, companyId, action, subjectId};
}
