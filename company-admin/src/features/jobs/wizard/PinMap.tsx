import 'leaflet/dist/leaflet.css';
import { useEffect } from 'react';
import L from 'leaflet';
import { CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface PinMapProps {
  /** Geocoded address point (shown as a ring). */
  address: LatLng | null;
  /** Pin being placed (draggable marker). */
  pin: LatLng | null;
  onPinChange?: (pin: LatLng) => void;
  readOnly?: boolean;
  /** Accessible description of what the map shows. */
  label: string;
  height?: number;
}

/**
 * Map tiles come from VITE_MAP_TILE_URL (default: OpenStreetMap standard tiles, with their required
 * attribution). Swap the URL for a commercial provider in production if the usage policy requires it.
 */
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = import.meta.env.VITE_MAP_TILE_ATTRIBUTION || '&copy; OpenStreetMap contributors';

// Leaflet's default marker images are resolved by URL; a CSS-only div icon avoids bundling them.
const pinIcon = L.divIcon({
  className: '',
  html: '<span style="display:block;width:22px;height:22px;border-radius:50% 50% 50% 0;background:#fe9110;border:3px solid #01193d;box-shadow:0 1px 4px rgba(0,0,0,.4);transform:rotate(-45deg)"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

function ClickToPlace({ onPick }: { onPick?: (pin: LatLng) => void }) {
  useMapEvents({
    click: (e) => onPick?.({ latitude: Number(e.latlng.lat.toFixed(6)), longitude: Number(e.latlng.lng.toFixed(6)) }),
  });
  return null;
}

function Recentre({ to }: { to: LatLng | null }) {
  const map = useMap();
  useEffect(() => {
    if (to) map.setView([to.latitude, to.longitude], Math.max(map.getZoom(), 18));
  }, [map, to?.latitude, to?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/**
 * Site map for C04: shows the address point and the pin; the pin is placed by clicking the map or
 * dragging the marker. Coordinates can also be typed next to the map (no pointer needed, WCAG 2.5.7).
 */
export default function PinMap({ address, pin, onPinChange, readOnly, label, height = 340 }: PinMapProps) {
  const centre = pin ?? address ?? { latitude: -25.2744, longitude: 133.7751 };
  const zoom = pin || address ? 18 : 4;
  return (
    <div role="group" aria-label={label} style={{ height }} className="overflow-hidden rounded-lg border border-border">
      <MapContainer center={[centre.latitude, centre.longitude]} zoom={zoom} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
        <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} maxZoom={20} maxNativeZoom={19} />
        {address ? (
          <CircleMarker center={[address.latitude, address.longitude]} radius={9} pathOptions={{ color: '#4c5a72', weight: 2, fillOpacity: 0.15 }}>
            <Tooltip>Address point</Tooltip>
          </CircleMarker>
        ) : null}
        {pin ? (
          <Marker
            position={[pin.latitude, pin.longitude]}
            icon={pinIcon}
            draggable={!readOnly}
            keyboard={false}
            eventHandlers={{
              dragend: (e) => {
                const p = (e.target as L.Marker).getLatLng();
                onPinChange?.({ latitude: Number(p.lat.toFixed(6)), longitude: Number(p.lng.toFixed(6)) });
              },
            }}
          >
            <Tooltip>Roof pin</Tooltip>
          </Marker>
        ) : null}
        {readOnly ? null : <ClickToPlace onPick={onPinChange} />}
        <Recentre to={pin ?? address} />
      </MapContainer>
    </div>
  );
}
