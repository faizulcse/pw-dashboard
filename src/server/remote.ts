/**
 * Projects from GitHub: sign-in, checking a repository, cloning it, and
 * installing its dependencies (only when the user asks).
 *
 * The token never leaves the server: not in responses, logs, clone URLs or
 * command lines. A pasted token is kept in the OS keychain (macOS Keychain,
 * or the Secret Service through secret-tool on Linux), else in memory; the
 * GitHub CLI's token is read with `gh auth token` when needed. git gets it
 * from an environment variable through a one-off credential helper, so the
 * clone's .git/config holds the plain repository URL.
 *
 * Every process runs without a shell (git runs its credential helper
 * itself), with arguments checked first: owner and repository names,
 * branches from GitHub's own list, folders inside the home folder.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ClonedRepo, FoundConfig, GitHubAuth, RemoteJob, RemoteRef, RepoInfo } from '../shared/api';
import { discover } from './discovery';
import { CONFIG_FILE, resolveProject } from './project';

export class RemoteError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const TOKEN = /^(gh[opsu]_[A-Za-z0-9]{30,251}|github_pat_[A-Za-z0-9_]{50,251})$/;
const SERVICE = 'pw-dashboard';
const ACCOUNT = 'github-token';
const API = 'https://api.github.com';
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'test-results', 'playwright-report', '.next', 'coverage']);

/* ---------- small process helpers ---------- */

function exec(cmd: string, args: string[], input?: string): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout: 15000, maxBuffer: 1024 * 1024 }, (e, out, err) => {
      const raw = (e as { code?: unknown } | null)?.code;
      const code = !e ? 0 : raw === 'ENOENT' ? 127 : typeof raw === 'number' ? raw : 1;
      resolve({ code, out: String(out), err: String(err) });
    });
    child.on('error', () => undefined);
    if (input !== undefined) {
      child.stdin?.end(input);
    }
  });
}

/* ---------- keychain ---------- */

const keychain: GitHubAuth['keychain'] =
  process.platform === 'darwin' ? 'macOS Keychain' : process.platform === 'linux' ? 'Secret Service' : null;

async function keychainGet(): Promise<string | undefined> {
  if (keychain === 'macOS Keychain') {
    const r = await exec('security', ['find-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-w']);
    return r.code === 0 ? r.out.trim() : undefined;
  }
  if (keychain === 'Secret Service') {
    const r = await exec('secret-tool', ['lookup', 'service', SERVICE, 'account', ACCOUNT]);
    return r.code === 0 && r.out.trim() ? r.out.trim() : undefined;
  }
  return undefined;
}

/** Saves the token; the token goes through stdin, never the command line. */
async function keychainSet(token: string): Promise<boolean> {
  if (keychain === 'macOS Keychain') {
    // security -i reads commands from stdin; the token is checked against TOKEN (no quotes or spaces).
    const r = await exec('security', ['-i'], `add-generic-password -U -s ${SERVICE} -a ${ACCOUNT} -w ${token}\n`);
    return r.code === 0 && (await keychainGet()) === token;
  }
  if (keychain === 'Secret Service') {
    const r = await exec('secret-tool', ['store', '--label=pw-dashboard GitHub token', 'service', SERVICE, 'account', ACCOUNT], token);
    return r.code === 0;
  }
  return false;
}

async function keychainDelete(): Promise<void> {
  if (keychain === 'macOS Keychain') await exec('security', ['delete-generic-password', '-s', SERVICE, '-a', ACCOUNT]);
  else if (keychain === 'Secret Service') await exec('secret-tool', ['clear', 'service', SERVICE, 'account', ACCOUNT]);
}

/* ---------- GitHub API ---------- */

