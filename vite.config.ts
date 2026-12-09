import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = `http://127.0.0.1:${process.env.PW_MONITOR_PORT ?? 4400}`;

// UI development: `npm run serve` runs the real server on 4400; `npm run dev`
// serves the UI with hot reload on 4410 and forwards /api to that server.
export default defineConfig({
  root: path.join(here, 'src/web'),
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 4410,
    strictPort: true,
    proxy: { '/api': { target: server, changeOrigin: true } },
  },
  build: { outDir: path.join(here, 'dist/web'), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
