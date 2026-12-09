import fs from 'node:fs';
import type { MonitorEvent } from '../shared/events';

/**
 * Follows a file that another process appends to, by polling its size.
 * (fs.watch is unreliable across platforms and misses rapid appends.)
 */
export class FileTail {
  private offset = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly file: string,
    private readonly onChunk: (text: string) => void,
    private readonly intervalMs = 150,
  ) {}

  start(fromOffset = 0): void {
    this.offset = fromOffset;
    this.timer = setInterval(() => this.poll(), this.intervalMs);
  }

  /** Reads whatever was appended since the last poll. */
  poll(): void {
    let size: number;
    try {
      size = fs.statSync(this.file).size;
    } catch {
      return; // not created yet
    }
    if (size < this.offset) this.offset = 0; // truncated: start over
    if (size === this.offset) return;
    const fd = fs.openSync(this.file, 'r');
    try {
      const buf = Buffer.alloc(size - this.offset);
      const n = fs.readSync(fd, buf, 0, buf.length, this.offset);
      this.offset += n;
      this.onChunk(buf.subarray(0, n).toString('utf8'));
    } finally {
      fs.closeSync(fd);
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.poll();
  }
}

/** Splits an NDJSON stream into events, keeping an incomplete last line for later. */
export class NdjsonParser {
  private rest = '';

  constructor(private readonly onEvent: (e: MonitorEvent) => void) {}

  push(text: string): void {
    const lines = (this.rest + text).split('\n');
    this.rest = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        this.onEvent(JSON.parse(line) as MonitorEvent);
      } catch {
        // A corrupt line (e.g. cut by a kill); skip it.
      }
    }
  }
}

export function readEvents(file: string): MonitorEvent[] {
  if (!fs.existsSync(file)) return [];
  const events: MonitorEvent[] = [];
  new NdjsonParser((e) => events.push(e)).push(fs.readFileSync(file, 'utf8'));
  return events;
}
