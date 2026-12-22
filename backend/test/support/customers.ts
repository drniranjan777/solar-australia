/*
 * Fixtures for the customers and sites e2e suites: customers and sites written directly in system scope.
 */
import { randomUUID } from 'node:crypto';
import { customers, sites } from '../../src/database/schema';
import type { TestApp } from './test-app';

export async function insertCustomer(
  t: TestApp,
  companyId: string,
  values: Partial<typeof customers.$inferInsert> = {},
): Promise<{ id: string }> {
  const id = randomUUID();
  await t.db.systemTx((tx) =>
    tx.insert(customers).values({ id, companyId, type: 'individual', firstName: 'Test', lastName: `Customer ${id.slice(0, 4)}`, mobile: '+61491570006', ...values }),
  );
  return { id };
}

export async function insertSite(
  t: TestApp,
  companyId: string,
  customerId: string,
  values: Partial<typeof sites.$inferInsert> = {},
): Promise<{ id: string }> {
  const id = randomUUID();
  await t.db.systemTx((tx) =>
    tx.insert(sites).values({
      id,
      companyId,
      customerId,
      streetNumber: '18',
      streetName: 'Linden',
      streetType: 'Road',
      suburb: 'Brighton',
      state: 'VIC',
      postcode: '3186',
      formattedAddress: '18 Linden Road, Brighton VIC 3186',
      timezone: 'Australia/Melbourne',
      addressLatitude: -37.9091,
      addressLongitude: 144.9924,
      geocodeStatus: 'matched',
      geocodedAt: new Date(),
      ...values,
    }),
  );
  return { id };
}

/** A geocoder dataset file for the dev provider (GEOCODER_DATASET). */
export const DATASET_ENTRIES = [
  { id: '18-linden-road-brighton', streetNumber: '18', streetName: 'Linden', streetType: 'Road', suburb: 'Brighton', state: 'VIC', postcode: '3186', latitude: -37.9091, longitude: 144.9924 },
  { id: '7-harbour-street-geelong', streetNumber: '7', streetName: 'Harbour', streetType: 'Street', suburb: 'Geelong', state: 'VIC', postcode: '3220', latitude: -38.1478, longitude: 144.3614 },
];
