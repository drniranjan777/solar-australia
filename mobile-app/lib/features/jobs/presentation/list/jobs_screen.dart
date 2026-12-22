import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';
import '../shared/help_button.dart';
import 'completed_jobs.dart';
import 'today_jobs.dart';
import 'upcoming_jobs.dart';

/// Tab Jobs: M22 Assigned jobs, M42 Upcoming visits and M43 Completed visits.
/// The tab is part of the location, so alerts and links can open each one.
class JobsScreen extends ConsumerWidget {
  const JobsScreen({super.key, this.scope = JobScope.today});

  final JobScope scope;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(jobsFeedProvider(scope)).value ?? const Feed<JobListPage>(refreshing: true);
    final tabs = JobTabs(scope: scope);
    void openToday() => context.go(Routes.jobs);
    return ScreenScaffold(
      header: AppHeader(
        title: switch (scope) {
          JobScope.today => 'Assigned jobs',
          JobScope.upcoming => 'Upcoming visits',
          JobScope.completed => 'Completed visits',
        },
        onBack: scope == JobScope.today ? () => context.go(Routes.home) : openToday,
        backTooltip: 'Today',
        trailing: const HelpButton(),
      ),
      body: switch (scope) {
        JobScope.today => TodayJobs(feed: feed, tabs: tabs),
        JobScope.upcoming => UpcomingJobs(feed: feed, tabs: tabs),
        JobScope.completed => CompletedJobs(feed: feed, tabs: tabs),
      },
    );
  }
}

/// `Today 2`, `Upcoming`, `Completed`.
class JobTabs extends ConsumerWidget {
  const JobTabs({super.key, required this.scope});

  final JobScope scope;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final today = ref.watch(jobsFeedProvider(JobScope.today)).value?.data?.items.length ?? 0;
    return AppTabs(
      labels: [today == 0 ? 'Today' : 'Today $today', 'Upcoming', 'Completed'],
      selected: scope.index,
      onSelected: (i) => context.go(i == 0 ? Routes.jobs : Routes.jobsTab(JobScope.values[i].name)),
    );
  }
}

/// Offline or failed refresh, stated above a saved list.
Widget? savedListNotice(WidgetRef ref, Feed<JobListPage> feed) {
  final at = feed.fetchedAt;
  if (feed.data == null || feed.error == null || at == null) return null;
  return OfflineNotice(updatedLabel: ref.watch(companyTimeProvider).timeWithZone(at), error: feed.error);
}

/// Loading or failed first load of a list; null once there is content.
Widget? listPlaceholder(WidgetRef ref, Feed<JobListPage> feed, JobScope scope) {
  if (feed.data != null) return null;
  final error = feed.error;
  if (error == null) return const SkeletonPanel(lines: 4, semanticLabel: 'Loading your jobs');
  return FeedProblem(
    error: error,
    failureTitle: "Couldn't load your jobs.",
    onRetry: () => ref.invalidate(jobsFeedProvider(scope)),
  );
}
