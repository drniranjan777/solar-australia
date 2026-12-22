import 'package:intl/intl.dart';
import 'package:timezone/data/latest.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

/// Dates and times in the time zone of a job site (field-app-1 §0.3), never in
/// the time zone the phone happens to be set to.
class SiteTime {
  SiteTime._(this._location, this.timezone);

  /// Falls back to the device zone when [timezone] is missing or unknown.
  factory SiteTime(String? timezone) {
    if (!_initialised) {
      tzdata.initializeTimeZones();
      _initialised = true;
    }
    final location = timezone == null ? null : tz.timeZoneDatabase.locations[timezone];
    return SiteTime._(location, timezone);
  }

  static bool _initialised = false;
  static const String _symbols = 'en_US';
  static const String _separator = ' • ';

  final tz.Location? _location;
  final String? timezone;

  /// [value] as wall-clock time on site.
  DateTime local(DateTime value) {
    final location = _location;
    return location == null ? value.toLocal() : tz.TZDateTime.from(value, location);
  }

  /// `AEDT`, `AEST`, `ACST`…
  String zone(DateTime value) => local(value).timeZoneName;

  String _format(String pattern, DateTime value) => DateFormat(pattern, _symbols).format(local(value));

  /// `08:36`
  String time(DateTime value) => _format('HH:mm', value);

  /// `08:36 AEDT`
  String timeWithZone(DateTime value) => '${time(value)} ${zone(value)}';

  /// `17 Dec`
  String dayMonth(DateTime value) => _format('d MMM', value);

  /// `17 Dec 2026`
  String date(DateTime value) => _format('d MMM yyyy', value);

  /// `17 December 2026` (signing screens).
  String longDate(DateTime value) => _format('d MMMM yyyy', value);

  /// `17 Dec 2026 • 08:42 AEDT`, or without the year.
  String dateTime(DateTime value, {bool year = true}) =>
      '${year ? date(value) : dayMonth(value)}$_separator${timeWithZone(value)}';

  /// `Friday 18 December` (M42 day headings).
  String longDay(DateTime value) => _format('EEEE d MMMM', value);

  /// `THU 17 DEC`
  String shortDayUpper(DateTime value) => _format('EEE d MMM', value).toUpperCase();

  /// Calendar day on site, for grouping.
  DateTime day(DateTime value) {
    final v = local(value);
    return DateTime.utc(v.year, v.month, v.day);
  }

  bool isSameDay(DateTime a, DateTime b) => day(a) == day(b);
}

/// ISO 8601 with the UTC offset of the device at that moment, e.g.
/// `2026-12-17T08:36:12.345+11:00` — the form the field API expects.
String isoWithOffset(DateTime value) {
  final local = value.isUtc ? value.toLocal() : value;
  final offset = local.timeZoneOffset;
  final minutes = offset.inMinutes.abs();
  String two(int n) => n.toString().padLeft(2, '0');
  final stamp = DateTime.utc(local.year, local.month, local.day, local.hour, local.minute, local.second, local.millisecond)
      .toIso8601String()
      .replaceFirst('Z', '');
  return '$stamp${offset.isNegative ? '-' : '+'}${two(minutes ~/ 60)}:${two(minutes % 60)}';
}
