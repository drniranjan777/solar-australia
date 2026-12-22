import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/issues/issue_models.dart';
import '../../core/issues/report_service.dart';
import '../../core/routing/routes.dart';
import 'presentation/correction/correction_request_screen.dart';
import 'presentation/correction/correction_sent_screen.dart';
import 'presentation/correction/resubmit_screen.dart';
import 'presentation/hold/compliance_review_screen.dart';
import 'presentation/hold/evidence_on_hold_screen.dart';

String _jobId(GoRouterState state) => state.pathParameters['jobId']!;
String _issueId(GoRouterState state) => state.pathParameters['issueId']!;

/// M15, M16, M35, M30 and M48. The keys let a request that replaces another
/// one start afresh.
final List<RouteBase> correctionsRoutes = [
  GoRoute(
    path: Routes.correctionPath,
    builder: (context, state) =>
        CorrectionRequestScreen(key: ValueKey(_issueId(state)), jobId: _jobId(state), issueId: _issueId(state)),
  ),
  GoRoute(
    path: Routes.resubmitPath,
    builder: (context, state) =>
        ResubmitScreen(key: ValueKey(_issueId(state)), jobId: _jobId(state), issueId: _issueId(state)),
  ),
  GoRoute(
    path: Routes.correctionSentPath,
    builder: (context, state) => CorrectionSentScreen(
      jobId: _jobId(state),
      issueId: _issueId(state),
      receipt: state.extra is ResubmissionReceipt ? state.extra! as ResubmissionReceipt : null,
    ),
  ),
  GoRoute(
    path: Routes.complianceReviewPath,
    builder: (context, state) {
      final query = state.uri.queryParameters;
      return ComplianceReviewScreen(
        key: ValueKey(state.uri.toString()),
        jobId: _jobId(state),
        taskId: query['task'],
        slotId: query['slot'],
        reason: HoldReason.parse(query['reason']),
        issueId: query['issue'],
      );
    },
  ),
  GoRoute(
    path: Routes.evidenceOnHoldPath,
    builder: (context, state) =>
        EvidenceOnHoldScreen(key: ValueKey(_issueId(state)), jobId: _jobId(state), holdId: _issueId(state)),
  ),
];
