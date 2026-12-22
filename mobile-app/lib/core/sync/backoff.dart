import 'dart:math';

/// Exponential backoff with jitter for queue retries:
/// 30 s, 1 min, 2 min, 4 min … capped at 15 min, ±20 % jitter so many devices
/// coming back online do not retry in lock-step.
class ExponentialBackoff {
  const ExponentialBackoff({
    this.initial = const Duration(seconds: 30),
    this.maximum = const Duration(minutes: 15),
    this.jitter = 0.2,
  }) : assert(jitter >= 0 && jitter < 1);

  final Duration initial;
  final Duration maximum;

  /// Fraction of the delay added or removed at random.
  final double jitter;

  /// Delay before attempt number [attempt] (1 = first retry).
  Duration delayFor(int attempt, {Random? random}) {
    final exponent = max(0, attempt - 1);
    // Cap the exponent to avoid overflow; 2^20 × 30 s is far beyond the maximum.
    final factor = pow(2, min(exponent, 20)).toInt();
    final baseMs = min(initial.inMilliseconds * factor, maximum.inMilliseconds);
    if (jitter == 0) return Duration(milliseconds: baseMs);
    final rng = random ?? Random();
    final spread = baseMs * jitter;
    final jittered = baseMs - spread + rng.nextDouble() * spread * 2;
    return Duration(milliseconds: min(jittered.round(), maximum.inMilliseconds));
  }
}
