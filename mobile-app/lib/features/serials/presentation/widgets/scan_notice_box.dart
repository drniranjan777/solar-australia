import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/way_forward.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/scan_access.dart';

/// Why scanning is not possible, with the way out when there is one.
class ScanNoticeBox extends StatelessWidget {
  const ScanNoticeBox({super.key, required this.notice, required this.jobId, this.forward});

  final ScanNotice notice;
  final String jobId;

  /// Where returned, held or passed work continues.
  final WayForward? forward;

  @override
  Widget build(BuildContext context) => AlertBox(
        tone: notice.tone,
        icon: lucideIcon(notice.icon),
        title: notice.title,
        message: notice.message,
        action: notice.needsCheckIn
            ? SecondaryButton(
                label: 'Check in',
                icon: LucideIcons.mapPin,
                onPressed: () => context.push(Routes.checkIn(jobId)),
              )
            : forward == null
                ? null
                : SecondaryButton(
                    key: const Key('notice.forward'),
                    label: forward!.label,
                    icon: lucideIcon(forward!.icon),
                    onPressed: () => context.push(forward!.location),
                  ),
      );
}
