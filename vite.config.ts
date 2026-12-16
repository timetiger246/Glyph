/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { attachCollab } from './server/collab.mjs';

export default defineConfig({
  plugins: [
    react(),
    {
      // Live collaboration runs inside `npm run dev` and `npm run preview` too.
      name: 'glypha-collab',
      configureServer(server) {
        if (server.httpServer) attachCollab(server.httpServer);
      },
      configurePreviewServer(server) {
        attachCollab(server.httpServer);
      },
    },
  ],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
});
