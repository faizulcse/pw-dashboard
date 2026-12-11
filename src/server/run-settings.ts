/**
 * The project's run configs: named Run settings (default, smoke, regression, …),
 * one file each in <data dir>/run-configs/<name>.json, and which one runs use,
 * in <data dir>/run-configs.json. Created on first use from the single
 * run-settings.json of earlier versions, with a few starters.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  CONFIG_NAME,
  DEFAULT_RUN_SETTINGS,
  MAX_RUN_CONFIGS,
  OptionError,
  validateRunSettings,
  type RunConfigList,
  type RunSettings,
} from '../shared/run-settings';
import type { Project } from './project';

const DIR = 'run-configs';
const INDEX = 'run-configs.json';
const LEGACY = 'run-settings.json';

/** Starters for a project with no run configs yet; each can be changed or deleted. */
const STARTERS: Record<string, RunSettings> = {
  smoke: {
    description: 'Quick check of the main paths: tests tagged @smoke, no retries.',
    values: { retries: 0 },
    visible: DEFAULT_RUN_SETTINGS.visible,
    dialog: { tags: ['@smoke'] },
  },
  sanity: {
    description: 'Tests tagged @sanity, no retries.',
    values: { retries: 0 },
    visible: DEFAULT_RUN_SETTINGS.visible,
    dialog: { tags: ['@sanity'] },
  },
  regression: {
    description: 'Tests tagged @regression, one retry, trace on the retry.',
    values: { retries: 1, trace: 'on-first-retry' },
    visible: DEFAULT_RUN_SETTINGS.visible,
    dialog: { tags: ['@regression'] },
  },
  parallel: {
    description: 'Every test in parallel, inside files too.',
    values: { fullyParallel: true },
    visible: DEFAULT_RUN_SETTINGS.visible,
  },
};

const dirOf = (project: Project) => path.join(project.dataDir, DIR);
const fileOf = (project: Project, name: string) => path.join(dirOf(project), `${name}.json`);

function writeJson(file: string, value: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

function checkName(name: string): void {
  if (!CONFIG_NAME.test(name)) throw new OptionError('A config name uses lower-case letters, digits, - and _ (at most 40), and starts with a letter or digit');
}

/** Creates the folder the first time: default (from the earlier single file) and the starters. */
function ensure(project: Project): void {
  const dir = dirOf(project);
  if (fs.existsSync(dir)) return;
  let legacy = DEFAULT_RUN_SETTINGS;
  try {
    legacy = validateRunSettings(JSON.parse(fs.readFileSync(path.join(project.dataDir, LEGACY), 'utf8')));
  } catch {
    // none saved by an earlier version
  }
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  writeJson(fileOf(project, 'default'), { description: "The project's usual run.", ...legacy, updatedAt: now });
  for (const [name, settings] of Object.entries(STARTERS)) writeJson(fileOf(project, name), { ...settings, updatedAt: now });
  writeJson(path.join(project.dataDir, INDEX), { active: 'default', changedAt: now });
}

function names(project: Project): string[] {
  return fs
    .readdirSync(dirOf(project))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5))
    .filter((n) => CONFIG_NAME.test(n))
    .sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : a.localeCompare(b)));
}

function readOne(project: Project, name: string): RunSettings | undefined {
  try {
    return validateRunSettings(JSON.parse(fs.readFileSync(fileOf(project, name), 'utf8')));
  } catch {
    return undefined;
  }
}

/** The active config's name and when it was chosen (an unknown or deleted one falls back to the first). */
function activeOf(project: Project, list: string[]): { active: string; changedAt?: number } {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(project.dataDir, INDEX), 'utf8')) as { active?: unknown; changedAt?: unknown };
    const changedAt = typeof raw.changedAt === 'number' ? raw.changedAt : undefined;
    if (typeof raw.active === 'string' && list.includes(raw.active)) return { active: raw.active, changedAt };
    return { active: list[0] ?? 'default', changedAt };
  } catch {
    return { active: list[0] ?? 'default' };
  }
}

export function listRunConfigs(project: Project): RunConfigList {
  ensure(project);
  const configs = names(project).flatMap((name) => {
    const settings = readOne(project, name);
    return settings ? [{ name, settings }] : [];
  });
  if (!configs.length) configs.push({ name: 'default', settings: DEFAULT_RUN_SETTINGS });
  return { ...activeOf(project, configs.map((c) => c.name)), configs };
}

/** One config's settings (the active one when no name is given); undefined for an unknown name. */
export function readRunSettings(project: Project, name?: string): RunSettings | undefined {
  const list = listRunConfigs(project);
  return list.configs.find((c) => c.name === (name ?? list.active))?.settings;
}

/** Creates or replaces a config, stamped with the time (the Run dialog compares it with its remembered last run). */
export function writeRunConfig(project: Project, name: string, settings: RunSettings): void {
  checkName(name);
  ensure(project);
  const exists = fs.existsSync(fileOf(project, name));
  if (!exists && names(project).length >= MAX_RUN_CONFIGS) throw new OptionError(`At most ${MAX_RUN_CONFIGS} run configs`);
  writeJson(fileOf(project, name), { ...settings, updatedAt: Date.now() });
}

export function deleteRunConfig(project: Project, name: string): void {
  checkName(name);
  ensure(project);
  const list = names(project);
  if (!list.includes(name)) throw new OptionError(`No run config named ${name}`);
  if (list.length === 1) throw new OptionError('The last run config cannot be deleted');
  const { active } = activeOf(project, list);
  fs.rmSync(fileOf(project, name));
  if (active === name) {
    const rest = list.filter((n) => n !== name);
    writeJson(path.join(project.dataDir, INDEX), { active: rest.includes('default') ? 'default' : rest[0], changedAt: Date.now() });
  }
}

export function renameRunConfig(project: Project, name: string, to: string): void {
  checkName(name);
  checkName(to);
  ensure(project);
  const list = names(project);
  if (!list.includes(name)) throw new OptionError(`No run config named ${name}`);
  if (name === to) return;
  if (list.includes(to)) throw new OptionError(`A run config named ${to} already exists`);
  const { active } = activeOf(project, list);
  fs.renameSync(fileOf(project, name), fileOf(project, to));
  if (active === name) writeJson(path.join(project.dataDir, INDEX), { active: to, changedAt: Date.now() });
}

export function activateRunConfig(project: Project, name: string): void {
  checkName(name);
  ensure(project);
  if (!names(project).includes(name)) throw new OptionError(`No run config named ${name}`);
  writeJson(path.join(project.dataDir, INDEX), { active: name, changedAt: Date.now() });
}
