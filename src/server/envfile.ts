/**
 * The project's .env files, as Environment variables in the dashboard.
 *
 * Projects load `.env` themselves (process.loadEnvFile or dotenv), so runs
 * from the dashboard and from a terminal both use it. Editing keeps the
 * file as it is: comments, blank lines, order and `export` prefixes stay;
 * a changed variable is rewritten in place, a new one is appended.
 *
 * Values leave the server only when asked for one (Reveal / Edit). They are
 * never logged.
 *
 * The folder holding the .env files is the project folder unless another one is
 * chosen (kept in the project's dashboard data, env-folder.json); it must be
 * inside the project's repository (or the project folder when it has none).
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENV_KEY, reservedEnvKey } from '../shared/api';

export const ENV_FILE = /^\.env(\.[A-Za-z0-9_.-]{1,40})?$/;
export const MAX_FILE_VALUE = 8000;

export class EnvFileError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

interface Line {
  /** The text of the entry (several lines for a multi-line quoted value). */
  raw: string;
  key?: string;
  value?: string;
  exported?: boolean;
}

/** Why a variable cannot be set here (ENVIRONMENT and TEST_ENV can). */
export function blockedKey(key: string): string | undefined {
  const k = key.toUpperCase();
  if (k === 'ENVIRONMENT' || k === 'TEST_ENV') return undefined;
  return reservedEnvKey(key);
}

