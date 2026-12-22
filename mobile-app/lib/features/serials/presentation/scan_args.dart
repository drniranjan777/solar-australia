import '../../../core/capture/barcode_gateway.dart';
import '../domain/duplicate_finding.dart';

/// `extra` of M14: the code read from the draft frame. Null when nothing was
/// read and the serial is to be typed. Never part of a path.
class ScanResultArgs {
  const ScanResultArgs({this.code});

  final DecodedCode? code;
}

/// `extra` of M12.
class DuplicateArgs {
  const DuplicateArgs({required this.finding, this.openedFromResult = false});

  final DuplicateFinding finding;

  /// M14 is underneath and still owns the unsaved scan.
  final bool openedFromResult;
}
