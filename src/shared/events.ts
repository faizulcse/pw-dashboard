/**
 * pw-dashboard event schema, version 1.
 *
 * The reporter appends one event per line (NDJSON) to the run's events file.
 * The server tails that file; the UI receives the same events over Socket.IO.
 * Every event carries a `seq` that is contiguous from 1 within a run, so a
 * reader can detect gaps and resume from the last `seq` it processed.
 */

export const EVENT_SCHEMA_VERSION = 1 as const;

export type TestStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';
export type TestOutcome = 'skipped' | 'expected' | 'unexpected' | 'flaky';
export type RunStatus = 'passed' | 'failed' | 'timedout' | 'interrupted';

export interface SourceLocation {
  /** Path relative to the project dir (the config file's folder), forward slashes. */
  file: string;
  line: number;
  column: number;
}

export interface SerializedError {
  message?: string;
  stack?: string;
  /** Source snippet around the failing line, ANSI colors removed. */
  snippet?: string;
  value?: string;
  location?: SourceLocation;
  cause?: SerializedError;
}

export interface Annotation {
  type: string;
  description?: string;
}

export interface AttachmentRef {
  name: string;
  contentType: string;
  /** Absolute path on disk (screenshot, video, trace, ...). */
  path?: string;
  /** Inline body for small text / JSON attachments only. */
  body?: string;
  /** True when the attachment had a body that was not inlined (binary or too large). */
  bodyOmitted?: boolean;
}

/** Only allowlisted, non-secret settings. */
export interface SafeUse {
  /** browserName, or the device preset's defaultBrowserType when browserName is not set. */
  browserName?: string;
  channel?: string;
  /** The Playwright device preset the project uses (e.g. "Pixel 7", "Desktop Chrome"), matched by user agent. */
  deviceName?: string;
  headless?: boolean;
  viewport?: { width: number; height: number } | null;
  deviceScaleFactor?: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  /** User info and query string removed. */
  baseURL?: string;
  trace?: string;
  screenshot?: string;
  video?: string;
  actionTimeout?: number;
  navigationTimeout?: number;
  testIdAttribute?: string;
  locale?: string;
  timezoneId?: string;
  colorScheme?: string | null;
  hasStorageState: boolean;
  hasHttpCredentials: boolean;
}

export interface SafeProject {
  name: string;
  /** Relative to the project dir. */
  testDir: string;
  /** Absolute; artifacts of the run are written below it. */
  outputDir: string;
  retries: number;
  timeout: number;
  repeatEach: number;
  dependencies: string[];
  teardown?: string;
  grep: string[];
  grepInvert: string[];
  use: SafeUse;
}

export interface SafeConfig {
  configFile?: string;
  /** Folder of the config file; every relative path in events is relative to it. */
  projectDir: string;
  /** Playwright's rootDir (the top-level testDir). */
  rootDir: string;
  workers: number;
  fullyParallel: boolean;
  forbidOnly: boolean;
  globalTimeout: number;
  maxFailures: number;
  /** Reporter names only, no options. */
  reporters: string[];
  shard: { current: number; total: number } | null;
  updateSnapshots: string;
  /** Primitive values only; keys that look like secrets are dropped. */
  metadata: Record<string, string | number | boolean>;
  hasWebServer: boolean;
  /** Relative to the project dir. */
  globalSetup: string[];
  globalTeardown: string[];
  projects: SafeProject[];
}

export interface TestDescriptor {
  testId: string;
  title: string;
  /** Describe titles from the file down to the test, without project or file. */
  suitePath: string[];
  file: string;
  line: number;
  column: number;
  project: string;
  tags: string[];
  expectedStatus: TestStatus;
  retries: number;
  timeout: number;
  repeatEachIndex: number;
  annotations: Annotation[];
}

interface EventBase {
  v: typeof EVENT_SCHEMA_VERSION;
  seq: number;
  /** Epoch milliseconds when the event was written. */
  ts: number;
  runId: string;
}

