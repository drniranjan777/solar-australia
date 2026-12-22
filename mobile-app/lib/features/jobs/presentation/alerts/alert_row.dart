import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/field/models/field_job.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/alerts.dart';
import '../shared/status_pill.dart';

/// One server notification with its read state and the live state of its record.
class AlertRow extends StatelessWidget {
  const AlertRow({super.key, required this.item, required this.time, this.onTap});

  final FieldNotification item;
  final String time;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final state = alertState(item);
    final details = [item.body, time].nonNulls.join(' • ');
    return ListItemRow(
      leading: Badge(
        isLabelVisible: !item.isRead,
        smallSize: 9,
        backgroundColor: SolaraTokens.of(context).brand,
        child: Mark(icon: _iconOf(item), tone: toneFromWire(item.severity)),
      ),
      title: item.title,
      subtitle: details,
      trailing: state == null ? null : RowPill(label: state.label, tone: state.tone, icon: lucideIcon(state.icon)),
      semanticLabel: [if (!item.isRead) 'Unread', item.title, details, ?state?.label].join(', '),
      onTap: onTap,
      showChevron: state == null && alertTarget(item) != null,
    );
  }

  static IconData _iconOf(FieldNotification item) => switch (item.type.split('.').first) {
        'issue' || 'evidence' => LucideIcons.circleAlert,
        'signature' || 'declaration' => LucideIcons.signature,
        'site_review' => LucideIcons.mapPin,
        'team' => LucideIcons.userCheck,
        'document' => LucideIcons.fileText,
        'job' => item.type == 'job.approved' ? LucideIcons.fileCheck : LucideIcons.clipboardList,
        _ => LucideIcons.bell,
      };
}
