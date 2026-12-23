import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import CaptureMap from './LeafletCaptureMap';

let failTiles = true;
const mounts = { tiles: 0 };

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: ReactNode }) => <div data-testid="map">{children}</div>,
  TileLayer: ({ eventHandlers }: { eventHandlers?: { tileerror?: () => void } }) => {
    useEffect(() => {
      mounts.tiles += 1;
      if (failTiles) eventHandlers?.tileerror?.();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
  },
  Circle: () => null,
  CircleMarker: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Polyline: () => null,
  Tooltip: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

describe('C14 capture map', () => {
  it('is a labelled figure (not role="img", it holds controls) and offers Retry when tiles fail', async () => {
    const user = userEvent.setup();
    render(<CaptureMap site={{ latitude: -37.8, longitude: 144.9 }} camera={{ latitude: -37.8001, longitude: 144.9001 }} radiusM={100} label="Map: camera 12 m from the site pin" />);
    expect(screen.getByRole('figure', { name: 'Map: camera 12 m from the site pin' })).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(await screen.findByText('Map unavailable')).toBeInTheDocument();
    failTiles = false;
    const before = mounts.tiles;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.queryByText('Map unavailable')).not.toBeInTheDocument();
    expect(mounts.tiles).toBe(before + 1);
  });
});