async function gh(pathname: string, token: string | undefined): Promise<{ status: number; body: unknown; headers: Headers }> {
  let res: Response;
  try {
    res = await fetch(API + pathname, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'pw-dashboard',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new RemoteError('Cannot reach github.com. Check the internet connection (or a proxy) and retry.', 502);
  }
  const body = await res.json().catch(() => null);
  if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    throw new RemoteError(
      `GitHub's rate limit for ${token ? 'this token' : 'unauthenticated requests'} is used up until ${new Date(reset).toLocaleTimeString()}.${token ? '' : ' Connecting a token raises it.'}`,
      429,
    );
  }
  return { status: res.status, body, headers: res.headers };
}

/** owner/repo from a URL or "owner/repo"; branch when the URL names one (…/tree/<branch>). */
export function parseRepoUrl(input: string): RemoteRef | { owner: string; repo: string; branch?: string } {
  const s = input.trim();
  let m =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/tree\/([^\s#?]+))?\/?(?:[#?].*)?$/i.exec(s) ??
    /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(s) ??
    /^ssh:\/\/git@github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(s);
  if (!m) m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(s);
  if (!m || !NAME.test(m[1]) || !NAME.test(m[2]) || m[2] === '.' || m[2] === '..') {
    throw new RemoteError(
      'That is not a GitHub repository URL. Use https://github.com/<owner>/<repo>, git@github.com:<owner>/<repo>.git or <owner>/<repo>.',
    );
  }
  return {
    owner: m[1],
    repo: m[2],
    branch: m[3] ? decodeURIComponent(m[3]) : undefined,
  };
}

/* ---------- git with an optional token ---------- */

/** git options: no inherited credential helper; with a token, a one-off helper reads it from the environment. */
function gitAuth(token: string | undefined): {
  args: string[];
  env: NodeJS.ProcessEnv;
} {
  return {
    args: [
      '-c',
      'core.askPass=',
      ...(token
        ? [
            '-c',
            'credential.helper=',
            '-c',
            'credential.helper=!f() { test "$1" = get && echo username=x-access-token && echo "password=$PW_DASHBOARD_GIT_TOKEN"; }; f',
          ]
        : ['-c', 'credential.helper=']),
    ],
    // Never ask for a password: not in a terminal, nor through an inherited
    // askpass program (an editor's, which would wait for its window).
    env: {
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: '',
      SSH_ASKPASS: '',
      GCM_INTERACTIVE: 'never',
      ...(token && { PW_DASHBOARD_GIT_TOKEN: token }),
    },
  };
}

/** The repository's branches and default branch (HEAD), or a clear error. */
async function lsRemote(owner: string, repo: string, token: string | undefined): Promise<{ branches: string[]; head?: string }> {
  const auth = gitAuth(token);
  const r = await new Promise<{ code: number; out: string; err: string }>((resolve) => {
    execFile(
      'git',
      [...auth.args, 'ls-remote', '--symref', '--', `https://github.com/${owner}/${repo}.git`, 'HEAD', 'refs/heads/*'],
      {
        env: { ...process.env, ...auth.env },
        timeout: 30000,
        maxBuffer: 16 * 1024 * 1024,
      },
      (e, out, err) => {
        const raw = (e as { code?: unknown } | null)?.code;
        resolve({
          code: !e ? 0 : raw === 'ENOENT' ? 127 : 1,
          out: String(out),
          err: String(err),
        });
      },
    );
  });
  if (r.code === 127) throw new RemoteError('git is not installed (or not on the PATH of the pw-dashboard server).', 500);
  if (r.code !== 0) {
    if (/could not resolve host|unable to access|Failed to connect|timed out/i.test(r.err)) {
      throw new RemoteError('Cannot reach github.com. Check the internet connection (or a proxy) and retry.', 502);
    }
    if (token && /Authentication failed|invalid credentials/i.test(r.err)) {
      throw new RemoteError(
        'GitHub rejected the token for this repository (expired, revoked, or not allowed for it). Connect GitHub again.',
        401,
      );
    }
    throw new RemoteError(
      token
        ? `${owner}/${repo} was not found, or your GitHub login has no access to it. A fine-grained token must include this repository with Contents: read.`
        : `${owner}/${repo} was not found. If it is private, connect GitHub first.`,
      404,
    );
  }
  const branches: string[] = [];
  let head: string | undefined;
  for (const line of r.out.split('\n')) {
    const sym = /^ref: refs\/heads\/(\S+)\tHEAD$/.exec(line);
    if (sym) head = sym[1];
    const ref = /^[0-9a-f]{40,64}\trefs\/heads\/(\S+)$/.exec(line);
    if (ref) branches.push(ref[1]);
  }
  return { branches, head };
}

/* ---------- registry of clones ---------- */

interface Registry {
  clones: (RemoteRef & { dir: string; clonedAt: number })[];
}

interface Settings {
  source?: 'keychain' | 'gh';
  login?: string;
  cloneRoot?: string;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** The clone a folder belongs to (for marking recent projects). */
export function remoteOf(dataRoot: string, dir: string): RemoteRef | undefined {
  const reg = readJson<Registry>(path.join(dataRoot, 'remote-projects.json'), {
    clones: [],
  });
  const c = reg.clones.find((x) => dir === x.dir || dir.startsWith(x.dir + path.sep));
  return c && { owner: c.owner, repo: c.repo, branch: c.branch };
}

/* ---------- finding the Playwright project in a clone ---------- */

function findConfigs(root: string): { dir: string; file: string }[] {
  const out: { dir: string; file: string }[] = [];
  let seen = 0;
  const walk = (dir: string, depth: number) => {
    let items: fs.Dirent[];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of items) {
      if (++seen > 5000) return;
      if (e.isFile() && CONFIG_FILE.test(e.name)) out.push({ dir, file: e.name });
    }
    if (depth >= 4) return;
    for (const e of items) if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) walk(path.join(dir, e.name), depth + 1);
  };
  walk(root, 0);
  // playwright.config.* first, shallow first.
  return out.sort(
    (a, b) =>
      a.dir.split(path.sep).length - b.dir.split(path.sep).length ||
      Number(!/^playwright\.config\./.test(a.file)) - Number(!/^playwright\.config\./.test(b.file)) ||
      a.file.localeCompare(b.file),
  );
}

/** Where to install: the highest folder between the config and the clone root with a lockfile, else the nearest package.json. */
export function installTarget(root: string, configDir: string): { dir: string; pm: 'npm' | 'yarn' | 'pnpm'; lock: boolean } | undefined {
  let nearest: string | undefined;
  let locked: { dir: string; pm: 'npm' | 'yarn' | 'pnpm' } | undefined;
  for (let d = configDir; ; d = path.dirname(d)) {
    if (!nearest && fs.existsSync(path.join(d, 'package.json'))) nearest = d;
    if (fs.existsSync(path.join(d, 'pnpm-lock.yaml'))) locked = { dir: d, pm: 'pnpm' };
    else if (fs.existsSync(path.join(d, 'yarn.lock'))) locked = { dir: d, pm: 'yarn' };
    else if (fs.existsSync(path.join(d, 'package-lock.json'))) locked = { dir: d, pm: 'npm' };
    if (d === root || !d.startsWith(root)) break;
  }
  if (locked) return { ...locked, lock: true };
  return nearest ? { dir: nearest, pm: 'npm', lock: false } : undefined;
}

/** The package manager's install arguments (lockfile honoured). */
export function installArgs(
  dir: string,
  pm: 'npm' | 'yarn' | 'pnpm',
  lock: boolean,
  ignoreScripts: boolean,
): { args: string[]; env: NodeJS.ProcessEnv } {
  const yarnBerry = pm === 'yarn' && fs.existsSync(path.join(dir, '.yarnrc.yml'));
  const args =
    pm === 'npm'
      ? [lock ? 'ci' : 'install', '--no-audit', '--no-fund', ...(ignoreScripts ? ['--ignore-scripts'] : [])]
      : pm === 'pnpm'
        ? ['install', ...(lock ? ['--frozen-lockfile'] : []), ...(ignoreScripts ? ['--ignore-scripts'] : [])]
        : yarnBerry
          ? ['install', '--immutable']
          : ['install', '--frozen-lockfile', ...(ignoreScripts ? ['--ignore-scripts'] : [])];
  return { args, env: yarnBerry && ignoreScripts ? { YARN_ENABLE_SCRIPTS: '0' } : {} };
}

function playwrightInstalled(configDir: string, root: string): boolean {
  for (let d = configDir; d.startsWith(root); d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'node_modules', '@playwright', 'test', 'package.json'))) return true;
    if (d === root) break;
  }
  return false;
}

