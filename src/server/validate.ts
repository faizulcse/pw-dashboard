/**
 * Turns a RunRequest into Playwright CLI arguments. Everything is checked
 * against discovery (projects, files, tags, test ids exist); free text is
 * length-limited and must compile as a regular expression. The result is an
 * argv array for spawn without a shell, so nothing can inject a command.
 */
import {
  ENVIRONMENT_NAME,
  ENV_KEY,
  MAX_ENV_VALUE,
  MAX_ENV_VARS,
  MAX_TEST_DATA,
  MAX_TEST_DATA_VALUE,
  TEST_DATA_ENV,
  TEST_DATA_KEY,
  reservedEnvKey,
  type TestDataRow,
  type Discovery,
  type RunRequest,
} from '../shared/api';
import { ENV, type TestDescriptor } from '../shared/events';
import { OptionError, applyOptions, checkOptions, type RunOptionValues } from '../shared/run-settings';

export class RequestError extends Error {}

/** The run's slow motion in ms, for the wrapper config (PW_DASHBOARD_* names cannot be set by users). */
export const SLOW_MO_ENV = 'PW_DASHBOARD_SLOW_MO';
export const DRY_RUN_ENV = ENV.dryRun;
/** Config and `use` overrides for the wrapper config, as JSON. */
export const OVERRIDES_ENV = ENV.overrides;

