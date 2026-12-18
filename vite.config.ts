/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// Static, offline-capable PWA. No backend, no analytics, no external requests.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt': a new service worker waits and is activated only when the learner accepts the
      // "update ready" banner; the app never reloads on its own (docs/adr/0010-pwa-update-policy.md,
      // src/app/pwa.ts).
      registerType: 'prompt',
      injectRegister: false,
      // Everything in dist/ (icons, apple-touch-icon, third-party-licenses.txt) is precached by
      // workbox.globPatterns below; listing assets/icons here too would only duplicate precache entries.
      includeManifestIcons: false,
      manifest: {
        name: 'Harmonia',
        short_name: 'Harmonia',
        description: 'Discover harmony on the guitar by ear and hand.',
        theme_color: '#0b1424',
        background_color: '#0b1424',
        display: 'standalone',
        orientation: 'any',
        start_url: './',
        scope: './',
        // PNGs are rendered from icon.svg (iOS and some launchers ignore SVG manifest icons). The
        // maskable icon is full-bleed with the artwork inside the central safe zone.
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        // The plugin adds manifest.webmanifest itself. m4a = the recorded guitar samples
        // (public/audio/guitar/, ~0.9 MB, docs/adr/0018-realistic-guitar-voice.md), so the sampled
        // voice also works offline.
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2,txt,m4a}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    restoreMocks: true,
  },
});
