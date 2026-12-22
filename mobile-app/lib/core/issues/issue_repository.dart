import '../capture/local_work_store.dart';
import '../field/feed_repository.dart';
import '../field/field_api.dart';
import '../field/user_scope.dart';
import '../network/api_client.dart';
import '../sync/field_actions.dart';
import '../sync/pending_actions.dart';
import 'issue_models.dart';

/// Corrections and holds (M15, M16, M23, M35, M48).
class IssueRepository {
  IssueRepository({
    required this._client,
    required this._feeds,
    required this._actions,
    required this._work,
    required this._scope,
  });

  final ApiClient _client;
  final FeedRepository _feeds;
  final PendingActionStore _actions;
  final LocalWorkStore _work;
  final UserScope _scope;

  /// Own corrections and holds; cached.
  Stream<Feed<List<FieldIssueSummary>>> issues(IssueFilter filter) => _feeds.read(
        'issues.${filter.name}',
        () => _client.getJson('/field/issues', query: {'status': filter.name}),
        (json) => [for (final i in json['items']! as List) FieldIssueSummary.fromJson(ApiClient.asJsonObject(i))],
      );

  /// One correction or hold; cached.
  Stream<Feed<FieldIssue>> issue(String issueId) =>
      _feeds.read('issue.$issueId', () => _client.getJson('/field/issues/$issueId'), FieldIssue.fromJson);

  /// Needs a connection. A repeat after a lost answer returns the first result.
  /// Throws `ApiError`: `ISSUE_CLOSED`, `REQUIREMENT_INCOMPLETE`
  /// (see [missingSlotsOf]), `NOT_ASSIGNED_TASK`, `ITEM_NOT_USABLE`,
  /// `VALIDATION_FAILED`.
  Future<ResubmissionReceipt> resubmit(String issueId, {required List<ResubmissionItem> items, String? note}) async {
    final receipt = await _actions.run(
      _scope,
      FieldAction.resubmission,
      issueId,
      (id) => FieldApi.parse(
        () => _client.postJson('/field/issues/$issueId/resubmissions', body: {
          'clientResubmissionId': id,
          'items': [for (final i in items) i.toJson()],
          'note': ?note,
        }),
        ResubmissionReceipt.fromJson,
      ),
    );
    await _work.closeCorrection(_scope, issueId);
    return receipt;
  }
}
