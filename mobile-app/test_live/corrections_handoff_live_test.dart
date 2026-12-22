import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' show Offset, Size;

import 'package:drift/drift.dart' show Value;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/capture/barcode_gateway.dart';
import 'package:solara_field/core/capture/camera_gateway.dart';
import 'package:solara_field/core/capture/capture_service.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/documents/document_models.dart';
import 'package:solara_field/core/documents/document_providers.dart';
import 'package:solara_field/core/field/feed_repository.dart';
import 'package:solara_field/core/field/field_api.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/field_job.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/core/field/user_scope.dart';
import 'package:solara_field/core/handoff/handoff_models.dart';
import 'package:solara_field/core/handoff/handoff_providers.dart';
import 'package:solara_field/core/issues/issue_models.dart';
import 'package:solara_field/core/issues/issue_providers.dart';
import 'package:solara_field/core/network/api_error.dart';
import 'package:solara_field/core/providers.dart';
import 'package:solara_field/core/signing/customer_mode.dart';
import 'package:solara_field/core/signing/signature_strokes.dart';
import 'package:solara_field/core/signing/signature_widgets.dart';
import 'package:solara_field/core/signing/signing_models.dart';
import 'package:solara_field/core/signing/signing_providers.dart';
import 'package:solara_field/core/sync/sync_engine.dart';
import 'package:solara_field/features/auth/domain/auth_models.dart';
import 'package:solara_field/features/corrections/domain/correction_answers.dart';
import 'package:solara_field/features/serials/application/serial_scanner.dart';

import '../test/support/field_fakes.dart';
import 'live_harness.dart';

