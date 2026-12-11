/**
 * Run settings: the Playwright options a run from the dashboard can set, the
 * project's defaults for them (Run settings page) and which of them the Run
 * tests dialog shows.
 *
 * A value comes from, in order: the Run dialog (this run only), the Run
 * settings page (every run from the dashboard: Start all, Run failed, Run
 * selected and the dialog), else the project's Playwright config.
 *
 * How the run gets each option:
 * - cli: a `playwright test` flag, so the terminal command shows it;
 * - config / use: the run's wrapper config sets it on the config (and every
 *   project), or in `use` of the config and every project. A terminal run
 *   does not get these.
 */
import { ENVIRONMENT_NAME, MAX_TEST_DATA, MAX_TEST_DATA_VALUE, TEST_DATA_KEY, type TestDataRow } from './api';
import type { SafeConfig } from './events';

export type OptionKind = 'int' | 'ms' | 'bool' | 'choice' | 'text';
export type OptionValue = number | boolean | string;
export type OptionGroup = 'Execution' | 'Browser' | 'Timeouts' | 'Artifacts' | 'Snapshots';

export interface RunOption {
  key: string;
  label: string;
  group: OptionGroup;
  kind: OptionKind;
  help: string;
  min?: number;
  max?: number;
  choices?: string[];
  /** Labels for a bool's true and false. */
  onOff?: [string, string];
  placeholder?: string;
  apply: 'cli' | 'config' | 'use' | 'slowMo' | 'liveView';
  /** The value in the project's config, when the reporter reports it. */
  fromConfig?: (c: SafeConfig) => OptionValue | undefined;
}

const first = (c: SafeConfig) => c.projects[0];

