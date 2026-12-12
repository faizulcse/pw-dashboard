/**
 * HTTP API and the live event stream.
 *
 *   GET  /api/status                     project, runner phase, current run
 *   GET  /api/discovery                  config, projects, files, tags, tests
 *   POST /api/discovery/refresh
 *   GET  /api/runs                       stored runs, newest first
 *   POST /api/runs                       start a run (RunRequest) → 202 | 400 | 409
 *   POST /api/runs/current/stop          stop the run → 202 | 409
 *   GET  /api/runs/:id                   RunMeta
 *   GET  /api/runs/:id/events            NDJSON
 *   GET  /api/runs/:id/log               runner output (last 64 KB)
 *   GET  /api/runs/:id/report/*          the run's Playwright HTML report
 *   GET  /api/artifact?run=&path=        a file from the run's own folder only
 *   GET  /api/stream                     server-sent events: status, run events, log
 *
 * Only loopback Host headers are accepted (DNS rebinding), and requests that
 * change something must be same-origin JSON (no cross-site form posts).
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { AboutInfo, ServerStatus, StreamMessage } from '../shared/api';
import { ENV, type MonitorEvent } from '../shared/events';
import { markIncomplete, reduceEvents } from '../shared/run-state';
import { SignoffError, evaluate, validateProfile, validateSignoff, type SignoffSummary } from '../shared/signoff';
import { OptionError, validateRunSettings } from '../shared/run-settings';
import { activateRunConfig, deleteRunConfig, listRunConfigs, readRunSettings, renameRunConfig, writeRunConfig } from './run-settings';
import { ProjectError } from './project';
import { ConflictError } from './runner';
import { RUN_ID, isInside } from './store';
import { readEvents } from './tail';
import { currentEnvironment } from './environment';
import { RequestError, validateRunRequest } from './validate';
import { OTP_ENV, OtpSettingsError, validateOtpSettings } from '../shared/otp';
import { phoneStatus, smsMark, waitForSms } from '../otp';
import { readOtpSettings, writeOtpSettings } from './otp';
import { FileError, ProjectFiles } from './files';
import type { LiveView } from './live-view';
import { repoRoot, type Terminal } from './terminal';
import { PdfError, readProfile, readRecord, renderPdf, writeProfile, writeRecord } from './signoff';
import { runCommand } from './command';
import { EnvFileError, EnvFiles } from './envfile';
import { JobError } from './jobs';
import { Remote, RemoteError } from './remote';
import { Setup } from './setup';
import { listFolder, type Workspace } from './workspace';

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webm': 'video/webm',
  '.zip': 'application/zip',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

export interface AppOptions {
  workspace: Workspace;
  webDir: string;
  port: number;
  /** Where the dashboard keeps its data (runs, history, settings). */
  dataRoot: string;
  /** The command that starts this server again. */
  startCommand: () => string;
  /** Stops the server (not a run in progress). */
  shutdown: () => void;
  /** Starts a new server process in place of this one. */
  restart: () => void;
  /** The Terminal page's sandboxed shell. */
  terminal: Terminal;
  liveView: LiveView;
}

function failingTestIds(events: MonitorEvent[]): string[] {
  const state = reduceEvents(events);
  if (!state) return [];
  return state.order.filter((id) => ['failed', 'timedOut', 'interrupted'].includes(state.tests[id].status));
}