function describeClone(c: RemoteRef & { dir: string; clonedAt: number }): ClonedRepo {
  const configs = findConfigs(c.dir).map((f): FoundConfig => {
    const t = installTarget(c.dir, f.dir);
    return {
      ...f,
      installDir: t?.dir,
      installCommand: t ? [t.pm, ...installArgs(t.dir, t.pm, t.lock, false).args].join(' ') : undefined,
      installed: playwrightInstalled(f.dir, c.dir),
    };
  });
  const target = configs[0] ? installTarget(c.dir, configs[0].dir) : undefined;
  return {
    ...c,
    configs,
    installDir: target?.dir,
    packageManager: target?.pm,
    installed: configs[0] ? playwrightInstalled(configs[0].dir, c.dir) : false,
  };
}

/* ---------- jobs (clone, install) ---------- */

interface Job extends RemoteJob {
  child?: ChildProcess;
  cancelled?: boolean;
}

const MAX_LOG = 200 * 1024;

export class Remote {
  private memoryToken?: string;
  private ghToken?: { value: string; at: number };
  private readonly jobs = new Map<string, Job>();
  private readonly settingsFile: string;
  private readonly registryFile: string;

  constructor(
    private readonly dataRoot: string,
    private readonly reporterPath: string,
  ) {
    this.settingsFile = path.join(dataRoot, 'github.json');
    this.registryFile = path.join(dataRoot, 'remote-projects.json');
  }

