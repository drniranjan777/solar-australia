import '../field/local_evidence.dart';
import '../field/models/job_package.dart';

/// Stored form of a serial: no white space, upper case, leading zeros kept.
/// Same rule as the server.
String normaliseSerial(String value) => value.replaceAll(RegExp(r'\s+'), '').toUpperCase();

enum SerialFormatCheck { matched, mismatch, noPattern }

/// Advisory check against the catalogue pattern; it never blocks a capture. A
/// pattern that is not a valid expression counts as absent.
SerialFormatCheck serialFormatCheck(String value, String? pattern) {
  if (pattern == null || pattern.trim().isEmpty) return SerialFormatCheck.noPattern;
  try {
    return RegExp(pattern).hasMatch(value.trim()) ? SerialFormatCheck.matched : SerialFormatCheck.mismatch;
  } on FormatException {
    return SerialFormatCheck.noPattern;
  }
}

/// Where a serial already exists on this job, as far as this device knows.
class LocalDuplicate {
  const LocalDuplicate({required this.value, required this.slotLabel, this.slotId, this.serialId});

  final String value;
  final String slotLabel;
  final String? slotId;

  /// Local record id when the earlier scan was made on this device.
  final String? serialId;
}

/// Offline duplicate pre-check (M12): the value is already on another slot of
/// the same product on this job. The server repeats the check across jobs.
LocalDuplicate? findLocalDuplicate({
  required String value,
  required JobPackage package,
  required LocalEvidence local,
  required PackageTask task,
  required TaskSlot slot,
}) {
  final wanted = normaliseSerial(value);
  final model = _modelOf(package, task, slot);

  String label(PackageTask t, TaskSlot? s) => s?.label.isNotEmpty ?? false ? s!.label : t.label;

  for (final record in local.serials) {
    if (record.row.value != wanted || record.row.slotId == slot.slotId) continue;
    if (record.syncState == LocalSyncState.duplicate) continue;
    final t = package.task(record.row.taskId);
    final s = t?.slots.where((x) => x.slotId == record.row.slotId).firstOrNull;
    if (t == null || _modelOf(package, t, s) != model) continue;
    return LocalDuplicate(value: wanted, slotLabel: label(t, s), slotId: record.row.slotId, serialId: record.id);
  }
  for (final known in package.knownSerials) {
    if (normaliseSerial(known.value) != wanted) continue;
    final t = package.task(known.taskId);
    final s = t?.slots.where((x) => x.slotNo == known.slotNo).firstOrNull;
    if (t == null || s?.slotId == slot.slotId || _modelOf(package, t, s) != model) continue;
    return LocalDuplicate(value: wanted, slotLabel: label(t, s), slotId: s?.slotId);
  }
  return null;
}

/// Product identity of a slot: the uniqueness rule is per model, not per job.
String? _modelOf(JobPackage package, PackageTask task, TaskSlot? slot) {
  final line = package.line(slot?.equipmentLineId ?? task.equipmentLineId);
  return line == null ? null : '${line.category.name}|${line.brand}|${line.model}';
}
