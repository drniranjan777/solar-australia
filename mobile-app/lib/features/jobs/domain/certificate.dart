import '../../../core/documents/document_models.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/utils/formatters.dart';
import 'checklist_rows.dart';

/// The certificate the office has on record: the newest one that was not
/// replaced. [documents] are newest first; null while none is known.
JobDocument? certificateOnRecord(List<JobDocument> documents) {
  final own = documents.where((d) => d.group == DocumentGroup.coes.wire);
  return own.where((d) => d.displayState != 'superseded').firstOrNull ?? own.firstOrNull;
}

/// Pill of a document on the server (field-app-2 §0.4).
RowStatus documentStatus(JobDocument document) => switch (document.displayState) {
      'reviewed' => const RowStatus(tone: Tone.green, icon: 'circle-check', state: 'Reviewed'),
      'returned' => const RowStatus(tone: Tone.red, icon: 'alert-circle', state: 'Returned'),
      'blocked' => const RowStatus(tone: Tone.red, icon: 'alert-circle', state: 'File rejected'),
      'scanning' => const RowStatus(tone: Tone.blue, icon: 'clock-3', state: 'Checking file'),
      'pending' => const RowStatus(tone: Tone.yellow, icon: 'clock-3', state: 'In review'),
      'superseded' => const RowStatus(tone: Tone.neutral, icon: 'minus', state: 'Replaced'),
      _ => const RowStatus(tone: Tone.neutral, icon: 'circle-dashed', state: 'Not known'),
    };

/// `COES-1048.pdf (v2)`
String documentName(JobDocument document) => '${document.fileName} (${document.versionLabel})';

/// Message of "Certificate returned". [instructions] come from the correction
/// and stand in for a reason the document does not carry.
String returnedCertificateText(JobDocument? document, String? instructions) {
  final returned = document?.displayState == 'returned' ? document!.returnReason : null;
  final reason = [returned, instructions].map(_filled).nonNulls.firstOrNull;
  return '${reason == null ? 'The office returned the certificate.' : asSentence(reason)} Upload a corrected file.';
}

String? _filled(String? text) => text == null || text.trim().isEmpty ? null : text;
