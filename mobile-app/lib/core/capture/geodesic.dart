import 'dart:math' as math;

/// WGS-84 geodesic distance in metres between two points given in degrees.
///
/// Vincenty's inverse formula: sub-millimetre agreement with Karney's method
/// at any distance that matters on a job site. The iteration does not converge
/// for nearly antipodal points; those fall back to the great-circle distance
/// (about 0.5 % error on 20 000 km), which is still far outside every radius.
double geodesicMetres(double lat1, double lng1, double lat2, double lng2) {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const b = (1 - f) * a;
  const rad = math.pi / 180;
  if (lat1 == lat2 && lng1 == lng2) return 0;

  final l = (lng2 - lng1) * rad;
  final u1 = math.atan((1 - f) * math.tan(lat1 * rad));
  final u2 = math.atan((1 - f) * math.tan(lat2 * rad));
  final sinU1 = math.sin(u1), cosU1 = math.cos(u1);
  final sinU2 = math.sin(u2), cosU2 = math.cos(u2);

  var lambda = l;
  for (var i = 0; i < 200; i++) {
    final sinLambda = math.sin(lambda), cosLambda = math.cos(lambda);
    final x = cosU2 * sinLambda;
    final y = cosU1 * sinU2 - sinU1 * cosU2 * cosLambda;
    final sinSigma = math.sqrt(x * x + y * y);
    if (sinSigma == 0) return 0;
    final cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    final sigma = math.atan2(sinSigma, cosSigma);
    final sinAlpha = cosU1 * cosU2 * sinLambda / sinSigma;
    final cosSqAlpha = 1 - sinAlpha * sinAlpha;
    // Zero on the equator, where cos²α is 0.
    final cos2SigmaM = cosSqAlpha == 0 ? 0.0 : cosSigma - 2 * sinU1 * sinU2 / cosSqAlpha;
    final c = f / 16 * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha));
    final previous = lambda;
    lambda = l +
        (1 - c) * f * sinAlpha * (sigma + c * sinSigma * (cos2SigmaM + c * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (lambda.abs() > math.pi) break;
    if ((lambda - previous).abs() < 1e-12) {
      final uSq = cosSqAlpha * (a * a - b * b) / (b * b);
      final bigA = 1 + uSq / 16384 * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
      final bigB = uSq / 1024 * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
      final deltaSigma = bigB *
          sinSigma *
          (cos2SigmaM +
              bigB /
                  4 *
                  (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
                      bigB / 6 * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
      return b * bigA * (sigma - deltaSigma);
    }
  }
  return _greatCircleMetres(lat1 * rad, l, lat2 * rad);
}

double _greatCircleMetres(double phi1, double deltaLng, double phi2) {
  final h = math.pow(math.sin((phi2 - phi1) / 2), 2) + math.cos(phi1) * math.cos(phi2) * math.pow(math.sin(deltaLng / 2), 2);
  return 2 * 6371008.8 * math.asin(math.min(1, math.sqrt(h)));
}

/// Initial compass bearing (0–360°, 0 = north) from the first point to the
/// second, to draw the device beside the site pin.
double bearingDegrees(double lat1, double lng1, double lat2, double lng2) {
  const rad = math.pi / 180;
  final phi1 = lat1 * rad, phi2 = lat2 * rad, delta = (lng2 - lng1) * rad;
  final y = math.sin(delta) * math.cos(phi2);
  final x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(delta);
  return (math.atan2(y, x) / rad + 360) % 360;
}
