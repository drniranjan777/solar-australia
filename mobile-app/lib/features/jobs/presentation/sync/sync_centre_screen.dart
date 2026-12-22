import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/database/app_database.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/local_evidence.dart';
import '../../../../core/field/rules/job_view.dart';
import '../../../../core/field/rules/way_forward.dart';
import '../../../../core/issues/report_service.dart';
import '../../../../core/providers.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/queue_kinds.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/field_formatters.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/sync/sync_queue.dart';
import '../../../corrections/application/ready_corrections.dart';
import '../../../corrections/presentation/shared/set_aside_sheet.dart';
import '../../application/jobs_providers.dart';
import '../../domain/job_text.dart';
import '../../domain/checklist_rows.dart';
import '../shared/app_sheet.dart';
import '../shared/help_button.dart';
import '../shared/status_pill.dart';
import '../shared/storage_alert.dart';

/// M13 — Sync centre (tab Sync): the encrypted outbox with original times,
/// per-item state and retry. With a [jobId] it lists that job only and is
/// opened above the screen it was called from.
class SyncCentreScreen extends ConsumerStatefulWidget {
  const SyncCentreScreen({super.key, this.jobId});

  final String? jobId;

  @override
  ConsumerState<SyncCentreScreen> createState() => _SyncCentreScreenState();
}

class _SyncCentreScreenState extends ConsumerState<SyncCentreScreen> {
  bool _showSynced = false;

  Future<void> _retryAll() async {
    final report = await ref.read(syncControllerProvider.notifier).kick(ignoreBackoff: true);
    if (!mounted || report == null) return;
    if (report.stoppedOffline) {
      showAppSnackBar(context, "Couldn't reach Solara. Uploads will retry automatically.");
    } else if (report.failed > 0) {
      showAppSnackBar(context, '${Formatters.count(report.failed, 'upload')} still need${report.failed == 1 ? 's' : ''} retry.');
    } else if (report.synced > 0) {
      showAppSnackBar(context, '${Formatters.count(report.synced, 'item')} synced.');
    }
  }

  static String _attention(int held) => '${Formatters.count(held, 'item')} need${held == 1 ? 's' : ''} attention';

