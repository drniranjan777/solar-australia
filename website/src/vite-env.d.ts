/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base (default `/api/v1`, forwarded to the NestJS API by the web server). */
  readonly VITE_API_URL?: string;
  /** Dev proxy target for `/api` (vite.config.ts only). */
  readonly VITE_API_PROXY_TARGET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
