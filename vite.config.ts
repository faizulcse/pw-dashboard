import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { devApi } from './tools/dev-api.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const runsDir = process.env.PW_MONITOR_RUNS_DIR ?? path.join(here, '.pw-monitor', 'runs');

export default defineConfig({
  root: path.join(here, 'src/web'),
  base: './',
  plugins: [react(), tailwindcss(), devApi(runsDir)],
  server: { host: '127.0.0.1', port: 4400, strictPort: true },
  preview: { host: '127.0.0.1', port: 4400, strictPort: true },
  build: { outDir: path.join(here, 'dist/web'), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
