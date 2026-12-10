/**
 * The project the dashboard works on, and switching to another one.
 *
 * Every project has its own data folder (runs, discovery). Switching is
 * allowed only while no run is in progress; the new project's runs are
 * recovered (a run left going is re-attached) and its tests discovered.
 * Clients subscribe to the workspace, not to a project's run manager, so a
 * switch does not break their event stream.
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Discovery, FolderListing, RecentProject } from '../shared/api';
import type { MonitorEvent } from '../shared/events';
import { discover } from './discovery';
import { CONFIG_FILE, ProjectError, resolveProject, type Project } from './project';
import { ConflictError, RunManager, type RunManagerEvents } from './runner';
import { remoteOf } from './remote';
import { RunStore } from './store';

const MAX_ENTRIES = 500;
const SKIP_DIRS = new Set(['node_modules', 'Library', 'Applications', 'test-results', 'playwright-report', 'dist', 'build']);

export class Workspace extends EventEmitter<RunManagerEvents> {
  /** Unset until a project is opened (first start without a saved project). */
  manager!: RunManager;
  discovery?: Discovery;
  private discovering: Promise<Discovery> | null = null;
  private forward: { [K in keyof RunManagerEvents]: (...a: RunManagerEvents[K]) => void } = {
    status: (s) => this.emit('status', s),
    event: (id, e: MonitorEvent) => this.emit('event', id, e),
    log: (id, t) => this.emit('log', id, t),
  };

  constructor(
    readonly dataRoot: string,
    readonly reporterPath: string,
  ) {
    super();
    // One listener set per open dashboard tab.
    this.setMaxListeners(200);
  }

  /** A project is open. */
  get ready(): boolean {
    return !!this.manager;
  }

  get project(): Project {
    if (!this.manager) throw new ProjectError('no project is open yet');
    return this.manager.project;
  }

  /**
   * Opens the most recently used project that still opens. Returns it, or
   * undefined when there is none (the dashboard then asks for one).
   */
  openLast(): Project | undefined {
    for (const p of this.recent()) {
      try {
        return this.open(p.dir, path.basename(p.configFile));
      } catch (e) {
        console.error(`[pw-dashboard] could not reopen ${p.dir}: ${(e as Error).message}`);
      }
    }
    return undefined;
  }

  /** Opens a project. Throws ProjectError (bad folder) or ConflictError (run in progress). */
  open(dir: string, config?: string): Project {
    if (this.manager && this.manager.status().phase !== 'idle') {
      throw new ConflictError('a run is in progress: stop it before switching projects');
    }
    const project = resolveProject(dir, config, this.dataRoot);
    if (this.manager) {
      this.manager.off('status', this.forward.status);
      this.manager.off('event', this.forward.event);
      this.manager.off('log', this.forward.log);
    }
    const manager = new RunManager(project, new RunStore(project.dataDir), this.reporterPath);
    manager.on('status', this.forward.status);
    manager.on('event', this.forward.event);
    manager.on('log', this.forward.log);
    this.manager = manager;
    this.discovery = undefined;
    this.discovering = null;
    manager.recover();
    this.remember(project);
    this.emit('status', manager.status());
    this.refresh().catch((e: Error) => console.error(`[pw-dashboard] discovery failed for ${project.dir}: ${e.message}`));
    return project;
  }

  refresh(): Promise<Discovery> {
    if (this.discovering) return this.discovering;
    const manager = this.manager;
    const run = discover(manager.project, this.reporterPath)
      .then((d) => {
        if (this.manager !== manager) return d; // switched meanwhile
        this.discovery = d;
        manager.discoveryInfo = { at: d.at, tests: d.tests.length };
        return d;
      })
      .catch((e: Error) => {
        if (this.manager === manager) {
          manager.discoveryInfo = { at: Date.now(), tests: 0, error: e.message };
          if (this.discovery) this.discovery = { ...this.discovery, error: e.message };
        }
        throw e;
      })
      .finally(() => {
        if (this.discovering === run) this.discovering = null;
        if (this.manager === manager) manager.emit('status', manager.status());
      });
    this.discovering = run;
    return run;
  }

  private remember(project: Project): void {
    const entry: RecentProject = {
      dir: project.dir,
      configFile: project.configFile,
      name: project.name,
      lastUsed: Date.now(),
    };
    try {
      fs.writeFileSync(path.join(project.dataDir, 'project.json'), `${JSON.stringify(entry, null, 2)}\n`);
    } catch {
      // only the recent list suffers
    }
  }

  /** Projects opened before, most recent first; folders that are gone are left out. */
  recent(): RecentProject[] {
    const root = path.join(this.dataRoot, 'projects');
    let names: string[] = [];
    try {
      names = fs.readdirSync(root);
    } catch {
      return [];
    }
    const out: RecentProject[] = [];
    for (const n of names) {
      try {
        const p = JSON.parse(fs.readFileSync(path.join(root, n, 'project.json'), 'utf8')) as RecentProject;
        if (fs.existsSync(p.configFile)) out.push({ ...p, remote: remoteOf(this.dataRoot, p.dir) });
      } catch {
        // not a project folder, or an older one without project.json
      }
    }
    return out.sort((a, b) => b.lastUsed - a.lastUsed).slice(0, 20);
  }
}

/**
 * Lists the sub-folders of `dir` (folder names only, never file contents) and
 * the Playwright config files in it, for the folder picker. Sub-folders are
 * listed inside the user's home folder only; hidden folders and dependency /
 * output folders are left out.
 */
export function listFolder(dirArg: string | undefined): FolderListing {
  const home = fs.realpathSync(os.homedir());
  const wanted = dirArg ? path.resolve(dirArg) : home;
  if (!fs.existsSync(wanted)) throw new ProjectError(`${wanted} does not exist`);
  const dir = fs.realpathSync(wanted);
  if (!fs.statSync(dir).isDirectory()) throw new ProjectError(`${dir} is not a folder`);

  const items = fs.readdirSync(dir, { withFileTypes: true });
  const configs = items.filter((e) => e.isFile() && CONFIG_FILE.test(e.name)).map((e) => e.name).sort();
  // Config names are listed for any folder (to choose one); sub-folders only inside home.
  const insideHome = dir === home || dir.startsWith(home + path.sep);
  if (!insideHome) return { path: dir, home, configs, folders: [], outsideHome: true };
  const folders = items
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
    .slice(0, MAX_ENTRIES)
    .map((e) => {
      const full = path.join(dir, e.name);
      let hasConfig = false;
      try {
        hasConfig = fs.readdirSync(full).some((n) => CONFIG_FILE.test(n));
      } catch {
        // unreadable folder
      }
      return { name: e.name, path: full, hasConfig };
    })
    .sort((a, b) => Number(b.hasConfig) - Number(a.hasConfig) || a.name.localeCompare(b.name));
  return { path: dir, parent: dir === home ? undefined : path.dirname(dir), home, configs, folders };
}
