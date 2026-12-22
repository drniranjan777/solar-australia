import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../field/feed_repository.dart';
import '../field/field_providers.dart';
import '../providers.dart';
import '../time/server_clock.dart';
import 'issue_models.dart';
import 'issue_repository.dart';
import 'report_service.dart';

final issueRepositoryProvider = Provider<IssueRepository>(
  (ref) => IssueRepository(
    client: ref.watch(apiClientProvider),
    feeds: ref.watch(feedRepositoryProvider),
    actions: ref.watch(pendingActionStoreProvider),
    work: ref.watch(localWorkStoreProvider),
    scope: requireUserScope(ref),
  ),
);

final reportServiceProvider = Provider<ReportService>(
  (ref) => ReportService(
    scope: requireUserScope(ref),
    db: ref.watch(appDatabaseProvider),
    queue: ref.watch(syncQueueProvider),
    clock: ref.watch(clockProvider),
  ),
);

/// Own corrections and holds. Invalidate to refresh.
final issuesProvider = StreamProvider.autoDispose.family<Feed<List<FieldIssueSummary>>, IssueFilter>(
  (ref, filter) => ref.watch(issueRepositoryProvider).issues(filter),
);

/// One correction or hold, by issue id. Invalidate to refresh.
final issueProvider = StreamProvider.autoDispose.family<Feed<FieldIssue>, String>(
  (ref, issueId) => ref.watch(issueRepositoryProvider).issue(issueId),
);

/// Reports of a job recorded on this device, newest first.
final jobReportsProvider = StreamProvider.autoDispose.family<List<ReportRecord>, String>(
  (ref, jobId) => ref.watch(reportServiceProvider).watchJob(jobId),
);

/// One report of this device, by report id; null for unknown ids.
final reportProvider = StreamProvider.autoDispose.family<ReportRecord?, String>(
  (ref, reportId) => ref.watch(reportServiceProvider).watchReport(reportId),
);
