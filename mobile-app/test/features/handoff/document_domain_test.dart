import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/documents/document_models.dart';
import 'package:solara_field/core/documents/document_service.dart';
import 'package:solara_field/features/handoff/domain/document_form.dart';
import 'package:solara_field/features/handoff/domain/document_receipt.dart';

import '../../support/signing_fixtures.dart';

void main() {
  final today = DateTime.utc(2026, 12, 17);
  DocumentForm form({DocumentGroup group = DocumentGroup.coes, String reference = 'DEMO-COES-1048', DateTime? date}) =>
      DocumentForm(group: group, reference: reference, issueDate: date);
  JobDocument document(Map<String, Object?> overrides) => JobDocument.fromJson(jobDocumentJson(overrides));

  test('a certificate needs its reference and issue date; other documents do not', () {
    expect(form(reference: ' ').referenceError, 'Enter the certificate reference.');
    expect(form().issueDateError(today), 'Enter the issue date.');
    expect(form(group: DocumentGroup.other, reference: '').referenceError, isNull);
    expect(form(group: DocumentGroup.other).issueDateError(today), isNull);
    expect(form(reference: 'A#1').referenceError, isNotNull);
    expect(form(reference: ' DEMO-COES-1048 ').cleanReference, 'DEMO-COES-1048');
  });

  test('the issue date may be today but not later', () {
    expect(form(date: today).issueDateError(today), isNull);
    expect(form(date: DateTime.utc(2026, 12, 18)).issueDateError(today), "The issue date can't be in the future.");
  });

  test('days keep their calendar date', () {
    final day = parseWireDay('2026-12-07')!;
    expect((formatDay(day), longDay(day), wireDay(day)), ('07/12/2026', '7 Dec 2026', '2026-12-07'));
    expect(parseWireDay('17/12/2026'), isNull);
    expect(parseWireDay(null), isNull);
  });

  test('the next version follows the newest certificate only', () {
    final documents = [
      document({'versionLabel': 'v2'}),
      document({'versionLabel': 'v1'}),
      document({'versionLabel': 'v7', 'group': 'stc_form'}),
    ];
    expect(nextVersionLabel(documents, DocumentGroup.coes), 'v3');
    expect(nextVersionLabel(documents, DocumentGroup.other), isNull);
    expect(nextVersionLabel(const [], DocumentGroup.coes), isNull);
  });

  test('sizes and refusals are said in words', () {
    expect((fileSize(1400000), fileSize(900)), ('1.4 MB', '1 kB'));
    expect(
      documentFailureText(const DocumentException(DocumentFailure.tooLarge, maxBytes: 25 * 1024 * 1024)),
      'This file is larger than 25 MB.',
    );
    expect(documentFailureText(const DocumentException(DocumentFailure.tooLarge)), 'This file is too large.');
    for (final failure in DocumentFailure.values) {
      expect(documentFailureText(DocumentException(failure)), isNotEmpty);
    }
  });

  test('the list of the office is newer than the receipt', () {
    final receipt = DocumentReceipt.fromJson(documentReceiptJson());
    expect(documentReviewLabel(receipt, null), 'Pending');
    expect(documentReviewLabel(receipt, document({'displayState': 'reviewed'})), 'Approved');
    expect(documentReviewLabel(receipt, document({'displayState': 'blocked'})), 'File rejected: failed safety check');
    expect(needsNewVersion(receipt, null), isFalse);
    expect(needsNewVersion(receipt, document({'displayState': 'returned'})), isTrue);
  });
}
