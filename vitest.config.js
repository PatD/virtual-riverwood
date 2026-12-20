import { defineConfig } from 'vitest/config';

// Tests run in plain Node; they don't need the PWA plugin from vite.config.js.
export default defineConfig({
  test: { include: ['test/**/*.test.js'], environment: 'node' },
});
