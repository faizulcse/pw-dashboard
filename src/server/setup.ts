/**
 * Project setup: install a project's dependencies and Playwright browsers,
 * or create a new Playwright project. Every step shows the command it runs
 * (copyable), and runs as a background job with a live log.
 *
 * Works on a folder, not only on the open project: a folder without
 * @playwright/test cannot be opened until its dependencies are installed.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { SetupBrowser, SetupCommand, SetupJob, SetupStatus } from '../shared/api';
import { shellQuote } from './command';
import { discover } from './discovery';
import { JobError, Jobs } from './jobs';
import { CONFIG_FILE, resolveProject } from './project';
import { installArgs, installTarget } from './remote';

export const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
type BrowserName = (typeof BROWSERS)[number];

function home(): string {
  return fs.realpathSync(os.homedir());
}

/** A path inside the home folder (real path of the deepest existing parent). */
function insideHome(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.length > 1000) throw new JobError('Give a folder path.');
  const h = home();
  const abs = path.resolve(input.trim().replace(/^~(?=$|\/)/, h));
  let probe = abs;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const real = path.join(fs.realpathSync(probe), path.relative(probe, abs));
  if (real === h || !real.startsWith(h + path.sep))
    throw new JobError(`Choose a folder inside your home folder (${h}), not the home folder itself.`);
  return real;
}

function configIn(dir: string): string | undefined {
  try {
    const names = fs.readdirSync(dir).filter((n) => CONFIG_FILE.test(n));
    return names.find((n) => /^playwright\.config\./.test(n)) ?? names.sort()[0];
  } catch {
    return undefined;
  }
}

function playwrightOf(dir: string): { version: string; cli: string } | undefined {
  try {
    const pkg = createRequire(path.join(dir, 'noop.js')).resolve('@playwright/test/package.json');
    const cli = path.join(path.dirname(pkg), 'cli.js');
    if (!fs.existsSync(cli)) return undefined;
    return { version: (JSON.parse(fs.readFileSync(pkg, 'utf8')) as { version: string }).version, cli };
  } catch {
    return undefined;
  }
}

/** Whether the package.json the install uses lists @playwright/test. */
function listsPlaywright(pkgDir: string): boolean {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')) as Record<
      string,
      Record<string, string> | undefined
    >;
    return ['dependencies', 'devDependencies', 'optionalDependencies'].some((k) => !!pkg[k]?.['@playwright/test']);
  } catch {
    return false;
  }
}

/** Installed when every folder Playwright would install it to is complete. */
function browserInstalled(cli: string, cwd: string, browser: BrowserName): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(process.execPath, [cli, 'install', '--dry-run', browser], { cwd, timeout: 20000 }, (err, stdout) => {
      if (err) return resolve(false);
      const dirs = [...String(stdout).matchAll(/Install location:\s+(.+)$/gm)].map((m) => m[1].trim());
      resolve(dirs.length > 0 && dirs.every((d) => fs.existsSync(path.join(d, 'INSTALLATION_COMPLETE'))));
    });
  });
}

/**
 * Where a folder's dependencies install: its nearest package.json, looking up
 * only inside the same git repository (a monorepo installs from its root
 * lockfile). Never the home folder or above.
 */
export function localTarget(dir: string): { dir: string; pm: 'npm' | 'yarn' | 'pnpm'; lock: boolean; pkgDir: string } | undefined {
  const h = home();
  const within = (d: string) => d !== h && d.startsWith(h + path.sep);
  let gitRoot: string | undefined;
  for (let d = dir; within(d); d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) {
      gitRoot = d;
      break;
    }
  }
  const top = gitRoot ?? dir;
  let nearest: string | undefined;
  for (let d = dir; within(d) && d.startsWith(top); d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'package.json'))) {
      nearest = d;
      break;
    }
    if (d === top) break;
  }
  if (!nearest) return undefined;
  return { ...(installTarget(top, nearest) ?? { dir: nearest, pm: 'npm' as const, lock: false }), pkgDir: nearest };
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function browserList(v: unknown): BrowserName[] {
  const list = Array.isArray(v) ? v.filter((b): b is BrowserName => (BROWSERS as readonly string[]).includes(b as string)) : [];
  const unique = [...new Set(list)];
  if (!unique.length) throw new JobError('Choose at least one browser.');
  return unique;
}

interface Plan {
  kind: SetupJob['kind'];
  /** Where it runs. */
  cwd: string;
  /** The program and arguments the server runs. */
  cmd: string;
  args: string[];
  /** The same, as the user would type it in `cwd`. */
  shown: string;
  env?: NodeJS.ProcessEnv;
  /** For a new project: the folder it is created in. */
  dir: string;
}

export class Setup {
  readonly jobs = new Jobs();

  constructor(
    private readonly dataRoot: string,
    private readonly reporterPath: string,
    /** The open project's folder and the browsers its discovery found, if any. */
    private readonly current: () => { dir: string; browsers?: string[] } | undefined,
  ) {}

  /** A folder to set up: the open project, or an existing folder inside home. */
  private folder(input: unknown): string {
    const cur = this.current();
    if (cur && (input === undefined || input === '' || input === cur.dir)) return cur.dir;
    const dir = insideHome(input);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new JobError(`${dir} is not a folder.`, 404);
    return dir;
  }

