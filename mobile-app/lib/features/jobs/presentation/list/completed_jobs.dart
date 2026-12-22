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

/// M43 — Completed visits by week, read only and without customer names.
class CompletedJobs extends ConsumerStatefulWidget {
  const CompletedJobs({super.key, required this.feed, required this.tabs});

  final Feed<JobListPage> feed;
  final Widget tabs;

  @override
  ConsumerState<CompletedJobs> createState() => _CompletedJobsState();
}

class _CompletedJobsState extends ConsumerState<CompletedJobs> with MoreJobs {
  @override
  JobScope get moreScope => JobScope.completed;

  @override
  Widget build(BuildContext context) {
    final jobs = withMore(widget.feed);
    final placeholder = listPlaceholder(ref, widget.feed, JobScope.completed);
    final time = ref.watch(companyTimeProvider);
    final saved = ref.watch(savedPackagesProvider).value ?? const <String, SavedPackageInfo>{};
    final online = ref.watch(isOnlineProvider);

    void open(JobListItem job) {
      if (!online && !saved.containsKey(job.jobId)) {
        showAppSnackBar(context, 'Connect to view completed jobs.');
      } else {
        context.push(Routes.job(job.jobId));
      }
    }

    return ScreenBody(
      onRefresh: () async {
        ref.invalidate(jobsFeedProvider(JobScope.completed));
        await ref.read(jobsFeedProvider(JobScope.completed).future);
      },
      content: [
        widget.tabs,
        ?savedListNotice(ref, widget.feed),
        if (placeholder != null)
          placeholder
        else if (jobs.isEmpty)
          const EmptyPanel(
            title: 'No completed visits yet',
            message: 'Jobs you hand in to the office appear here.',
            icon: LucideIcons.circleCheck,
          )
        else ...[
          for (final group in groupByWeek(jobs, time, today: widget.feed.data!.today))
            Panel(
              title: group.label,
              divided: true,
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
              children: [
                for (final job in group.jobs)
                  ListItemRow(
                    key: Key('job.${job.jobNumber}'),
                    leading: Mark(icon: lucideIcon(job.fieldStatus.icon), tone: job.fieldStatus.tone),
                    title: [job.jobNumber, job.address.suburb].nonNulls.join(' • '),
                    subtitle: [
                      if (completedDay(job, time) case final day?) dayLabel(day),
                      job.jobTypeLabel,
                    ].join(' • '),
                    trailing: RowPill(
                      label: job.fieldStatus.label,
                      tone: job.fieldStatus.tone,
                      icon: lucideIcon(job.fieldStatus.icon),
                    ),
                    onTap: () => open(job),
                  ),
              ],
            ),
          ?moreButton(),
          const AlertBox(
            tone: Tone.blue,
            icon: LucideIcons.info,
            title: 'Locked records',
            message: 'Contact the office to request an amendment to a completed job.',
          ),
        ],
      ],
    );
  }
}