/** Parses dotenv text into lines; quoted values may span lines. */
export function parse(text: string): Line[] {
  const src = text.replace(/\r\n/g, '\n').split('\n');
  if (src.length && src[src.length - 1] === '') src.pop();
  const out: Line[] = [];
  for (let i = 0; i < src.length; i++) {
    const m = /^(\s*)(export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s?(.*)$/.exec(src[i]);
    if (!m) {
      out.push({ raw: src[i] });
      continue;
    }
    let rest = m[4];
    let raw = src[i];
    let value: string;
    const q = rest.trimStart()[0];
    if (q === '"' || q === "'" || q === '`') {
      rest = rest.trimStart();
      let body = rest.slice(1);
      let end = body.indexOf(q);
      // Multi-line: keep reading until the closing quote.
      while (end < 0 && i + 1 < src.length) {
        i++;
        raw += `\n${src[i]}`;
        body += `\n${src[i]}`;
        end = body.indexOf(q);
      }
      value = end < 0 ? body : body.slice(0, end);
      if (q === '"') value = value.replace(/\\n/g, '\n');
    } else {
      value = rest.replace(/\s+#.*$/, '').trim();
    }
    out.push({ raw, key: m[3], value, exported: !!m[2] });
  }
  return out;
}

/** KEY=value with the quoting the value needs; throws when no quoting can hold it. */
export function encode(key: string, value: string, exported = false): string {
  const prefix = `${exported ? 'export ' : ''}${key}=`;
  if (/^[^\s#'"`\\]*$/.test(value)) return prefix + value;
  if (!value.includes('\n')) {
    if (!value.includes("'")) return `${prefix}'${value}'`;
    if (!value.includes('"') && !value.includes('\\n')) return `${prefix}"${value}"`;
    if (!value.includes('`')) return `${prefix}\`${value}\``;
  } else {
    if (!value.includes('"') && !value.includes('\\n')) return `${prefix}"${value.replace(/\n/g, '\\n')}"`;
    if (!value.includes("'")) return `${prefix}'${value}'`;
    if (!value.includes('`')) return `${prefix}\`${value}\``;
  }
  throw new EnvFileError('This value contains every kind of quote and cannot be written to a .env file.');
}

function git(dir: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    execFile('git', ['-C', dir, ...args], { timeout: 5000 }, (e) => {
      const code = (e as { code?: unknown } | null)?.code;
      resolve(!e ? 0 : typeof code === 'number' ? code : 128);
    });
  });
}

export interface EnvFileView {
  dir: string;
  /** The env folder relative to the project folder ('' when it is the project folder). */
  folder: string;
  file: string;
  exists: boolean;
  files: string[];
  /** null: the folder is not in a git repository. */
  git: { ignored: boolean; tracked: boolean } | null;
  entries: EnvEntry[];
}

export interface EnvEntry {
  key: string;
  length: number;
  blocked?: string;
  /** Shown in the Run dialog; null: cannot be (ENVIRONMENT has its own row, blocked names). */
  run: boolean | null;
}

/** A variable picked in the Run dialog: from which file, and whether the run gets it. */
export interface FileEnvChoice {
  file: string;
  key: string;
  include: boolean;
}

export const MAX_FILE_ENV = 100;

/** Variables with their own place in the Run dialog, or that cannot be set. */
function runnable(key: string): boolean {
  const k = key.toUpperCase();
  return k !== 'ENVIRONMENT' && k !== 'TEST_ENV' && !blockedKey(key);
}

/** A folder that holds .env files, offered as the env folder. */
export interface EnvFolderSuggestion {
  folder: string;
  files: string[];
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'test-results', 'playwright-report', 'blob-report', '.next', '.turbo', '.cache']);

export class EnvFiles {
  constructor(
    private readonly projectDir: () => string,
    /** The project's dashboard data folder (the Run column is kept there, not in the .env file). */
    private readonly dataDir: () => string,
    /** The folder the env folder must stay in: the project's repository, or the project folder. */
    private readonly boundary: () => string,
  ) {}

  private get folderFile(): string {
    return path.join(this.dataDir(), 'env-folder.json');
  }

  /** The chosen env folder relative to the project folder ('' = the project folder). */
  private folderRel(): string {
    try {
      const raw = JSON.parse(fs.readFileSync(this.folderFile, 'utf8')) as { folder?: unknown };
      if (typeof raw.folder === 'string' && raw.folder && this.checkFolder(raw.folder)) return raw.folder;
    } catch {
      // not chosen
    }
    return '';
  }

  /** The env folder (absolute). */
  private dir(): string {
    return path.resolve(this.projectDir(), this.folderRel());
  }

  /** The real path of a folder given relative to the project (or absolute), when it is allowed. */
  private checkFolder(folder: string): string | undefined {
    try {
      const real = fs.realpathSync(path.resolve(this.projectDir(), folder));
      if (!fs.statSync(real).isDirectory()) return undefined;
      const rel = path.relative(fs.realpathSync(this.boundary()), real);
      return rel.startsWith('..') || path.isAbsolute(rel) ? undefined : real;
    } catch {
      return undefined;
    }
  }

  /** The env folder, where it may be, and folders that already hold .env files. */
  folders(): { folder: string; dir: string; projectDir: string; boundary: string; suggestions: EnvFolderSuggestion[] } {
    const project = this.projectDir();
    const boundary = this.boundary();
    const suggestions: EnvFolderSuggestion[] = [];
    let visited = 0;
    const walk = (dir: string, depth: number) => {
      if (visited++ > 3000 || suggestions.length >= 50) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      const files = entries.filter((e) => e.isFile() && ENV_FILE.test(e.name)).map((e) => e.name).sort();
      if (files.length) suggestions.push({ folder: rel(project, dir), files });
      if (depth >= 4) return;
      for (const e of entries) if (e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth + 1);
    };
    walk(boundary, 0);
    return { folder: this.folderRel(), dir: this.dir(), projectDir: project, boundary, suggestions };
  }

  /** Chooses the env folder ('' or '.' = the project folder). */
  setFolder(body: { folder?: unknown }): void {
    if (typeof body.folder !== 'string' || body.folder.length > 1000 || body.folder.includes('\0')) throw new EnvFileError('Give a folder.');
    const wanted = body.folder.trim().replace(/^~(?=$|\/)/, process.env.HOME ?? '~');
    const real = this.checkFolder(wanted || '.');
    if (!real) throw new EnvFileError(`Choose an existing folder inside ${this.boundary()}.`);
    const folder = rel(fs.realpathSync(this.projectDir()), real);
    fs.mkdirSync(path.dirname(this.folderFile), { recursive: true });
    fs.writeFileSync(this.folderFile, `${JSON.stringify({ folder }, null, 2)}\n`);
  }

  /** Creates an empty .env file in the env folder (readable by the user only). */
  createFile(body: { file?: unknown }): void {
    const { name, full } = this.path(body.file);
    try {
      fs.writeFileSync(full, '', { mode: 0o600, flag: 'wx' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new EnvFileError(`${name} already exists.`, 409);
      throw e;
    }
  }

  /** Deletes a .env file of the env folder, and its Run column choices. */
  deleteFile(body: { file?: unknown }): void {
    const { name, full } = this.path(body.file);
    if (!fs.existsSync(full)) throw new EnvFileError(`${name} does not exist.`, 404);
    fs.unlinkSync(full);
    const s = this.runSettings();
    if (s[this.runKey(name)]) {
      delete s[this.runKey(name)];
      this.saveRunSettings(s);
    }
  }

  /** The Run column's key for a file: its name, with the env folder when it is not the project folder. */
  private runKey(name: string): string {
    const folder = this.folderRel();
    return folder ? `${folder}/${name}` : name;
  }

  private get runFile(): string {
    return path.join(this.dataDir(), 'env-run.json');
  }

  /** file -> key -> shown in the Run dialog. Missing: on for .env (the project loads it anyway), off for others. */
  private runSettings(): Record<string, Record<string, boolean>> {
    try {
      const raw = JSON.parse(fs.readFileSync(this.runFile, 'utf8')) as unknown;
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Record<string, boolean>>) : {};
    } catch {
      return {};
    }
  }

  private saveRunSettings(s: Record<string, Record<string, boolean>>): void {
    fs.mkdirSync(path.dirname(this.runFile), { recursive: true });
    fs.writeFileSync(this.runFile, `${JSON.stringify(s, null, 2)}\n`);
  }

  private runOn(settings: Record<string, Record<string, boolean>>, file: string, key: string): boolean | null {
    if (!runnable(key)) return null;
    return settings[this.runKey(file)]?.[key] ?? file === '.env';
  }

  private moveRunSetting(file: string, from: string, to: string | undefined): void {
    const s = this.runSettings();
    const f = s[this.runKey(file)];
    if (!f || !(from in f)) return;
    const v = f[from];
    delete f[from];
    if (to) f[to] = v;
    this.saveRunSettings(s);
  }

  /** Turns a variable's Run column on or off. */
  setRun(body: { file?: unknown; key?: unknown; run?: unknown }): void {
    const { name, full } = this.path(body.file);
    const key = String(body.key);
    if (!this.read(full).some((l) => l.key === key)) throw new EnvFileError(`${key} is not in this file.`, 404);
    if (!runnable(key)) throw new EnvFileError(`${key} cannot be picked in the Run dialog.`);
    if (typeof body.run !== 'boolean') throw new EnvFileError('run must be true or false.');
    const s = this.runSettings();
    (s[this.runKey(name)] ??= {})[key] = body.run;
    this.saveRunSettings(s);
  }

  private files(): string[] {
    const dir = this.dir();
    let files: string[] = [];
    try {
      files = fs.readdirSync(dir).filter((n) => ENV_FILE.test(n) && fs.statSync(path.join(dir, n)).isFile());
    } catch {
      // unreadable folder
    }
    return files.sort((a, b) => (a === '.env' ? -1 : b === '.env' ? 1 : a.localeCompare(b)));
  }

  /** The project's .env files that exist (names only), for the Run dialog's .env file choice. */
  fileNames(): string[] {
    return this.files();
  }

  /**
   * Every variable of one .env file for a run (the last definition of each).
   * Names that cannot be set from the dashboard (ENVIRONMENT, TEST_ENV,
   * PW_DASHBOARD_*, PATH, NODE_OPTIONS, ...) are left out.
   */
  wholeFile(raw: unknown): { name: string; env: Record<string, string> } | undefined {
    if (raw === undefined || raw === '') return undefined;
    if (typeof raw !== 'string') throw new EnvFileError('envFile must be a .env file name.');
    const { name, full } = this.path(raw);
    if (!fs.existsSync(full)) throw new EnvFileError(`${name} does not exist in the env folder.`, 404);
    const env: Record<string, string> = {};
    for (const l of this.read(full)) if (l.key !== undefined && runnable(l.key)) env[l.key] = l.value ?? '';
    return { name, env };
  }

  /** The variables the Run dialog offers (names only, never values). */
  runList(): { file: string; key: string }[] {
    const settings = this.runSettings();
    const out: { file: string; key: string }[] = [];
    for (const file of this.files()) {
      const keys = new Set<string>();
      for (const l of this.read(path.join(this.dir(), file))) if (l.key !== undefined) keys.add(l.key);
      for (const key of keys) if (this.runOn(settings, file, key)) out.push({ file, key });
    }
    return out;
  }

  /**
   * The run's variables for the Run dialog's choices: a ticked one gets the
   * file's value, an unticked one is set empty, which the project's own .env
   * loading does not overwrite (and requireEnv treats as missing).
   */
  resolve(raw: unknown): { env: Record<string, string>; choices: FileEnvChoice[] } {
    if (raw === undefined) return { env: {}, choices: [] };
    if (!Array.isArray(raw) || raw.length > MAX_FILE_ENV)
      throw new EnvFileError(`fileEnv must be a list of at most ${MAX_FILE_ENV} choices.`);
    const env: Record<string, string> = {};
    const choices: FileEnvChoice[] = [];
    const cache = new Map<string, Line[]>();
    for (const c of raw as Record<string, unknown>[]) {
      const { name, full } = this.path(c?.file);
      const key = String(c?.key);
      if (!ENV_KEY.test(key) || !runnable(key)) throw new EnvFileError(`${key} cannot be set from the Run dialog.`);
      if (typeof c.include !== 'boolean') throw new EnvFileError('include must be true or false.');
      if (!cache.has(name)) cache.set(name, this.read(full));
      const lines = cache.get(name)!.filter((l) => l.key === key);
      if (!lines.length) throw new EnvFileError(`${key} is no longer in ${name}: reopen the Run dialog.`);
      env[key] = c.include ? (lines[lines.length - 1].value ?? '') : '';
      choices.push({ file: name, key, include: c.include });
    }
    return { env, choices };
  }

  private path(file: unknown): { name: string; full: string } {
    const name = typeof file === 'string' && file ? file : '.env';
    if (!ENV_FILE.test(name)) throw new EnvFileError('Choose a .env file (.env or .env.<name>).');
    return { name, full: path.join(this.dir(), name) };
  }

  private read(full: string): Line[] {
    try {
      return parse(fs.readFileSync(full, 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  private write(full: string, lines: Line[]): void {
    let mode = 0o600;
    try {
      mode = fs.statSync(full).mode & 0o777;
    } catch {
      // a new file: readable by the user only
    }
    const tmp = `${full}.pw-dashboard-${process.pid}.tmp`;
    fs.writeFileSync(tmp, lines.length ? `${lines.map((l) => l.raw).join('\n')}\n` : '', { mode });
    fs.renameSync(tmp, full);
  }

  async view(file: unknown): Promise<EnvFileView> {
    const { name, full } = this.path(file);
    const dir = this.dir();
    const files = this.files();
    if (!files.includes('.env')) files.unshift('.env');
    const inRepo = (await git(dir, ['rev-parse', '--is-inside-work-tree'])) === 0;
    const gitInfo = inRepo
      ? {
          ignored: (await git(dir, ['check-ignore', '-q', '--', name])) === 0,
          tracked: (await git(dir, ['ls-files', '--error-unmatch', '--', name])) === 0,
        }
      : null;
    // The last definition of a key is the one shown (and kept by edits).
    const seen = new Map<string, EnvEntry>();
    const settings = this.runSettings();
    for (const l of this.read(full)) {
      if (l.key === undefined) continue;
      seen.delete(l.key);
      seen.set(l.key, { key: l.key, length: (l.value ?? '').length, blocked: blockedKey(l.key), run: this.runOn(settings, name, l.key) });
    }
    return { dir, folder: this.folderRel(), file: name, exists: fs.existsSync(full), files, git: gitInfo, entries: [...seen.values()] };
  }

  value(file: unknown, key: unknown): { value: string } {
    const { full } = this.path(file);
    const lines = this.read(full).filter((l) => l.key === key);
    if (!lines.length) throw new EnvFileError(`${String(key)} is not in this file.`, 404);
    return { value: lines[lines.length - 1].value ?? '' };
  }

  /** Adds or changes a variable; `previousKey` renames one. */
  set(body: { file?: unknown; key?: unknown; value?: unknown; previousKey?: unknown; create?: unknown }): void {
    const { name, full } = this.path(body.file);
    const key = typeof body.key === 'string' ? body.key.trim() : '';
    if (!ENV_KEY.test(key)) throw new EnvFileError('A name is letters, digits and _, starting with a letter or _ (at most 64).');
    const blocked = blockedKey(key);
    if (blocked) throw new EnvFileError(`${key} cannot be set here: ${blocked}.`);
    if (typeof body.value !== 'string') throw new EnvFileError('Give a value (it may be empty).');
    if (body.value.length > MAX_FILE_VALUE || body.value.includes('\0'))
      throw new EnvFileError(`A value is at most ${MAX_FILE_VALUE} characters.`);
    const lines = this.read(full);
    const previous = typeof body.previousKey === 'string' && body.previousKey ? body.previousKey : undefined;
    if (body.create === true && lines.some((l) => l.key === key))
      throw new EnvFileError(`${key} already exists: edit it in the table.`, 409);
    if (previous && previous !== key && lines.some((l) => l.key === key)) throw new EnvFileError(`${key} already exists.`, 409);
    const target = previous ?? key;
    const idx = lines.map((l) => l.key).lastIndexOf(target);
    if (previous && idx < 0) throw new EnvFileError(`${previous} is no longer in the file: reload.`, 409);
    if (idx >= 0) {
      lines[idx] = { raw: encode(key, body.value, lines[idx].exported), key, value: body.value, exported: lines[idx].exported };
      // Older duplicates of the same name would otherwise still be read by some loaders.
      for (let i = idx - 1; i >= 0; i--) if (lines[i].key === target) lines.splice(i, 1);
    } else {
      lines.push({ raw: encode(key, body.value), key, value: body.value });
    }
    this.write(full, lines);
    if (previous && previous !== key) this.moveRunSetting(name, previous, key);
  }

  delete(body: { file?: unknown; key?: unknown }): void {
    const { name, full } = this.path(body.file);
    const lines = this.read(full);
    if (!lines.some((l) => l.key === body.key)) throw new EnvFileError(`${String(body.key)} is not in this file.`, 404);
    this.write(
      full,
      lines.filter((l) => l.key !== body.key),
    );
    this.moveRunSetting(name, String(body.key), undefined);
  }
}

/** to relative to from, with / separators; '' when the same. */
function rel(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/');
}
