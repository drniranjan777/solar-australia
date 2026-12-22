/// Route paths of the field app, one per screen. Paths with parameters have a
/// pattern (`…Path`, for `GoRoute.path`) and a builder (for navigation).
///
/// Paths carry ids only. Serials, names, coordinates and scan results are
/// passed as `extra` or read from the local store.
abstract final class Routes {
  static const String splash = '/';

  /// M01.
  static const String signIn = '/sign-in';
  static const String mfa = '/sign-in/mfa';
  static const String resetPassword = '/reset-password';

  /// M32.
  static const String activate = '/activate';

  /// M02.
  static const String permissions = '/permissions';

  // Tabs.

  /// M03.
  static const String home = '/home';

  /// M22; `?tab=` selects M42 (`upcoming`) or M43 (`completed`).
  static const String jobs = '/jobs';

  /// M13.
  static const String sync = '/sync';

  /// M23.
  static const String alerts = '/alerts';

  /// M24.
  static const String profile = '/profile';

  static String jobsTab(String scope) => '$jobs?tab=$scope';

  // Job.

  /// M31.
  static const String offline = '/offline';

  /// M26, opened with the job and task in view.
  static const String help = '/help';

  static String helpFor({String? jobId, String? taskId}) => _query(help, {'job': jobId, 'task': taskId});

  /// M04.
  static const String jobPath = '/job/:jobId';

  static String job(String jobId) => '/job/${_id(jobId)}';

  /// M05; `?view=technician` is M34 and `?view=electrician` is M36.
  static const String checklistPath = '$jobPath/checklist';

  static String checklist(String jobId, {String? view}) => _query('${job(jobId)}/checklist', {'view': view});

  /// M13 for one job, opened above the current screen so that nothing typed there is lost.
  static const String jobSyncPath = '$jobPath/sync';

  static String jobSync(String jobId) => '${job(jobId)}/sync';

  /// M33.
  static const String contactsPath = '$jobPath/contacts';

  static String contacts(String jobId) => '${job(jobId)}/contacts';

  // Check-in and photo evidence.

  /// M06.
  static const String checkInPath = '$jobPath/check-in';

  static String checkIn(String jobId) => '${job(jobId)}/check-in';

  /// M09, for the arrival being recorded.
  static const String locationAlertPath = '$jobPath/check-in/:arrivalId/alert';

  static String locationAlert(String jobId, String arrivalId) => '${job(jobId)}/check-in/${_id(arrivalId)}/alert';

  /// M07, M27, M28, M29. Without a slot the camera opens the first empty one.
  static const String cameraPath = '$jobPath/task/:taskId/camera';

  static String camera(String jobId, String taskId, {String? slotId}) =>
      _query('${_task(jobId, taskId)}/camera', {'slot': slotId});

  /// M08, M45, M46, M47.
  static const String reviewPath = '$jobPath/capture/:captureId';

  static String review(String jobId, String captureId) => '${job(jobId)}/capture/${_id(captureId)}';

  // Serials and equipment.

  /// M10, M50: slots of one equipment line.
  static const String equipmentPath = '$jobPath/equipment/:lineId';

  static String equipment(String jobId, String lineId) => '${job(jobId)}/equipment/${_id(lineId)}';

  /// M11, M49.
  static const String scanPath = '$jobPath/task/:taskId/scan';

  static String scan(String jobId, String taskId, {String? slotId}) =>
      _query('${_task(jobId, taskId)}/scan', {'slot': slotId});

  /// M14: codes read from a draft frame, passed as `extra`.
  static const String scanResultPath = '$jobPath/task/:taskId/scan/:captureId';

  static String scanResult(String jobId, String taskId, String captureId) =>
      '${_task(jobId, taskId)}/scan/${_id(captureId)}';

  /// M12: the conflicting value is passed as `extra`.
  static const String duplicatePath = '$jobPath/task/:taskId/scan/:captureId/duplicate';

  static String duplicate(String jobId, String taskId, String captureId) =>
      '${scanResult(jobId, taskId, captureId)}/duplicate';

  /// M55.
  static const String panelCapturedPath = '$jobPath/serial/:serialId';

  static String panelCaptured(String jobId, String serialId) => '${job(jobId)}/serial/${_id(serialId)}';

