/// Strict readers for decoded JSON objects. Missing or mistyped required
/// values throw [FormatException], which API classes turn into
/// `INVALID_RESPONSE` errors.
extension JsonReader on Map<String, Object?> {
  String requireString(String key) {
    final value = this[key];
    if (value is String) return value;
    throw FormatException('"$key" must be a string');
  }

  String? optString(String key) {
    final value = this[key];
    return value is String ? value : null;
  }

  int requireInt(String key) {
    final value = this[key];
    if (value is int) return value;
    if (value is num) return value.toInt();
    throw FormatException('"$key" must be a number');
  }

  int? optInt(String key) {
    final value = this[key];
    return value is num ? value.toInt() : null;
  }

  double requireDouble(String key) {
    final value = this[key];
    if (value is num) return value.toDouble();
    throw FormatException('"$key" must be a number');
  }

  double? optDouble(String key) {
    final value = this[key];
    return value is num ? value.toDouble() : null;
  }

  bool optBool(String key, {bool fallback = false}) {
    final value = this[key];
    return value is bool ? value : fallback;
  }

  DateTime requireDateTime(String key) {
    final value = optDateTime(key);
    if (value == null) throw FormatException('"$key" must be a date and time');
    return value;
  }

  DateTime? optDateTime(String key) {
    final value = this[key];
    return value is String ? DateTime.tryParse(value) : null;
  }

  Map<String, Object?> requireObject(String key) {
    final value = this[key];
    if (value is Map) return value.map((k, v) => MapEntry(k.toString(), v));
    throw FormatException('"$key" must be an object');
  }

  Map<String, Object?>? optObject(String key) {
    final value = this[key];
    return value is Map ? value.map((k, v) => MapEntry(k.toString(), v)) : null;
  }

  List<Map<String, Object?>> objectList(String key) {
    final value = this[key];
    if (value == null) return const [];
    if (value is! List) throw FormatException('"$key" must be a list');
    return [
      for (final entry in value)
        if (entry is Map) entry.map((k, v) => MapEntry(k.toString(), v)),
    ];
  }

  List<String> stringList(String key) {
    final value = this[key];
    return value is List ? value.whereType<String>().toList() : const [];
  }
}
