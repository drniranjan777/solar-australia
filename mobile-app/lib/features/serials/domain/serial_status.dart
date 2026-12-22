import '../../../core/field/local_evidence.dart';
import '../../../core/field/rules/job_view.dart';

/// State of the serial of a slot. On a scan task that is the slot's own state;
/// on a label photo task (INV-01) the photo and its serial move separately.
SlotStatus serialStatus(TaskView task, SlotView slot) {
  if (task.task.isSerialScan) return slot.status;
  if (!slot.slot.required) return SlotStatus.notRequired;
  final local = slot.serial;
  final onServer = slot.slot.serialValue != null;
  if (local != null && !(local.row.acknowledgedAt != null && onServer)) {
    return switch (local.syncState) {
      LocalSyncState.synced => SlotStatus.received,
      LocalSyncState.queued => SlotStatus.queued,
      LocalSyncState.uploading => SlotStatus.uploading,
      LocalSyncState.failed => SlotStatus.failed,
      LocalSyncState.refused => SlotStatus.refused,
      LocalSyncState.held => SlotStatus.held,
      LocalSyncState.duplicate => SlotStatus.duplicate,
      LocalSyncState.draft => SlotStatus.missing,
    };
  }
  if (!onServer) return SlotStatus.missing;
  return switch (slot.slot.state) {
    'accepted' => SlotStatus.accepted,
    'flagged' => SlotStatus.flagged,
    'restricted' => SlotStatus.held,
    'duplicate' => SlotStatus.duplicate,
    _ => SlotStatus.received,
  };
}

/// State of the photo of a slot. A duplicate serial says nothing against the
/// label photo it was read from.
SlotStatus photoStatus(TaskView task, SlotView slot) =>
    slot.status == SlotStatus.duplicate && !task.task.isSerialScan && slot.slot.assetId != null
        ? SlotStatus.received
        : slot.status;

/// Capture or asset id under which the scan of a slot can be opened; null when
/// this device knows neither.
String? frameIdOf(SlotView slot) => slot.serial?.row.sourceCaptureId ?? slot.slot.assetId;

/// Counts of a set of serial slots.
class SerialCounts {
  SerialCounts._(this.required, this.synced, this.covered, this.waiting, this.held, this.distinctSynced);

  factory SerialCounts.of(TaskView task, Iterable<SlotView> slots) {
    var required = 0, synced = 0, covered = 0, waiting = 0, held = 0;
    final values = <String>{};
    for (final slot in slots.where((s) => s.slot.required)) {
      final status = serialStatus(task, slot);
      required++;
      if (status.isReceived) {
        synced++;
        if (slot.serialValue != null) values.add(slot.serialValue!);
      }
      if (status.isCovered) covered++;
      if (status.isWaiting) waiting++;
      if (status == SlotStatus.held || status == SlotStatus.flagged) held++;
    }
    return SerialCounts._(required, synced, covered, waiting, held, values.length);
  }

  final int required;

  /// Acknowledged by the server.
  final int synced;

  /// [synced] plus what waits on this device or with the office.
  final int covered;
  final int waiting;
  final int held;

  /// Different serials among [synced]: one unit, one serial.
  final int distinctSynced;

  int get missing => required - covered;
  bool get allSynced => required > 0 && synced >= required;
}
