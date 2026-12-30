import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

// `npm run build` → Vercel (served from /).
// `npm run build:pages` → GitHub Pages preview at miygolf.github.io/performance/.
export default defineConfig(({ mode }) => {
  const pages = mode === 'pages'
  const base = pages ? '/performance/' : '/'
  return {
    base,
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: {
      outDir: pages ? '../performance' : 'dist',
      emptyOutDir: true,
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        manifestFilename: 'manifest.json',
        includeAssets: ['icons/*.png', 'icons/*.svg'],
        manifest: {
          id: base,
          name: 'NGShot',
          short_name: 'NGShot',
          description: 'NGShot — GPS, scorecard, shot tracking, strokes gained and coaching for golfers.',
          lang: 'en',
          start_url: base,
          scope: base,
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#0a0a0b',
          theme_color: '#0a0a0b',
          categories: ['sports', 'health', 'lifestyle'],
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
          shortcuts: [
            { name: 'Start new round', url: base + 'round/new', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
            { name: 'Scorecard', url: base + 'scorecard', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
            { name: 'GPS', url: base + 'gps', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,png,svg,woff2,ico}'],
          // Only the Latin font files are needed offline, and paying needs internet anyway.
          globIgnores: ['pay/**', '**/inter-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*'],
          navigateFallback: base + 'index.html',
          // Phone notifications (push and tap handling).
          importScripts: ['push-sw.js'],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              // Satellite tiles: holes looked at today also work without signal. One day is what Esri's tiles say themselves;
              // its terms do not allow keeping them long. Esri sends a refusal (key ended, month used up) as a 200 with JSON,
              // so only real photos are kept.
              urlPattern: /^https:\/\/(?:server\.arcgisonline|ibasemaps-api\.arcgis)\.com\/arcgis\/rest\/services\/World_Imagery\/.*/i,
              handler: 'CacheFirst',
              options: { cacheName: 'sat-tiles', expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 60 * 24 }, cacheableResponse: { statuses: [200], headers: { 'Content-Type': 'image/jpeg' } } },
            },
            {
              // Street map tiles.
              urlPattern: /^https:\/\/[abc]?\.?tile\.openstreetmap\.org\/.*/,
              handler: 'CacheFirst',
              options: { cacheName: 'map-tiles', expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 30 } },
            },
          ],
        },
      }),
    ],
  }
})
