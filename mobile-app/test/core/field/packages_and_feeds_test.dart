import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/field/feed_repository.dart';
import 'package:solara_field/core/field/field_api.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/job_package_repository.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/models/field_feeds.dart';
import 'package:solara_field/core/field/user_scope.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';

void main() {
  late TestEnv env;
  late FakeFieldServer server;
  late ProviderContainer container;

  setUp(() async {
    env = TestEnv();
    server = env.useServer();
    container = await env.signedInContainer();
  });

  JobPackageRepository packages() => container.read(jobPackageRepositoryProvider);
  Future<PackageRefreshResult> refresh() => packages().refresh(jobId, trigger: PackageTrigger.jobOpened);

  group('job package', () {
    test('is stored completely and in order', () async {
      server.packages[jobId] = packageJson(
        knownSerials: [
          {'taskId': taskId('BAT-03'), 'slotNo': 1, 'value': 'BYD000001', 'status': 'accepted'},
        ],
        myIssues: [
          {...issueRefJson(), 'reasonCode': 'blurred', 'slotIds': [slotId('BAT-03', 5)], 'taskId': taskId('BAT-03')},
        ],
        signatures: [
          {'requestId': 's1', 'signerRole': 'installer', 'signerName': 'Leo Chen', 'status': 'pending', 'isMine': true},
        ],
      );
      expect((await refresh()).outcome, PackageRefresh.updated);
      final stored = (await packages().load(jobId))!;
      expect(stored.package.tasks.map((t) => t.code), ['CHK-01', 'ARR-01', 'ARR-02', 'BAT-03', 'PV-04']);
      expect(stored.package.task(taskId('BAT-03'))!.slots.map((s) => s.slotNo), [1, 2, 3, 4, 5]);
      expect(stored.package.equipment, hasLength(3));
      expect(stored.package.knownSerials.single.value, 'BYD000001');
      expect(stored.package.myIssues.single.slotIds, [slotId('BAT-03', 5)]);
      expect(stored.package.signatures.single.isMine, isTrue);
      expect(stored.package.job.site!.pin!.lat, pinLat);
    });

    test('is asked for with its ETag; 304 keeps the copy', () async {
      await refresh();
      expect((await refresh()).outcome, PackageRefresh.notModified);
      final requests = env.adapter.to('/field/jobs/$jobId/package');
      expect(requests.first.headers['If-None-Match'], isNull);
      expect(requests.last.headers['If-None-Match'], '"pkg-7"');
      expect(requests.last.uri.queryParameters['trigger'], 'job_opened');
      expect((await packages().load(jobId))!.package.tasks, hasLength(5));
    });

    test('a new version replaces the old one without leftovers', () async {
      await refresh();
      server.packages[jobId] = packageJson(
        job: jobJson(packageVersion: 8),
        tasks: [taskJson('ARR-02', label: 'Property photo')],
        etag: '"pkg-8"',
      );
      await refresh();
      final stored = (await packages().load(jobId))!;
      expect(stored.package.packageVersion, 8);
      expect(stored.package.tasks.single.code, 'ARR-02');
      expect(await env.db.select(env.db.cachedSlots).get(), hasLength(1));
    });

    test('offline, broken and unsupported answers keep the saved copy', () async {
      await refresh();
      server.override = (_) => const FakeResponse.offline();
      expect((await refresh()).outcome, PackageRefresh.offline);
      server.override = (_) => FakeResponse.error(500, 'INTERNAL');
      expect((await refresh()).outcome, PackageRefresh.failed);
      server.override = (_) => FakeResponse(200, {...packageJson(), 'schemaVersion': 99});
      expect((await refresh()).outcome, PackageRefresh.failed);
      expect((await packages().load(jobId))!.package.packageVersion, 7);
    });

    test('a job that is no longer assigned is removed', () async {
      await refresh();
      server.packages.clear();
      expect((await refresh()).outcome, PackageRefresh.removed);
      expect(await packages().load(jobId), isNull);
      expect(await env.db.select(env.db.cachedTasks).get(), isEmpty);
    });

    test('concurrent refreshes share one request', () async {
      await Future.wait([refresh(), refresh(), refresh()]);
      expect(env.adapter.to('/field/jobs/$jobId/package'), hasLength(1));
    });

    test('a newer version in the job list marks the copy stale', () async {
      await refresh();
      final items = JobListPage.fromJson(jobListJson([jobListItemJson(packageVersion: 9)])).items;
      await packages().noteListVersions(items);
      expect((await packages().load(jobId))!.isStale, isTrue);
      expect((await packages().watchSaved().first)[jobId]!.isStale, isTrue);
      server.packages[jobId] = packageJson(job: jobJson(packageVersion: 9), etag: '"pkg-9"');
      await refresh();
      expect((await packages().load(jobId))!.isStale, isFalse);
    });

    test('prepare offline reports every job and goes on after a failure', () async {
      server.packages['job-2'] = packageJson(job: jobJson(id: 'job-2', jobNumber: 'SL-2'), etag: '"2"');
      final progress = await packages().prepareOffline([jobId, 'job-2', 'missing']).toList();
      expect(progress.first.states.values.toSet(), {PrepareState.waiting});
      expect(progress.last.states, {jobId: PrepareState.ready, 'job-2': PrepareState.ready, 'missing': PrepareState.failed});
      expect(progress.last.errors.keys, ['missing']);
      expect((progress.last.ready, progress.last.isFinished), (2, true));
      expect(await packages().watchSaved().first, hasLength(2));
    });

    test('watchers see a refresh', () async {
      final seen = <int?>[];
      final subscription = packages().watch(jobId).listen((p) => seen.add(p?.package.packageVersion));
      await pumpEventQueue();
      await refresh();
      await pumpEventQueue();
      await subscription.cancel();
      expect(seen.first, isNull);
      expect(seen.last, 7);
    });
  });

  group('isolation', () {
    const otherUser = UserScope(userId: 'user-2', companyId: 'company-1');
    const otherCompany = UserScope(userId: 'user-1', companyId: 'company-2');

    test('packages belong to one user in one company', () async {
      await refresh();
      final store = JobPackageStore(env.db);
      for (final scope in [otherUser, otherCompany]) {
        expect(await store.load(scope, jobId), isNull);
        expect(await store.watchSaved(scope).first, isEmpty);
        await store.remove(scope, jobId);
      }
      expect(await store.load(TestEnv.scope, jobId), isNotNull);
      await store.save(otherUser, packageJson(), now: DateTime.now());
      await env.db.clearJobCache(exceptUserId: 'user-1');
      expect(await store.load(otherUser, jobId), isNull);
      expect(await store.load(TestEnv.scope, jobId), isNotNull);
    });

    test('feeds and contacts are cleared with the job cache', () async {
      await container.read(feedRepositoryProvider).home().last;
      await container.read(feedRepositoryProvider).contacts(jobId).last;
      await env.db.clearJobCache();
      server.override = (_) => const FakeResponse.offline();
      expect((await container.read(feedRepositoryProvider).home().last).data, isNull);
      expect((await container.read(feedRepositoryProvider).contacts(jobId).last).data, isNull);
    });
  });

  group('feeds', () {
    FeedRepository feeds() => container.read(feedRepositoryProvider);

    test('show the saved copy first and stay usable offline', () async {
      final first = await feeds().jobs(JobScope.today).toList();
      expect(first.first.isLoading, isTrue);
      expect(first.last.data!.items.single.jobNumber, 'SL-1048');
      server.override = (_) => const FakeResponse.offline();
      final second = await feeds().jobs(JobScope.today).toList();
      expect(second.first.data, isNotNull);
      expect(second.last.isOffline, isTrue);
      expect(second.last.data!.items, hasLength(1));
      expect(second.last.fetchedAt, isNotNull);
    });

    test('scopes are cached separately', () async {
      await feeds().jobs(JobScope.today).last;
      expect((await feeds().jobs(JobScope.completed).last).data!.items, isEmpty);
    });

    test('contacts are dropped as soon as the server refuses them', () async {
      final sheet = (await feeds().contacts(jobId).last).data!;
      expect(sheet.customerPhone!.e164, '+61400000001');
      server.override = (_) => FakeResponse.error(403, 'FORBIDDEN');
      expect((await feeds().contacts(jobId).last).data, isNull);
      expect(await env.db.select(env.db.cachedContactSheets).get(), isEmpty);
    });

    test('search is passed to the server', () async {
      await feeds().jobsPage(JobScope.upcoming, query: 'Kew', cursor: 'c2');
      expect(env.adapter.requests.last.uri.queryParameters, {'scope': 'upcoming', 'q': 'Kew', 'cursor': 'c2'});
    });
  });

  group('notifications', () {
    test('are stored, report new items and can be read offline', () async {
      server.notifications = [notificationJson('n1'), notificationJson('n2', createdAt: '2026-12-16T23:00:00.000Z')];
      final repository = container.read(notificationRepositoryProvider);
      expect(await repository.refresh(), hasLength(2));
      expect(await repository.refresh(), isEmpty);
      final items = await repository.watch().first;
      expect(items.map((n) => n.id), ['n2', 'n1']);

      await repository.markRead(items.first);
      await repository.refresh();
      expect((await repository.watch().first).first.isRead, isTrue, reason: 'the server does not know yet');
      await env.syncNow(container);
      expect(server.readNotifications, ['n2']);

      await repository.markAllRead();
      await repository.markAllRead();
      await env.syncNow(container);
      expect(server.readNotifications, ['n2', 'read-all']);
    });
  });
}