  @override
  Widget build(BuildContext context) {
    final online = ref.watch(onlineProvider).value ?? true;
    final jobId = widget.jobId;
    final all = ref.watch(queueItemsProvider).value ?? const <QueueItem>[];
    final items = jobId == null ? all : all.where((item) => item.jobId == jobId).toList();
    final summary = jobId == null
        ? ref.watch(queueSummaryProvider)
        : QueueSummary.fromItems(items, blocked: ref.watch(blockedItemsProvider).value ?? const {});
    final status = ref.watch(syncControllerProvider);
    final lastSync = ref.watch(lastSyncProvider).value;
    final time = ref.watch(companyTimeProvider);
    final waiting = items.where((item) => item.state != QueueItemState.synced).toList();
    final synced = items.where((item) => item.state == QueueItemState.synced).toList();

    return ScreenScaffold(
      header: AppHeader(
        title: 'Sync centre',
        onBack: () => jobId == null ? context.go(Routes.home) : goBack(context),
        backTooltip: jobId == null ? 'Today' : 'Back',
        trailing: HelpButton(jobId: jobId),
      ),
      body: ScreenBody(
        onRefresh: () async {
          await ref.read(syncControllerProvider.notifier).kick();
        },
        content: [
          Panel(
            key: const Key('sync.storage'),
            dark: true,
            children: [
              SpreadRow(
                children: [
                  const Eyebrow('Device storage', onDark: true),
                  online
                      ? const Pill(label: 'Online', tone: Tone.green, icon: LucideIcons.circleCheck)
                      : const Pill(label: 'Offline', tone: Tone.neutral, icon: LucideIcons.wifiOff),
                ],
              ),
              Semantics(
                header: true,
                child: Text(
                  summary.isEmpty
                      ? 'All items synced'
                      : summary.sending > 0
                          ? '${Formatters.count(summary.sending, 'item')} waiting'
                          : _attention(summary.held),
                  style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: Colors.white),
                ),
              ),
              Text(
                summary.isEmpty
                    ? (lastSync == null ? 'Nothing waiting to upload.' : 'All items synced. Last sync ${time.timeWithZone(lastSync)}.')
                    : 'Your originals are encrypted and saved on this device.',
                style: TextStyle(color: SolaraTokens.of(context).darkMuted),
              ),
            ],
          ),
          ?storageAlert(ref),
          if (summary.held > 0)
            AlertBox(
              key: const Key('sync.refused'),
              tone: Tone.red,
              icon: LucideIcons.circleAlert,
              title: _attention(summary.held),
              message: 'The office has not accepted ${summary.held == 1 ? 'it' : 'them'}. Open '
                  '${summary.held == 1 ? 'the item' : 'each item'} below for the reason and what to do.',
            ),
          for (final id in {for (final item in items) ?item.jobId})
            for (final ready in ref.watch(readyCorrectionsProvider(id)))
              AlertBox(
                key: Key('sync.resubmit.${ready.issueId}'),
                tone: Tone.blue,
                icon: LucideIcons.circleCheck,
                message: '${ready.label} synced. Resubmit the task.',
                action: PrimaryButton(
                  label: 'Resubmit',
                  icon: LucideIcons.send,
                  onPressed: () => context.push(Routes.resubmit(id, ready.issueId)),
                ),
              ),
          if (status.lastReport?.sessionEnded ?? false)
            const AlertBox(
              key: Key('sync.paused'),
              tone: Tone.neutral,
              icon: LucideIcons.lock,
              title: 'Uploads are paused',
              message: 'Your originals are safe. Sign in again, or contact your administrator to recover saved '
                  'evidence.',
            ),
          Panel(
            title: 'Upload queue',
            divided: waiting.isNotEmpty,
            padding: waiting.isEmpty ? const EdgeInsets.all(16) : const EdgeInsets.fromLTRB(16, 16, 16, 4),
            children: [
              if (waiting.isEmpty)
                Text('Nothing waiting to upload.', style: TextStyle(color: SolaraTokens.of(context).muted))
              else
                for (final item in waiting) QueueItemRow(item: item, onTap: () => showQueueItemSheet(context, item)),
            ],
          ),
          if (synced.isNotEmpty)
            Panel(
              title: 'Recently synced',
              trailing: TextButton(
                onPressed: () => setState(() => _showSynced = !_showSynced),
                child: Text(_showSynced ? 'Hide' : 'Show ${synced.length}'),
              ),
              divided: _showSynced,
              children: [
                if (_showSynced)
                  for (final item in synced) QueueItemRow(item: item, onTap: () => showQueueItemSheet(context, item)),
              ],
            ),
          const AlertBox(
            tone: Tone.blue,
            icon: LucideIcons.info,
            title: 'Original time is preserved',
            message: 'Retry restores the original photo and GPS. It does not create another capture.',
          ),
        ],
        bottom: [
          PrimaryButton(
            key: const Key('sync.retry'),
            label: online ? 'Retry uploads' : 'Waiting for connection',
            icon: online ? LucideIcons.refreshCw : LucideIcons.wifiOff,
            loading: status.running,
            onPressed: online && summary.sending > 0 ? _retryAll : null,
          ),
          LinkButton(
            key: const Key('sync.offline'),
            label: 'View offline mode',
            icon: LucideIcons.wifiOff,
            onPressed: () => context.push(Routes.offline),
          ),
        ],
      ),
    );
  }
}

/// One outbox row: kind mark, label, original capture time and state pill.
class QueueItemRow extends ConsumerWidget {
  const QueueItemRow({super.key, required this.item, this.onTap});

  final QueueItem item;
  final VoidCallback? onTap;

