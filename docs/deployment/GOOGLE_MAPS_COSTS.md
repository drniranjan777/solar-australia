# Google Maps: keeping the bill at zero

Prices and free amounts were read on Google's pricing page on 23 December 2026. Check them again before raising a limit:
https://developers.google.com/maps/billing-and-pricing/pricing

| What we use | Counted when | Free per month | After that, per 1,000 |
| --- | --- | --- | --- |
| Dynamic Maps | a map is opened | 10,000 | US$7.00 |
| Autocomplete Requests | an address search is sent | 10,000 | US$2.83 |
| Place Details Essentials | an address is chosen from the list | 10,000 | US$5.00 |

The free amounts apply to the whole billing account, so other projects on it use them up too.

## State on 23 December 2026

- The account is on Google's free trial. Google does not bill a trial account, and does not let it change quotas ("Quota is not
  adjustable"). **Set the quotas of step 1 right after upgrading to a paid account**; until then they are the defaults
  (map loads per day: unlimited).
- When the trial ends without an upgrade, Google stops the services: maps and address search stop working, the rest of the
  portal does not.
- Done: the key allows only Maps JavaScript API and Places API (New) from solarabridge.com, and a monthly Rs 100 budget sends
  email at 50, 90 and 100 %, with credits left out so that trial credit does not hide usage.
- Google's enforced spend caps do not cover Maps.

## Settings in Google Cloud

Only these limits really stop spending. The key can be read by anyone who opens the website, and the website restriction can be
faked by a script, so do not skip step 1.

1. **Daily quotas.** Google Maps Platform > Quotas. For each API below select the per-day quota, Edit, enter the value, Submit.
   The names on the page may differ slightly.
   - Maps JavaScript API: map loads per day: **300**
   - Places API (New): autocomplete requests per day: **300**
   - Places API (New): place details (get place) requests per day: **300**
   - Places API (New): every other per-day quota (text search, nearby search, photos): **0**, or the lowest allowed. Unused.

   300 a day is at most 9,300 a month, below the free 10,000. When a quota is used up, Google refuses more until midnight
   Pacific time; people can still type the address and the coordinates.
2. **Key restrictions.** Google Maps Platform > Keys & Credentials > the browser key. Websites: only `https://solarabridge.com/*` and
   `https://*.solarabridge.com/*`. APIs: only Maps JavaScript API and Places API (New). Remove Geocoding API: the portal does not use it.
3. **Budget alert.** Billing > Budgets & alerts: a small monthly budget with alerts at 50, 90 and 100 %. An alert only sends an
   email; it does not stop anything.

## What the portal does

- Maps for viewing only (job overview, photo location) open when somebody presses "Show map". The Site step opens its map at
  once only while the pin is not confirmed.
- Moving, zooming or dragging the pin keeps the same map.
- Address search waits for 5 characters and a 0.6 second pause, and does not ask twice for the same text.
- Choosing an address asks only for fields in Google's cheapest tier.
- Each browser stops after 60 maps, 200 searches and 40 chosen addresses a day (`company-admin/src/features/maps/googleUsage.ts`).
  This catches faults; it cannot stop somebody who copies the key. Step 1 does.
- Super Admin, the website and the field app do not call Google Maps.