  async status(input: unknown): Promise<SetupStatus> {
    const dir = this.folder(input);
    const config = configIn(dir);
    const target = localTarget(dir);
    const pw = playwrightOf(dir);
    let needed: string[] | undefined;
    let neededFrom: SetupStatus['neededFrom'] = 'default';
    const cur = this.current();
    if (cur?.dir === dir && cur.browsers?.length) {
      needed = cur.browsers;
      neededFrom = 'config';
    } else if (pw && config) {
      try {
        const project = resolveProject(dir, config, path.join(this.dataRoot, 'setup-check'));
        const d = await discover(project, this.reporterPath);
        needed = [...new Set(d.projects.map((p) => p.browser))];
        neededFrom = 'config';
      } catch {
        // config not loadable yet: fall back to Chromium
      }
    }
    const wanted = (needed ?? ['chromium']).filter((b): b is BrowserName => (BROWSERS as readonly string[]).includes(b));
    const browsers: SetupBrowser[] = await Promise.all(
      BROWSERS.map(async (name) => ({
        name,
        needed: wanted.includes(name),
        installed: pw ? await browserInstalled(pw.cli, dir, name) : null,
      })),
    );
    return {
      dir,
      config: config ?? null,
      packageDir: target ? (listsPlaywright(target.pkgDir) ? target.dir : target.pkgDir) : null,
      packageManager: target?.pm ?? null,
      lockfile: target?.lock ?? false,
      listsPlaywright: target ? listsPlaywright(target.pkgDir) : false,
      playwright: pw ? { version: pw.version } : null,
      browsers,
      neededFrom,
      platform: process.platform,
      busy: this.jobs.busy(),
    };
  }

  private depsPlan(dir: string, raw: Record<string, unknown>): Plan {
    const target = localTarget(dir);
    if (!target) throw new JobError('This folder has no package.json. Create a Playwright project with New project instead.');
    const ignoreScripts = bool(raw.ignoreScripts, false);
    let args: string[];
    let env: NodeJS.ProcessEnv = {};
    if (listsPlaywright(target.pkgDir)) {
      const inst = installArgs(target.dir, target.pm, target.lock, ignoreScripts);
      args = inst.args;
      env = inst.env;
    } else {
      // Its package.json does not list @playwright/test: add it there.
      const scripts = ignoreScripts && target.pm !== 'yarn' ? ['--ignore-scripts'] : [];
      args =
        target.pm === 'npm'
          ? ['install', '--save-dev', '--no-audit', '--no-fund', ...scripts, '@playwright/test']
          : ['add', '-D', ...scripts, '@playwright/test'];
      return { kind: 'deps', cwd: target.pkgDir, cmd: target.pm, args, shown: [target.pm, ...args].join(' '), env, dir };
    }
    return { kind: 'deps', cwd: target.dir, cmd: target.pm, args, shown: [target.pm, ...args].join(' '), env, dir };
  }

  private browsersPlan(dir: string, raw: Record<string, unknown>): Plan {
    const pw = playwrightOf(dir);
    if (!pw) throw new JobError('Install the dependencies first: @playwright/test is not installed for this folder.');
    const browsers = browserList(raw.browsers);
    const withDeps = bool(raw.withDeps, false) && process.platform === 'linux';
    const force = bool(raw.force, false);
    const opts = [...(withDeps ? ['--with-deps'] : []), ...(force ? ['--force'] : [])];
    return {
      kind: 'browsers',
      cwd: dir,
      cmd: process.execPath,
      args: [pw.cli, 'install', ...opts, ...browsers],
      shown: ['npx', 'playwright', 'install', ...opts, ...browsers].join(' '),
      dir,
    };
  }

  private createPlan(raw: Record<string, unknown>): Plan {
    const dir = insideHome(raw.dir);
    if (fs.existsSync(dir)) {
      if (!fs.statSync(dir).isDirectory()) throw new JobError(`${dir} is a file.`);
      const existing = configIn(dir);
      if (existing) throw new JobError(`${dir} already has ${existing}: open it as a local project instead.`, 409);
    }
    const lang = raw.lang === 'js' ? 'js' : 'ts';
    const browsers = browserList(raw.browsers);
    // Only options the published create-playwright understands (it puts tests in tests/, or e2e/ when tests/ exists).
    const opts = [
      '--quiet',
      `--lang=${lang}`,
      '--browser',
      ...browsers,
      ...(bool(raw.examples, true) ? [] : ['--no-examples']),
      ...(bool(raw.gha, false) ? ['--gha'] : []),
      ...(bool(raw.installBrowsers, true) ? [] : ['--no-browsers']),
      ...(bool(raw.withDeps, false) && process.platform === 'linux' ? ['--install-deps'] : []),
    ];
    const parent = path.dirname(dir);
    const args = ['--yes', 'create-playwright@latest', dir, ...opts];
    return {
      kind: 'create',
      cwd: parent,
      cmd: 'npx',
      args,
      shown: ['npx', ...args].map((a, i) => (i < 3 ? a : shellQuote(a))).join(' '),
      dir,
    };
  }

  private plan(raw: unknown): Plan {
    const body = (raw ?? {}) as Record<string, unknown>;
    if (body.step === 'create') return this.createPlan(body);
    const dir = this.folder(body.dir);
    if (body.step === 'deps') return this.depsPlan(dir, body);
    if (body.step === 'browsers') return this.browsersPlan(dir, body);
    throw new JobError('step must be deps, browsers or create.');
  }

  /** The command a step runs, to show and copy. */
  command(raw: unknown): SetupCommand {
    const p = this.plan(raw);
    return { command: p.shown, cwd: p.cwd, dir: p.dir };
  }

  run(raw: unknown): SetupJob {
    const p = this.plan(raw);
    return this.jobs.start(p.kind, p.dir, async (job) => {
      if (p.kind === 'create') fs.mkdirSync(p.cwd, { recursive: true });
      await this.jobs.run(job, p.cmd, p.args, { cwd: p.cwd, shown: p.shown, env: p.env });
    });
  }
}
