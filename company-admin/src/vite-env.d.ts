/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute or relative API base (default `/api/v1`, proxied to the NestJS API by the dev server). */
  readonly VITE_API_URL?: string;
  /** Dev proxy target for `/api` (vite.config.ts only). */
  readonly VITE_API_PROXY_TARGET?: string;
  /** C04 roof-pin map tile template (default OpenStreetMap standard tiles; replace in production per OSM tile policy). */
  readonly VITE_MAP_TILE_URL?: string;
  /** Attribution HTML for VITE_MAP_TILE_URL. */
  readonly VITE_MAP_TILE_ATTRIBUTION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
