import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // registered from src/main.js
      includeAssets: ['favicon.ico', 'icons/*.{png,svg}'],
      manifest: {
        name: 'Riverwood · A Winter Walk',
        short_name: 'Riverwood',
        description: 'A first-person winter walk through Riverwood in Clayton, NC, reimagined as a snowbound Nordic village.',
        start_url: './',
        scope: './',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#1a1d22',
        theme_color: '#1a1d22',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Everything needed to play: code, fonts, icons and the baked map + terrain.
        globPatterns: ['**/*.{js,css,html,woff2,png,json,bin}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
