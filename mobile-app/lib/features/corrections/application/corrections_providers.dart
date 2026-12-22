import 'dart:async';

import 'package:drift/drift.dart' show BooleanExpressionOperators;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/database/watch_tables.dart';
import '../../../core/field/field_providers.dart';
import '../../../core/field/models/field_feeds.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/issues/issue_models.dart';
import '../../../core/issues/issue_providers.dart';
import '../../../core/issues/report_service.dart';
import '../../../core/network/api_error.dart';
import '../../../core/providers.dart';
import '../../../core/sync/field_actions.dart';
import '../../../core/sync/sync_controller.dart';
import '../../../core/time/server_clock.dart';
import '../domain/cached_issue.dart';
import '../domain/correction_answers.dart';
import '../domain/set_aside.dart';
import 'set_aside_service.dart';

/// Local attempts opened for a correction.
final correctionAttemptsProvider = StreamProvider.autoDispose.family<Set<String>, String>((ref, issueId) {
  final db = ref.watch(appDatabaseProvider);
  final scope = requireUserScope(ref);
  return watchTables(db, [db.localAttempts], () async {
    final rows = await (db.select(db.localAttempts)
          ..where((a) =>
              a.userId.equals(scope.userId) & a.companyId.equals(scope.companyId) & a.issueId.equals(issueId)))
        .get();
    return {for (final row in rows) row.id};
  });
});

/// A correction or hold with the job around it.
class IssueState {
  const IssueState({this.issue, this.view, this.error, this.fetchedAt, this.isLoading = false, this.fromPackage = false});

  final FieldIssue? issue;
  final JobView? view;

  /// Why the last refresh failed.
  final ApiError? error;
  final DateTime? fetchedAt;
  final bool isLoading;

  /// Only what the saved job knows about the request.
  final bool fromPackage;
}

typedef IssueKey = ({String jobId, String issueId});

final issueStateProvider = Provider.autoDispose.family<IssueState, IssueKey>((ref, key) {
  final feed = ref.watch(issueProvider(key.issueId));
  final view = ref.watch(jobViewProvider(key.jobId));
  final data = feed.value;
  final issue = data?.data;
  final saved = issue == null && view.value != null ? issueFromPackage(view.value!, key.issueId) : null;
  return IssueState(
    issue: issue ?? (data?.error?.isNetworkProblem ?? false ? saved : null),
    view: view.value,
    error: data?.error ?? (feed.hasError ? const ApiError(kind: ApiErrorKind.unknown, code: 'UNKNOWN', message: '') : null),
    fetchedAt: data?.fetchedAt,
    isLoading: (feed.isLoading && !feed.hasValue) || (data?.isLoading ?? false) || view.isLoading,
    fromPackage: issue == null && saved != null,
  );
});

/// Answers of a correction; null without its task.
final correctionAnswersProvider = Provider.autoDispose.family<CorrectionAnswers?, IssueKey>((ref, key) {
  final state = ref.watch(issueStateProvider(key));
  final issue = state.issue;
  final view = state.view;
  final task = issue?.taskId == null ? null : view?.task(issue!.taskId!);
  if (issue == null || view == null || task == null) return null;
  return CorrectionAnswers.of(
    issue: issue,
    task: task,
    local: view.local,
    attemptIds: ref.watch(correctionAttemptsProvider(key.issueId)).value ?? const {},
    blocked: ref.watch(blockedItemsProvider).value ?? const {},
  );
});

/// Latest escalation of a correction recorded here and not set aside. One the
/// server received no longer counts once the request was loaded after it and is
/// open again: the office assessed it and returned the task.
final escalationProvider = Provider.autoDispose.family<ReportRecord?, IssueKey>((ref, key) {
  final reopenedAt = ref.watch(
    issueStateProvider(key).select((s) => s.issue?.status == IssueStatus.open ? s.fetchedAt : null),
  );
  return (ref.watch(jobReportsProvider(key.jobId)).value ?? const <ReportRecord>[])
      .where((r) => r.row.issueId == key.issueId)
      .where((r) => reopenedAt == null ? r.isAcknowledged || r.queueItem != null : isCurrentReport(r, reopenedAt))
      .firstOrNull;
});

