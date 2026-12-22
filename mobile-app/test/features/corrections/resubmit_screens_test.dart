import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/database/app_database.dart' show LocalAttemptState, QueueItemState;
import 'package:solara_field/core/issues/issue_models.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/corrections/presentation/correction/correction_sent_screen.dart';
import 'package:solara_field/features/corrections/presentation/correction/resubmit_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import '../../support/signing_fixtures.dart';
import '../jobs/jobs_harness.dart';
import 'corrections_harness.dart';

/// M16 and M35.
void main() {
  const screen = ResubmitScreen(jobId: jobId, issueId: 'issue-1');
  const send = Key('resubmit.send');
  const note = Key('resubmit.note');
  const reason = 'The number is visible in the new photo.';

  setUpAll(loadAppFonts);

  bool canSend(WidgetTester tester) => tester.widget<PrimaryButton>(find.byKey(send)).onPressed != null;

  Iterable<RecordedRequest> sent(TestEnv env) => env.adapter.requests.where((r) => r.path.endsWith('/resubmissions'));

  /// The original scan of module 5, taken before the return and synced after it.
  Future<TestEnv> withLateOriginal(WidgetTester tester) async {
    final env = await correctionsEnv(package: packageJson());
    await show(tester, env, screen);
    goOffline(env);
    await env.settle(tester);
    await keepSerial(tester, env, 'BAT-03', 5, 'BYD000005');
    env.clock = later;
    env.server!.issues['issue-1'] = serialIssue({'requestedAt': returnedAfter});
    await usePackage(tester, env, returnedPackage(code: 'BAT-03', slotNo: 5, policy: 'serial_correction'));
    return env;
  }

  /// A new photo of ARR-02 taken for the correction and synced.
  Future<TestEnv> withNewPhoto(WidgetTester tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    await show(tester, env, screen);
    await keepPhoto(tester, env, 'ARR-02');
    await syncAll(tester, env);
    return env;
  }

  testWidgets('a late original is resubmitted once it synced, without a note', (tester) async {
    final env = await withLateOriginal(tester);
    env.server!.override = (r) => r.method == 'POST' ? const FakeResponse.offline() : null;
    env.network.online = true;
    await show(tester, env, screen);
    expect(find.text('Original scan / 17 Dec 2026'), findsOneWidget);
    expect(find.text('BYD000005'), findsOneWidget);
    expect(find.text('Waiting for upload'), findsOneWidget);
    expect(find.text('Preserved'), findsOneWidget);
    expect(canSend(tester), isFalse);

    env.server!.override = (r) => receiveNow(env, r);
    await syncAll(tester, env);
    expect(find.text('Synced'), findsOneWidget);
    expect(find.text('All five serials received'), findsOneWidget);
    expect(find.text('Resubmit to Nina'), findsOneWidget);
    await saveScreenshot(tester, 'M16');
    await tapAndSettle(tester, env, find.byKey(send));
    final body = sent(env).single.json;
    final item = (body['items']! as List).single as Map;
    expect(item['slotId'], slotId('BAT-03', 5));
    expect(item['serialId'], startsWith('serial-'));
    expect(body.containsKey('note'), isFalse);
    expect(env.pushed, [Routes.correctionSent(jobId, 'issue-1')]);
    await env.dispose(tester);
  });

  testWidgets('new evidence needs a note, kept through a server error on it', (tester) async {
    final env = await withNewPhoto(tester);
    expect(find.text('New photo / 17 Dec 2026'), findsOneWidget);
    expect(find.textContaining('19 m'), findsOneWidget);
    await tapAndSettle(tester, env, find.byKey(send));
    expect(find.text('Add a note explaining the change.'), findsOneWidget);
    expect(sent(env), isEmpty);

    env.server!.override = (r) => r.path.endsWith('/resubmissions')
        ? FakeResponse.error(400, 'VALIDATION_FAILED', extra: {
            'fieldErrors': {
              'note': ['Say what changed.'],
            },
          })
        : null;
    await tester.enterText(find.byKey(note), reason);
    await tapAndSettle(tester, env, find.byKey(send));
    expect(find.text('Say what changed.'), findsOneWidget);
    expect(find.text(reason), findsOneWidget);

    env.server!.override = (r) => receiveNow(env, r);
    await tapAndSettle(tester, env, find.byKey(send));
    expect(sent(env).last.json['note'], reason);
    expect(env.pushed, [Routes.correctionSent(jobId, 'issue-1')]);
    await env.dispose(tester);
  });

  testWidgets('offline it waits for a connection', (tester) async {
    final env = await withNewPhoto(tester);
    goOffline(env);
    await env.settle(tester);
    expect(find.text('Connect to resubmit'), findsOneWidget);
    expect(canSend(tester), isFalse);
    await env.dispose(tester);
  });

  testWidgets('a lost answer is repeated with the same id and never sent twice', (tester) async {
    final env = await withNewPhoto(tester);
    await tester.enterText(find.byKey(note), reason);
    env.server!.loseAnswerTo = '/resubmissions';
    await tapAndSettle(tester, env, find.byKey(send));
    expect(find.text('No answer from the office'), findsOneWidget);
    expect(find.text(reason), findsOneWidget);
    env.server!.loseAnswerTo = null;
    await tapAndSettle(tester, env, find.byKey(send));
    final ids = {for (final r in sent(env)) r.json['clientResubmissionId']};
    expect(ids, hasLength(1));
    expect(env.server!.resubmissions, hasLength(1));
    expect(env.pushed, [Routes.correctionSent(jobId, 'issue-1')]);
    await env.dispose(tester);
  });

  testWidgets('a lost answer does not answer the next return', (tester) async {
    final env = await withNewPhoto(tester);
    await tester.enterText(find.byKey(note), reason);
    env.server!.loseAnswerTo = '/resubmissions';
    await tapAndSettle(tester, env, find.byKey(send));
    env.server!.loseAnswerTo = null;
    final first = sent(env).last.json['clientResubmissionId'];

    // The user sees that it arrived, then the office returns the task again.
    env.clock = () => DateTime.utc(2026, 12, 16, 22, 20);
    await show(tester, env, screen);
    expect(find.text('This task was resubmitted'), findsOneWidget);
    final attempts = await env.resolve(tester, env.db.select(env.db.localAttempts).get());
    expect({for (final a in attempts) a.state.name}, {'submitted'});
    env.server!.issues['issue-1'] = photoIssue({'requestedAt': returnedAfter});
    env.clock = later;
    await show(tester, env, screen);
    expect(find.text('One photo still missing'), findsOneWidget);
    await keepPhoto(tester, env, 'ARR-02');
    await syncAll(tester, env);
    await tester.enterText(find.byKey(note), reason);
    await tapAndSettle(tester, env, find.byKey(send));
    expect(sent(env).last.json['clientResubmissionId'], isNot(first));
    expect(env.server!.resubmissions, hasLength(2));
    await env.dispose(tester);
  });

  testWidgets('a lost answer followed by another return closes the attempt that was handed in', (tester) async {
    final env = await withNewPhoto(tester);
    await tester.enterText(find.byKey(note), reason);
    env.server!.loseAnswerTo = '/resubmissions';
    await tapAndSettle(tester, env, find.byKey(send));
    env.server!.loseAnswerTo = null;

    // Returned before this phone looked again: the request is open all along.
    env.server!.issues['issue-1'] = photoIssue({
      'requestedAt': returnedAfter,
      'latestResubmission': {
        'attemptLabel': '01',
        'serverReceivedAt': returnedAfter,
        'decision': 'returned',
        'task': {'label': 'Property photo', 'received': 1, 'required': 1},
      },
    });
    env.clock = later;
    await show(tester, env, screen);
    final before = await env.resolve(tester, env.db.select(env.db.localAttempts).get());
    expect(before.map((a) => a.state), [LocalAttemptState.submitted]);
    await keepPhoto(tester, env, 'ARR-02');
    final after = await env.resolve(tester, env.db.select(env.db.localAttempts).get());
    expect(after, hasLength(2));
    await env.dispose(tester);
  });

  testWidgets('the server names what is still missing; a closed request refreshes', (tester) async {
    final env = await withNewPhoto(tester);
    await tester.enterText(find.byKey(note), reason);
    env.server!.override = (r) => r.path.endsWith('/resubmissions')
        ? FakeResponse.error(409, 'REQUIREMENT_INCOMPLETE', extra: {
            'details': {
              'missingSlots': [
                {'slotId': slotId('ARR-02', 1), 'label': 'Front view'},
              ],
            },
          })
        : null;
    await tapAndSettle(tester, env, find.byKey(send));
    expect(find.text('The office does not have: Front view.'), findsOneWidget);
    expect(env.pushed, isEmpty);

    env.server!.override = (r) => receiveNow(env, r);
    env.server!.issues['issue-1'] = photoIssue({'status': 'resolved', 'canAct': false});
    await tapAndSettle(tester, env, find.byKey(send));
    expect(find.byKey(const Key('resubmit.unavailable')), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('a refused photo can be sent again or replaced, and set aside after that', (tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    await show(tester, env, screen);
    env.server!.override = refuseAssets;
    final refused = await keepPhoto(tester, env, 'ARR-02');
    await syncAll(tester, env);
    expect(find.text('The office has not received this item'), findsOneWidget);
    expect(find.text('Not received'), findsNWidgets(2));
    expect(find.byKey(send), findsOneWidget);
    expect(canSend(tester), isFalse);
    expect(find.byKey(Key('answer.resend.${slotId('ARR-02', 1)}')), findsOneWidget);
    expect(find.byKey(Key('answer.again.${slotId('ARR-02', 1)}')), findsOneWidget);
    expect(find.text('Set aside refused item'), findsNothing, reason: 'it is the only evidence');

    env.server!.override = (r) => receiveNow(env, r);
    env.clock = () => morning().add(const Duration(minutes: 5));
    await keepPhoto(tester, env, 'ARR-02');
    await syncAll(tester, env);
    expect(canSend(tester), isTrue);
    await tapAndSettle(tester, env, find.byKey(Key('resubmit.setAside.${refused.id}')));
    await saveScreenshot(tester, 'M16_set_aside');
    await tapAndSettle(tester, env, find.byKey(const Key('setAside.confirm')));
    expect(find.text('Set aside refused item'), findsNothing);
    final queue = await env.resolve(tester, env.db.select(env.db.captureQueueItems).get());
    expect(queue.where((q) => q.id == refused.id || q.state == QueueItemState.held), isEmpty);
    expect(env.vault.files, contains('${refused.id}.slrv'), reason: 'the original is kept');
    await syncAll(tester, env);
    expect(env.server!.captureEvents.single['clientAssetId'], refused.id);
    expect(canSend(tester), isTrue);
    await env.dispose(tester);
  });

  testWidgets('nothing recorded leads to the camera or to a review', (tester) async {
    final env = await correctionsEnv(issue: photoIssue());
    await show(tester, env, screen);
    expect(find.text('One photo still missing'), findsOneWidget);
    expect(find.byKey(const Key('resubmit.noOriginal')), findsOneWidget);
    await tapAndSettle(tester, env, find.byKey(const Key('resubmit.capture')));
    expect(env.pushed, [Routes.camera(jobId, taskId('ARR-02'), slotId: slotId('ARR-02', 1))]);
    await env.dispose(tester);
  });

  testWidgets('M16 fits a small phone at 200% text', (tester) async {
    final env = await withNewPhoto(tester);
    await show(tester, env, screen, size: smallPhone, textScale: 2);
    await scrollThrough(tester, env);
    await env.dispose(tester);
  });

  group('M35', () {
    const sentScreen = CorrectionSentScreen(jobId: jobId, issueId: 'issue-1');
    Map<String, Object?> decided(String decision) => serialIssue({
          'reviewer': {'firstName': 'Nina', 'name': 'Nina Patel'},
          'status': decision == 'accepted' ? 'resolved' : (decision == 'returned' ? 'open' : 'resubmitted'),
          'latestResubmission': {
            'attemptLabel': '02',
            'serverReceivedAt': '2026-12-16T22:18:00.000Z',
            'decision': decision,
            'task': {'label': 'Battery serials', 'received': 5, 'required': 5},
          },
        });

    testWidgets('shows the receipt just received, and leads on', (tester) async {
      final env = await correctionsEnv(issue: serialIssue());
      final receipt = ResubmissionReceipt.fromJson(resubmissionJson({
        'serverReceivedAt': '2026-12-16T22:18:00.000Z',
        'task': {'label': 'Battery serials', 'received': 5, 'required': 5},
      }));
      await show(tester, env, CorrectionSentScreen(jobId: jobId, issueId: 'issue-1', receipt: receipt));
      for (final text in const [
        'Sent for review',
        'Module 5 has been added to SL-1048.',
        '5 / 5',
        '02',
        '09:18 AEDT',
        'Mia Hart',
        'Pending',
        'Original attempt retained',
      ]) {
        expect(find.text(text), findsOneWidget, reason: text);
      }
      await saveScreenshot(tester, 'M35');
      await tapAndSettle(tester, env, find.byKey(const Key('sent.readiness')));
      expect(env.pushed, [Routes.beforeYouLeave(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('after a restart: pending, accepted, returned again, and offline', (tester) async {
      final env = await correctionsEnv(issue: decided('pending'));
      await show(tester, env, sentScreen);
      expect(find.text('Pending'), findsOneWidget);
      expect(find.text('Nina Patel'), findsOneWidget);
      env.server!.issues['issue-1'] = {
        ...decided('accepted'),
        'resolvedBy': {'firstName': 'Liam', 'name': 'Liam Doyle'},
      };
      await show(tester, env, sentScreen);
      expect(find.text('Accepted by Liam Doyle'), findsOneWidget, reason: 'not the assigned reviewer');
      expect(find.text('Nina Patel'), findsOneWidget);
      expect(find.text('Correction accepted'), findsOneWidget);
      expect(find.text('Battery serials is complete.'), findsOneWidget);
      goOffline(env);
      await show(tester, env, sentScreen);
      expect(find.text('Correction accepted'), findsOneWidget);
      expect(find.byKey(const Key('issue.saved')), findsOneWidget);
      goOnline(env);
      env.server!.issues['issue-1'] = decided('accepted');
      await show(tester, env, sentScreen);
      expect(find.text('Accepted'), findsNWidgets(2), reason: 'who accepted it is not known');
      env.server!.issues['issue-1'] = decided('returned');
      await show(tester, env, sentScreen);
      expect(find.text('Returned again'), findsWidgets);
      await tapAndSettle(tester, env, find.byKey(const Key('sent.openCorrection')));
      expect(env.pushed, [Routes.correction(jobId, 'issue-1')]);
      await env.dispose(tester);
    });

    testWidgets('without a resubmission there is no receipt', (tester) async {
      final env = await correctionsEnv(issue: serialIssue());
      await show(tester, env, sentScreen);
      expect(find.text('Not resubmitted yet'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('fits a small phone at 200% text', (tester) async {
      final env = await correctionsEnv(issue: decided('pending'));
      await show(tester, env, sentScreen, size: smallPhone, textScale: 2);
      await scrollThrough(tester, env);
      await env.dispose(tester);
    });
  });
}
