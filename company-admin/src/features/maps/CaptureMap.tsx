import { lazy, Suspense } from 'react';
import { Skeleton } from '@solara/ui';
import { googleMapsKey } from './googleMaps';
import { MapOnDemand } from './MapOnDemand';
import type { CaptureMapProps } from './types';

const GoogleCaptureMap = lazy(() => import('./GoogleCaptureMap'));
const LeafletCaptureMap = lazy(() => import('./LeafletCaptureMap'));

/** C14 capture location: Google Maps when a key is configured, otherwise Leaflet tiles. */
export default function CaptureMap(props: CaptureMapProps) {
  const Map = googleMapsKey() ? GoogleCaptureMap : LeafletCaptureMap;
  return (
    <MapOnDemand autoLoad={false} label={props.label} height={props.height ?? 232}>
      <Suspense fallback={<Skeleton height={props.height ?? 232} />}>
        <Map {...props} />
      </Suspense>
    </MapOnDemand>
  );
}
