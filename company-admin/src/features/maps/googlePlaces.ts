import type { AddressDetails, AddressSuggestionList } from '../jobs/api';
import { loadGoogleMaps } from './googleMaps';
import { takeGoogleCall } from './googleUsage';

const AU_STATES = ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'];
const STREET_TYPES = new Set(
  'Avenue Boulevard Circuit Close Court Crescent Drive Grove Highway Lane Parade Place Road Square Street Terrace Way'.split(' ').map((s) => s.toLowerCase()),
);

type Component = Pick<google.maps.places.AddressComponent, 'types' | 'longText' | 'shortText'>;

/** Google address components as the C04 address fields. */
export function addressFromComponents(components: readonly Component[]) {
  const find = (type: string) => components.find((c) => c.types.includes(type));
  const long = (type: string) => find(type)?.longText ?? null;
  const words = (long('route') ?? '').split(/\s+/).filter(Boolean);
  const hasType = words.length > 1 && STREET_TYPES.has(words[words.length - 1]!.toLowerCase());
  const state = find('administrative_area_level_1')?.shortText?.toUpperCase() ?? null;
  return {
    unitType: null,
    unitNumber: long('subpremise'),
    streetNumber: long('street_number'),
    streetName: (hasType ? words.slice(0, -1) : words).join(' ') || null,
    streetType: hasType ? words[words.length - 1]! : null,
    suburb: long('locality'),
    state: state && AU_STATES.includes(state) ? state : null,
    postcode: long('postal_code'),
  };
}

// One Google session covers the typing and the chosen result; it ends with that choice.
let session: google.maps.places.AutocompleteSessionToken | null = null;
const predictions = new Map<string, google.maps.places.PlacePrediction>();
/** Answers of this session, so that correcting a typo does not ask Google again. */
const answers = new Map<string, AddressSuggestionList['suggestions']>();

/** Each search is billed: wait for a street number and the start of a name, and for a pause in typing. */
export const GOOGLE_SEARCH = { minChars: 5, debounceMs: 600 } as const;

/**
 * C04 address search with Places API (New), straight from the browser. The result fills in the address fields
 * and positions the map; the point itself is not stored, only the pin the user confirms.
 */
export const googleAddressLookup = {
  async suggest(q: string): Promise<AddressSuggestionList> {
    const query = q.trim().replace(/\s+/g, ' ').toLowerCase();
    const list = (suggestions: AddressSuggestionList['suggestions']): AddressSuggestionList => ({ available: true, provider: 'google', reason: null, message: null, suggestions });
    const known = answers.get(query);
    if (known) return list(known);
    await loadGoogleMaps();
    if (!takeGoogleCall('search')) {
      return { available: false, provider: 'google', reason: 'daily_limit', message: 'Today’s limit for address search in this browser is reached. Enter the address below.', suggestions: [] };
    }
    const { AutocompleteSessionToken, AutocompleteSuggestion } = google.maps.places;
    session ??= new AutocompleteSessionToken();
    const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: q,
      sessionToken: session,
      includedRegionCodes: ['au'],
      includedPrimaryTypes: ['street_address', 'premise', 'subpremise', 'route'],
      language: 'en-AU',
      region: 'au',
    });
    const found = suggestions.flatMap((s) => (s.placePrediction ? [s.placePrediction] : []));
    found.forEach((p) => predictions.set(p.placeId, p));
    const result = found.map((p) => ({ placeId: p.placeId, label: p.text.text }));
    answers.set(query, result);
    return list(result);
  },

  async details(placeId: string): Promise<AddressDetails> {
    const prediction = predictions.get(placeId);
    if (!prediction) throw new Error('This address is no longer in the results.');
    if (!takeGoogleCall('details')) throw new Error('Daily limit reached.');
    const place = prediction.toPlace();
    // These three fields are Google's cheapest Place Details tier; another field can raise the price of every call.
    await place.fetchFields({ fields: ['addressComponents', 'formattedAddress', 'location'] });
    session = null;
    predictions.clear();
    answers.clear();
    if (!place.location) throw new Error('Google returned no location for this address.');
    return {
      ...addressFromComponents(place.addressComponents ?? []),
      formattedAddress: place.formattedAddress ?? prediction.text.text,
      latitude: Number(place.location.lat().toFixed(6)),
      longitude: Number(place.location.lng().toFixed(6)),
      provider: 'google',
      reference: placeId,
      geocodeStatus: 'found',
    };
  },
};
