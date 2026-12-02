import { defineConfig } from 'vitest/config';

// Il server di gioco (stanze del duello) gira su 8787. In sviluppo Vite inoltra /ws.
export default defineConfig({
  // mani e armi in prima persona: GLB importati come data URL (src/systems/player/handRig.ts)
  assetsInclude: ['**/*.glb'],
  server: {
    host: true,
    port: 5173,
    proxy: { '/ws': { target: 'ws://localhost:8787', ws: true } },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@mediapipe')) return 'handtracking';
          if (id.includes('@dimforge')) return 'physics';
          if (id.includes('node_modules/three')) return 'three';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
