import 'package:flutter/foundation.dart';

import '../../../core/field/local_evidence.dart';

/// A refused record that was recorded again, and what took its place.
@immutable
class SetAsideOption {
  const SetAsideOption({
    required this.label,
    required this.taskId,
    required this.slotId,
    required this.replacementState,
    required this.replacedAt,
    this.capture,
    this.serial,
  });

  final String label;
  final String taskId;
  final String slotId;

  /// Refused photo; null when only its serial was refused.
  final CaptureRecord? capture;

  /// Serial read from [capture], or the refused serial itself.
  final SerialRecord? serial;
  final LocalSyncState replacementState;
  final DateTime replacedAt;

  String get id => capture?.id ?? serial!.id;

  /// Queue items that leave the queue together: a serial must never be sent
  /// without the photo it was read from.
  List<String> get itemIds => [?capture?.id, ?serial?.id];

  String? get refusalCode => (capture?.queueItem ?? serial?.queueItem)?.lastErrorCode;
}

/// Refused records of [local] whose slot has a later one that the server has or
/// is about to get. A record without such a replacement is never offered: it is
/// the only evidence of its slot.
List<SetAsideOption> setAsideOptions(LocalEvidence local) {
  final options = <SetAsideOption>[];
  for (final (i, capture) in local.captures.indexed) {
    if (capture.syncState != LocalSyncState.refused) continue;
    final serial = local.serials.where((s) => s.row.sourceCaptureId == capture.id).lastOrNull;
    final replacement = local.captures.skip(i + 1).where((c) {
      if (c.row.taskId != capture.row.taskId || c.row.slotId != capture.row.slotId || !_counts(c.syncState)) return false;
      if (serial == null) return true;
      return local.serials.any((s) => s.row.sourceCaptureId == c.id && _counts(s.syncState));
    }).lastOrNull;
    if (replacement == null) continue;
    options.add(SetAsideOption(
      label: capture.row.label,
      taskId: capture.row.taskId,
      slotId: capture.row.slotId,
      capture: capture,
      serial: serial,
      replacementState: replacement.syncState,
      replacedAt: replacement.row.capturedAt,
    ));
  }
  for (final (i, serial) in local.serials.indexed) {
    final own = serial.queueItem;
    // Its photo arrived, so only the serial is set aside.
    if (own == null || LocalSyncState.ofQueueItem(own) != LocalSyncState.refused && !_isRefusedDuplicate(serial)) continue;
    if (options.any((o) => o.serial?.id == serial.id)) continue;
    final photo = local.captures.where((c) => c.id == serial.row.sourceCaptureId).firstOrNull;
    if (photo != null && photo.syncState == LocalSyncState.refused) continue;
    final replacement = local.serials
        .skip(i + 1)
        .where((s) => s.row.taskId == serial.row.taskId && s.row.slotId == serial.row.slotId && _counts(s.syncState))
        .lastOrNull;
    if (replacement == null) continue;
    options.add(SetAsideOption(
      label: own.label,
      taskId: serial.row.taskId,
      slotId: serial.row.slotId,
      serial: serial,
      replacementState: replacement.syncState,
      replacedAt: replacement.row.capturedAt,
    ));
  }
  return options;
}

bool _counts(LocalSyncState state) => state.isWaiting || state.isAcknowledged || state == LocalSyncState.held;

bool _isRefusedDuplicate(SerialRecord serial) => serial.queueItem?.lastErrorCode == 'DUPLICATE_SERIAL';