/// Corrections, signatures, the certificate and the hand-off against a real
/// API. Needs a freshly reset database. See README "Live test".
void main() {
  // Illustrative roof position for the demo site, confirmed by the office below.
  const pinLat = -37.82181, pinLng = 145.03362;

  test('a job is corrected, signed and handed over exactly once', skip: LiveConfig.skipReason, () async {
    void step(String text) => stdout.writeln('LIVE  $text');

    final root = Directory.systemTemp.createTempSync('solara_live_');
    final phones = {
      for (final name in ['leo', 'zoe', 'jack', 'other'])
        name: _Field(await LivePhone.install(Directory('${root.path}/$name'))),
    };
    final leo = phones['leo']!, zoe = phones['zoe']!, jack = phones['jack']!, other = phones['other']!;
    final nina = await OfficeSession.signIn('nina@example.test');
    addTearDown(() async {
      nina.close();
      for (final field in phones.values) {
        await field.phone.kill();
      }
      root.deleteSync(recursive: true);
    });

    // ------------------------------------------------ office: pin and crew
    final jobs = (await nina.get('/jobs', {'pageSize': 50})).objects('items');
    final row = jobs.firstWhere((j) => j['status'] == 'in_progress', orElse: () => fail('no demo job in progress'));
    final jobId = row['id']! as String;
    Future<Map<String, Object?>> officeJob() => nina.get('/jobs/$jobId');
    final site = (await officeJob()).object('site');
    if (site['pinVersion'] == 0) {
      await nina.post('/sites/${site['id']}/pin', {
        'latitude': pinLat,
        'longitude': pinLng,
        'source': 'manual',
        'expectedPinVersion': 0,
        'reason': 'Roof position confirmed for the live test.',
      });
    }
    final candidates = (await nina.get('/jobs/$jobId/team-candidates')).objects('items');
    String member(String firstName) =>
        candidates.firstWhere((c) => (c['name']! as String).startsWith(firstName))['memberId']! as String;
    await nina.post('/jobs/$jobId/reassignments', {
      'expectedVersion': (await officeJob())['version'],
      'changes': <Object?>[],
      'addMembers': [
        {'memberId': member('Zoe'), 'jobRole': 'designer'},
        {'memberId': member('Jack'), 'jobRole': 'electrician'},
      ],
      'reason': 'Designer and electrician join the job for the live test.',
    });
    step('office: job ${row['jobNumber']} has a confirmed pin; the designer and the electrician joined the crew');

    await leo.signIn('leo@example.test', jobId);
    await zoe.signIn('zoe@example.test', jobId);
    await jack.signIn('jack@example.test', jobId);

    // ------------------------------------------------ hand-off stays closed while work is missing
    expect((await leo.handoff()).blocks, containsAll([HandoffBlock.notCheckedIn, HandoffBlock.incomplete]));
    await _refused(leo.submit(), 'NOT_CHECKED_IN');

    leo.phone.goOffline();
    await leo.checkIn();
    final heldBack = (await leo.view()).tasks.lastWhere(
      (t) => t.task.isFieldCapture && t.task.isMine && t.task.evidenceType == 'photo' && t.task.required,
    );
    final captured = await leo.captureEverything(except: heldBack.task.taskId);
    leo.phone.goOnline();
    await leo.sync();
    var handoff = await leo.handoff();
    expect(handoff.canSubmit, isFalse);
    expect(handoff.blocks, [HandoffBlock.incomplete]);
    expect(handoff.otherIncomplete.map((t) => t.taskId), [heldBack.task.taskId]);
    await _refused(leo.submit(), 'FIELD_WORK_INCOMPLETE');
    step(
      'field: $captured items recorded offline and synced; the hand-off is refused because '
      '${heldBack.task.code} is missing (FIELD_WORK_INCOMPLETE)',
    );
    await leo.captureEverything();
    await leo.sync();
    handoff = await leo.handoff();
    expect(handoff.blocks, isEmpty);

    // ------------------------------------------------ the office returns one item
    final target = (await leo.view()).tasks.firstWhere(
      (t) => t.task.evidenceType == 'photo' && t.task.isMine && t.task.isFieldCapture && t.task.correctionPolicy != 'original_only' && !t.stageClosed && !t.task.timeSensitive,
    );
    final slot = target.slots.first.slot;
    final leoUserId = leo.phone.app.read(userScopeProvider)!.userId;
    final created = await nina.post('/jobs/$jobId/issues', {
      'taskId': target.task.taskId,
      'slots': [slot.slotId],
      'reasonCode': 'blurred',
      'instructions': 'The photo is out of focus. Take it again from closer.',
      'assigneeUserId': leoUserId,
      'dueAt': DateTime.now().add(const Duration(days: 1)).toUtc().toIso8601String(),
    });
    final issueId = created['issueId']! as String;
    await leo.refresh();
    handoff = await leo.handoff();
    expect(handoff.blocks, [HandoffBlock.openCorrection]);
    await _refused(leo.submit(), 'OPEN_CORRECTION');
    final next = (await leo.view()).nextAction;
    expect((next.type, next.issueId), (NextActionType.resubmit, issueId));
    var issue = (await leo.phone.app.read(issueRepositoryProvider).issue(issueId).last).data!;
    expect((issue.status, issue.canAct, issue.slotIds.single), (IssueStatus.open, true, slot.slotId));
    step(
      'office: ${issue.reference} returns ${target.task.code}; the phone shows "${next.label}" and the hand-off '
      'is refused (OPEN_CORRECTION)',
    );

    // ------------------------------------------------ corrected offline, across a restart
    final original = (await leo.view()).local.captures.firstWhere((c) => c.row.slotId == slot.slotId);
    leo.phone.goOffline();
    final answer = await leo.photo((await leo.view()).task(target.task.taskId)!, slot.slotId);
    await leo.phone.kill();
    await leo.phone.start();
    expect(await leo.pending(), greaterThan(0));
    leo.phone.goOnline();
    await leo.sync();
    issue = (await leo.phone.app.read(issueRepositoryProvider).issue(issueId).last).data!;
    final answers = CorrectionAnswers.of(
      issue: issue,
      task: (await leo.view()).task(target.task.taskId)!,
      local: (await leo.view()).local,
      attemptIds: {
        for (final a in await leo.phone.db.select(leo.phone.db.localAttempts).get())
          if (a.issueId == issueId) a.id,
      },
    );
    expect(answers.canResubmit, isTrue, reason: 'the new photo is on the server');
    expect(answers.slots.single.capture!.id, answer.id);
    Future<ResubmissionReceipt> resubmit() => leo.phone.app
        .read(issueRepositoryProvider)
        .resubmit(
          issueId,
          items: [ResubmissionItem(slotId: slot.slotId, assetId: answers.slots.single.assetId)],
          note: 'Taken again from closer.',
        );
    leo.phone.http.loseAnswerTo = '/resubmissions';
    await expectLater(resubmit(), throwsA(isA<ApiError>()));
    leo.phone.http.loseAnswerTo = null;
    final receipt = await resubmit();
    step(
      'field: photographed again offline, kept over a restart and synced; the answer to "Resubmit" was lost once and '
      'the repeat returned attempt ${receipt.attemptLabel}',
    );
    expect((await resubmit()).attemptLabel, receipt.attemptLabel);
    final detail = await nina.get('/jobs/$jobId/issues/$issueId');
    expect(detail['status'], 'resubmitted');
    final evidence = await _evidence(nina, jobId);
    expect(evidence.keys, containsAll([original.row.serverAssetId, answers.slots.single.assetId]));
    await nina.post('/jobs/$jobId/issues/$issueId/decisions', {
      'action': 'accept_resubmission',
      'expectedVersion': detail['rowVersion'],
    });
    await leo.refresh();
    issue = (await leo.phone.app.read(issueRepositoryProvider).issue(issueId).last).data!;
    expect(issue.status, IssueStatus.resolved);
    expect((await leo.handoff()).blocks, isEmpty);
    step('office: both the returned and the new photo are kept; ${issue.reference} accepted, the hand-off is open again');

    // ------------------------------------------------ declarations in order
    final customer = (await leo.signatures()).signers.firstWhere((s) => s.role == SignerRole.customer);
    CustomerModeController mode() => leo.phone.app.read(customerModeProvider.notifier);
    leo.phone.app.listen(customerModeProvider, (_, _) {});
    await _until(() => leo.phone.app.read(customerModeProvider) is CustomerModeOff);
    Future<List<String>> customerRefused() async {
      try {
        await mode().start(jobId: jobId, requestId: customer.requestId!);
      } on ApiError catch (error) {
        expect(error.code, 'CUSTOMER_LOCKED');
        expect(leo.phone.app.read(customerModeProvider), isA<CustomerModeOff>());
        return (error.details['waitingFor']! as List).cast<String>();
      }
      fail('the customer could sign before the professionals');
    }

    final firstWait = await customerRefused();
    final stale = await leo.ownRequest();
    final before = await officeJob();
    await nina.patch('/jobs/$jobId', {
      'expectedVersion': before['version'],
      'storeys': 2,
      'reason': 'The house has two storeys.',
    });
    await _refused(leo.sign(stale), 'DOCUMENT_CHANGED');
    await leo.refresh();
    final fresh = await leo.ownRequest();
    expect(fresh.requestId, isNot(stale.requestId));
    expect(fresh.declarationVersion, greaterThan(stale.declarationVersion));
    leo.phone.http.loseAnswerTo = '/signatures';
    await expectLater(leo.sign(fresh), throwsA(isA<ApiError>()));
    leo.phone.http.loseAnswerTo = null;
    await leo.sign(fresh);
    step(
      'signing: the customer is refused first (waiting for ${firstWait.join(', ')}); the job changed after Leo opened '
      'v${stale.declarationVersion}, so that was refused (DOCUMENT_CHANGED) and v${fresh.declarationVersion} signed',
    );
    final secondWait = await customerRefused();
    await zoe.sign(await zoe.ownRequest());
    final thirdWait = await customerRefused();
    expect(thirdWait.length, lessThan(secondWait.length));
    await _refused(
      zoe.phone.app.read(signingRepositoryProvider).sign(fresh, await _ink(fresh.minInk), signedAt: DateTime.now()),
      'NOT_FOUND',
      status: 404,
    );
    await jack.sign(await jack.ownRequest());
    step(
      'signing: after the installer still waiting for ${secondWait.join(', ')}; after the designer for '
      '${thirdWait.join(', ')}; then the electrician signed. Nobody can sign for someone else (404)',
    );

    // ------------------------------------------------ certificate from outside
    await jack.refresh();
    final certificate = (await jack.view()).tasks.firstWhere((t) => t.task.code == 'DOC-01');
    jack.phone.goOffline();
    jack.phone.files.next = FakePickedDocument('coes-live.pdf', _pdf());
    final documents = jack.phone.app.read(documentServiceProvider);
    final draft = (await documents.choose(
      jobId: jobId,
      jobNumber: row['jobNumber']! as String,
      taskId: certificate.task.taskId,
    ))!;
    await documents.send(
      draft.id,
      group: DocumentGroup.coes,
      certificateReference: 'COES-LIVE-1',
      issueDate: '2026-12-18',
    );
    await jack.phone.kill();
    await jack.phone.start();
    jack.phone.goOnline();
    await jack.sync();
    final sent = (await jack.phone.app.read(documentServiceProvider).find(draft.id))!;
    expect(sent.receipt, isNotNull, reason: '${sent.queueItem?.lastErrorCode} ${sent.queueItem?.lastErrorMessage}');
    Future<List<Map<String, Object?>>> officeDocuments() async {
      final body = await nina.get('/jobs/$jobId/documents');
      return [
        for (final d in body.objects('items'))
          if (d['fileName'] == 'coes-live.pdf') d,
      ];
    }

    expect(await officeDocuments(), hasLength(1));
    step('certificate: chosen and sent offline, kept over a restart, received once by the office (${sent.receipt!.reviewStatus})');

    // ------------------------------------------------ the customer signs on this phone
    await mode().start(jobId: jobId, requestId: (await leo.signatures()).signers.firstWhere((s) => s.role == SignerRole.customer).requestId!);
    final session = (leo.phone.app.read(customerModeProvider) as CustomerModeLocked).session!;
    final shown = await session.view();
    expect(shown.declaration!.summaryText, isNotEmpty);
    expect(utf8.decode((await session.document()).take(4).toList()), '%PDF');
    leo.phone.http.loseAnswerTo = '/signature';
    await expectLater(
      session.sign(shown.declaration!, await _ink(shown.minInk!), signedAt: DateTime.now()),
      throwsA(isA<ApiError>()),
    );
    leo.phone.http.loseAnswerTo = null;
    expect(await session.sign(shown.declaration!, await _ink(shown.minInk!), signedAt: DateTime.now()), isNull);
    await mode().endSession();
    await leo.phone.kill();
    await leo.phone.start();
    leo.phone.app.listen(customerModeProvider, (_, _) {});
    await _until(() => leo.phone.app.read(customerModeProvider) is! CustomerModeRestoring);
    expect(leo.phone.app.read(customerModeProvider), isA<CustomerModeLocked>());
    await expectLater(mode().unlockWithPassword('not the password'), throwsA(isA<ApiError>()));
    expect(leo.phone.app.read(customerModeProvider), isA<CustomerModeLocked>());
    await mode().unlockWithPassword(LiveConfig.password);
    expect(leo.phone.app.read(customerModeProvider), isA<CustomerModeOff>());
    final signed = await leo.signatures();
    expect(signed.signers.where((s) => s.status == SignatureStatus.signed), hasLength(4));
    step(
      'customer: signed in Customer mode; the lost answer did not sign twice; after a restart the app stayed locked, a '
      'wrong password was refused and the right one unlocked it. 4 of 4 signatures',
    );

    // ------------------------------------------------ hand-off
    await leo.refresh();
    expect((await leo.handoff()).canSubmit, isTrue);
    leo.phone.http.loseAnswerTo = '/field-submissions';
    await expectLater(leo.submit(), throwsA(isA<ApiError>()));
    leo.phone.http.loseAnswerTo = null;
    final handover = await leo.submit();
    final latest = (await leo.phone.app.read(handoffRepositoryProvider).receipt(jobId).last).data!;
    expect(latest.submissionId, handover.submissionId);
    await _refused(leo.submit(), 'ALREADY_SUBMITTED');
    step('hand-off: sent; the answer was lost once and the repeat returned the same receipt (${handover.submittedLocal})');

    // ------------------------------------------------ what the office has, and again after a full replay
    Future<Map<String, Object>> count() async {
      final queue = (await nina.get('/review-queue', {'pageSize': 100})).objects('items');
      final signatures = await nina.get('/jobs/$jobId/signatures');
      return {
        'status': (await officeJob())['status']!,
        'assets': (await _evidence(nina, jobId)).keys.toSet(),
        'documents': {for (final d in await officeDocuments()) d['id']},
        'issues': {for (final i in (await nina.get('/jobs/$jobId/issues')).objects('items')) i['issueId']},
        'submissions': queue.where((q) => q['jobId'] == jobId && q['itemType'] == 'field_submitted').length,
        'signed': signatures.objects('cards').where((c) => c['status'] == 'signed').length,
      };
    }

    final once = await count();
    expect(once['status'], anyOf('field_submitted', 'in_review'));
    var sentAgain = 0;
    for (final fresh in [false, true]) {
      for (final field in [leo, jack]) {
        field.phone.http.freshKeys = fresh;
        await field.phone.db
            .update(field.phone.db.captureQueueItems)
            .write(const CaptureQueueItemsCompanion(state: Value(QueueItemState.queued), syncedAt: Value(null)));
        final replay = await field.sync(expectClean: false);
        expect(replay.failed, 0);
        sentAgain += replay.attempted;
      }
      expect(await count(), once);
    }
    step(
      'office: ${(once['assets']! as Set).length} assets, ${(once['documents']! as Set).length} certificate, '
      '${(once['issues']! as Set).length} issue, job ${once['status']}; unchanged after sending all items again with the '
      'same and with new keys ($sentAgain requests)',
    );

    // ------------------------------------------------ another company
    final joined = await joinOtherCompany(other.phone);
    final client = other.phone.app.read(apiClientProvider);
    final paths = [
      '/field/issues/$issueId',
      '/field/jobs/$jobId/signatures',
      '/field/signature-requests/${fresh.requestId}',
      '/field/jobs/$jobId/design-review',
      '/field/jobs/$jobId/handoff',
      '/field/jobs/$jobId/field-submissions/latest',
      '/field/jobs/$jobId/documents',
      '/field/documents/${sent.receipt!.documentId}/download-url',
      '/field/tasks/${target.task.taskId}/history',
    ];
    for (final path in paths) {
      await expectLater(
        client.getJson(path),
        throwsA(isA<ApiError>().having((e) => e.statusCode, 'status', 404)),
        reason: path,
      );
    }
    step('isolation: an installer of ${joined.company!.tradingName} gets 404 on all ${paths.length} addresses of this job');
  }, timeout: const Timeout(Duration(minutes: 10)));
}

