import '../../../core/field/local_evidence.dart';
import '../../../core/time/site_time.dart';

/// Id of an arrival of today whose review was requested but which was not
/// checked in yet, e.g. because the app was closed in between. A review and
/// its check-in share one arrival id.
String? openArrivalId(LocalEvidence local, SiteTime site, DateTime now) {
  final recorded = {for (final c in local.checkIns) c.row.id};
  return local.siteReviews
      .where((r) => r.checkInId != null && !recorded.contains(r.checkInId) && site.isSameDay(r.createdAt, now))
      .lastOrNull
      ?.checkInId;
}

/// Latest arrival recorded on this device on the current site day.
CheckInRecord? arrivalToday(LocalEvidence local, SiteTime site, DateTime now) =>
    local.checkIns.where((c) => site.isSameDay(c.row.capturedAt, now)).lastOrNull;
