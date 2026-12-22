import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/documents/document_models.dart';
import 'package:solara_field/features/jobs/domain/certificate.dart';

import '../../support/signing_fixtures.dart';

void main() {
  JobDocument doc(Map<String, Object?> json) => JobDocument.fromJson(jobDocumentJson(json));

  test('the certificate on record is the newest one that was not replaced', () {
    final found = certificateOnRecord([
      doc({'documentId': 'other', 'group': 'other'}),
      doc({'documentId': 'v3', 'displayState': 'superseded'}),
      doc({'documentId': 'v2'}),
      doc({'documentId': 'v1'}),
    ]);
    expect(found!.documentId, 'v2');
    expect(certificateOnRecord([doc({'group': 'other'})]), isNull);
  });

  test('the reason of the office becomes a sentence once', () {
    String text(String? reason, [String? instructions]) =>
        returnedCertificateText(doc({'displayState': 'returned', 'returnReason': reason}), instructions);
    expect(text('Wrong address'), 'Wrong address. Upload a corrected file.');
    expect(text('Wrong address.'), 'Wrong address. Upload a corrected file.');
    expect(text(' ', 'Page 2 is missing'), 'Page 2 is missing. Upload a corrected file.');
    expect(returnedCertificateText(null, null), 'The office returned the certificate. Upload a corrected file.');
    // A newer upload has no reason; that of an older one is not shown for it.
    expect(returnedCertificateText(doc({'returnReason': 'Old'}), null), startsWith('The office returned'));
  });

  test('a state the app does not know is not called reviewed', () {
    expect(documentStatus(doc({'displayState': 'something_new'})).state, 'Not known');
  });
}
