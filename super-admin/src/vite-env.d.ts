/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Absolute or relative API base (default `/api/v1`, proxied to the NestJS API by the dev server). */
  readonly VITE_API_URL?: string;
  /** Dev proxy target for `/api` (vite.config.ts only). */
  readonly VITE_API_PROXY_TARGET?: string;
  /** Environment name shown on public pages before sign-in (web-auth). */
  readonly VITE_SOLARA_ENVIRONMENT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
