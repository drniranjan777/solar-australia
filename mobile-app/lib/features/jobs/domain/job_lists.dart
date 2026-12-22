import '../../../core/field/models/field_feeds.dart';
import '../../../core/time/site_time.dart';

/// Search and grouping of the job lists (M22, M42, M43).

/// Matches job number, name, street, suburb and customer. Every word of the
/// query has to appear somewhere.
bool jobMatches(JobListItem job, String query) {
  final text = [
    job.jobNumber,
    job.name,
    job.address.line,
    job.address.full,
    job.customerName,
  ].nonNulls.join(' ').toLowerCase();
  return query.toLowerCase().split(RegExp(r'\s+')).every(text.contains);
}

/// Today's jobs with returned work first; otherwise the server's order.
List<JobListItem> correctionsFirst(List<JobListItem> jobs) => [
      ...jobs.where(needsCorrection),
      ...jobs.where((j) => !needsCorrection(j)),
    ];

bool needsCorrection(JobListItem job) => job.fieldStatus.code == 'correction' || job.status == 'correction';

/// Items in [pages] once each, in order.
List<JobListItem> uniqueJobs(Iterable<JobListItem> jobs) {
  final seen = <String>{};
  return [for (final job in jobs) if (seen.add(job.jobId)) job];
}

/// Jobs of one "Prepare offline" run: those without a current copy first, at
/// most [limit], in the order of the list. Null means no limit is known.
List<JobListItem> nextToPrepare(
  List<JobListItem> jobs, {
  required bool Function(JobListItem) isSaved,
  required int? limit,
}) {
  final chosen = {
    ...[...jobs.where((j) => !isSaved(j)), ...jobs.where(isSaved)].take(limit ?? jobs.length),
  };
  return jobs.where(chosen.contains).toList();
}

typedef JobGroup = ({String label, List<JobListItem> jobs});

List<JobGroup> _grouped(List<JobListItem> jobs, String Function(JobListItem) labelOf) {
  final groups = <String, List<JobListItem>>{};
  for (final job in jobs) {
    groups.putIfAbsent(labelOf(job), () => []).add(job);
  }
  return [for (final MapEntry(:key, :value) in groups.entries) (label: key, jobs: value)];
}

/// Calendar day of `YYYY-MM-DD`, as UTC midday so no zone moves it.
DateTime? _calendarDay(String? isoDate) {
  final day = isoDate == null ? null : DateTime.tryParse(isoDate);
  return day == null ? null : DateTime.utc(day.year, day.month, day.day, 12);
}

/// The day of the visit in the company's zone; the installation date when no
/// visit is booked.
DateTime? visitDay(JobListItem job, SiteTime time) {
  final start = job.visit?.startsAt;
  return start == null ? _calendarDay(job.installationDate) : time.day(start);
}

/// M42: one group per day, `Friday 18 December`.
List<JobGroup> groupByDay(List<JobListItem> jobs, SiteTime time) => _grouped(jobs, (job) {
      final day = visitDay(job, time);
      return day == null ? 'Date to be confirmed' : _plain.longDay(day);
    });

/// M43: `This week`, `Last week` (weeks start on Monday), then months.
List<JobGroup> groupByWeek(List<JobListItem> jobs, SiteTime time, {required String today}) {
  final reference = _calendarDay(today);
  return _grouped(jobs, (job) {
    final day = completedDay(job, time);
    if (day == null) return 'Earlier';
    if (reference != null) {
      final weeks = _monday(reference).difference(_monday(day)).inDays ~/ 7;
      if (weeks <= 0) return 'This week';
      if (weeks == 1) return 'Last week';
    }
    return _month(day);
  });
}

/// Installation date of a finished job, or the day it was handed in.
DateTime? completedDay(JobListItem job, SiteTime time) {
  final submitted = job.submittedAt;
  return _calendarDay(job.installationDate) ?? (submitted == null ? null : time.day(submitted));
}

/// `15 Dec` for a calendar day.
String dayLabel(DateTime day) => _plain.dayMonth(day);

final SiteTime _plain = SiteTime('UTC');

DateTime _monday(DateTime day) {
  final date = DateTime.utc(day.year, day.month, day.day);
  return date.subtract(Duration(days: date.weekday - DateTime.monday));
}

String _month(DateTime day) {
  final [_, ...rest] = _plain.longDay(day).split(' ').skip(1).toList();
  return '${rest.join(' ')} ${day.year}';
}
