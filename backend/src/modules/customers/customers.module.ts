import { Module } from '@nestjs/common';
import { config } from '../../config/env';
import { CustomersController } from './controllers/customers.controller';
import { GeoController, SitesController } from './controllers/sites.controller';
import { CustomersService } from './customers.service';
import { DatasetGeocoder, GEOCODING_PROVIDER, type GeocodingProvider, NominatimGeocoder } from './geo/geocoding.provider';
import { SitesService } from './sites.service';

/**
 * Geocoding provider from GEOCODER: nominatim (NOMINATIM_URL) or, for development and tests, the
 * dataset provider reading GEOCODER_DATASET (JSON). Without a dataset the lookup reports
 * "not configured" and C04 falls back to manual entry and a manual pin (BRD p14).
 */
export function geocoderFactory(): GeocodingProvider {
  const cfg = config();
  if (cfg.GEOCODER === 'nominatim') return new NominatimGeocoder(cfg.NOMINATIM_URL);
  return new DatasetGeocoder(cfg.GEOCODER_DATASET || undefined);
}

/**
 * customers feature module (docs/MODULES.md row 16): customer directory and detail (C32, UI-CA-03),
 * the C03 existing-customer match, site pins and pin history (C04) and the address lookup. Exports
 * CustomersService and SitesService for the jobs wizard.
 */
@Module({
  controllers: [CustomersController, SitesController, GeoController],
  providers: [CustomersService, SitesService, { provide: GEOCODING_PROVIDER, useFactory: geocoderFactory }],
  exports: [CustomersService, SitesService],
})
export class CustomersModule {}
