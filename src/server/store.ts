/**
 * Run storage: one folder per run under the project's data dir.
 *
 *   runs/<runId>/run.json        RunMeta
 *   runs/<runId>/events.ndjson   reporter events
 *   runs/<runId>/output.log      the runner's stdout and stderr
 *   runs/<runId>/test-results/   screenshots, videos, traces (this run only)
 *   runs/<runId>/report/         Playwright HTML report
 */
import fs from 'node:fs';
import path from 'node:path';
import type { RunListItem, RunMeta } from '../shared/api';

export const RUN_ID = /^run-[\w-]{1,80}$/;

export class RunStore {
  readonly root: string;

  constructor(projectDataDir: string) {
    this.root = path.join(projectDataDir, 'runs');
  }

  dir(runId: string): string {
    if (!RUN_ID.test(runId)) throw new Error(`bad run id: ${runId}`);
    return path.join(this.root, runId);
  }

  eventsFile(runId: string): string {
    return path.join(this.dir(runId), 'events.ndjson');
  }

  logFile(runId: string): string {
    return path.join(this.dir(runId), 'output.log');
  }

  outputDir(runId: string): string {
    return path.join(this.dir(runId), 'test-results');
  }

  reportDir(runId: string): string {
    return path.join(this.dir(runId), 'report');
  }

  create(runId: string): void {
    fs.mkdirSync(this.dir(runId), { recursive: false });
  }

  exists(runId: string): boolean {
    return RUN_ID.test(runId) && fs.existsSync(path.join(this.dir(runId), 'run.json'));
  }

  read(runId: string): RunMeta | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir(runId), 'run.json'), 'utf8')) as RunMeta;
    } catch {
      return null;
    }
  }

  /** Atomic write: a crash never leaves a half-written run.json. */
  write(meta: RunMeta): void {
    const file = path.join(this.dir(meta.runId), 'run.json');
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(meta, null, 2));
    fs.renameSync(tmp, file);
  }

  list(): RunListItem[] {
    if (!fs.existsSync(this.root)) return [];
    const items: RunListItem[] = [];
    for (const runId of fs.readdirSync(this.root)) {
      if (!RUN_ID.test(runId)) continue;
      const meta = this.read(runId);
      if (!meta) continue;
      let size = 0;
      try {
        size = fs.statSync(this.eventsFile(runId)).size;
      } catch {
        // no events yet
      }
      items.push({ runId, startedAt: meta.startedAt, outcome: meta.outcome, size });
    }
    return items.sort((a, b) => b.startedAt - a.startedAt);
  }

  /** Last `bytes` of the runner output. */
  logTail(runId: string, bytes = 64 * 1024): string {
    const file = this.logFile(runId);
    if (!fs.existsSync(file)) return '';
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, 'r');
    try {
      const start = Math.max(0, size - bytes);
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      return (start > 0 ? '… (earlier output cut)\n' : '') + buf.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  }
}

export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
