/**
 * pw-monitor server.
 *
 *   node dist/server.cjs --project <playwright project folder> [--config <file>] [--port 4400] [--data-dir <dir>]
 *
 * Binds to 127.0.0.1 only. Stopping the server does not stop a test run in
 * progress: the run keeps going and the next server start re-attaches to it.
 */
import path from 'node:path';
import type { Discovery } from '../shared/api';
import { createApp } from './app';
import { discover } from './discovery';
import { ProjectError, defaultDataRoot, resolveProject } from './project';
import { RunManager } from './runner';
import { RunStore } from './store';

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const [k, v] = a.includes('=') ? a.slice(2).split(/=(.*)/s) : [a.slice(2), argv[i + 1]?.startsWith('--') ? 'true' : argv[++i]];
    out[k] = v ?? 'true';
  }
  return out;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('usage: pw-monitor --project <dir> [--config <file>] [--port 4400] [--data-dir <dir>]');
    return;
  }
  const port = Number(args.port ?? process.env.PW_MONITOR_PORT ?? 4400);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`bad --port: ${args.port}`);

  const dataRoot = path.resolve(args['data-dir'] ?? defaultDataRoot());
  const project = resolveProject(args.project ?? process.cwd(), args.config, dataRoot);
  const here = __dirname; // dist/
  const reporterPath = path.join(here, 'reporter.cjs');
  const webDir = path.join(here, 'web');

  const store = new RunStore(project.dataDir);
  const manager = new RunManager(project, store, reporterPath);
  manager.recover();

  let discovery: Discovery | undefined;
  let discovering: Promise<Discovery> | null = null;
  const refresh = (): Promise<Discovery> => {
    if (discovering) return discovering;
    discovering = discover(project, reporterPath)
      .then((d) => {
        discovery = d;
        manager.discoveryInfo = { at: d.at, tests: d.tests.length };
        return d;
      })
      .catch((e: Error) => {
        manager.discoveryInfo = { at: Date.now(), tests: 0, error: e.message };
        if (discovery) discovery = { ...discovery, error: e.message };
        throw e;
      })
      .finally(() => {
        discovering = null;
        manager.emit('status', manager.status());
      });
    return discovering;
  };
  refresh().catch((e: Error) => console.error(`[pw-monitor] discovery failed: ${e.message}`));

  const app = createApp({ manager, webDir, port, getDiscovery: () => discovery, refreshDiscovery: refresh });
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`[pw-monitor] ${project.name} (${path.relative(project.dir, project.configFile)}) · Playwright ${project.playwrightVersion}`);
    console.log(`[pw-monitor] dashboard: http://127.0.0.1:${port}`);
    console.log(`[pw-monitor] runs are stored in ${store.root}`);
  });
  server.on('error', (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `[pw-monitor] port ${port} is in use (pass --port)` : `[pw-monitor] ${e.message}`);
    process.exit(1);
  });

  const shutdown = () => {
    // A run in progress is left running; the next start re-attaches to it.
    server.close();
    server.closeAllConnections?.();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

try {
  main();
} catch (e) {
  console.error(`[pw-monitor] ${e instanceof ProjectError ? e.message : (e as Error).stack}`);
  process.exit(1);
}
