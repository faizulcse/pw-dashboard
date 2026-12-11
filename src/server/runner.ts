/**
 * Runs Playwright and manages the run's process.
 *
 * - One run at a time. The runner is spawned without a shell, detached into
 *   its own process group, with stdout / stderr going straight to the run's
 *   log file (not a pipe), so it survives a server restart and the server can
 *   re-attach to it.
 * - Stop works like Ctrl+C in a terminal: SIGINT to the run's process group
 *   (Playwright stops scheduling, runs teardown, reports running tests as
 *   interrupted). If the group is still alive after the grace period, SIGKILL
 *   to that group only. Other browsers on the machine are never touched.
 * - When the runner ends without a run.end event (killed, crashed), the
 *   server appends a synthetic run.end so every reader settles the run the
 *   same way. Results collected before that are kept.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { RunMeta, RunOutcome, RunnerPhase, ServerStatus } from '../shared/api';
import { ENV, EVENT_SCHEMA_VERSION, type MonitorEvent, type RunEndEvent } from '../shared/events';
import { applyEvent, type RunState } from '../shared/run-state';
import { BrowserTracker } from './browsers';
import type { Project } from './project';
import { RunStore } from './store';
import { FileTail, NdjsonParser, readEvents } from './tail';
import type { ValidatedRun } from './validate';
import { removeWrapper, writeWrapper } from './wrapper';

export class ConflictError extends Error {}

interface Active {
  meta: RunMeta;
  child?: ChildProcess;
  events: MonitorEvent[];
  state: RunState | null;
  tail: FileTail;
  logTail: FileTail;
  killTimer?: ReturnType<typeof setTimeout>;
  pidPoll?: ReturnType<typeof setInterval>;
  /** Records the browsers the run opens (to tell left-over ones later). */
  browserPoll?: ReturnType<typeof setInterval>;
  graceSeconds: number;
  finalizing?: boolean;
}

