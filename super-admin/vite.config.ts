/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Vendor libraries in their own long-lived chunks, so the entry chunk holds only the app shell (feature
 * pages are lazy routes). Only libraries the shell loads anyway are grouped: a catch-all node_modules group
 * would pull lazily loaded libraries (maps, charts) into an eager chunk. The highest priority match wins.
 */
const vendorChunks = [
  { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/, priority: 40 },
  { name: 'vendor-query', test: /[\\/]node_modules[\\/]@tanstack[\\/]/, priority: 30 },
  { name: 'vendor-icons', test: /[\\/]node_modules[\\/]lucide-react[\\/]/, priority: 30 },
  { name: 'vendor-forms', test: /[\\/]node_modules[\\/](react-hook-form|@hookform|zod)[\\/]/, priority: 30 },
];

// The dev server proxies /api to the NestJS API so auth cookies stay same-origin.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:3000';
  return {
    plugins: [react(), tailwindcss()],
    build: {
      rolldownOptions: {
        output: { codeSplitting: { groups: vendorChunks } },
      },
    },
    server: {
      port: 5174,
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    preview: { port: 4174, proxy: { '/api': { target: apiTarget, changeOrigin: false } } },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      // Page-level tests (step-up, lazy routes) exceed 5 s when every file runs in parallel.
      testTimeout: 20_000,
    },
  };
});
