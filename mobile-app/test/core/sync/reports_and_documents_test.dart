import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/documents/document_models.dart';
import 'package:solara_field/core/documents/document_providers.dart';
import 'package:solara_field/core/documents/document_service.dart';
import 'package:solara_field/core/field/field_providers.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/issues/issue_providers.dart';
import 'package:solara_field/core/issues/report_service.dart';
import 'package:solara_field/core/signing/signing_providers.dart';

import '../../support/fakes.dart';
import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';
import '../../support/harness.dart';
import '../../support/signing_fixtures.dart';

/// Reports and documents: recorded offline, sent by the queue.
void main() {
  late TestEnv env;
  late FakeFieldServer server;
  late ProviderContainer container;

  Future<void> start({int? partSize}) async {
    env = TestEnv();
    server = env.useServer(partSize: partSize);
    container = await env.signedInContainer();
  }

  group('reports', () {
    setUp(start);

    ReportService reports() => container.read(reportServiceProvider);
    Future<ReportRecord> record(String id) async => (await reports().watchReport(id).first)!;
    Future<String> hold() => reports().raiseHold(
          jobId: jobId,
          jobNumber: 'SL-1048',
          taskId: taskId('ARR-02'),
          targetLabel: 'Property photo',
          reason: HoldReason.originalUnavailable,
          details: 'The photo was never taken on arrival.',
          search: (originalFound: false, queueCount: 0),
        );

    test('a hold raised offline is kept and sent later', () async {
      server.override = (_) => const FakeResponse.offline();
      final id = await hold();
      await env.syncNow(container);
      expect((await record(id)).isAcknowledged, isFalse);
      expect((await record(id)).isRefused, isFalse);

      server.override = null;
      await env.syncNow(container, ignoreBackoff: true);
      final sent = await record(id);
      expect((sent.isAcknowledged, sent.row.reference, sent.row.resultIssueId), (true, 'CMP-0001', 'hold-1'));
      expect(server.reports[id]!['reasonCode'], 'original_unavailable');
      expect(server.reports[id]!['localSearch'], {'originalFound': false, 'queueCount': 0});
    });

    test('escalations and declaration reports keep their references', () async {
      final escalation = await reports().escalate(
        jobId: jobId,
        jobNumber: 'SL-1048',
        issueId: 'issue-1',
        targetLabel: 'Panel 05 serial',
        reason: HoldReason.stageMissed,
        details: 'The panel is already under the rail.',
      );
      await env.syncNow(container);
      final wrong = await reports().reportSignatureIssue(
        jobId: jobId,
        jobNumber: 'SL-1048',
        requestId: 'request-1',
        targetLabel: 'Installer declaration',
        type: SignatureIssueType.declarationIssue,
        reason: 'equipment_details',
        note: 'The inverter model is wrong.',
      );
      await env.syncNow(container);
      expect((await record(escalation)).row.reference, 'CMP-0001');
      expect((await record(wrong)).row.reference, 'REQ-0002');
    });

    test('an existing hold is named, and the refused report can be set aside', () async {
      server.override = (r) => r.method == 'POST'
          ? FakeResponse.error(409, 'HOLD_EXISTS', extra: {
              'details': {'issueId': 'hold-9', 'reference': 'CMP-0009'},
            })
          : null;
      final id = await hold();
      await env.syncNow(container);
      final refused = await record(id);
      expect((refused.isRefused, refused.coveredByExistingHold, refused.row.reference), (true, true, 'CMP-0009'));

      await reports().setAside(id);
      final aside = await record(id);
      expect((aside.queueItem, aside.isRefused, aside.isAcknowledged), (null, true, false));
      expect(aside.row.details, 'The photo was never taken on arrival.');
    });

    test('a refused report can be sent again unchanged', () async {
      server.override = (r) => r.method == 'POST' ? FakeResponse.error(403, 'FORBIDDEN') : null;
      final id = await hold();
      await env.syncNow(container);
      expect((await record(id)).isRefused, isTrue);
      server.override = null;
      await reports().resend(id);
      await env.syncNow(container);
      expect((await record(id)).isAcknowledged, isTrue);
    });

    test('the server already has the original', () async {
      server.override = (r) => r.method == 'POST'
          ? FakeResponse.error(409, 'TASK_COMPLETE', extra: {
              'details': {'receivedAt': '2026-12-17T01:00:00.000Z'},
            })
          : null;
      final id = await hold();
      await env.syncNow(container);
      expect((await record(id)).originalArrived, isTrue);
    });
  });

  group('documents', () {
    DocumentService documents() => container.read(documentServiceProvider);

    Future<DocumentRecord> choose({Uint8List? bytes}) async {
      env.documentPicker.next = FakePickedDocument('COES-1048.pdf', bytes ?? testPdf);
      return (await documents().choose(jobId: jobId, jobNumber: 'SL-1048'))!;
    }

    Future<DocumentRecord> send(DocumentRecord chosen) async {
      await documents().send(chosen.id, group: DocumentGroup.coes, certificateReference: 'COES 1048');
      await env.syncNow(container, ignoreBackoff: true);
      return (await documents().find(chosen.id))!;
    }

    Matcher failsWith(DocumentFailure failure) =>
        throwsA(isA<DocumentException>().having((e) => e.failure, 'failure', failure));

    test('is encrypted at once, its temporary copy removed, then sent and dropped here', () async {
      await start();
      final chosen = await choose();
      expect(chosen.syncState, LocalSyncState.draft);
      expect(env.documentPicker.next!.discarded, isTrue);
      final sent = await send(chosen);
      expect(sent.syncState, LocalSyncState.synced);
      expect((sent.receipt?.versionLabel, sent.receipt?.reviewerName, sent.row.vaultFile), ('v1', 'Mia Hart', null));
      expect((server.documents[chosen.id]!['request']! as Map)['certificateReference'], 'COES 1048');
      expect(env.vault.files, isEmpty);
    });

    test('goes in parts when the server says so', () async {
      await start(partSize: 8);
      final chosen = await choose();
      expect((await send(chosen)).syncState, LocalSyncState.synced);
      expect(server.documentUploads.values.single.parts.length, greaterThan(1));
    });

    test('a lost registration answer does not register twice or look like a duplicate', () async {
      await start();
      final chosen = await choose();
      server.loseAnswerTo = '/documents';
      expect((await send(chosen)).syncState, isNot(LocalSyncState.synced));
      server.loseAnswerTo = null;
      await env.syncNow(container, ignoreBackoff: true);
      expect((await documents().find(chosen.id))!.syncState, LocalSyncState.synced);
      expect(server.documents, hasLength(1));
    });

    test('a duplicate names the earlier document and can be discarded', () async {
      await start();
      await send(await choose());
      final second = await send(await choose());
      expect(second.syncState, LocalSyncState.refused);
      expect(second.duplicateOf, (fileName: 'COES-1048.pdf', versionLabel: 'v1'));
      expect(await documents().discard(second.id), isTrue);
      expect(await documents().find(second.id), isNull);
      expect(env.vault.files, isEmpty);
    });

    test('a document on its way cannot be discarded', () async {
      await start();
      final chosen = await choose();
      server.override = (_) => const FakeResponse.offline();
      expect((await send(chosen)).syncState, isNot(LocalSyncState.refused));
      expect(await documents().discard(chosen.id), isFalse);
      expect(env.vault.files, hasLength(1));
    });

    test('other content, empty and too large files are refused, with the configured limit', () async {
      await start();
      await expectLater(choose(bytes: Uint8List.fromList([1, 2, 3])), failsWith(DocumentFailure.unsupportedType));
      await expectLater(choose(bytes: Uint8List(0)), failsWith(DocumentFailure.empty));
      server.profile = {
        ...server.profile,
        'settings': {
          ...(server.profile['settings']! as Map<String, Object?>),
          'documentMaxBytes': 10,
          'documentMimeTypes': ['application/pdf'],
        },
      };
      await container.read(feedRepositoryProvider).profile().last;
      await expectLater(choose(), throwsA(isA<DocumentException>().having((e) => e.maxBytes, 'limit', 10)));
      expect(env.vault.files, isEmpty);
      expect(env.documentPicker.next!.discarded, isTrue);
    });

    test('a server document is fetched without the session token', () async {
      await start();
      server.jobDocuments.add(jobDocumentJson());
      expect((await documents().documents(jobId).last).data?.single.canOpen, isTrue);
      expect(await documents().download('document-1'), testPdf);
      final sent = env.adapter.requests.last;
      expect(sent.uri.host, 'storage.test');
      expect(sent.authorization, isNull);
      final names = {for (final name in sent.headers.keys) name.toLowerCase()};
      expect(names.where((n) => n.startsWith('x-')), isEmpty, reason: 'nothing about the device or app');
    });
  });

  test('the signature feeds and link options parse the documented shapes', () async {
    await start();
    final repository = container.read(signingRepositoryProvider);
    final signatures = (await repository.signatures(jobId).last).data!;
    expect((signatures.ownOpenRequest?.requestId, signatures.customer.unlocked), ('request-1', false));
    expect((await repository.designReview(jobId).last).data?.dcKw, 11);
    final options = await repository.linkOptions(jobId);
    expect((options.recipientMobile, options.ttlHours.length), ('0491 ••• 006', 3));
    final link = await repository.sendLink(jobId, signatureRequestId: 'request-4', channel: 'email', ttlHours: 24);
    expect(link.sentToEmailMasked, 'a•••@example.test');
  });
}
