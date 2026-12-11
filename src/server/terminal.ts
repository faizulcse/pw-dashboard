/**
 * The Terminal page: one zsh session in the project folder, run in a macOS
 * sandbox (sandbox-exec) that can read and write only the project, the
 * pw-dashboard app folder and the tool folders a shell and the claude CLI need.
 * Everything else under /Users and /Volumes is refused.
 *
 * node-pty is an optional dependency: without it the page says how to add it.
 * The browser talks to the session over a WebSocket on /api/terminal/ws, which
 * needs this server's host, its origin and a token only the dashboard page can
 * read (GET /api/terminal: no CORS, so other sites cannot).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { TerminalInfo } from '../shared/api';
import type { Workspace } from './workspace';

interface Pty {
  onData(cb: (data: string) => void): void;
  onExit(cb: (e: { exitCode: number; signal?: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  pid: number;
}
interface PtyModule {
  spawn(file: string, args: string[], opts: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> }): Pty;
}

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';
/** Output kept for a page that reconnects (switching pages and back). */
const SCROLLBACK = 256 * 1024;

/** A string literal for a sandbox profile. */
const lit = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * The sandbox: everything as usual, except files under /Users and /Volumes, which only the listed
 * folders may use. Looking up a path (stat) works everywhere, so cd and tools that walk up still work.
 */
export function sandboxProfile(readWrite: string[], readOnly: string[], prefixes: string[]): string {
  const sub = (dirs: string[]) => dirs.map((d) => `(subpath ${lit(d)})`).join(' ');
  return [
    '(version 1)',
    '(allow default)',
    '(deny file-read* file-write* (subpath "/Users") (subpath "/Volumes"))',
    '(allow file-read-metadata)',
    `(allow file-read* file-write* ${sub(readWrite)} ${prefixes.map((p) => `(prefix ${lit(p)})`).join(' ')})`,
    readOnly.length ? `(allow file-read* ${sub(readOnly)})` : '',
  ].join('\n');
}