  private settings(): Settings {
    return readJson<Settings>(this.settingsFile, {});
  }

  private saveSettings(patch: Partial<Settings>): void {
    writeJson(this.settingsFile, { ...this.settings(), ...patch });
  }

  private cloneRoot(): string {
    return this.settings().cloneRoot ?? path.join(os.homedir(), 'pw-dashboard-projects');
  }

  private async ghAvailable(): Promise<boolean> {
    return (await exec('gh', ['auth', 'status', '--hostname', 'github.com'])).code === 0;
  }

  /** The token to use now, if any. */
  private async token(): Promise<string | undefined> {
    const s = this.settings();
    if (this.memoryToken) return this.memoryToken;
    if (s.source === 'keychain') return keychainGet();
    if (s.source === 'gh') {
      if (this.ghToken && Date.now() - this.ghToken.at < 5 * 60_000) return this.ghToken.value;
      const r = await exec('gh', ['auth', 'token', '--hostname', 'github.com']);
      const value = r.out.trim();
      if (r.code !== 0 || !value)
        throw new RemoteError('The GitHub CLI is no longer logged in. Run "gh auth login", or connect with a token.', 401);
      this.ghToken = { value, at: Date.now() };
      return value;
    }
    return undefined;
  }

  async auth(): Promise<GitHubAuth> {
    const s = this.settings();
    const source = this.memoryToken ? 'memory' : (s.source ?? null);
    return {
      source,
      login: source ? s.login : undefined,
      ghAvailable: await this.ghAvailable(),
      keychain,
      cloneRoot: this.cloneRoot(),
    };
  }

  private async whoami(token: string): Promise<string> {
    const r = await gh('/user', token);
    if (r.status === 401) throw new RemoteError('GitHub rejected this token (wrong, expired or revoked).', 401);
    if (r.status !== 200) throw new RemoteError(`GitHub answered ${r.status} when checking the token.`, 502);
    return (r.body as { login: string }).login;
  }

