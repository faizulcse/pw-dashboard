/**
 * pw-monitor server.
 *
 *   node dist/server.cjs [--project <playwright project folder>] [--config <file>] [--port 4400] [--data-dir <dir>]
 *
 * Without --project it opens the current folder when that holds a
 * playwright.config.*, else the project used last; with neither, the
 * dashboard asks for a project.
 *
 * Binds to 127.0.0.1 only. Stopping the server does not stop a test run in
 * progress: the run keeps going and the next server start re-attaches to it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app';
import { CONFIG_FILE, ProjectError, defaultDataRoot } from './project';
import { Workspace } from './workspace';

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
    console.log('usage: pw-monitor [--project <dir>] [--config <file>] [--port 4400] [--data-dir <dir>]');
    return;
  }
  const port = Number(args.port ?? process.env.PW_MONITOR_PORT ?? 4400);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`bad --port: ${args.port}`);

  const dataRoot = path.resolve(args['data-dir'] ?? defaultDataRoot());
  const here = __dirname; // dist/
  const reporterPath = path.join(here, 'reporter.cjs');
  const webDir = path.join(here, 'web');

  const workspace = new Workspace(dataRoot, reporterPath);
  if (args.project) {
    workspace.open(args.project, args.config);
  } else {
    const cwdHasConfig = (() => {
      try {
        return fs.readdirSync(process.cwd()).some((n) => CONFIG_FILE.test(n));
      } catch {
        return false;
      }
    })();
    if (cwdHasConfig) workspace.open(process.cwd(), args.config);
    else if (!workspace.openLast()) console.log('[pw-monitor] no project yet: choose one in the dashboard');
  }

  // How to start this server again, shown after "Stop server" in the dashboard.
  const launcher = path.join(here, '..', 'scripts', 'pw-monitor.mjs');
  const quote = (s: string) => (/^[\w./~@:+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
  const startCommand = () =>
    [
      'node',
      quote(launcher),
      'start',
      ...(workspace.ready ? ['--project', quote(workspace.project.dir)] : []),
      ...(port !== 4400 ? ['--port', String(port)] : []),
    ].join(' ');

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    // A run in progress is left running; the next start re-attaches to it.
    const pidFile = path.join(dataRoot, `server-${port}.pid`);
    try {
      if (fs.readFileSync(pidFile, 'utf8').trim() === String(process.pid)) fs.rmSync(pidFile, { force: true });
    } catch {
      // no pid file (started without the launcher)
    }
    console.log('[pw-monitor] server stopped');
    server.close();
    server.closeAllConnections?.();
    process.exit(0);
  };

  const app = createApp({ workspace, webDir, port, startCommand, shutdown });
  const server = app.listen(port, '127.0.0.1', () => {
    if (workspace.ready) {
      const project = workspace.project;
      console.log(`[pw-monitor] ${project.name} (${path.relative(project.dir, project.configFile)}) · Playwright ${project.playwrightVersion}`);
    }
    console.log(`[pw-monitor] dashboard: http://127.0.0.1:${port}`);
    console.log(`[pw-monitor] data folder: ${dataRoot}`);
  });
  server.on('error', (e: NodeJS.ErrnoException) => {
    console.error(e.code === 'EADDRINUSE' ? `[pw-monitor] port ${port} is in use (pass --port)` : `[pw-monitor] ${e.message}`);
    process.exit(1);
  });

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

try {
  main();
} catch (e) {
  console.error(`[pw-monitor] ${e instanceof ProjectError ? e.message : (e as Error).stack}`);
  process.exit(1);
}
