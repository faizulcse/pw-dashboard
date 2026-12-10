/**
 * Discovers the project's configuration and tests without running any:
 * `playwright test --list` with the pw-dashboard reporter, which reports the
 * resolved config (through the same allowlist as runs) and every test.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Discovery } from '../shared/api';
import { ENV } from '../shared/events';
import type { Project } from './project';
import { readEvents } from './tail';

const TIMEOUT_MS = 120_000;

export async function discover(project: Project, reporterPath: string): Promise<Discovery> {
  const eventsFile = path.join(project.dataDir, 'discovery.ndjson');
  fs.rmSync(eventsFile, { force: true });
  const output: string[] = [];

  const code = await new Promise<number | null>((resolve) => {
    const child = spawn(
      process.execPath,
      [project.cli, 'test', '-c', project.configFile, '--list', `--reporter=${reporterPath}`],
      {
        cwd: project.dir,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, [ENV.eventsFile]: eventsFile, [ENV.runId]: 'run-discovery', [ENV.steps]: 'none', FORCE_COLOR: '0' },
      },
    );
    const keep = (b: Buffer) => output.push(b.toString('utf8'));
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.on('error', (e) => {
      output.push(String(e));
      clearTimeout(timer);
      resolve(null);
    });
    child.on('exit', (c) => {
      clearTimeout(timer);
      resolve(c);
    });
  });

  const begin = readEvents(eventsFile).find((e) => e.type === 'run.begin');
  if (!begin || begin.type !== 'run.begin') {
    const text = output.join('').trim().split('\n').slice(-15).join('\n');
    throw new Error(`Playwright could not list the tests (exit ${code}).\n${text}`);
  }
  const files = [...new Set(begin.tests.map((t) => t.file))].sort();
  const tags = [...new Set(begin.tests.flatMap((t) => t.tags))].sort();
  return {
    at: Date.now(),
    config: begin.config,
    tests: begin.tests,
    files,
    tags,
    projects: begin.config.projects.map((p) => ({ name: p.name, browser: p.use.browserName ?? 'chromium' })),
  };
}
