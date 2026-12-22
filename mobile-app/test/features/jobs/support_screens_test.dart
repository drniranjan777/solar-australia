import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/sync/sync_controller.dart';
import 'package:solara_field/core/sync/sync_queue.dart';
import 'package:solara_field/core/theme/solara_tokens.dart';
import 'package:solara_field/core/widgets/widgets.dart';
import 'package:solara_field/features/capture/presentation/review/evidence_review_screen.dart';
import 'package:solara_field/features/jobs/presentation/alerts/alerts_screen.dart';
import 'package:solara_field/features/jobs/presentation/contacts/contacts_screen.dart';
import 'package:solara_field/features/jobs/presentation/help/help_screen.dart';
import 'package:solara_field/features/jobs/presentation/job/job_screen.dart';
import 'package:solara_field/features/jobs/presentation/offline/offline_screen.dart';
import 'package:solara_field/features/jobs/presentation/profile/profile_screen.dart';
import 'package:solara_field/features/jobs/presentation/profile/security_screen.dart';
import 'package:solara_field/features/jobs/presentation/sync/sync_centre_screen.dart';

import '../../support/fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/screenshots.dart';
import 'jobs_harness.dart';

/// M33 Contacts, M23 Alerts, M24 Profile, M26 Help, M13 Sync centre, M31 Offline.
void main() {
  setUpAll(loadAppFonts);

  Iterable<Mark> marksIn(WidgetTester tester, Finder row) =>
      tester.widgetList<Mark>(find.descendant(of: row, matching: find.byType(Mark)));

  Map<String, Object?> contactsWithoutPhones() {
    final body = contactsJson();
    return {
      ...body,
      'customer': {'name': 'Amelia Hart', 'phone': null, 'callable': false},
      'team': [
        for (final p in body['team']! as List<Map<String, Object?>>) {...p, 'phone': null},
      ],
    };
  }

  group('M33 site contacts', () {
    const screen = ContactsScreen(jobId: jobId);

    testWidgets('calls the customer and shows a colleague', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, screen);
      expect(find.text('0400 000 001'), findsOneWidget);
      expect(find.text('Leo Chen'), findsNothing, reason: 'you do not call yourself');
      for (final id in ['user-2', 'user-9']) {
        expect(marksIn(tester, find.byKey(Key('contact.$id'))).single.tone, Tone.green, reason: id);
      }
      await saveScreenshot(tester, 'M33');
      await tapAndSettle(tester, env, find.byKey(const Key('contacts.customer')));
      expect(env.externalApps.dialled, ['+61400000001']);

      await tapAndSettle(tester, env, find.text('Ravi Shah'));
      expect(find.text('Arrival evidence'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('contact.call')));
      expect(env.externalApps.dialled.last, '+61400000002');

      await tapAndSettle(tester, env, find.text('Ravi Shah'));
      await tapAndSettle(tester, env, find.byKey(const Key('contact.message')));
      expect(env.externalApps.messaged, ['+61400000002']);
      env.externalApps.available = false;
      await tapAndSettle(tester, env, find.text('Ravi Shah'));
      await tapAndSettle(tester, env, find.byKey(const Key('contact.message')));
      expect(find.textContaining("can't send text messages"), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a device that cannot call shows the number', (tester) async {
      final env = jobsEnv()..externalApps.available = false;
      await env.pumpScreen(tester, screen);
      await tapAndSettle(tester, env, find.byKey(const Key('contacts.customer')));
      expect(find.textContaining("can't place calls"), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('numbers the server withholds are explained, not guessed', (tester) async {
      final env = jobsEnv(package: packageJson(job: jobJson(canSeeContacts: false)));
      await env.seedPackage();
      env.server!.override = (r) => r.path.endsWith('/contacts') ? FakeResponse(200, contactsWithoutPhones()) : null;
      await env.pumpScreen(tester, screen);
      expect(find.text("Contact details aren't shared with your role."), findsOneWidget);
      expect(find.byKey(const Key('contacts.customer')), findsNothing);
      await tapAndSettle(tester, env, find.text('Ravi Shah'));
      expect(find.text('Contact through the office.'), findsOneWidget);
      expect(find.byKey(const Key('contact.call')), findsNothing);
      expect(find.byKey(const Key('contact.message')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('a closed job shares no contacts and does not claim you were removed', (tester) async {
      final env = jobsEnv(package: packageJson(job: jobJson(status: 'approved', readOnly: true)));
      await env.seedPackage();
      env.server!.override = (r) => r.path.endsWith('/contacts') ? FakeResponse.error(404, 'NOT_FOUND') : null;
      await env.pumpScreen(tester, screen);
      expect(find.byKey(const Key('contacts.locked')), findsOneWidget);
      expect(find.byKey(const Key('job.removed')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('offline without a copy, then with one; no longer assigned; server error', (tester) async {
      final env = jobsEnv(online: false);
      await env.pumpScreen(tester, screen);
      expect(find.byKey(const Key('contacts.offline')), findsOneWidget);
      goOnline(env);
      await tapAndSettle(tester, env, find.text('Retry'));
      expect(find.text('0400 000 001'), findsOneWidget);
      goOffline(env);
      env.container(tester).invalidate(contactsFeedProvider(jobId));
      await env.settle(tester);
      expect(find.text('0400 000 001'), findsOneWidget);
      expect(find.textContaining('updated 09:05 AEDT'), findsOneWidget);
      await env.dispose(tester);

      for (final (status, text) in [(404, "You're no longer assigned to this job"), (500, "Couldn't load contacts.")]) {
        final failing = jobsEnv();
        failing.server!.override =
            (r) => r.path.endsWith('/contacts') ? FakeResponse.error(status, 'NOT_FOUND') : null;
        await failing.pumpScreen(tester, screen);
        expect(find.text(text), findsOneWidget);
        await failing.dispose(tester);
      }
    });
  });

  group('M23 alerts', () {
    testWidgets('tabs filter, a tap reads and opens the record', (tester) async {
      final env = jobsEnv();
      env.server!.notifications = [
        notificationJson('n1'),
        notificationJson('n2', title: 'Signature requested', category: 'signature'),
      ];
      await env.pumpScreen(tester, const AlertsScreen());
      expect(find.text('Open'), findsWidgets);
      await saveScreenshot(tester, 'M23');
      await tapAndSettle(tester, env, find.text('Signatures'));
      expect(find.text('Battery serials returned'), findsNothing);
      expect(find.text('Signature requested'), findsOneWidget);
      await tapAndSettle(tester, env, find.text('Tasks'));
      await tapAndSettle(tester, env, find.text('Battery serials returned'));
      expect(env.server!.readNotifications, ['n1']);
      expect(env.pushed, [Routes.correction(jobId, issueRefJson()['issueId']! as String)]);
      await env.dispose(tester);
    });

    testWidgets('older alerts load page by page and stay after a refresh', (tester) async {
      final env = jobsEnv();
      final all = [
        for (var i = 0; i < 60; i++)
          {
            ...notificationJson('n-$i', title: 'Alert $i'),
            'createdAt': DateTime.utc(2026, 12, 17).subtract(Duration(hours: i)).toIso8601String(),
          },
      ];
      env.server!.notifications = all;
      env.server!.override = (request) {
        if (!request.path.endsWith('/field/notifications')) return null;
        final page = int.parse(request.uri.queryParameters['page']!);
        return FakeResponse(200, notificationPageJson(all.skip((page - 1) * 50).take(50).toList()));
      };
      await env.pumpScreen(tester, const AlertsScreen());
      final older = find.byKey(const Key('alerts.older'));
      final list = find.byType(Scrollable).first;
      await tester.scrollUntilVisible(older, 600, scrollable: list);
      await tapAndSettle(tester, env, older);
      await tester.scrollUntilVisible(find.text('Alert 59'), 600, scrollable: list);
      expect(older, findsNothing, reason: 'the last page was not full');

      final repository = env.container(tester).read(notificationRepositoryProvider);
      await env.resolve(tester, repository.refresh());
      expect(await env.resolve(tester, env.db.select(env.db.cachedNotifications).get()), hasLength(60));
      await env.dispose(tester);
    });

    testWidgets('mark all as read', (tester) async {
      final env = jobsEnv();
      env.server!.notifications = [notificationJson('n1'), notificationJson('n2', title: 'Another')];
      await env.pumpScreen(tester, const AlertsScreen());
      await tapAndSettle(tester, env, find.byKey(const Key('alerts.readAll')));
      expect(find.byKey(const Key('alerts.readAll')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('offline: saved alerts with their age and the paused uploads', (tester) async {
      final env = jobsEnv();
      env.server!.notifications = [notificationJson('n1')];
      await env.pumpScreen(tester, const AlertsScreen());
      goOffline(env);
      await tester.drag(find.text('Battery serials returned'), const Offset(0, 400));
      await env.settle(tester, pumps: 60);
      expect(find.text('Battery serials returned'), findsOneWidget);
      expect(find.textContaining('updated 09:05 AEDT'), findsOneWidget);
      await env.dispose(tester);

      final offline = jobsEnv(online: false);
      await offline.seedPackage();
      await offline.pumpScreen(tester, const AlertsScreen());
      expect(find.text("You're offline"), findsOneWidget);
      await keepPhoto(tester, offline, 'ARR-02');
      expect(find.byKey(const Key('alerts.paused')), findsOneWidget);
      await tapAndSettle(tester, offline, find.byKey(const Key('alerts.paused')));
      expect(offline.pushed, [Routes.sync]);
      await offline.dispose(tester);
    });

    testWidgets('a server error offers a retry', (tester) async {
      final env = jobsEnv();
      env.server!.override = (r) => r.path == '/field/notifications' ? FakeResponse.error(500, 'INTERNAL') : null;
      await env.pumpScreen(tester, const AlertsScreen());
      expect(find.text("Couldn't load alerts."), findsOneWidget);
      env.server!
        ..override = null
        ..notifications = [notificationJson('n1')];
      await tapAndSettle(tester, env, find.text('Retry'));
      expect(find.text('Battery serials returned'), findsOneWidget);
      await env.dispose(tester);
    });
  });

  group('M24 my profile', () {
    testWidgets('shows each credential with its state, and keeps the saved copy offline', (tester) async {
      final env = jobsEnv();
      env.server!.profile = profileJson(credentials: [
        credentialJson(),
        credentialJson(id: 'credential-2', typeLabel: 'Electrical licence', status: 'expiring', validTo: '2027-01-04'),
        credentialJson(id: 'credential-3', typeLabel: 'White card', status: 'pending', validTo: null),
      ]);
      await env.pumpScreen(tester, const ProfileScreen());
      expect(find.text('Verified'), findsOneWidget);
      expect(find.text('Expires soon'), findsOneWidget);
      expect(find.text('Pending verification'), findsOneWidget);
      expect(find.text('18 Sep 2027'), findsOneWidget);
      goOffline(env);
      await env.pumpScreen(tester, const ProfileScreen());
      expect(find.text('Electrical licence'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('says when the role needs no credential', (tester) async {
      final env = jobsEnv();
      env.server!.profile =
          profileJson(credentials: [], credentialsRequired: false, credentialStatus: 'not_applicable');
      await env.pumpScreen(tester, const ProfileScreen());
      expect(find.text('No credentials required for your role'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('links to security, sync, permissions and help', (tester) async {
      for (final (key, route) in [
        ('profile.sync', Routes.sync),
        ('profile.permissions', Routes.permissionsFromProfile),
        ('profile.help', Routes.help),
      ]) {
        final env = jobsEnv();
        await env.pumpScreen(tester, const ProfileScreen());
        if (key == 'profile.sync') await saveScreenshot(tester, 'M24');
        await tapAndSettle(tester, env, find.byKey(Key(key)));
        expect(env.pushed, [route]);
        await env.dispose(tester);
      }
      final env = jobsEnv();
      await env.pumpScreen(tester, const ProfileScreen());
      await tapAndSettle(tester, env, find.byKey(const Key('profile.security')));
      expect(find.byType(SecurityScreen), findsOneWidget);
      await env.dispose(tester);
    });

    const oldPassword = 'Old-test-value-1';
    const newPassword = 'Sunny-Roof-Test-42';

    Future<void> fill(WidgetTester tester, {String confirm = newPassword}) async {
      for (final (key, text) in [
        ('security.current', oldPassword),
        ('security.new', newPassword),
        ('security.confirm', confirm),
      ]) {
        await tester.ensureVisible(find.byKey(Key(key)));
        await tester.enterText(find.byKey(Key(key)), text);
      }
    }

    testWidgets('changes the password', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const SecurityScreen());
      await saveScreenshot(tester, 'M24-security');
      await fill(tester);
      await tapAndSettle(tester, env, find.byKey(const Key('security.save')));
      expect(env.adapter.to('/auth/password/change').single.json, {
        'currentPassword': oldPassword,
        'newPassword': newPassword,
      });
      expect(find.text('Password changed. Your other devices were signed out.'), findsOneWidget);
      expect(find.text(newPassword), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('shows a wrong current password at its field and checks the confirmation first', (tester) async {
      final env = jobsEnv();
      env.server!.override = (r) => r.path == '/auth/password/change'
          ? FakeResponse.error(422, 'VALIDATION_FAILED', extra: {
              'fieldErrors': {
                'currentPassword': ['Your current password is incorrect.'],
              },
            })
          : null;
      await env.pumpScreen(tester, const SecurityScreen());
      await fill(tester, confirm: 'something else');
      await tapAndSettle(tester, env, find.byKey(const Key('security.save')));
      expect(env.adapter.to('/auth/password/change'), isEmpty);
      await fill(tester);
      await tapAndSettle(tester, env, find.byKey(const Key('security.save')));
      expect(find.text('Your current password is incorrect.'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('signs out other devices after a question; offline both are off', (tester) async {
      final env = jobsEnv();
      env.server!.override =
          (r) => r.path == '/auth/sessions/revoke-others' ? const FakeResponse(200, {'revoked': 2}) : null;
      await env.pumpScreen(tester, const SecurityScreen());
      await tapAndSettle(tester, env, find.byKey(const Key('security.revoke')));
      expect(env.adapter.to('/auth/sessions/revoke-others'), isEmpty);
      await tapAndSettle(tester, env, find.text('Sign out others'));
      expect(find.text('2 sessions signed out.'), findsOneWidget);
      await env.dispose(tester);

      final offline = jobsEnv(online: false);
      await offline.pumpScreen(tester, const SecurityScreen());
      expect(find.byKey(const Key('security.message')), findsOneWidget);
      await tapAndSettle(tester, offline, find.byKey(const Key('security.save')));
      expect(offline.adapter.to('/auth/password/change'), isEmpty);
      await offline.dispose(tester);
    });
  });

  group('M26 field help', () {
    testWidgets('explains GPS with the limits of the job', (tester) async {
      final env = jobsEnv();
      await env.seedPackage();
      await env.pumpScreen(tester, const HelpScreen(jobId: jobId));
      await saveScreenshot(tester, 'M26');
      for (final (key, icon) in [
        ('gps', LucideIcons.locateFixed),
        ('network', LucideIcons.wifiOff),
        ('duplicate', LucideIcons.scanBarcode),
        ('stage', LucideIcons.shieldAlert),
      ]) {
        final mark = marksIn(tester, find.byKey(Key('help.$key'))).single;
        expect((mark.tone, mark.icon), (Tone.green, icon), reason: key);
      }
      await tapAndSettle(tester, env, find.byKey(const Key('help.gps')));
      expect(find.textContaining('25 m'), findsOneWidget);
      await tapAndSettle(tester, env, find.text('Check permissions'));
      expect(env.pushed, [Routes.permissionsFromProfile]);
      await env.dispose(tester);
    });

    testWidgets('finds saved evidence online and offline', (tester) async {
      for (final (online, route) in [(true, Routes.sync), (false, Routes.offline)]) {
        final env = jobsEnv(online: online);
        await env.pumpScreen(tester, const HelpScreen());
        await tapAndSettle(tester, env, find.byKey(const Key('help.network')));
        expect(env.pushed, [route]);
        await env.dispose(tester);
      }
    });

    testWidgets('a duplicate is explained and a missing stage opens the review form', (tester) async {
      final env = jobsEnv();
      await env.seedPackage();
      await env.pumpScreen(tester, const HelpScreen(jobId: jobId));
      await tapAndSettle(tester, env, find.byKey(const Key('help.duplicate')));
      expect(find.text('No duplicate serial is recorded for SL-1048 on this device.'), findsOneWidget);
      await tester.tapAt(const Offset(180, 20));
      await env.settle(tester, pumps: 25);
      await tapAndSettle(tester, env, find.byKey(const Key('help.stage')));
      expect(env.pushed, [Routes.complianceReview(jobId)]);
      await env.dispose(tester);
    });

    testWidgets('a passed task in view is reported directly, and without a job one is chosen', (tester) async {
      final env = jobsEnv();
      final passed = taskJson('PRE-01', label: 'Site before', timeSensitive: true, stageClosedAt: '2026-12-15T00:00:00Z');
      await env.seedPackage(package: packageJson(tasks: [checkedInTask(), passed]));
      await env.pumpScreen(tester, HelpScreen(jobId: jobId, taskId: taskId('PRE-01')));
      await tapAndSettle(tester, env, find.byKey(const Key('help.stage')));
      expect(env.pushed, [Routes.complianceReview(jobId, taskId: taskId('PRE-01'))]);
      await env.dispose(tester);

      final other = jobsEnv();
      await other.pumpScreen(tester, const HelpScreen());
      await tapAndSettle(tester, other, find.byKey(const Key('help.stage')));
      await tapAndSettle(tester, other, find.text('SL-1048'));
      expect(other.pushed, [Routes.complianceReview(jobId)]);
      await other.dispose(tester);
    });

    testWidgets('a duplicate on this job opens its warning', (tester) async {
      final env = jobsEnv();
      await env.seedPackage();
      await env.pumpScreen(tester, const HelpScreen(jobId: jobId));
      final frame = await keepTakenSerial(tester, env, 'BAT-03', 'DUP-000000001');
      await tapAndSettle(tester, env, find.byKey(const Key('help.duplicate')));
      expect(env.pushed, [Routes.duplicate(jobId, taskId('BAT-03'), frame.id)]);
      await env.dispose(tester);
    });

    testWidgets('without a job the contacts ask which one', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const HelpScreen());
      await tapAndSettle(tester, env, find.byKey(const Key('help.contacts')));
      expect(find.text('Choose a job first'), findsOneWidget);
      await tapAndSettle(tester, env, find.text('SL-1048'));
      expect(env.pushed, [Routes.contacts(jobId)]);
      await env.dispose(tester);
    });
  });

  group('M13 sync centre', () {
    testWidgets('low storage and the way to offline mode are shown', (tester) async {
      final env = jobsEnv(online: false)..storage.free = 50 * 1000 * 1000;
      await env.seedPackage();
      await env.pumpScreen(tester, const SyncCentreScreen());
      expect(find.byKey(const Key('storage.full')), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('sync.offline')));
      expect(env.pushed, [Routes.offline]);
      await env.dispose(tester);
    });

    testWidgets('a row shows the capture time of the site and retries one item', (tester) async {
      final env = jobsEnv();
      final queue = SyncQueue(env.db, clock: () => env.clock());
      final id = await queue.enqueue(
        userId: 'user-1',
        companyId: 'company-1',
        draft: QueueItemDraft(
          kind: QueueKinds.deviceUpdate,
          label: 'Device permissions',
          method: 'PUT',
          path: '/auth/device',
          capturedAt: morning(),
        ),
      );
      await queue.markFailed(id, code: 'E', message: 'Server busy', nextAttemptAt: env.clock().add(const Duration(minutes: 10)));
      await env.pumpScreen(tester, const SyncCentreScreen());
      expect(find.textContaining('Captured 09:05'), findsOneWidget);
      await saveScreenshot(tester, 'M13');
      await tapAndSettle(tester, env, find.text('Device permissions'));
      expect(find.text('Server busy'), findsWidgets);
      await tapAndSettle(tester, env, find.byKey(const Key('sync.retryItem')));
      expect(env.adapter.to('/auth/device'), hasLength(1));
      await env.dispose(tester);
    });
  });

  group('M13 for one job and its ways forward', () {
    Future<String> add(
      TestEnv env,
      WidgetTester tester, {
      required String kind,
      required String label,
      String? job = jobId,
      String? task,
      ({String code, String message})? refused,
    }) async {
      final queue = SyncQueue(env.db, clock: () => env.clock());
      final id = await env.resolve(
        tester,
        queue.enqueue(
          userId: 'user-1',
          companyId: 'company-1',
          draft: QueueItemDraft(kind: kind, label: label, method: 'POST', path: '/x', jobId: job, taskId: task),
        ),
      );
      if (refused != null) {
        await env.resolve(tester, queue.markHeld(id, code: refused.code, message: refused.message));
      }
      await env.settle(tester);
      return id;
    }

    testWidgets('lists the items of the job only', (tester) async {
      final env = jobsEnv(online: false);
      await env.seedPackage();
      await env.pumpScreen(tester, const SyncCentreScreen(jobId: jobId));
      await add(env, tester, kind: QueueKinds.asset, label: 'Property photo');
      await add(env, tester, kind: QueueKinds.asset, label: 'Elsewhere', job: 'other-job');
      expect(find.text('Property photo'), findsOneWidget);
      expect(find.text('Elsewhere'), findsNothing);
      expect(find.text('1 item waiting'), findsOneWidget);
      await env.dispose(tester);
    });

    const refused = (code: 'VALIDATION_FAILED', message: 'Refused.');
    for (final (kind, refusal, route) in <(String, ({String code, String message})?, String Function(String id))>[
      (QueueKinds.complianceHold, refused, (id) => Routes.evidenceOnHold(jobId, id)),
      (QueueKinds.signatureIssue, null, (id) => Routes.evidenceOnHold(jobId, id)),
      (QueueKinds.document, refused, (_) => Routes.uploadDocument(jobId, taskId('ARR-02'))),
      (QueueKinds.document, null, (id) => Routes.submissionReceipt(jobId, id)),
    ]) {
      testWidgets('$kind ${refusal == null ? 'waiting' : 'refused'} opens its own screen', (tester) async {
        final env = jobsEnv(online: false);
        await env.seedPackage();
        await env.pumpScreen(tester, const SyncCentreScreen());
        final id = await add(env, tester, kind: kind, label: 'The item', task: taskId('ARR-02'), refused: refusal);
        await tapAndSettle(tester, env, find.text('The item'));
        await tapAndSettle(tester, env, find.byKey(const Key('sync.openOwn')));
        expect(env.pushed, [route(id)]);
        await env.dispose(tester);
      });
    }

    testWidgets('an original that is gone is reported, a returned task opens its request', (tester) async {
      final env = jobsEnv(online: false);
      await env.seedPackage();
      await env.pumpScreen(tester, const SyncCentreScreen());
      await add(
        env,
        tester,
        kind: QueueKinds.asset,
        label: 'Lost photo',
        task: taskId('ARR-02'),
        refused: (code: 'ORIGINAL_MISSING', message: 'The file is gone.'),
      );
      await tapAndSettle(tester, env, find.text('Lost photo'));
      expect(find.byKey(const Key('sync.resend')), findsNothing);
      await tapAndSettle(tester, env, find.byKey(const Key('sync.reportLost')));
      expect(env.pushed, [Routes.complianceReview(jobId, taskId: taskId('ARR-02'), reason: 'original_unavailable')]);
      await env.dispose(tester);

      final returned = jobsEnv(online: false);
      await returned.seedPackage(
        package: packageJson(tasks: [
          checkedInTask(),
          taskJson('ARR-02', label: 'Property photo', status: 'returned', openIssue: issueRefJson()),
        ]),
      );
      await returned.pumpScreen(tester, const SyncCentreScreen());
      await add(returned, tester, kind: QueueKinds.asset, label: 'New photo', task: taskId('ARR-02'), refused: refused);
      await tapAndSettle(tester, returned, find.text('New photo'));
      await tapAndSettle(tester, returned, find.text('Open correction request'));
      expect(returned.pushed, [Routes.correction(jobId, issueRefJson()['issueId']! as String)]);
      await returned.dispose(tester);
    });
  });

  group('M13 refused and received items', () {
    Future<void> refusedPhoto(WidgetTester tester, TestEnv env) async {
      await env.seedPackage();
      await env.pumpScreen(tester, const SyncCentreScreen());
      env.server!.override = (r) => r.method == 'POST' && r.path.endsWith('/assets')
          ? FakeResponse.error(409, 'STAGE_CLOSED', message: 'This stage is closed.')
          : null;
      await keepPhoto(tester, env, 'ARR-02');
      await env.resolve(tester, env.container(tester).read(syncControllerProvider.notifier).kick(), maxPumps: 600);
      await env.settle(tester);
    }

    testWidgets('a refused photo says why and can be sent again', (tester) async {
      final env = jobsEnv(package: packageJson(tasks: [checkedInTask(), ...defaultTasks().skip(1)]));
      await refusedPhoto(tester, env);
      expect(find.byKey(const Key('sync.refused')), findsOneWidget);
      expect(find.text('Not received'), findsOneWidget);
      expect(find.text('Held for review'), findsNothing);
      await tapAndSettle(tester, env, find.text('Property photo').first);
      expect(find.byKey(const Key('sync.itemRefused')), findsOneWidget);
      expect(find.text('This stage is closed.'), findsOneWidget);
      await saveScreenshot(tester, 'M13_refused');

      env.server!.override = null;
      await tapAndSettle(tester, env, find.byKey(const Key('sync.resend')));
      await env.settle(tester, pumps: 60);
      expect(env.server!.assets, hasLength(1));
      expect(find.byKey(const Key('sync.itemRefused')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('a refused photo can be taken again or asked about', (tester) async {
      for (final (key, location) in [
        ('sync.captureAgain', Routes.camera(jobId, taskId('ARR-02'), slotId: slotId('ARR-02', 1))),
        ('sync.contacts', Routes.contacts(jobId)),
      ]) {
        final env = jobsEnv(package: packageJson(tasks: [checkedInTask(), ...defaultTasks().skip(1)]));
        await refusedPhoto(tester, env);
        await tapAndSettle(tester, env, find.text('Property photo').first);
        await tapAndSettle(tester, env, find.byKey(Key(key)));
        expect(env.pushed, [location]);
        await env.dispose(tester);
      }
    });

    testWidgets('the review of a refused photo gives the reason and a retake', (tester) async {
      final env = jobsEnv(package: packageJson(tasks: [checkedInTask(), ...defaultTasks().skip(1)]));
      await refusedPhoto(tester, env);
      final id = (await env.resolve(tester, env.db.select(env.db.localCaptures).get())).single.id;
      await env.pumpScreen(tester, EvidenceReviewScreen(jobId: jobId, captureId: id), size: const Size(375, 1600));
      await env.settle(tester, pumps: 25);
      expect(find.text('The office has not received this photo. This stage is closed.'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(const Key('review.retake')));
      expect(env.pushed, [Routes.camera(jobId, taskId('ARR-02'), slotId: slotId('ARR-02', 1))]);
      await env.dispose(tester);
    });

    testWidgets('a photo the office keeps for review is not called refused', (tester) async {
      final env = jobsEnv();
      await env.seedPackage();
      env.server!.restrictAssets = 'outside_radius';
      await env.pumpScreen(tester, const SyncCentreScreen());
      await keepPhoto(tester, env, 'ARR-02');
      await env.resolve(tester, env.container(tester).read(syncControllerProvider.notifier).kick(), maxPumps: 600);
      await env.settle(tester);
      expect(find.byKey(const Key('sync.refused')), findsNothing);
      await tapAndSettle(tester, env, find.textContaining('Show '));
      await tapAndSettle(tester, env, find.text('Property photo').first);
      expect(find.byKey(const Key('sync.itemHeld')), findsOneWidget);
      expect(find.byKey(const Key('sync.resend')), findsNothing);
      await env.dispose(tester);
    });

    testWidgets('a lost original is not offered for sending again', (tester) async {
      final env = jobsEnv();
      final queue = SyncQueue(env.db, clock: () => env.clock());
      final id = await queue.enqueue(
        userId: 'user-1',
        companyId: 'company-1',
        draft: const QueueItemDraft(kind: QueueKinds.asset, label: 'Property photo', method: 'POST', path: '/x'),
      );
      await queue.markHeld(id, code: 'ORIGINAL_MISSING', message: 'The original is no longer on this device.');
      await env.pumpScreen(tester, const SyncCentreScreen());
      await tapAndSettle(tester, env, find.text('Property photo'));
      expect(find.textContaining('Contact your office.'), findsOneWidget);
      expect(find.byKey(const Key('sync.resend')), findsNothing);
      await env.dispose(tester);
    });
  });

  testWidgets('M13 a photo shows its original and the frozen position', (tester) async {
    final env = jobsEnv(online: false);
    await env.seedPackage();
    await env.pumpScreen(tester, const SyncCentreScreen());
    await keepPhoto(tester, env, 'ARR-02');
    await tapAndSettle(tester, env, find.text('Property photo').first);
    expect(find.byType(OriginalPhoto), findsOneWidget);
    expect(find.textContaining(RegExp(r'^1[89] m from site$')), findsOneWidget);
    expect(find.textContaining('±'), findsOneWidget);
    await env.dispose(tester);
  });

  testWidgets('M13 a position without its accuracy is not called No GPS', (tester) async {
    final env = jobsEnv(online: false);
    await env.seedPackage(package: packageJson(job: jobJson(withPin: false)));
    await env.pumpScreen(tester, const SyncCentreScreen());
    await keepPhoto(tester, env, 'ARR-02', accuracyM: null);
    await tapAndSettle(tester, env, find.text('Property photo').first);
    expect(find.text('No site pin'), findsOneWidget);
    expect(find.text('Not known'), findsOneWidget);
    expect(find.textContaining('No GPS'), findsNothing);
    await env.dispose(tester);
  });

  group('M31 offline mode', () {
    testWidgets('lists what is saved, stays honest on a failed retry, then uploads', (tester) async {
      final env = jobsEnv(online: false);
      await env.seedPackage();
      await env.pumpScreen(tester, const OfflineScreen());
      expect(find.text('Nothing waiting'), findsOneWidget);
      await keepPhoto(tester, env, 'ARR-02');
      expect(find.text('1 original saved'), findsOneWidget);
      expect(find.textContaining(RegExp('09:05 • 1[89] m from site')), findsOneWidget);
      expect(find.text('Submission paused'), findsOneWidget);
      await saveScreenshot(tester, 'M31');

      await tapAndSettle(tester, env, find.byKey(const Key('offline.retry')));
      expect(find.text('Still offline. Your files are safe on this device.'), findsOneWidget);
      expect(env.pushed, isEmpty);

      goOnline(env);
      await env.settle(tester);
      expect(find.text('Back online'), findsOneWidget);
      expect(find.text('Submission paused'), findsNothing);
      await tapAndSettle(tester, env, find.byKey(const Key('offline.openSync')));
      expect(env.pushed, [Routes.sync]);
      await env.dispose(tester);
    });

    testWidgets('what waits for a refused item needs attention, not a retry', (tester) async {
      final env = jobsEnv(online: false);
      await env.pumpScreen(tester, const OfflineScreen());
      final queue = SyncQueue(env.db, clock: () => env.clock());
      Future<String> add(String kind, String label, [List<QueueAfter> after = const []]) => env.resolve(
            tester,
            queue.enqueue(
              userId: 'user-1',
              companyId: 'company-1',
              draft: QueueItemDraft(
                kind: kind,
                label: label,
                method: 'POST',
                path: '/x',
                after: after,
                capturedAt: morning(),
              ),
            ),
          );
      final photo = await add(QueueKinds.asset, 'Label photo');
      await add(QueueKinds.serial, 'Panel 1', [QueueAfter(photo)]);
      await add(QueueKinds.serial, 'Panel 2', [QueueAfter.soft(photo)]);
      await env.resolve(tester, queue.markHeld(photo, code: 'STAGE_CLOSED', message: 'This stage is closed.'));
      await env.settle(tester);
      expect(await env.resolve(tester, queue.watchBlocked('user-1').first), hasLength(1));
      expect(find.textContaining('2 items need attention'), findsOneWidget);
      expect(env.container(tester).read(queueSummaryProvider).held, 2);
      await env.dispose(tester);
    });

    Future<String> queued(TestEnv env, WidgetTester tester, String label) => env.resolve(
          tester,
          SyncQueue(env.db, clock: () => env.clock()).enqueue(
            userId: 'user-1',
            companyId: 'company-1',
            draft: QueueItemDraft(kind: QueueKinds.asset, label: label, method: 'POST', path: '/x', capturedAt: morning()),
          ),
        );
    Future<void> refuse(TestEnv env, WidgetTester tester, String id) => env.resolve(
          tester,
          SyncQueue(env.db, clock: () => env.clock()).markHeld(id, code: 'STAGE_CLOSED', message: 'This stage is closed.'),
        );
    Future<void> fail(TestEnv env, WidgetTester tester, String id) => env.resolve(
          tester,
          SyncQueue(env.db, clock: () => env.clock())
              .markFailed(id, code: 'E', message: 'Server busy', nextAttemptAt: env.clock().add(const Duration(minutes: 10))),
        );

    testWidgets('offline, a refused item is not promised a retry', (tester) async {
      final env = jobsEnv(online: false);
      await env.pumpScreen(tester, const OfflineScreen());
      await refuse(env, tester, await queued(env, tester, 'Meter photo'));
      await env.settle(tester);
      expect(find.text('1 item needs attention'), findsOneWidget);
      expect(find.textContaining('will retry'), findsNothing);
      expect(find.text('Not received'), findsOneWidget);

      await queued(env, tester, 'Property photo');
      await env.settle(tester);
      expect(find.text('1 original saved'), findsOneWidget);
      expect(
        find.text('The app will retry after reconnecting. 1 item needs attention in the Sync centre.'),
        findsOneWidget,
      );
      await env.dispose(tester);
    });

    testWidgets('online, a failed upload is not called uploading', (tester) async {
      final env = jobsEnv();
      await env.pumpScreen(tester, const OfflineScreen());
      await fail(env, tester, await queued(env, tester, 'Meter photo'));
      await env.settle(tester);
      expect(find.text('1 upload needs retry'), findsOneWidget);
      expect(find.textContaining('Uploading'), findsNothing);

      await queued(env, tester, 'Property photo');
      await env.settle(tester);
      expect(find.text('Uploading 1 original'), findsOneWidget);
      expect(find.text('1 upload needs retry. See the reason in the Sync centre.'), findsOneWidget);
      await env.dispose(tester);
    });

    testWidgets('a photo without a fix says No GPS and opens its original', (tester) async {
      final env = jobsEnv(online: false);
      await env.seedPackage();
      await env.pumpScreen(tester, const OfflineScreen());
      final photo = await keepPhoto(tester, env, 'ARR-02', withFix: false);
      expect(find.textContaining('No GPS'), findsOneWidget);
      await tapAndSettle(tester, env, find.byKey(Key('saved.${photo.id}')));
      expect(env.pushed, [Routes.review(jobId, photo.id)]);
      await env.dispose(tester);
    });

    testWidgets('the link of the sync centre opens it with a connection too', (tester) async {
      final env = jobsEnv();
      await env.seedPackage();
      await env.pumpApp(tester, location: Routes.sync);
      await tapAndSettle(tester, env, find.byKey(const Key('sync.offline')));
      expect(find.byType(OfflineScreen), findsOneWidget);
      expect(find.text('Online'), findsOneWidget);
      expect(find.text('Back online'), findsNothing);
      expect(find.byKey(const Key('offline.openSync')), findsOneWidget);
      await env.dispose(tester);
    });
  });

  testWidgets('every screen of this feature is reachable in the app', (tester) async {
    final env = jobsEnv();
    await env.seedPackage();
    await env.pumpApp(tester, location: Routes.job(jobId));
    expect(find.byType(JobScreen), findsOneWidget);
    await env.dispose(tester);
  });

  for (final (name, screen, online) in <(String, Widget, bool)>[
    ('M33', const ContactsScreen(jobId: jobId), true),
    ('M24', const ProfileScreen(), true),
    ('M24 security', const SecurityScreen(), true),
    ('M26', const HelpScreen(jobId: jobId), true),
    ('M31', const OfflineScreen(), false),
    ('M13 offline', const SyncCentreScreen(), false),
  ]) {
    testWidgets('$name fits a small phone at 200% text', (tester) async {
      final env = jobsEnv(online: online);
      await env.seedPackage();
      await env.pumpScreen(tester, screen, size: smallPhone, textScale: 2);
      if (!online) await keepPhoto(tester, env, 'ARR-02');
      expect(tester.takeException(), isNull);
      await env.dispose(tester);
    });
  }
}
