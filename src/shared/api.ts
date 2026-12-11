/** Contract between the pw-dashboard server and the dashboard. */
import type { SafeConfig, TestDescriptor } from './events';

/**
 * A request to run tests. Every field is validated against discovery on the
 * server and turned into Playwright CLI arguments; nothing is passed to a shell.
 */
export interface RunRequest {
  /** Project names; empty or missing = all projects. */
  projects?: string[];
  /** Test files relative to the project folder; must be discovered files. */
  files?: string[];
  /** Tags such as @smoke; must be discovered tags. Matched with --grep. */
  tags?: string[];
  /** Free text matched against test titles (regular expression, max 200 chars). */
  grep?: string;
  /** Run exactly these test ids (from discovery or a previous run). */
  testIds?: string[];
  /** Re-run the tests that failed in this run. */
  failedFrom?: string;
  workers?: number;
  retries?: number;
  headed?: boolean;
  /**
   * Playwright options for this run (see RUN_OPTIONS in run-settings). In a
   * stored run: every option the run used, Run settings defaults included.
   */
  options?: Record<string, number | boolean | string>;
  /** List the matching tests without running them (`--list`). */
  dryRun?: boolean;
  /** Slows every browser action by this many milliseconds (launchOptions.slowMo), 0–5000. */
  slowMo?: number;
  /** Sets TEST_ENV and ENVIRONMENT for the run. Letters, digits, . _ - only. */
  environment?: string;
  /** More environment variables for this run only (see ENV_KEY, reservedEnvKey). */
  env?: Record<string, string>;
  /** In a stored run: the names of `env`. Values are never stored. */
  envKeys?: string[];
  /**
   * Variables from the project's .env files, picked in the Run dialog: a
   * ticked one gets the file's value (read by the server), an unticked one
   * is set empty for the run. Names only; values are never stored.
   */
  fileEnv?: { file: string; key: string; include: boolean }[];
  /**
   * A .env file (.env or .env.<name>) whose variables the run gets, all of
   * them (read by the server). fileEnv choices and `env` win over it. The name
   * only is stored; values never are.
   */
  envFile?: string;
  /**
   * Test data for this run: key / value pairs the tests read from the
   * TEST_DATA environment variable as one JSON object of the enabled rows.
   * Not secret: kept with the run and remembered for the next one, unchecked rows too.
   */
  testData?: TestDataRow[];
  /** The run config (Run settings page) whose defaults apply; the active one when missing. */
  runConfig?: string;
  /** For a run started from the Terminal page: the arguments typed after `playwright test`. */
  terminal?: string[];
  /** Seconds between the stop signal and killing the runner (1–120). */
  stopGraceSeconds?: number;
}

export type RunnerPhase = 'idle' | 'starting' | 'running' | 'stopping';

export type RunOutcome =
  | 'running'
  | 'passed'
  | 'failed'
  | 'timedout'
  | 'interrupted'
  /** Stopped from the dashboard and the runner ended within the grace period. */
  | 'stopped'
  /** Stopped from the dashboard and killed after the grace period. */
  | 'killed'
  /** The runner exited without reporting an end (crash, killed from outside). */
  | 'crashed'
  /** The runner failed before any test started (bad config, missing browsers, ...). */
  | 'error';

export interface RunMeta {
  runId: string;
  request: RunRequest;
  /** The command line that ran (without node itself). */
  args: string[];
  pid?: number;
  startedAt: number;
  endedAt?: number;
  exitCode?: number | null;
  signal?: string | null;
  stopRequestedAt?: number;
  killedAt?: number;
  outcome: RunOutcome;
  /** Short explanation for error / crashed outcomes. */
  message?: string;
  hasReport?: boolean;
}

export interface ProjectInfo {
  dir: string;
  name: string;
  configFile: string;
  playwrightVersion: string;
  nodeVersion: string;
}

export interface Discovery {
  at: number;
  config: SafeConfig;
  tests: TestDescriptor[];
  files: string[];
  tags: string[];
  projects: { name: string; browser: string }[];
  error?: string;
}

export interface ServerStatus {
  project: ProjectInfo;
  phase: RunnerPhase;
  current?: RunMeta;
  /** Present once discovery has run; error set when it failed. */
  discovery?: { at: number; tests: number; error?: string };
}

