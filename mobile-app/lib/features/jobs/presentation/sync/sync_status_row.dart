import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/sync/sync_queue.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../application/jobs_providers.dart';

/// Copy of the persistent sync row (M03) for a queue [summary].
({Tone tone, IconData icon, String label}) syncRowContent(
  QueueSummary summary,
  DateTime? lastSync,
  SiteTime time,
) {
  if (summary.failed > 0 || summary.held > 0) {
    String need(int n) => n == 1 ? 'needs' : 'need';
    return (
      tone: Tone.red,
      icon: LucideIcons.circleAlert,
      label: [
        if (summary.failed > 0) '${Formatters.count(summary.failed, 'upload')} ${need(summary.failed)} retry',
        if (summary.held > 0) '${Formatters.count(summary.held, 'item')} ${need(summary.held)} attention',
      ].join(' • '),
    );
  }
  final pending = summary.queued + summary.uploading;
  if (pending > 0) {
    return (tone: Tone.yellow, icon: LucideIcons.cloudUpload, label: '${Formatters.count(pending, 'item')} queued');
  }
  return (
    tone: Tone.green,
    icon: LucideIcons.cloudCheck,
    label: lastSync == null ? 'All synced' : 'All synced • ${time.time(lastSync)}',
  );
}

/// M03 sync row: always visible, opens the Sync centre.
class SyncStatusRow extends ConsumerWidget {
  const SyncStatusRow({super.key, required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final summary = ref.watch(queueSummaryProvider);
    final lastSync = ref.watch(lastSyncProvider).value;
    final content = syncRowContent(summary, lastSync, ref.watch(companyTimeProvider));
    return Semantics(
      hint: 'Opens the Sync centre',
      child: AlertBox(
        key: const Key('today.syncRow'),
        tone: content.tone,
        icon: content.icon,
        title: content.label,
        onTap: onTap,
      ),
    );
  }
}