export interface ValidatedRun {
  /** Arguments after `test -c <wrapper>`. */
  args: string[];
  env: Record<string, string>;
  graceSeconds: number;
  request: RunRequest;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function int(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RequestError(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function stringList(value: unknown, name: string, max = 500): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max || value.some((v) => typeof v !== 'string')) {
    throw new RequestError(`${name} must be a list of text values`);
  }
  return [...new Set(value as string[])];
}

const KNOWN = new Set([
  'projects',
  'files',
  'tags',
  'grep',
  'testIds',
  'failedFrom',
  'workers',
  'retries',
  'headed',
  'slowMo',
  'options',
  'dryRun',
  'environment',
  'env',
  'testData',
  'stopGraceSeconds',
  // A stored terminal run's arguments: kept with the run, never used to start one.
  'terminal',
]);

/**
 * @param failedTests resolves `failedFrom` to the failing tests of that run
 * @param defaults the project's Run settings values: the request's options win over them
 */
export function validateRunRequest(
  body: unknown,
  discovery: Discovery,
  failedTests: (runId: string) => string[] | null,
  defaults: RunOptionValues = {},
): ValidatedRun {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError('expected a JSON object');
  const raw = body as Record<string, unknown>;
  const unknown = Object.keys(raw).filter((k) => !KNOWN.has(k));
  if (unknown.length) throw new RequestError(`unknown field(s): ${unknown.join(', ')}`);

  const projectNames = new Set(discovery.projects.map((p) => p.name));
  const projects = stringList(raw.projects, 'projects');
  for (const p of projects) if (!projectNames.has(p)) throw new RequestError(`unknown project: ${p}`);

  const fileSet = new Set(discovery.files);
  const files = stringList(raw.files, 'files');
  for (const f of files) if (!fileSet.has(f)) throw new RequestError(`not a discovered test file: ${f}`);

  const tagSet = new Set(discovery.tags);
  const tags = stringList(raw.tags, 'tags');
  for (const t of tags) if (!tagSet.has(t)) throw new RequestError(`unknown tag: ${t}`);

  let grep: string | undefined;
  if (raw.grep !== undefined && raw.grep !== '') {
    if (typeof raw.grep !== 'string' || raw.grep.length > 200) throw new RequestError('grep must be text of at most 200 characters');
    try {
      new RegExp(raw.grep);
    } catch {
      throw new RequestError('grep is not a valid regular expression');
    }
    grep = raw.grep;
  }

  let testIds = stringList(raw.testIds, 'testIds', 5000);
  if (raw.failedFrom !== undefined) {
    if (typeof raw.failedFrom !== 'string') throw new RequestError('failedFrom must be a run id');
    const failed = failedTests(raw.failedFrom);
    if (failed === null) throw new RequestError(`run not found: ${raw.failedFrom}`);
    if (!failed.length) throw new RequestError('that run has no failed tests to re-run');
    testIds = [...new Set([...testIds, ...failed])];
  }
  if (testIds.length && (files.length || tags.length || grep)) {
    throw new RequestError('choose either specific tests or files / tags / grep, not both');
  }

  const byId = new Map<string, TestDescriptor>(discovery.tests.map((t) => [t.testId, t]));
  const selected: TestDescriptor[] = [];
  for (const id of testIds) {
    const t = byId.get(id);
    if (!t) throw new RequestError(`unknown test id: ${id} (the test may have been renamed; refresh discovery)`);
    selected.push(t);
  }

  const graceSeconds = int(raw.stopGraceSeconds, 'stopGraceSeconds', 1, 120) ?? 10;
  // Options: the Run settings defaults, then the request's (workers, retries, headed and slowMo
  // may still come as fields of their own, as from earlier versions of the dialog).
  let options: RunOptionValues;
  try {
    const legacy = Object.fromEntries(
      (['workers', 'retries', 'headed', 'slowMo'] as const).filter((k) => raw[k] !== undefined && raw[k] !== null).map((k) => [k, raw[k]]),
    );
    options = { ...defaults, ...checkOptions(legacy), ...checkOptions(raw.options) };
  } catch (e) {
    if (e instanceof OptionError) throw new RequestError(e.message);
    throw e;
  }
  const applied = applyOptions(options);
  const slowMo = applied.slowMo;

  let environment: string | undefined;
  if (raw.environment !== undefined && raw.environment !== '') {
    if (typeof raw.environment !== 'string' || !ENVIRONMENT_NAME.test(raw.environment)) {
      throw new RequestError('environment may use letters, digits, dot, dash and underscore (max 40)');
    }
    environment = raw.environment;
  }

  // Positional filters first: --project takes several values and would swallow
  // anything after it. Options use --name=value, so a value starting with "-"
  // is never read as an option.
  const args: string[] = selected.length ? [...new Set(selected.map((t) => `${t.file}:${t.line}`))] : [...files];
  // Specific tests run in the projects they belong to.
  const runProjects = selected.length && !projects.length ? [...new Set(selected.map((t) => t.project))] : projects;
  for (const p of runProjects) args.push(`--project=${p}`);

  const tagPattern = tags.length ? `(${tags.map(escapeRegex).join('|')})(?![\\w-])` : undefined;
  const pattern = tagPattern && grep ? `^(?=.*${tagPattern})(?=.*(?:${grep}))` : (tagPattern ?? grep);
  if (pattern) args.push(`--grep=${pattern}`);
  args.push(...applied.args);
  if (raw.dryRun !== undefined && typeof raw.dryRun !== 'boolean') throw new RequestError('dryRun must be true or false');
  if (raw.dryRun === true) args.push('--list');

  // Extra variables. Errors name the variable, never echo its value.
  const extra: Record<string, string> = {};
  if (raw.env !== undefined) {
    if (!raw.env || typeof raw.env !== 'object' || Array.isArray(raw.env)) throw new RequestError('env must be an object of names and values');
    const entries = Object.entries(raw.env as Record<string, unknown>);
    if (entries.length > MAX_ENV_VARS) throw new RequestError(`at most ${MAX_ENV_VARS} environment variables`);
    for (const [key, value] of entries) {
      if (!ENV_KEY.test(key)) throw new RequestError('variable names use letters, digits and underscore, and do not start with a digit');
      const why = reservedEnvKey(key);
      if (why) throw new RequestError(`${key} cannot be set here: ${why}`);
      if (typeof value !== 'string' || value.length > MAX_ENV_VALUE || /[\0\r\n]/.test(value)) {
        throw new RequestError(`${key}: the value must be one line of at most ${MAX_ENV_VALUE} characters`);
      }
      extra[key] = value;
    }
  }

  // Test data: every row is kept (unchecked ones too); the enabled ones reach the tests as one JSON object.
  const testData: TestDataRow[] = [];
  if (raw.testData !== undefined) {
    if (!Array.isArray(raw.testData)) throw new RequestError('testData must be a list of key / value rows');
    if (raw.testData.length > MAX_TEST_DATA) throw new RequestError(`at most ${MAX_TEST_DATA} test data rows`);
    const seen = new Set<string>();
    for (const row of raw.testData as unknown[]) {
      const r = (row ?? {}) as Record<string, unknown>;
      if (typeof r.key !== 'string' || !TEST_DATA_KEY.test(r.key)) {
        throw new RequestError('test data keys use letters, digits, _ $ . and -, start with a letter, _ or $, and are at most 64 long');
      }
      if (seen.has(r.key)) throw new RequestError(`test data key ${r.key} is in the list twice`);
      seen.add(r.key);
      if (typeof r.value !== 'string' || r.value.length > MAX_TEST_DATA_VALUE || r.value.includes('\0')) {
        throw new RequestError(`test data ${r.key}: the value must be text of at most ${MAX_TEST_DATA_VALUE} characters`);
      }
      if (typeof r.enabled !== 'boolean') throw new RequestError(`test data ${r.key}: enabled must be true or false`);
      testData.push({ key: r.key, value: r.value, enabled: r.enabled });
    }
  }
  const enabledData = testData.filter((r) => r.enabled);

  const env: Record<string, string> = { ...extra };
  if (enabledData.length) env[TEST_DATA_ENV] = JSON.stringify(Object.fromEntries(enabledData.map((r) => [r.key, r.value])));
  // Read by the run's wrapper config (it sets launchOptions.slowMo in every project).
  if (slowMo) env[SLOW_MO_ENV] = String(slowMo);
  // Read by the wrapper config: options with no CLI flag.
  if (Object.keys(applied.config).length || Object.keys(applied.use).length) {
    env[OVERRIDES_ENV] = JSON.stringify({ config: applied.config, use: applied.use });
  }
  // Read by the wrapper config: Chromium-based browsers open a debugging port for Live view.
  if (applied.liveView) env[ENV.liveView] = '1';
  // Read by the reporter, so the run is shown as a dry run.
  if (raw.dryRun === true) env[DRY_RUN_ENV] = '1';
  if (environment) {
    env.TEST_ENV = environment;
    env.ENVIRONMENT = environment;
  }

  const request: RunRequest = {
    ...(projects.length && { projects }),
    ...(files.length && { files }),
    ...(tags.length && { tags }),
    ...(grep && { grep }),
    ...(testIds.length && { testIds }),
    ...(typeof raw.failedFrom === 'string' && { failedFrom: raw.failedFrom }),
    // The options the run used, Run settings defaults included, so a repeat runs the same way.
    ...(Object.keys(options).length && { options }),
    ...(raw.dryRun === true && { dryRun: true }),
    ...(environment && { environment }),
    ...(Object.keys(extra).length && { envKeys: Object.keys(extra) }),
    ...(testData.length && { testData }),
    stopGraceSeconds: graceSeconds,
  };
  return { args, env, graceSeconds, request };
}
