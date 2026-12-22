import 'dart:math' as math;

/// Field value formats of field-app-1 §0.3. Times live in `SiteTime`.
abstract final class FieldFormatters {
  /// `18 m`, `1.2 km`; `No GPS` is the caller's choice for null.
  static String distance(double metres) {
    final whole = (metres + 0.5).floor();
    return whole >= 1000 ? '${(metres / 1000).toStringAsFixed(1)} km' : '$whole m';
  }

  /// `18 m from site`, or `No GPS` when there was no measurement.
  static String fromSite(double? metres) => metres == null ? 'No GPS' : '${distance(metres)} from site';

  /// `±6 m`, rounded up so accuracy is never overstated.
  static String accuracy(double metres) => '±${metres.ceil()} m';

  /// `−37.90923, 144.99252` with the Unicode minus sign.
  static String coordinates(double lat, double lng) =>
      '${lat.toStringAsFixed(5)}, ${lng.toStringAsFixed(5)}'.replaceAll('-', '\u2212');

  /// `<1 min`, `2 min`, `1 h 5 min`.
  static String fixAge(Duration age) {
    if (age.inMinutes < 1) return '<1 min';
    if (age.inMinutes < 60) return '${age.inMinutes} min';
    final minutes = age.inMinutes % 60;
    return minutes == 0 ? '${age.inHours} h' : '${age.inHours} h $minutes min';
  }

  /// `11`, `10.5`, `6.25`: at most two decimals, no trailing zeros.
  static String number(num value) => value.toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '');

  static String kw(num value) => '${number(value)} kW';

  static String kwh(num value) => '${number(value)} kWh';

  /// `22 × 500 W`
  static String panelArray(int quantity, num watts) => '$quantity × ${number(watts)} W';

  /// Floor, so a bar never shows 100 % early.
  static int percent(int done, int total) => total <= 0 ? 0 : math.min(100, done * 100 ~/ total);

  /// `9 / 10`
  static String fraction(int done, int total) => '$done / $total';

  /// `5 of 6`
  static String ofTotal(int done, int total) => '$done of $total';

  /// Slot number padded to the width of [total], at least two digits: `06`.
  static String slotNumber(int number, int total) => '$number'.padLeft(math.max(2, '$total'.length), '0');

  /// `2.7 MB` (10^6 bytes).
  static String megabytes(int bytes) => '${(bytes / 1000000).toStringAsFixed(1)} MB';
}
