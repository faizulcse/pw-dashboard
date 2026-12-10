/**
 * Browser sessions started by Playwright, and closing the ones a test run
 * left behind.
 *
 * While a run is in progress the runner records every Playwright browser
 * that descends from its process (it polls `ps`). A recorded browser that is
 * still alive after its run ended, or whose test worker has gone, is "left
 * over" and may be closed from the dashboard. Every other Playwright browser
 * on the machine (playwright-cli, MCP, `npx playwright test` in a terminal)
 * is listed as "other"; it may be closed too, when the user asks for it.
 * A browser in use by the run in progress is never closed from here.
 *
 * A browser is identified by pid and start time, so a reused pid is never
 * mistaken for it. Only the browser kind, pid, start time and headless flag
 * leave the server: never the command line.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { BrowserKind, BrowserSession } from '../shared/api';

interface Proc {
  pid: number;
  ppid: number;
  pgid: number;
  /** `ps` lstart: the identity together with pid. */
  started: string;
  command: string;
}

interface Root extends Proc {
  kind: BrowserKind;
  name: string;
  headless: boolean;
}

interface Tracked {
  pid: number;
  started: string;
  runId: string;
}

/** All processes (macOS and Linux `ps`; no shell). */
export function listProcesses(): Promise<Proc[]> {
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-A', '-o', 'pid=,ppid=,pgid=,lstart=,command='],
      { env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 32 * 1024 * 1024, timeout: 5000 },
      (err, stdout) => {
        if (err) return resolve([]);
        const out: Proc[] = [];
        for (const line of stdout.split('\n')) {
          // pid ppid pgid Dow Mon DD HH:MM:SS YYYY command...
          const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s+(.*)$/.exec(line);
          if (m) out.push({ pid: +m[1], ppid: +m[2], pgid: +m[3], started: m[4].replace(/\s+/g, ' '), command: m[5] });
        }
        resolve(out);
      },
    );
  });
}

/** The kind of a Playwright browser's main process, or null (helpers, other programs). */
export function classify(command: string): { kind: BrowserKind; name: string; headless: boolean } | null {
  // Renderer / GPU / utility helpers and Firefox content processes.
  if (/\s--type=|\s-contentproc\b|crashpad/i.test(command)) return null;
  const flagHeadless = /\s--headless\b|\s-headless\b/.test(command);
  if (/ms-playwright[/\\]chromium_headless_shell-\d+|chrome-headless-shell/.test(command)) {
    return { kind: 'chromium', name: 'Chromium (headless shell)', headless: true };
  }
  if (/ms-playwright[/\\]chromium-\d+/.test(command)) return { kind: 'chromium', name: 'Chromium', headless: flagHeadless };
  if (/ms-playwright[/\\]firefox-\d+/.test(command)) return { kind: 'firefox', name: 'Firefox', headless: flagHeadless };
  if (/ms-playwright[/\\]webkit-\d+/.test(command)) return { kind: 'webkit', name: 'WebKit', headless: flagHeadless };
  // Branded channels: launched by Playwright with a pipe and its own profile folder.
  if (/--remote-debugging-pipe/.test(command) && /playwright_chromiumdev_profile/.test(command)) {
    // Match the executable only: Playwright passes Edge-named switches to every Chromium browser
    // (--disable-edgeupdater, --edge-skip-compat-layer-relaunch, msEdge… features), Chrome included.
    const exe = command.split(/\s--?[A-Za-z]/)[0];
    if (/Microsoft Edge|msedge/i.test(exe)) return { kind: 'msedge', name: 'Microsoft Edge', headless: flagHeadless };
    if (/Google Chrome|google-chrome|chrome/i.test(exe)) return { kind: 'chrome', name: 'Google Chrome', headless: flagHeadless };
  }
  return null;
}

/** Playwright browsers' main processes (a browser process whose parent is not one). */
export function browserRoots(procs: Proc[]): Root[] {
  const candidates = new Map<number, Root>();
  for (const p of procs) {
    const c = classify(p.command);
    if (c) candidates.set(p.pid, { ...p, ...c });
  }
  return [...candidates.values()].filter((r) => !candidates.has(r.ppid));
}

