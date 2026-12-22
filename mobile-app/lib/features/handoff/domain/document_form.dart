import 'package:flutter/foundation.dart';
import 'package:intl/intl.dart';

import '../../../core/documents/document_models.dart';
import '../../../core/documents/document_service.dart';
import '../../../core/utils/field_formatters.dart';

/// Details of a document as typed on M52. Dates are calendar days.
@immutable
class DocumentForm {
  const DocumentForm({required this.group, required this.reference, this.issueDate});

  final DocumentGroup group;
  final String reference;
  final DateTime? issueDate;

  String? get cleanReference => reference.trim().isEmpty ? null : reference.trim();

  String? get referenceError {
    final value = cleanReference;
    if (value == null) return group == DocumentGroup.coes ? 'Enter the certificate reference.' : null;
    return DocumentService.certificateReferencePattern.hasMatch(value)
        ? null
        : 'Use 3 to 60 letters, numbers, spaces, hyphens or slashes.';
  }

  /// [today] is the day in the company's time zone, as the server checks it.
  String? issueDateError(DateTime today) {
    final date = issueDate;
    if (date == null) return group == DocumentGroup.coes ? 'Enter the issue date.' : null;
    return date.isAfter(today) ? "The issue date can't be in the future." : null;
  }
}

/// `17/12/2026`
String formatDay(DateTime day) => '${_two(day.day)}/${_two(day.month)}/${day.year}';

/// `17 Dec 2026`
String longDay(DateTime day) => DateFormat('d MMM yyyy', 'en_US').format(day);

/// `2026-12-17`
String wireDay(DateTime day) => '${day.year}-${_two(day.month)}-${_two(day.day)}';

/// Reads `2026-12-17`; null for anything else.
DateTime? parseWireDay(String? value) {
  final match = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(value ?? '');
  return match == null ? null : DateTime.utc(int.parse(match[1]!), int.parse(match[2]!), int.parse(match[3]!));
}

String _two(int n) => n.toString().padLeft(2, '0');

/// `v2` when the job already has a certificate; null for the first one, or when
/// the server's versions are not numbered.
String? nextVersionLabel(List<JobDocument> documents, DocumentGroup group) {
  if (group != DocumentGroup.coes) return null;
  final numbers = [
    for (final d in documents)
      if (d.group == group.wire)
        if (int.tryParse(d.versionLabel.replaceFirst(RegExp('^v'), '')) case final int n) n,
  ];
  return numbers.isEmpty ? null : 'v${numbers.reduce((a, b) => a > b ? a : b) + 1}';
}

/// Why a chosen file was not taken.
String documentFailureText(DocumentException error) => switch (error.failure) {
      DocumentFailure.unsupportedType => 'Choose a PDF, JPG or PNG file.',
      DocumentFailure.tooLarge => error.maxBytes == null
          ? 'This file is too large.'
          : 'This file is larger than ${sizeLimit(error.maxBytes!)}.',
      DocumentFailure.empty => 'This file is empty. Choose another file.',
      DocumentFailure.storageFull => 'There is not enough free space on this device to keep the file.',
      DocumentFailure.notSaved => 'The file could not be saved on this device. Try again.',
    };

/// `25 MB`, in the unit the office set the limit in.
String sizeLimit(int bytes) => bytes % (1024 * 1024) == 0
    ? '${bytes ~/ (1024 * 1024)} MB'
    : '${FieldFormatters.number(bytes / 1000000)} MB';

/// `1.4 MB`; small files in kB, so none reads "0.0 MB".
String fileSize(int bytes) => bytes < 100000
    ? '${(bytes / 1000).ceil()} kB'
    : FieldFormatters.megabytes(bytes);