export function createApp(opts: AppOptions): express.Express {
  const ws = opts.workspace;
  // The project can change at any time: always go through the workspace.
  const app = express();
  app.disable('x-powered-by');

  const hosts = new Set([`127.0.0.1:${opts.port}`, `localhost:${opts.port}`, `[::1]:${opts.port}`]);
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!hosts.has(req.headers.host ?? '')) return void res.status(403).send('pw-dashboard only answers on 127.0.0.1');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin && !hosts.has(origin.replace(/^https?:\/\//, ''))) return void res.status(403).json({ error: 'cross-origin request' });
      if (!req.is('application/json')) return void res.status(415).json({ error: 'send application/json' });
    }
    next();
  });
  // Explorer Project saves carry a whole file (up to 2 MB of text).
  const bigJson = express.json({ limit: '3mb' });
  const json = express.json({ limit: '256kb' });
  app.use((req, res, next) => (req.path === '/api/files/save' ? bigJson : json)(req, res, next));

  // Before a project is chosen only these work; the dashboard shows the project picker.
  const withoutProject = new Set([
    '/api/status',
    '/api/projects/recent',
    '/api/folders',
    '/api/project',
    '/api/server/stop',
    '/api/server/restart',
    '/api/terminal/busy',
    '/api/server',
  ]);
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const p = req.baseUrl + req.path;
    if (ws.ready || withoutProject.has(p) || p.startsWith('/api/remote/') || p.startsWith('/api/setup/')) return next();
    res.status(409).json({ error: 'choose a project first', noProject: true });
  });

  const runParam = (req: Request, res: Response): string | null => {
    const id = String(req.params.id ?? req.query.run ?? '');
    if (!RUN_ID.test(id) || !ws.manager.store.exists(id)) {
      res.status(404).json({ error: 'run not found' });
      return null;
    }
    return id;
  };

  app.get('/api/status', (_req, res) => void res.json(ws.ready ? ws.manager.status() : { noProject: true, phase: 'idle' }));

  // Stopping or restarting the server ends the Terminal page's shell: refuse while a command runs in it,
  // unless the request says { force: true } (the dashboard asks first).
  const terminalBusy = async (req: Request, res: Response): Promise<boolean> => {
    if ((req.body as { force?: unknown } | undefined)?.force === true) return false;
    const busy = await opts.terminal.busy();
    if (!busy) return false;
    res.status(409).json({ error: `a command is running in the Terminal: ${busy.command}`, terminalBusy: busy });
    return true;
  };
  app.get('/api/terminal/busy', async (_req, res) => void res.json({ busy: await opts.terminal.busy() }));

  // Stops the dashboard server. A test run in progress keeps going and is
  // re-attached on the next start.
  app.post('/api/server/stop', async (req, res) => {
    if (await terminalBusy(req, res)) return;
    const running = ws.ready && ws.manager.status().phase !== 'idle';
    res.json({ startCommand: opts.startCommand(), runKeepsGoing: running });
    res.on('finish', () => setTimeout(opts.shutdown, 100));
  });

  // ---------- the project's .env files ----------
  const envFiles = new EnvFiles(
    () => ws.project.dir,
    () => ws.project.dataDir,
    () => repoRoot(ws.project.dir) ?? ws.project.dir,
  );
  const envRoute =
    (fn: (req: Request) => unknown) =>
    async (req: Request, res: Response): Promise<void> => {
      try {
        res.json(await fn(req));
      } catch (e) {
        if (e instanceof EnvFileError) return void res.status(e.status).json({ error: e.message });
        res.status(500).json({ error: (e as Error).message });
      }
    };
  app.get(
    '/api/env',
    envRoute((req) => envFiles.view(req.query.file)),
  );
  app.get(
    '/api/env/value',
    envRoute((req) => envFiles.value(req.query.file, req.query.key)),
  );
  app.post(
    '/api/env/set',
    envRoute(async (req) => {
      envFiles.set((req.body ?? {}) as Record<string, unknown>);
      return envFiles.view((req.body as { file?: unknown })?.file);
    }),
  );
  app.get(
    '/api/env/run-list',
    envRoute(() => envFiles.runList()),
  );
  app.get(
    '/api/env/files',
    envRoute(() => envFiles.fileNames()),
  );
  app.post(
    '/api/env/run',
    envRoute(async (req) => {
      envFiles.setRun((req.body ?? {}) as Record<string, unknown>);
      return envFiles.view((req.body as { file?: unknown })?.file);
    }),
  );
  app.get(
    '/api/env/folders',
    envRoute(() => envFiles.folders()),
  );
  app.post(
    '/api/env/folder',
    envRoute((req) => {
      envFiles.setFolder((req.body ?? {}) as Record<string, unknown>);
      return envFiles.view('.env');
    }),
  );
  app.post(
    '/api/env/file-create',
    envRoute((req) => {
      envFiles.createFile((req.body ?? {}) as Record<string, unknown>);
      return envFiles.view((req.body as { file?: unknown })?.file);
    }),
  );
  app.post(
    '/api/env/file-delete',
    envRoute((req) => {
      envFiles.deleteFile((req.body ?? {}) as Record<string, unknown>);
      return envFiles.view('.env');
    }),
  );
  app.post(
    '/api/env/delete',
    envRoute(async (req) => {
      envFiles.delete((req.body ?? {}) as Record<string, unknown>);
      return envFiles.view((req.body as { file?: unknown })?.file);
    }),
  );

  // ---------- project setup: dependencies, browsers, new projects ----------
  const setup = new Setup(ws.dataRoot, ws.reporterPath, () =>
    ws.ready ? { dir: ws.project.dir, browsers: ws.discovery?.projects.map((p) => p.browser) } : undefined,
  );
  const setupRoute =
    (fn: (req: Request) => unknown) =>
    async (req: Request, res: Response): Promise<void> => {
      try {
        res.json(await fn(req));
      } catch (e) {
        if (e instanceof JobError) return void res.status(e.status).json({ error: e.message });
        console.error(`[pw-dashboard] ${(e as Error).stack}`);
        res.status(500).json({ error: (e as Error).message });
      }
    };
  app.get('/api/setup/status', setupRoute((req) => setup.status(req.query.dir)));
  app.post('/api/setup/command', setupRoute((req) => setup.command(req.body)));
  app.post('/api/setup/run', setupRoute((req) => setup.run(req.body)));
  app.get(
    '/api/setup/jobs/:id',
    setupRoute((req) => {
      const job = setup.jobs.get(String(req.params.id));
      if (!job) throw new JobError('That setup step is no longer known (the server restarted?).', 404);
      return job;
    }),
  );
  app.post('/api/setup/jobs/:id/cancel', setupRoute((req) => ({ cancelled: setup.jobs.cancel(String(req.params.id)) })));

  // ---------- projects from GitHub ----------
  const remote = new Remote(ws.dataRoot, ws.reporterPath);
  const remoteRoute =
    (fn: (req: Request) => unknown) =>
    async (req: Request, res: Response): Promise<void> => {
      try {
        res.json(await fn(req));
      } catch (e) {
        if (e instanceof RemoteError) return void res.status(e.status).json({ error: e.message });
        console.error(`[pw-dashboard] ${(e as Error).stack}`);
        res.status(500).json({ error: (e as Error).message });
      }
    };
  app.get(
    '/api/remote/auth',
    remoteRoute(() => remote.auth()),
  );
  app.post(
    '/api/remote/auth/token',
    remoteRoute((req) => remote.connectToken((req.body as { token?: unknown })?.token)),
  );
  app.post(
    '/api/remote/auth/gh',
    remoteRoute(() => remote.connectGh()),
  );
  app.post(
    '/api/remote/auth/disconnect',
    remoteRoute(() => remote.disconnect()),
  );
  app.post(
    '/api/remote/clone-root',
    remoteRoute((req) => remote.setCloneRoot((req.body as { dir?: unknown })?.dir)),
  );
  app.post(
    '/api/remote/inspect',
    remoteRoute((req) => remote.inspect((req.body as { url?: unknown })?.url)),
  );
  app.post(
    '/api/remote/clone',
    remoteRoute((req) => remote.clone((req.body ?? {}) as Record<string, unknown>)),
  );
  app.post(
    '/api/remote/install',
    remoteRoute((req) => remote.install((req.body ?? {}) as Record<string, unknown>)),
  );
  app.get(
    '/api/remote/clones',
    remoteRoute(() => remote.clones()),
  );
  app.get(
    '/api/remote/jobs/:id',
    remoteRoute((req) => {
      const j = remote.job(String(req.params.id));
      if (!j) throw new RemoteError('job not found', 404);
      return j;
    }),
  );
  app.post(
    '/api/remote/jobs/:id/cancel',
    remoteRoute((req) => ({ cancelled: remote.cancel(String(req.params.id)) })),
  );

  // Restarts the server in place (same port, current project). A run in
  // progress keeps going and the new server re-attaches to it.
  app.post('/api/server/restart', async (req, res) => {
    if (await terminalBusy(req, res)) return;
    res.json({ pid: process.pid, startCommand: opts.startCommand() });
    res.on('finish', () => setTimeout(opts.restart, 100));
  });

  // The dashboard's version and where it runs (About page). The package.json is the install's own:
  // webDir is <install>/dist/web. Read once; it does not change while the server runs.
  const installDir = path.resolve(opts.webDir, '..', '..');
  const pkg = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8')) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  })();
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  app.get('/api/about', (_req, res) => {
    const about: AboutInfo = {
      name: text(pkg.name) ?? 'pw-dashboard',
      version: text(pkg.version) ?? 'unknown',
      description: text(pkg.description),
      license: text(pkg.license),
      author: text(pkg.author),
      homepage: text(pkg.homepage),
      issues: text((pkg.bugs as { url?: unknown } | undefined)?.url),
      server: {
        pid: process.pid,
        startedAt: Math.round(Date.now() - process.uptime() * 1000),
        url: `http://127.0.0.1:${opts.port}`,
        dataDir: opts.dataRoot,
        installDir,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      ...(ws.ready && { project: ws.manager.status().project }),
    };
    res.json(about);
  });

  /** Which server process answers (the page waits for a new one after a restart). */
  app.get('/api/server', (_req, res) => void res.json({ pid: process.pid, startedAt: Math.round(Date.now() - process.uptime() * 1000) }));

  // Playwright browsers on this machine; any but those the run in progress uses can be closed.
  app.get('/api/browsers', async (_req, res) => {
    res.json(await ws.manager.browsers.list(ws.manager.activeRun()));
  });

  app.post('/api/browsers/close', async (req, res) => {
    const list = (req.body as { browsers?: unknown })?.browsers;
    const valid =
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= 50 &&
      list.every(
        (b: { pid?: unknown; started?: unknown }) =>
          Number.isInteger(b?.pid) && (b.pid as number) > 1 && typeof b.started === 'string' && b.started.length <= 40,
      );
    if (!valid) return void res.status(400).json({ error: 'browsers must be a list of { pid, started }' });
    const closed = await ws.manager.browsers.close(list as { pid: number; started: string }[], ws.manager.activeRun());
    if (!closed.length) return void res.status(409).json({ error: 'nothing to close: the browser has gone, or the run in progress uses it' });
    res.json({ closed });
  });

  app.get('/api/discovery', (_req, res) => {
    const d = ws.discovery;
    if (!d) return void res.status(503).json({ error: 'discovery is still running' });
    res.json(d);
  });

  app.post('/api/discovery/refresh', async (_req, res) => {
    try {
      res.json(await ws.refresh());
    } catch (e) {
      res.status(500).json({ error: (e as Error).message });
    }
  });

  app.get('/api/projects/recent', (_req, res) => void res.json({ current: ws.ready ? ws.project.dir : undefined, projects: ws.recent() }));

  app.get('/api/folders', (req, res) => {
    try {
      res.json(listFolder(typeof req.query.path === 'string' && req.query.path ? req.query.path : undefined));
    } catch (e) {
      res.status(e instanceof ProjectError ? 400 : 500).json({ error: (e as Error).message });
    }
  });

  app.post('/api/project', (req, res) => {
    const body = req.body as { dir?: unknown; config?: unknown };
    if (typeof body?.dir !== 'string' || !body.dir.trim() || body.dir.length > 1000) {
      return void res.status(400).json({ error: 'dir must be a folder path' });
    }
    if (body.config !== undefined && (typeof body.config !== 'string' || body.config.includes('/') || body.config.includes('\\'))) {
      return void res.status(400).json({ error: 'config must be a file name in that folder' });
    }
    try {
      ws.open(body.dir.trim(), body.config as string | undefined);
      res.json(ws.manager.status());
    } catch (e) {
      if (e instanceof ConflictError) return void res.status(409).json({ error: e.message });
      if (e instanceof ProjectError) return void res.status(400).json({ error: e.message });
      const err = e as NodeJS.ErrnoException;
      res.status(err.code === 'ENOENT' || err.code === 'EACCES' ? 400 : 500).json({ error: err.message });
    }
  });

  app.get('/api/environment', (_req, res) => void res.json(currentEnvironment(ws.manager.project.dir, ws.discovery)));

  app.get('/api/runs', (_req, res) => void res.json({ project: ws.project.dir, runs: ws.manager.store.list() }));

  /** Validates a Run dialog request; .env choices are resolved here, so values never pass through the page. */
  const prepareRun = (raw: unknown, discovery: NonNullable<typeof ws.discovery>) => {
    const { fileEnv, envFile, runConfig, ...body } = (raw ?? {}) as Record<string, unknown>;
    // The run config whose defaults apply: the one asked for, or the active one.
    if (runConfig !== undefined && typeof runConfig !== 'string') throw new RequestError('runConfig must be a run config name');
    const configName = runConfig || listRunConfigs(ws.project).active;
    const defaults = readRunSettings(ws.project, configName);
    if (!defaults) throw new RequestError(`no run config named ${configName}`);
    let picked: ReturnType<EnvFiles['resolve']>;
    let whole: ReturnType<EnvFiles['wholeFile']>;
    try {
      whole = envFiles.wholeFile(envFile);
      // With a .env file chosen, only its own variables can be ticked: another file's value would win over it.
      const own = whole && Array.isArray(fileEnv) ? fileEnv.filter((c: { file?: unknown }) => c?.file === whole!.name) : fileEnv;
      picked = envFiles.resolve(own);
    } catch (e) {
      if (e instanceof EnvFileError) throw new RequestError(e.message);
      throw e;
    }
    // Run settings defaults apply to every run from the dashboard; the request's options win over them.
    const run = validateRunRequest(
      body,
      discovery,
      (runId) => (ws.manager.store.exists(runId) ? failingTestIds(readEvents(ws.manager.store.eventsFile(runId))) : null),
      defaults.values,
    );
    run.request = { ...run.request, runConfig: configName };
    // Lowest first: the chosen .env file, then the ticked .env variables, then the dialog's own rows and ENVIRONMENT.
    run.env = { ...whole?.env, ...picked.env, ...run.env };
    // The Phone OTP settings, for pw-dashboard/otp in the tests.
    const otp = readOtpSettings(ws.project);
    if (Object.keys(otp).length) run.env[OTP_ENV] = JSON.stringify(otp);
    if (picked.choices.length) run.request = { ...run.request, fileEnv: picked.choices };
    if (whole) run.request = { ...run.request, envFile: whole.name };
    return { run, picked: { ...picked, file: whole } };
  };

  // The equivalent terminal command, for the Run dialog. Secret values are masked unless reveal is true (Copy).
  app.post('/api/runs/command', (req, res) => {
    const discovery = ws.discovery;
    if (!discovery || discovery.error) {
      return void res.status(503).json({ error: discovery?.error ?? 'discovery has not finished yet' });
    }
    try {
      const { reveal, request } = (req.body ?? {}) as { reveal?: unknown; request?: unknown };
      const { run, picked } = prepareRun(request, discovery);
      res.json(runCommand(run, picked, ws.project, reveal === true));
    } catch (e) {
      if (e instanceof RequestError) return void res.status(400).json({ error: e.message });
      res.status(500).json({ error: (e as Error).message });
    }
  });

  app.post('/api/runs', (req, res) => {
    const discovery = ws.discovery;
    if (!discovery || discovery.error) {
      return void res.status(503).json({ error: discovery?.error ?? 'discovery has not finished yet' });
    }
    try {
      const { run } = prepareRun(req.body, discovery);
      const meta = ws.manager.start(run);
      res.status(202).json(meta);
    } catch (e) {
      if (e instanceof RequestError) return void res.status(400).json({ error: e.message });
      if (e instanceof ConflictError) return void res.status(409).json({ error: e.message });
      res.status(500).json({ error: (e as Error).message });
    }
  });

  app.post('/api/runs/current/stop', (req, res) => {
    const grace = (req.body as { graceSeconds?: unknown } | undefined)?.graceSeconds;
    if (grace !== undefined && (typeof grace !== 'number' || !Number.isInteger(grace) || grace < 1 || grace > 120)) {
      return void res.status(400).json({ error: 'graceSeconds must be a whole number from 1 to 120' });
    }
    try {
      res.status(202).json(ws.manager.stop(grace as number | undefined));
    } catch (e) {
      if (e instanceof ConflictError) return void res.status(409).json({ error: e.message });
      res.status(500).json({ error: (e as Error).message });
    }
  });

  app.get('/api/runs/:id', (req, res) => {
    const id = runParam(req, res);
    if (id) res.json(ws.manager.store.read(id));
  });

  app.get('/api/runs/:id/events', (req, res) => {
    const id = runParam(req, res);
    if (!id) return;
    res.type('application/x-ndjson').set('Cache-Control', 'no-store');
    const file = ws.manager.store.eventsFile(id);
    if (!fs.existsSync(file)) return void res.send('');
    fs.createReadStream(file).pipe(res);
  });

  /* ---------- run settings: defaults for dashboard runs, and what the Run dialog shows ---------- */

  const configRoute = (handler: (req: express.Request) => void) => (req: express.Request, res: express.Response) => {
    try {
      handler(req);
      res.json(listRunConfigs(ws.project));
    } catch (e) {
      res.status(e instanceof OptionError ? 400 : 500).json({ error: (e as Error).message });
    }
  };
  const paramName = (req: express.Request) => String(req.params.name);

  app.get('/api/run-configs', configRoute(() => undefined));
  app.put(
    '/api/run-configs/:name',
    configRoute((req) => writeRunConfig(ws.project, paramName(req), validateRunSettings(req.body))),
  );
  app.delete(
    '/api/run-configs/:name',
    configRoute((req) => deleteRunConfig(ws.project, paramName(req))),
  );
  app.post(
    '/api/run-configs/:name/rename',
    configRoute((req) => renameRunConfig(ws.project, paramName(req), String((req.body as { to?: unknown } | undefined)?.to ?? ''))),
  );
  app.post(
    '/api/run-configs/:name/activate',
    configRoute((req) => activateRunConfig(ws.project, paramName(req))),
  );

  /* ---------- phone OTP: an Android phone on USB, read through adb ---------- */

  app.get('/api/otp-settings', (_req, res) => void res.json(readOtpSettings(ws.project)));
  app.put('/api/otp-settings', (req, res) => {
    try {
      const settings = validateOtpSettings(req.body);
      writeOtpSettings(ws.project, settings);
      res.json(settings);
    } catch (e) {
      res.status(e instanceof OtpSettingsError ? 400 : 500).json({ error: (e as Error).message });
    }
  });
  app.get('/api/phone', async (_req, res) => {
    res.json(await phoneStatus(readOtpSettings(ws.project).adbPath));
  });
  // Waits for the next OTP with the given settings (the page's form, saved or not). Ends when the page goes away.
  app.post('/api/phone/wait-otp', async (req, res) => {
    let settings;
    try {
      settings = validateOtpSettings(req.body ?? {});
    } catch (e) {
      return void res.status(400).json({ error: (e as Error).message });
    }
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    try {
      const mark = await smsMark(settings);
      const { code, sms } = await waitForSms(mark, settings, stop.signal);
      res.json({ code, sender: sms.sender, receivedAt: sms.date });
    } catch (e) {
      if (!stop.signal.aborted) res.status(409).json({ error: (e as Error).message });
    }
  });

  /* ---------- terminal: a sandboxed shell in the project (the WebSocket is in index.ts) ---------- */

  app.get('/api/terminal', (_req, res) => void res.json(opts.terminal.info()));
  // ---------- Explorer Project: the project folder's files ----------
  const files = new ProjectFiles(() => ws.project.dir);
  const fileRoute =
    (fn: (req: Request) => unknown) =>
    (req: Request, res: Response): void => {
      if (!ws.ready) return void res.status(409).json({ error: 'no project is open in the dashboard' });
      try {
        res.json(fn(req));
      } catch (e) {
        if (e instanceof FileError) return void res.status(e.status).json({ error: e.message });
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') return void res.status(404).json({ error: 'not found' });
        if (code === 'EACCES' || code === 'EPERM') return void res.status(403).json({ error: 'permission denied' });
        res.status(500).json({ error: (e as Error).message });
      }
    };
  app.get('/api/files', fileRoute((req) => ({ root: ws.project.dir, entries: files.list(String(req.query.path ?? '')) })));
  app.get('/api/files/read', fileRoute((req) => files.read(String(req.query.path ?? ''))));
  app.post(
    '/api/files/save',
    fileRoute((req) => {
      const b = (req.body ?? {}) as { path?: unknown; content?: unknown; baseMtimeMs?: unknown; overwrite?: unknown };
      if (typeof b.path !== 'string' || typeof b.content !== 'string') throw new FileError(400, 'path and content are required');
      const base = typeof b.baseMtimeMs === 'number' ? b.baseMtimeMs : undefined;
      return files.write(b.path, b.content, base, b.overwrite === true);
    }),
  );

  // The token for Live view's WebSocket (other sites cannot read it: no CORS headers).
  app.get('/api/live-view', (_req, res) => void res.json({ token: opts.liveView.token }));
  // `npx playwright test` typed in the Terminal page: the dashboard follows the run (see terminal-run).
  app.post('/api/terminal/runs', (req, res) => {
    const body = (req.body ?? {}) as { token?: unknown; args?: unknown; cwd?: unknown; pid?: unknown };
    if (!opts.terminal.checkToken(body.token)) return void res.status(403).json({ error: 'only the Terminal page can start these' });
    if (!ws.ready) return void res.status(409).json({ error: 'no project is open in the dashboard' });
    const args = body.args;
    if (!Array.isArray(args) || args.length > 200 || args.some((a) => typeof a !== 'string' || a.length > 2000 || a.includes('\0'))) {
      return void res.status(400).json({ error: 'args must be a list of strings' });
    }
    const pid = Number(body.pid);
    if (!Number.isInteger(pid) || pid <= 1) return void res.status(400).json({ error: 'pid must be a process id' });
    const project = ws.project;
    const rel = typeof body.cwd === 'string' ? path.relative(project.dir, body.cwd) : '..';
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return void res.status(409).json({ error: `you are outside the dashboard's project (${project.dir})` });
    }
    try {
      const otp = readOtpSettings(project);
      const extra: Record<string, string> = Object.keys(otp).length ? { [OTP_ENV]: JSON.stringify(otp) } : {};
      // Live view follows the active run config, as for runs from the dashboard.
      const settings = readRunSettings(project);
      if (settings?.values.liveView === true) extra[ENV.liveView] = '1';
      // Defaults from the run config that the command's own values override (decided in terminal-run).
      const environment = settings?.dialog?.environment;
      const defaults = {
        ...(environment && { env: { ENVIRONMENT: environment, TEST_ENV: environment } }),
      };
      const started = ws.manager.adopt(args as string[], pid, extra);
      res.json({ runId: started.meta.runId, cli: project.cli, wrapper: started.wrapper, env: started.env, defaults });
    } catch (e) {
      res.status(e instanceof ConflictError ? 409 : 500).json({ error: e instanceof ConflictError ? 'a dashboard run is already in progress' : (e as Error).message });
    }
  });
  app.post('/api/terminal/restart', (_req, res) => {
    opts.terminal.restart();
    res.json(opts.terminal.info());
  });

  /* ---------- go-live sign-off ---------- */

  app.get('/api/signoff/profile', (_req, res) => void res.json(readProfile(ws.project)));

  app.put('/api/signoff/profile', (req, res) => {
    try {
      const profile = validateProfile(req.body);
      writeProfile(ws.project, profile);
      res.json(profile);
    } catch (e) {
      res.status(e instanceof SignoffError ? 400 : 500).json({ error: (e as Error).message });
    }
  });

  // Every run's sign-off, for the Sign-off report page.
  app.get('/api/signoffs', (_req, res) => {
    const out: SignoffSummary[] = [];
    for (const r of ws.manager.store.list()) {
      const rec = readRecord(ws.manager.store.dir(r.runId));
      if (rec) out.push({ runId: r.runId, decision: rec.decision, recommendation: rec.recommendation, signedAt: rec.signedAt, tester: rec.profile?.tester ?? '' });
    }
    res.json(out);
  });

  app.get('/api/runs/:id/signoff', (req, res) => {
    const id = runParam(req, res);
    if (!id) return;
    // null: not signed off yet (not an error).
    res.json(readRecord(ws.manager.store.dir(id)));
  });

  app.post('/api/runs/:id/signoff', (req, res) => {
    const id = runParam(req, res);
    if (!id) return;
    if (ws.manager.isActive(id)) return void res.status(409).json({ error: 'the run is still in progress' });
    const reduced = reduceEvents(readEvents(ws.manager.store.eventsFile(id)));
    if (!reduced) return void res.status(409).json({ error: 'this run has no results to sign off' });
    try {
      // Criteria always come from the project's settings, never from the request.
      const criteria = readProfile(ws.project).criteria;
      const { recommendation } = evaluate(markIncomplete(reduced), criteria);
      const body = req.body as { profile?: object };
      const record = validateSignoff({ ...body, profile: { ...(body?.profile ?? {}), criteria } }, id, recommendation);
      writeRecord(ws.manager.store.dir(id), record);
      res.json(record);
    } catch (e) {
      res.status(e instanceof SignoffError ? 400 : 500).json({ error: (e as Error).message });
    }
  });

  app.get('/api/runs/:id/signoff/pdf', async (req, res) => {
    const id = runParam(req, res);
    if (!id) return;
    const record = readRecord(ws.manager.store.dir(id));
    if (!record) return void res.status(404).json({ error: 'sign the run off first' });
    try {
      const pdf = await renderPdf(
        ws.project,
        `http://127.0.0.1:${opts.port}/?pdf=1#/print/${encodeURIComponent(id)}`,
        `${record.profile.product || ws.project.name} · ${id}`,
      );
      res
        .type('application/pdf')
        .set('Cache-Control', 'no-store')
        .attachment(`signoff-${id.replace(/^run-/, '')}.pdf`)
        .send(pdf);
    } catch (e) {
      res.status(e instanceof PdfError ? 503 : 500).json({ error: (e as Error).message });
    }
  });

  app.get('/api/runs/:id/log', (req, res) => {
    const id = runParam(req, res);
    if (id) res.type('text/plain; charset=utf-8').set('Cache-Control', 'no-store').send(ws.manager.store.logTail(id));
  });

  app.use('/api/runs/:id/report', (req, res, next) => {
    const id = String(req.params.id);
    if (!RUN_ID.test(id) || !ws.manager.store.exists(id)) return void res.status(404).send('run not found');
    express.static(ws.manager.store.reportDir(id), { index: 'index.html', dotfiles: 'deny' })(req, res, next);
  });

  app.get('/api/artifact', (req, res) => {
    const id = runParam(req, res);
    if (!id) return;
    const wanted = String(req.query.path ?? '');
    if (!path.isAbsolute(wanted)) return void res.status(400).json({ error: 'bad path' });
    if (!fs.existsSync(wanted)) return void res.status(410).json({ error: 'artifact is no longer on disk' });
    const real = fs.realpathSync(wanted);
    if (!isInside(real, fs.realpathSync(ws.manager.store.dir(id)))) {
      return void res.status(403).json({ error: 'path is outside this run' });
    }
    const type = CONTENT_TYPES[path.extname(real).toLowerCase()];
    if (!type) return void res.status(415).json({ error: 'unsupported artifact type' });
    res.type(type).set('Cache-Control', 'no-store');
    if (type === 'application/zip') res.attachment(path.basename(real));
    fs.createReadStream(real).pipe(res);
  });

  app.get('/api/stream', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    const send = (event: string, data: unknown, id?: string) => {
      res.write(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const message = (m: StreamMessage) => send('message', m);

    message({ kind: 'status', status: ws.manager.status() });

    // Resume: Last-Event-ID is "<runId>:<seq>". Same run → only newer events.
    const last = String(req.headers['last-event-id'] ?? '');
    const [lastRun, lastSeq] = [last.slice(0, last.lastIndexOf(':')), Number(last.slice(last.lastIndexOf(':') + 1))];
    const current = ws.manager.currentEvents();
    if (current) {
      const from = lastRun === current.runId && Number.isFinite(lastSeq) ? lastSeq : 0;
      if (from === 0) message({ kind: 'reset', runId: current.runId });
      for (const e of current.events) if (e.seq > from) send('event', e, `${e.runId}:${e.seq}`);
    }

    const onStatus = (status: ServerStatus) => message({ kind: 'status', status });
    const onEvent = (runId: string, e: MonitorEvent) => send('event', e, `${runId}:${e.seq}`);
    const onLog = (runId: string, text: string) => message({ kind: 'log', runId, text });
    ws.on('status', onStatus);
    ws.on('event', onEvent);
    ws.on('log', onLog);
    const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
    req.on('close', () => {
      clearInterval(keepAlive);
      ws.off('status', onStatus);
      ws.off('event', onEvent);
      ws.off('log', onLog);
    });
  });

  app.use('/api', (_req, res) => void res.status(404).json({ error: 'not found' }));

  // The dashboard.
  app.use(express.static(opts.webDir, { index: 'index.html' }));
  app.use((_req, res) => void res.sendFile(path.join(opts.webDir, 'index.html')));

  return app;
}
