import type { MonitorEvent } from '../../shared/events';

/** Longest real-time wait between two events, before speed is applied. */
const MAX_GAP_MS = 2_000;
/** Events closer together than this are delivered in one batch. */
const BATCH_MS = 16;

/**
 * Plays a recorded run's events with their original timing (scaled by
 * speed), delivering them in small batches. `clock()` gives the run time the
 * replay has reached, for live-looking durations of running tests.
 */
export class ReplayPlayer {
  private index = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastTs = 0;
  private lastWall = 0;
  speed: number;
  playing = false;

  constructor(
    private readonly events: MonitorEvent[],
    private readonly deliver: (batch: MonitorEvent[], reset: boolean) => void,
    private readonly onChange: () => void,
    speed = 1,
  ) {
    this.speed = speed;
  }

  get position(): number {
    return this.index;
  }

  get length(): number {
    return this.events.length;
  }

  get finished(): boolean {
    return this.index >= this.events.length;
  }

  /** Run time (epoch ms) the replay has reached. */
  clock(): number {
    if (!this.playing || this.finished) return this.lastTs;
    const next = this.events[this.index]?.ts ?? this.lastTs;
    return Math.min(next, this.lastTs + (Date.now() - this.lastWall) * this.speed);
  }

  play(): void {
    if (this.finished) this.restart();
    this.playing = true;
    this.lastWall = Date.now();
    this.schedule();
    this.onChange();
  }

  pause(): void {
    this.playing = false;
    this.lastTs = this.clock();
    this.clear();
    this.onChange();
  }

  restart(): void {
    this.clear();
    this.index = 0;
    this.lastTs = this.events[0]?.ts ?? 0;
    this.deliver([], true);
    this.onChange();
    if (this.playing) this.schedule();
  }

  /** Jump to the end: deliver everything left at once. */
  finish(): void {
    this.clear();
    const rest = this.events.slice(this.index);
    this.index = this.events.length;
    this.lastTs = rest.at(-1)?.ts ?? this.lastTs;
    this.playing = false;
    if (rest.length) this.deliver(rest, false);
    this.onChange();
  }

  setSpeed(speed: number): void {
    this.lastTs = this.clock();
    this.lastWall = Date.now();
    this.speed = speed;
    if (this.playing) {
      this.clear();
      this.schedule();
    }
    this.onChange();
  }

  dispose(): void {
    this.clear();
    this.playing = false;
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (!this.playing || this.finished) return;
    const next = this.events[this.index];
    const gap = this.index === 0 ? 0 : Math.min(MAX_GAP_MS, Math.max(0, next.ts - this.lastTs));
    this.timer = setTimeout(() => this.step(), gap / this.speed);
  }

  private step(): void {
    const start = this.events[this.index];
    const batch: MonitorEvent[] = [];
    while (this.index < this.events.length && this.events[this.index].ts - start.ts <= BATCH_MS) {
      batch.push(this.events[this.index++]);
    }
    this.lastTs = batch.at(-1)!.ts;
    this.lastWall = Date.now();
    this.deliver(batch, false);
    if (this.finished) this.playing = false;
    this.onChange();
    this.schedule();
  }
}
