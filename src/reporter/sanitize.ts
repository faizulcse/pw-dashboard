import { createRequire } from 'node:module';
import path from 'node:path';
import { ENV } from '../shared/events';
import type { FullConfig, FullProject, TestError } from '@playwright/test/reporter';
import type { SafeConfig, SafeProject, SafeUse, SerializedError, SourceLocation } from '../shared/events';

// eslint-disable-next-line no-control-regex
const ANSI = /[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

/** Metadata keys that may hold credentials are never reported. */
const SECRET_KEY = /pass(word|wd)?|secret|token|api[-_]?key|auth|cookie|session|credential|private|bearer/i;

export function toPosixRelative(rootDir: string, file: string): string {
  const rel = path.relative(rootDir, file);
  return (rel.startsWith('..') || path.isAbsolute(rel) ? file : rel).split(path.sep).join('/');
}

export function sanitizeUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw === '') return undefined;
  try {
    const url = new URL(raw);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    // Not an absolute URL (e.g. a template); keep only the part before any query.
    return raw.split(/[?#]/)[0].replace(/\/\/[^/@]*@/, '//');
  }
}

/** trace / screenshot / video may be a string or { mode, ... }. */
function modeOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof (value as { mode?: unknown }).mode === 'string') {
    return (value as { mode: string }).mode;
  }
  return undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function bool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function regexList(value: RegExp | RegExp[] | null | undefined): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value]).map(String).filter((r) => r !== '/.*/');
}

interface DevicePreset {
  userAgent?: string;
  viewport?: { width: number; height: number };
  deviceScaleFactor?: number;
  isMobile?: boolean;
  defaultBrowserType?: string;
}

/** Playwright's device presets, from the project's own @playwright/test (the one running this reporter). */
function devicePresets(config: FullConfig): Record<string, DevicePreset> {
  const from = config.configFile ?? path.join(config.rootDir, 'package.json');
  for (const pkg of ['@playwright/test', 'playwright-core', 'playwright']) {
    try {
      const devices = (createRequire(from)(pkg) as { devices?: Record<string, DevicePreset> }).devices;
      if (devices && typeof devices === 'object') return devices;
    } catch {
      // not installed under that name: try the next
    }
  }
  return {};
}

/**
 * The device preset a project's `use` came from: same user agent and browser, then the closest
 * (viewport, scale factor, mobile), so "Desktop Chrome" is not taken for "Desktop Chrome HiDPI".
 */
function deviceNameOf(use: Record<string, unknown>, devices: Record<string, DevicePreset>): string | undefined {
  const ua = str(use.userAgent);
  if (!ua) return undefined;
  const browser = str(use.browserName) ?? str(use.defaultBrowserType);
  const viewport = use.viewport as { width?: number; height?: number } | null | undefined;
  const score = (d: DevicePreset) =>
    (d.viewport && viewport && d.viewport.width === viewport.width && d.viewport.height === viewport.height ? 4 : 0) +
    (d.deviceScaleFactor === num(use.deviceScaleFactor) ? 2 : 0) +
    (!!d.isMobile === !!use.isMobile ? 1 : 0);
  let best: [string, number] | undefined;
  for (const [name, d] of Object.entries(devices)) {
    if (d.userAgent !== ua || (browser && d.defaultBrowserType && d.defaultBrowserType !== browser)) continue;
    const s = score(d);
    if (!best || s > best[1]) best = [name, s];
  }
  return best?.[0];
}

function safeUse(use: Record<string, unknown>, devices: Record<string, DevicePreset> = {}): SafeUse {
  const viewport = use.viewport as { width?: unknown; height?: unknown } | null | undefined;
  return {
    browserName: str(use.browserName) ?? str(use.defaultBrowserType),
    channel: str(use.channel),
    deviceName: deviceNameOf(use, devices),
    headless: bool(use.headless),
    viewport:
      viewport === null
        ? null
        : viewport && typeof viewport.width === 'number' && typeof viewport.height === 'number'
          ? { width: viewport.width, height: viewport.height }
          : undefined,
    deviceScaleFactor: num(use.deviceScaleFactor),
    isMobile: bool(use.isMobile),
    hasTouch: bool(use.hasTouch),
    baseURL: sanitizeUrl(use.baseURL),
    trace: modeOf(use.trace),
    screenshot: modeOf(use.screenshot),
    video: modeOf(use.video),
    actionTimeout: num(use.actionTimeout),
    navigationTimeout: num(use.navigationTimeout),
    testIdAttribute: str(use.testIdAttribute),
    locale: str(use.locale),
    timezoneId: str(use.timezoneId),
    colorScheme: use.colorScheme === null ? null : str(use.colorScheme),
    hasStorageState: use.storageState !== undefined && use.storageState !== null,
    hasHttpCredentials: use.httpCredentials !== undefined && use.httpCredentials !== null,
  };
}

