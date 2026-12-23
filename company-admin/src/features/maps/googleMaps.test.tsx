import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { googleReady, installFakeGoogle, mapsScript } from './fakeGoogle';

const site = { latitude: -37.9, longitude: 145 };

let fake: ReturnType<typeof installFakeGoogle>;
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'browser-key');
  fake = installFakeGoogle();
});
afterEach(() => {
  mapsScript()?.remove();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Google Maps', () => {
  it('loads the script once with the key and places the pin by click and by drag', async () => {
    const { default: PinMap } = await import('./GooglePinMap');
    const onPinChange = vi.fn();
    render(<PinMap address={site} pin={site} onPinChange={onPinChange} label="Site map" />);
    const url = new URL(mapsScript()!.src);
    expect(url.searchParams.get('key')).toBe('browser-key');
    expect(url.searchParams.get('region')).toBe('AU');
    await act(async () => googleReady());
    await waitFor(() => expect(fake.markers.map((m) => m.options.title)).toEqual(['Address point', 'Roof pin']));
    expect(fake.maps).toHaveLength(1);
    expect(fake.maps[0]!.options.mapTypeId).toBe('hybrid');

    fake.maps[0]!.fire('click', { latLng: { lat: () => -37.90000049, lng: () => 145.1234567 } });
    expect(onPinChange).toHaveBeenLastCalledWith({ latitude: -37.9, longitude: 145.123457 });
    const pin = fake.markers.find((m) => m.options.title === 'Roof pin')!;
    pin.position = { lat: -37.95, lng: 145.05 };
    pin.fire('dragend');
    expect(onPinChange).toHaveBeenLastCalledWith({ latitude: -37.95, longitude: 145.05 });
  });

  it('cannot be edited when read only', async () => {
    const { default: PinMap } = await import('./GooglePinMap');
    const onPinChange = vi.fn();
    render(<PinMap address={null} pin={site} readOnly onPinChange={onPinChange} label="Site map" />);
    await act(async () => googleReady());
    await waitFor(() => expect(fake.markers).toHaveLength(1));
    fake.maps[0]!.fire('click', { latLng: { lat: () => 1, lng: () => 1 } });
    expect(fake.markers[0]!.options.draggable).toBe(false);
    expect(onPinChange).not.toHaveBeenCalled();
  });

  it('says so when Google refuses the key', async () => {
    const { default: CaptureMap } = await import('./GoogleCaptureMap');
    render(<CaptureMap site={site} camera={{ latitude: -37.9001, longitude: 145 }} radiusM={50} label="Camera 12 m from the site pin" />);
    await act(async () => googleReady());
    expect(screen.getByRole('figure', { name: 'Camera 12 m from the site pin' })).toBeInTheDocument();
    expect(screen.queryByText('Map unavailable')).not.toBeInTheDocument();
    act(() => (window as unknown as { gm_authFailure: () => void }).gm_authFailure());
    expect(screen.getByText('Map unavailable')).toBeInTheDocument();
  });

  it('loads the script again on Retry after a failed load', async () => {
    const { default: PinMap } = await import('./GooglePinMap');
    render(<PinMap address={null} pin={site} label="Site map" />);
    await act(async () => mapsScript()!.dispatchEvent(new Event('error')));
    expect(await screen.findByText('Map unavailable')).toBeInTheDocument();
    expect(mapsScript()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await act(async () => googleReady());
    expect(screen.queryByText('Map unavailable')).not.toBeInTheDocument();
    expect(fake.maps).toHaveLength(1);
  });
});

describe('Google calls are kept to what is needed', () => {
  it('shows a map for viewing only after somebody asks for it', async () => {
    const { default: CaptureMap } = await import('./CaptureMap');
    render(<CaptureMap site={site} camera={null} radiusM={50} label="Capture location" />);
    expect(mapsScript()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show map' }));
    await waitFor(() => expect(mapsScript()).not.toBeNull());
    await act(async () => googleReady());
    await waitFor(() => expect(fake.maps).toHaveLength(1));
  });

  it('opens the map at once only where the pin still has to be placed', async () => {
    const { default: PinMap } = await import('./PinMap');
    const view = render(<PinMap address={null} pin={site} readOnly label="Job site" />);
    expect(screen.getByRole('button', { name: 'Show map' })).toBeInTheDocument();
    view.unmount();
    render(<PinMap address={null} pin={site} label="Site map" />);
    expect(screen.queryByRole('button', { name: 'Show map' })).not.toBeInTheDocument();
    await waitFor(() => expect(mapsScript()).not.toBeNull());
  });

  it('keeps one map while the pin moves', async () => {
    const { default: PinMap } = await import('./GooglePinMap');
    const view = render(<PinMap address={null} pin={site} label="Site map" />);
    await act(async () => googleReady());
    for (let i = 1; i <= 5; i += 1) view.rerender(<PinMap address={null} pin={{ latitude: -37.9 - i / 1000, longitude: 145 }} label="Site map" />);
    expect(fake.maps).toHaveLength(1);
  });

  it('stops at the daily limit and starts again the next day', async () => {
    const { DAILY_LIMITS, takeGoogleCall } = await import('./googleUsage');
    for (let i = 0; i < DAILY_LIMITS.map; i += 1) expect(takeGoogleCall('map')).toBe(true);
    expect(takeGoogleCall('map')).toBe(false);
    expect(takeGoogleCall('search')).toBe(true);
    const { default: PinMap } = await import('./GooglePinMap');
    render(<PinMap address={null} pin={site} label="Site map" />);
    await act(async () => googleReady());
    expect(await screen.findByText(/Today’s limit for maps/)).toBeInTheDocument();
    expect(fake.maps).toHaveLength(0);
    vi.useFakeTimers({ now: Date.now() + 86_400_000, toFake: ['Date'] });
    expect(takeGoogleCall('map')).toBe(true);
    vi.useRealTimers();
  });

  it('does not ask twice for the same text and stops searching at the limit', async () => {
    const { googleAddressLookup } = await import('./googlePlaces');
    const { DAILY_LIMITS, takeGoogleCall } = await import('./googleUsage');
    const first = googleAddressLookup.suggest('18 Lin');
    googleReady();
    await first;
    await googleAddressLookup.suggest('18 Linden');
    expect((await googleAddressLookup.suggest(' 18  LIN')).suggestions).toHaveLength(1);
    expect(fake.requests).toHaveLength(2);
    for (let i = 2; i < DAILY_LIMITS.search; i += 1) takeGoogleCall('search');
    expect(await googleAddressLookup.suggest('20 Oak')).toMatchObject({ available: false, message: expect.stringContaining('Enter the address below') });
    expect(fake.requests).toHaveLength(2);
  });
});

describe('Google address search', () => {
  it('searches Australia only, fills the address fields and starts a new session after a choice', async () => {
    const { googleAddressLookup } = await import('./googlePlaces');
    const search = googleAddressLookup.suggest('18 Lin');
    googleReady();
    expect((await search).suggestions).toEqual([{ placeId: 'g-1', label: '18 Linden Road, Brighton VIC, Australia' }]);
    await googleAddressLookup.suggest('18 Linden');
    expect(fake.sessions).toBe(1);
    expect(fake.requests[0]).toMatchObject({ input: '18 Lin', includedRegionCodes: ['au'] });
    expect(await googleAddressLookup.details('g-1')).toMatchObject({
      streetNumber: '18', streetName: 'Linden', streetType: 'Road', suburb: 'Brighton', state: 'VIC', postcode: '3186', latitude: -37.912346, longitude: 144.998765,
    });
    await googleAddressLookup.suggest('20');
    expect(fake.sessions).toBe(2);
    await expect(googleAddressLookup.details('unknown')).rejects.toThrow();
  });

  it('keeps an unusual street name whole', async () => {
    const { addressFromComponents } = await import('./googlePlaces');
    expect(addressFromComponents([{ types: ['route'], longText: 'The Esplanade', shortText: 'The Esplanade' }])).toMatchObject({ streetName: 'The Esplanade', streetType: null, state: null });
  });
});
