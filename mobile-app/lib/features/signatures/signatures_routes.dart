import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/routing/routes.dart';
import 'presentation/declaration_screen.dart';
import 'presentation/design/designer_review_screen.dart';
import 'presentation/overview/job_signatures_screen.dart';
import 'presentation/request/request_signature_screen.dart';

String _jobId(GoRouterState state) => state.pathParameters['jobId']!;

/// M17, M37, M18/M38/M44/M53 and M25.
final List<RouteBase> signaturesRoutes = [
  GoRoute(path: Routes.signaturesPath, builder: (context, state) => JobSignaturesScreen(jobId: _jobId(state))),
  GoRoute(path: Routes.requestSignaturePath, builder: (context, state) => RequestSignatureScreen(jobId: _jobId(state))),
  GoRoute(
    path: Routes.declarationPath,
    builder: (context, state) {
      final requestId = state.pathParameters['requestId']!;
      return DeclarationScreen(key: ValueKey(requestId), jobId: _jobId(state), requestId: requestId);
    },
  ),
  GoRoute(path: Routes.designReviewPath, builder: (context, state) => DesignerReviewScreen(jobId: _jobId(state))),
];