/// A field user with the phone they work on.
class _Field {
  _Field(this.phone);

  final LivePhone phone;
  late String jobId;
  int _serial = 0;

  ProviderContainer get app => phone.app;

  Future<Me> signIn(String email, String job) async {
    jobId = job;
    final me = await phone.signIn(email);
    await app.read(feedRepositoryProvider).profile().last;
    await refresh();
    return me;
  }

  Future<void> refresh() async {
    final result = await app.read(jobPackageRepositoryProvider).refresh(jobId, trigger: PackageTrigger.jobOpened);
    expect(result.isReady, isTrue, reason: '${result.outcome} ${result.error?.code}');
  }

  Future<JobView> view() async => buildJobView(
    (await app.read(jobPackageRepositoryProvider).load(jobId))!,
    await app.read(localEvidenceStoreProvider).loadJob(app.read(userScopeProvider)!, jobId),
  );

  LocationSnapshot _near(JobView view) {
    final pin = view.job.site!.pin!;
    return LocationSnapshot(access: LocationAccess.granted, reading: fixNorthOf(pin.lat, pin.lng, metres: 12));
  }

  Future<void> checkIn() async {
    final job = await view();
    final checkIns = app.read(checkInServiceProvider);
    await checkIns.checkIn(package: job.package, arrivalId: checkIns.newArrivalId(), location: _near(job));
  }

