import '../field/feed_repository.dart';
import '../field/field_api.dart';
import '../field/user_scope.dart';
import '../network/api_client.dart';
import '../sync/field_actions.dart';
import '../sync/pending_actions.dart';
import '../time/site_time.dart';
import 'handoff_models.dart';

/// Field hand-off (M51) and its receipt (M56).
class HandoffRepository {
  HandoffRepository({
    required this._client,
    required this._feeds,
    required this._actions,
    required this._scope,
    required this._clock,
  });

  final ApiClient _client;
  final FeedRepository _feeds;
  final PendingActionStore _actions;
  final UserScope _scope;
  final DateTime Function() _clock;

  /// Cached, so the last known state can be read on site.
  Stream<Feed<Handoff>> handoff(String jobId) =>
      _feeds.read('handoff.$jobId', () => _client.getJson('/field/jobs/$jobId/handoff'), Handoff.fromJson);

  /// Latest submission of the job; cached. 404 before the first one.
  Stream<Feed<SubmissionReceipt>> receipt(String jobId) => _feeds.read(
        'submission.$jobId',
        () => _client.getJson('/field/jobs/$jobId/field-submissions/latest'),
        SubmissionReceipt.fromJson,
      );

  /// "Submit field work". Needs a connection; a repeat after a lost answer
  /// returns the first submission. The server also records the departure from
  /// the site. [lines] is what the user saw, [queueCount] what is still on
  /// this device. Throws `ApiError`: the `HandoffBlock` codes,
  /// `ALREADY_SUBMITTED`.
  Future<SubmissionReceipt> submit(String jobId, {required List<HandoffLine> lines, required int queueCount}) =>
      _actions.run(
        _scope,
        FieldAction.fieldSubmission,
        jobId,
        (id) => FieldApi.parse(
          () => _client.postJson('/field/jobs/$jobId/field-submissions', body: {
            'clientSubmissionId': id,
            'deviceTime': isoWithOffset(_clock()),
            'deviceSummary': {
              'rows': [for (final line in lines) line.toDeviceSummary()],
              'queueCount': queueCount,
            },
          }),
          SubmissionReceipt.fromJson,
        ),
      );
}
