import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// The commit being built, shown on the title screen. It also makes every merge a
// new build, so every merge reaches people who have the site cached.
function version() {
  const day = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
  let commit = process.env.COMMIT_REF; // set by Netlify
  try { commit ||= execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not a git checkout */ }
  return `${commit ? commit.slice(0, 7) : 'local'} · ${day}`;
}

export default defineConfig({
  define: { __VERSION__: JSON.stringify(version()) },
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
        globPatterns: ['**/*.{js,css,html,woff2,png,webp,json,pack}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // A new version takes over as soon as it has downloaded. The plugin only turns
        // these on by itself when it also injects the registration; without them the
        // new version waits until every Riverwood tab is closed.
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
});