  /// Photographs or scans every open slot, like a day on site.
  Future<int> captureEverything({String? except}) async {
    var count = 0;
    while (true) {
      final job = await view();
      final task = job.tasks
          .where((t) => t.task.taskId != except && t.canCapture && !t.task.isLocationCheck && t.nextEmptySlot != null)
          .firstOrNull;
      if (task == null) return count;
      final slot = task.nextEmptySlot!;
      if (task.task.isSerialScan) {
        await _scan(job, task, slot);
      } else {
        await photo(task, slot.slot.slotId);
      }
      if (++count > 200) fail('capturing does not end at ${task.task.code}');
    }
  }

  Future<CaptureRecord> photo(TaskView task, String slotId) async {
    final job = await view();
    phone.camera.image = uniqueJpeg();
    final target = CaptureTarget(package: job.package, task: task.task, slot: task.slot(slotId)!.slot);
    final session = await app.read(cameraGatewayProvider).open(target.defaultFacing);
    final captures = app.read(captureServiceProvider);
    final draft = await captures.capture(target: target, camera: session, location: _near(job));
    await session.dispose();
    await captures.accept(draft.id);
    return draft;
  }

  Future<void> _scan(JobView job, TaskView task, SlotView slot) async {
    phone.camera.image = uniqueJpeg();
    phone.barcodes.codes = [
      DecodedCode(value: 'LIVE${DateTime.now().millisecondsSinceEpoch}N${_serial++}', symbology: 'code128'),
    ];
    final target = CaptureTarget(package: job.package, task: task.task, slot: slot.slot);
    final session = await app.read(cameraGatewayProvider).open(target.defaultFacing);
    final frame = await app
        .read(serialScannerProvider)
        .scan(target: target, camera: session, location: _near(job));
    await session.dispose();
    await app
        .read(captureServiceProvider)
        .saveSerial(
          target: target,
          captureId: frame.captureId,
          value: frame.codes.single.value,
          code: frame.codes.single,
        );
  }