  /** Checks a pasted token and keeps it (keychain, else memory). */
  async connectToken(token: unknown): Promise<GitHubAuth> {
    if (typeof token !== 'string' || !TOKEN.test(token.trim())) {
      throw new RemoteError('That does not look like a GitHub token (it starts with github_pat_ or ghp_).');
    }
    const t = token.trim();
    const login = await this.whoami(t);
    this.ghToken = undefined;
    if (keychain && (await keychainSet(t))) {
      this.memoryToken = undefined;
      this.saveSettings({ source: 'keychain', login });
    } else {
      this.memoryToken = t;
      this.saveSettings({ source: undefined, login });
    }
    return this.auth();
  }

  async connectGh(): Promise<GitHubAuth> {
    const r = await exec('gh', ['auth', 'token', '--hostname', 'github.com']);
    if (r.code !== 0 || !r.out.trim())
      throw new RemoteError('The GitHub CLI is not logged in. Run "gh auth login" in a terminal first.', 401);
    const login = await this.whoami(r.out.trim());
    this.memoryToken = undefined;
    this.ghToken = { value: r.out.trim(), at: Date.now() };
    this.saveSettings({ source: 'gh', login });
    return this.auth();
  }

  async disconnect(): Promise<GitHubAuth> {
    if (this.settings().source === 'keychain') await keychainDelete();
    this.memoryToken = undefined;
    this.ghToken = undefined;
    this.saveSettings({ source: undefined, login: undefined });
    return this.auth();
  }

  setCloneRoot(dir: unknown): GitHubAuth | Promise<GitHubAuth> {
    const d = this.checkFolder(dir, false);
    this.saveSettings({ cloneRoot: d });
    return this.auth();
  }

  /** A folder path inside the home folder (clones never go elsewhere). */
  private checkFolder(input: unknown, mustBeFree: boolean): string {
    if (typeof input !== 'string' || !input.trim() || input.length > 1000) throw new RemoteError('Give a folder path.');
    const home = fs.realpathSync(os.homedir());
    const abs = path.resolve(input.trim().replace(/^~(?=$|\/)/, home));
    // Compare against the real path of the deepest existing parent.
    let probe = abs;
    while (!fs.existsSync(probe)) probe = path.dirname(probe);
    const real = path.join(fs.realpathSync(probe), path.relative(probe, abs));
    if (real !== home && !real.startsWith(home + path.sep)) throw new RemoteError(`Choose a folder inside your home folder (${home}).`);
    if (mustBeFree && fs.existsSync(real) && fs.readdirSync(real).length > 0) {
      throw new RemoteError(
        `${real} already exists and is not empty. Choose another folder, or open the existing one as a local project.`,
        409,
      );
    }
    return real;
  }

  /** Checks access to a repository and lists its branches. */
  async inspect(url: unknown): Promise<RepoInfo> {
    if (typeof url !== 'string') throw new RemoteError('Paste a GitHub repository URL.');
    const ref = parseRepoUrl(url);
    const token = await this.token();
    // Branches and the default branch come from git itself: no API rate limit.
    const { branches, head } = await lsRemote(ref.owner, ref.repo, token);
    if (ref.branch && !branches.includes(ref.branch))
      throw new RemoteError(`Branch "${ref.branch}" does not exist in ${ref.owner}/${ref.repo}.`, 404);
    // Name casing, private flag and description: from the API when it answers (optional).
    let meta:
      | {
          name: string;
          owner: { login: string };
          private: boolean;
          description: string | null;
        }
      | undefined;
    try {
      const r = await gh(`/repos/${ref.owner}/${ref.repo}`, token);
      if (r.status === 200) meta = r.body as typeof meta;
    } catch {
      // rate limit or network: the details are optional
    }
    const owner = meta?.owner.login ?? ref.owner;
    const name = meta?.name ?? ref.repo;
    const defaultBranch = head ?? branches[0];
    if (!defaultBranch) throw new RemoteError(`${ref.owner}/${ref.repo} has no branches yet (an empty repository).`, 404);
    return {
      owner,
      repo: name,
      private: meta?.private,
      description: meta?.description ?? undefined,
      defaultBranch: ref.branch ?? defaultBranch,
      branches: branches.sort((a, b) => Number(b === defaultBranch) - Number(a === defaultBranch) || a.localeCompare(b)),
      moreBranches: false,
      dest: path.join(this.cloneRoot(), `${owner}-${name}`),
    };
  }

