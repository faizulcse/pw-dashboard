/**
 * The project's Run settings (defaults for dashboard runs and which options
 * the Run dialog shows), kept in <data dir>/run-settings.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_RUN_SETTINGS, validateRunSettings, type RunSettings } from '../shared/run-settings';
import type { Project } from './project';

const FILE = 'run-settings.json';

export function readRunSettings(project: Project): RunSettings {
  try {
    return validateRunSettings(JSON.parse(fs.readFileSync(path.join(project.dataDir, FILE), 'utf8')));
  } catch {
    // none saved yet, or written by another version: the defaults
    return DEFAULT_RUN_SETTINGS;
  }
}

/** Saves the settings, stamped with the time (the Run dialog compares it with its remembered last run). */
export function writeRunSettings(project: Project, settings: RunSettings): RunSettings {
  const file = path.join(project.dataDir, FILE);
  const tmp = `${file}.tmp`;
  const stamped = { ...settings, updatedAt: Date.now() };
  fs.writeFileSync(tmp, `${JSON.stringify(stamped, null, 2)}\n`);
  fs.renameSync(tmp, file);
  return stamped;
}