export class Terminal {
  readonly token = crypto.randomBytes(24).toString('hex');
  private pty: PtyModule | null = null;
  private ptyError?: string;
  private loaded = false;
  private session: { pty: Pty; cwd: string; buffer: string; exited?: number } | null = null;
  private clients = new Set<WebSocket>();
  private wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });

  constructor(
    private readonly workspace: Workspace,
    private readonly port: number,
    /** The pw-dashboard app folder (the package). */
    private readonly appDir: string,
    private readonly dataRoot: string,
  ) {
    process.on('exit', () => this.session?.pty.kill());
  }

  private module(): PtyModule | null {
    if (!this.loaded) {
      this.loaded = true;
      try {
        const req = createRequire(path.join(this.appDir, 'package.json'));
        const dir = path.dirname(req.resolve('node-pty/package.json'));
        // node-pty 1.1's prebuilt spawn-helper can install without its execute bit ("posix_spawnp failed").
        for (const arch of ['darwin-arm64', 'darwin-x64']) {
          const helper = path.join(dir, 'prebuilds', arch, 'spawn-helper');
          try {
            const mode = fs.statSync(helper).mode;
            if (!(mode & 0o100)) fs.chmodSync(helper, mode | 0o755);
          } catch {
            // not there, or not ours to change: spawning says so
          }
        }
        this.pty = req('node-pty') as PtyModule;
      } catch (e) {
        this.ptyError = (e as Error).message.split('\n')[0];
      }
    }
    return this.pty;
  }

  /** The folders the session may use. */
  private folders(): { cwd: string; readWrite: string[]; readOnly: string[]; prefixes: string[]; shown: string[] } {
    const home = os.homedir();
    const project = this.workspace.project;
    const tools = ['.claude', '.local', '.npm', '.cache', '.config', '.pnpm-store', '.yarn', '.bun', 'Library/Caches'].map((d) => path.join(home, d));
    const readOnly = ['.nvm', '.volta', '.fnm', '.android', '.gitconfig', 'Library/Android', 'Library/Keychains', 'Library/pnpm']
      .map((d) => path.join(home, d))
      .concat(this.dataRoot);
    return {
      cwd: project.dir,
      readWrite: [project.dir, this.appDir, ...tools],
      readOnly,
      prefixes: [path.join(home, '.claude.json')],
      shown: [project.dir, this.appDir],
    };
  }

  info(): TerminalInfo {
    const base = { token: this.token, running: !!this.session && this.session.exited === undefined };
    if (process.platform !== 'darwin' || !fs.existsSync(SANDBOX_EXEC)) {
      return { ...base, available: false, reason: 'The terminal runs in a macOS sandbox, so it needs macOS.' };
    }
    if (!this.workspace.ready) return { ...base, available: false, reason: 'Choose a project first.' };
    if (!this.module()) {
      return {
        ...base,
        available: false,
        reason: `node-pty is not installed (${this.ptyError ?? 'unknown error'}). Install it next to pw-dashboard: npm install node-pty`,
      };
    }
    const f = this.folders();
    return { ...base, available: true, cwd: f.cwd, folders: f.shown };
  }

  private start(cols: number, rows: number): void {
    const pty = this.module();
    if (!pty) throw new Error(this.info().reason);
    const f = this.folders();
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith('PW_DASHBOARD_')) env[k] = v;
    Object.assign(env, { TERM: 'xterm-256color', COLORTERM: 'truecolor', PROMPT: '%F{cyan}%~%f %# ', PW_DASHBOARD_TERMINAL: '1' });
    // zsh -f: no ~/.zshrc (outside the sandbox); PATH comes from the dashboard's own environment.
    const proc = pty.spawn(SANDBOX_EXEC, ['-p', sandboxProfile(f.readWrite, f.readOnly, f.prefixes), '/bin/zsh', '-f', '-i'], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: f.cwd,
      env,
    });
    const session = { pty: proc, cwd: f.cwd, buffer: '' as string, exited: undefined as number | undefined };
    this.session = session;
    proc.onData((data) => {
      session.buffer = (session.buffer + data).slice(-SCROLLBACK);
      this.send({ type: 'output', data });
    });
    proc.onExit(({ exitCode }) => {
      session.exited = exitCode;
      this.send({ type: 'exit', code: exitCode });
    });
  }

  /** Ends the session; the next connection starts a new one. */
  restart(): void {
    const s = this.session;
    this.session = null;
    if (s && s.exited === undefined) s.pty.kill();
    for (const c of this.clients) c.close(4000, 'restarted');
  }

  private send(msg: unknown): void {
    const text = JSON.stringify(msg);
    for (const c of this.clients) if (c.readyState === c.OPEN) c.send(text);
  }

  /** For the HTTP server's 'upgrade' event: only this server's page, with the token. */
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/api/terminal/ws') return false;
    const hosts = new Set([`127.0.0.1:${this.port}`, `localhost:${this.port}`, `[::1]:${this.port}`]);
    const origin = (req.headers.origin ?? '').replace(/^https?:\/\//, '');
    const token = url.searchParams.get('token') ?? '';
    const ok =
      hosts.has(req.headers.host ?? '') &&
      hosts.has(origin) &&
      token.length === this.token.length &&
      crypto.timingSafeEqual(Buffer.from(token), Buffer.from(this.token)) &&
      this.info().available;
    if (!ok) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return true;
    }
    const cols = clamp(Number(url.searchParams.get('cols')), 20, 500, 100);
    const rows = clamp(Number(url.searchParams.get('rows')), 5, 200, 30);
    this.wss.handleUpgrade(req, socket, head, (ws) => this.attach(ws, cols, rows));
    return true;
  }

  private attach(ws: WebSocket, cols: number, rows: number): void {
    try {
      // A new session after an exit, or when the project changed.
      if (this.session && (this.session.exited !== undefined || this.session.cwd !== this.workspace.project.dir)) this.restart();
      const fresh = !this.session;
      if (fresh) this.start(cols, rows);
      else this.session!.pty.resize(cols, rows);
      this.clients.add(ws);
      ws.send(JSON.stringify({ type: 'ready', fresh, cwd: this.session!.cwd }));
      if (!fresh && this.session!.buffer) ws.send(JSON.stringify({ type: 'output', data: this.session!.buffer }));
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', message: (e as Error).message }));
      ws.close();
      return;
    }
    ws.on('message', (raw) => {
      let msg: { type?: string; data?: unknown; cols?: unknown; rows?: unknown };
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      const s = this.session;
      if (!s || s.exited !== undefined) return;
      if (msg.type === 'input' && typeof msg.data === 'string') s.pty.write(msg.data);
      else if (msg.type === 'resize') s.pty.resize(clamp(Number(msg.cols), 20, 500, 100), clamp(Number(msg.rows), 5, 200, 30));
    });
    ws.on('close', () => this.clients.delete(ws));
  }
}

function clamp(n: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}
