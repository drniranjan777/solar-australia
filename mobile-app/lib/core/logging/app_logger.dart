import 'dart:developer' as developer;

import 'package:flutter/foundation.dart';

enum LogLevel { debug, info, warning, error }

/// Receives formatted log records. Replaceable in tests.
typedef LogSink = void Function(LogLevel level, String name, String message, Object? error);

/// Small levelled logger.
///
/// * Debug builds log everything to the developer console.
/// * Release builds log warnings and errors only.
/// * Messages are always passed through [redact], so tokens, codes and
///   passwords never reach device logs.
class AppLogger {
  AppLogger(this.name);

  final String name;

  /// Global sink; tests may swap it to capture output.
  static LogSink sink = _defaultSink;

  /// Minimum level written by [_defaultSink].
  static LogLevel minimumLevel = kReleaseMode ? LogLevel.warning : LogLevel.debug;

  void debug(String message) => _log(LogLevel.debug, message);

  void info(String message) => _log(LogLevel.info, message);

  void warning(String message, [Object? error]) => _log(LogLevel.warning, message, error);

  void error(String message, [Object? error, StackTrace? stackTrace]) {
    _log(LogLevel.error, message, error);
    if (stackTrace != null && !kReleaseMode) {
      developer.log(stackTrace.toString(), name: name, level: 1000);
    }
  }

  void _log(LogLevel level, String message, [Object? error]) {
    sink(level, name, redact(message), error == null ? null : redact(error.toString()));
  }

  static final List<RegExp> _secretPatterns = [
    RegExp(r'(Bearer\s+)[A-Za-z0-9\-._~+/]+=*', caseSensitive: false),
    RegExp(
      r'("?(?:accessToken|refreshToken|selectionToken|challengeToken|password|newPassword|currentPassword|code|otp|recoveryCode|token|secret)"?\s*[:=]\s*"?)([^",}\s&]+)',
      caseSensitive: false,
    ),
  ];

  /// Masks bearer tokens and secret-looking key/value pairs.
  static String redact(String input) {
    var output = input;
    for (final pattern in _secretPatterns) {
      output = output.replaceAllMapped(pattern, (m) => '${m.group(1)}[redacted]');
    }
    return output;
  }

  static void _defaultSink(LogLevel level, String name, String message, Object? error) {
    if (level.index < minimumLevel.index) return;
    final levelValue = switch (level) {
      LogLevel.debug => 500,
      LogLevel.info => 800,
      LogLevel.warning => 900,
      LogLevel.error => 1000,
    };
    final text = error == null ? message : '$message — $error';
    if (kReleaseMode) {
      debugPrint('[$name] ${level.name.toUpperCase()}: $text');
    } else {
      developer.log(text, name: name, level: levelValue);
    }
  }
}