  Future<int> pending() => app.read(syncQueueProvider).pendingCount(app.read(userScopeProvider)!.userId);

  Future<SyncRunReport> sync({bool expectClean = true}) async {
    final scope = app.read(userScopeProvider)!;
    final report = await app
        .read(syncEngineProvider)
        .run(userId: scope.userId, companyId: scope.companyId, ignoreBackoff: true);
    if (expectClean) {
      final items = await phone.db.select(phone.db.captureQueueItems).get();
      expect(
        [
          for (final i in items)
            if (i.state != QueueItemState.synced) '${i.kind}:${i.state.name}:${i.lastErrorCode}:${i.lastErrorMessage}',
        ],
        isEmpty,
      );
    }
    await refresh();
    return report;
  }

  Future<Handoff> handoff() async => (await _fresh(app.read(handoffRepositoryProvider).handoff(jobId)));

  Future<SubmissionReceipt> submit() async => app
      .read(handoffRepositoryProvider)
      .submit(jobId, lines: handoffLines(await handoff(), await view()), queueCount: await pending());

  Future<JobSignatures> signatures() => _fresh(app.read(signingRepositoryProvider).signatures(jobId));

  Future<SignatureRequest> ownRequest() async {
    final own = (await signatures()).signers.firstWhere(
      (s) => s.isCurrentUser && s.status != SignatureStatus.invalidated && s.status != SignatureStatus.signed,
    );
    return _fresh(app.read(signingRepositoryProvider).request(own.requestId!));
  }

