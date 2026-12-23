import { lazy, Suspense } from 'react';
import { Skeleton } from '@solara/ui';
import { googleMapsKey } from './googleMaps';
import { MapOnDemand } from './MapOnDemand';
import type { PinMapProps } from './types';

const GooglePinMap = lazy(() => import('./GooglePinMap'));
const LeafletPinMap = lazy(() => import('./LeafletPinMap'));

/** Site map for C04 and the job overview: Google Maps when a key is configured, otherwise Leaflet tiles. */
export default function PinMap({ autoLoad, ...props }: PinMapProps) {
  const Map = googleMapsKey() ? GooglePinMap : LeafletPinMap;
  return (
    <MapOnDemand autoLoad={autoLoad ?? !props.readOnly} label={props.label} height={props.height ?? 340}>
      <Suspense fallback={<Skeleton height={props.height ?? 340} />}>
        <Map {...props} />
      </Suspense>
    </MapOnDemand>
  );
}