export interface RunBeginEvent extends EventBase {
  type: 'run.begin';
  startTime: number;
  pid: number;
  playwrightVersion: string;
  nodeVersion: string;
  platform: string;
  config: SafeConfig;
  tests: TestDescriptor[];
  /** A dry run (`--list`): the tests are listed, none of them runs. */
  dryRun?: boolean;
}

export interface TestBeginEvent extends EventBase {
  type: 'test.begin';
  testId: string;
  retry: number;
  workerIndex: number;
  parallelIndex: number;
  startTime: number;
}

export interface StepBeginEvent extends EventBase {
  type: 'step.begin';
  testId: string;
  retry: number;
  stepId: string;
  parentStepId: string | null;
  title: string;
  category: string;
  startTime: number;
  location?: SourceLocation;
}

export interface StepEndEvent extends EventBase {
  type: 'step.end';
  testId: string;
  retry: number;
  stepId: string;
  duration: number;
  error?: SerializedError;
  /** True when Playwright never ended the step (interrupted test) and the reporter closed it. */
  synthetic?: boolean;
}

export interface TestEndEvent extends EventBase {
  type: 'test.end';
  testId: string;
  retry: number;
  status: TestStatus;
  expectedStatus: TestStatus;
  startTime: number;
  duration: number;
  workerIndex: number;
  parallelIndex: number;
  /** Outcome of the test across all attempts so far. */
  outcome: TestOutcome;
  /**
   * True when no further attempt of this test is expected. A run stopped
   * early (maxFailures, interrupt) may still leave a non-final attempt last;
   * run.end settles those.
   */
  final: boolean;
  errors: SerializedError[];
  attachments: AttachmentRef[];
  annotations: Annotation[];
}

export interface OutputEvent extends EventBase {
  type: 'output';
  stream: 'stdout' | 'stderr';
  testId?: string;
  retry?: number;
  text: string;
  truncated?: boolean;
}

export interface GlobalErrorEvent extends EventBase {
  type: 'error';
  error: SerializedError;
  workerIndex?: number;
}

export interface RunEndEvent extends EventBase {
  type: 'run.end';
  status: RunStatus;
  startTime: number;
  duration: number;
  /**
   * Written by the server, not the reporter: the runner ended without
   * reporting (killed after the stop grace period, or crashed).
   */
  synthetic?: boolean;
  reason?: 'killed' | 'crashed';
}

export type MonitorEvent =
  | RunBeginEvent
  | TestBeginEvent
  | StepBeginEvent
  | StepEndEvent
  | TestEndEvent
  | OutputEvent
  | GlobalErrorEvent
  | RunEndEvent;

export type MonitorEventType = MonitorEvent['type'];

/** Distributive Omit so each union member keeps its own fields. */
export type EventPayload<E extends MonitorEvent = MonitorEvent> = E extends MonitorEvent
  ? Omit<E, keyof EventBase>
  : never;

/** Environment variables the server sets for the reporter. */
export const ENV = {
  eventsFile: 'PW_DASHBOARD_EVENTS_FILE',
  runId: 'PW_DASHBOARD_RUN_ID',
  steps: 'PW_DASHBOARD_STEPS',
  /** The project's own config when the run uses the dashboard's wrapper config. */
  configFile: 'PW_DASHBOARD_CONFIG_FILE',
  /** Set to 1 for a dry run started from the dashboard (`--list`). */
  dryRun: 'PW_DASHBOARD_DRY_RUN',
  /** Config and `use` overrides from Run settings and the Run dialog, as JSON ({ config, use }). */
  overrides: 'PW_DASHBOARD_OVERRIDES',
  /** Set to 1 when the run has Live view on: Chromium-based browsers open a debugging port. */
  liveView: 'PW_DASHBOARD_LIVE_VIEW',
} as const;

/** Which steps the reporter records. */
export type StepsMode = 'none' | 'user' | 'all';

/** Step categories recorded in `user` mode. */
export const USER_STEP_CATEGORIES = ['test.step', 'expect', 'pw:api'] as const;
