import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/routing/routes.dart';
import 'presentation/camera/evidence_camera_screen.dart';
import 'presentation/check_in/check_in_screen.dart';
import 'presentation/check_in/location_alert_screen.dart';
import 'presentation/review/evidence_review_screen.dart';

/// Check-in and photo evidence: M06, M09, M07/M27/M28/M29 and M08/M45/M46/M47.
final List<RouteBase> captureRoutes = [
  GoRoute(
    path: Routes.checkInPath,
    builder: (context, state) => CheckInScreen(jobId: state.pathParameters['jobId']!),
  ),
  GoRoute(
    path: Routes.locationAlertPath,
    builder: (context, state) => LocationAlertScreen(
      jobId: state.pathParameters['jobId']!,
      arrivalId: state.pathParameters['arrivalId']!,
      // Set by the camera screens, so the limits of that task are shown.
      taskId: state.extra is String ? state.extra! as String : null,
    ),
  ),
  GoRoute(
    path: Routes.cameraPath,
    builder: (context, state) => EvidenceCameraScreen(
      // One guided step replaces another: each slot gets its own camera state.
      key: ValueKey('${state.pathParameters['taskId']}/${state.uri.queryParameters['slot']}'),
      jobId: state.pathParameters['jobId']!,
      taskId: state.pathParameters['taskId']!,
      slotId: state.uri.queryParameters['slot'],
    ),
  ),
  GoRoute(
    path: Routes.reviewPath,
    builder: (context, state) => EvidenceReviewScreen(
      key: ValueKey(state.pathParameters['captureId']),
      jobId: state.pathParameters['jobId']!,
      captureId: state.pathParameters['captureId']!,
    ),
  ),
];
