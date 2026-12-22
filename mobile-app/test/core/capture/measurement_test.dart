import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart' show Position;
import 'package:solara_field/core/capture/geodesic.dart';
import 'package:solara_field/core/capture/jpeg_info.dart';
import 'package:solara_field/core/capture/location_gateway.dart';
import 'package:solara_field/core/capture/location_policy.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/network/http_date.dart';
import 'package:solara_field/core/time/server_clock.dart';
import 'package:solara_field/core/time/site_time.dart';
import 'package:solara_field/core/utils/field_formatters.dart';

import '../../support/field_fakes.dart';
import '../../support/field_fixtures.dart';

double _dms(int d, int m, double s) => d + m / 60 + s / 3600;

void main() {
  group('geodesicMetres', () {
    test('matches the published Flinders Peak to Buninyong line', () {
      final metres = geodesicMetres(
        -_dms(37, 57, 3.72030), _dms(144, 25, 29.52440), //
        -_dms(37, 39, 10.15610), _dms(143, 55, 35.38390),
      );
      expect(metres, closeTo(54972.271, 0.002));
    });

    test('matches one degree on the WGS-84 ellipsoid', () {
      expect(geodesicMetres(0, 0, 0, 1), closeTo(111319.4908, 0.001));
      expect(geodesicMetres(0, 0, 1, 0), closeTo(110574.3886, 0.001));
    });

    test('is accurate at job-site distances, symmetric and zero on itself', () {
      expect(geodesicMetres(pinLat, pinLng, nearLat, pinLng), closeTo(18.50, 0.02));
      expect(geodesicMetres(nearLat, pinLng, pinLat, pinLng), closeTo(geodesicMetres(pinLat, pinLng, nearLat, pinLng), 1e-6));
      expect(geodesicMetres(pinLat, pinLng, pinLat, pinLng), 0);
    });

    test('nearly antipodal points do not hang', () {
      expect(geodesicMetres(0, 0, 0.5, 179.7), closeTo(19936000, 120000));
    });
  });

  test('bearingDegrees points along the compass', () {
    expect(bearingDegrees(0, 0, 1, 0), closeTo(0, 1e-9));
    expect(bearingDegrees(0, 0, 0, 1), closeTo(90, 1e-9));
    expect(bearingDegrees(0, 0, -1, 0), closeTo(180, 1e-9));
    expect(bearingDegrees(0, 0, 0, -1), closeTo(270, 1e-9));
  });

  group('evaluateLocation', () {
    final now = DateTime.utc(2026, 12, 16, 21, 36);
    final pin = SitePin.fromJson({'pinVersionId': 'p', 'versionNo': 2, 'lat': pinLat, 'lng': pinLng});
    const policy = LocationPolicy(radiusM: 100, accuracyLimitM: 25, maxFixAgeS: 30);

    LocationEvaluation evaluate(LocationReading? r, {LocationAccess access = LocationAccess.granted, SitePin? site}) =>
        evaluateLocation(
          location: LocationSnapshot(access: access, reading: r),
          pin: site,
          policy: policy,
          now: now,
        );

    test('in range', () {
      final result = evaluate(reading(at: now), site: pin);
      expect(result.code, LocationCode.ok);
      expect(result.distanceM, closeTo(18.5, 0.05));
      expect(result.withinRadius, isTrue);
    });

    test('each code, in the fixed order', () {
      expect(evaluate(null, access: LocationAccess.denied, site: pin).code, LocationCode.permissionDenied);
      expect(evaluate(null, access: LocationAccess.serviceOff, site: pin).code, LocationCode.permissionDenied);
      expect(evaluate(reading(at: now), access: LocationAccess.preciseOff, site: pin).code, LocationCode.preciseOff);
      expect(evaluate(null, site: pin).code, LocationCode.noFix);
      expect(evaluate(reading(at: now, mock: true), site: pin).code, LocationCode.mockLocation);
      expect(evaluate(reading(at: now.subtract(const Duration(seconds: 31))), site: pin).code, LocationCode.staleFix);
      expect(evaluate(reading(at: now, accuracyM: 25.1), site: pin).code, LocationCode.lowAccuracy);
      expect(evaluate(reading(at: now)).code, LocationCode.noSitePin);
      expect(evaluate(reading(at: now, lat: farLat), site: pin).code, LocationCode.outOfRadius);
      // Poor accuracy wins over distance: the distance cannot be trusted.
      expect(evaluate(reading(at: now, lat: farLat, accuracyM: 80), site: pin).code, LocationCode.lowAccuracy);
    });

    test('an unknown accuracy is never good enough', () {
      final result = evaluate(reading(at: now, accuracyM: null), site: pin);
      expect(result.code, LocationCode.accuracyUnknown);
      expect(result.accuracyOk, isFalse);
      expect(result.distanceM, isNotNull, reason: 'the position itself is kept');
      expect(reading(at: now, accuracyM: null).toWire(now), containsPair('accuracyM', null));
    });

    test('plugin placeholders are not measurements', () {
      Position position({double accuracy = 0, bool hasAccuracy = true, bool hasAltitude = true, double vertical = 3}) =>
          Position(
            latitude: pinLat,
            longitude: pinLng,
            timestamp: now,
            accuracy: accuracy,
            altitude: 12,
            altitudeAccuracy: vertical,
            heading: 0,
            headingAccuracy: 0,
            speed: 0,
            speedAccuracy: 0,
            hasAccuracy: hasAccuracy,
            hasAltitude: hasAltitude,
            hasAltitudeAccuracy: true,
          );
      final full = readingOf(position(accuracy: 4), android: true)!;
      expect((full.accuracyM, full.altitudeM, full.provider), (4, 12, 'fused'));
      final bare = readingOf(position(hasAccuracy: false, hasAltitude: false), android: true)!;
      expect((bare.accuracyM, bare.altitudeM), (null, null));
      expect(readingOf(position(accuracy: -1), android: false), isNull, reason: 'iOS marks an invalid fix this way');
      expect(readingOf(position(accuracy: 5, vertical: -1), android: false)!.altitudeM, isNull);
    });

    test('limits are inclusive', () {
      expect(evaluate(reading(at: now.subtract(const Duration(seconds: 30)), accuracyM: 25), site: pin).code, LocationCode.ok);
    });

    test('a missing fix stays missing and is never the site pin', () {
      final result = evaluate(null, site: pin);
      expect(result.distanceM, isNull);
      expect(result.reading, isNull);
      expect(result.withinRadius, isNull);
    });
  });

  group('ServerClock', () {
    test('drift is unknown before the first answer', () {
      expect(ServerClock().driftSeconds, isNull);
    });

    test('changing the device clock shows as drift', () {
      var device = DateTime.utc(2026, 12, 16, 21);
      var elapsed = Duration.zero;
      final clock = ServerClock(clock: () => device, monotonic: () => elapsed)..observe(device);
      elapsed = const Duration(minutes: 10);
      device = device.add(const Duration(minutes: 10));
      expect(clock.driftSeconds, 0);
      device = device.add(const Duration(minutes: 5));
      expect(clock.driftSeconds, 300);
      expect(clock.serverNow, DateTime.utc(2026, 12, 16, 21, 10));
    });

    test('after a sleep it could not count, drift is unknown until the next answer', () {
      var device = DateTime.utc(2026, 12, 16, 21);
      final clock = ServerClock.withoutSleep(clock: () => device, monotonic: () => Duration.zero)..observe(device);
      device = device.add(const Duration(hours: 2)); // asleep: the stopwatch stood still
      clock.returnedToApp();
      expect(clock.driftSeconds, isNull);
      clock.observe(device);
      expect(clock.driftSeconds, 0);
    });

    test('a clock that counts sleep keeps its anchor', () {
      var device = DateTime.utc(2026, 12, 16, 21);
      var elapsed = Duration.zero;
      final clock = ServerClock(clock: () => device, monotonic: () => elapsed)..observe(device);
      elapsed = const Duration(hours: 2);
      device = device.add(elapsed);
      clock.returnedToApp();
      expect(clock.driftSeconds, 0);
    });

    test('HTTP dates', () {
      expect(parseHttpDate('Wed, 16 Dec 2026 21:40:00 GMT'), DateTime.utc(2026, 12, 16, 21, 40));
      expect(parseHttpDate('yesterday'), isNull);
      expect(parseHttpDate(null), isNull);
    });
  });

  group('SiteTime', () {
    final instant = DateTime.utc(2026, 12, 16, 21, 36);

    test('uses the zone of the site, with daylight saving', () {
      final melbourne = SiteTime('Australia/Melbourne');
      expect(melbourne.timeWithZone(instant), '08:36 AEDT');
      expect(melbourne.dateTime(instant), '17 Dec 2026 • 08:36 AEDT');
      expect(melbourne.timeWithZone(DateTime.utc(2026, 6, 16, 22)), '08:00 AEST');
      expect(SiteTime('Australia/Brisbane').timeWithZone(instant), '07:36 AEST');
      expect(SiteTime('Australia/Perth').timeWithZone(instant), '05:36 AWST');
    });

    test('compares calendar days on site', () {
      final melbourne = SiteTime('Australia/Melbourne');
      expect(melbourne.isSameDay(DateTime.utc(2026, 12, 16, 12), DateTime.utc(2026, 12, 16, 14)), isFalse);
    });

    test('isoWithOffset keeps the instant', () {
      final text = isoWithOffset(instant);
      expect(text, matches(RegExp(r'^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d\d:\d\d$')));
      expect(DateTime.parse(text).toUtc(), instant);
    });
  });

  test('field formats', () {
    expect(FieldFormatters.distance(18.49), '18 m');
    expect(FieldFormatters.distance(1240), '1.2 km');
    expect(FieldFormatters.fromSite(null), 'No GPS');
    expect(FieldFormatters.accuracy(5.2), '±6 m');
    expect(FieldFormatters.coordinates(-37.909234, 144.992518), '−37.90923, 144.99252');
    expect(FieldFormatters.percent(299, 300), 99);
    expect(FieldFormatters.percent(0, 0), 0);
    expect(FieldFormatters.slotNumber(5, 120), '005');
    expect(FieldFormatters.number(10.50), '10.5');
    expect(FieldFormatters.number(100), '100');
  });

  test('JPEG size is read from the file', () {
    expect(jpegSize(testJpeg)?.width, 16);
    expect(jpegSize(testJpeg)?.height, 12);
    expect(jpegSize(testJpeg.sublist(0, 40)), isNull);
  });
}
