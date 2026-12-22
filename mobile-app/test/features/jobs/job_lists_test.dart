import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/models/field_feeds.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/features/jobs/domain/job_lists.dart';
import 'package:solara_field/features/jobs/presentation/home/today_screen.dart';
import 'package:solara_field/features/jobs/presentation/list/jobs_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/screenshots.dart';
import 'jobs_harness.dart';

const _otherId = '11111111-1111-4111-8111-000000001052';

Map<String, Object?> _other({String? date}) => {
      ...jobListItemJson(id: _otherId, jobNumber: 'SL-1052', visit: visitJson(startsAt: '2026-12-17T21:30:00.000Z')),
      'customerName': 'Noah Park',
      'address': {...addressJson(), 'line': '4 Hill Street, Kew', 'suburb': 'Kew'},
      'installationDate': ?date,
    };

/// M03 My day and M22/M42/M43 job lists.
void main() {
  setUpAll(loadAppFonts);

  group('M03 my day', () {
    testWidgets('the next step opens the returned item or the hand-off check', (tester) async {
      final issue = issueRefJson()['issueId']! as String;
      for (final (action, label, route) in [
        (
          {'type': 'resubmit', 'label': 'Fix Battery serials', 'taskId': taskId('BAT-03'), 'issueId': issue},
          'Fix Battery serials',
          Routes.correction(jobId, issue),
        ),
        (
          {'type': 'handoff', 'label': 'Check field evidence', 'taskId': null, 'issueId': null},
          'Before you leave',
          Routes.beforeYouLeave(jobId),
        ),
      ]) {
        final env = jobsEnv()..server!.home = homeJson(nextAction: action);
        await env.pumpScreen(tester, const TodayScreen());
        await tapAndSettle(tester, env, find.text(label));
        expect(env.pushed, [route]);
        await env.dispose(tester);
      }
    });

    testWidgets('the card opens the job, its button the next step', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const TodayScreen());
      await saveScreenshot(tester, 'M03');
      final semantics = tester.ensureSemantics();
      await tester.pump();
      expect(find.bySemanticsLabel(RegExp('9 of 10 evidence groups complete')), findsWidgets);
      semantics.dispose();
      await tapAndSettle(tester, env, find.byKey(const Key('today.next')));
      expect(env.pushed, [Routes.checklist(jobId)]);
      await env.dispose(tester);

      final card = jobsEnv();
      await card.pumpScreen(tester, const TodayScreen());
      await tapAndSettle(tester, card, find.text('Linden Road solar'));
      expect(card.pushed, [Routes.job(jobId)]);
      await card.dispose(tester);
    });

    testWidgets('a visit that starts with the check-in offers it', (tester) async {
      final env = jobsEnv();
      env.server!.home = homeJson(
        nextAction: {'type': 'check_in', 'label': 'Check in on site', 'taskId': null, 'issueId': null},
      );
      await env.pumpScreen(tester, const TodayScreen());
      await tapAndSettle(tester, env, find.text('Check in on site'));
      expect(env.pushed, [Routes.checkIn(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('a check-in kept offline moves the next step on and is counted', (tester) async {
      final env = jobsEnv();
      await env.seedPackage();
      env.server!.home = homeJson(
        nextAction: {'type': 'check_in', 'label': 'Check in on site', 'taskId': null, 'issueId': null},
      );
      await env.pumpScreen(tester, const TodayScreen());
      expect(find.text('Check in on site'), findsOneWidget);
      goOffline(env);
      await env.settle(tester);
      await checkInNearby(tester, env);
      expect(find.text('Check in on site'), findsNothing);
      expect(find.text('Continue checklist'), findsOneWidget);
      expect(find.text('1 record waiting to upload'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a failed refresh states the age of the saved day', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const TodayScreen());
      expect(find.byKey(const Key('today.stale')), findsNothing);
      env.server!.override = (_) => FakeResponse.error(503, 'UNAVAILABLE');
      env.container(tester).invalidate(homeFeedProvider);
      await env.settle(tester);
      expect(find.text("Couldn't refresh • updated 09:05 AEDT"), findsOneWidget);
      expect(find.text('Linden Road solar'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('an up-next visit opens its job', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const TodayScreen());
      await tapAndSettle(tester, env, find.text('Cypress Road • Kew'));
      expect(env.pushed, [Routes.job('11111111-1111-4111-8111-000000001046')]);
      await env.dispose(tester);
    });

    testWidgets('a free day leads to the upcoming visits', (tester) async {
      final env = jobsEnv();
      env.server!.home = {...homeJson(withPriority: false, jobsToday: 0, openCorrections: 0), 'upNext': <Object?>[]};
      await env.pumpScreen(tester, const TodayScreen());
      expect(find.byKey(const Key('today.empty')), findsOneWidget);
      expect(find.text('Up next'), findsOneWidget);
      expect(find.byKey(const Key('today.upNextEmpty')), findsOneWidget);
      expect(find.text('All jobs'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('today.upcoming')));
      expect(env.pushed, [Routes.jobsTab('upcoming')]);
      await env.dispose(tester);
    });

    testWidgets('offline it stays readable and says so', (tester) async {
      final env = jobsEnv(online: false);
      await env.pumpScreen(tester, const TodayScreen());
      expect(find.textContaining(RegExp('offline', caseSensitive: false)), findsWidgets);
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  });

  group('M22 assigned jobs', () {
    testWidgets('search finds by customer and says when nothing matches', (tester) async {
      final env = jobsEnv();
      env.server!.jobLists['today'] = jobListJson([jobListItemJson(), _other()]);
      await env.pumpScreen(tester, const JobsScreen());
      await saveScreenshot(tester, 'M22');
      expect(find.byKey(const Key('job.SL-1048')), findsOneWidget);
      env.server!.jobLists['today'] = jobListJson([_other()]);
      await tester.enterText(find.byKey(const Key('jobs.search')), 'noah');
      await env.settle(tester, pumps: 30);
      expect(find.byKey(const Key('job.SL-1048')), findsNothing);
      expect(find.byKey(const Key('job.SL-1052')), findsOneWidget);
      env.server!.jobLists['today'] = jobListJson([]);
      await tester.enterText(find.byKey(const Key('jobs.search')), 'zzz');
      await env.settle(tester, pumps: 30);
      expect(find.byKey(const Key('jobs.noMatch')), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('the search is one box with a magnifier, named also while typing', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const JobsScreen());
      final field = find.byKey(const Key('jobs.search'));
      expect(find.descendant(of: field, matching: find.byIcon(LucideIcons.search)), findsOneWidget);
      expect(find.descendant(of: field, matching: find.text('Search job or address')), findsOneWidget);
      expect(find.text('Search job or address'), findsOneWidget, reason: 'no second label above the box');
      expect(tester.getSize(field).height, greaterThanOrEqualTo(48));
      final semantics = tester.ensureSemantics();
      await tester.pump();
      expect(find.bySemanticsLabel('Search job or address'), findsOneWidget);
      await tester.enterText(field, 'linden');
      await env.settle(tester, pumps: 30);
      expect(find.bySemanticsLabel('Search job or address'), findsOneWidget);
      semantics.dispose();
      await env.dispose(tester);
    });

    testWidgets('a card counts what waits on this device', (tester) async {
      final env = jobsEnv();
      await env.seedPackage();
      env.server!.jobLists['today'] = jobListJson([jobListItemJson()]);
      await env.pumpScreen(tester, const JobsScreen());
      goOffline(env);
      await env.settle(tester);
      await keepPhoto(tester, env, 'ARR-02');
      expect(find.text('1 record waiting to upload'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a job opens its details and tabs change the location', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const JobsScreen());
      await tapAndSettle(tester, env, find.byKey(const Key('job.SL-1048')));
      expect(env.pushed, [Routes.job(jobId)]);
      await env.dispose(tester);

      final tabs = jobsEnv();
      await tabs.pumpScreen(tester, const JobsScreen());
      await tapAndSettle(tester, tabs, find.text('Upcoming'));
      expect(tabs.pushed, [Routes.jobsTab('upcoming')]);
      await tabs.dispose(tester);
    });

    testWidgets('a server error offers a retry', (tester) async {
      final env = jobsEnv();
      env.server!.override = (r) => r.path == '/field/jobs' ? FakeResponse.error(500, 'INTERNAL') : null;
      await env.pumpScreen(tester, const JobsScreen());
      expect(find.text("Couldn't load your jobs."), findsOneWidget);
      env.server!.override = null;
      await tapAndSettle(tester, env, find.text('Retry'));
      expect(find.byKey(const Key('job.SL-1048')), findsOneWidget);
      await env.dispose(tester);
    });
  });

  testWidgets('M03 warns about an expired credential and links to M24', (tester) async {
    final env = jobsEnv();
    env.server!.profile = profileJson(
      credentials: [credentialJson(status: 'expired', validTo: '2026-12-01')],
      credentialStatus: 'expired',
    );
    final tabs = await env.pumpScreen(tester, const TodayScreen()).then((_) => env);
    expect(find.textContaining('expired on 1 Dec 2026'), findsOneWidget);
    await tapAndSettle(tester, env, find.byKey(const Key('today.credentialExpired')));
    expect(tabs.pushed, [Routes.profile]);
    await env.dispose(tester);
  });

  group('M42 upcoming visits', () {
    test('one run prepares the jobs without a current copy first, up to the limit of the office', () {
      final jobs = JobListPage.fromJson(jobListJson([
        for (final n in ['1', '2', '3']) {...jobListItemJson(), 'jobId': n, 'jobNumber': 'SL-$n'},
      ])).items;
      List<String> next(int? limit) =>
          [for (final j in nextToPrepare(jobs, isSaved: (j) => j.jobId == '1', limit: limit)) j.jobId];
      expect(next(2), ['2', '3']);
      expect(next(null), ['1', '2', '3']);
    });

    testWidgets('groups by day and downloads the jobs for offline use', (tester) async {
      final env = jobsEnv();
      env.server!.jobLists['upcoming'] = jobListJson([_other()]);
      env.server!.packages[_otherId] = packageJson(job: jobJson(id: _otherId, jobNumber: 'SL-1052'), etag: '"b"');
      await env.pumpScreen(tester, const JobsScreen(scope: JobScope.upcoming));
      expect(find.text('Friday 18 December'), findsOneWidget);
      expect(find.text('08:30 • Installation'), findsOneWidget);
      await saveScreenshot(tester, 'M42');

      await tapAndSettle(tester, env, find.byKey(const Key('jobs.prepare')));
      expect(find.text('Ready'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('prepare.done')));
      expect(find.text('08:30 • Installation • Saved offline'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a failed download is named and can be repeated', (tester) async {
      final env = jobsEnv();
      env.server!.jobLists['upcoming'] = jobListJson([_other()]);
      env.server!.packages[_otherId] = packageJson(job: jobJson(id: _otherId, jobNumber: 'SL-1052'), etag: '"b"');
      env.server!.override = (r) => r.path.endsWith('/package') ? FakeResponse.error(500, 'INTERNAL') : null;
      await env.pumpScreen(tester, const JobsScreen(scope: JobScope.upcoming));
      await tapAndSettle(tester, env, find.byKey(const Key('jobs.prepare')));
      expect(find.text('Failed'), findsOneWidget);
      env.server!.override = null;
      await tapAndSettle(tester, env, find.byKey(const Key('prepare.retry')));
      expect(find.text('Ready'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('empty, and offline with a saved list', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const JobsScreen(scope: JobScope.upcoming));
      expect(find.text('No upcoming visits'), findsOneWidget);
      await env.dispose(tester);

      final offline = jobsEnv();
      offline.server!.jobLists['upcoming'] = jobListJson([_other()]);
      await offline.pumpScreen(tester, const JobsScreen(scope: JobScope.upcoming));
      goOffline(offline);
      await offline.settle(tester);
      expect(find.byKey(const Key('job.SL-1052')), findsOneWidget);
      expect(find.text('Connect to download jobs'), findsOneWidget);
      await offline.dispose(tester);
    });
  });

  group('M43 completed visits', () {
    testWidgets('groups by week and opens the read-only job', (tester) async {
      final env = jobsEnv();
      env.server!.jobLists['completed'] = jobListJson([
        {
          ...jobListItemJson(
            submittedAt: '2026-12-15T04:00:00.000Z',
            fieldStatus: chipJson(code: 'approved', label: 'Approved', tone: 'g', icon: 'circle-check'),
          ),
          'installationDate': '2026-12-15',
        },
      ]);
      await env.pumpScreen(tester, const JobsScreen(scope: JobScope.completed));
      expect(find.text('This week'), findsOneWidget);
      expect(find.text('Approved'), findsOneWidget);
      await saveScreenshot(tester, 'M43');
      await tapAndSettle(tester, env, find.byKey(const Key('job.SL-1048')));
      expect(env.pushed, [Routes.job(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('the next page is added below', (tester) async {
      final env = jobsEnv();
      env.server!.jobLists['completed'] = jobListJson([jobListItemJson()], nextCursor: 'c2');
      env.server!.override = (r) => r.uri.queryParameters['cursor'] == 'c2'
          ? FakeResponse(200, jobListJson([_other(date: '2026-12-01')]))
          : null;
      await env.pumpScreen(tester, const JobsScreen(scope: JobScope.completed));
      await tapAndSettle(tester, env, find.byKey(const Key('jobs.more')));
      expect(find.byKey(const Key('job.SL-1052')), findsOneWidget);
      expect(find.byKey(const Key('jobs.more')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('empty', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const JobsScreen(scope: JobScope.completed));
      expect(find.textContaining(RegExp('No completed', caseSensitive: false)), findsOneWidget);
      await env.dispose(tester);
    });
  });

  for (final scope in JobScope.values) {
    testWidgets('${scope.name} list fits a small phone at 200% text', (tester) async {
      final env = jobsEnv();
      env.server!.jobLists[scope.name] = jobListJson([jobListItemJson(), _other()], nextCursor: 'c');
      await env.pumpScreen(tester, JobsScreen(scope: scope), size: smallPhone, textScale: 2);
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  }
}
