/**
 * The Explorer Project's files: list a folder, read a file, save a file. Everything
 * stays inside the project folder: a path is relative to it, and the real path
 * (symbolic links followed) of the file, or of its folder for a new one, must be
 * inside it too. .git is never listed or opened.
 *
 * A save names the modification time the editor loaded; when the file changed on
 * disk since (an edit in another editor, a git checkout), it is refused with 409
 * unless the request says overwrite.
 */
import fs from 'node:fs';
import path from 'node:path';

export const MAX_EDIT_BYTES = 2 * 1024 * 1024;
const HIDDEN = new Set(['.git', '.DS_Store']);

export class FileError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface FileEntry {
  name: string;
  /** Relative to the project folder, with / separators. */
  path: string;
  type: 'dir' | 'file';
  size?: number;
}

export interface FileContent {
  path: string;
  content?: string;
  /** Set instead of content for a file the editor does not open. */
  unsupported?: 'binary' | 'too-large';
  size: number;
  mtimeMs: number;
}

export class ProjectFiles {
  constructor(private readonly root: () => string) {}

  list(rel: string): FileEntry[] {
    const dir = this.resolve(rel, true);
    if (!fs.statSync(dir).isDirectory()) throw new FileError(400, 'not a folder');
    const out: FileEntry[] = [];
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (HIDDEN.has(d.name)) continue;
      const full = path.join(dir, d.name);
      let isDir = d.isDirectory();
      let size: number | undefined;
      try {
        const st = fs.statSync(full); // follows links: a linked folder lists as a folder
        isDir = st.isDirectory();
        size = isDir ? undefined : st.size;
      } catch {
        // a broken link: listed as a file that cannot be opened
      }
      out.push({ name: d.name, path: this.relOf(full), type: isDir ? 'dir' : 'file', size });
    }
    return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.type === 'dir' ? -1 : 1));
  }

  read(rel: string): FileContent {
    const file = this.resolve(rel, true);
    const st = fs.statSync(file);
    if (!st.isFile()) throw new FileError(400, 'not a file');
    const base = { path: this.relOf(file), size: st.size, mtimeMs: st.mtimeMs };
    if (st.size > MAX_EDIT_BYTES) return { ...base, unsupported: 'too-large' };
    const buf = fs.readFileSync(file);
    if (buf.subarray(0, 8000).includes(0)) return { ...base, unsupported: 'binary' };
    return { ...base, content: buf.toString('utf8') };
  }

  write(rel: string, content: string, baseMtimeMs: number | undefined, overwrite: boolean): { mtimeMs: number; size: number } {
    if (Buffer.byteLength(content) > MAX_EDIT_BYTES) throw new FileError(413, 'the file is larger than 2 MB');
    const file = this.resolve(rel, false);
    const exists = fs.existsSync(file);
    if (exists) {
      const st = fs.statSync(file);
      if (!st.isFile()) throw new FileError(400, 'not a file');
      if (!overwrite && baseMtimeMs !== undefined && Math.abs(st.mtimeMs - baseMtimeMs) > 1) {
        throw new FileError(409, 'the file changed on disk since it was opened');
      }
    }
    fs.writeFileSync(file, content); // keeps the file's mode and owner
    const st = fs.statSync(file);
    return { mtimeMs: st.mtimeMs, size: st.size };
  }

  /** The absolute path of rel, checked to stay inside the project (must exist when `existing`). */
  private resolve(rel: string, existing: boolean): string {
    if (typeof rel !== 'string' || rel.length > 4096 || rel.includes('\0')) throw new FileError(400, 'bad path');
    const root = fs.realpathSync(this.root());
    const target = path.resolve(root, rel.replace(/^\/+/, ''));
    const parts = path.relative(root, target).split(path.sep);
    if (parts[0] === '..' || path.isAbsolute(path.relative(root, target)) || parts.some((p) => HIDDEN.has(p))) {
      throw new FileError(403, 'outside the project folder');
    }
    let real: string;
    try {
      real = existing || fs.existsSync(target) ? fs.realpathSync(target) : path.join(fs.realpathSync(path.dirname(target)), path.basename(target));
    } catch {
      throw new FileError(404, 'not found');
    }
    const relReal = path.relative(root, real);
    if (relReal.startsWith('..') || path.isAbsolute(relReal)) throw new FileError(403, 'the link leads outside the project folder');
    return target;
  }

  private relOf(full: string): string {
    return path.relative(fs.realpathSync(this.root()), full).split(path.sep).join('/');
  }
}
