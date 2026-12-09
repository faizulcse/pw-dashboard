import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { ProjectInfo } from '../shared/api';

const CONFIG_NAMES = ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs'].map((ext) => `playwright.config.${ext}`);

export interface Project extends ProjectInfo {
  /** Absolute path to the project's own @playwright/test cli.js. */
  cli: string;
  /** Per-project folder for runs and discovery, under the data dir. */
  dataDir: string;
}

export class ProjectError extends Error {}

export function resolveProject(dirArg: string, configArg: string | undefined, dataRoot: string): Project {
  const dir = fs.realpathSync(path.resolve(dirArg));
  if (!fs.statSync(dir).isDirectory()) throw new ProjectError(`${dir} is not a folder`);

  let configFile: string | undefined;
  if (configArg) {
    configFile = path.resolve(dir, configArg);
    if (!fs.existsSync(configFile)) throw new ProjectError(`config not found: ${configFile}`);
  } else {
    configFile = CONFIG_NAMES.map((n) => path.join(dir, n)).find((f) => fs.existsSync(f));
    if (!configFile) throw new ProjectError(`no playwright.config.* in ${dir} (pass --config)`);
  }
  if (path.dirname(configFile) !== dir) {
    throw new ProjectError('the config file must be in the project folder (pass that folder as --project)');
  }

  // Use the project's own Playwright, never a copy of ours.
  const require = createRequire(path.join(dir, 'noop.js'));
  let cli: string;
  let playwrightVersion = 'unknown';
  try {
    const pkg = require.resolve('@playwright/test/package.json');
    cli = path.join(path.dirname(pkg), 'cli.js');
    playwrightVersion = (JSON.parse(fs.readFileSync(pkg, 'utf8')) as { version: string }).version;
  } catch {
    throw new ProjectError(`@playwright/test is not installed for ${dir} (run npm install there)`);
  }
  if (!fs.existsSync(cli)) throw new ProjectError(`Playwright CLI not found at ${cli}`);

  const name = path.basename(dir);
  const hash = crypto.createHash('sha256').update(dir).digest('hex').slice(0, 8);
  const dataDir = path.join(dataRoot, 'projects', `${name.replace(/[^\w.-]/g, '_')}-${hash}`);
  fs.mkdirSync(path.join(dataDir, 'runs'), { recursive: true });

  return { dir, name, configFile, cli, playwrightVersion, nodeVersion: process.version, dataDir };
}

export function defaultDataRoot(): string {
  return process.env.PW_MONITOR_DATA_DIR ?? path.join(os.homedir(), '.pw-monitor');
}
