import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/database/app_database.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/queue_kinds.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';
import '../../domain/job_text.dart';
import '../shared/help_button.dart';
import '../shared/status_pill.dart';
import '../shared/storage_alert.dart';
import '../sync/sync_centre_screen.dart';

/// M31 — Offline mode: what is safely on this device while there is no
/// connection. With one it says so and shows what is still being sent.
class OfflineScreen extends ConsumerStatefulWidget {
  const OfflineScreen({super.key});

  @override
  ConsumerState<OfflineScreen> createState() => _OfflineScreenState();
}

class _OfflineScreenState extends ConsumerState<OfflineScreen> {
  bool _checking = false;

  /// Seen without a connection; from then on a connection shows "Back online".
  bool _wasOffline = false;

  Future<void> _retry() async {
    setState(() => _checking = true);
    final reachable = await ref.read(fieldApiProvider).reachable();
    if (!mounted) return;
    setState(() => _checking = false);
    if (!reachable) return showAppSnackBar(context, 'Still offline. Your files are safe on this device.');
    ref.read(syncControllerProvider.notifier).kick(ignoreBackoff: true).ignore();
    context.go(Routes.sync);
  }

  @override
  Widget build(BuildContext context) {
    final online = ref.watch(isOnlineProvider);
    final items = ref.watch(unsentEvidenceProvider);
    if (!online) _wasOffline = true;
    // Refused items and what depends on them wait for the user; the app never
    // sends them by itself.
    final blocked = ref.watch(blockedItemsProvider).value ?? const {};
    final unsent = items.where((i) => i.state != QueueItemState.held && !blocked.contains(i.id)).toList();
    final refused = items.length - unsent.length;
    final failed = unsent.where((i) => i.state == QueueItemState.failed).length;
    final sending = unsent.where((i) => i.state != QueueItemState.failed).toList();
    final originals = unsent.where((i) => i.kind == QueueKinds.asset).length;
    final severalJobs = {for (final i in items) i.jobId}.length > 1;
    final latestJob = items.map((i) => i.jobId).nonNulls.lastOrNull;
    final attention = '${Formatters.count(refused, 'item')} need${refused == 1 ? 's' : ''} attention';
    final retry = '${Formatters.count(failed, 'upload')} need${failed == 1 ? 's' : ''} retry';
    final uploading = sending.where((i) => i.kind == QueueKinds.asset).length;

    final (icon, label, headline, text) = online
        ? (
            LucideIcons.cloudUpload,
            _wasOffline ? 'Back online' : 'Online',
            sending.isNotEmpty
                ? 'Uploading ${uploading == 0 ? 'your records' : Formatters.count(uploading, 'original')}'
                : failed > 0
                    ? retry
                    : refused > 0
                        ? attention
                        : 'Everything is uploaded',
            [
              if (sending.isNotEmpty && failed > 0) '$retry.',
              if (unsent.isNotEmpty && refused > 0) '$attention.',
              failed > 0 || refused > 0 ? 'See the reason in the Sync centre.' : 'Follow the progress in the Sync centre.',
            ].join(' '),
          )
        : items.isEmpty
            ? (
                LucideIcons.wifiOff,
                'No connection',
                'Nothing waiting',
                'New captures are saved on this device until you reconnect.',
              )
            : unsent.isEmpty
                ? (
                    LucideIcons.wifiOff,
                    'No connection',
                    attention,
                    'The office has not received ${refused == 1 ? 'it' : 'them'}. See the reason in the Sync centre.',
                  )
                : (
                    LucideIcons.wifiOff,
                    'No connection',
                    '${originals == 0 ? Formatters.count(unsent.length, 'record') : Formatters.count(originals, 'original')} saved',
                    [
                      'The app will retry after reconnecting.',
                      if (refused > 0) '$attention in the Sync centre.',
                    ].join(' '),
                  );

    return ScreenScaffold(
      header: AppHeader(title: 'Offline mode', onBack: () => goBack(context), trailing: const HelpButton()),
      body: ScreenBody(
        content: [
                Panel(
                  key: const Key('offline.summary'),
                  dark: true,
                  spacing: 6,
                  children: [
                    Row(
                      children: [
                        Icon(icon, size: 18, color: Colors.white),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Semantics(
                            liveRegion: true,
                            child: Text(label, style: const TextStyle(fontWeight: FontWeight.w700, color: Colors.white)),
                          ),
                        ),
                      ],
                    ),
                    Semantics(
                      header: true,
                      child: Text(
                        headline,
                        style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: Colors.white),
                      ),
                    ),
                    Text(text, style: TextStyle(color: SolaraTokens.of(context).darkMuted)),
                  ],
                ),
                ?storageAlert(ref),
                if (items.isNotEmpty)
                  Panel(
                    title: 'On this device',
                    divided: true,
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
                    children: [
                      for (final item in items)
                        SavedItemRow(key: Key('saved.${item.id}'), item: item, showJob: severalJobs),
                    ],
                  ),
                if (!online && items.isNotEmpty)
                  const AlertBox(
                    tone: Tone.yellow,
                    icon: LucideIcons.clock3,
                    title: 'Submission paused',
                    message: 'Do not uninstall the app or clear storage. Reconnect to finish the job.',
                  ),
              ],
        bottom: [
          online
                ? PrimaryButton(
                    key: const Key('offline.openSync'),
                    label: 'Open sync centre',
                    icon: LucideIcons.cloudUpload,
                    onPressed: () => context.go(Routes.sync),
                  )
                : PrimaryButton(
                    key: const Key('offline.retry'),
                    label: 'Retry connection',
                    icon: LucideIcons.refreshCw,
                    loading: _checking,
                    onPressed: _retry,
                  ),
          if (latestJob != null)
            SecondaryButton(
              key: const Key('offline.checklist'),
              label: 'Continue checklist',
              icon: LucideIcons.listChecks,
              onPressed: () => context.push(Routes.checklist(latestJob)),
            ),
        ],
      ),
    );
  }
}

/// `10:43 • 18 m from site` with the state of the upload.
class SavedItemRow extends ConsumerWidget {
  const SavedItemRow({super.key, required this.item, required this.showJob});

  final QueueItem item;
  final bool showJob;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final jobId = item.jobId;
    final capture = item.kind == QueueKinds.asset ? ref.watch(captureProvider(item.id)).value : null;
    final arrival = item.kind == QueueKinds.checkIn && jobId != null
        ? ref.watch(localEvidenceProvider(jobId)).value?.checkIns.where((c) => c.row.id == item.id).firstOrNull
        : null;
    final time = ref.watch(jobTimeProvider(jobId));
    final state = QueueItemRow.stateOf(item, blocked: ref.watch(blockedItemsProvider).value?.contains(item.id) ?? false);
    return ListItemRow(
      leading: Mark(icon: QueueItemRow.iconFor(item.kind), tone: state.tone),
      title: item.label,
      subtitle: [
        time.time(item.capturedAt ?? item.createdAt),
        if (showJob) ?item.jobNumber,
        if (capture != null) siteDistanceText(capture.distanceM, hasFix: capture.lat != null),
        if (arrival != null) siteDistanceText(arrival.row.distanceM, hasFix: arrivalHasFix(arrival.row)),
      ].join(' • '),
      trailing: RowPill(label: state.label, tone: state.tone, icon: state.icon),
      onTap: () => capture != null && capture.hasOriginal && jobId != null
          ? context.push(Routes.review(jobId, capture.id))
          : showQueueItemSheet(context, item),
    );
  }
}