/** GET /api/about: the dashboard's version and where it runs. */
export interface AboutInfo {
  name: string;
  version: string;
  description?: string;
  license?: string;
  author?: string;
  homepage?: string;
  issues?: string;
  server: {
    pid: number;
    startedAt: number;
    url: string;
    /** Where the dashboard keeps runs, history and settings. */
    dataDir: string;
    /** The folder pw-dashboard runs from (its install). */
    installDir: string;
    node: string;
    platform: string;
    arch: string;
  };
  project?: ProjectInfo;
}

/** /api/status before a project was chosen (first start). */
export interface NoProjectStatus {
  noProject: true;
  phase: 'idle';
}

export type BrowserKind = 'chromium' | 'chrome' | 'msedge' | 'firefox' | 'webkit';

/** A Playwright browser running on this machine (GET /api/browsers). */
export interface BrowserSession {
  pid: number;
  /** Process start time as `ps` gives it; with pid, the browser's identity. */
  started: string;
  startedAt?: number;
  kind: BrowserKind;
  name: string;
  headless: boolean;
  /**
   * in-run: used by the run in progress. left-over: opened by a run of this
   * project and still running after it. other: not opened by this dashboard
   * (playwright-cli, MCP, a terminal run). Left-over and other ones may be closed.
   */
  status: 'in-run' | 'left-over' | 'other';
  runId?: string;
}

export interface RunListItem {
  runId: string;
  startedAt: number;
  outcome: RunOutcome;
  size: number;
}

/** Messages on the /api/stream server-sent events channel. */
export type StreamMessage =
  | { kind: 'status'; status: ServerStatus }
  | { kind: 'reset'; runId: string }
  | { kind: 'log'; runId: string; text: string };

/** Environment names a run may set (TEST_ENV and ENVIRONMENT). */
export const ENVIRONMENT_NAME = /^[A-Za-z0-9._-]{1,40}$/;

/** The environment a run gets when the dashboard does not set one. */
export interface EnvironmentInfo {
  /** The current value; absent when not set, or when it is not a plain name (then `unshown` says so). */
  value?: string;
  /** Where it comes from: the variable (or metadata key) and the place it is set. */
  variable?: string;
  source?: 'server environment' | '.env file' | 'config metadata';
  unshown?: string;
}

/** One Test data row of the Run dialog. */
export interface TestDataRow {
  key: string;
  value: string;
  /** Unchecked rows are kept in the list but left out of TEST_DATA. */
  enabled: boolean;
}

/** The variable that carries a run's test data, as JSON. */
export const TEST_DATA_ENV = 'TEST_DATA';
export const TEST_DATA_KEY = /^[A-Za-z_$][A-Za-z0-9_$.-]{0,63}$/;
export const MAX_TEST_DATA = 50;
export const MAX_TEST_DATA_VALUE = 2000;

/** Names of extra environment variables a run may set, e.g. API_URL. */
export const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
export const MAX_ENV_VARS = 20;
export const MAX_ENV_VALUE = 2000;

/**
 * Why a variable cannot be set from the dashboard, or undefined if it can.
 * Blocked: names with their own field, names pw-dashboard uses, and names that
 * change how Node, the loader or the runner itself work.
 */
