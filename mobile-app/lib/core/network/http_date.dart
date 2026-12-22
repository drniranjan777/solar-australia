import 'dart:io';

/// Parses an HTTP `Date` header; null when absent or malformed.
DateTime? parseHttpDate(String? value) {
  if (value == null || value.isEmpty) return null;
  try {
    return HttpDate.parse(value).toUtc();
  } on Exception {
    return null;
  }
}
