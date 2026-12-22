import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../network/http_date.dart';
import 'system_uptime.dart';

/// Wall clock of the device. Tests override it.
final clockProvider = Provider<DateTime Function()>((ref) => DateTime.now);

/// Anchor of the device clock to the server clock.
///
/// Every API response carries a `Date` header. Between responses the server
/// time is extrapolated with a monotonic clock that keeps counting while the
/// phone sleeps, so changing the device clock is visible as drift instead of
/// moving the anchor with it.
class ServerClock {
  ServerClock({DateTime Function()? clock, Duration Function()? monotonic})
      : this._(clock, monotonic ?? systemUptimeWithSleep());

  ServerClock._(DateTime Function()? clock, Duration Function()? monotonic)
      : _clock = clock ?? DateTime.now,
        _countsSleep = monotonic != null,
        _monotonic = monotonic ?? _stopwatchElapsed();

  /// A clock that stands still while the phone sleeps ([returnedToApp] matters).
  @visibleForTesting
  ServerClock.withoutSleep({DateTime Function()? clock, required this._monotonic})
      : _clock = clock ?? DateTime.now,
        _countsSleep = false;

  static Duration Function() _stopwatchElapsed() {
    final watch = Stopwatch()..start();
    return () => watch.elapsed;
  }

  final bool _countsSleep;

  final DateTime Function() _clock;
  final Duration Function() _monotonic;
  DateTime? _serverAtAnchor;
  Duration? _monotonicAtAnchor;

  /// Records a server time received now.
  void observe(DateTime serverTime) {
    _serverAtAnchor = serverTime.toUtc();
    _monotonicAtAnchor = _monotonic();
  }

  /// Call when the app comes back on screen. Without a clock that counts sleep
  /// the time away is unknown, so drift is too until the next answer.
  void returnedToApp() {
    if (_countsSleep) return;
    _serverAtAnchor = null;
    _monotonicAtAnchor = null;
  }

  /// Estimated server time, or null when no response was seen since the app started.
  DateTime? get serverNow {
    final anchor = _serverAtAnchor;
    final since = _monotonicAtAnchor;
    return anchor == null || since == null ? null : anchor.add(_monotonic() - since);
  }

  /// (device now) − (last server time + monotonic time since), in whole
  /// seconds. Null when unknown: it is never guessed.
  int? get driftSeconds {
    final server = serverNow;
    return server == null ? null : (_clock().toUtc().difference(server).inMilliseconds / 1000).round();
  }
}

final serverClockProvider = Provider<ServerClock>((ref) => ServerClock(clock: ref.watch(clockProvider)));

/// Feeds the `Date` header of every API response into the [ServerClock].
class ServerClockInterceptor extends Interceptor {
  ServerClockInterceptor(this._serverClock);

  final ServerClock _serverClock;

  void _observe(Response<dynamic>? response) {
    final date = parseHttpDate(response?.headers.value('date'));
    if (date != null) _serverClock.observe(date);
  }

  @override
  void onResponse(Response<dynamic> response, ResponseInterceptorHandler handler) {
    _observe(response);
    handler.next(response);
  }

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    _observe(err.response);
    handler.next(err);
  }
}
