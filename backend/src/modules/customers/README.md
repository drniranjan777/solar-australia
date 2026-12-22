# Customers module

Customer directory (C32), customer detail (UI-CA-03), customer matching for the job wizard (C03), site
pins (C04) and address lookup.

## Endpoints

| Method | Path | Permission |
| --- | --- | --- |
| GET | `/customers` | `customers.read` (contact values only with `customers.contact_details`) |
| GET | `/customers/suburbs` | `customers.read` |
| POST | `/customers/match` | any of `jobs.create`, `jobs.edit`, `customers.manage` |
| GET | `/customers/:customerId` | `customers.read` (sites and jobs filtered by `jobs.read` scope) |
| PATCH | `/customers/:customerId` | `customers.manage` (optimistic `rowVersion`) |
| POST | `/sites/:siteId/pin` | any of `jobs.edit`, `customers.manage` |
| GET | `/sites/:siteId/pin-history` | any of `jobs.edit`, `customers.manage` |
| GET | `/geo/address-suggestions` | any of `jobs.create`, `jobs.edit`, `customers.manage` |
| GET | `/geo/address-details/:placeId` | same |

## Geocoding

`GEOCODING_PROVIDER` is chosen from the environment:

- `GEOCODER=nominatim` (with `GEOCODER_URL`): OpenStreetMap Nominatim limited to Australia.
- otherwise the dataset provider reads `GEOCODER_DATASET`, a JSON array of
  `{ id, streetNumber, streetName, streetType, suburb, state, postcode, latitude, longitude }`.
  Without a dataset the lookup answers `available: false, reason: "not_configured"` and the wizard
  falls back to manual address entry and pin placement. No result is ever invented.

## Pins

Every confirmation writes a `site_pin_history` version (stale `expectedPinVersion` → 409), records
the distance from the geocoded address and warns past `jobs.pinAddressWarningMetres`. Moving the pin of
a site with an assigned job needs a reason, marks the version `afterAssignment`, bumps the job's
package version and notifies the team. Responses with coordinates are recorded through
`AccessLogService` (BRD p14).

## Exports

`CustomersService`, `SitesService`, `SHORT_ADDRESS_SQL(alias)`, `readJobSettings(tx)` (settings.ts).
