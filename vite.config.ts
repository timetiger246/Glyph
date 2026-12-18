/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { attachCollab } from './server/collab.mjs';
import { lanRoute } from './server/lan.mjs';

/** The port a dev or preview server actually got, and whether it listens beyond localhost (--host). */
function serverInfo(server: { httpServer: import('node:http').Server | null | unknown; config: { server: { host?: string | boolean }; preview: { host?: string | boolean } } }, preview: boolean) {
  const addr = (server.httpServer as import('node:http').Server | null)?.address();
  const host = preview ? server.config.preview.host : server.config.server.host;
  return { port: typeof addr === 'object' && addr ? addr.port : 0, exposed: host === true || host === '0.0.0.0' || (typeof host === 'string' && host !== 'localhost' && host !== '127.0.0.1') };
}

export default defineConfig({
  plugins: [
    react(),
    {
      // Live collaboration runs inside `npm run dev` and `npm run preview` too.
      name: 'glypha-collab',
      configureServer(server) {
        if (server.httpServer) attachCollab(server.httpServer);
        server.middlewares.use(lanRoute(() => serverInfo(server, false)));
      },
      configurePreviewServer(server) {
        attachCollab(server.httpServer);
        server.middlewares.use(lanRoute(() => serverInfo(server, true)));
      },
    },
  ],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'server/**/*.test.mjs'],
  },
});
