import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/signing/signing_models.dart';
import 'package:solara_field/core/time/site_time.dart';
import 'package:solara_field/features/signatures/domain/signature_text.dart';

import '../../support/signing_fixtures.dart';

void main() {
  final time = SiteTime(siteZone);
  final signedDay = DateTime.utc(2026, 12, 17, 3);

  JobSigner signer(Map<String, Object?> json) => JobSigner.fromJson(json);

  test('a signed row gives the time on site, with the day once it is past', () {
    final row = signer(signerJson('installer', 'Leo Chen', status: 'signed'));
    expect(signerSubtitle(row, time, signedDay), 'Leo Chen • 13:04');
    expect(signerSubtitle(row, time, signedDay.add(const Duration(days: 1))), 'Leo Chen • 17 Dec • 13:04');
  });

  test('a sent link gives its expiry, a blocked row its reason', () {
    final sent = signer({
      ...signerJson('customer', 'Amelia Park', status: 'link_sent'),
      'linkExpiresAt': '2026-12-18T02:40:00.000Z',
    });
    expect(signerSubtitle(sent, time, signedDay), 'Amelia Park • expires 18 Dec • 13:40');
    final blocked = signer({
      ...signerJson('installer', '', status: 'blocked', reason: 'Declaration wording not configured'),
      'signerName': null,
    });
    expect(signerSubtitle(blocked, time, signedDay), 'Declaration wording not configured');
  });

  test('a status this version does not know is not shown as signed or pending', () {
    expect(signerPill(SignatureStatus.parse('something_new')).label, 'Not known');
    expect(isOpenRequest(SignatureStatus.unknown), isFalse);
  });

  test('a request the office has not announced can still be opened by its signer', () {
    final signatures = JobSignatures.fromJson(jobSignaturesJson({
      'signers': [
        signerJson('designer', 'Zoe Lin', requestId: 'request-2'),
        signerJson('installer', 'Leo Chen', status: 'not_requested', isCurrentUser: true, requestId: 'request-1'),
      ],
    }));
    expect(signatures.ownRequest?.requestId, 'request-1');
    expect(signatures.waitingText, 'Waiting for: Designer, Installer.');
    expect(signatures.professionalsComplete, isFalse);
  });

  test('a replaced request no longer counts once its successor is signed', () {
    final signatures = JobSignatures.fromJson(jobSignaturesJson({
      'signers': [
        signerJson('installer', 'Leo Chen', status: 'invalidated', requestId: 'request-1'),
        signerJson('installer', 'Leo Chen', status: 'signed', requestId: 'request-5'),
      ],
    }));
    expect(signatures.professionals.map((s) => s.requestId), ['request-5']);
    expect(signatures.professionalsComplete, isTrue);
    expect(signatures.waitingText, isNull);
  });

  test('link lifetimes read in hours up to a week', () {
    expect([24, 72, 168, 1].map(linkLifetime), ['24 hours', '72 hours', '7 days', '1 hour']);
  });

  test('the message names only the contacts a link went to', () {
    expect(
      sentLinkText(SentLink.fromJson(sentLinkJson())),
      'Secure link sent to a•••@example.test and 0491 ••• 006.',
    );
    expect(
      sentLinkText(SentLink.fromJson({...sentLinkJson(), 'sentToMobileMasked': null})),
      'Secure link sent to a•••@example.test.',
    );
  });

  test('design figures: lines are joined and missing ratings are said to be missing', () {
    final full = DesignReview.fromJson(designReviewJson({
      'panelLines': [
        {'qty': 22, 'w': 500},
        {'qty': 4, 'w': 440},
      ],
    }));
    expect(full.pvArray, '22 × 500 W + 4 × 440 W');
    expect((full.dcCapacity, full.inverter, full.usableStorage), ('11 kW', '10 kW AC', '30 kWh'));

    final partial = DesignReview.fromJson(designReviewJson({
      'panelLines': [
        {'qty': 22, 'w': 500},
        {'qty': 4, 'w': null},
      ],
      'dcKw': null,
      'inverterAcKw': null,
      'batteryUsableKwh': null,
    }));
    expect(partial.pvArray, '22 × 500 W + 4 panels, rating not entered');
    expect(partial.dcCapacity, 'Not entered', reason: 'the sum would leave out four panels');
    expect(partial.inverter, 'Not entered');
    expect(partial.usableStorage, 'Not entered');
    expect(
      DesignReview.fromJson(designReviewJson({'hasStorage': false, 'batteryUsableKwh': null})).usableStorage,
      isNull,
      reason: 'a job without storage has no such row',
    );
  });
}
