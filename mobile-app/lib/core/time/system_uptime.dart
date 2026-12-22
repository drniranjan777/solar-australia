import 'dart:ffi';
import 'dart:io' show Platform;

/// `struct timespec`; both members are `long` on every Android ABI.
final class _Timespec extends Struct {
  @Long()
  external int seconds;

  @Long()
  external int nanoseconds;
}

/// Time since boot including the time asleep, or null where the platform has
/// no such clock. Dart's own `Stopwatch` stands still while a phone sleeps.
Duration Function()? systemUptimeWithSleep() {
  try {
    final read = Platform.isAndroid
        ? _androidBootTime()
        : Platform.isIOS
            ? _appleContinuousTime()
            : null;
    // Only trust a source that answers.
    return read != null && read() > Duration.zero ? read : null;
  } on Object {
    return null;
  }
}

/// `clock_gettime(CLOCK_BOOTTIME)`, the source of `SystemClock.elapsedRealtime`.
Duration Function() _androidBootTime() {
  const bootTime = 7;
  final libc = DynamicLibrary.open('libc.so');
  final calloc = libc.lookupFunction<Pointer<_Timespec> Function(Size, Size), Pointer<_Timespec> Function(int, int)>('calloc');
  final clockGetTime = libc.lookupFunction<Int Function(Int, Pointer<_Timespec>), int Function(int, Pointer<_Timespec>)>('clock_gettime');
  // One small block, kept as long as the app runs.
  final time = calloc(1, sizeOf<_Timespec>());
  if (time == nullptr) throw StateError('no memory');
  return () {
    if (clockGetTime(bootTime, time) != 0) throw StateError('clock_gettime failed');
    return Duration(seconds: time.ref.seconds, microseconds: time.ref.nanoseconds ~/ 1000);
  };
}

/// `CLOCK_MONOTONIC_RAW`, which is `mach_continuous_time` in nanoseconds.
Duration Function() _appleContinuousTime() {
  const monotonicRaw = 4;
  final read = DynamicLibrary.process()
      .lookupFunction<Uint64 Function(Int), int Function(int)>('clock_gettime_nsec_np');
  return () => Duration(microseconds: read(monotonicRaw) ~/ 1000);
}
