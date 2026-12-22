import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../network/api_error.dart';
import '../theme/solara_tokens.dart';
import 'alert_box.dart';
import 'buttons.dart';
import 'panels.dart';

/// Panel shown when a list has nothing to show (`h2` + `p`).
class EmptyPanel extends StatelessWidget {
  const EmptyPanel({super.key, required this.title, required this.message, this.icon = LucideIcons.inbox});

  final String title;
  final String message;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Panel(
      children: [
        Row(
          children: [
            Mark(icon: icon, tone: Tone.neutral),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  ),
                  const SizedBox(height: 2),
                  Text(message, style: TextStyle(fontSize: 13, color: SolaraTokens.of(context).muted)),
                ],
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// Grey bars standing in for content while it loads.
class SkeletonPanel extends StatelessWidget {
  const SkeletonPanel({super.key, this.lines = 3, this.semanticLabel = 'Loading'});

  final int lines;
  final String semanticLabel;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    const widths = [0.55, 0.85, 0.4, 0.7];
    return Semantics(
      label: semanticLabel,
      liveRegion: true,
      child: ExcludeSemantics(
        child: Panel(
          children: [
            for (var i = 0; i < lines; i++)
              FractionallySizedBox(
                alignment: Alignment.centerLeft,
                widthFactor: widths[i % widths.length],
                child: Container(
                  height: i == 0 ? 18 : 13,
                  decoration: BoxDecoration(color: tokens.photoPlaceholder, borderRadius: BorderRadius.circular(6)),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Why a list could not be loaded, with a retry link. Use it when there is no
/// saved copy to show; next to a saved copy use [OfflineNotice].
class FeedProblem extends StatelessWidget {
  const FeedProblem({super.key, required this.error, required this.failureTitle, required this.onRetry});

  final ApiError error;
  final String failureTitle;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final retry = Align(
      alignment: Alignment.centerLeft,
      child: LinkButton(label: 'Retry', icon: LucideIcons.refreshCw, onPressed: onRetry),
    );
    if (error.isNetworkProblem) {
      return AlertBox(
        tone: Tone.yellow,
        icon: LucideIcons.wifiOff,
        title: "You're offline",
        message: 'This loads when you reconnect. Saved work stays on this device.',
        action: retry,
      );
    }
    return AlertBox(
      tone: Tone.red,
      icon: LucideIcons.circleAlert,
      title: failureTitle,
      message: error.userMessage,
      liveRegion: true,
      action: retry,
    );
  }
}

/// States that saved data is shown because the server could not be read.
class OfflineNotice extends StatelessWidget {
  const OfflineNotice({super.key, required this.updatedLabel, this.error});

  /// Time of the saved copy, e.g. `08:21 AEDT`.
  final String updatedLabel;

  /// The failure, when it was not just a missing connection.
  final ApiError? error;

  @override
  Widget build(BuildContext context) {
    final offline = error?.isNetworkProblem ?? true;
    return AlertBox(
      tone: Tone.yellow,
      icon: offline ? LucideIcons.wifiOff : LucideIcons.triangleAlert,
      title: offline ? 'Offline • updated $updatedLabel' : "Couldn't refresh • updated $updatedLabel",
      message: offline ? null : error!.userMessage,
    );
  }
}
