import 'package:go_router/go_router.dart';

import '../../core/routing/routes.dart';
import 'presentation/duplicate/duplicate_serial_screen.dart';
import 'presentation/equipment/equipment_screen.dart';
import 'presentation/panel/panel_captured_screen.dart';
import 'presentation/result/scan_result_screen.dart';
import 'presentation/scan/serial_scan_screen.dart';
import 'presentation/scan_args.dart';

/// Serials and equipment: M10, M11, M12, M14, M49, M50 and M55. Scanned values
/// travel in `extra`; the screens cope without it after a restart.
final List<RouteBase> serialsRoutes = [
  GoRoute(
    path: Routes.equipmentPath,
    builder: (_, state) =>
        EquipmentScreen(jobId: state.pathParameters['jobId']!, lineId: state.pathParameters['lineId']!),
  ),
  GoRoute(
    path: Routes.scanPath,
    builder: (_, state) => SerialScanScreen(
      key: state.pageKey,
      jobId: state.pathParameters['jobId']!,
      taskId: state.pathParameters['taskId']!,
      slotId: state.uri.queryParameters['slot'],
    ),
  ),
  GoRoute(
    path: Routes.scanResultPath,
    builder: (_, state) => ScanResultScreen(
      jobId: state.pathParameters['jobId']!,
      taskId: state.pathParameters['taskId']!,
      captureId: state.pathParameters['captureId']!,
      args: switch (state.extra) { final ScanResultArgs args => args, _ => null },
    ),
  ),
  GoRoute(
    path: Routes.duplicatePath,
    builder: (_, state) => DuplicateSerialScreen(
      jobId: state.pathParameters['jobId']!,
      taskId: state.pathParameters['taskId']!,
      captureId: state.pathParameters['captureId']!,
      args: switch (state.extra) { final DuplicateArgs args => args, _ => null },
    ),
  ),
  GoRoute(
    path: Routes.panelCapturedPath,
    builder: (_, state) =>
        PanelCapturedScreen(jobId: state.pathParameters['jobId']!, serialId: state.pathParameters['serialId']!),
  ),
];
