import 'leaflet/dist/leaflet.css';
import { useMemo, useState } from 'react';
import L from 'leaflet';
import { Circle, CircleMarker, MapContainer, Polyline, TileLayer, Tooltip } from 'react-leaflet';
import { Button } from '@solara/ui';

export interface CaptureMapProps {
  site: { latitude: number; longitude: number } | null;
  camera: { latitude: number; longitude: number } | null;
  /** Configured site radius in metres (drawn dashed around the pin). */
  radiusM: number | null;
  /** Accessible description of what the map shows. */
  label: string;
  height?: number;
}

/** Tiles from VITE_MAP_TILE_URL (default OpenStreetMap with its required attribution), as in the job wizard map. */
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = import.meta.env.VITE_MAP_TILE_ATTRIBUTION || '&copy; OpenStreetMap contributors';

export const SITE_COLOUR = '#006e61';
export const CAMERA_COLOUR = '#326af1';

/**
 * C14 capture location: the site pin with its dashed radius, the camera point and a dashed connector.
 * The map supports review only; the distance and accuracy keys next to it carry the same information
 * for keyboard and screen-reader users.
 */
export default function CaptureMap({ site, camera, radiusM, label, height = 232 }: CaptureMapProps) {
  const bounds = useMemo(() => {
    const points = [site, camera].filter((p): p is { latitude: number; longitude: number } => !!p).map((p) => L.latLng(p.latitude, p.longitude));
    if (!points.length) return null;
    const b = L.latLngBounds(points);
    if (site && radiusM) b.extend(L.latLng(site.latitude, site.longitude).toBounds(radiusM * 2));
    return b.pad(0.2);
  }, [site, camera, radiusM]);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  if (!bounds) return null;
  // The map holds focusable controls (zoom, attribution links), so it is a labelled figure rather than role="img".
  return (
    <figure aria-label={label} style={{ height }} className="relative m-0 overflow-hidden rounded-lg border border-border">
      <figcaption className="sr-only">{label}</figcaption>
      {failed ? (
        <div role="status" className="absolute inset-0 z-[1000] stack items-center justify-center gap-2 bg-[var(--color-slot)] p-4 text-center">
          <b>Map unavailable</b>
          <small className="text-muted">The map tiles couldn’t be loaded. The distance and accuracy are listed beside the map.</small>
          <Button
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}
      <MapContainer key={attempt} bounds={bounds} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false} keyboard={false}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={20} maxNativeZoom={19} eventHandlers={{ tileerror: () => setFailed(true) }} />
        {site && radiusM ? <Circle center={[site.latitude, site.longitude]} radius={radiusM} pathOptions={{ color: SITE_COLOUR, weight: 2, dashArray: '6 6', fillOpacity: 0.06 }} /> : null}
        {site && camera ? (
          <Polyline
            positions={[
              [site.latitude, site.longitude],
              [camera.latitude, camera.longitude],
            ]}
            pathOptions={{ color: '#59707a', weight: 2, dashArray: '4 6' }}
          />
        ) : null}
        {site ? (
          <CircleMarker center={[site.latitude, site.longitude]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: SITE_COLOUR, fillOpacity: 1 }}>
            <Tooltip>Site pin</Tooltip>
          </CircleMarker>
        ) : null}
        {camera ? (
          <CircleMarker center={[camera.latitude, camera.longitude]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: CAMERA_COLOUR, fillOpacity: 1 }}>
            <Tooltip>Camera</Tooltip>
          </CircleMarker>
        ) : null}
      </MapContainer>
    </figure>
  );
}
