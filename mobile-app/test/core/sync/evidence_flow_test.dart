import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/capture/check_in_service.dart';
import 'package:solara_field/core/capture/local_work_store.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/field/field_api.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/core/field/user_scope.dart';
import 'package:solara_field/core/issues/issue_providers.dart';
import 'package:solara_field/core/issues/report_service.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/core/time/server_clock.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../features/corrections/corrections_harness.dart' show returnedPackage;

/// Capture, check-in and serial services together with the queue, handlers and
/// an in-memory field API.
void main() {
  late TestEnv env;
  late FakeFieldServer server;
  late ProviderContainer container;
  late JobPackage package;

  Future<void> start({int? partSize}) async {
    env = TestEnv();
    server = env.useServer(partSize: partSize);
    await env.seedPackage();
    container = await env.signedInContainer();
    package = (await JobPackageStore(env.db).load(TestEnv.scope, jobId))!.package;
  }

  setUp(start);

  CaptureService captures() => container.read(captureServiceProvider);
  CheckInService arrivals() => container.read(checkInServiceProvider);
  LocationSnapshot near() => LocationSnapshot(access: LocationAccess.granted, reading: reading());

  CaptureTarget target(String code, [int slot = 1]) {
    final task = package.task(taskId(code))!;
    return CaptureTarget(package: package, task: task, slot: task.slots[slot - 1]);
  }

  Future<CaptureRecord> shoot(CaptureTarget target, {LocationSnapshot? location}) async {
    final camera = await env.camera.open(target.defaultFacing);
    return captures().capture(target: target, camera: camera, location: location ?? near());
  }

  Future<JobView> view() async => buildJobView(
        (await JobPackageStore(env.db).load(TestEnv.scope, jobId))!,
        await LocalEvidenceStore(env.db).loadJob(TestEnv.scope, jobId),
      );

  Future<List<QueueItem>> queue([String? kind]) async {
    final items = await env.db.select(env.db.captureQueueItems).get();
    return [for (final i in items) if (kind == null || i.kind == kind) i];
  }

  Future<QueueItem> item(String id) async => (await container.read(syncQueueProvider).findById(id))!;

  group('shutter', () {
    test('freezes the metadata of the moment and encrypts the original', () async {
      container.read(serverClockProvider).observe(DateTime.now().toUtc().subtract(const Duration(seconds: 90)));
      final record = await shoot(target('ARR-02'));
      final meta = record.metadata;

      expect(record.syncState, LocalSyncState.draft);
      expect(meta['clientAssetId'], record.id);
      expect(meta['slotId'], slotId('ARR-02', 1));
      expect((meta['kind'], meta['captureSource'], meta['cameraFacing']), ('photo', 'in_app_camera', 'rear'));
      expect((meta['width'], meta['height']), (16, 12));
      expect(meta['clockDriftS'], closeTo(90, 1));
      expect(meta['sitePinVersion'], 2);
      expect(meta['connectivity'], 'online');
      expect(record.distanceM, closeTo(18.5, 0.05));
      expect(record.accuracyM, 6);
      expect(record.row.sha256, hasLength(64));
      expect(await captures().readOriginal(record.id), testJpeg);
      expect(await queue(), isEmpty, reason: 'nothing is sent before the user accepts the photo');
    });

    test('a missing fix is recorded as missing', () async {
      final record = await shoot(target('ARR-02'), location: const LocationSnapshot(access: LocationAccess.denied));
      expect(record.metadata.containsKey('fix'), isTrue);
      expect(record.metadata['fix'], isNull);
      expect(record.metadata['locationPermission'], 'denied');
      expect(record.distanceM, isNull);
      expect(record.metadata.containsKey('clockDriftS'), isFalse, reason: 'unknown drift is not guessed');
    });

    test('frozen columns cannot be changed, not even by the app', () async {
      final record = await shoot(target('ARR-02'));
      for (final change in ["metadata_json = '{}'", "sha256 = 'x'", 'captured_at = 0', "user_id = 'other'"]) {
        await expectLater(
          env.db.customStatement('UPDATE local_captures SET $change WHERE id = ?', [record.id]),
          throwsA(anything),
          reason: change,
        );
      }
    });

    test('a full device refuses before the camera is used', () async {
      env.storage.free = 50 * 1000 * 1000;
      await expectLater(
        shoot(target('ARR-02')),
        throwsA(isA<CaptureException>().having((e) => e.failure, 'failure', CaptureFailure.storageFull)),
      );
      expect(env.camera.last.pictures, 0);
    });

    test('a capture that cannot be stored leaves nothing behind', () async {
      await env.db.customStatement('DROP TABLE local_captures');
      await expectLater(
        shoot(target('ARR-02')),
        throwsA(isA<CaptureException>().having((e) => e.failure, 'failure', CaptureFailure.notSaved)),
      );
      expect(env.vault.files, isEmpty);
    });

    test('another user on this phone cannot see or use it', () async {
      final record = await shoot(target('ARR-02'));
      final other = CaptureService(
        scope: const UserScope(userId: 'user-2', companyId: 'company-1'),
        db: env.db,
        queue: container.read(syncQueueProvider),
        vault: env.vault,
        storage: env.storage,
        serverClock: ServerClock(),
        network: env.network,
        clock: DateTime.now,
        appVersion: '1',
      );
      expect(await other.readOriginal(record.id), isNull);
      await expectLater(other.accept(record.id), throwsStateError);
      await expectLater(other.discard(record.id, DiscardReason.retake), throwsStateError);
    });
  });

  group('upload', () {
    test('use photo, upload, register and submit the attempt', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      expect((await view()).taskByCode('ARR-02')!.slots.single.status, SlotStatus.queued);

      final report = await env.syncNow(container);
      expect((report.synced, report.failed, report.held), (3, 0, 0));
      expect(report.syncedJobIds, {jobId});
      expect(server.assets[record.id]!['sha256'], record.row.sha256);
      expect(server.assets[record.id]!['uploadId'], 'upload-1');
      expect(server.submitted, hasLength(1));
      final after = await view();
      expect(after.taskByCode('ARR-02')!.slots.single.status, SlotStatus.received);
      expect(after.taskByCode('ARR-02')!.slots.single.capture!.row.reference, 'EV-1');
      expect((await item(record.id)).progress, 1);
    });

    test('works offline and sends later with the original time', () async {
      env.network.online = false;
      server.override = (_) => const FakeResponse.offline();
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      final stopped = await env.syncNow(container);
      expect(stopped.stoppedOffline, isTrue);
      expect((await item(record.id)).state, QueueItemState.queued);

      server.override = null;
      env.network.online = true;
      await env.syncNow(container);
      expect(server.assets[record.id]!['deviceCapturedAt'], record.metadata['deviceCapturedAt']);
      expect(server.assets[record.id]!['connectivity'], 'offline');
    });

    test('a resumed multipart upload sends only the missing parts', () async {
      await start(partSize: 300);
      env.camera.image = Uint8List.fromList([...testJpeg, ...List.generate(400, (i) => i % 256)]);
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);

      // The app is killed after the first part.
      var puts = 0;
      server.override = (r) => r.method == 'PUT' && ++puts == 2 ? const FakeResponse.offline() : null;
      await env.syncNow(container);
      final interrupted = await item(record.id);
      expect(interrupted.uploadId, 'upload-1');
      final parts = await container.read(syncQueueProvider).uploadParts(record.id);
      expect(parts.where((p) => p.state == UploadPartState.uploaded).map((p) => p.partNumber), [1]);

      server.override = null;
      env.adapter.requests.clear();
      await env.syncNow(container, ignoreBackoff: true);
      final sent = env.adapter.requests.where((r) => r.method == 'PUT').map((r) => r.uri.pathSegments.last);
      expect(sent, isNot(contains('1')));
      expect(server.uploads, hasLength(1));
      expect(server.uploads['upload-1']!.status, 'verified');
      expect(server.assets, contains(record.id));
    });

    group('an upload session that ended while the phone was offline', () {
      /// A multipart upload stopped after its first part.
      Future<CaptureRecord> interrupted() async {
        await start(partSize: 300);
        final record = await shoot(target('ARR-02'));
        await captures().accept(record.id);
        var puts = 0;
        server.override = (r) => r.method == 'PUT' && ++puts == 2 ? const FakeResponse.offline() : null;
        await env.syncNow(container);
        server.override = null;
        expect((await item(record.id)).uploadId, 'upload-1');
        env.adapter.requests.clear();
        return record;
      }

      List<String> sentParts() =>
          [for (final r in env.adapter.requests) if (r.method == 'PUT') r.uri.pathSegments.last];

      for (final status in ['lapsed', 'expired']) {
        test('($status) is started again and the photo is sent whole', () async {
          final record = await interrupted();
          server.uploads['upload-1']!.status = status;
          final report = await env.syncNow(container, ignoreBackoff: true);
          expect((report.held, report.failed), (0, 0));
          expect(server.uploads['upload-1']!.restarts, 1);
          expect(sentParts(), contains('1'), reason: 'the server dropped the earlier parts');
          expect(server.assets[record.id]!['sha256'], record.row.sha256);
          expect(server.submitted, hasLength(1));
        });
      }

      test('(closed during the transfer) is started again in the same run', () async {
        final record = await interrupted();
        var closed = false;
        server.override = (r) {
          if (closed || !r.path.endsWith('/complete')) return null;
          closed = true;
          server.uploads['upload-1']!.status = 'expired';
          return null;
        };
        expect((await env.syncNow(container, ignoreBackoff: true)).held, 0);
        expect(server.assets.keys, [record.id]);
      });

      test('never holds the photo, even when the server does not start a new one', () async {
        final record = await interrupted();
        server.override = (r) => r.path.startsWith('/field/uploads') ? FakeResponse.error(409, 'UPLOAD_EXPIRED') : null;
        expect((await env.syncNow(container, ignoreBackoff: true)).held, 0);
        final kept = await item(record.id);
        expect((kept.state, kept.uploadId), (QueueItemState.failed, null));
        server.override = null;
        server.uploads['upload-1']!.status = 'lapsed';
        await env.syncNow(container, ignoreBackoff: true);
        expect(server.assets.keys, [record.id]);
      });

      test('releases a photo that an earlier version held for it', () async {
        final record = await interrupted();
        server.uploads['upload-1']!.status = 'lapsed';
        await container
            .read(syncQueueProvider)
            .markHeld(record.id, code: 'UPLOAD_EXPIRED', message: 'This upload has expired.');
        await env.syncNow(container);
        expect(server.assets.keys, [record.id]);
        expect(server.submitted, hasLength(1));
      });
    });

    test('signing out during a file transfer stops it before the next user signs in', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      final transferring = Completer<void>();
      server.override = (r) async {
        if (r.method != 'PUT') return null;
        if (!transferring.isCompleted) transferring.complete();
        await Completer<void>().future; // a transfer that never ends by itself
        return null;
      };
      final running = env.syncNow(container);
      await transferring.future;
      await container.read(authControllerProvider.notifier).signOut();
      expect((await running).sessionEnded, isTrue);
      expect((await item(record.id)).state, QueueItemState.queued);
      expect(container.read(syncEngineProvider).isRunning, isFalse);

      server.override = null;
      env.adapter.requests.clear();
      await container.read(sessionManagerProvider).start(
            accessToken: 'access-b',
            expiresIn: 900,
            refreshToken: 'refresh-b',
            userId: 'user-2',
            companyId: 'company-1',
            rememberMe: true,
          );
      // Not even a run started by mistake for the first user sends anything.
      expect((await env.syncNow(container)).sessionEnded, isTrue);
      expect(env.adapter.requests.where((r) => r.path.startsWith('/field/uploads')), isEmpty);
      expect(server.assets, isEmpty);
    });

    test('a session change during a file transfer never registers the photo for the new user', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      server.override = (r) async {
        if (r.method != 'PUT') return null;
        await container.read(sessionManagerProvider).start(
              accessToken: 'access-b',
              expiresIn: 900,
              refreshToken: 'refresh-b',
              userId: 'user-2',
              companyId: 'company-1',
              rememberMe: true,
            );
        return null;
      };
      final report = await env.syncNow(container);
      expect(report.sessionEnded, isTrue);
      expect(env.adapter.requests.where((r) => r.authorization == 'Bearer access-b'), isEmpty);
      expect(server.assets, isEmpty);
      expect((await item(record.id)).state, QueueItemState.queued);
      expect((await container.read(sessionManagerProvider).current())!.userId, 'user-2');
    });

    test('a refusal that is not from the API never holds evidence', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      server.override = (r) => r.path.endsWith('/assets') ? const FakeResponse(403, '<html>Blocked</html>') : null;
      final report = await env.syncNow(container);
      expect(report.held, 0);
      expect((await item(record.id)).state, QueueItemState.failed);
      server.override = null;
      await env.syncNow(container, ignoreBackoff: true);
      expect(server.assets.keys, [record.id]);
    });

    test('storage requests never carry the session token', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      await env.syncNow(container);
      final put = env.adapter.requests.singleWhere((r) => r.method == 'PUT');
      expect(put.headers.keys.map((k) => k.toLowerCase()), isNot(contains('authorization')));
    });

    test('a lost registration answer does not create a second asset', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      var lost = false;
      server.override = (r) {
        if (lost || r.method != 'POST' || !r.path.endsWith('/assets')) return null;
        lost = true;
        server.override = null;
        server.handle(r);
        return const FakeResponse.offline();
      };
      await env.syncNow(container);
      await env.syncNow(container, ignoreBackoff: true);
      expect(server.assets.keys, [record.id]);
      expect(server.uploads, hasLength(1));
      expect((await item(record.id)).state, QueueItemState.synced);
    });

    test('a checksum mismatch sends the untouched original again', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      var corrupted = false;
      server.override = (r) {
        if (corrupted || r.method != 'PUT') return null;
        corrupted = true;
        server.uploads['upload-1']!.parts[1] = Uint8List.fromList([...testJpeg]..[100] ^= 1);
        return const FakeResponse(200, null, {'etag': '"e"'});
      };
      await env.syncNow(container);
      expect(server.uploads.keys, ['upload-1', 'upload-2']);
      expect(server.uploads['upload-1']!.status, 'failed');
      expect((await item(record.id)).state, QueueItemState.synced);
      expect(await captures().readOriginal(record.id), testJpeg);
    });

    test('a changed original on the device is held, never uploaded as evidence', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      env.vault.files['${record.id}.slrv'] = Uint8List.fromList([...testJpeg]..[100] ^= 1);
      await env.syncNow(container);
      final held = await item(record.id);
      expect((held.state, held.lastErrorCode), (QueueItemState.held, 'ORIGINAL_DAMAGED'));
      expect(server.assets, isEmpty);
    });

    test('202 keeps the item visible as held for review', () async {
      server.restrictAssets = 'outside_radius';
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      await env.syncNow(container);
      final sent = await item(record.id);
      expect((sent.state, sent.reviewReason), (QueueItemState.synced, 'outside_radius'));
      expect(LocalSyncState.ofQueueItem(sent), LocalSyncState.held);
      expect((await view()).taskByCode('ARR-02')!.slots.single.status, SlotStatus.held);
    });

    test('a closed attempt continues in a new one with unchanged metadata', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      final original = record.metadata['clientAttemptId']! as String;
      server.attempts[original] = 'attempt-old';
      server.submitted.add('attempt-old');
      await env.syncNow(container);
      final asset = server.assets[record.id]!;
      expect(asset['clientAttemptId'], isNot(original));
      final stored = await LocalEvidenceStore(env.db).findCapture(TestEnv.scope, record.id);
      expect(stored!.row.attemptId, asset['clientAttemptId']);
      expect(stored.metadata['clientAttemptId'], original);
    });

    group('a correction whose attempt was closed meanwhile', () {
      Future<CaptureRecord> closedCorrection() async {
        await env.seedPackage(package: returnedPackage());
        package = (await JobPackageStore(env.db).load(TestEnv.scope, jobId))!.package;
        final record = await shoot(target('ARR-02'));
        await captures().accept(record.id);
        final original = record.metadata['clientAttemptId']! as String;
        server.attempts[original] = 'attempt-old';
        server.submitted.add('attempt-old');
        return record;
      }

      List<Map<String, Object?>> announced() => [
            for (final r in env.adapter.requests)
              if (r.method == 'POST' && r.path.endsWith('/attempts')) r.json,
          ];

      test('moves to a new attempt that still answers the request', () async {
        final record = await closedCorrection();
        await env.syncNow(container);
        final id = server.assets[record.id]!['clientAttemptId'];
        expect(id, isNot(record.metadata['clientAttemptId']));
        final opened = announced().singleWhere((b) => b['clientAttemptId'] == id);
        expect((opened['issueId'], opened['reasonText']), ('issue-1', 'New capture for AUD-79.'));
        final stored = (await container.read(localWorkStoreProvider).attempt(id! as String))!;
        expect((stored.issueId, stored.reasonText), ('issue-1', 'New capture for AUD-79.'));
      });

      test('the photo is not registered before the server knows the request', () async {
        final record = await closedCorrection();
        var refused = 0;
        server.override = (r) {
          if (!r.path.endsWith('/attempts') || r.json['clientAttemptId'] == record.metadata['clientAttemptId']) return null;
          refused++;
          return const FakeResponse.offline();
        };
        await env.syncNow(container);
        expect(refused, 1);
        expect(server.assets, isEmpty);
        server.override = null;
        await env.syncNow(container, ignoreBackoff: true);
        final id = server.assets[record.id]!['clientAttemptId'];
        expect(announced().last, containsPair('clientAttemptId', id));
        expect(announced().last, containsPair('issueId', 'issue-1'));
      });
    });

    test('a refused asset is held with its reason and the original is kept', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      server.override = (r) => r.method == 'POST' && r.path.endsWith('/assets')
          ? FakeResponse.error(409, 'STAGE_CLOSED', message: 'This stage is closed.')
          : null;
      final report = await env.syncNow(container);
      expect(report.held, 1);
      expect((await item(record.id)).lastErrorCode, 'STAGE_CLOSED');
      expect(await captures().readOriginal(record.id), isNotNull);
      // Its submission waits: the attempt is not complete on the server.
      expect(server.submitted, isEmpty);
    });
  });

  group('refused evidence', () {
    FakeResponse? Function(RecordedRequest) refuse(String end, bool Function(Map<String, Object?> body) which) =>
        (r) => r.method == 'POST' && r.path.endsWith(end) && which(r.json)
            ? FakeResponse.error(409, 'STAGE_CLOSED', message: 'This stage is closed.')
            : null;

    test('does not count as recorded, and sending it again completes the task', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      server.override = refuse('/assets', (_) => true);
      await env.syncNow(container);
      final refused = (await view()).taskByCode('ARR-02')!;
      expect(refused.slots.single.status, SlotStatus.refused);
      expect((refused.covered, refused.refused, refused.held), (0, 1, 0));
      expect(refused.nextEmptySlot, isNotNull, reason: 'the photo can be taken again');

      server.override = null;
      await captures().resend(record.id);
      await env.syncNow(container);
      expect(server.assets.keys, [record.id]);
      expect(server.submitted, hasLength(1));
      expect((await view()).taskByCode('ARR-02')!.synced, 1);
    });

    for (final raisedFirst in [false, true]) {
      test('a review of it reaches the office, asked for ${raisedFirst ? 'before' : 'after'} the refusal', () async {
        Future<String> raiseHold() => container.read(reportServiceProvider).raiseHold(
              jobId: jobId,
              jobNumber: 'SL-1048',
              taskId: taskId('ARR-02'),
              targetLabel: 'Property photo',
              reason: HoldReason.originalDamaged,
              details: 'The file on this phone is damaged.',
            );
        final record = await shoot(target('ARR-02'));
        await captures().accept(record.id);
        env.vault.files['${record.id}.slrv'] = Uint8List.fromList([...testJpeg]..[100] ^= 1);
        final early = raisedFirst ? await raiseHold() : null;
        await env.syncNow(container);
        final id = early ?? await raiseHold();
        await env.syncNow(container);
        expect((await item(record.id)).state, QueueItemState.held);
        expect((await queue(QueueKinds.attemptSubmit)).single.state, QueueItemState.queued);
        expect(server.reports.keys, [id]);
        expect((await item(id)).state, QueueItemState.synced);
      });
    }

    test('a replacement joins the waiting submission, so the rest is submitted too', () async {
      final kept = await shoot(target('BAT-03'));
      await captures().saveSerial(target: target('BAT-03'), captureId: kept.id, value: 'BYD000001');
      late CaptureRecord second;
      for (var slot = 2; slot <= 5; slot++) {
        final frame = await shoot(target('BAT-03', slot));
        if (slot == 2) second = frame;
        await captures().saveSerial(target: target('BAT-03', slot), captureId: frame.id, value: 'BYD00000$slot');
      }
      server.override = refuse('/assets', (body) => body['clientAssetId'] == second.id);
      await env.syncNow(container);
      final task = (await view()).taskByCode('BAT-03')!;
      expect(task.slots[1].status, SlotStatus.refused, reason: 'its serial waits for a photo that was refused');
      expect((task.covered, task.synced), (4, 4));
      expect(server.submitted, isEmpty);

      server.override = null;
      final again = await shoot(target('BAT-03', 2));
      expect(again.row.attemptId, second.row.attemptId);
      await captures().saveSerial(target: target('BAT-03', 2), captureId: again.id, value: 'BYD000002');
      await env.syncNow(container);
      expect(server.submitted, hasLength(1));
      expect((await view()).taskByCode('BAT-03')!.synced, 5);
      expect(await captures().readOriginal(second.id), isNotNull, reason: 'a refused original is never dropped');
    });

    /// BAT-03 with slot 2 refused and taken again before the last slot.
    Future<({CaptureRecord refused, String refusedSerial, String attemptId})> replacedBeforeSubmission() async {
      late CaptureRecord refused;
      late String refusedSerial;
      for (var slot = 1; slot <= 4; slot++) {
        final frame = await shoot(target('BAT-03', slot));
        final serial =
            await captures().saveSerial(target: target('BAT-03', slot), captureId: frame.id, value: 'BYD00000$slot');
        if (slot == 2) (refused, refusedSerial) = (frame, serial.id);
      }
      server.override = refuse('/assets', (body) => body['clientAssetId'] == refused.id);
      await env.syncNow(container);
      expect((await item(refused.id)).state, QueueItemState.held);
      expect(await queue(QueueKinds.attemptSubmit), isEmpty);
      final again = await shoot(target('BAT-03', 2));
      await captures().saveSerial(target: target('BAT-03', 2), captureId: again.id, value: 'BYD000002');
      await env.syncNow(container);
      final last = await shoot(target('BAT-03', 5));
      await captures().saveSerial(target: target('BAT-03', 5), captureId: last.id, value: 'BYD000005');
      return (refused: refused, refusedSerial: refusedSerial, attemptId: last.row.attemptId);
    }

    test('a submission queued after the replacement does not wait for the refused photo', () async {
      final work = await replacedBeforeSubmission();
      await env.syncNow(container);
      expect(server.submitted, hasLength(1));
      expect((await view()).taskByCode('BAT-03')!.synced, 5);
      expect((await item(work.refused.id)).state, QueueItemState.held, reason: 'it stays visible to the user');
    });

    test('a submission that an earlier version left behind a replaced photo is repaired', () async {
      final work = await replacedBeforeSubmission();
      final submission = LocalWorkStore.submissionId(work.attemptId);
      await container
          .read(syncQueueProvider)
          .replaceDependencies(submission, drop: const [], add: [work.refused.id, work.refusedSerial]);
      await env.syncNow(container);
      expect(server.submitted, hasLength(1));
      expect((await item(submission)).state, QueueItemState.synced);
    });

    test('the repair keeps a submission waiting for a refused photo without a replacement', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      server.override = refuse('/assets', (_) => true);
      await env.syncNow(container);
      await env.syncNow(container);
      expect(server.submitted, isEmpty);
      expect(await container.read(syncQueueProvider).refusedBefore(LocalWorkStore.submissionId(record.row.attemptId)),
          {record.id});
    });

    test('a refused arrival does not unlock the job', () async {
      server.override = refuse('/check-ins', (_) => true);
      await arrivals().checkIn(package: package, arrivalId: arrivals().newArrivalId(), location: near());
      expect((await view()).isCheckedIn, isTrue, reason: 'still on its way');
      await env.syncNow(container);
      final after = await view();
      expect(after.isCheckedIn, isFalse);
      expect(after.checkInTask!.refused, 1);
      expect(after.nextAction.type, NextActionType.checkIn);
    });
  });

  group('corrections', () {
    Future<void> returned({String policy = 'retake_any_time', List<String>? slots, String issueStatus = 'open'}) async {
      final body = packageJson(
        tasks: [
          for (final t in defaultTasks())
            if (t['code'] == 'ARR-02')
              {...t, 'status': 'returned', 'correctionPolicy': policy, 'openIssue': issueRefJson()}
            else if (t['code'] == 'CHK-01')
              {...t, 'status': 'accepted', 'received': 1}
            else
              t,
        ],
        myIssues: [
          {
            ...issueRefJson(status: issueStatus),
            'taskId': taskId('ARR-02'),
            'slotIds': slots ?? [slotId('ARR-02', 1)],
            'reasonCode': 'unclear',
          },
        ],
      );
      await env.seedPackage(package: body);
      package = (await JobPackageStore(env.db).load(TestEnv.scope, jobId))!.package;
    }

    test('new evidence opens an attempt for the issue and waits for the resubmission', () async {
      await returned();
      final task = (await view()).taskByCode('ARR-02')!;
      expect(task.canCapture, isFalse, reason: 'only the correction request leads to the camera');
      expect(task.nextReturnedSlot?.slot.slotId, slotId('ARR-02', 1));

      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      await env.syncNow(container);
      final opened = (await queue(QueueKinds.attempt)).single;
      expect(jsonDecode(opened.payloadJson!), containsPair('issueId', issueRefJson()['issueId']));
      expect(server.assets.keys, [record.id]);
      expect(await queue(QueueKinds.attemptSubmit), isEmpty, reason: 'sent by POST /resubmissions with the note');
      expect((await view()).taskByCode('ARR-02')!.nextReturnedSlot, isNull);
    });

    test('historic evidence, other slots and answered corrections open no camera', () async {
      await returned(policy: 'original_only');
      expect((await view()).taskByCode('ARR-02')!.correction, isNull);
      await returned(slots: ['another-slot']);
      expect((await view()).taskByCode('ARR-02')!.nextReturnedSlot, isNull);
      expect(target('ARR-02').correction, isNull);
      await returned(issueStatus: 'resubmitted');
      expect((await view()).taskByCode('ARR-02')!.correction, isNull);
    });
  });

  test('retake deletes the draft and reports only metadata', () async {
    final record = await shoot(target('ARR-02'));
    await captures().discard(record.id, DiscardReason.retake);
    expect(env.vault.files, isEmpty);
    expect((await view()).taskByCode('ARR-02')!.covered, 0);
    await env.syncNow(container);
    expect(server.uploads, isEmpty);
    final event = server.captureEvents.single;
    expect((event['type'], event['reason'], event['sha256']), ('discarded', 'retake', record.row.sha256));
  });

  group('check-in', () {
    test('is recorded offline, unlocks the tasks and is sent before their evidence', () async {
      server.override = (_) => const FakeResponse.offline();
      final arrival = await arrivals().checkIn(package: package, arrivalId: arrivals().newArrivalId(), location: near());
      expect(arrival.isAccepted, isTrue);
      expect((await view()).isCheckedIn, isTrue);
      final photo = await shoot(target('ARR-02'));
      await captures().accept(photo.id);

      server.override = null;
      env.adapter.requests.clear();
      await env.syncNow(container);
      final posts = [
        for (final r in env.adapter.requests)
          if (r.method == 'POST') r.path.split('/').last,
      ];
      expect(posts, ['check-ins', 'attempts', 'uploads', 'complete', 'assets', 'submit']);
      expect((await view()).checkInTask!.state, RequirementState.complete);
    });

    test('an out-of-range reading is kept as measured and does not unlock', () async {
      final far = LocationSnapshot(access: LocationAccess.granted, reading: reading(lat: farLat));
      final arrival = await arrivals().checkIn(package: package, arrivalId: arrivals().newArrivalId(), location: far);
      expect(arrival.row.deviceCode, 'outOfRadius');
      expect(arrival.isAccepted, isFalse);
      expect(arrival.row.distanceM, closeTo(129.9, 0.5));
      await env.syncNow(container);
      expect((server.checkIns.values.single['fix']! as Map)['lat'], farLat);
    });

    test('a site review goes first and lets work continue', () async {
      final far = LocationSnapshot(access: LocationAccess.granted, reading: reading(lat: farLat));
      final id = arrivals().newArrivalId();
      await arrivals().requestSiteReview(
        package: package,
        arrivalId: id,
        reason: SiteReviewReason.pinIncorrect,
        note: 'The pin is on the neighbour.',
        location: far,
      );
      final arrival = await arrivals().checkIn(package: package, arrivalId: id, location: far);
      expect(arrival.isAccepted, isTrue);
      await env.syncNow(container);
      expect(server.checkIns[id]!['status'], 'review_requested');
      final evidence = await LocalEvidenceStore(env.db).loadJob(TestEnv.scope, jobId);
      expect(evidence.siteReviews.single.reference, 'REQ-0001');
      expect(evidence.checkIns.single.result!.accepted, isTrue);
    });

    test('a simulated position is never accepted, even with a review', () async {
      final mocked = LocationSnapshot(access: LocationAccess.granted, reading: reading(mock: true));
      final id = arrivals().newArrivalId();
      await arrivals().requestSiteReview(
        package: package,
        arrivalId: id,
        reason: SiteReviewReason.other,
        note: 'Please look at this.',
        location: mocked,
      );
      expect((await arrivals().checkIn(package: package, arrivalId: id, location: mocked)).isAccepted, isFalse);
    });

    test('needs a confirmed pin and a real note', () async {
      final noPin = JobPackage.fromJson(packageJson(job: jobJson(withPin: false)));
      await expectLater(
        arrivals().checkIn(package: noPin, arrivalId: 'x', location: near()),
        throwsA(isA<NoSitePinException>()),
      );
      await expectLater(
        arrivals().requestSiteReview(
          package: package,
          arrivalId: 'x',
          reason: SiteReviewReason.other,
          note: ' short ',
          location: near(),
        ),
        throwsArgumentError,
      );
    });
  });

  group('serials', () {
    const code = DecodedCode(value: 'byd 000001', symbology: 'code128');

    Future<SerialRecord> scan(int slot, {String value = 'BYD000001', DecodedCode? decoded = code, String? reason}) async {
      final t = target('BAT-03', slot);
      final frame = await shoot(t);
      return captures().saveSerial(target: t, captureId: frame.id, value: value, code: decoded, correctionReason: reason);
    }

    test('a scan is normalised and registered after its frame', () async {
      final record = await scan(1);
      expect(record.row.value, 'BYD000001');
      expect((await view()).taskByCode('BAT-03')!.covered, 1);
      await env.syncNow(container);
      final sent = server.serials[record.id]!;
      expect(sent['value'], 'BYD000001');
      expect(sent['decodedValue'], 'byd 000001');
      expect(sent['decodeMethod'], code.decodeMethod);
      expect(server.assets[record.row.sourceCaptureId]!['captureSource'], 'scanner');
      expect(server.submitted, isEmpty, reason: 'four modules are still missing');
    });

    test('a typed value is marked as a manual correction with its reason', () async {
      final record = await scan(1, value: 'BYD000007', reason: 'label_damaged');
      await env.syncNow(container);
      final sent = server.serials[record.id]!;
      expect((sent['decodeMethod'], sent['correctionReason']), ('manual_correction', 'label_damaged'));
      expect(sent['decodedValue'], 'byd 000001', reason: 'what the scanner read is kept');
    });

    test('a submission waits for a serial that is still retrying after its photo was received', () async {
      final first = await shoot(target('BAT-03', 1));
      final serial = await captures().saveSerial(target: target('BAT-03', 1), captureId: first.id, value: 'BYD000001');
      FakeResponse? busy(RecordedRequest r) =>
          r.method == 'POST' && r.path.endsWith('/serials') ? FakeResponse.error(503, 'UNAVAILABLE') : null;
      server.override = busy;
      await env.syncNow(container);
      expect((await item(first.id)).state, QueueItemState.synced);
      expect((await item(serial.id)).state, QueueItemState.failed);

      for (var slot = 2; slot <= 5; slot++) {
        final frame = await shoot(target('BAT-03', slot));
        await captures().saveSerial(target: target('BAT-03', slot), captureId: frame.id, value: 'BYD00000$slot');
      }
      server.override = (r) => busy(r) != null && r.json['clientSerialId'] == serial.id ? busy(r) : null;
      await env.syncNow(container);
      expect(server.submitted, isEmpty, reason: 'the first serial has not arrived');

      server.override = null;
      await env.syncNow(container, ignoreBackoff: true);
      expect(server.submitted, hasLength(1));
    });

    test('a duplicate on the server is shown with what it disclosed', () async {
      server.takenSerials.add('BYD000001');
      final record = await scan(1);
      await env.syncNow(container);
      final stored = (await LocalEvidenceStore(env.db).loadJob(TestEnv.scope, jobId)).serials.single;
      expect(stored.id, record.id);
      expect(stored.syncState, LocalSyncState.duplicate);
      expect(stored.existing!.jobNumber, 'SL-1021');
      expect((await view()).taskByCode('BAT-03')!.covered, 0);
    });

    test('an unsent scan can be taken back, a sent one cannot', () async {
      final first = await scan(1);
      expect(await captures().withdrawSerial(first.id), isTrue);
      expect((await view()).taskByCode('BAT-03')!.covered, 0);
      expect(env.vault.files, isEmpty);

      final second = await scan(1);
      await env.syncNow(container);
      expect(server.serials.keys, [second.id]);
      expect(await captures().withdrawSerial(second.id), isFalse);
      expect((await view()).taskByCode('BAT-03')!.covered, 1);
    });

    test('taking back the last scan also takes back the submission', () async {
      final records = [for (var i = 1; i <= 5; i++) await scan(i, value: 'BYD00000$i', reason: 'other')];
      expect(await queue(QueueKinds.attemptSubmit), hasLength(1));
      expect(await captures().withdrawSerial(records.last.id), isTrue);
      expect(await queue(QueueKinds.attemptSubmit), isEmpty);
      await scan(5, value: 'BYD000009', reason: 'other');
      await env.syncNow(container);
      expect(server.serials, hasLength(5));
      expect(server.submitted, hasLength(1));
    });
  });

  group('originals', () {
    test('are released only by an accepted task, an approved job or the configured age', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      final purge = container.read(originalsPurgeProvider);
      expect(await purge.run(TestEnv.scope, purgeAfterDays: 0), 0, reason: 'not uploaded');

      await env.syncNow(container);
      expect(await purge.run(TestEnv.scope), 0, reason: 'no age is configured');
      expect(await captures().readOriginal(record.id), isNotNull);

      final accepted = defaultTasks()..[2] = {...defaultTasks()[2], 'status': 'accepted'};
      await env.seedPackage(package: packageJson(tasks: accepted));
      expect(await purge.run(TestEnv.scope), 1);
      expect(env.vault.files, isEmpty);
      expect(await captures().readOriginal(record.id), isNull);
      expect((await LocalEvidenceStore(env.db).findCapture(TestEnv.scope, record.id))!.metadata, record.metadata);
    });

    test('age counts from the acknowledgement', () async {
      final record = await shoot(target('ARR-02'));
      await captures().accept(record.id);
      await env.syncNow(container);
      final purge = container.read(originalsPurgeProvider);
      expect(await purge.run(TestEnv.scope, purgeAfterDays: 7), 0);
      env.clock = () => DateTime.now().add(const Duration(days: 8));
      expect(await purge.run(TestEnv.scope, purgeAfterDays: 7), 1);
    });
  });

  test('nothing about the evidence is lost when the job is taken away', () async {
    final record = await shoot(target('ARR-02'));
    await captures().accept(record.id);
    server.packages.clear();
    await container.read(jobPackageRepositoryProvider).refresh(jobId, trigger: PackageTrigger.appStart);
    await env.db.clearJobCache();
    expect(await queue(QueueKinds.asset), hasLength(1));
    expect(await captures().readOriginal(record.id), testJpeg);
    final request = jsonDecode((await queue(QueueKinds.attempt)).single.payloadJson!) as Map;
    expect(request['clientAttemptId'], record.row.attemptId);
  });

  test('cameras are closed by their owner, temporary files by the service', () async {
    final camera = await env.camera.open(CameraFacing.front);
    await camera.dispose();
    expect(env.camera.last.disposed, isTrue);
  });
}
