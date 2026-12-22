import 'package:flutter/foundation.dart';

import '../../../core/capture/serial_rules.dart';

/// Why a serial was typed (`correctionReason` of the field API).
enum ManualReason {
  labelDamaged('label_damaged', 'Label damaged'),
  barcodeUnreadable('barcode_unreadable', 'Barcode unreadable'),
  other('other', 'Other');

  const ManualReason(this.wire, this.label);

  final String wire;
  final String label;
}

/// Permission of the field API to type a serial.
const String manualSerialPermission = 'evidence.manual_serial';

/// A typed serial with its mandatory explanation (M14 "Correct manually").
@immutable
class ManualSerial {
  const ManualSerial({required this.value, required this.reason, required this.note});

  final String value;
  final ManualReason reason;
  final String note;

  static const int valueMinLength = 3;
  static const int valueMaxLength = 40;
  static const int noteMinLength = 10;
  static const int noteMaxLength = 500;

  static String? valueError(String input) {
    final length = normaliseSerial(input).length;
    if (length == 0) return 'Enter the serial from the label.';
    return length < valueMinLength || length > valueMaxLength
        ? 'Enter $valueMinLength to $valueMaxLength characters.'
        : null;
  }

  static String? noteError(String input) {
    final length = input.trim().length;
    return length < noteMinLength || length > noteMaxLength
        ? 'Describe the label in $noteMinLength to $noteMaxLength characters.'
        : null;
  }
}