function newRunId(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `run-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${crypto.randomBytes(2).toString('hex')}`;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function killGroup(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
}

export interface RunManagerEvents {
  status: [ServerStatus];
  event: [string, MonitorEvent];
  log: [string, string];
}

export class RunManager extends EventEmitter<RunManagerEvents> {
  private active: Active | null = null;
  private phase: RunnerPhase = 'idle';
  /** The run that ended last, shown while idle. */
  private last?: RunMeta;
  discoveryInfo?: ServerStatus['discovery'];

  constructor(
    readonly project: Project,
    readonly store: RunStore,
    private readonly reporterPath: string,
  ) {
    super();
    this.browsers = new BrowserTracker(project.dataDir);
  }

  /** Playwright browsers opened by this project's runs. */
  readonly browsers: BrowserTracker;

  /** The run in progress (for telling its browsers from left-over ones). */
  activeRun(): { runId: string; pid?: number } | undefined {
    return this.active ? { runId: this.active.meta.runId, pid: this.active.meta.pid } : undefined;
  }

  status(): ServerStatus {
    const { cli: _cli, dataDir: _dataDir, ...info } = this.project;
    return { project: info, phase: this.phase, current: this.active?.meta ?? this.last, discovery: this.discoveryInfo };
  }

  /** Events of the active run so far (for a client that connects mid-run). */
  currentEvents(): { runId: string; events: MonitorEvent[] } | null {
    return this.active ? { runId: this.active.meta.runId, events: this.active.events } : null;
  }

  isActive(runId: string): boolean {
    return this.active?.meta.runId === runId;
  }

  private setPhase(phase: RunnerPhase): void {
    this.phase = phase;
    this.emit('status', this.status());
  }

  start(run: ValidatedRun): RunMeta {
    if (this.phase !== 'idle' || this.active) throw new ConflictError('a run is already in progress');
    this.setPhase('starting');
    const runId = newRunId();
    try {
      this.store.create(runId);
      const wrapper = writeWrapper(this.project, this.store.outputDir(runId), this.store.reportDir(runId), this.reporterPath);
      const args = [this.project.cli, 'test', '-c', wrapper, ...run.args];
      const logFd = fs.openSync(this.store.logFile(runId), 'a');
      const meta: RunMeta = {
        runId,
        request: run.request,
        args: ['playwright', ...args.slice(1)].map((a) => (a === wrapper ? '.pw-dashboard.config.ts' : a)),
        startedAt: Date.now(),
        outcome: 'running',
      };
      let child: ChildProcess;
      try {
        child = spawn(process.execPath, args, {
          cwd: this.project.dir,
          shell: false,
          detached: true,
          stdio: ['ignore', logFd, logFd],
          env: {
            ...process.env,
            ...run.env,
            [ENV.eventsFile]: this.store.eventsFile(runId),
            [ENV.runId]: runId,
            [ENV.configFile]: this.project.configFile,
            FORCE_COLOR: '0',
          },
        });
      } finally {
        fs.closeSync(logFd);
      }
      meta.pid = child.pid;
      this.store.write(meta);
      const active = this.attach(meta, run.graceSeconds);
      active.child = child;
      child.on('exit', (code, signal) => void this.finalize(active, code, signal));
      child.on('error', (e) => {
        active.meta.message = e.message;
        void this.finalize(active, null, null);
      });
      this.setPhase('running');
      return meta;
    } catch (e) {
      removeWrapper(this.project);
      this.active = null;
      this.setPhase('idle');
      throw e;
    }
  }

  /**
   * A run started from the Terminal page: the dashboard writes its config and follows it; the terminal
   * runs Playwright itself (process `pid`, which lives as long as the run) with the returned env.
   */
  adopt(args: string[], pid: number, env: Record<string, string>): { meta: RunMeta; wrapper: string; env: Record<string, string> } {
    if (this.phase !== 'idle' || this.active) throw new ConflictError('a run is already in progress');
    this.setPhase('starting');
    const runId = newRunId();
    try {
      this.store.create(runId);
      const wrapper = writeWrapper(this.project, this.store.outputDir(runId), this.store.reportDir(runId), this.reporterPath);
      const meta: RunMeta = {
        runId,
        request: { terminal: args, ...(env[ENV.liveView] === '1' ? { options: { liveView: true } } : {}) },
        args: ['playwright', 'test', '-c', '.pw-dashboard.config.ts', ...args],
        pid,
        startedAt: Date.now(),
        outcome: 'running',
      };
      this.store.write(meta);
      const active = this.attach(meta, 10);
      // No child handle: watch the pid, as after a restart.
      active.pidPoll = setInterval(() => {
        if (!alive(pid)) void this.finalize(active, null, null);
      }, 1000);
      this.setPhase('running');
      return {
        meta,
        wrapper,
        env: { ...env, [ENV.eventsFile]: this.store.eventsFile(runId), [ENV.runId]: runId, [ENV.configFile]: this.project.configFile },
      };
    } catch (e) {
      removeWrapper(this.project);
      this.active = null;
      this.setPhase('idle');
      throw e;
    }
  }

  stop(graceSeconds?: number): RunMeta {
    const a = this.active;
    if (!a || (this.phase !== 'running' && this.phase !== 'stopping' && this.phase !== 'starting')) {
      throw new ConflictError('no run is in progress');
    }
    if (this.phase === 'stopping') return a.meta; // already stopping: idempotent
    const grace = graceSeconds ?? a.graceSeconds;
    a.meta.stopRequestedAt = Date.now();
    this.store.write(a.meta);
    this.setPhase('stopping');
    // Last look at the run's browsers before its workers go: one that
    // survives the stop is then known as left over.
    const pid = a.meta.pid;
    void this.browsers.track(a.meta.runId, pid).finally(() => pid && killGroup(pid, 'SIGINT'));
    a.killTimer = setTimeout(() => {
      if (a.meta.pid && alive(a.meta.pid)) {
        a.meta.killedAt = Date.now();
        this.store.write(a.meta);
        killGroup(a.meta.pid, 'SIGKILL');
        this.emit('status', this.status());
      }
    }, grace * 1000);
    return a.meta;
  }

  /** On server start: re-attach to a run that is still going, settle the others. */
  recover(): void {
    const newest = this.store.list()[0];
    if (newest) this.last = this.store.read(newest.runId) ?? undefined;
    for (const item of this.store.list()) {
      if (item.outcome !== 'running') continue;
      const meta = this.store.read(item.runId);
      if (!meta) continue;
      const pidAlive = !!meta.pid && alive(meta.pid);
      if (pidAlive && !this.active) {
        const active = this.attach(meta, meta.request.stopGraceSeconds ?? 10);
        // No child handle after a restart: watch the pid instead.
        active.pidPoll = setInterval(() => {
          if (!meta.pid || !alive(meta.pid)) void this.finalize(active, null, null);
        }, 1000);
        if (meta.stopRequestedAt) {
          // A stop was in progress when the server went down: keep its deadline.
          const left = Math.max(0, meta.stopRequestedAt + active.graceSeconds * 1000 - Date.now());
          active.killTimer = setTimeout(() => {
            if (meta.pid && alive(meta.pid)) {
              meta.killedAt = Date.now();
              this.store.write(meta);
              killGroup(meta.pid, 'SIGKILL');
            }
          }, left);
        }
        this.setPhase(meta.stopRequestedAt ? 'stopping' : 'running');
      } else {
        const events = readEvents(this.store.eventsFile(meta.runId));
        this.settle(meta, events, null, null);
        if (this.last?.runId === meta.runId) this.last = meta;
      }
    }
  }

  private attach(meta: RunMeta, graceSeconds: number): Active {
    const runId = meta.runId;
    const active: Active = {
      meta,
      events: [],
      state: null,
      graceSeconds,
      tail: undefined as unknown as FileTail,
      logTail: undefined as unknown as FileTail,
    };
    const parser = new NdjsonParser((e) => {
      if (e.runId !== runId) return;
      active.events.push(e);
      active.state = applyEvent(active.state, e);
      this.emit('event', runId, e);
    });
    active.tail = new FileTail(this.store.eventsFile(runId), (t) => parser.push(t));
    active.logTail = new FileTail(this.store.logFile(runId), (t) => this.emit('log', runId, t), 400);
    active.tail.start();
    let logStart = 0;
    try {
      logStart = Math.max(0, fs.statSync(this.store.logFile(runId)).size - 64 * 1024);
    } catch {
      // no log yet
    }
    active.logTail.start(logStart);
    const track = () => void this.browsers.track(runId, meta.pid);
    track();
    active.browserPoll = setInterval(track, 1500);
    this.active = active;
    return active;
  }

  private async finalize(active: Active, code: number | null, signal: NodeJS.Signals | null): Promise<void> {
    if (active.finalizing) return;
    active.finalizing = true;
    if (active.killTimer) clearTimeout(active.killTimer);
    if (active.pidPoll) clearInterval(active.pidPoll);
    if (active.browserPoll) clearInterval(active.browserPoll);
    // Let the last writes land, then read everything that is left.
    await new Promise((r) => setTimeout(r, 200));
    active.tail.stop();
    active.logTail.stop();

    const synthetic = this.settle(active.meta, active.events, code, signal);
    if (synthetic) {
      active.events.push(synthetic);
      this.emit('event', active.meta.runId, synthetic);
    }
    removeWrapper(this.project);
    this.active = null;
    this.last = active.meta;
    this.setPhase('idle');
  }

  /**
   * Decides the outcome, appends a synthetic run.end when the reporter could
   * not write one, and saves the meta. Returns the synthetic event, if any.
   */
  private settle(meta: RunMeta, events: MonitorEvent[], code: number | null, signal: NodeJS.Signals | null): RunEndEvent | null {
    const begin = events.find((e) => e.type === 'run.begin');
    const end = events.find((e) => e.type === 'run.end') as RunEndEvent | undefined;
    let outcome: RunOutcome;
    if (!begin) {
      outcome = 'error';
      const log = this.store.logTail(meta.runId, 4000).trim().split('\n').slice(-12).join('\n');
      meta.message = meta.message ?? (log || `the runner exited with code ${code ?? 'unknown'} before any test started`);
    } else if (meta.killedAt) outcome = 'killed';
    else if (meta.stopRequestedAt) outcome = 'stopped';
    else if (end) outcome = end.status;
    else outcome = 'crashed';

    let synthetic: RunEndEvent | null = null;
    if (begin && !end) {
      const file = this.store.eventsFile(meta.runId);
      dropPartialLine(file);
      const last = events.at(-1)!;
      const startTime = begin.type === 'run.begin' ? begin.startTime : meta.startedAt;
      synthetic = {
        v: EVENT_SCHEMA_VERSION,
        seq: last.seq + 1,
        ts: Date.now(),
        runId: meta.runId,
        type: 'run.end',
        status: 'interrupted',
        startTime,
        duration: Date.now() - startTime,
        synthetic: true,
        reason: outcome === 'killed' ? 'killed' : 'crashed',
      };
      fs.appendFileSync(file, `${JSON.stringify(synthetic)}\n`);
      if (outcome === 'crashed') meta.message = meta.message ?? 'the runner ended without reporting a result';
    }

    meta.outcome = outcome;
    meta.endedAt = meta.endedAt ?? Date.now();
    meta.exitCode = code;
    meta.signal = signal;
    meta.hasReport = fs.existsSync(`${this.store.reportDir(meta.runId)}/index.html`);
    this.store.write(meta);
    return synthetic;
  }
}

/** A SIGKILL can cut the last line; drop it so the file stays valid NDJSON. */
function dropPartialLine(file: string): void {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  if (text === '' || text.endsWith('\n')) return;
  fs.writeFileSync(file, text.slice(0, text.lastIndexOf('\n') + 1));
}