function descends(pid: number, ancestor: number, byPid: Map<number, Proc>): boolean {
  for (let p = byPid.get(pid), hops = 0; p && hops < 64; p = byPid.get(p.ppid), hops++) {
    if (p.ppid === ancestor) return true;
    if (p.ppid <= 1) return false;
  }
  return false;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export class BrowserTracker {
  private readonly file: string;
  private tracked: Tracked[];

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'browsers.json');
    try {
      this.tracked = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Tracked[];
    } catch {
      this.tracked = [];
    }
  }

  private save(): void {
    try {
      fs.writeFileSync(this.file, `${JSON.stringify(this.tracked)}\n`);
    } catch {
      // the list is rebuilt during the next run
    }
  }

  /** Records the browsers the run's process tree has open now. */
  async track(runId: string, runnerPid: number | undefined): Promise<void> {
    if (!runnerPid) return;
    const procs = await listProcesses();
    const byPid = new Map(procs.map((p) => [p.pid, p]));
    let changed = false;
    for (const r of browserRoots(procs)) {
      if (!descends(r.pid, runnerPid, byPid)) continue;
      if (this.tracked.some((t) => t.pid === r.pid && t.started === r.started)) continue;
      this.tracked.push({ pid: r.pid, started: r.started, runId });
      changed = true;
    }
    if (changed) this.save();
  }

  /**
   * Playwright browsers running now. `active`: the run in progress, if any.
   * Browsers the dashboard server itself opened (sign-off PDF) are left out.
   */
  async list(active?: { runId: string; pid?: number }): Promise<BrowserSession[]> {
    const procs = await listProcesses();
    const byPid = new Map(procs.map((p) => [p.pid, p]));
    // The server's own browser (sign-off PDF) is its direct child; test runs are deeper.
    const all = browserRoots(procs);
    const roots = all.filter((r) => r.ppid !== process.pid);
    // Forget recorded browsers that have closed.
    const before = this.tracked.length;
    // (against every browser: one left out of the list is still remembered)
    this.tracked = this.tracked.filter((t) => all.some((r) => r.pid === t.pid && r.started === t.started));
    if (this.tracked.length !== before) this.save();

    return roots
      .map((r): BrowserSession => {
        const t = this.tracked.find((x) => x.pid === r.pid && x.started === r.started);
        const inActive = !!active?.pid && descends(r.pid, active.pid, byPid);
        const status = inActive ? 'in-run' : t ? (t.runId === active?.runId && r.ppid > 1 ? 'in-run' : 'left-over') : 'other';
        const startedAt = Date.parse(r.started);
        return {
          pid: r.pid,
          started: r.started,
          startedAt: Number.isNaN(startedAt) ? undefined : startedAt,
          kind: r.kind,
          name: r.name,
          headless: r.headless,
          status,
          runId: t?.runId ?? (inActive ? active?.runId : undefined),
        };
      })
      .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  }

  /**
   * Closes the browsers given (matched by pid and start time): left-over and
   * other ones, never one in use by the run in progress. SIGTERM to the
   * browser's process group (its helpers too), SIGKILL after 3 s if it is
   * still there. Returns the pids it closed.
   */
  async close(targets: { pid: number; started: string }[], active?: { runId: string; pid?: number }): Promise<number[]> {
    const sessions = await this.list(active);
    const procs = new Map((await listProcesses()).map((p) => [p.pid, p]));
    const closed: number[] = [];
    for (const want of targets) {
      const s = sessions.find((x) => x.pid === want.pid && x.started === want.started);
      if (!s || s.status === 'in-run') continue;
      const ownGroup = procs.get(s.pid)?.pgid === s.pid;
      const signal = (sig: NodeJS.Signals) => {
        try {
          process.kill(ownGroup ? -s.pid : s.pid, sig);
        } catch {
          // already gone
        }
      };
      signal('SIGTERM');
      setTimeout(() => {
        const p = procs.get(s.pid);
        if (p && alive(s.pid)) void listProcesses().then((now) => now.some((x) => x.pid === s.pid && x.started === p.started) && signal('SIGKILL'));
      }, 3000).unref();
      closed.push(s.pid);
    }
    return closed;
  }
}
