import { vi } from 'vitest';

type Handler = (arg?: unknown) => void;
const latLng = (p: { lat: number; lng: number }) => ({ lat: () => p.lat, lng: () => p.lng });

/** Minimal stand-in for `google.maps`, recording what was drawn. */
export function installFakeGoogle() {
  const state = { maps: [] as FakeMap[], markers: [] as FakeMarker[], requests: [] as unknown[], sessions: 0 };

  class Emitter {
    handlers: Record<string, Handler[]> = {};
    addListener(name: string, fn: Handler) {
      (this.handlers[name] ??= []).push(fn);
      return { remove: () => (this.handlers[name] = (this.handlers[name] ?? []).filter((h) => h !== fn)) };
    }
    fire(name: string, arg?: unknown) {
      (this.handlers[name] ?? []).forEach((h) => h(arg));
    }
  }
  class FakeMap extends Emitter {
    zoom: number;
    constructor(
      readonly element: HTMLElement,
      readonly options: { zoom: number; mapTypeId: string },
    ) {
      super();
      this.zoom = options.zoom;
      state.maps.push(this);
    }
    panTo = vi.fn();
    fitBounds = vi.fn();
    getZoom = () => this.zoom;
    setZoom = (z: number) => (this.zoom = z);
  }
  class FakeMarker extends Emitter {
    map: unknown;
    position: { lat: number; lng: number };
    constructor(readonly options: { map: unknown; title: string; draggable?: boolean; position: { lat: number; lng: number } }) {
      super();
      this.map = options.map;
      this.position = options.position;
      state.markers.push(this);
    }
    getPosition = () => latLng(this.position);
    setMap = (m: unknown) => (this.map = m);
  }
  class Shape {
    setMap() {}
    extend() {}
  }
  const prediction = {
    placeId: 'g-1',
    text: { text: '18 Linden Road, Brighton VIC, Australia' },
    toPlace: () => ({
      fetchFields: vi.fn(async () => undefined),
      formattedAddress: '18 Linden Rd, Brighton VIC 3186, Australia',
      location: latLng({ lat: -37.91234567, lng: 144.99876543 }),
      addressComponents: [
        { types: ['street_number'], longText: '18', shortText: '18' },
        { types: ['route'], longText: 'Linden Road', shortText: 'Linden Rd' },
        { types: ['locality', 'political'], longText: 'Brighton', shortText: 'Brighton' },
        { types: ['administrative_area_level_1', 'political'], longText: 'Victoria', shortText: 'VIC' },
        { types: ['postal_code'], longText: '3186', shortText: '3186' },
      ],
    }),
  };
  vi.stubGlobal('google', {
    maps: {
      Map: FakeMap,
      Marker: FakeMarker,
      Polyline: Shape,
      LatLngBounds: Shape,
      SymbolPath: { CIRCLE: 0 },
      places: {
        AutocompleteSessionToken: class {
          constructor() {
            state.sessions += 1;
          }
        },
        AutocompleteSuggestion: {
          fetchAutocompleteSuggestions: vi.fn(async (request: unknown) => {
            state.requests.push(request);
            return { suggestions: [{ placePrediction: prediction }] };
          }),
        },
      },
    },
  });
  return state;
}

/** The script tag the loader added, and Google's "ready" callback. */
export const mapsScript = () => document.head.querySelector<HTMLScriptElement>('script[src^="https://maps.googleapis.com/"]');
export const googleReady = () => (window as unknown as Record<string, () => void>).__solaraGoogleMapsReady!();
