import 'dart:convert';

import '../../../core/database/app_database.dart' show LocalCheckIn;
import '../../../core/field/models/job_package.dart';
import '../../../core/utils/field_formatters.dart';
import '../../../core/utils/formatters.dart';

/// Text built from job facts (M04, M13, M31, M33).

/// `11 kW / 30 kWh`, or null when the design has no sizes yet.
String? capacityText(SystemSize system) {
  final parts = [
    if (system.dcKw != null && system.dcKw! > 0) FieldFormatters.kw(system.dcKw!),
    if (system.batteryUsableKwh != null && system.batteryUsableKwh! > 0) FieldFormatters.kwh(system.batteryUsableKwh!),
  ];
  return parts.isEmpty ? null : parts.join(' / ');
}

/// `18 m from site`. A position without a distance had no pin to measure from.
String siteDistanceText(double? distanceM, {required bool hasFix}) =>
    distanceM == null && hasFix ? 'No site pin' : FieldFormatters.fromSite(distanceM);

/// The arrival was sent with a position, whether or not its accuracy is known.
bool arrivalHasFix(LocalCheckIn row) => (jsonDecode(row.payloadJson) as Map<String, Object?>)['fix'] != null;

/// `17 Dec 2026`: the calendar day of the installation, or null when unknown.
String? installationDateText(FieldJob job) {
  final day = DateTime.tryParse(job.installationDate ?? '');
  return day == null ? null : Formatters.date(DateTime(day.year, day.month, day.day));
}

/// Installers of the job, lead first.
String? installerNames(List<TeamMember> team) {
  final installers = team.where((m) => m.jobRoles.contains('installer')).toList();
  final ordered = [...installers.where((m) => m.isLead), ...installers.where((m) => !m.isLead)];
  return ordered.isEmpty ? null : ordered.map((m) => m.name).join(', ');
}

/// Position of a contact in the M33 team list.
int contactOrder(String roleLabel) {
  final role = roleLabel.toLowerCase();
  for (final (i, word) in const ['technician', 'designer', 'electrician'].indexed) {
    if (role.contains(word)) return i;
  }
  return 3;
}
