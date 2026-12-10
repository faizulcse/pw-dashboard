import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { ProjectInfo } from '../shared/api';

const CONFIG_NAMES = ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs'].map((ext) => `playwright.config.${ext}`);
/** playwright.config.ts and variants such as playwright.ci.config.ts. */
export const CONFIG_FILE = /^playwright(\.[\w-]+)*\.config\.[cm]?[jt]s$/;

export interface Project extends ProjectInfo {
  /** Absolute path to the project's own @playwright/test cli.js. */
  cli: string;
  /** Per-project folder for runs and discovery, under the data dir. */
  dataDir: string;
}

export class ProjectError extends Error {}

export function resolveProject(dirArg: string, configArg: string | undefined, dataRoot: string): Project {
  const wanted = path.resolve(dirArg.replace(/^~(?=$|\/)/, os.homedir()));
  if (!fs.existsSync(wanted)) throw new ProjectError(`${wanted} does not exist`);
  const dir = fs.realpathSync(wanted);
  if (!fs.statSync(dir).isDirectory()) throw new ProjectError(`${dir} is not a folder`);

  let configFile: string | undefined;
  if (configArg) {
    configFile = path.resolve(dir, configArg);
    if (!fs.existsSync(configFile)) throw new ProjectError(`config not found: ${configFile}`);
  } else {
    configFile =
      CONFIG_NAMES.map((n) => path.join(dir, n)).find((f) => fs.existsSync(f)) ??
      fs.readdirSync(dir).sort().filter((n) => CONFIG_FILE.test(n)).map((n) => path.join(dir, n))[0];
    if (!configFile) throw new ProjectError(`no playwright.config.* in ${dir}`);
  }
  if (path.dirname(configFile) !== dir) {
    throw new ProjectError('the config file must be in the project folder');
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
  return process.env.PW_DASHBOARD_DATA_DIR ?? path.join(os.homedir(), '.pw-dashboard');
}
