/**
 * The terminal command equivalent to a Run dialog choice, shown in the
 * dialog with a Copy button. Built from the validated run, so it matches
 * what the dashboard starts (without pw-dashboard's reporter wrapper).
 */
import path from 'node:path';
import { TEST_DATA_ENV } from '../shared/api';
import { RUN_OPTIONS, showOption } from '../shared/run-settings';
import type { FileEnvChoice } from './envfile';
import { OTP_ENV } from '../shared/otp';
import type { ValidatedRun } from './validate';

const DEFAULT_CONFIG = /^playwright\.config\.(ts|js|mjs|cjs|mts|cts)$/;
export const MASKED = '•••';

/** POSIX shell quoting: plain when safe, else single quotes. */
export function shellQuote(s: string): string {
  if (s === '') return "''";
  if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export interface RunCommand {
  command: string;
  /** How many values are masked in `command` (a copy with reveal shows them). */
  secrets: number;
  /** Options this run gets that a terminal run does not (set by the dashboard's wrapper config), e.g. "Video: on". */
  dashboardOnly: string[];
}

/**
 * @param run the validated run (args, env, request)
 * @param picked the Run dialog's .env choices with their resolved values, and the chosen .env file
 * @param reveal include secret values instead of masking them
 */
export function runCommand(
  run: ValidatedRun,
  picked: { env: Record<string, string>; choices: FileEnvChoice[]; file?: { name: string; env: Record<string, string> } },
  project: { dir: string; configFile: string },
  reveal: boolean,
): RunCommand {
  // name -> [value, secret]; later entries win, in the order the server applies them.
  const vars = new Map<string, [string, boolean]>();
  // .env is loaded by the project itself; another chosen file's variables are set one by one.
  if (picked.file && picked.file.name !== '.env') for (const [k, v] of Object.entries(picked.file.env)) vars.set(k, [v, true]);
  for (const c of picked.choices) {
    // .env is loaded by the project itself: a ticked one needs nothing, unless the chosen file set it.
    if (!c.include) vars.set(c.key, ['', false]);
    else if (c.file !== '.env' || vars.has(c.key)) vars.set(c.key, [picked.env[c.key] ?? '', true]);
  }
  for (const k of run.request.envKeys ?? []) vars.set(k, [run.env[k] ?? '', true]);
  // Test data is not secret: shown as it is.
  if (run.env[TEST_DATA_ENV] !== undefined) vars.set(TEST_DATA_ENV, [run.env[TEST_DATA_ENV], false]);
  if (run.env[OTP_ENV] !== undefined) vars.set(OTP_ENV, [run.env[OTP_ENV], false]);
  if (run.request.environment) {
    vars.set('TEST_ENV', [run.request.environment, false]);
    vars.set('ENVIRONMENT', [run.request.environment, false]);
  }

  let secrets = 0;
  const assignments = [...vars].map(([k, [v, secret]]) => {
    if (secret && v !== '' && !reveal) {
      secrets++;
      return `${k}=${MASKED}`;
    }
    return `${k}=${shellQuote(v)}`;
  });

  const config = path.relative(project.dir, project.configFile);
  const configArgs = DEFAULT_CONFIG.test(config) ? [] : ['-c', config];
  const command = [...assignments, 'npx', 'playwright', 'test', ...configArgs, ...run.args].map((p, i) =>
    i < assignments.length || ['npx', 'playwright', 'test'].includes(p) ? p : shellQuote(p),
  );
  const options = run.request.options ?? {};
  const dashboardOnly = RUN_OPTIONS.filter(
    (o) => options[o.key] !== undefined && (o.apply !== 'cli' || (o.key === 'headed' && options[o.key] === false)),
  ).map((o) => `${o.label.replace(/ \(ms\)$/, '')}: ${showOption(o.key, options[o.key])}`);
  return { command: command.join(' '), secrets, dashboardOnly };
}
