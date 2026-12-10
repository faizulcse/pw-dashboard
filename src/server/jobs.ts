/**
 * Background jobs that run programs (no shell) with a live log, one at a
 * time: project setup (install dependencies / browsers, create a project).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import type { SetupJob } from '../shared/api';

const MAX_LOG = 256 * 1024;

interface Job extends SetupJob {
  child?: ChildProcess;
  cancelled?: boolean;
}

export class JobError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export class Jobs {
  private readonly jobs = new Map<string, Job>();

  busy(): boolean {
    return [...this.jobs.values()].some((j) => j.state === 'running');
  }

  get(id: string): SetupJob | undefined {
    const j = this.jobs.get(id);
    if (!j) return undefined;
    const { child: _c, cancelled: _x, ...out } = j;
    return { ...out, log: out.log.slice(-64 * 1024) };
  }

  cancel(id: string): boolean {
    const j = this.jobs.get(id);
    if (!j || j.state !== 'running') return false;
    j.cancelled = true;
    // The whole process group: npm / npx start children of their own.
    if (j.child?.pid) {
      try {
        process.kill(-j.child.pid, 'SIGTERM');
      } catch {
        j.child.kill('SIGTERM');
      }
    }
    return true;
  }

  start(kind: SetupJob['kind'], dir: string, work: (job: Job) => Promise<void>): SetupJob {
    if (this.busy()) throw new JobError('Another setup step is still running. Wait for it, or cancel it.', 409);
    const job: Job = { id: crypto.randomBytes(6).toString('hex'), kind, dir, state: 'running', log: '', startedAt: Date.now() };
    this.jobs.set(job.id, job);
    for (const id of [...this.jobs.keys()].slice(0, Math.max(0, this.jobs.size - 20))) this.jobs.delete(id);
    work(job)
      .then(() => {
        job.state = job.cancelled ? 'cancelled' : 'done';
      })
      .catch((e: Error) => {
        job.state = job.cancelled ? 'cancelled' : 'failed';
        job.error = job.cancelled ? 'Cancelled.' : e.message;
      })
      .finally(() => {
        job.endedAt = Date.now();
      });
    return this.get(job.id)!;
  }

  /** Runs one program for a job, appending its output; `shown` is the command as the user would type it. */
  run(job: Job, cmd: string, args: string[], opts: { cwd: string; shown: string; env?: NodeJS.ProcessEnv }): Promise<void> {
    return new Promise((resolve, reject) => {
      if (job.cancelled) return reject(new Error('Cancelled.'));
      const append = (t: string) => {
        job.log = (job.log + t.replace(/\r(?!\n)/g, '\n')).slice(-MAX_LOG);
      };
      append(`$ ${opts.shown}\n`);
      const child = spawn(cmd, args, {
        cwd: opts.cwd,
        // No prompts: there is no terminal to answer them.
        env: { ...process.env, CI: '1', npm_config_yes: 'true', FORCE_COLOR: '0', ...opts.env },
        shell: false,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      job.child = child;
      child.stdout.on('data', (b: Buffer) => append(b.toString()));
      child.stderr.on('data', (b: Buffer) => append(b.toString()));
      child.on('error', (e: NodeJS.ErrnoException) =>
        reject(new Error(e.code === 'ENOENT' ? `${cmd} is not installed (or not on the PATH of the pw-dashboard server).` : e.message)),
      );
      child.on('close', (code, signal) => {
        job.child = undefined;
        append('\n');
        if (code === 0) return resolve();
        reject(new Error(job.cancelled ? 'Cancelled.' : `"${opts.shown}" failed (${signal ?? `exit code ${code}`}).`));
      });
    });
  }
}
