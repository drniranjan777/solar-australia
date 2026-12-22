import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/feed_repository.dart';
import '../../../../core/field/field_providers.dart';
import '../../../../core/field/models/field_feeds.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/widgets/widgets.dart';
import '../../application/jobs_providers.dart';
import '../../domain/job_lists.dart';
import '../shared/status_pill.dart';
import 'job_search_field.dart';
import 'jobs_screen.dart';
import 'more_jobs.dart';

/// M22 — Assigned jobs: today's jobs and the search.
class TodayJobs extends ConsumerStatefulWidget {
  const TodayJobs({super.key, required this.feed, required this.tabs});

  final Feed<JobListPage> feed;
  final Widget tabs;

  @override
  ConsumerState<TodayJobs> createState() => _TodayJobsState();
}

class _TodayJobsState extends ConsumerState<TodayJobs> with MoreJobs {
  static const Duration _debounce = Duration(milliseconds: 300);

  final TextEditingController _search = TextEditingController();
  Timer? _timer;
  String _query = '';

  /// Server matches for [_query], beyond the jobs already listed.
  List<JobListItem> _found = const [];

  @override
  JobScope get moreScope => JobScope.today;

  @override
  void dispose() {
    _timer?.cancel();
    _search.dispose();
    super.dispose();
  }

  /// The saved list is filtered at once; the server adds matches when online.
  void _onSearch(String text) {
    _timer?.cancel();
    final query = text.trim();
    setState(() {
      _query = query;
      _found = const [];
    });
    if (query.isEmpty || !ref.read(isOnlineProvider)) return;
    _timer = Timer(_debounce, () async {
      try {
        final page = await ref.read(feedRepositoryProvider).jobsPage(JobScope.today, query: query);
        if (mounted && query == _query) setState(() => _found = page.items);
      } on ApiError {
        // The local matches stay; a failed search is not worth an error box.
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final feed = widget.feed;
    final all = withMore(feed);
    final placeholder = listPlaceholder(ref, feed, JobScope.today);
    final searching = _query.isNotEmpty;
    final jobs = correctionsFirst(
      searching ? uniqueJobs([...all.where((j) => jobMatches(j, _query)), ..._found]) : all,
    );
    final saved = ref.watch(savedPackagesProvider).value;
    return ScreenBody(
      onRefresh: () async {
        ref.invalidate(jobsFeedProvider(JobScope.today));
        await ref.read(jobsFeedProvider(JobScope.today).future);
      },
      content: [
        JobSearchField(controller: _search, onChanged: _onSearch),
        widget.tabs,
        ?savedListNotice(ref, feed),
        if (placeholder != null)
          placeholder
        else if (jobs.isEmpty && searching)
          EmptyPanel(
            key: const Key('jobs.noMatch'),
            title: "No jobs match '$_query'.",
            message: 'Check the job number or street.',
            icon: LucideIcons.searchX,
          )
        else if (jobs.isEmpty)
          const EmptyPanel(
            title: 'No jobs today',
            message: 'Check Upcoming for your next visits.',
            icon: LucideIcons.calendarClock,
          )
        else
          for (final job in jobs)
            TodayJobCard(
              key: Key('job.${job.jobNumber}'),
              job: job,
              isSaved: saved == null || saved.containsKey(job.jobId),
            ),
        if (!searching) ?moreButton(),
      ],
    );
  }
}

class TodayJobCard extends ConsumerWidget {
  const TodayJobCard({super.key, required this.job, required this.isSaved});

  final JobListItem job;
  final bool isSaved;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tokens = SolaraTokens.of(context);
    final time = ref.watch(companyTimeProvider);
    final start = job.visit?.startsAt;
    final progress = job.progress;
    final started = progress.complete > 0 || job.status != 'assigned';
    final description = [job.visit?.label ?? job.jobTypeLabel, job.customerName].nonNulls.join(' • ');
    const strong = TextStyle(fontWeight: FontWeight.w700);
    void open() => context.push(Routes.job(job.jobId));
    return Panel(
      padding: EdgeInsets.zero,
      children: [
        InkWell(
          onTap: open,
          borderRadius: BorderRadius.circular(16),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 8,
              children: [
                SpreadRow(children: [
                  Eyebrow([job.jobNumber, if (start != null) time.time(start)].join(' • ')),
                  JobStatusPill(job.fieldStatus),
                ]),
                Text(
                  job.address.line ?? job.name ?? job.jobNumber,
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                ),
                if (description.isNotEmpty)
                  Text(description, style: TextStyle(fontSize: 13, color: tokens.muted)),
                if (!isSaved)
                  Row(
                    children: [
                      Icon(LucideIcons.cloudOff, size: 14, color: tokens.muted),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text('Not available offline', style: TextStyle(fontSize: 12, color: tokens.muted)),
                      ),
                    ],
                  ),
                if (started && progress.applicable > 0) ...[
                  SpreadRow(children: [
                    const Text('Field evidence', style: strong),
                    Text('${progress.complete} of ${progress.applicable}', style: strong),
                  ]),
                  ProgressBar(
                    value: progress.complete / progress.applicable,
                    semanticLabel: '${progress.complete} of ${progress.applicable} evidence items complete',
                  ),
                ],
                WaitingToUpload(jobId: job.jobId),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
          child: started
              ? PrimaryButton(label: 'Open job', icon: LucideIcons.arrowRight, onPressed: open)
              : LinkButton(
                  label: 'View schedule',
                  icon: LucideIcons.calendarDays,
                  onPressed: () => context.go(Routes.jobsTab(JobScope.upcoming.name)),
                ),
        ),
      ],
    );
  }
}