export function reservedEnvKey(key: string): string | undefined {
  const k = key.toUpperCase();
  if (k === 'ENVIRONMENT' || k === 'TEST_ENV') return 'use the ENVIRONMENT row';
  if (k === TEST_DATA_ENV) return 'use the Test data section';
  if (k.startsWith('PW_DASHBOARD_')) return 'pw-dashboard uses it';
  if (['PATH', 'HOME', 'SHELL', 'NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'FORCE_COLOR'].includes(k) || /^(LD_|DYLD_)/.test(k)) {
    return 'it changes how Node or the runner works';
  }
  return undefined;
}

/** A project the dashboard opened before. */
export interface RecentProject {
  dir: string;
  configFile: string;
  name: string;
  lastUsed: number;
  /** Set when the project is inside a repository cloned from GitHub here. */
  remote?: RemoteRef;
}

/* ---------- GitHub projects ---------- */

export interface RemoteRef {
  owner: string;
  repo: string;
  branch: string;
}

/** Where the GitHub token comes from. Never the token itself. */
export interface GitHubAuth {
  /** keychain: a token saved in the OS keychain; gh: the GitHub CLI's login; memory: kept until restart. */
  source: 'keychain' | 'gh' | 'memory' | null;
  login?: string;
  /** The GitHub CLI is installed and logged in. */
  ghAvailable: boolean;
  /** Where a pasted token is saved; null: memory only. */
  keychain: 'macOS Keychain' | 'Secret Service' | null;
  /** Default parent folder for clones. */
  cloneRoot: string;
}

export interface RepoInfo {
  owner: string;
  repo: string;
  /** From the GitHub API when it answers. */
  private?: boolean;
  description?: string;
  defaultBranch: string;
  branches: string[];
  /** Branch list cut at 1000. */
  moreBranches: boolean;
  /** Suggested folder to clone into. */
  dest: string;
}

/** A Playwright config found in a cloned repository. */
export interface FoundConfig {
  /** Folder of the config (what the dashboard opens). */
  dir: string;
  file: string;
  /** Where its dependencies install (folder with the lockfile or package.json). */
  installDir?: string;
  /** The install command, as it will run. */
  installCommand?: string;
  /** @playwright/test is installed for it. */
  installed: boolean;
}

/** A repository cloned from the dashboard, as it is on disk now. */
export interface ClonedRepo extends RemoteRef {
  dir: string;
  clonedAt: number;
  configs: FoundConfig[];
  /** Where dependencies install, and with what. */
  installDir?: string;
  packageManager?: 'npm' | 'yarn' | 'pnpm';
  /** @playwright/test is installed for the first config. */
  installed: boolean;
}

export interface RemoteJob {
  id: string;
  kind: 'clone' | 'install';
  state: 'running' | 'done' | 'failed' | 'cancelled';
  /** Output so far (tail). */
  log: string;
  error?: string;
  /** Clone/install result: the repository as it is now. */
  repo?: ClonedRepo;
  startedAt: number;
}

/** One folder in the folder picker: its sub-folders and Playwright configs. */
export interface FolderListing {
  path: string;
  parent?: string;
  home: string;
  /** Playwright config files in this folder (names only). */
  configs: string[];
  folders: { name: string; path: string; hasConfig: boolean }[];
  /** Outside the home folder: sub-folders are not listed. */
  outsideHome?: boolean;
}

export interface OpenProjectRequest {
  dir: string;
  /** A config file name in that folder; default: playwright.config.*. */
  config?: string;
}

/* ---------- project setup ---------- */

export interface SetupBrowser {
  name: 'chromium' | 'firefox' | 'webkit';
  /** Used by the config's projects (or Chromium when that is not known). */
  needed: boolean;
  /** null: unknown until @playwright/test is installed. */
  installed: boolean | null;
}

export interface SetupStatus {
  dir: string;
  /** The Playwright config file name, if the folder has one. */
  config: string | null;
  /** Where the dependencies install (the package.json / lockfile folder). */
  packageDir: string | null;
  packageManager: 'npm' | 'yarn' | 'pnpm' | null;
  lockfile: boolean;
  /** The package.json lists @playwright/test. */
  listsPlaywright: boolean;
  playwright: { version: string } | null;
  browsers: SetupBrowser[];
  /** Where `needed` comes from: the config's projects, or a Chromium default. */
  neededFrom: 'config' | 'default';
  platform: string;
  /** A setup step is running. */
  busy: boolean;
}

export interface SetupCommand {
  command: string;
  /** The folder it runs in. */
  cwd: string;
  /** The project folder it is for. */
  dir: string;
}

export interface SetupJob {
  id: string;
  kind: 'deps' | 'browsers' | 'create';
  dir: string;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  log: string;
  error?: string;
  startedAt: number;
  endedAt?: number;
}

/** The Terminal page's session (GET /api/terminal). */
export interface TerminalInfo {
  available: boolean;
  /** Why it is not available. */
  reason?: string;
  /** For the WebSocket: only the dashboard page can read it. */
  token: string;
  running: boolean;
  /** The folder the shell starts in (the project). */
  cwd?: string;
  /** The folders the sandbox lets it use (besides tool folders). */
  folders?: string[];
}
