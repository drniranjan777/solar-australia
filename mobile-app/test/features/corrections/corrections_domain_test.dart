import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/routing/routes.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/user_scope.dart';
import 'package:solara_field/core/issues/issue_models.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/time/site_time.dart';
import 'package:solara_field/features/corrections/application/corrections_providers.dart';
import 'package:solara_field/features/corrections/application/set_aside_service.dart';
import 'package:solara_field/features/corrections/domain/correction_copy.dart';
import 'package:solara_field/features/corrections/domain/correction_path.dart';
import 'package:solara_field/features/corrections/domain/set_aside.dart';

import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../jobs/jobs_harness.dart';
import 'corrections_harness.dart';

void main() {
  group('copy', () {
    final time = SiteTime('Australia/Sydney');
    final now = DateTime.utc(2026, 12, 16, 22, 5);

    test('due dates follow the day of the site', () {
      expect(dueText(DateTime.utc(2026, 12, 17, 3, 30), now, time), (label: 'Due today', value: '14:30 AEDT'));
      expect(dueText(DateTime.utc(2026, 12, 17, 14), now, time).label, 'Due tomorrow');
      expect(dueText(DateTime.utc(2026, 12, 20), now, time).label, 'Due');
    });

    test('labels inside sentences keep model names', () {
      expect(inSentence('Module 06'), 'module 06');
      expect(inSentence('SH10RT label'), 'SH10RT label');
      expect(missingTitle(1, serials: true), 'One serial still missing');
      expect(allReceivedTitle(6, serials: true), 'All six serials received');
      expect(allReceivedTitle(1, serials: false), 'Photo received');
    });

    test('a note is needed only where evidence changed, and is never too short', () {
      expect(resubmitNoteError('', required: false), isNull);
      expect(resubmitNoteError(' ', required: true), isNotNull);
      expect(resubmitNoteError('short', required: false), isNotNull);
      expect(resubmitNoteError('Long enough now', required: true), isNull);
    });

    test('a lost connection is not shown as a refusal', () {
      expect(resubmitProblem(ApiError.offline()).title, 'No answer from the office');
    });
  });

  test('the review link carries only what is known', () {
    expect(Uri.parse(Routes.complianceReview(jobId)).queryParameters, isEmpty);
    final uri = Uri.parse(Routes.complianceReview(jobId, taskId: 't', issueId: 'i', reason: 'stage_missed'));
    expect(uri.queryParameters, {'task': 't', 'reason': 'stage_missed', 'issue': 'i'});
    expect(escalationLocation(FieldIssue.fromJson(photoIssue())), contains('issue=issue-1'));
  });

  group('set aside', () {
    late TestEnv env;
    late ProviderContainer container;

    setUp(() async {
      env = TestEnv()..clock = morning;
      env.useServer();
      container = await env.signedInContainer();
      env.server!.packages[jobId] = packageJson();
      await env.seedPackage(package: packageJson());
    });

    Future<LocalEvidence> evidence() => LocalEvidenceStore(env.db).loadJob(TestEnv.scope, jobId);

    Future<CaptureRecord> photo() async {
      final package = (await JobPackageStore(env.db).load(TestEnv.scope, jobId))!.package;
      final task = package.task(taskId('ARR-02'))!;
      final target = CaptureTarget(package: package, task: task, slot: task.slots.single);
      final service = container.read(captureServiceProvider);
      final record = await service.capture(
        target: target,
        camera: await env.camera.open(target.defaultFacing),
        location: null,
      );
      await service.accept(record.id);
      return record;
    }

    test('the only record of a slot cannot be set aside', () async {
      env.server!.override = refuseAssets;
      final refused = await photo();
      await env.syncNow(container);
      expect(setAsideOptions(await evidence()), isEmpty);
      expect(await container.read(setAsideServiceProvider).setAside(jobId, refused.id), isFalse);
      final queue = await env.db.select(env.db.captureQueueItems).get();
      expect(queue.map((i) => i.id), contains(refused.id));
    });

    test('a replaced one leaves the queue; original, details and an audit entry stay', () async {
      env.server!.override = refuseAssets;
      final refused = await photo();
      await env.syncNow(container);
      final before = await (env.db.select(env.db.localCaptures)..where((c) => c.id.equals(refused.id))).getSingle();
      env.server!.override = null;
      env.clock = () => morning().add(const Duration(minutes: 3));
      final replacement = await photo();
      await env.syncNow(container);
      expect(setAsideOptions(await evidence()).single.id, refused.id);

      final service = container.read(setAsideServiceProvider);
      expect(await service.setAside(jobId, replacement.id), isFalse, reason: 'the server has it');
      expect(await service.setAside(jobId, refused.id), isTrue);
      expect(await service.setAside(jobId, refused.id), isFalse);

      final after = await (env.db.select(env.db.localCaptures)..where((c) => c.id.equals(refused.id))).getSingle();
      expect((after.fileName, after.sha256, after.metadataJson, after.capturedAt),
          (before.fileName, before.sha256, before.metadataJson, before.capturedAt));
      expect(env.vault.files, contains(after.fileName));
      final log = await (env.db.select(env.db.syncLog)..where((l) => l.event.equals(SetAsideService.logEvent))).get();
      expect((log.single.queueItemId, log.single.code), (refused.id, 'VALIDATION_FAILED'));

      await env.syncNow(container, ignoreBackoff: true);
      final event = env.server!.captureEvents.single;
      expect((event['clientAssetId'], event['type'], event['sha256']), (refused.id, 'discarded', before.sha256));
    });

    test('a replacement that is refused as well takes nothing aside', () async {
      env.server!.override = refuseAssets;
      final first = await photo();
      await env.syncNow(container);
      env.clock = () => morning().add(const Duration(minutes: 3));
      await photo();
      await env.syncNow(container);
      expect(setAsideOptions(await evidence()), isEmpty);
      expect(await container.read(setAsideServiceProvider).setAside(jobId, first.id), isFalse);
    });

    test('another user cannot set it aside', () async {
      env.server!.override = refuseAssets;
      final refused = await photo();
      await env.syncNow(container);
      env.server!.override = null;
      await photo();
      final colleague = SetAsideService(
        scope: UserScope(userId: 'user-2', companyId: TestEnv.scope.companyId),
        db: env.db,
        queue: container.read(syncQueueProvider),
        clock: env.clock,
        appVersion: '1.0.0',
      );
      expect(await colleague.setAside(jobId, refused.id), isFalse);
    });
  });
}
