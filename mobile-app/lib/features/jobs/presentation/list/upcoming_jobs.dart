import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/job_package_store.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';
import '../../domain/job_lists.dart';
import '../shared/status_pill.dart';
import 'jobs_screen.dart';
import 'more_jobs.dart';
import 'prepare_offline_sheet.dart';

/// M42 — Upcoming visits by day, with the download for offline use.
class UpcomingJobs extends ConsumerStatefulWidget {
  const UpcomingJobs({super.key, required this.feed, required this.tabs});

  final Feed<JobListPage> feed;
  final Widget tabs;

  @override
  ConsumerState<UpcomingJobs> createState() => _UpcomingJobsState();
}

class _UpcomingJobsState extends ConsumerState<UpcomingJobs> with MoreJobs {
  @override
  JobScope get moreScope => JobScope.upcoming;

  @override
  Widget build(BuildContext context) {
    final jobs = withMore(widget.feed);
    final placeholder = listPlaceholder(ref, widget.feed, JobScope.upcoming);
    final time = ref.watch(companyTimeProvider);
    final saved = ref.watch(savedPackagesProvider).value ?? const <String, SavedPackageInfo>{};
    final online = ref.watch(isOnlineProvider);
    final limit = ref.watch(fieldProfileProvider).value?.data?.settings.prepareOfflineMaxJobs;
    bool isCurrent(JobListItem job) {
      final copy = saved[job.jobId];
      return copy != null && !copy.isStale && copy.packageVersion >= job.packageVersion;
    }

    void prepare() {
      final chosen = nextToPrepare(jobs, isSaved: isCurrent, limit: limit);
      final left = jobs.where((j) => !chosen.contains(j) && !isCurrent(j)).length;
      unawaited(showPrepareOfflineSheet(context, chosen, left: left));
    }

    String subtitle(JobListItem job) => [
          if (job.visit != null) time.time(job.visit!.startsAt),
          job.visit?.label ?? job.jobTypeLabel,
          if (isCurrent(job)) 'Saved offline',
        ].join(' • ');

    return ScreenBody(
      onRefresh: () async {
        ref.invalidate(jobsFeedProvider(JobScope.upcoming));
        await ref.read(jobsFeedProvider(JobScope.upcoming).future);
      },
      content: [
        widget.tabs,
        ?savedListNotice(ref, widget.feed),
        if (placeholder != null)
          placeholder
        else if (jobs.isEmpty)
          const EmptyPanel(
            title: 'No upcoming visits',
            message: 'New assignments appear here.',
            icon: LucideIcons.calendarDays,
          )
        else
          for (final group in groupByDay(jobs, time))
            Panel(
              title: group.label,
              divided: true,
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
              children: [
                for (final job in group.jobs)
                  ListItemRow(
                    key: Key('job.${job.jobNumber}'),
                    leading: const Mark(icon: LucideIcons.house, tone: Tone.blue),
                    title: [job.jobNumber, job.address.suburb].nonNulls.join(' • '),
                    subtitle: subtitle(job),
                    trailing: job.visit == null
                        ? RowPill(
                            label: job.fieldStatus.label,
                            tone: job.fieldStatus.tone,
                            icon: lucideIcon(job.fieldStatus.icon),
                          )
                        : const RowPill(label: 'Booked', tone: Tone.blue, icon: LucideIcons.circleDot),
                    onTap: () => context.push(Routes.job(job.jobId)),
                  ),
              ],
            ),
        ?moreButton(),
      ],
      bottom: [
        if (jobs.isNotEmpty)
          PrimaryButton(
            key: const Key('jobs.prepare'),
            label: online ? 'Prepare offline jobs' : 'Connect to download jobs',
            icon: online ? LucideIcons.download : LucideIcons.wifiOff,
            onPressed: online ? prepare : null,
          ),
      ],
    );
  }
}
