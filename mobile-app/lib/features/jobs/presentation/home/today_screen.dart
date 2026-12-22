import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/routing/routes.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../auth/application/auth_controller.dart';
import '../../../auth/domain/auth_models.dart';
import '../../../../core/sync/sync_controller.dart';
import '../../application/jobs_providers.dart';
import '../sync/sync_status_row.dart';
import 'priority_card.dart';
import '../../../../core/field/feed_repository.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/field_api.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/field/models/field_profile.dart';
import '../../../../core/time/server_clock.dart';

/// M03 — My day (tab Today).
///
/// Shows the stored copy of `GET /field/home`, then the server's.
class TodayScreen extends ConsumerWidget {
  const TodayScreen({super.key});

  Future<void> _refresh(WidgetRef ref) async {
    final priority = ref.read(homeFeedProvider).value?.data?.priority;
    ref.invalidate(homeFeedProvider);
    unawaited(ref.read(syncControllerProvider.notifier).kick());
    if (priority != null) {
      // Keeps the main job of the day ready for a site without signal.
      ref.read(jobPackageRepositoryProvider).refresh(priority.jobId, trigger: PackageTrigger.jobOpened).ignore();
    }
    await ref.read(authControllerProvider.notifier).refreshProfile().catchError((Object _) {});
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    if (auth is! AuthSignedIn) return const SizedBox.shrink();
    final me = auth.me;
    final online = ref.watch(isOnlineProvider) && !auth.offline;
    final feed = ref.watch(homeFeedProvider).value ?? const Feed<FieldHome>(refreshing: true);
    final data = feed.data;
    final error = feed.error;
    final now = ref.watch(companyTimeProvider).local(ref.watch(clockProvider)());
    final unread = data?.unreadNotifications ?? 0;
    // A server without the job module answers 404: nothing is assigned here yet.
    final unavailable = data == null && error?.statusCode == 404;

    final summaryParts = <String>[
      if (data != null) ..._countsSummary(data),
      if (unavailable) 'No jobs assigned yet',
      if (!online || feed.isOffline) 'Offline',
    ];

    final Widget lift;
    if (data?.priority != null) {
      lift = PriorityCard(job: data!.priority!);
    } else if (data != null) {
      lift = const NoJobsToday();
    } else if (unavailable) {
      lift = const EmptyPanel(
        key: Key('today.noJobsYet'),
        title: 'No jobs assigned yet',
        message: 'New assignments appear here.',
        icon: LucideIcons.briefcaseBusiness,
      );
    } else if (error != null) {
      lift = FeedProblem(
        error: error,
        failureTitle: "Couldn't load your day.",
        onRetry: () => ref.invalidate(homeFeedProvider),
      );
    } else {
      lift = const SkeletonPanel(lines: 4, semanticLabel: 'Loading your day');
    }

    final profile = ref.watch(fieldProfileProvider).value?.data;
    final expired = profile == null || !profile.hasExpiredCredential
        ? null
        : profile.credentials.where((c) => c.status == CredentialStatus.expired && c.validTo != null).firstOrNull;

    final upNext = data?.upNext ?? const <UpNextVisit>[];
    final company = me.company;

    return AnnotatedRegion(
      value: AppTheme.darkHeaderOverlay,
      child: Scaffold(
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _DarkTopBar(me: me, unread: unread),
            Expanded(
              child: RefreshIndicator(
                onRefresh: () => _refresh(ref),
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.only(bottom: 19),
                  children: [
                    DarkHero(
                      eyebrow: Formatters.dayEyebrow(now, timezone: company?.timezone),
                      title: '${Formatters.greeting(now)}, ${me.user.firstName}',
                      summary: summaryParts.isEmpty ? null : summaryParts.join(' • '),
                      lift: expired == null
                          ? lift
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              spacing: 12,
                              children: [
                                AlertBox(
                                  key: const Key('today.credentialExpired'),
                                  tone: Tone.red,
                                  icon: LucideIcons.circleAlert,
                                  message: '${expired.typeLabel} expired on ${Formatters.date(expired.validTo!)}. '
                                      "Work that needs it can't be assigned to you.",
                                  onTap: () => context.go(Routes.profile),
                                ),
                                lift,
                              ],
                            ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(18, 15, 18, 0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (data != null && error != null && feed.fetchedAt != null) ...[
                            OfflineNotice(
                              key: const Key('today.stale'),
                              updatedLabel: ref.watch(companyTimeProvider).timeWithZone(feed.fetchedAt!),
                              error: error,
                            ),
                            const SizedBox(height: 15),
                          ],
                          if (company != null && company.restricted) ...[
                            AlertBox(
                              key: const Key('today.restricted'),
                              tone: Tone.yellow,
                              icon: LucideIcons.triangleAlert,
                              message: '${company.tradingName} access is restricted. Saved evidence can still upload.',
                            ),
                            const SizedBox(height: 15),
                          ],
                          if (data != null) ...[
                            SectionHeader(
                              title: 'Up next',
                              trailing: LinkButton(label: 'All jobs', onPressed: () => context.go(Routes.jobs)),
                            ),
                            const SizedBox(height: 8),
                            Panel(
                              divided: true,
                              padding: upNext.isEmpty
                                  ? const EdgeInsets.all(16)
                                  : const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                              children: [
                                if (upNext.isEmpty) const Text('No more visits scheduled.', key: Key('today.upNextEmpty')),
                                for (final visit in upNext.take(3))
                                  ListItemRow(
                                    leading: const Mark(icon: LucideIcons.calendarClock, tone: Tone.blue),
                                    title: [visit.street, visit.suburb].nonNulls.join(' • ').ifEmpty(visit.jobNumber),
                                    subtitle: [visit.startLocal, visit.visitLabel].nonNulls.join(' / '),
                                    onTap: () => context.push(Routes.job(visit.jobId)),
                                  ),
                              ],
                            ),
                            const SizedBox(height: 15),
                          ],
                          SyncStatusRow(onTap: () => context.go(Routes.sync)),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  static List<String> _countsSummary(FieldHome data) {
    if (data.jobsToday == 0 && data.openCorrections == 0) return ['No jobs today'];
    return [
      '${Formatters.count(data.jobsToday, 'job')} today',
      if (data.openCorrections > 0) Formatters.count(data.openCorrections, 'correction'),
    ];
  }
}

extension on String {
  String ifEmpty(String fallback) => isEmpty ? fallback : this;
}

class _DarkTopBar extends StatelessWidget {
  const _DarkTopBar({required this.me, required this.unread});

  final Me me;
  final int unread;

  @override
  Widget build(BuildContext context) {
    final tokens = SolaraTokens.of(context);
    return ColoredBox(
      color: tokens.nav,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 10, 8),
          child: Row(
            children: [
              const BrandLockup(onDark: true),
              const Spacer(),
              IconButton(
                key: const Key('today.alerts'),
                tooltip: unread > 0 ? 'Alerts, ${Formatters.count(unread, 'unread alert')}' : 'Alerts',
                onPressed: () => context.go(Routes.alerts),
                icon: Icon(unread > 0 ? LucideIcons.bellDot : LucideIcons.bell, color: Colors.white, size: 21),
              ),
              const SizedBox(width: 2),
              Semantics(
                button: true,
                label: 'My profile',
                child: InkResponse(
                  key: const Key('today.profile'),
                  onTap: () => context.go(Routes.profile),
                  radius: 24,
                  child: SizedBox.square(
                    dimension: 48,
                    child: Center(child: ExcludeSemantics(child: UserAvatar(initials: me.user.initials))),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