  // Wave 4b: corrections, signatures, customer signing and hand-off.

  /// M15.
  static const String correctionPath = '$jobPath/issue/:issueId';

  static String correction(String jobId, String issueId) => '${job(jobId)}/issue/${_id(issueId)}';

  /// M16.
  static const String resubmitPath = '$jobPath/issue/:issueId/resubmit';

  static String resubmit(String jobId, String issueId) => '${correction(jobId, issueId)}/resubmit';

  /// M35.
  static const String correctionSentPath = '$jobPath/issue/:issueId/sent';

  static String correctionSent(String jobId, String issueId) => '${correction(jobId, issueId)}/sent';

  /// M30; optional task, slot and reason in the query. With [issueId] the
  /// report escalates that correction instead of adding a hold of its own.
  static const String complianceReviewPath = '$jobPath/report';

  static String complianceReview(String jobId, {String? taskId, String? slotId, String? issueId, String? reason}) =>
      _query('${job(jobId)}/report', {'task': taskId, 'slot': slotId, 'reason': reason, 'issue': issueId});

  /// M48.
  static const String evidenceOnHoldPath = '$jobPath/hold/:issueId';

  static String evidenceOnHold(String jobId, String issueId) => '${job(jobId)}/hold/${_id(issueId)}';

  /// M25.
  static const String designReviewPath = '$jobPath/design-review';

  static String designReview(String jobId) => '${job(jobId)}/design-review';

  /// M17.
  static const String signaturesPath = '$jobPath/signatures';

  static String signatures(String jobId) => '${job(jobId)}/signatures';

  /// M37.
  static const String requestSignaturePath = '$jobPath/signatures/request';

  static String requestSignature(String jobId) => '${signatures(jobId)}/request';

  /// M18, M38, M44, M53.
  static const String declarationPath = '$jobPath/signatures/:requestId/sign';

  static String declaration(String jobId, String requestId) => '${signatures(jobId)}/${_id(requestId)}/sign';

  /// M19; M20 and M40 (`/sign`), M39 (`/change`), M21 (`/complete`), M41 (`/closed`), M54 (`/unavailable`).
  ///
  /// Only reachable in Customer mode, which the router enters and leaves by itself.
  static const String customerReviewPath = '$customerPrefix:requestId';

  static const String customerPrefix = '/customer/';

  /// M41, the only step left once the session ended.
  static const String customerClosedStep = 'closed';

  static String customerReview(String requestId, {String? step}) =>
      '$customerPrefix${_id(requestId)}${step == null ? '' : '/$step'}';

  /// M51.
  static const String beforeYouLeavePath = '$jobPath/before-you-leave';

  static String beforeYouLeave(String jobId) => '${job(jobId)}/before-you-leave';

  /// M52.
  static const String uploadDocumentPath = '$jobPath/task/:taskId/document';

  static String uploadDocument(String jobId, String taskId) => '${_task(jobId, taskId)}/document';

  /// M56.
  static const String submissionReceiptPath = '$jobPath/submission/:submissionId';

  static String submissionReceipt(String jobId, String submissionId) => '${job(jobId)}/submission/${_id(submissionId)}';

  // Access rules, see `redirect.dart`.

  /// Reachable without a session.
  static const Set<String> public = {signIn, mfa, resetPassword, activate};

  /// Public screens that deep links may open while the session is restoring.
  static const Set<String> deepLinkable = {resetPassword, activate};

  static const Set<String> signedIn = {permissions, home, jobs, sync, alerts, profile, offline, help};

  /// Signed-in screens with ids in their path.
  static const List<String> signedInPrefixes = ['/job/', customerPrefix];

  static bool isSignedIn(String path) => signedIn.contains(path) || signedInPrefixes.any(path.startsWith);

  /// `/permissions?from=profile`: opened from M24, returns there when done.
  static const String permissionsFromProfile = '$permissions?from=profile';

  static String _id(String value) => Uri.encodeComponent(value);

  static String _task(String jobId, String taskId) => '${job(jobId)}/task/${_id(taskId)}';

  static String _query(String path, Map<String, String?> values) {
    final query = {for (final MapEntry(:key, :value) in values.entries) key: ?value};
    return query.isEmpty ? path : Uri(path: path, queryParameters: query).toString();
  }
}
