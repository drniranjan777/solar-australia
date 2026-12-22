import { createTableRelationsHelpers, extractTablesRelationalConfig, normalizeRelation } from 'drizzle-orm';
import * as schema from './index';

/**
 * Every relation must resolve unambiguously, otherwise tx.query.<table>.findMany({ with: ... })
 * throws at run time. normalizeRelation is what drizzle runs for each `with` key.
 */
describe('schema relations', () => {
  const { tables, tableNamesMap } = extractTablesRelationalConfig(schema, createTableRelationsHelpers);

  it('covers the integrated schema', () => {
    expect(Object.keys(tables).length).toBeGreaterThan(100);
  });

  it('resolves every relation of every table', () => {
    const failures: string[] = [];
    for (const [tableName, config] of Object.entries(tables)) {
      for (const [key, relation] of Object.entries(config.relations)) {
        try {
          const normalized = normalizeRelation(tables, tableNamesMap, relation);
          if (!normalized.fields.length || normalized.fields.length !== normalized.references.length) failures.push(`${tableName}.${key}: field mismatch`);
        } catch (e) {
          failures.push(`${tableName}.${key}: ${(e as Error).message}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('exposes the main aggregates', () => {
    expect(Object.keys(tables.jobs.relations)).toEqual(expect.arrayContaining(['company', 'customer', 'site', 'tasks', 'equipment', 'team', 'currentEstimate']));
    expect(Object.keys(tables.companies.relations)).toEqual(expect.arrayContaining(['memberships', 'subscriptions', 'creditBalance', 'jobs']));
    expect(Object.keys(tables.invoices.relations)).toEqual(expect.arrayContaining(['lines', 'creditNotes', 'originalInvoice']));
  });
});