export const RUN_OPTIONS: RunOption[] = [
  // Execution
  { key: 'workers', label: 'Workers', group: 'Execution', kind: 'int', min: 1, max: 64, apply: 'cli', help: 'Tests run at the same time (--workers).', fromConfig: (c) => c.workers },
  { key: 'retries', label: 'Retries', group: 'Execution', kind: 'int', min: 0, max: 10, apply: 'cli', help: 'Attempts after a failure (--retries).', fromConfig: (c) => first(c)?.retries },
  { key: 'repeatEach', label: 'Repeat each', group: 'Execution', kind: 'int', min: 1, max: 100, apply: 'cli', help: 'Runs every test this many times (--repeat-each).', fromConfig: (c) => first(c)?.repeatEach },
  { key: 'maxFailures', label: 'Max failures', group: 'Execution', kind: 'int', min: 0, max: 10000, apply: 'cli', help: 'Stops the run after this many failures; 0 means no limit (--max-failures).', fromConfig: (c) => c.maxFailures },
  { key: 'fullyParallel', label: 'Fully parallel', group: 'Execution', kind: 'bool', onOff: ['On', 'Off'], apply: 'config', help: 'Runs the tests of one file in parallel too.', fromConfig: (c) => c.fullyParallel },
  { key: 'forbidOnly', label: 'Forbid test.only', group: 'Execution', kind: 'bool', onOff: ['On', 'Off'], apply: 'config', help: 'Fails the run when a test.only is left in.', fromConfig: (c) => c.forbidOnly },

  // Browser
  { key: 'headed', label: 'Browser window', group: 'Browser', kind: 'bool', onOff: ['Headed', 'Headless'], apply: 'cli', help: 'Shows the browser while the tests run (--headed).', fromConfig: (c) => first(c)?.use.headless === false },
  { key: 'slowMo', label: 'Slow motion (ms)', group: 'Browser', kind: 'int', min: 0, max: 5000, apply: 'slowMo', help: 'Pauses this long before each browser action (launchOptions.slowMo).' },
  { key: 'liveView', label: 'Live view', group: 'Browser', kind: 'bool', onOff: ['On', 'Off'], apply: 'liveView', help: 'Live Execution can show the page a running test drives (Chrome, Edge and Chromium). While the run lasts, each of those browsers listens on a random port of 127.0.0.1.' },
  { key: 'baseURL', label: 'Base URL', group: 'Browser', kind: 'text', placeholder: 'https://staging.example.com', apply: 'use', help: 'The URL page.goto("/") opens.', fromConfig: (c) => first(c)?.use.baseURL },
  { key: 'locale', label: 'Locale', group: 'Browser', kind: 'text', placeholder: 'en-US', apply: 'use', help: 'The browser language and formats.', fromConfig: (c) => first(c)?.use.locale },
  { key: 'timezoneId', label: 'Time zone', group: 'Browser', kind: 'text', placeholder: 'Europe/London', apply: 'use', help: 'The browser time zone.', fromConfig: (c) => first(c)?.use.timezoneId },
  { key: 'colorScheme', label: 'Color scheme', group: 'Browser', kind: 'choice', choices: ['light', 'dark', 'no-preference'], apply: 'use', help: 'prefers-color-scheme in the page.', fromConfig: (c) => first(c)?.use.colorScheme ?? undefined },
  { key: 'ignoreHTTPSErrors', label: 'Ignore HTTPS errors', group: 'Browser', kind: 'bool', onOff: ['On', 'Off'], apply: 'use', help: 'Accepts self-signed and invalid certificates.' },
  { key: 'testIdAttribute', label: 'Test id attribute', group: 'Browser', kind: 'text', placeholder: 'data-testid', apply: 'use', help: 'The attribute getByTestId looks for.', fromConfig: (c) => first(c)?.use.testIdAttribute },

  // Timeouts
  { key: 'timeout', label: 'Test timeout (ms)', group: 'Timeouts', kind: 'ms', min: 0, max: 3_600_000, apply: 'cli', help: 'Time a test may take; 0 means none (--timeout).', fromConfig: (c) => first(c)?.timeout },
  { key: 'globalTimeout', label: 'Global timeout (ms)', group: 'Timeouts', kind: 'ms', min: 0, max: 86_400_000, apply: 'cli', help: 'Time the whole run may take; 0 means none (--global-timeout).', fromConfig: (c) => c.globalTimeout },
  { key: 'actionTimeout', label: 'Action timeout (ms)', group: 'Timeouts', kind: 'ms', min: 0, max: 600_000, apply: 'use', help: 'Time a click, fill, ... may take; 0 means none.', fromConfig: (c) => first(c)?.use.actionTimeout },
  { key: 'navigationTimeout', label: 'Navigation timeout (ms)', group: 'Timeouts', kind: 'ms', min: 0, max: 600_000, apply: 'use', help: 'Time a page.goto may take; 0 means none.', fromConfig: (c) => first(c)?.use.navigationTimeout },

  // Artifacts
  { key: 'trace', label: 'Trace', group: 'Artifacts', kind: 'choice', choices: ['off', 'on', 'retain-on-failure', 'on-first-retry', 'on-all-retries', 'retain-on-first-failure'], apply: 'cli', help: 'When a trace is recorded (--trace).', fromConfig: (c) => first(c)?.use.trace },
  { key: 'screenshot', label: 'Screenshot', group: 'Artifacts', kind: 'choice', choices: ['off', 'on', 'only-on-failure'], apply: 'use', help: 'When a screenshot is taken at the end of a test.', fromConfig: (c) => first(c)?.use.screenshot },
  { key: 'video', label: 'Video', group: 'Artifacts', kind: 'choice', choices: ['off', 'on', 'retain-on-failure', 'on-first-retry'], apply: 'use', help: 'When a video is recorded.', fromConfig: (c) => first(c)?.use.video },

  // Snapshots
  { key: 'updateSnapshots', label: 'Update snapshots', group: 'Snapshots', kind: 'choice', choices: ['none', 'missing', 'changed', 'all'], apply: 'cli', help: 'Which snapshots a run writes (--update-snapshots).', fromConfig: (c) => c.updateSnapshots },
  { key: 'ignoreSnapshots', label: 'Ignore snapshots', group: 'Snapshots', kind: 'bool', onOff: ['On', 'Off'], apply: 'config', help: 'Skips every snapshot comparison.' },
];

export const OPTION_GROUPS: OptionGroup[] = ['Execution', 'Browser', 'Timeouts', 'Artifacts', 'Snapshots'];

export const OPTION_BY_KEY = new Map(RUN_OPTIONS.map((o) => [o.key, o]));

/** Parts of the Run dialog other than the options: they can be shown or hidden too. */
export const DIALOG_ITEMS: { key: string; label: string; help: string }[] = [
  { key: 'projects', label: 'Projects', help: 'Choose the projects (browsers, devices) to run.' },
  { key: 'tags', label: 'Tags', help: 'Run the tests with these tags.' },
  { key: 'files', label: 'Files', help: 'Run these test files.' },
  { key: 'grep', label: 'Title filter', help: 'A regular expression the test titles must match.' },
  { key: 'dryRun', label: 'Dry run', help: 'List the matching tests without running them.' },
  { key: 'environment', label: 'Environment', help: 'The .env file and the run app platform.' },
  { key: 'testData', label: 'Test data', help: 'Key / value pairs for the tests (TEST_DATA).' },
  { key: 'command', label: 'Command', help: 'The same run as a terminal command.' },
];

