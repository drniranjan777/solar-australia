import { classifyLocation, geodesicMetres, haversineMetres, isValidLatLng, LatLng, LocationPolicy } from './geo';

/** Degrees, minutes, seconds to signed decimal degrees. */
const dms = (deg: number, min: number, sec: number) => Math.sign(deg) * (Math.abs(deg) + min / 60 + sec / 3600);

// General Post Office buildings (Bourke Street, Melbourne; Martin Place, Sydney).
const MELBOURNE_GPO: LatLng = { lat: dms(-37, 48, 49), lng: dms(144, 57, 47) };
const SYDNEY_GPO: LatLng = { lat: dms(-33, 52, 5), lng: dms(151, 12, 27) };

// Geoscience Australia's worked example for Vincenty's inverse formula (GRS80; WGS-84 differs by far less than 1 mm here).
const FLINDERS_PEAK: LatLng = { lat: dms(-37, 57, 3.7203), lng: dms(144, 25, 29.5244) };
const BUNINYONG: LatLng = { lat: dms(-37, 39, 10.1561), lng: dms(143, 55, 35.3839) };

const WGS84_A = 6378137;

describe('geo', () => {
  describe('isValidLatLng', () => {
    it('accepts coordinates on and inside the valid ranges', () => {
      expect(isValidLatLng({ lat: -37.8136, lng: 144.9631 })).toBe(true);
      expect(isValidLatLng({ lat: 0, lng: 0 })).toBe(true);
      expect(isValidLatLng({ lat: 90, lng: 180 })).toBe(true);
      expect(isValidLatLng({ lat: -90, lng: -180 })).toBe(true);
    });

    it('rejects missing, non-numeric, non-finite and out-of-range coordinates', () => {
      expect(isValidLatLng(null)).toBe(false);
      expect(isValidLatLng(undefined)).toBe(false);
      expect(isValidLatLng({ lat: -37.8 })).toBe(false);
      expect(isValidLatLng({ lat: '-37.8', lng: '144.9' } as unknown as LatLng)).toBe(false);
      expect(isValidLatLng({ lat: Number.NaN, lng: 144.9 })).toBe(false);
      expect(isValidLatLng({ lat: -37.8, lng: Number.POSITIVE_INFINITY })).toBe(false);
      expect(isValidLatLng({ lat: 90.000001, lng: 0 })).toBe(false);
      expect(isValidLatLng({ lat: -90.000001, lng: 0 })).toBe(false);
      expect(isValidLatLng({ lat: 0, lng: 180.000001 })).toBe(false);
      expect(isValidLatLng({ lat: 0, lng: -180.000001 })).toBe(false);
    });
  });

  describe('geodesicMetres (Vincenty inverse on WGS-84)', () => {
    it('measures Melbourne GPO to Sydney GPO as about 713 km', () => {
      const metres = geodesicMetres(MELBOURNE_GPO, SYDNEY_GPO);
      expect(metres).toBeGreaterThan(712_000);
      expect(metres).toBeLessThan(715_000);
    });

    it('reproduces the Flinders Peak to Buninyong reference distance of 54 972.271 m to the millimetre', () => {
      expect(geodesicMetres(FLINDERS_PEAK, BUNINYONG)).toBeCloseTo(54_972.271, 3);
    });

    it('matches closed-form WGS-84 lengths', () => {
      // One degree along the equator is a * pi / 180.
      expect(geodesicMetres({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo((WGS84_A * Math.PI) / 180, 6);
      // Quarter meridian and pole to pole.
      expect(geodesicMetres({ lat: 0, lng: 0 }, { lat: 90, lng: 0 })).toBeCloseTo(10_001_965.729, 3);
      expect(geodesicMetres({ lat: 90, lng: 0 }, { lat: -90, lng: 0 })).toBeCloseTo(20_003_931.459, 3);
    });

    it('is zero for identical points and symmetric', () => {
      expect(geodesicMetres(MELBOURNE_GPO, MELBOURNE_GPO)).toBe(0);
      expect(geodesicMetres(MELBOURNE_GPO, SYDNEY_GPO)).toBeCloseTo(geodesicMetres(SYDNEY_GPO, MELBOURNE_GPO), 6);
    });

    it('treats different longitudes at a pole as the same place', () => {
      expect(geodesicMetres({ lat: 90, lng: 0 }, { lat: 90, lng: 100 })).toBeLessThan(1e-6);
    });

    it('measures across the antimeridian the short way', () => {
      const metres = geodesicMetres({ lat: -16, lng: 179.99 }, { lat: -16, lng: -179.99 });
      expect(metres).toBeCloseTo(2140.69, 1);
    });

    it('keeps short site distances unrounded (BRD p9)', () => {
      const site = { lat: -37.8136, lng: 144.9631 };
      const capture = { lat: -37.81344, lng: 144.9631 };
      const metres = geodesicMetres(site, capture);
      expect(metres).toBeGreaterThan(17.5);
      expect(metres).toBeLessThan(18.5);
      expect(Number.isInteger(metres)).toBe(false);
    });

    it('converges for the nearly antipodal pair (0, 0)-(0.5, 179.5) (Karney 2013: 19 936 288.579 m)', () => {
      const a = { lat: 0, lng: 0 };
      const b = { lat: 0.5, lng: 179.5 };
      expect(geodesicMetres(a, b)).toBeCloseTo(19_936_288.579, 3);
      expect(geodesicMetres(a, b)).not.toBe(haversineMetres(a, b));
    });

    it('falls back to the spherical distance where Vincenty does not converge', () => {
      // (0, 0)-(0.5, 179.7) is the textbook non-converging case; the true geodesic is 19 944 127.421 m.
      const a = { lat: 0, lng: 0 };
      const b = { lat: 0.5, lng: 179.7 };
      const metres = geodesicMetres(a, b);
      expect(metres).toBe(haversineMetres(a, b));
      expect(Math.abs(metres - 19_944_127.421) / 19_944_127.421).toBeLessThan(0.001);
    });

    it('returns a finite distance for exact antipodes (true geodesic over the poles: 20 003 931.459 m)', () => {
      const metres = geodesicMetres({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
      expect(Number.isFinite(metres)).toBe(true);
      expect(Math.abs(metres - 20_003_931.459) / 20_003_931.459).toBeLessThan(0.001);
      const melbourneAntipode = { lat: -MELBOURNE_GPO.lat, lng: MELBOURNE_GPO.lng - 180 };
      expect(Number.isFinite(geodesicMetres(MELBOURNE_GPO, melbourneAntipode))).toBe(true);
    });

    it.each([
      [{ lat: 91, lng: 0 }],
      [{ lat: 0, lng: 181 }],
      [{ lat: Number.NaN, lng: 0 }],
      [{ lat: 0, lng: Number.NEGATIVE_INFINITY }],
    ])('rejects invalid coordinates %p', (bad) => {
      expect(() => geodesicMetres(bad, MELBOURNE_GPO)).toThrow(RangeError);
      expect(() => geodesicMetres(MELBOURNE_GPO, bad)).toThrow('Invalid coordinates');
    });
  });

  describe('haversineMetres (spherical approximation)', () => {
    it('agrees with the ellipsoidal distance to within half a per cent', () => {
      for (const [a, b] of [
        [MELBOURNE_GPO, SYDNEY_GPO],
        [FLINDERS_PEAK, BUNINYONG],
        [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }],
      ] as Array<[LatLng, LatLng]>) {
        const ellipsoidal = geodesicMetres(a, b);
        expect(Math.abs(haversineMetres(a, b) - ellipsoidal) / ellipsoidal).toBeLessThan(0.005);
      }
    });

    it('is zero for identical points', () => {
      expect(haversineMetres(SYDNEY_GPO, SYDNEY_GPO)).toBe(0);
    });
  });

  describe('classifyLocation', () => {
    // Pilot example values from BRD p9: 50 m site radius, 20 m accuracy limit (configurable).
    const POLICY: LocationPolicy = { radiusMetres: 50, maxAccuracyMetres: 20, maxFixAgeSeconds: 120 };
    const SITE: LatLng = { lat: -37.8136, lng: 144.9631 };
    /** A fix `metres` (approximately) due north of the site. */
    const north = (metres: number) => ({ lat: SITE.lat + metres / 111_000, lng: SITE.lng });
    const fix = (metres: number, accuracyM: number | null = 6, fixAgeS: number | null = 5) => ({ ...north(metres), accuracyM, fixAgeS });

    it('accepts an accurate, fresh fix inside the radius and reports the unrounded distance (e.g. 18 m, ±6 m)', () => {
      const result = classifyLocation(SITE, fix(18), POLICY);
      expect(result.status).toBe('ok');
      expect(result.distanceM).toBeCloseTo(geodesicMetres(SITE, north(18)), 9);
      expect(result.distanceM).toBeGreaterThan(17.9);
      expect(result.distanceM).toBeLessThan(18.1);
    });

    it('flags an accurate fix outside the radius as out of range', () => {
      const result = classifyLocation(SITE, fix(60), POLICY);
      expect(result.status).toBe('out_of_range');
      expect(result.distanceM).toBeGreaterThan(59);
    });

    it('treats the radius as inclusive', () => {
      const point = fix(49.9);
      const distance = geodesicMetres(SITE, point);
      expect(classifyLocation(SITE, point, { ...POLICY, radiusMetres: distance }).status).toBe('ok');
      expect(classifyLocation(SITE, point, { ...POLICY, radiusMetres: distance - 0.001 }).status).toBe('out_of_range');
    });

    it('treats the accuracy limit as inclusive', () => {
      expect(classifyLocation(SITE, fix(10, 20), POLICY).status).toBe('ok');
      expect(classifyLocation(SITE, fix(10, 20.01), POLICY).status).toBe('poor_accuracy');
    });

    it('distinguishes poor accuracy from being outside the radius, and still reports the distance (BRD p9)', () => {
      const result = classifyLocation(SITE, fix(200, 35), POLICY);
      expect(result.status).toBe('poor_accuracy');
      expect(result.distanceM).toBeGreaterThan(199);
      expect(classifyLocation(SITE, fix(10, 35), POLICY).status).toBe('poor_accuracy');
    });

    it('treats an unknown accuracy as poor', () => {
      expect(classifyLocation(SITE, fix(10, null), POLICY).status).toBe('poor_accuracy');
      expect(classifyLocation(SITE, { ...north(10), fixAgeS: 5 }, POLICY).status).toBe('poor_accuracy');
    });

    it('flags a fix older than the limit as stale, with the distance still measured', () => {
      const result = classifyLocation(SITE, fix(10, 6, 121), POLICY);
      expect(result.status).toBe('stale');
      expect(result.distanceM).toBeCloseTo(geodesicMetres(SITE, north(10)), 9);
    });

    it('treats the fix-age limit as inclusive and a missing age as fresh', () => {
      expect(classifyLocation(SITE, fix(10, 6, 120), POLICY).status).toBe('ok');
      expect(classifyLocation(SITE, fix(10, 6, null), POLICY).status).toBe('ok');
      expect(classifyLocation(SITE, { ...north(10), accuracyM: 6 }, POLICY).status).toBe('ok');
    });

    it('reports staleness before accuracy or range', () => {
      expect(classifyLocation(SITE, fix(500, 80, 600), POLICY).status).toBe('stale');
    });

    it('reports a stale fix without a site pin with no distance', () => {
      expect(classifyLocation(null, fix(10, 6, 600), POLICY)).toEqual({ status: 'stale', distanceM: null });
    });

    const missingFixes: Array<[string, Parameters<typeof classifyLocation>[1]]> = [
      ['no fix', null],
      ['an undefined fix', undefined],
      ['a fix without latitude', { lng: SITE.lng, accuracyM: 6, fixAgeS: 5 }],
      ['a null longitude', { lat: SITE.lat, lng: null, accuracyM: 6, fixAgeS: 5 }],
      ['a NaN latitude', { lat: Number.NaN, lng: SITE.lng, accuracyM: 6, fixAgeS: 5 }],
      ['a latitude out of range', { lat: -91, lng: SITE.lng, accuracyM: 6, fixAgeS: 5 }],
      ['a stale fix without coordinates', { lat: null, lng: null, accuracyM: 6, fixAgeS: 600 }],
    ];

    it.each(missingFixes)('reports %s as missing', (_label, input) => {
      expect(classifyLocation(SITE, input, POLICY)).toEqual({ status: 'missing', distanceM: null });
    });

    it('never substitutes the site pin for a measurement: without a site there is no distance', () => {
      expect(classifyLocation(null, fix(10), POLICY)).toEqual({ status: 'missing', distanceM: null });
      expect(classifyLocation(undefined, fix(10), POLICY)).toEqual({ status: 'missing', distanceM: null });
      expect(classifyLocation(null, fix(10, 35), POLICY)).toEqual({ status: 'poor_accuracy', distanceM: null });
    });

    it('accepts zero coordinates as a real fix', () => {
      const origin = { lat: 0, lng: 0 };
      const result = classifyLocation(origin, { lat: 0, lng: 0.0001, accuracyM: 5, fixAgeS: 0 }, POLICY);
      expect(result.status).toBe('ok');
      expect(result.distanceM).toBeCloseTo(11.132, 3);
    });

    it('applies the configured policy rather than fixed values', () => {
      const strict: LocationPolicy = { radiusMetres: 10, maxAccuracyMetres: 5, maxFixAgeSeconds: 30 };
      expect(classifyLocation(SITE, fix(18, 4, 10), strict).status).toBe('out_of_range');
      expect(classifyLocation(SITE, fix(8, 6, 10), strict).status).toBe('poor_accuracy');
      expect(classifyLocation(SITE, fix(8, 4, 31), strict).status).toBe('stale');
      expect(classifyLocation(SITE, fix(8, 4, 30), strict).status).toBe('ok');
    });
  });
});
