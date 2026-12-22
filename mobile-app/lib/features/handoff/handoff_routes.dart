import 'package:flutter/foundation.dart';
import 'package:go_router/go_router.dart';

import '../../core/handoff/handoff_models.dart';
import '../../core/routing/routes.dart';
import 'presentation/before_you_leave_screen.dart';
import 'presentation/submission_receipt_screen.dart';
import 'presentation/upload_document_screen.dart';

/// Screens of this feature: M51 `Routes.beforeYouLeavePath`, M52
/// `uploadDocumentPath`, M56 `submissionReceiptPath`.
final List<RouteBase> handoffRoutes = [
  GoRoute(
    path: Routes.beforeYouLeavePath,
    builder: (context, state) => BeforeYouLeaveScreen(jobId: state.pathParameters['jobId']!),
  ),
  GoRoute(
    path: Routes.uploadDocumentPath,
    builder: (context, state) => UploadDocumentScreen(
      key: ValueKey(state.pathParameters['taskId']),
      jobId: state.pathParameters['jobId']!,
      taskId: state.pathParameters['taskId']!,
    ),
  ),
  GoRoute(
    path: Routes.submissionReceiptPath,
    builder: (context, state) => SubmissionReceiptScreen(
      key: ValueKey(state.pathParameters['submissionId']),
      jobId: state.pathParameters['jobId']!,
      submissionId: state.pathParameters['submissionId']!,
      answer: switch (state.extra) { final SubmissionReceipt r => r, _ => null },
    ),
  ),
];
