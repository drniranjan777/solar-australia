/**
 * Geodesic distance between the confirmed site pin and a capture point
 * (BRD p9: straight-line geodesic metres, calculated on device and again on the
 * server, keep unrounded values). Uses Vincenty's inverse formula on the WGS-84
 * ellipsoid with a spherical (haversine) fallback for the rare non-converging
 * near-antipodal case.
 */

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_B = (1 - WGS84_F) * WGS84_A;

export interface LatLng {
  lat: number;
  lng: number;
}

export function isValidLatLng(p: Partial<LatLng> | null | undefined): p is LatLng {
  return (
    !!p &&
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180
  );
}

const rad = (deg: number) => (deg * Math.PI) / 180;

export function haversineMetres(a: LatLng, b: LatLng): number {
  const R = 6371008.8;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Vincenty inverse distance in metres (unrounded). */
export function geodesicMetres(a: LatLng, b: LatLng): number {
  if (!isValidLatLng(a) || !isValidLatLng(b)) throw new RangeError('Invalid coordinates');
  if (a.lat === b.lat && a.lng === b.lng) return 0;
  const L = rad(b.lng - a.lng);
  const U1 = Math.atan((1 - WGS84_F) * Math.tan(rad(a.lat)));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(rad(b.lat)));
  const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
  let lambda = L;
  let iter = 0;
  let sinSigma = 0, cosSigma = 0, sigma = 0, cosSqAlpha = 0, cos2SigmaM = 0;
  do {
    const sinLambda = Math.sin(lambda), cosLambda = Math.cos(lambda);
    sinSigma = Math.sqrt((cosU2 * sinLambda) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) ** 2);
    if (sinSigma === 0) return 0;
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
    const prev = lambda;
    lambda = L + (1 - C) * WGS84_F * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
    if (Math.abs(lambda - prev) < 1e-12) break;
  } while (++iter < 200);
  if (iter >= 200) return haversineMetres(a, b);
  const uSq = (cosSqAlpha * (WGS84_A ** 2 - WGS84_B ** 2)) / WGS84_B ** 2;
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM ** 2) - (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
  return WGS84_B * A * (sigma - deltaSigma);
}

export type LocationStatus = 'ok' | 'poor_accuracy' | 'out_of_range' | 'missing' | 'stale';

export interface LocationPolicy {
  /** Permitted radius from the confirmed site in metres (pilot example 50 m, configurable). */
  radiusMetres: number;
  /** Maximum acceptable reported accuracy in metres (pilot example 20 m, configurable). */
  maxAccuracyMetres: number;
  /** Maximum age of the fix in seconds before it is considered stale. */
  maxFixAgeSeconds: number;
}

/**
 * Classifies a capture position. Poor accuracy is distinguished from being
 * outside the permitted radius, and the job pin is never substituted for a
 * measurement (BRD p9).
 */
export function classifyLocation(
  site: LatLng | null | undefined,
  fix: { lat?: number | null; lng?: number | null; accuracyM?: number | null; fixAgeS?: number | null } | null | undefined,
  policy: LocationPolicy,
): { status: LocationStatus; distanceM: number | null } {
  if (!fix || fix.lat == null || fix.lng == null || !isValidLatLng({ lat: fix.lat, lng: fix.lng })) return { status: 'missing', distanceM: null };
  if (fix.fixAgeS != null && fix.fixAgeS > policy.maxFixAgeSeconds) {
    return { status: 'stale', distanceM: site ? geodesicMetres(site, { lat: fix.lat, lng: fix.lng }) : null };
  }
  const distanceM = site ? geodesicMetres(site, { lat: fix.lat, lng: fix.lng }) : null;
  if (fix.accuracyM == null || fix.accuracyM > policy.maxAccuracyMetres) return { status: 'poor_accuracy', distanceM };
  if (distanceM == null) return { status: 'missing', distanceM };
  if (distanceM > policy.radiusMetres) return { status: 'out_of_range', distanceM };
  return { status: 'ok', distanceM };
}
