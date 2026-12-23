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
  /** Show a Google map at once rather than on request. Default: only when the pin can be placed. */
  autoLoad?: boolean;
  /** Accessible description of what the map shows. */
  label: string;
  height?: number;
}

export interface CaptureMapProps {
  site: LatLng | null;
  camera: LatLng | null;
  /** Configured site radius in metres (drawn dashed around the pin). */
  radiusM: number | null;
  /** Accessible description of what the map shows. */
  label: string;
  height?: number;
}

export const SITE_COLOUR = '#fe9110';
export const CAMERA_COLOUR = '#326af1';

/** Shown until a site has a point: the whole country. */
export const AUSTRALIA: LatLng = { latitude: -25.2744, longitude: 133.7751 };