function safeProject(rootDir: string, project: FullProject, devices: Record<string, DevicePreset>): SafeProject {
  return {
    name: project.name,
    testDir: toPosixRelative(rootDir, project.testDir),
    outputDir: project.outputDir,
    retries: project.retries,
    timeout: project.timeout,
    repeatEach: project.repeatEach,
    dependencies: [...project.dependencies],
    teardown: project.teardown,
    grep: regexList(project.grep),
    grepInvert: regexList(project.grepInvert),
    use: safeUse(project.use as Record<string, unknown>, devices),
  };
}

function safeMetadata(metadata: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(metadata ?? {})) {
    if (SECRET_KEY.test(key)) continue;
    if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string') out[key] = /^https?:\/\//i.test(value) ? (sanitizeUrl(value) ?? '') : value;
  }
  return out;
}

/**
 * The environment of the run itself: the dashboard (or a terminal run) sets ENVIRONMENT / TEST_ENV for it.
 * Used when the config's metadata names none, so the Overview shows it instead of "not set".
 */
function withRunEnvironment(metadata: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  if (['testEnv', 'environment', 'env', 'ENVIRONMENT'].some((k) => metadata[k] !== undefined)) return metadata;
  const value = process.env.TEST_ENV || process.env.ENVIRONMENT;
  return value && /^[A-Za-z0-9._-]{1,40}$/.test(value) ? { ...metadata, environment: value } : metadata;
}

function fileList(rootDir: string, value: unknown): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.filter((v): v is string => typeof v === 'string').map((f) => toPosixRelative(rootDir, f));
}

function reporterName(entry: unknown): string {
  const name = Array.isArray(entry) ? entry[0] : entry;
  if (typeof name !== 'string') return 'custom';
  return name.includes('/') || name.includes('\\') ? path.basename(name) : name;
}

/** The folder of the config file, which is what the project's paths are relative to. */
export function projectDirOf(config: FullConfig): string {
  return config.configFile ? path.dirname(config.configFile) : config.rootDir;
}

/** The project's own config: the dashboard runs through a wrapper next to it. */
function ownConfigFile(config: FullConfig): string | undefined {
  const own = process.env[ENV.configFile];
  if (own && config.configFile && path.dirname(own) === path.dirname(config.configFile)) return own;
  return config.configFile;
}

export function safeConfig(config: FullConfig): SafeConfig {
  const rootDir = projectDirOf(config);
  const devices = devicePresets(config);
  return {
    configFile: ownConfigFile(config),
    projectDir: rootDir,
    rootDir: config.rootDir,
    workers: config.workers,
    fullyParallel: config.fullyParallel,
    forbidOnly: config.forbidOnly,
    globalTimeout: config.globalTimeout,
    maxFailures: config.maxFailures,
    reporters: config.reporter.map(reporterName),
    shard: config.shard ? { current: config.shard.current, total: config.shard.total } : null,
    updateSnapshots: config.updateSnapshots,
    metadata: withRunEnvironment(safeMetadata(config.metadata as Record<string, unknown>)),
    hasWebServer: config.webServer !== null && config.webServer !== undefined,
    globalSetup: fileList(rootDir, config.globalSetup),
    globalTeardown: fileList(rootDir, config.globalTeardown),
    projects: config.projects.map((p) => safeProject(rootDir, p, devices)),
  };
}

export function location(rootDir: string, loc?: { file: string; line: number; column: number }): SourceLocation | undefined {
  if (!loc) return undefined;
  return { file: toPosixRelative(rootDir, loc.file), line: loc.line, column: loc.column };
}

const MAX_ERROR_TEXT = 20_000;

function cap(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  const clean = stripAnsi(text);
  return clean.length > MAX_ERROR_TEXT ? `${clean.slice(0, MAX_ERROR_TEXT)}\n… (truncated)` : clean;
}

export function serializeError(rootDir: string, error: TestError, depth = 0): SerializedError {
  return {
    message: cap(error.message),
    stack: cap(error.stack),
    snippet: cap(error.snippet),
    value: cap(error.value),
    location: location(rootDir, error.location),
    cause: error.cause && depth < 3 ? serializeError(rootDir, error.cause, depth + 1) : undefined,
  };
}
