import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';

/// States that a saved copy is shown. Signing needs the current state, so an
/// old one is never presented as certain.
class SavedCopyNotice extends StatelessWidget {
  const SavedCopyNotice({super.key, required this.feed, required this.time, required this.onRetry});

  final Feed<Object?> feed;
  final SiteTime time;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final error = feed.error;
    final at = feed.fetchedAt;
    if (error == null || at == null) return const SizedBox.shrink();
    final offline = error.isNetworkProblem;
    final updated = time.dateTime(at, year: false);
    return AlertBox(
      key: const Key('signatures.saved'),
      tone: Tone.yellow,
      icon: offline ? LucideIcons.wifiOff : LucideIcons.triangleAlert,
      title: offline ? 'Offline • updated $updated' : "Couldn't refresh • updated $updated",
      message: offline ? 'Statuses may be out of date.' : error.userMessage,
      action: Align(
        alignment: Alignment.centerLeft,
        child: LinkButton(label: 'Retry', icon: LucideIcons.refreshCw, onPressed: onRetry),
      ),
    );
  }
}
