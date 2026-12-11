/**
 * Live view: streams the page a running test drives to the Live Execution page.
 *
 * With Live view on, the run's wrapper config starts every Chromium-based browser
 * with --remote-debugging-port=0 and a marker, --pw-dashboard-live=<runId>.<workerIndex>.
 * Chrome writes the port it picked to DevToolsActivePort in its user data folder.
 * For one watcher this finds that browser (ps), lists its pages (/json/list),
 * attaches to the page over the DevTools protocol and forwards Page.screencastFrame
 * images (JPEG, base64) to the dashboard's WebSocket until the watcher leaves. When
 * the page closes (the test ended, the worker moved on) it looks again.
 *
 * Watch-only: nothing is sent to the page but the screencast commands. The WebSocket
 * checks host, origin and a per-server token like the Terminal's.
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';

export const LIVE_VIEW_WS = '/api/live-view/ws';
const RUN_ID = /^[\w.-]{1,80}$/;

export class LiveView {
  readonly token = crypto.randomBytes(24).toString('hex');
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  constructor(private readonly port: number) {}

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== LIVE_VIEW_WS) return false;
    const hosts = new Set([`127.0.0.1:${this.port}`, `localhost:${this.port}`, `[::1]:${this.port}`]);
    const origin = (req.headers.origin ?? '').replace(/^https?:\/\//, '');
    const token = url.searchParams.get('token') ?? '';
    const runId = url.searchParams.get('runId') ?? '';
    const worker = url.searchParams.get('worker') ?? '';
    const ok =
      hosts.has(req.headers.host ?? '') &&
      hosts.has(origin) &&
      token.length === this.token.length &&
      crypto.timingSafeEqual(Buffer.from(token), Buffer.from(this.token)) &&
      RUN_ID.test(runId) &&
      /^\d{1,4}$/.test(worker);
    if (!ok) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return true;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => void watch(ws, `${runId}.${worker}`));
    return true;
  }
}

type Send = (msg: Record<string, unknown>) => void;

/** Streams the marked browser's page to one watcher until it disconnects. */
async function watch(client: WebSocket, mark: string): Promise<void> {
  let open = true;
  let page: WebSocket | undefined;
  client.on('close', () => {
    open = false;
    page?.close();
  });
  const send: Send = (msg) => {
    // A slow watcher skips frames rather than queueing them.
    if (client.readyState === WebSocket.OPEN && (msg.type !== 'frame' || client.bufferedAmount < 2_000_000)) client.send(JSON.stringify(msg));
  };
  let lastStatus = '';
  const status = (text: string) => {
    if (text !== lastStatus) send({ type: 'status', text });
    lastStatus = text;
  };
  let seen = false;
  while (open) {
    const port = await findBrowser(mark);
    if (!port) {
      status(
        seen
          ? 'The browser closed. Waiting for this worker to open another one…'
          : 'Waiting for the browser… Live view needs Run settings → Live view: On for this run, and Chrome, Edge or Chromium.',
      );
      await sleep(1000);
      continue;
    }
    seen = true;
    const target = await pickPage(port);
    if (!target) {
      status('The browser has no page open. Waiting for the next test…');
      await sleep(700);
      continue;
    }
    lastStatus = '';
    await new Promise<void>((resolve) => {
      page = stream(target, send, resolve);
    });
    page = undefined;
    if (open) await sleep(300);
  }
}

/** Attaches to one page and forwards its screencast; calls done when the page or the connection closes. */
function stream(wsUrl: string, send: Send, done: () => void): WebSocket {
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
  let id = 0;
  const call = (method: string, params: Record<string, unknown> = {}) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id: ++id, method, params }));
  };
  ws.on('open', () => {
    call('Page.enable');
    call('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 1280, maxHeight: 900, everyNthFrame: 1 });
    send({ type: 'attached' });
  });
  ws.on('message', (raw) => {
    let msg: { method?: string; params?: Record<string, any> };
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg.method === 'Page.screencastFrame' && msg.params) {
      call('Page.screencastFrameAck', { sessionId: msg.params.sessionId });
      const m = msg.params.metadata ?? {};
      send({ type: 'frame', data: msg.params.data, width: m.deviceWidth, height: m.deviceHeight });
    } else if (msg.method === 'Page.frameNavigated' && msg.params?.frame && !msg.params.frame.parentId) {
      send({ type: 'url', url: String(msg.params.frame.url ?? '') });
    } else if (msg.method === 'Inspector.detached' || msg.method === 'Inspector.targetCrashed') {
      ws.close();
    }
  });
  ws.on('close', done);
  ws.on('error', () => ws.terminate());
  return ws;
}

/** The DevTools port of the newest browser carrying this marker, or undefined. */
async function findBrowser(mark: string): Promise<number | undefined> {
  const out = await run('/bin/ps', ['-axww', '-o', 'command=']);
  const flag = `--pw-dashboard-live=${mark}`;
  const dirs = new Set<string>();
  for (const line of out.split('\n')) {
    if (!line.split(/\s+/).includes(flag)) continue;
    const dir = /--user-data-dir=(\S+)/.exec(line)?.[1];
    if (dir) dirs.add(dir);
  }
  let best: { port: number; at: number } | undefined;
  for (const dir of dirs) {
    try {
      const file = path.join(dir, 'DevToolsActivePort');
      const port = Number(fs.readFileSync(file, 'utf8').split('\n')[0]);
      const at = fs.statSync(file).mtimeMs;
      if (port > 0 && port < 65536 && (!best || at > best.at)) best = { port, at };
    } catch {
      // the browser is starting or gone
    }
  }
  return best?.port;
}

/** The WebSocket address of the browser's page: the newest one that is not blank, else any. */
async function pickPage(port: number): Promise<string | undefined> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
    const targets = (await res.json()) as { type: string; url: string; webSocketDebuggerUrl?: string }[];
    const pages = targets.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    const pick = pages.find((t) => t.url !== 'about:blank') ?? pages[0];
    // Always the loopback address the port was found on.
    return pick?.webSocketDebuggerUrl?.replace(/^ws:\/\/[^/]+/, `ws://127.0.0.1:${port}`);
  } catch {
    return undefined;
  }
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => execFile(file, args, { timeout: 3000, maxBuffer: 16 * 1024 * 1024 }, (err, out) => resolve(err ? '' : out)));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
