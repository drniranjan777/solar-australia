import 'package:intl/intl.dart';

/// Display formats used across the field app (Australian English).
///
/// Patterns are explicit, so the built-in `en_US` symbols give the same output
/// as `en_AU` without loading locale data at start-up.
class Formatters {
  const Formatters._();

  static const String _symbolsLocale = 'en_US';

  /// M03 greeting: 05:00–11:59 morning, 12:00–17:59 afternoon, otherwise evening.
  static String greeting(DateTime localTime) {
    final hour = localTime.hour;
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 18) return 'Good afternoon';
    return 'Good evening';
  }

  /// `Australia/Melbourne` → `Melbourne`; `Australia/Lord_Howe` → `Lord Howe`.
  static String? cityFromTimezone(String? timezone) {
    if (timezone == null || timezone.trim().isEmpty) return null;
    final city = timezone.split('/').last.replaceAll('_', ' ').trim();
    return city.isEmpty ? null : city;
  }

  /// M03 eyebrow: `THU 17 DEC • MELBOURNE`.
  static String dayEyebrow(DateTime localDate, {String? timezone}) {
    final day = DateFormat('EEE d MMM', _symbolsLocale).format(localDate).toUpperCase();
    final city = cityFromTimezone(timezone);
    return city == null ? day : '$day • ${city.toUpperCase()}';
  }

  /// `14:30`
  static String time(DateTime value) => DateFormat('HH:mm', _symbolsLocale).format(value.toLocal());

  /// `17 Dec 2026`
  static String date(DateTime value) => DateFormat('d MMM yyyy', _symbolsLocale).format(value.toLocal());

  /// `17 Dec 2026, 14:30`
  static String dateTime(DateTime value) =>
      DateFormat('d MMM yyyy, HH:mm', _symbolsLocale).format(value.toLocal());

  /// Today → `14:30`; otherwise `17 Dec, 14:30`.
  static String relativeDayTime(DateTime value, {DateTime? now}) {
    final local = value.toLocal();
    final reference = (now ?? DateTime.now()).toLocal();
    final sameDay = local.year == reference.year &&
        local.month == reference.month &&
        local.day == reference.day;
    return sameDay ? time(local) : DateFormat('d MMM, HH:mm', _symbolsLocale).format(local);
  }

  /// `1 job` / `2 jobs`.
  static String count(int n, String singular, [String? plural]) =>
      '$n ${n == 1 ? singular : (plural ?? '${singular}s')}';

  /// Initials from names, falling back to the first letter of [fallback].
  static String initials(String? firstName, String? lastName, {String fallback = ''}) {
    final first = (firstName ?? '').trim();
    final last = (lastName ?? '').trim();
    final letters = [
      if (first.isNotEmpty) first.characters.first,
      if (last.isNotEmpty) last.characters.first,
    ].join();
    if (letters.isNotEmpty) return letters.toUpperCase();
    final f = fallback.trim();
    return f.isEmpty ? '?' : f.characters.first.toUpperCase();
  }

  /// `+61412345678` → `0412 345 678`.
  static String auMobile(String e164) {
    final match = RegExp(r'^\+61(4\d{2})(\d{3})(\d{3})$').firstMatch(e164);
    return match == null ? e164 : '0${match.group(1)} ${match.group(2)} ${match.group(3)}';
  }

  /// Joins names in prose: `A`, `A and B`, `A, B and C`.
  static String joinWithAnd(List<String> items) {
    final parts = items.where((s) => s.trim().isNotEmpty).toList();
    if (parts.isEmpty) return '';
    if (parts.length == 1) return parts.first;
    return '${parts.sublist(0, parts.length - 1).join(', ')} and ${parts.last}';
  }

  /// M32 subhead role phrase: `an installer`, `a PV designer`, `an installer and electrician`.
  static String rolePhrase(List<String> roleNames) {
    final names = roleNames
        .where((r) => r.trim().isNotEmpty)
        .map((r) => _lowerCaseUnlessAcronym(r.trim()))
        .toList();
    if (names.isEmpty) return 'a team member';
    final joined = joinWithAnd(names);
    final article = RegExp(r'^[aeiouAEIOU]').hasMatch(joined) ? 'an' : 'a';
    return '$article $joined';
  }

  static String _lowerCaseUnlessAcronym(String word) {
    final chars = word.characters.toList();
    if (chars.length > 1 && chars[1] == chars[1].toUpperCase() && chars[1] != chars[1].toLowerCase()) {
      return word;
    }
    return '${chars.first.toLowerCase()}${chars.skip(1).join()}';
  }
}

/// Free text of the office followed by our own words: ends with one full stop.
String asSentence(String text) {
  final trimmed = text.trim();
  return trimmed.isEmpty || RegExp(r'[.!?…]$').hasMatch(trimmed) ? trimmed : '$trimmed.';
}

extension on String {
  /// Grapheme-safe enough for names: splits on code points.
  Iterable<String> get characters => runes.map(String.fromCharCode);
}