  static IconData iconFor(String kind) => switch (kind) {
        QueueKinds.locationConsent => LucideIcons.shieldCheck,
        QueueKinds.deviceUpdate => LucideIcons.smartphone,
        QueueKinds.asset => LucideIcons.camera,
        QueueKinds.captureEvent => LucideIcons.cameraOff,
        QueueKinds.serial => LucideIcons.scanBarcode,
        QueueKinds.checkIn => LucideIcons.mapPin,
        QueueKinds.siteReview => LucideIcons.mapPinned,
        QueueKinds.attempt || QueueKinds.attemptSubmit => LucideIcons.clipboardCheck,
        QueueKinds.notificationRead => LucideIcons.bell,
        QueueKinds.complianceHold || QueueKinds.escalation => LucideIcons.shieldAlert,
        QueueKinds.signatureIssue => LucideIcons.flag,
        QueueKinds.document => LucideIcons.fileUp,
        _ => LucideIcons.fileText,
      };

  /// [blocked]: it waits for an item the server refused, so no retry sends it.
  static ({Tone tone, IconData icon, String label}) stateOf(QueueItem item, {bool blocked = false}) {
    if (blocked) return (tone: Tone.red, icon: LucideIcons.circleAlert, label: 'Blocked');
    final state = LocalSyncState.ofQueueItem(item);
    final percent = state == LocalSyncState.uploading && item.progress > 0 ? ' ${(item.progress * 100).round()}%' : '';
    return (tone: state.tone, icon: lucideIcon(state.icon), label: '${state.label}$percent');
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final time = ref.watch(jobTimeProvider(item.jobId));
    final blocked = ref.watch(blockedItemsProvider).value?.contains(item.id) ?? false;
    final state = stateOf(item, blocked: blocked);
    final captured = item.capturedAt ?? item.createdAt;
    final subtitle = [
      '${item.capturedAt == null ? 'Saved' : 'Captured'} ${time.time(captured)}',
      ?item.jobNumber,
      if (blocked)
        'Waits for an item the office has not received'
      else if (item.state == QueueItemState.failed && item.lastErrorMessage != null)
        item.lastErrorMessage!,
      if (item.state == QueueItemState.held) item.lastErrorMessage ?? 'Refused by the server',
    ].join(' • ');
    return ListItemRow(
      leading: Mark(icon: iconFor(item.kind), tone: state.tone),
      title: item.label,
      subtitle: subtitle,
      trailing: RowPill(label: state.label, tone: state.tone, icon: state.icon),
      semanticLabel: '${item.label}, $subtitle, ${state.label}',
      onTap: onTap,
    );
  }
}

/// Queue item detail (M13 row tap): original time, attempts, state, last
/// error and "Retry now".
Future<void> showQueueItemSheet(BuildContext context, QueueItem item) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => _QueueItemSheet(itemId: item.id, initial: item),
  );
}

class _QueueItemSheet extends ConsumerWidget {
  const _QueueItemSheet({required this.itemId, required this.initial});

  final String itemId;
  final QueueItem initial;

  /// The original is gone or damaged here, so sending it again cannot work.
  static const _lostOriginal = {'ORIGINAL_MISSING', 'ORIGINAL_DAMAGED'};

  /// Where the unit can be recorded again, while its task still allows that.
  static String? _captureAgain(JobView? view, QueueItem item) {
    final task = item.taskId == null ? null : view?.task(item.taskId!);
    if (view == null || task == null) return null;
    if (item.kind == QueueKinds.checkIn) {
      return !view.isCheckedIn && canCheckIn(view) ? Routes.checkIn(view.job.jobId) : null;
    }
    final slotId = view.local.captures.where((c) => c.id == item.id).firstOrNull?.row.slotId ??
        view.local.serials.where((s) => s.id == item.id).firstOrNull?.row.slotId;
    final slot = slotId == null ? null : task.slot(slotId);
    return slot == null || slot.status.isCovered ? null : captureRoute(view, task, slot: slot);
  }

  /// Frozen at the capture; a missing fix is stated.
  static List<Widget> _position(double? distanceM, double? accuracyM, {required bool hasFix}) => [
        KeyValueRow(label: 'Distance', value: siteDistanceText(distanceM, hasFix: hasFix)),
        if (hasFix)
          KeyValueRow(label: 'GPS accuracy', value: accuracyM == null ? 'Not known' : FieldFormatters.accuracy(accuracyM)),
      ];

