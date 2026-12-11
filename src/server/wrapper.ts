/**
 * The temporary config that adds the pw-dashboard reporter to a run without
 * editing the project's config. It sits next to the project's config
 * (Playwright resolves testDir, globalSetup, ... relative to the config
 * file), imports it, and changes only:
 *
 * - outputDir: a folder of this run, so runs never overwrite each other's
 *   screenshots, videos and traces;
 * - reporters: the project's reporters are kept; an html reporter writes to
 *   this run's folder (one is added if the project has none); the pw-dashboard
 *   reporter is appended;
 * - slow motion: when the run asks for it (PW_DASHBOARD_SLOW_MO), every
 *   project's launchOptions.slowMo, over what the config sets;
 * - Live view (PW_DASHBOARD_LIVE_VIEW): every Chromium-based project's browser
 *   gets --remote-debugging-port=0 (a random port on 127.0.0.1) and a marker
 *   naming the run and the worker, so the dashboard can find it and stream
 *   its page;
 * - Run settings / Run dialog options without a CLI flag (PW_DASHBOARD_OVERRIDES):
 *   config keys on the config (fullyParallel and ignoreSnapshots on every
 *   project too), `use` keys in the config's and every project's `use`.
 *
 * It is listed in .git/info/exclude (never .gitignore) and removed when the
 * run ends.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project';

export const WRAPPER_NAME = '.pw-dashboard.config.ts';

export function wrapperPath(project: Project): string {
  return path.join(project.dir, WRAPPER_NAME);
}

export function writeWrapper(project: Project, runOutputDir: string, reportDir: string, reporterPath: string): string {
  const base = path.basename(project.configFile);
  const importPath = /\.(ts|js)$/.test(base) ? `./${base.replace(/\.(ts|js)$/, '')}` : `./${base}`;
  const file = wrapperPath(project);
  const source = `// Written by pw-dashboard for one test run and removed when the run ends.
// Do not edit or commit. Your own config is ${base}.
import base from ${JSON.stringify(importPath)};

const RUN_OUTPUT = ${JSON.stringify(runOutputDir)};
const RUN_REPORT = ${JSON.stringify(reportDir)};
const MONITOR_REPORTER = ${JSON.stringify(reporterPath)};

const config = (base as any).default ?? base;
const list = (r: any): any[] =>
  r === undefined ? [['list']] : typeof r === 'string' ? [[r]] : r.map((e: any) => (typeof e === 'string' ? [e] : e));
const reporters = list(config.reporter).map((r: any[]) =>
  r[0] === 'html' ? ['html', { ...(r[1] ?? {}), outputFolder: RUN_REPORT, open: 'never' }] : r,
);
if (!reporters.some((r: any[]) => r[0] === 'html')) reporters.push(['html', { outputFolder: RUN_REPORT, open: 'never' }]);

// Slow motion chosen in the dashboard (the runner and every worker read it: they share the env).
const SLOW_MO = Number(process.env.PW_DASHBOARD_SLOW_MO) || 0;
const slow = (use: any) => (SLOW_MO ? { ...use, launchOptions: { ...use?.launchOptions, slowMo: SLOW_MO } } : use);

// Options chosen in Run settings or the Run dialog that have no CLI flag.
let OVERRIDES: { config?: Record<string, unknown>; use?: Record<string, unknown> } = {};
try {
  OVERRIDES = JSON.parse(process.env.PW_DASHBOARD_OVERRIDES || '{}');
} catch {
  // not set by the dashboard: no overrides
}
const CONFIG_O = OVERRIDES.config ?? {};
const USE_O = OVERRIDES.use ?? {};
const PROJECT_O = Object.fromEntries(Object.entries(CONFIG_O).filter(([k]) => k === 'fullyParallel' || k === 'ignoreSnapshots'));
// Live view: the config is loaded again in every worker, where TEST_WORKER_INDEX names the worker.
const LIVE = process.env.PW_DASHBOARD_LIVE_VIEW === '1';
const LIVE_MARK = \`--pw-dashboard-live=\${process.env.PW_DASHBOARD_RUN_ID}.\${process.env.TEST_WORKER_INDEX ?? 'main'}\`;
// \`use\` is a project's, \`inherited\` the config's; Playwright takes launchOptions whole from the nearer one.
const live = (use: any, inherited?: any) => {
  const merged = { ...inherited, ...use };
  const browser = merged.browserName ?? merged.defaultBrowserType ?? 'chromium';
  if (!LIVE || browser !== 'chromium') return use;
  const launch = merged.launchOptions ?? {};
  return { ...use, launchOptions: { ...launch, args: [...(launch.args ?? []), '--remote-debugging-port=0', LIVE_MARK] } };
};

const tunesUse = SLOW_MO > 0 || Object.keys(USE_O).length > 0 || LIVE;
const tune = (use: any) => slow(Object.keys(USE_O).length ? { ...use, ...USE_O } : use);
const configUse = tune(config.use);

export default {
  ...config,
  ...CONFIG_O,
  outputDir: RUN_OUTPUT,
  ...(tunesUse ? { use: config.projects ? configUse : live(configUse) } : {}),
  ...(config.projects
    ? {
        projects: config.projects.map(({ outputDir, ...p }: any) => ({
          ...p,
          ...PROJECT_O,
          ...(tunesUse ? { use: live(tune(p.use), configUse) } : {}),
        })),
      }
    : {}),
  reporter: [...reporters, [MONITOR_REPORTER]],
};
`;
  fs.writeFileSync(file, source);
  excludeFromGit(project.dir);
  return file;
}

export function removeWrapper(project: Project): void {
  fs.rmSync(wrapperPath(project), { force: true });
}

/** Adds the wrapper to .git/info/exclude of the repository holding the project, once. */
function excludeFromGit(dir: string): void {
  let current = dir;
  for (;;) {
    const git = path.join(current, '.git');
    if (fs.existsSync(git) && fs.statSync(git).isDirectory()) {
      const rel = path.relative(current, path.join(dir, WRAPPER_NAME)).split(path.sep).join('/');
      const exclude = path.join(git, 'info', 'exclude');
      try {
        const text = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
        if (!text.split('\n').includes(`/${rel}`)) {
          fs.mkdirSync(path.dirname(exclude), { recursive: true });
          fs.appendFileSync(exclude, `${text && !text.endsWith('\n') ? '\n' : ''}# pw-dashboard temporary run config\n/${rel}\n`);
        }
      } catch {
        // Not fatal: the file is removed after the run anyway.
      }
      return;
    }
    const parent = path.dirname(current);
    if (parent === current) return;
    current = parent;
  }
}