/// Whether a report still answers for its request: on its way, refused and not
/// set aside, or received after the server state shown was loaded. Later server
/// state knows the report and what the office decided.
bool isCurrentReport(ReportRecord report, DateTime loadedAt) =>
    report.isAcknowledged ? !report.row.acknowledgedAt!.isBefore(loadedAt) : report.queueItem != null;

/// Latest report on a task that still counts, so nobody files it twice (M30).
final taskReportProvider = Provider.autoDispose.family<ReportRecord?, ({String jobId, String taskId})>((ref, key) {
  final loadedAt = ref.watch(jobViewProvider(key.jobId).select((v) => v.value?.stored.fetchedAt));
  if (loadedAt == null) return null;
  return (ref.watch(jobReportsProvider(key.jobId)).value ?? const <ReportRecord>[])
      .where((r) => r.row.taskId == key.taskId && isCurrentReport(r, loadedAt))
      .firstOrNull;
});

/// Attempts of a task, newest first. Needs a connection.
final taskHistoryProvider = FutureProvider.autoDispose.family<List<AttemptHistoryItem>, String>((ref, taskId) async {
  final items = await ref.watch(fieldApiProvider).taskHistory(taskId);
  return [...items]..sort((a, b) => b.attemptNo.compareTo(a.attemptNo));
});

/// Settles a resubmission whose answer was lost, once the request was loaded
/// again after it. The server then shows what became of it, so its client id
/// must not be used again: after another return it would only repeat the old
/// receipt. The server takes one resubmission per return, so a new id cannot
/// send the task twice.
final resubmissionSettlementProvider = FutureProvider.autoDispose.family<void, String>((ref, issueId) async {
  final feed = ref.watch(issueProvider(issueId)).value;
  final issue = feed?.data;
  final loadedAt = feed?.fetchedAt;
  if (issue == null || loadedAt == null || feed!.refreshing || feed.error != null) return;
  final scope = requireUserScope(ref);
  final work = ref.watch(localWorkStoreProvider);
  final settled = await ref
      .watch(pendingActionStoreProvider)
      .settle(scope, FieldAction.resubmission, issueId, knownAt: loadedAt);
  if (settled && issue.status != IssueStatus.open) await work.closeCorrection(scope, issueId);
  // Returned again on the same request: the attempt whose answer was lost is
  // handed in all the same.
  final handedIn = int.tryParse(issue.latestResubmission?.attemptLabel ?? '');
  if (handedIn != null) await work.closeHandedIn(scope, issueId, attemptNo: handedIn);
});

/// Marks the alerts of an opened request as read, for as long as its screen is
/// open. Call it from `initState`.
void readIssueAlerts(WidgetRef ref, String issueId) {
  final marked = <String>{};
  ref.listenManual(notificationsProvider, fireImmediately: true, (_, next) {
    for (final alert in next.value ?? const <FieldNotification>[]) {
      if (alert.entityId == issueId && !alert.isRead && marked.add(alert.id)) {
        unawaited(ref.read(notificationRepositoryProvider).markRead(alert));
      }
    }
  });
}

final setAsideServiceProvider = Provider<SetAsideService>(
  (ref) => SetAsideService(
    scope: requireUserScope(ref),
    db: ref.watch(appDatabaseProvider),
    queue: ref.watch(syncQueueProvider),
    clock: ref.watch(clockProvider),
    appVersion: ref.watch(appInfoProvider).wireVersion,
  ),
);

/// Refused records of a job that were recorded again (M03, M13, M16).
final setAsideOptionsProvider = Provider.autoDispose.family<List<SetAsideOption>, String>((ref, jobId) {
  final local = ref.watch(localEvidenceProvider(jobId)).value;
  return local == null ? const [] : setAsideOptions(local);
});