  /// Screen that shows the item with its own way forward.
  static ({String label, IconData icon, String location})? _ownScreen(JobView? view, QueueItem item) {
    final jobId = item.jobId;
    if (jobId == null) return null;
    final task = item.taskId == null ? null : view?.task(item.taskId!);
    return switch (item.kind) {
      QueueKinds.complianceHold || QueueKinds.escalation || QueueKinds.signatureIssue => (
          label: 'Open request',
          icon: LucideIcons.shieldAlert,
          location: Routes.evidenceOnHold(jobId, item.id),
        ),
      QueueKinds.document when item.state == QueueItemState.held && item.taskId != null => (
          label: 'Open document',
          icon: LucideIcons.fileUp,
          location: Routes.uploadDocument(jobId, item.taskId!),
        ),
      QueueKinds.document => (
          label: 'View receipt',
          icon: LucideIcons.fileText,
          location: Routes.submissionReceipt(jobId, item.id),
        ),
      QueueKinds.asset || QueueKinds.serial || QueueKinds.attempt || QueueKinds.attemptSubmit
          when view != null && (task?.task.openIssue?.isCorrection ?? false) =>
        switch (issueLocation(view, task!)) {
          final location? => (label: 'Open correction request', icon: LucideIcons.circleAlert, location: location),
          null => null,
        },
      _ => null,
    };
  }

  /// M30 for an original this device can no longer send.
  static String? _reportLost(JobView? view, QueueItem item) {
    final reason = switch (item.lastErrorCode) {
      'ORIGINAL_MISSING' => HoldReason.originalUnavailable,
      'ORIGINAL_DAMAGED' => HoldReason.originalDamaged,
      _ => null,
    };
    if (reason == null || view == null || item.taskId == null || !view.job.permissions.canRaiseIssue) return null;
    final issue = view.task(item.taskId!)?.task.openIssue;
    if (issue != null) return null;
    return Routes.complianceReview(
      view.job.jobId,
      taskId: item.taskId,
      slotId: view.local.captures.where((c) => c.id == item.id).firstOrNull?.row.slotId,
      reason: reason.wire,
    );
  }