  Future<SignatureReceipt> sign(SignatureRequest request) async => app
      .read(signingRepositoryProvider)
      .sign(request, await _ink(request.minInk), signedAt: DateTime.now());
}

/// The answer of the server, not the saved copy.
Future<T> _fresh<T>(Stream<Feed<T>> feed) async {
  final last = await feed.last;
  expect(last.error, isNull, reason: '${last.error?.code}');
  return last.data as T;
}

Future<void> _refused(Future<Object?> action, String code, {int? status}) => expectLater(
  action,
  throwsA(
    isA<ApiError>()
        .having((e) => e.code, 'code', status == 404 ? anything : code)
        .having((e) => e.statusCode, 'status', status ?? isNotNull),
  ),
);

Future<void> _until(bool Function() done) async {
  for (var i = 0; i < 500 && !done(); i++) {
    await Future<void>.delayed(const Duration(milliseconds: 10));
  }
  expect(done(), isTrue);
}

Future<SignatureInk> _ink(MinimumInk minimum) async {
  final pad = SignaturePadController();
  const size = Size(320, 135);
  for (final x in [20.0, 110.0, 200.0]) {
    pad
      ..begin(Offset(x, 90), Duration.zero, size)
      ..extend(Offset(x + 40, 20), const Duration(milliseconds: 200))
      ..extend(Offset(x + 80, 100), const Duration(milliseconds: 400))
      ..end();
  }
  expect(pad.hasEnoughInk(minimum), isTrue);
  final ink = await pad.export(inkColour: SignaturePad.ink, strokeWidth: SignaturePad.strokeWidth);
  pad.dispose();
  return ink;
}

Future<Map<String, Map<String, Object?>>> _evidence(OfficeSession office, String jobId) async {
  final result = <String, Map<String, Object?>>{};
  String? cursor;
  do {
    final page = await office.get('/jobs/$jobId/evidence', {'cursor': ?cursor});
    for (final item in page.objects('items')) {
      result[item['assetId']! as String] = item;
    }
    cursor = page['nextCursor'] as String?;
  } while (cursor != null);
  return result;
}

/// A small valid PDF, different every time.
Uint8List _pdf() {
  final body =
      '%PDF-1.4\n% ${DateTime.now().microsecondsSinceEpoch}\n'
      '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n'
      '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
      '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n'
      'trailer<</Root 1 0 R>>\n%%EOF\n';
  return Uint8List.fromList(latin1.encode(body));
}