/** What the Run dialog shows when nothing was chosen: what it showed before Run settings existed. */
export const DEFAULT_VISIBLE = ['projects', 'tags', 'files', 'grep', 'workers', 'retries', 'slowMo', 'headed', 'dryRun', 'environment', 'testData', 'command'];

export type RunOptionValues = Record<string, OptionValue>;

/** What the Run dialog's sections start with (and use while hidden); missing means empty. */
export interface DialogDefaults {
  projects?: string[];
  tags?: string[];
  files?: string[];
  grep?: string;
  dryRun?: boolean;
  /** The run app platform (ENVIRONMENT and TEST_ENV); missing keeps the project's current one. */
  environment?: string;
  testData?: TestDataRow[];
}

export interface RunSettings {
  /** What the run config is for, e.g. "Tests tagged @smoke, no retries". */
  description?: string;
  /** The project's defaults for dashboard runs; a missing key uses the config. */
  values: RunOptionValues;
  /** Dialog items and option keys the Run dialog shows, in no particular order. */
  visible: string[];
  /** What the Run dialog's sections are filled with. */
  dialog?: DialogDefaults;
  /** When the settings were last saved (ms): newer than the dialog's remembered last run means the defaults win. */
  updatedAt?: number;
}

export const DEFAULT_RUN_SETTINGS: RunSettings = { values: {}, visible: DEFAULT_VISIBLE };

/**
 * A run config's name: its file name too, so lower case (one file per name on
 * case-insensitive disks), letters, digits, - and _.
 */
export const CONFIG_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
export const MAX_RUN_CONFIGS = 50;

/** The project's run configs (smoke, regression, …) and the one runs use. */
export interface RunConfigList {
  /** Used by Start all, Run failed and Run selected, and first in the Run dialog. */
  active: string;
  /** When the active config was last chosen (ms). */
  changedAt?: number;
  configs: { name: string; settings: RunSettings }[];
}

export class OptionError extends Error {}

/** One option's value checked against its definition; throws OptionError naming the option. */
export function checkOption(key: string, value: unknown): OptionValue {
  const o = OPTION_BY_KEY.get(key);
  if (!o) throw new OptionError(`unknown option: ${key}`);
  switch (o.kind) {
    case 'int':
    case 'ms':
      if (typeof value !== 'number' || !Number.isInteger(value) || value < (o.min ?? 0) || value > (o.max ?? Number.MAX_SAFE_INTEGER)) {
        throw new OptionError(`${o.label}: a whole number from ${o.min ?? 0} to ${o.max}`);
      }
      return value;
    case 'bool':
      if (typeof value !== 'boolean') throw new OptionError(`${o.label}: true or false`);
      return value;
    case 'choice':
      if (typeof value !== 'string' || !o.choices!.includes(value)) throw new OptionError(`${o.label}: one of ${o.choices!.join(', ')}`);
      return value;
    case 'text': {
      if (typeof value !== 'string' || !value.trim() || value.length > 500 || /[\0\r\n]/.test(value)) {
        throw new OptionError(`${o.label}: one line of text, at most 500 characters`);
      }
      if (key === 'baseURL' && !/^https?:\/\/[^\s]+$/i.test(value)) throw new OptionError('Base URL: an http:// or https:// address');
      return value.trim();
    }
  }
}

/** A map of option values, each checked. */
export function checkOptions(raw: unknown): RunOptionValues {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new OptionError('options must be an object of option names and values');
  const out: RunOptionValues = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) out[k] = checkOption(k, v);
  return out;
}

const KNOWN_ITEMS = new Set([...DIALOG_ITEMS.map((i) => i.key), ...RUN_OPTIONS.map((o) => o.key)]);

const list = (raw: unknown, name: string): string[] | undefined => {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > 500 || raw.some((x) => typeof x !== 'string' || !x || x.length > 500)) {
    throw new OptionError(`${name}: a list of names`);
  }
  const out = [...new Set(raw as string[])];
  return out.length ? out : undefined;
};