  clones(): ClonedRepo[] {
    const reg = readJson<Registry>(this.registryFile, { clones: [] });
    return reg.clones.filter((c) => fs.existsSync(path.join(c.dir, '.git'))).map(describeClone);
  }

  job(id: string): RemoteJob | undefined {
    const j = this.jobs.get(id);
    if (!j) return undefined;
    const { child: _c, cancelled: _x, ...out } = j;
    return { ...out, log: out.log.slice(-64 * 1024) };
  }

  cancel(id: string): boolean {
    const j = this.jobs.get(id);
    if (!j || j.state !== 'running') return false;
    j.cancelled = true;
    j.child?.kill('SIGTERM');
    return true;
  }

  private newJob(kind: RemoteJob['kind'], work: (job: Job) => Promise<ClonedRepo>): RemoteJob {
    if ([...this.jobs.values()].some((j) => j.state === 'running')) {
      throw new RemoteError('Another clone or install is still running. Wait for it, or cancel it.', 409);
    }
    const job: Job = {
      id: crypto.randomBytes(6).toString('hex'),
      kind,
      state: 'running',
      log: '',
      startedAt: Date.now(),
    };
    this.jobs.set(job.id, job);
    // Keep the 20 newest.
    for (const id of [...this.jobs.keys()].slice(0, Math.max(0, this.jobs.size - 20))) this.jobs.delete(id);
    work(job)
      .then((repo) => {
        job.repo = repo;
        job.state = job.cancelled ? 'cancelled' : 'done';
      })
      .catch((e: Error) => {
        job.state = job.cancelled ? 'cancelled' : 'failed';
        job.error = job.cancelled ? 'Cancelled.' : e.message;
      });
    return this.job(job.id)!;
  }