  static void _leaveTo(BuildContext context, String location) {
    final router = GoRouter.of(context);
    Navigator.of(context).pop();
    router.push(location).ignore();
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = ref.watch(queueItemsProvider).value;
    final item = items?.where((candidate) => candidate.id == itemId).firstOrNull ?? initial;
    final online = ref.watch(onlineProvider).value ?? true;
    final running = ref.watch(syncControllerProvider).running;
    final time = ref.watch(jobTimeProvider(item.jobId));
    final blocked = ref.watch(blockedItemsProvider).value?.contains(item.id) ?? false;
    final state = QueueItemRow.stateOf(item, blocked: blocked);
    final capture = item.kind == QueueKinds.asset ? ref.watch(captureProvider(item.id)).value : null;
    final arrival = item.kind == QueueKinds.checkIn && item.jobId != null
        ? ref.watch(localEvidenceProvider(item.jobId!)).value?.checkIns.where((c) => c.row.id == item.id).firstOrNull
        : null;
    final jobId = item.jobId;
    final local = LocalSyncState.ofQueueItem(item);
    final refused = item.state == QueueItemState.held;
    final view = jobId == null ? null : ref.watch(jobViewProvider(jobId)).value;
    final own = _ownScreen(view, item);
    final lost = refused ? _reportLost(view, item) : null;
    final again = refused ? _captureAgain(view, item) : null;
    final canResend = local == LocalSyncState.refused && !_lostOriginal.contains(item.lastErrorCode);
    final canRetry = !blocked && (item.state == QueueItemState.failed || item.state == QueueItemState.queued);
    return SheetBody(
      title: item.label,
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: Pill(label: state.label, tone: state.tone, icon: state.icon),
        ),
        if (capture != null && capture.hasOriginal)
          OriginalPhoto(captureId: capture.id, semanticLabel: item.label, height: 160),
        Panel(
          divided: true,
          children: [
            KeyValueRow(
              label: item.capturedAt == null ? 'Saved' : 'Captured',
              value: time.dateTime(item.capturedAt ?? item.createdAt),
            ),
            if (capture != null) ..._position(capture.distanceM, capture.accuracyM, hasFix: capture.lat != null),
            if (arrival != null) ..._position(arrival.row.distanceM, arrival.row.accuracyM, hasFix: arrivalHasFix(arrival.row)),
            if (item.jobNumber != null) KeyValueRow(label: 'Job', value: item.jobNumber!),
            KeyValueRow(label: 'Attempts', value: '${item.attempts}'),
            if (item.nextAttemptAt != null && item.state == QueueItemState.failed)
              KeyValueRow(label: 'Next retry', value: time.timeWithZone(item.nextAttemptAt!)),
            if (item.syncedAt != null) KeyValueRow(label: 'Synced', value: time.dateTime(item.syncedAt!)),
            if (item.lastErrorMessage != null && item.state != QueueItemState.synced)
              KeyValueRow(label: 'Last error', value: item.lastErrorMessage!),
          ],
        ),
        if (blocked)
          const AlertBox(
            key: Key('sync.itemBlocked'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'Waiting for another item',
            message: 'This is sent after an item the server refused. Open that item in the upload queue to see the '
                'reason and what to do.',
          )
        else if (local == LocalSyncState.refused)
          AlertBox(
            key: const Key('sync.itemRefused'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'The office has not received this item',
            message: _lostOriginal.contains(item.lastErrorCode)
                ? 'It cannot be sent from this device any more. Contact your office.'
                : 'The server refused it. It stays saved on this device. If sending it again does not help, contact '
                    'your office.',
          )
        else if (refused)
          const AlertBox(
            key: Key('sync.itemDuplicate'),
            tone: Tone.red,
            icon: LucideIcons.circleAlert,
            title: 'This serial is already recorded',
            message: 'It does not count for this unit. Check the label, or contact your office.',
          )
        else if (local == LocalSyncState.held)
          const AlertBox(
            key: Key('sync.itemHeld'),
            tone: Tone.yellow,
            icon: LucideIcons.shieldAlert,
            title: 'Held for review',
            message: 'The office has this item and will review it.',
          ),
        if (canResend)
          PrimaryButton(
            key: const Key('sync.resend'),
            label: online ? 'Send again' : 'Waiting for connection',
            icon: LucideIcons.refreshCw,
            loading: running,
            onPressed: online ? () => unawaited(ref.read(syncControllerProvider.notifier).resendHeld(item.id)) : null,
          ),
        if (lost != null)
          PrimaryButton(
            key: const Key('sync.reportLost'),
            label: 'Request compliance review',
            icon: LucideIcons.shieldAlert,
            onPressed: () => _leaveTo(context, lost),
          ),
        if (own != null)
          SecondaryButton(
            key: const Key('sync.openOwn'),
            label: own.label,
            icon: own.icon,
            onPressed: () => _leaveTo(context, own.location),
          ),
        if (again != null && own == null)
          SecondaryButton(
            key: const Key('sync.captureAgain'),
            label: item.kind == QueueKinds.checkIn ? 'Check in again' : 'Capture again',
            icon: item.kind == QueueKinds.checkIn ? LucideIcons.mapPin : LucideIcons.camera,
            onPressed: () => _leaveTo(context, again),
          ),
        if (local == LocalSyncState.refused && jobId != null)
          SetAsideButton(jobId: jobId, itemId: item.id, onDone: () => Navigator.of(context).pop()),
        if (refused && jobId != null && (view == null || !isLockedRecord(view.job)))
          LinkButton(
            key: const Key('sync.contacts'),
            label: 'Job contacts',
            icon: LucideIcons.phone,
            onPressed: () => _leaveTo(context, Routes.contacts(jobId)),
          ),
        if (canRetry)
          PrimaryButton(
            key: const Key('sync.retryItem'),
            label: online ? 'Retry now' : 'Waiting for connection',
            icon: LucideIcons.refreshCw,
            loading: running,
            onPressed: online ? () => unawaited(ref.read(syncControllerProvider.notifier).retryItem(item.id)) : null,
          ),
      ],
    );
  }
}
