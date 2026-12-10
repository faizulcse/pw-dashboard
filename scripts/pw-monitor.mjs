#!/usr/bin/env node
// Starts, stops and checks the pw-monitor dashboard server in the background.
// Needs only Node 20.12+: the server is the committed build in ../dist.
//
//   node scripts/pw-monitor.mjs start  [--project <dir>] [--config <file>] [--port 4400] [--no-open]
//   node scripts/pw-monitor.mjs stop   [--port 4400]
//   node scripts/pw-monitor.mjs status [--port 4400]
//
// start works from any folder: without --project the server opens the current
// folder if it holds a playwright.config.*, else the project used last, else
// the dashboard asks for one. It opens the dashboard in the default browser
// (not with --no-open or PW_MONITOR_NO_OPEN=1).
//
// Stopping the server leaves a test run in progress running; the next start
// re-attaches to it.

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.join(here, '..', 'dist', 'server.cjs');
const [command = 'status', ...rest] = process.argv.slice(2);

function option(name, fallback) {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && rest[i + 1] ? rest[i + 1] : fallback;
}

const port = Number(option('port', process.env.PW_MONITOR_PORT ?? 4400));
const dataRoot = process.env.PW_MONITOR_DATA_DIR ?? path.join(os.homedir(), '.pw-monitor');
const pidFile = path.join(dataRoot, `server-${port}.pid`);
const logFile = path.join(dataRoot, `server-${port}.log`);
const url = `http://127.0.0.1:${port}`;

async function status() {
  try {
    const res = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(1500) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Opens the dashboard in the default browser (macOS `open`, Linux `xdg-open`); no shell. */
function openBrowser() {
  if (rest.includes('--no-open') || process.env.PW_MONITOR_NO_OPEN === '1') return;
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'linux' ? 'xdg-open' : null;
  if (!opener) return;
  const child = execFile(opener, [url], { timeout: 10000 }, () => undefined);
  child.on('error', () => console.log(`open ${url} in your browser`));
  child.unref();
}

const where = (s) => (s.noProject ? 'with no project yet (choose one in the dashboard)' : `for ${s.project.dir}`);

function readPid() {
  try {
    return Number(fs.readFileSync(pidFile, 'utf8'));
  } catch {
    return null;
  }
}

if (command === 'start') {
  const running = await status();
  if (running) {
    console.log(`already running ${where(running)}: ${url}`);
    openBrowser();
    process.exit(0);
  }
  fs.mkdirSync(dataRoot, { recursive: true });
  const log = fs.openSync(logFile, 'a');
  // The server runs from the current folder, so it can pick it when it holds a config.
  const args = [server, '--port', String(port)];
  const project = option('project');
  if (project) args.push('--project', path.resolve(project));
  const config = option('config');
  if (config) args.push('--config', config);
  const child = spawn(process.execPath, args, { cwd: process.cwd(), detached: true, stdio: ['ignore', log, log], shell: false });
  child.unref();
  fs.writeFileSync(pidFile, String(child.pid));
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const s = await status();
    if (s) {
      console.log(`pw-monitor is running ${where(s)}`);
      console.log(`dashboard: ${url}`);
      openBrowser(); // the browser opener is its own process and outlives this one
      process.exit(0);
    }
    if (child.exitCode !== null) break;
  }
  console.error(`pw-monitor did not start. Last lines of ${logFile}:`);
  console.error(fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-10).join('\n'));
  process.exit(1);
} else if (command === 'stop') {
  const pid = readPid();
  if (!pid) {
    console.log('not running (no pid file)');
    process.exit(0);
  }
  try {
    process.kill(pid, 'SIGTERM');
    console.log(`stopped the pw-monitor server (pid ${pid}). A test run in progress keeps running.`);
  } catch {
    console.log('not running');
  }
  fs.rmSync(pidFile, { force: true });
} else if (command === 'status') {
  const s = await status();
  if (!s) {
    console.log(`not running on port ${port}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ url, project: s.project?.dir ?? null, phase: s.phase, run: s.current?.runId, outcome: s.current?.outcome }, null, 2));
} else {
  console.error('usage: pw-monitor.mjs start|stop|status [--project <dir>] [--config <file>] [--port 4400] [--no-open]');
  process.exit(2);
}
