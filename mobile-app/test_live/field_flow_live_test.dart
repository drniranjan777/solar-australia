import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/capture/check_in_service.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/capture/location_policy.dart';
import 'package:solara_field/core/capture/serial_rules.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/job_package_repository.dart';
import 'package:solara_field/core/field/field_api.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/core/field/user_scope.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/sync/sync_engine.dart';
import 'package:solara_field/features/auth/application/auth_controller.dart';
import 'package:solara_field/features/permissions/application/device_setup_service.dart';
import 'package:solara_field/features/serials/application/serial_scanner.dart';
import 'package:solara_field/features/serials/domain/duplicate_finding.dart';

import 'live_harness.dart';

/// A day in the field against a real API: download, work offline, restart,
/// reconnect, sync, replay. See README "Live test".
void main() {
  // Illustrative roof position for the demo site, confirmed by the office below.
  const pinLat = -37.82181, pinLng = 145.03362;

  test('offline field work reaches the office exactly once', skip: LiveConfig.skipReason, () async {
    void step(String text) => stdout.writeln('LIVE  $text');

    final root = Directory.systemTemp.createTempSync('solara_live_');
    final phone = await LivePhone.install(Directory('${root.path}/leo'));
    final otherPhone = await LivePhone.install(Directory('${root.path}/other'));
    final nina = await OfficeSession.signIn('nina@example.test');
    addTearDown(() async {
      nina.close();
      await phone.kill();
      await otherPhone.kill();
      root.deleteSync(recursive: true);
    });

    // ------------------------------------------------ office: the job and its pin
    final jobs = (await nina.get('/jobs', {'pageSize': 50})).objects('items');
    final row = jobs.firstWhere((j) => j['status'] == 'in_progress', orElse: () => fail('no demo job in progress'));
    final done = jobs.firstWhere((j) => j['status'] == 'in_review', orElse: () => fail('no demo job in review'));
    final jobId = row['id']! as String;
    final site = (await nina.get('/jobs/$jobId')).object('site');
    if (site['pinVersion'] == 0) {
      await nina.post('/sites/${site['id']}/pin', {
        'latitude': pinLat,
        'longitude': pinLng,
        'source': 'manual',
        'expectedPinVersion': 0,
        'reason': 'Roof position confirmed for the live test.',
      });
    }
    final known = [
      for (final line in (await nina.get('/jobs/${done['id']}/evidence/serial-register')).objects('lines'))
        if (line['category'] == 'panel') ...line.objects('serials'),
    ];
    final takenSerial = known.first['serial']! as String;
    step(
      'office: job ${row['jobNumber']} has a confirmed pin; ${known.length} panel serials exist on ${done['jobNumber']}',
    );

    // ------------------------------------------------ field: sign in, download
    final me = await phone.signIn('leo@example.test');
    expect(me.company!.tradingName, 'Bayline Solar');
    final profile = await phone.app.read(feedRepositoryProvider).profile().last;
    expect(profile.data!.credentials, isNotEmpty);
    expect(profile.data!.settings.localPurgeDays, isNotNull);
    step(
      'field: signed in as ${me.user.firstName} (${me.company!.tradingName}); '
      '${profile.data!.credentials.length} credential(s), ${profile.data!.settings.localPurgeDays} days retention',
    );

    final packages = phone.app.read(jobPackageRepositoryProvider);
    expect((await packages.refresh(jobId, trigger: PackageTrigger.jobOpened)).outcome, PackageRefresh.updated);
    expect((await packages.refresh(jobId, trigger: PackageTrigger.jobOpened)).outcome, PackageRefresh.notModified);
    step('field: package downloaded, second request answered 304');

    final alerts = phone.app.read(notificationRepositoryProvider);
    await alerts.refresh();
    final inbox = await alerts.watch().first;

    // ------------------------------------------------ offline work
    phone.goOffline();
    final setup = phone.app.read(deviceSetupServiceProvider);
    await setup.complete(userId: me.user.id, companyId: me.company!.id, snapshot: await setup.snapshot());
    await alerts.markAllRead();
    step(
      'offline: location notice and device permissions recorded; ${inbox.where((n) => !n.isRead).length} of ${inbox.length} alerts marked read',
    );

    Future<JobView> view() async => buildJobView(
      (await phone.app.read(jobPackageRepositoryProvider).load(jobId))!,
      await phone.app.read(localEvidenceStoreProvider).loadJob(phone.app.read(userScopeProvider)!, jobId),
    );
    var job = await view();
    final pin = job.job.site!.pin!;
    final radius = CheckInService.policyFor(job.package).radiusM;

    LocationSnapshot near() =>
        LocationSnapshot(access: LocationAccess.granted, reading: fixNorthOf(pin.lat, pin.lng, metres: 12));
    LocationSnapshot far() => LocationSnapshot(
      access: LocationAccess.granted,
      reading: fixNorthOf(pin.lat, pin.lng, metres: radius + 400),
    );
    const noFix = LocationSnapshot(access: LocationAccess.granted);

    final checkIns = phone.app.read(checkInServiceProvider);
    final arrival = checkIns.newArrivalId();
    final checkIn = await checkIns.checkIn(package: job.package, arrivalId: arrival, location: near());
    expect(checkIn.row.deviceAccepted, isTrue);
    step('offline: checked in ${checkIn.row.distanceM!.toStringAsFixed(1)} m from the pin');

    // A second arrival away from the pin, with a site review request.
    final secondArrival = checkIns.newArrivalId();
    await checkIns.requestSiteReview(
      package: job.package,
      arrivalId: secondArrival,
      reason: SiteReviewReason.pinIncorrect,
      note: 'The work area is at the rear of the block.',
      location: far(),
    );
    await checkIns.checkIn(package: job.package, arrivalId: secondArrival, location: far());
    step('offline: second arrival ${(radius + 400).round()} m away recorded with a site review request');

    final captures = phone.app.read(captureServiceProvider);
    Future<CaptureRecord> photo(TaskView task, SlotView slot, LocationSnapshot location) async {
      phone.camera.image = uniqueJpeg();
      final session = await phone.app.read(cameraGatewayProvider).open(CameraFacing.rear);
      final draft = await captures.capture(
        target: CaptureTarget(package: job.package, task: task.task, slot: slot.slot),
        camera: session,
        location: location,
      );
      await session.dispose();
      await captures.accept(draft.id);
      return draft;
    }

    job = await view();
    final photoTasks = [
      for (final t in job.tasks)
        if (t.canCapture && !t.task.isSerialScan && t.task.evidenceType == 'photo' && t.nextEmptySlot != null) t,
    ];
    expect(photoTasks.length, greaterThanOrEqualTo(2), reason: 'photo tasks open after the check-in');
    final selfie = job.tasks.firstWhere((t) => t.canCapture && t.task.evidenceType == 'selfie');
    final photos = <String, LocationSnapshot>{};
    Future<void> take(String what, TaskView task, LocationSnapshot location) async {
      final record = await photo(task, task.nextEmptySlot!, location);
      photos[record.id] = location;
      step('offline: ${task.task.code} photographed, $what');
    }

    await take('inside the radius', selfie, near());
    await take('${(radius + 400).round()} m away', photoTasks[0], far());
    await take('without a GPS fix', photoTasks[1], noFix);

    // A retake: the draft is deleted, the event is still reported.
    job = await view();
    final labelTask = job.tasks.firstWhere((t) => t.canCapture && t.task.isSerialScan && t.slots.length >= 4);
    final scanner = phone.app.read(serialScannerProvider);
    Future<ScannedFrame> scan(SlotView slot, String value) async {
      phone.camera.image = uniqueJpeg();
      phone.barcodes.codes = [DecodedCode(value: value, symbology: 'code128')];
      final session = await phone.app.read(cameraGatewayProvider).open(CameraFacing.rear);
      final frame = await scanner.scan(
        target: CaptureTarget(package: job.package, task: labelTask.task, slot: slot.slot),
        camera: session,
        location: near(),
      );
      await session.dispose();
      return frame;
    }

    Future<String> save(SlotView slot, ScannedFrame frame) async => (await captures.saveSerial(
      target: CaptureTarget(package: job.package, task: labelTask.task, slot: slot.slot),
      captureId: frame.captureId,
      value: frame.codes.single.value,
      code: frame.codes.single,
    )).id;

    final empty = labelTask.slots.where((s) => !s.status.isCovered).toList();
    final stamp = DateTime.now().millisecondsSinceEpoch;
    final first = 'LIVE${stamp}A', second = 'LIVE${stamp}B';
    final serialIds = [
      await save(empty[0], await scan(empty[0], first)),
      await save(empty[1], await scan(empty[1], second)),
    ];

    job = await view();
    final repeated = await scan(empty[2], first);
    final local = findLocalDuplicate(
      value: first,
      package: job.package,
      local: job.local,
      task: labelTask.task,
      slot: empty[2].slot,
    );
    expect(local?.serialId, serialIds.first);
    await captures.discard(repeated.captureId, DiscardReason.duplicateAbandoned);
    expect(await captures.readOriginal(repeated.captureId), isNull);
    step('offline: the same panel scanned twice was caught on the device and its frame discarded');

    final officeDuplicate = await save(empty[2], await scan(empty[2], takenSerial));
    final typed = 'LIVE${stamp}C';
    final unreadable = await scan(empty[3], 'LIVE${stamp}X');
    await captures.saveSerial(
      target: CaptureTarget(package: job.package, task: labelTask.task, slot: empty[3].slot),
      captureId: unreadable.captureId,
      value: typed,
      code: unreadable.codes.single,
      correctionReason: 'label_damaged',
      note: 'The last character is scratched.',
    );
    step(
      'offline: two new serials and a typed correction saved, and one that another job already has '
      '(not knowable offline)',
    );

    final scope = phone.app.read(userScopeProvider)!;
    final waiting = await phone.app.read(syncQueueProvider).pendingCount(scope.userId);
    expect(
      phone.http.blocked + phone.http.sent.where((r) => r.contains('/assets')).length,
      phone.http.blocked,
      reason: 'nothing was uploaded while offline',
    );
    final frozen = {
      for (final c in (await view()).local.captures) c.id: (metadata: c.row.metadataJson, sha: c.row.sha256),
    };

    // ------------------------------------------------ the app is killed and opened again, still offline
    await phone.kill();
    final files = phone.originals.listSync().whereType<File>().toList();
    expect(files, hasLength(frozen.length));
    for (final file in files) {
      expect(utf8.decode(file.readAsBytesSync().take(4).toList()), 'SLRV', reason: 'originals are encrypted on disk');
    }
    await phone.start();
    final restored = phone.app.read(authControllerProvider);
    expect(restored, isA<AuthSignedIn>().having((s) => s.offline, 'offline', isTrue));
    expect(await phone.app.read(syncQueueProvider).pendingCount(scope.userId), waiting);
    for (final capture in (await view()).local.captures) {
      expect(capture.row.metadataJson, frozen[capture.id]!.metadata);
      final bytes = await phone.app.read(captureServiceProvider).readOriginal(capture.id);
      expect(sha256.convert(bytes!).toString(), frozen[capture.id]!.sha);
    }
    step('restart: signed in offline from disk; $waiting queued items and ${files.length} encrypted originals intact');

    // ------------------------------------------------ reconnect and sync
    phone.goOnline();
    Future<SyncRunReport> sync() =>
        phone.app.read(syncEngineProvider).run(userId: scope.userId, companyId: scope.companyId, ignoreBackoff: true);
    final report = await sync();
    final items = await phone.db.select(phone.db.captureQueueItems).get();
    final problems = [
      for (final i in items)
        if (i.state != QueueItemState.synced || i.reviewReason != null)
          '${i.kind}:${i.state.name}:${i.lastErrorCode ?? i.reviewReason}',
    ];
    step(
      'sync: ${report.attempted} sent, ${report.synced} acknowledged, ${report.held} held, ${report.failed} failed; '
      'not plain "Synced": $problems',
    );
    expect(report.failed, 0);
    expect(await phone.app.read(syncQueueProvider).pendingCount(scope.userId), 0);

    job = await view();
    final localDuplicate = job.local.serials.firstWhere((s) => s.id == officeDuplicate);
    expect(localDuplicate.syncState, LocalSyncState.duplicate);
    expect(localDuplicate.existing, isNotNull, reason: 'the server names the earlier record of the same company');
    expect(DuplicateFinding.fromRecord(localDuplicate), isNotNull);
    final [firstCheckIn, secondCheckIn] = job.local.checkIns;
    expect(firstCheckIn.result!.status, 'in_range');
    expect(firstCheckIn.result!.distanceMServer, closeTo(firstCheckIn.row.distanceM!, 1));
    expect(secondCheckIn.result!.status, 'review_requested');
    expect(job.local.siteReviews.single.reference, isNotNull);
    step(
      'sync: the duplicate serial is marked on the phone with the record that has it; first arrival '
      '${firstCheckIn.result!.status}, second ${secondCheckIn.result!.status} (${job.local.siteReviews.single.reference})',
    );

    // ------------------------------------------------ what the office sees
    Future<Map<String, Map<String, Object?>>> office() async {
      final result = <String, Map<String, Object?>>{};
      String? cursor;
      do {
        final page = await nina.get('/jobs/$jobId/evidence', {'cursor': ?cursor});
        for (final item in page.objects('items')) {
          final id = item['assetId']! as String;
          result[id] = await nina.get('/jobs/$jobId/evidence/$id');
        }
        cursor = page['nextCursor'] as String?;
      } while (cursor != null);
      return result;
    }

    final seen = await office();
    for (final capture in job.local.captures) {
      final asset = seen[capture.row.serverAssetId];
      expect(asset, isNotNull, reason: '${capture.row.taskCode} arrived');
      final sent = capture.metadata;
      final integrity = asset!.object('integrity'), shot = asset.object('capture'), where = asset.object('location');
      expect(integrity['sha256'], capture.row.sha256);
      expect(integrity['matches'], isTrue);
      expect(
        DateTime.parse(shot['deviceCapturedAt']! as String)
            .difference(DateTime.parse(sent['deviceCapturedAt']! as String))
            .inMilliseconds,
        0,
      );
      expect(shot['connectivity'], 'offline');
      final fix = sent['fix'] as Map<String, Object?>?;
      expect(where['latitude'], fix == null ? isNull : closeTo(fix['lat']! as double, 1e-7));
      expect(where['longitude'], fix == null ? isNull : closeTo(fix['lng']! as double, 1e-7));
      expect(where['accuracyM'], fix?['accuracyM']);
      expect(where['distanceM'], fix == null ? isNull : closeTo(sent['distanceMDevice']! as double, 1));
      if (photos[capture.id] case final location? when location.reading != null) {
        expect(
          where['withinRadius'],
          evaluateLocation(
            location: location,
            pin: pin,
            policy: job.package.task(capture.row.taskId)!.locationPolicy,
            now: capture.row.capturedAt,
          ).withinRadius,
        );
      }
      step(
        'office: ${capture.row.taskCode} ${asset['reference']}: hash, time and position as captured; '
        'location ${where['status']}, flags ${asset['flags']}, review ${asset['reviewStatus']}'
        '${asset['restrictedReason'] == null ? '' : ', held: ${asset['restrictedReason']}'}',
      );
    }
    Future<List<Map<String, Object?>>> register() async => [
      for (final line in (await nina.get('/jobs/$jobId/evidence/serial-register')).objects('lines'))
        ...line.objects('serials'),
    ];
    final serials = {for (final s in await register()) s['serial']: s};
    expect(serials.keys, containsAll([first, second, typed, takenSerial]));
    expect(serials[first]!['duplicateScope'], isNull);
    expect(serials[typed]!['captureMethod'], 'manual_correction');
    expect(serials[takenSerial]!['duplicateScope'], 'company');
    step(
      'office: serial register has the new serials (${serials[first]!['status']}) and the duplicate '
      '(${serials[takenSerial]!['status']}, scope ${serials[takenSerial]!['duplicateScope']})',
    );

    // ------------------------------------------------ replay
    expect((await sync()).attempted, 0);
    for (final fresh in [false, true]) {
      phone.http.freshKeys = fresh;
      await phone.db
          .update(phone.db.captureQueueItems)
          .write(const CaptureQueueItemsCompanion(state: Value(QueueItemState.queued), syncedAt: Value(null)));
      final replay = await sync();
      expect(replay.attempted, items.length);
      expect(replay.failed, 0);
      final again = await office();
      expect(again.keys.toSet(), seen.keys.toSet());
      for (final id in seen.keys) {
        expect(again[id]!.object('capture')['serverReceivedAt'], seen[id]!.object('capture')['serverReceivedAt']);
        expect(again[id]!.objects('attempts').length, seen[id]!.objects('attempts').length);
      }
      expect((await register()).map((s) => s['serialId']).toSet(), serials.values.map((s) => s['serialId']).toSet());
      step(
        'replay with ${fresh ? 'new' : 'the same'} idempotency keys: all ${replay.attempted} items sent again (${replay.synced} acknowledged, ${replay.held} held); '
        'the office still has ${again.length} assets and ${serials.length} serials, unchanged',
      );
    }
    phone.http.freshKeys = false;

    // ------------------------------------------------ another company
    final joined = await joinOtherCompany(otherPhone);
    expect(joined.company!.tradingName, 'Westhaven Energy');
    final foreign = await otherPhone.app
        .read(jobPackageRepositoryProvider)
        .refresh(jobId, trigger: PackageTrigger.jobOpened);
    expect(foreign.outcome, PackageRefresh.removed);
    expect(foreign.error!.statusCode, 404);
    final client = otherPhone.app.read(apiClientProvider);
    final asset = job.local.captures.first.row.serverAssetId;
    for (final path in ['/field/jobs/$jobId', '/field/jobs/$jobId/contacts', '/field/assets/$asset']) {
      await expectLater(
        client.getJson(path),
        throwsA(isA<ApiError>().having((e) => e.statusCode, 'status', 404)),
        reason: path,
      );
    }
    step(
      'isolation: an installer of ${joined.company!.tradingName} gets 404 for the job, its package, contacts and evidence',
    );
  }, timeout: const Timeout(Duration(minutes: 6)));
}
