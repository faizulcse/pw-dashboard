/**
 * Phase 2 dev API (Vite middleware) over recorded events files. The Phase 3
 * server keeps these endpoints and adds live runs, history storage and
 * execution control.
 *
 *   GET /api/runs                      recorded runs, newest first
 *   GET /api/runs/:file/events         the run's events (NDJSON)
 *   GET /api/artifact?run=:file&path=  a screenshot / video / trace of that run,
 *                                      only from inside an outputDir the run
 *                                      itself reported
 */
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const RUN_FILE = /^[\w.-]+\.ndjson$/;

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webm': 'video/webm',
  '.zip': 'application/zip',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

function send(res: ServerResponse, status: number, body: string, type = 'application/json'): void {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

function firstLine(file: string): string {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4 * 1024 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const text = buf.subarray(0, n).toString('utf8');
    return text.slice(0, text.indexOf('\n') >= 0 ? text.indexOf('\n') : undefined);
  } finally {
    fs.closeSync(fd);
  }
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function devApi(runsDir: string): Plugin {
  const handle = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return next();
    if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));

    try {
      if (url.pathname === '/api/runs') {
        const files = fs.existsSync(runsDir) ? fs.readdirSync(runsDir).filter((f) => RUN_FILE.test(f)) : [];
        const runs = files
          .map((file) => {
            const stat = fs.statSync(path.join(runsDir, file));
            return { file, size: stat.size, modified: stat.mtimeMs };
          })
          .sort((a, b) => b.modified - a.modified);
        return send(res, 200, JSON.stringify({ mode: 'replay', runs }));
      }

      const events = url.pathname.match(/^\/api\/runs\/([^/]+)\/events$/);
      if (events) {
        const file = decodeURIComponent(events[1]);
        if (!RUN_FILE.test(file)) return send(res, 400, JSON.stringify({ error: 'bad run file name' }));
        const full = path.join(runsDir, file);
        if (!fs.existsSync(full)) return send(res, 404, JSON.stringify({ error: 'run not found' }));
        return send(res, 200, fs.readFileSync(full, 'utf8'), 'application/x-ndjson');
      }

      if (url.pathname === '/api/artifact') {
        const file = url.searchParams.get('run') ?? '';
        const wanted = url.searchParams.get('path') ?? '';
        if (!RUN_FILE.test(file) || !path.isAbsolute(wanted)) return send(res, 400, JSON.stringify({ error: 'bad request' }));
        const runFile = path.join(runsDir, file);
        if (!fs.existsSync(runFile)) return send(res, 404, JSON.stringify({ error: 'run not found' }));
        const begin = JSON.parse(firstLine(runFile));
        const outputDirs: string[] = (begin?.config?.projects ?? []).map((p: { outputDir: string }) => p.outputDir);
        if (!fs.existsSync(wanted)) {
          return send(res, 410, JSON.stringify({ error: 'artifact is no longer on disk (a later run replaced it)' }));
        }
        const real = fs.realpathSync(wanted);
        const allowed = outputDirs.some((dir) => fs.existsSync(dir) && isInside(real, fs.realpathSync(dir)));
        if (!allowed) return send(res, 403, JSON.stringify({ error: 'path is outside the run output folder' }));
        const type = CONTENT_TYPES[path.extname(real).toLowerCase()];
        if (!type) return send(res, 415, JSON.stringify({ error: 'unsupported artifact type' }));
        res.statusCode = 200;
        res.setHeader('Content-Type', type);
        res.setHeader('Cache-Control', 'no-store');
        if (type === 'application/zip') res.setHeader('Content-Disposition', `attachment; filename="${path.basename(real)}"`);
        fs.createReadStream(real).pipe(res);
        return;
      }

      return send(res, 404, JSON.stringify({ error: 'not found' }));
    } catch (error) {
      return send(res, 500, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
  };

  return {
    name: 'pw-monitor-dev-api',
    configureServer(server) {
      server.middlewares.use(handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}
