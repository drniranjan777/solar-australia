import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:material_ui/material_ui.dart' show AppLifecycleListener;

enum LocationAccess {
  granted('granted'),
  denied('denied'),

  /// Only approximate location is allowed.
  preciseOff('precise_off'),

  /// Location services are switched off for the whole device.
  serviceOff('denied');

  const LocationAccess(this.wire);

  /// `locationPermission` value of the field API.
  final String wire;
}

/// One position exactly as the device reported it.
@immutable
class LocationReading {
  const LocationReading({
    required this.lat,
    required this.lng,
    this.accuracyM,
    required this.fixAt,
    this.altitudeM,
    this.provider = 'unknown',
    this.mock = false,
  });

  final double lat;
  final double lng;

  /// Null when the device reported a position without an accuracy. It is never
  /// shown or sent as 0 m, which would read as a perfect fix.
  final double? accuracyM;
  final DateTime fixAt;
  final double? altitudeM;

  /// `gps`, `fused`, `network` or `unknown`.
  final String provider;
  final bool mock;

  /// `fix` object of check-ins and assets, as it stood at [at].
  Map<String, Object?> toWire(DateTime at) {
    final age = at.difference(fixAt).inMilliseconds / 1000;
    return {
      'lat': lat,
      'lng': lng,
      'accuracyM': accuracyM,
      'fixAt': fixAt.toUtc().toIso8601String(),
      'fixAgeS': age < 0 ? 0 : age,
      'altitudeM': ?altitudeM,
      'provider': provider,
      'mock': mock,
    };
  }
}

/// Maps a plugin position. Null when the platform marks it as invalid (iOS
/// reports a negative accuracy): such a reading is no fix at all.
LocationReading? readingOf(Position p, {required bool android}) {
  if (p.hasAccuracy && p.accuracy < 0) return null;
  // A negative vertical accuracy marks the altitude as invalid on iOS.
  final altitude = p.hasAltitude && !(p.hasAltitudeAccuracy && p.altitudeAccuracy < 0);
  return LocationReading(
    lat: p.latitude,
    lng: p.longitude,
    accuracyM: p.hasAccuracy ? p.accuracy : null,
    fixAt: p.timestamp.toUtc(),
    altitudeM: altitude ? p.altitude : null,
    // Android goes through the fused provider; iOS does not say which source it used.
    provider: android ? 'fused' : 'unknown',
    mock: p.isMocked,
  );
}

/// Permission state plus the latest reading, if any.
@immutable
class LocationSnapshot {
  const LocationSnapshot({required this.access, this.reading});

  final LocationAccess access;

  /// Null until the device reports a position. Never filled from the site pin.
  final LocationReading? reading;
}

/// High-accuracy position source. Nothing is read unless [watch] is listened to.
abstract interface class LocationGateway {
  Future<LocationAccess> access();

  /// Readings while listened to; cancelling stops the GPS.
  Stream<LocationReading> watch();
}

class GeolocatorLocationGateway implements LocationGateway {
  const GeolocatorLocationGateway();

  @override
  Future<LocationAccess> access() async {
    final permission = await Geolocator.checkPermission();
    if (permission != LocationPermission.whileInUse && permission != LocationPermission.always) {
      return LocationAccess.denied;
    }
    if (!await Geolocator.isLocationServiceEnabled()) return LocationAccess.serviceOff;
    return await Geolocator.getLocationAccuracy() == LocationAccuracyStatus.reduced
        ? LocationAccess.preciseOff
        : LocationAccess.granted;
  }

  @override
  Stream<LocationReading> watch() {
    final android = defaultTargetPlatform == TargetPlatform.android;
    final LocationSettings settings = android
        ? AndroidSettings(accuracy: LocationAccuracy.best, intervalDuration: const Duration(seconds: 1))
        : AppleSettings(
            accuracy: LocationAccuracy.best,
            allowBackgroundLocationUpdates: false,
            pauseLocationUpdatesAutomatically: false,
          );
    return Geolocator.getPositionStream(locationSettings: settings)
        .map((p) => readingOf(p, android: android))
        .where((reading) => reading != null)
        .cast<LocationReading>();
  }
}

final locationGatewayProvider = Provider<LocationGateway>((ref) => const GeolocatorLocationGateway());

/// Live position for a check-in or camera screen.
///
/// Auto-disposed: GPS runs only while such a screen watches this provider, and
/// stops whenever the app is not in the foreground (no background location).
final liveLocationProvider = StreamProvider.autoDispose<LocationSnapshot>((ref) {
  final session = _LocationSession(ref.watch(locationGatewayProvider));
  final lifecycle = AppLifecycleListener(onHide: session.pause, onShow: session.resume);
  ref.onDispose(() {
    lifecycle.dispose();
    session.close();
  });
  session.resume();
  return session.stream;
});

class _LocationSession {
  _LocationSession(this._gateway);

  final LocationGateway _gateway;
  final StreamController<LocationSnapshot> _out = StreamController<LocationSnapshot>();
  StreamSubscription<LocationReading>? _readings;
  LocationReading? _last;
  bool _active = false;

  Stream<LocationSnapshot> get stream => _out.stream;

  void resume() {
    if (_active) return;
    _active = true;
    unawaited(_start());
  }

  void pause() {
    _active = false;
    _stop();
  }

  void close() {
    pause();
    unawaited(_out.close());
  }

  void _stop() {
    unawaited(_readings?.cancel());
    _readings = null;
  }

  void _emit(LocationAccess access) {
    if (!_out.isClosed) _out.add(LocationSnapshot(access: access, reading: _last));
  }

  Future<void> _start() async {
    final access = await _gateway.access();
    if (!_active || _out.isClosed || _readings != null) return;
    _emit(access);
    if (access == LocationAccess.denied || access == LocationAccess.serviceOff) return;
    _readings = _gateway.watch().listen(
      (reading) {
        _last = reading;
        _emit(access);
      },
      // The service was switched off or permission withdrawn: report it, keep the screen usable.
      onError: (Object _) async {
        _stop();
        _emit(await _gateway.access());
      },
    );
  }
}
