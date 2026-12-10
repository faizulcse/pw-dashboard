import fs from 'node:fs';
import path from 'node:path';
import { EVENT_SCHEMA_VERSION, type EventPayload, type MonitorEvent } from '../shared/events';

/**
 * Appends events to an NDJSON file, one line per event, synchronously so the
 * order on disk is the order of the reporter callbacks and a crash loses at
 * most the event being written. A write failure disables the writer and is
 * reported once; it never fails the test run.
 */
export class EventWriter {
  private fd: number | null = null;
  private seq = 0;
  private failed = false;

  constructor(
    readonly file: string,
    readonly runId: string,
  ) {}

  open(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      // One file holds exactly one run: start it fresh rather than mix runs.
      this.fd = fs.openSync(this.file, 'w');
    } catch (error) {
      this.fail(error);
    }
  }

  write(payload: EventPayload): void {
    if (this.fd === null || this.failed) return;
    const event = { v: EVENT_SCHEMA_VERSION, seq: this.seq + 1, ts: Date.now(), runId: this.runId, ...payload } as MonitorEvent;
    try {
      fs.writeSync(this.fd, `${JSON.stringify(event)}\n`);
      this.seq = event.seq;
    } catch (error) {
      this.fail(error);
    }
  }

  close(): void {
    if (this.fd === null) return;
    try {
      fs.closeSync(this.fd);
    } catch {
      // already closed
    }
    this.fd = null;
  }

  private fail(error: unknown): void {
    if (this.failed) return;
    this.failed = true;
    this.close();
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[pw-dashboard] cannot write events to ${this.file}: ${reason}. Live monitoring is off for this run.\n`);
  }
}
