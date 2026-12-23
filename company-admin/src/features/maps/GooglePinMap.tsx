import { useEffect, useRef } from 'react';
import { MapNotice } from './MapNotice';
import { AUSTRALIA, SITE_COLOUR, type LatLng, type PinMapProps } from './types';
import { useGoogleMap } from './useGoogleMap';

const at = (p: LatLng): google.maps.LatLngLiteral => ({ lat: p.latitude, lng: p.longitude });
const from = (p: google.maps.LatLng): LatLng => ({ latitude: Number(p.lat().toFixed(6)), longitude: Number(p.lng().toFixed(6)) });

const ROOF_ZOOM = 19;
/** Teardrop pin whose tip is the point. */
const PIN_PATH = 'M0 0C-3-6-11-11-11-19A11 11 0 1 1 11-19C11-11 3-6 0 0Z';

/**
 * C04 site map on Google Maps, satellite view so the roof can be seen. The pin is placed by clicking the map
 * or dragging the marker; coordinates can also be typed next to the map (no pointer needed, WCAG 2.5.7).
 */
export default function GooglePinMap({ address, pin, onPinChange, readOnly, label, height = 340 }: PinMapProps) {
  const start = pin ?? address;
  const { container, map, status, retry } = useGoogleMap(() => ({
    center: at(start ?? AUSTRALIA),
    zoom: start ? ROOF_ZOOM : 4,
    mapTypeId: 'hybrid',
    // Level view: a tilted one shifts the roof away from its coordinates.
    tilt: 0,
    gestureHandling: 'cooperative',
    streetViewControl: false,
    clickableIcons: false,
  }));
  const change = useRef(onPinChange);
  change.current = onPinChange;

  useEffect(() => {
    if (!map || readOnly) return;
    const listener = map.addListener('click', (e: google.maps.MapMouseEvent) => e.latLng && change.current?.(from(e.latLng)));
    return () => listener.remove();
  }, [map, readOnly]);

  useEffect(() => {
    if (!map || !address) return;
    const ring = new google.maps.Marker({
      map,
      position: at(address),
      title: 'Address point',
      clickable: false,
      icon: { path: google.maps.SymbolPath.CIRCLE, scale: 9, strokeColor: '#ffffff', strokeWeight: 3, fillColor: '#4c5a72', fillOpacity: 0.35 },
    });
    return () => ring.setMap(null);
  }, [map, address?.latitude, address?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!map || !pin) return;
    const marker = new google.maps.Marker({
      map,
      position: at(pin),
      title: 'Roof pin',
      draggable: !readOnly,
      icon: { path: PIN_PATH, scale: 1.2, strokeColor: '#01193d', strokeWeight: 3, fillColor: SITE_COLOUR, fillOpacity: 1 },
    });
    const listener = marker.addListener('dragend', () => {
      const p = marker.getPosition();
      if (p) change.current?.(from(p));
    });
    return () => {
      listener.remove();
      marker.setMap(null);
    };
  }, [map, pin?.latitude, pin?.longitude, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const target = pin ?? address;
  useEffect(() => {
    if (!map || !target) return;
    map.panTo(at(target));
    if ((map.getZoom() ?? 0) < 18) map.setZoom(ROOF_ZOOM);
  }, [map, target?.latitude, target?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div role="group" aria-label={label} aria-busy={status === 'loading'} style={{ height }} className="relative overflow-hidden rounded-lg border border-border">
      {status === 'failed' ? (
        <MapNotice message={readOnly ? 'Google Maps couldn’t be loaded.' : 'Google Maps couldn’t be loaded. You can still enter the coordinates beside the map.'} onRetry={retry} />
      ) : null}
      {status === 'limited' ? <MapNotice message={readOnly ? 'Today’s limit for maps in this browser is reached. Maps are back tomorrow.' : 'Today’s limit for maps in this browser is reached. Maps are back tomorrow. You can still enter the coordinates beside the map.'} /> : null}
      <div ref={container} style={{ height: '100%', width: '100%' }} />
    </div>
  );
}
