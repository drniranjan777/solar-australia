import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/field/user_scope.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/notifications/notification_repository.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';
import '../../domain/alerts.dart';
import '../shared/help_button.dart';
import 'alert_row.dart';

/// M23 — Alerts (tab Alerts): stored server notifications merged with local
/// upload alerts. Reading an alert works offline and syncs later.
class AlertsScreen extends ConsumerStatefulWidget {
  const AlertsScreen({super.key});

  @override
  ConsumerState<AlertsScreen> createState() => _AlertsScreenState();
}

class _AlertsScreenState extends ConsumerState<AlertsScreen> {
  ApiError? _error;
  DateTime? _updatedAt;
  bool _loading = true;
  bool _loadingOlder = false;
  bool _hasOlder = true;
  AlertFilter _filter = AlertFilter.all;

  @override
  void initState() {
    super.initState();
    unawaited(Future.microtask(_refresh));
  }

  Future<void> _refresh() async {
    // Nothing is read before the session is restored; that is not an empty list.
    if (!mounted || ref.read(userScopeProvider) == null) return;
    final error = await ref.read(syncControllerProvider.notifier).refreshNotifications();
    if (!mounted) return;
    final updatedAt = error == null ? null : await ref.read(notificationRepositoryProvider).lastFetchedAt();
    if (!mounted) return;
    setState(() {
      _error = error;
      _updatedAt = updatedAt;
      _loading = false;
    });
  }

  Future<void> _loadOlder() async {
    setState(() => _loadingOlder = true);
    ApiError? problem;
    var more = true;
    try {
      more = await ref.read(notificationRepositoryProvider).loadOlder();
    } on ApiError catch (error) {
      problem = error;
    }
    if (!mounted) return;
    setState(() {
      _loadingOlder = false;
      _hasOlder = more;
    });
    if (problem != null) showAppSnackBar(context, problem.userMessage);
  }

  Future<void> _open(FieldNotification item) async {
    final jobId = item.jobId;
    final saved = jobId == null ? null : await ref.read(jobPackageRepositoryProvider).load(jobId);
    if (!mounted) return;
    final target = alertTarget(item, package: saved?.package);
    await ref.read(notificationRepositoryProvider).markRead(item);
    if (target == null || !mounted) return;
    target.isTab ? context.go(target.location) : unawaited(context.push(target.location));
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(userScopeProvider, (previous, next) {
      if (previous == null && next != null) unawaited(Future.microtask(_refresh));
    });
    final all = ref.watch(notificationsProvider).value;
    final items = [...?all?.where(_filter.accepts)];
    final error = _error;
    final updatedAt = _updatedAt;
    final uploads = _filter == AlertFilter.signatures ? const <Widget>[] : _uploadAlerts();
    final hasUnread = all?.any((i) => !i.isRead) ?? false;

    return ScreenScaffold(
      header: AppHeader(
        title: 'Alerts',
        onBack: () => context.go(Routes.home),
        backTooltip: 'Today',
        trailing: const HelpButton(),
      ),
      body: ScreenBody(
        onRefresh: _refresh,
        content: [
          AppTabs(
            labels: [for (final f in AlertFilter.values) f.label],
            selected: _filter.index,
            onSelected: (i) => setState(() => _filter = AlertFilter.values[i]),
          ),
          if (error != null && updatedAt != null && items.isNotEmpty)
            OfflineNotice(updatedLabel: ref.watch(companyTimeProvider).timeWithZone(updatedAt), error: error),
          ...uploads,
          if (items.isEmpty && (_loading || all == null))
            const SkeletonPanel(semanticLabel: 'Loading alerts')
          else if (items.isEmpty && error != null)
            FeedProblem(error: error, failureTitle: "Couldn't load alerts.", onRetry: _refresh)
          else if (items.isEmpty && uploads.isEmpty)
            const EmptyPanel(
              key: Key('alerts.empty'),
              title: "You're all caught up",
              message: 'Updates about your assignments appear here.',
              icon: LucideIcons.bell,
            ),
          ..._grouped(items),
          if (_hasOlder && (all?.length ?? 0) >= NotificationRepository.pageSize)
            SecondaryButton(
              key: const Key('alerts.older'),
              label: 'Show older alerts',
              icon: LucideIcons.history,
              loading: _loadingOlder,
              onPressed: _loadOlder,
            ),
          if (hasUnread)
            LinkButton(
              key: const Key('alerts.readAll'),
              label: 'Mark all as read',
              icon: LucideIcons.checkCheck,
              onPressed: () => ref.read(notificationRepositoryProvider).markAllRead(),
            ),
        ],
      ),
    );
  }

  /// Upload problems of this device. They are not stored on the server.
  List<Widget> _uploadAlerts() {
    final summary = ref.watch(queueSummaryProvider);
    final paused = ref.watch(isOnlineProvider) ? 0 : summary.queued + summary.uploading;
    void openSync() => context.go(Routes.sync);
    return [
      if (summary.failed > 0)
        AlertBox(
          key: const Key('alerts.uploads'),
          tone: Tone.red,
          icon: LucideIcons.cloudOff,
          title: 'Upload failed',
          message: '${Formatters.count(summary.failed, 'item')} need${summary.failed == 1 ? 's' : ''} retry',
          onTap: openSync,
        ),
      if (paused > 0)
        AlertBox(
          key: const Key('alerts.paused'),
          tone: Tone.yellow,
          icon: LucideIcons.cloudOff,
          title: 'Upload paused',
          message: '${Formatters.count(paused, 'item')} saved on this device',
          onTap: openSync,
        ),
    ];
  }

  List<Widget> _grouped(List<FieldNotification> items) {
    final time = ref.watch(companyTimeProvider);
    final now = ref.watch(clockProvider)();
    String groupOf(FieldNotification item) {
      if (time.isSameDay(item.createdAt, now)) return 'Today';
      if (time.day(item.createdAt) == time.day(now).subtract(const Duration(days: 1))) return 'Yesterday';
      return time.dayMonth(item.createdAt);
    }

    final groups = <String, List<FieldNotification>>{};
    for (final item in items) {
      groups.putIfAbsent(groupOf(item), () => []).add(item);
    }
    return [
      for (final MapEntry(key: label, value: rows) in groups.entries)
        Panel(
          title: label,
          divided: true,
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
          children: [
            for (final item in rows)
              AlertRow(
                key: Key('alert.${item.id}'),
                item: item,
                time: time.time(item.createdAt),
                onTap: item.isRead && alertTarget(item) == null ? null : () => _open(item),
              ),
          ],
        ),
    ];
  }
}