/** The dialog defaults checked; empty entries are left out. */
export function checkDialogDefaults(raw: unknown): DialogDefaults {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new OptionError('dialog must be an object');
  const r = raw as Record<string, unknown>;
  const out: DialogDefaults = {};
  const projects = list(r.projects, 'Projects');
  const tags = list(r.tags, 'Tags');
  const files = list(r.files, 'Files');
  if (projects) out.projects = projects;
  if (tags) out.tags = tags;
  if (files) out.files = files;
  if (r.grep !== undefined && r.grep !== '') {
    if (typeof r.grep !== 'string' || r.grep.length > 200) throw new OptionError('Title filter: at most 200 characters');
    try {
      new RegExp(r.grep);
    } catch {
      throw new OptionError('Title filter: not a valid regular expression');
    }
    out.grep = r.grep;
  }
  if (r.dryRun !== undefined && typeof r.dryRun !== 'boolean') throw new OptionError('Dry run: true or false');
  if (r.dryRun) out.dryRun = true;
  if (r.environment !== undefined && r.environment !== '') {
    if (typeof r.environment !== 'string' || !ENVIRONMENT_NAME.test(r.environment)) {
      throw new OptionError('Run app platform: letters, digits, dot, dash and underscore (at most 40)');
    }
    out.environment = r.environment;
  }
  if (r.testData !== undefined) {
    if (!Array.isArray(r.testData) || r.testData.length > MAX_TEST_DATA) throw new OptionError(`Test data: at most ${MAX_TEST_DATA} rows`);
    const keys = new Set<string>();
    const rows: TestDataRow[] = [];
    for (const row of r.testData as unknown[]) {
      const x = (row ?? {}) as Record<string, unknown>;
      if (typeof x.key !== 'string' || !TEST_DATA_KEY.test(x.key)) throw new OptionError('Test data: a key is not valid');
      if (keys.has(x.key)) throw new OptionError(`Test data: ${x.key} is listed twice`);
      if (typeof x.value !== 'string' || x.value.length > MAX_TEST_DATA_VALUE || x.value.includes('\0')) {
        throw new OptionError(`Test data ${x.key}: text of at most ${MAX_TEST_DATA_VALUE} characters`);
      }
      if (typeof x.enabled !== 'boolean') throw new OptionError(`Test data ${x.key}: enabled must be true or false`);
      keys.add(x.key);
      rows.push({ key: x.key, value: x.value, enabled: x.enabled });
    }
    if (rows.length) out.testData = rows;
  }
  return out;
}

export function validateRunSettings(raw: unknown): RunSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new OptionError('expected { values, visible }');
  const r = raw as Record<string, unknown>;
  const values = checkOptions(r.values);
  if (!Array.isArray(r.visible) || r.visible.some((v) => typeof v !== 'string' || !KNOWN_ITEMS.has(v))) {
    throw new OptionError('visible must list dialog items and option names');
  }
  const dialog = checkDialogDefaults(r.dialog);
  if (r.description !== undefined && (typeof r.description !== 'string' || r.description.length > 200 || /[\0\r\n]/.test(r.description))) {
    throw new OptionError('Description: one line, at most 200 characters');
  }
  const description = typeof r.description === 'string' ? r.description.trim() : '';
  return {
    ...(description && { description }),
    values,
    visible: [...new Set(r.visible as string[])],
    ...(Object.keys(dialog).length && { dialog }),
    ...(typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && { updatedAt: r.updatedAt }),
  };
}

/** A value as people read it: "30 s", "Headed", "retain-on-failure", "no limit". */
export function showOption(key: string, value: OptionValue | undefined): string {
  const o = OPTION_BY_KEY.get(key);
  if (value === undefined || !o) return 'not set';
  if (o.kind === 'bool') return value ? o.onOff![0] : o.onOff![1];
  if (o.kind === 'ms') {
    const n = value as number;
    if (n === 0) return 'none';
    return n % 1000 === 0 ? `${n / 1000} s` : `${n} ms`;
  }
  if (key === 'maxFailures' && value === 0) return 'no limit';
  if (key === 'slowMo' && value === 0) return 'off';
  return String(value);
}

/**
 * The Playwright flags, wrapper overrides and slow motion for a run's options.
 * `config` and `use` go to the wrapper config through PW_DASHBOARD_OVERRIDES.
 */
export function applyOptions(values: RunOptionValues): {
  args: string[];
  config: Record<string, OptionValue>;
  use: Record<string, OptionValue>;
  slowMo?: number;
  liveView?: boolean;
} {
  const args: string[] = [];
  const config: Record<string, OptionValue> = {};
  const use: Record<string, OptionValue> = {};
  let slowMo: number | undefined;
  let liveView = false;
  for (const o of RUN_OPTIONS) {
    const v = values[o.key];
    if (v === undefined) continue;
    if (o.apply === 'slowMo') slowMo = v as number;
    else if (o.apply === 'liveView') liveView = v === true;
    else if (o.apply === 'config') config[o.key] = v;
    else if (o.apply === 'use') use[o.key] = v;
    else if (o.key === 'headed') {
      // --headed turns the window on; "Headless" over a headed config needs use.headless.
      if (v) args.push('--headed');
      else use.headless = true;
    } else {
      const flag = o.key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      args.push(`--${flag}=${v}`);
    }
  }
  return { args, config, use, ...(slowMo ? { slowMo } : {}), ...(liveView ? { liveView } : {}) };
}
