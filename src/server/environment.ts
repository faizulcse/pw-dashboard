/**
 * The environment a run gets when the dashboard does not set one: ENVIRONMENT
 * or TEST_ENV from the server's own environment (runs inherit it), then from
 * the project's .env file, then the config's metadata. Only plain names are
 * returned; any other value stays on the server.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ENVIRONMENT_NAME, type Discovery, type EnvironmentInfo } from '../shared/api';
import { environmentOf } from '../shared/run-state';

const VARIABLES = ['ENVIRONMENT', 'TEST_ENV'] as const;

function readDotEnv(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, '.env'), 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?(ENVIRONMENT|TEST_ENV)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    const q = /^(['"])(.*)\1/.exec(v);
    v = q ? q[2] : v.replace(/\s+#.*$/, '').trim();
    out[m[1]] = v;
  }
  return out;
}

function info(value: string, variable: string, source: EnvironmentInfo['source']): EnvironmentInfo {
  return ENVIRONMENT_NAME.test(value)
    ? { value, variable, source }
    : { variable, source, unshown: `${variable} is set in the ${source}, but it is not a plain name, so it is not shown.` };
}

export function currentEnvironment(projectDir: string, discovery?: Discovery): EnvironmentInfo {
  for (const v of VARIABLES) {
    const value = process.env[v];
    if (value) return info(value, v, 'server environment');
  }
  const dotEnv = readDotEnv(projectDir);
  for (const v of VARIABLES) if (dotEnv[v]) return info(dotEnv[v], v, '.env file');
  const meta = discovery && environmentOf(discovery.config);
  if (meta) {
    const key = ['testEnv', 'environment', 'env', 'ENVIRONMENT'].find((k) => discovery!.config.metadata[k] !== undefined)!;
    return info(meta, key, 'config metadata');
  }
  return {};
}
