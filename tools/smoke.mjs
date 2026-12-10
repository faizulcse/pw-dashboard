#!/usr/bin/env node
// Smoke test of the package as users get it: installs the packed tarball into
// a temporary folder, starts its `pw-dashboard` command against sample-suite,
// runs the tests through the dashboard and checks the run was recorded.
//
//   npm run build && npm pack && node tools/smoke.mjs pw-dashboard-<version>.tgz [--port 4590]
//
// Needs the sample suite's browsers (npx playwright install chromium).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tarball = process.argv[2] && path.resolve(process.argv[2]);
const portArg = process.argv.indexOf('--port');
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 4590;
if (!tarball || !fs.existsSync(tarball)) {
  console.error('usage: node tools/smoke.mjs <pw-dashboard-x.y.z.tgz> [--port 4590]');
  process.exit(2);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-dashboard-smoke-'));
const env = { ...process.env, PW_DASHBOARD_DATA_DIR: path.join(tmp, 'data'), PW_DASHBOARD_NO_OPEN: '1' };
const base = `http://127.0.0.1:${port}`;
const bin = path.join(tmp, 'node_modules', '.bin', 'pw-dashboard');
const run = (args) => execFileSync(bin, args, { env, encoding: 'utf8', cwd: path.join(root, 'sample-suite') }).trim();
const get = async (p) => (await fetch(base + p)).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, what) => {
  if (!ok) throw new Error(`FAILED: ${what}`);
  console.log(`ok  ${what}`);
};

try {
  execFileSync('npm', ['init', '-y'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('npm', ['install', '--no-audit', '--no-fund', tarball], { cwd: tmp, stdio: 'inherit' });
  const installed = JSON.parse(fs.readFileSync(path.join(tmp, 'node_modules', 'pw-dashboard', 'package.json'), 'utf8'));
  check(!installed.dependencies, 'no runtime dependencies');
  check(run(['--version']) === installed.version, `--version prints ${installed.version}`);
  check(run(['--help']).includes('pw-dashboard start'), '--help');

  console.log(run(['start', '--port', String(port)]));
  const status = await get('/api/status');
  check(status.project?.dir === fs.realpathSync(path.join(root, 'sample-suite')), 'opens the project in the current folder');
  check((await (await fetch(base)).text()).includes('<title>Playwright Dashboard</title>'), 'serves the dashboard page');

  let s = status;
  for (let i = 0; i < 120 && !(s.discovery && !s.discovery.error); i++) {
    await sleep(500);
    s = await get('/api/status');
  }
  check(s.discovery?.tests > 0, `discovers the tests (${s.discovery?.tests ?? s.discovery?.error})`);

  const started = await (await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  check(typeof started.runId === 'string', `starts a run (${started.runId ?? started.error})`);
  for (let i = 0; i < 600; i++) {
    await sleep(1000);
    if ((await get('/api/status')).phase === 'idle') break;
  }
  const { runs } = await get('/api/runs');
  const last = runs.find((r) => r.runId === started.runId);
  check(last && ['passed', 'failed'].includes(last.outcome), `the run finished and was recorded (${last?.outcome})`);
  check(!fs.existsSync(path.join(root, 'sample-suite', '.pw-dashboard.config.ts')), 'removes its config wrapper after the run');

  const stop = await (await fetch(`${base}/api/server/stop`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  check(String(stop.startCommand).startsWith('npx pw-dashboard start'), 'the start-again hint uses npx');
  console.log('smoke test passed');
} catch (e) {
  console.error(e.message);
  try {
    console.error(fs.readFileSync(path.join(tmp, 'data', `server-${port}.log`), 'utf8').split('\n').slice(-30).join('\n'));
  } catch {
    // no log
  }
  try {
    run(['stop', '--port', String(port)]);
  } catch {
    // not running
  }
  process.exitCode = 1;
} finally {
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true });
}
