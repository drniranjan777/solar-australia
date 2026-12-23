import { useEffect } from 'react';
import { MapNotice } from './MapNotice';
import { AUSTRALIA, CAMERA_COLOUR, SITE_COLOUR, type CaptureMapProps, type LatLng } from './types';
import { useGoogleMap } from './useGoogleMap';

const at = (p: LatLng): google.maps.LatLngLiteral => ({ lat: p.latitude, lng: p.longitude });

/** Google draws no dashed strokes itself: a repeated short dash along an invisible line. */
const dashed = (colour: string): google.maps.PolylineOptions => ({
  strokeOpacity: 0,
  icons: [{ icon: { path: 'M 0,-1 0,1', strokeColor: colour, strokeOpacity: 1, strokeWeight: 2, scale: 3 }, offset: '0', repeat: '12px' }],
});

/** Points of a circle, so that its edge can be dashed. */
function ring(centre: LatLng, radiusM: number): google.maps.LatLngLiteral[] {
  const latStep = radiusM / 111_320;
  const lngStep = latStep / Math.cos((centre.latitude * Math.PI) / 180);
  return Array.from({ length: 73 }, (_, i) => {
    const angle = (i * 5 * Math.PI) / 180;
    return { lat: centre.latitude + latStep * Math.sin(angle), lng: centre.longitude + lngStep * Math.cos(angle) };
  });
}

/**
 * C14 capture location on Google Maps: the site pin with its dashed radius, the camera point and a dashed
 * connector. For review only; the keys next to the map carry the same information as text.
 */
export default function GoogleCaptureMap({ site, camera, radiusM, label, height = 232 }: CaptureMapProps) {
  const { container, map, status, retry } = useGoogleMap(() => ({
    center: at(site ?? camera ?? AUSTRALIA),
    zoom: 18,
    mapTypeId: 'hybrid',
    tilt: 0,
    gestureHandling: 'cooperative',
    keyboardShortcuts: false,
    streetViewControl: false,
    clickableIcons: false,
  }));

  useEffect(() => {
    if (!map) return;
    const shapes: Array<{ setMap(map: google.maps.Map | null): void }> = [];
    const bounds = new google.maps.LatLngBounds();
    const dot = (p: LatLng, title: string, colour: string) => {
      bounds.extend(at(p));
      shapes.push(
        new google.maps.Marker({
          map,
          position: at(p),
          title,
          clickable: false,
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, strokeColor: '#ffffff', strokeWeight: 3, fillColor: colour, fillOpacity: 1 },
        }),
      );
    };
    if (site && radiusM) {
      const path = ring(site, radiusM);
      path.forEach((p) => bounds.extend(p));
      shapes.push(new google.maps.Polyline({ map, path, clickable: false, ...dashed(SITE_COLOUR) }));
    }
    if (site && camera) shapes.push(new google.maps.Polyline({ map, path: [at(site), at(camera)], clickable: false, ...dashed('#ffffff') }));
    if (site) dot(site, 'Site pin', SITE_COLOUR);
    if (camera) dot(camera, 'Camera', CAMERA_COLOUR);
    if (site && (camera || radiusM)) map.fitBounds(bounds, 24);
    return () => shapes.forEach((s) => s.setMap(null));
  }, [map, site?.latitude, site?.longitude, camera?.latitude, camera?.longitude, radiusM]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!site && !camera) return null;
  // The map holds focusable controls, so it is a labelled figure rather than role="img".
  return (
    <figure aria-label={label} aria-busy={status === 'loading'} style={{ height }} className="relative m-0 overflow-hidden rounded-lg border border-border">
      <figcaption className="sr-only">{label}</figcaption>
      {status === 'failed' ? <MapNotice message="Google Maps couldn’t be loaded. The distance and accuracy are listed beside the map." onRetry={retry} /> : null}
      {status === 'limited' ? <MapNotice message="Today’s limit for maps in this browser is reached. Maps are back tomorrow." /> : null}
      <div ref={container} style={{ height: '100%', width: '100%' }} />
    </figure>
  );
}
