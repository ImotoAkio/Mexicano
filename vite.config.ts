import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';

import {defineConfig} from 'vite';

export default defineConfig(async ({ command }) => {
  const pwaPlugins = command === 'build'
    ? [(await import('vite-plugin-pwa')).VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: [
          'favicon.png',
          'MEXICANO.png',
          'manifest-admin.webmanifest',
          'icons/*.png',
        ],
        manifest: false, // Using our own manifest.webmanifest in /public
        workbox: {
          globPatterns: ['favicon.png', 'icons/*.png'],
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          navigateFallback: null,
          importScripts: ['/push-sw.js'],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname === '/version.json' || url.pathname === '/api/version',
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ request, url }) =>
                request.mode === 'navigate' &&
                !url.pathname.startsWith('/api/') &&
                !url.pathname.startsWith('/m/'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'pages-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24,
                },
              },
            },
            {
              // Cache Google Fonts
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // Cache Google Font files
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // API calls — always try network first
              urlPattern: ({ url }) => url.pathname.startsWith('/api/') && url.pathname !== '/api/version',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api-cache',
                expiration: {
                  maxEntries: 50,
                  maxAgeSeconds: 60 * 5, // 5 minutes
                },
                networkTimeoutSeconds: 10,
              },
            },
          ],
        },
      })]
    : [];
  const buildId =
    command === 'build'
      ? process.env.APP_BUILD_ID ||
        `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}`
      : 'dev';

  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'emit-version-json',
        apply: 'build' as const,
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify({ buildId, builtAt: new Date().toISOString() }, null, 2),
          });
        },
      },
      ...pwaPlugins,
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: [
        { find: /^@(?=\/)/, replacement: path.resolve(process.cwd(), 'src') },
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      allowedHosts: true as true
    },
    optimizeDeps: {
      include: ['lucide-react', 'react', 'react-dom', 'motion/react']
    }
  };
});