  /** Runs a program for a job (no shell), appending its output; secrets are masked. */
  private run(job: Job, cmd: string, args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv; secret?: string }): Promise<void> {
    return new Promise((resolve, reject) => {
      if (job.cancelled) return reject(new Error('Cancelled.'));
      const append = (t: string) => {
        let text = t.replace(/\r(?!\n)/g, '\n');
        if (opts.secret) text = text.split(opts.secret).join('***');
        job.log = (job.log + text).slice(-MAX_LOG);
      };
      append(`$ ${[cmd, ...args].join(' ')}\n`);
      const child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: { ...process.env, ...opts.env },
        shell: false,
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
        if (code === 0) return resolve();
        reject(
          new Error(
            job.cancelled ? 'Cancelled.' : `${cmd} ${args[0] === '-c' ? 'clone' : args[0]} failed (${signal ?? `exit code ${code}`}).`,
          ),
        );
      });
    });
  }

  /** Clones a branch of a repository into `dest` (a new or empty folder inside home). */
  async clone(body: { owner?: unknown; repo?: unknown; branch?: unknown; dest?: unknown }): Promise<RemoteJob> {
    const owner = String(body.owner ?? '');
    const repo = String(body.repo ?? '');
    if (!NAME.test(owner) || !NAME.test(repo)) throw new RemoteError('Check the repository first.');
    const info = await this.inspect(`${owner}/${repo}`);
    const branch = String(body.branch ?? info.defaultBranch);
    if (!info.branches.includes(branch)) throw new RemoteError(`Branch "${branch}" does not exist in ${owner}/${repo}.`);
    const dest = this.checkFolder(body.dest ?? info.dest, true);
    const token = await this.token();

    return this.newJob('clone', async (job) => {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const url = `https://github.com/${info.owner}/${info.repo}.git`;
      const auth = gitAuth(token);
      try {
        await this.run(job, 'git', [...auth.args, 'clone', '--progress', '--depth', '1', '--branch', branch, '--', url, dest], {
          cwd: path.dirname(dest),
          env: auth.env,
          secret: token,
        });
      } catch (e) {
        // A half-made clone is removed, so Retry starts clean (only a folder this job created).
        if (fs.existsSync(dest) && fs.existsSync(path.join(dest, '.git'))) fs.rmSync(dest, { recursive: true, force: true });
        const log = job.log;
        if (/Authentication failed|could not read Username|terminal prompts disabled/i.test(log)) {
          throw new Error(
            token
              ? 'GitHub refused the clone: the token cannot read this repository.'
              : 'This repository needs a login: connect GitHub and retry.',
          );
        }
        if (/Repository not found/i.test(log))
          throw new Error(`GitHub says ${info.owner}/${info.repo} was not found (or there is no access to it).`);
        if (/Could not resolve host|unable to access/i.test(log))
          throw new Error('Cannot reach github.com from git. Check the connection or proxy and retry.');
        throw e;
      }
      const reg = readJson<Registry>(this.registryFile, { clones: [] });
      const entry = {
        owner: info.owner,
        repo: info.repo,
        branch,
        dir: dest,
        clonedAt: Date.now(),
      };
      writeJson(this.registryFile, {
        clones: [...reg.clones.filter((c) => c.dir !== dest), entry],
      });
      const out = describeClone(entry);
      job.log += out.configs.length
        ? `\nFound ${out.configs.map((c) => path.relative(dest, path.join(c.dir, c.file))).join(', ')}\n`
        : '\nNo playwright.config.* found in this repository.\n';
      return out;
    });
  }

  /**
   * Installs a clone's dependencies (with its own package manager and
   * lockfile), then the browsers its Playwright projects use.
   */
  install(body: { dir?: unknown; configDir?: unknown; ignoreScripts?: unknown }): RemoteJob {
    const clone = this.clones().find((c) => c.dir === body.dir);
    if (!clone) throw new RemoteError('Unknown repository: clone it from the dashboard first.', 404);
    const config = clone.configs.find((c) => c.dir === body.configDir) ?? clone.configs[0];
    if (!config) throw new RemoteError('This repository has no Playwright config to install for.');
    const target = installTarget(clone.dir, config.dir);
    if (!target) throw new RemoteError('No package.json found between the Playwright config and the repository root.');
    const ignoreScripts = body.ignoreScripts !== false;

    return this.newJob('install', async (job) => {
      const { dir, pm, lock } = target;
      const inst = installArgs(dir, pm, lock, ignoreScripts);
      await this.run(job, pm, inst.args, { cwd: dir, env: inst.env });

      // The browsers its projects use (from Playwright's own list of the config).
      const project = resolveProject(config.dir, config.file, path.join(this.dataRoot, 'install-check'));
      let browsers = ['chromium'];
      try {
        const d = await discover(project, this.reporterPath);
        const used = [...new Set(d.projects.map((p) => p.browser).filter((b) => ['chromium', 'firefox', 'webkit'].includes(b)))];
        if (used.length) browsers = used;
      } catch (e) {
        job.log += `\nCould not list the config's projects (${(e as Error).message.split('\n')[0]}); installing Chromium.\n`;
      }
      await this.run(job, process.execPath, [project.cli, 'install', ...browsers], { cwd: config.dir });
      return describeClone({
        owner: clone.owner,
        repo: clone.repo,
        branch: clone.branch,
        dir: clone.dir,
        clonedAt: clone.clonedAt,
      });
    });
  }
}
