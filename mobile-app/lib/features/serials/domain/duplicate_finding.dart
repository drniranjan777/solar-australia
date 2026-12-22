import 'package:flutter/foundation.dart';

import '../../../core/capture/serial_rules.dart';
import '../../../core/field/local_evidence.dart';
import '../../../core/field/models/field_feeds.dart';
import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';

/// Where a serial is already recorded.
enum DuplicateScope {
  job,

  /// Another job of the same company.
  company,

  /// Another company. Nothing about that record is known or shown.
  platform,
  unknown;

  static DuplicateScope parse(String? wire) => switch (wire) {
        'job' => job,
        'tenant' || 'company' => company,
        'platform' => platform,
        _ => unknown,
      };

  /// The server keeps a platform duplicate for restricted review, so it can be
  /// saved. Every other duplicate cannot fill a slot.
  bool get blocksSaving => this != platform;
}

@immutable
class DuplicateFinding {
  const DuplicateFinding({required this.value, required this.scope, this.slotId, this.existing, this.registered = false});

  /// Answer of the server's duplicate check.
  factory DuplicateFinding.fromCheck(String value, DuplicateCheck check) {
    final scope = DuplicateScope.parse(check.scope);
    return DuplicateFinding(
      value: value,
      scope: scope,
      existing: scope == DuplicateScope.platform ? null : check.existing,
    );
  }

  /// A scan the server refused or set aside after it was sent.
  factory DuplicateFinding.fromRecord(SerialRecord record) {
    final scope = DuplicateScope.parse(record.row.duplicateScope);
    return DuplicateFinding(
      value: record.row.value,
      scope: scope,
      existing: scope == DuplicateScope.platform ? null : record.existing,
      registered: true,
    );
  }

  final String value;
  final DuplicateScope scope;

  /// Slot of this job that holds the serial, when known.
  final String? slotId;

  /// What the server disclosed about the other record.
  final DuplicateRecord? existing;

  /// The server received the scan, so the office can see it.
  final bool registered;
}

/// Duplicate pre-check without a connection: accepted serials of the package
/// and scans on this device. Only the current serial of each slot counts; one
/// that was replaced by a rescan is free again.
DuplicateFinding? localDuplicate(JobView view, {required PackageTask task, required TaskSlot slot, required String value}) {
  final current = <String, SerialRecord>{
    for (final s in view.local.serials)
      if (s.syncState != LocalSyncState.duplicate) s.row.slotId: s,
  };
  final hit = findLocalDuplicate(
    value: value,
    package: view.package,
    local: LocalEvidence(serials: current.values.toList()),
    task: task,
    slot: slot,
  );
  if (hit == null) return null;
  final replacedBy = current[hit.slotId]?.row.value;
  if (replacedBy != null && replacedBy != hit.value) return null;
  return DuplicateFinding(value: hit.value, scope: DuplicateScope.job, slotId: hit.slotId);
}

/// `status` of a disclosed record in words.
String recordStatusLabel(String? wire) => switch (wire) {
      'pending_review' => 'Synced',
      'accepted' => 'Accepted',
      'returned' => 'Returned',
      'on_hold' => 'Held for review',
      _ => 'Recorded',
    };
