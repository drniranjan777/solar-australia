import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/handoff/handoff_models.dart';
import 'package:solara_field/core/handoff/handoff_providers.dart';
import 'package:solara_field/core/issues/issue_models.dart';
import 'package:solara_field/core/issues/issue_providers.dart';
import 'package:solara_field/core/network/api_client.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/sync/field_actions.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/signing_fixtures.dart';

/// Actions that need a connection, and the cached reads around them.
void main() {
  late TestEnv env;
  late FakeFieldServer server;
  late ProviderContainer container;

  setUp(() async {
    env = TestEnv();
    server = env.useServer();
    container = await env.signedInContainer();
  });

  Future<int> remembered() async => (await env.db.select(env.db.pendingActions).get()).length;

  test('every action is either queued or says what a connection is needed for', () {
    expect(
      {for (final a in FieldAction.values) if (a.mayBeQueued) a},
      {
        FieldAction.checkIn, FieldAction.siteReview, FieldAction.evidence, FieldAction.serial, //
        FieldAction.complianceHold, FieldAction.escalation, FieldAction.signatureIssue, FieldAction.documentUpload,
      },
    );
    for (final action in FieldAction.values.where((a) => a.needsConnection)) {
      expect(action.connectLabel, startsWith('Connect to '));
    }
  });

  group('resubmission', () {
    const items = [ResubmissionItem(slotId: 'slot-1', serialId: 'serial-1')];

    test('a lost answer is repeated with the same id and gives the first result', () async {
      server.issues['issue-1'] = issueJson();
      final repository = container.read(issueRepositoryProvider);
      server.loseAnswerTo = '/resubmissions';
      await expectLater(repository.resubmit('issue-1', items: items), throwsA(isA<ApiError>()));
      expect(await remembered(), 1);

      server.loseAnswerTo = null;
      final receipt = await repository.resubmit('issue-1', items: items);
      expect(receipt.attemptLabel, '02');
      expect(server.resubmissions, hasLength(1));
      expect(await remembered(), 0);
    });

    test('a refusal forgets the id, passes the reason on and queues nothing', () async {
      server.issues['issue-1'] = issueJson({'status': 'resolved'});
      await expectLater(
        container.read(issueRepositoryProvider).resubmit('issue-1', items: items),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', 'ISSUE_CLOSED')),
      );
      expect(await remembered(), 0);
      expect(await env.db.select(env.db.captureQueueItems).get(), isEmpty);
    });

    test('an id is dropped once its outcome was read later, never one sent after that', () async {
      server.issues['issue-1'] = issueJson();
      server.loseAnswerTo = '/resubmissions';
      await expectLater(container.read(issueRepositoryProvider).resubmit('issue-1', items: items), throwsA(isA<ApiError>()));
      final sentAt = (await env.db.select(env.db.pendingActions).get()).single.createdAt;
      final store = container.read(pendingActionStoreProvider);
      Future<bool> settle(DateTime knownAt) =>
          store.settle(TestEnv.scope, FieldAction.resubmission, 'issue-1', knownAt: knownAt);
      expect(await settle(sentAt.subtract(const Duration(seconds: 1))), isFalse);
      expect(await remembered(), 1);
      expect(await settle(sentAt.add(const Duration(seconds: 1))), isTrue);
      expect(await remembered(), 0);
    });

    test('an answer that is not from the API keeps the id', () async {
      server.issues['issue-1'] = issueJson();
      server.override = (r) => r.method == 'POST' ? const FakeResponse(403, {'html': 'captive portal'}) : null;
      await expectLater(
        container.read(issueRepositoryProvider).resubmit('issue-1', items: items),
        throwsA(isA<ApiError>()),
      );
      expect(await remembered(), 1);
    });
  });

  test('issues are read from the copy on the device while offline', () async {
    server.issues['issue-1'] = issueJson();
    final repository = container.read(issueRepositoryProvider);
    await repository.issue('issue-1').last;
    await repository.issues(IssueFilter.open).last;
    server.override = (_) => const FakeResponse.offline();
    final one = await repository.issue('issue-1').last;
    expect((one.isOffline, one.data?.reference, one.data?.returnedAttemptLabel), (true, 'REQ-0042', '01'));
    expect((await repository.issues(IssueFilter.open).last).data?.single.targetLabel, 'Panel 05 serial');
  });

  group('hand-off', () {
    test('local work is laid over the server counts and never exceeds them', () {
      final handoff = Handoff.fromJson(handoffJson({
        'rows': [handoffRowJson('panel_serials', 'Panel serials', captured: 20, required: 22)],
      }));
      final line = handoffLines(handoff, null).single;
      expect((line.captured, line.missing, line.isReady), (20, 2, false));
      expect(HandoffLine(row: line.row, waiting: 5).captured, 22);
      expect(HandoffLine(row: line.row, waiting: 2).isReady, isFalse, reason: 'not on the server yet');
      expect(HandoffLine(row: line.row, refused: 2).missing, 2, reason: 'refused work is missing');
    });

    test('submits once, also after a lost answer, and reads the receipt', () async {
      final repository = container.read(handoffRepositoryProvider);
      final lines = handoffLines((await repository.handoff(jobId).last).data!, null);
      server.loseAnswerTo = '/field-submissions';
      await expectLater(repository.submit(jobId, lines: lines, queueCount: 0), throwsA(isA<ApiError>()));
      server.loseAnswerTo = null;
      expect((await repository.submit(jobId, lines: lines, queueCount: 0)).submissionId, 'submission-1');
      expect(server.submissions, hasLength(1));
      expect((await repository.receipt(jobId).last).data?.suburb, 'Brighton');
    });

    test('the blocks come from the server', () async {
      server.handoff = handoffJson({
        'canSubmit': false,
        'blockedReasons': ['FIELD_WORK_INCOMPLETE', 'SOMETHING_NEW'],
      });
      final repository = container.read(handoffRepositoryProvider);
      expect((await repository.handoff(jobId).last).data!.blocks, [HandoffBlock.incomplete, HandoffBlock.other]);
      await expectLater(
        repository.submit(jobId, lines: const [], queueCount: 0),
        throwsA(isA<ApiError>().having((e) => e.code, 'code', 'FIELD_WORK_INCOMPLETE')),
      );
    });
  });

  test('signing tokens never reach the log', () {
    expect(loggablePath('/signing/secret-token/signature'), isNot(contains('secret-token')));
    expect(loggablePath('https://bucket.s3.example/x.pdf?X-Amz-Signature=SECRET'), '/x.pdf');
    expect(loggablePath('/field/jobs?scope=today'), '/field/jobs');
  });
}
