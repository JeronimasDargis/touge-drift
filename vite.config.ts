import { defineConfig } from 'vitest/config';

// Conductor gives each workspace its own port; anywhere else Vite's default is used.
const port = Number(process.env.CONDUCTOR_PORT) || 5173;

export default defineConfig({
  server: { port },
  preview: { port },
  // Three.js on its own is over the default warning size.
  build: { chunkSizeWarningLimit: 900 },
  test: { include: ['test/**/*.test.ts'] },
});
