import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { summarize, type RunSummary } from '../../shared/analytics';
import type { MonitorEvent } from '../../shared/events';
import { applyEvent, environmentOf, markIncomplete, reduceEvents, type RunState } from '../../shared/run-state';
import { fetchEvents, listRuns, type RunFile } from './api';
import { ReplayPlayer } from './replay';

/* ---------- settings (localStorage) ---------- */

export type ThemeChoice = 'system' | 'light' | 'dark';

export interface Settings {
  theme: ThemeChoice;
  replaySpeed: number;
  /** Seconds to wait after the stop signal before the runner is killed (used from Phase 5). */
  stopGraceSeconds: number;
  autoplay: boolean;
}

const DEFAULTS: Settings = { theme: 'system', replaySpeed: 1, stopGraceSeconds: 10, autoplay: true };
const KEY = 'pw-monitor.settings';
const listeners = new Set<() => void>();
let cached: Settings | null = null;

function readSettings(): Settings {
  if (cached) return cached;
  try {
    cached = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    cached = DEFAULTS;
  }
  return cached;
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    readSettings,
  );
  const update = useCallback((patch: Partial<Settings>) => {
    cached = { ...readSettings(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(cached));
    listeners.forEach((l) => l());
  }, []);
  return [settings, update];
}

export function useApplyTheme(choice: ThemeChoice): 'light' | 'dark' {
  const systemDark = useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const theme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return theme;
}

/* ---------- run list ---------- */

export function useRunFiles(): { files: RunFile[]; error?: string; reload: () => void } {
  const [files, setFiles] = useState<RunFile[]>([]);
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      listRuns()
        .then((f) => {
          if (!alive) return;
          setFiles((prev) => (JSON.stringify(prev) === JSON.stringify(f) ? prev : f));
          setError(undefined);
        })
        .catch((e: Error) => alive && setError(e.message));
    void load();
    // New runs show up on their own (the reporter creates a file as a run starts).
    const id = setInterval(load, 2_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tick]);
  return { files, error, reload: () => setTick((t) => t + 1) };
}

/* ---------- replayed run ---------- */

/** How often a run still being recorded is re-read. */
const FOLLOW_POLL_MS = 1_000;
/** A run with no new events for this long is treated as ended (killed or crashed). */
const FOLLOW_IDLE_MS = 60_000;

export interface ReplayControls {
  playing: boolean;
  finished: boolean;
  speed: number;
  position: number;
  length: number;
  play: () => void;
  pause: () => void;
  restart: () => void;
  finish: () => void;
  setSpeed: (s: number) => void;
  clock: () => number;
}

export interface RunView {
  state: RunState | null;
  /** The run is still being recorded and new events are followed as they arrive. */
  live: boolean;
  loading: boolean;
  error?: string;
  replay: ReplayControls | null;
}

/**
 * Replays one recorded run through the shared reducer. Batches arriving
 * within a frame are folded together and rendered once.
 */
export function useReplayedRun(file: string | undefined, speed: number, autoplay: boolean): RunView {
  const [state, setState] = useState<RunState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [, force] = useState(0);
  const [live, setLive] = useState(false);
  const playerRef = useRef<ReplayPlayer | null>(null);
  const stateRef = useRef<RunState | null>(null);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    if (!file) return;
    let alive = true;
    setLoading(true);
    setError(undefined);
    setState(null);
    setLive(false);
    stateRef.current = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    fetchEvents(file)
      .then((events) => {
        if (!alive) return;
        const flush = () => {
          frame.current = null;
          setState(stateRef.current);
        };
        const deliver = (batch: MonitorEvent[], reset: boolean) => {
          let s = reset ? null : stateRef.current;
          for (const e of batch) s = applyEvent(s, e);
          stateRef.current = s;
          if (frame.current === null) frame.current = requestAnimationFrame(flush);
        };
        const player = new ReplayPlayer(events, deliver, () => force((n) => n + 1), speed);
        playerRef.current = player;
        setLoading(false);

        // A run still being recorded: show what exists now, then follow the file.
        const ended = events.some((e) => e.type === 'run.end');
        const lastTs = events.at(-1)?.ts ?? 0;
        if (!ended && Date.now() - lastTs < FOLLOW_IDLE_MS) {
          player.finish();
          setLive(true);
          let known = events.length;
          let lastNew = Date.now();
          poll = setInterval(() => {
            fetchEvents(file)
              .then((all) => {
                if (!alive) return;
                if (all.length > known) {
                  deliver(all.slice(known), false);
                  known = all.length;
                  lastNew = Date.now();
                }
                const done = all.some((e) => e.type === 'run.end');
                if (done || Date.now() - lastNew > FOLLOW_IDLE_MS) {
                  if (poll) clearInterval(poll);
                  poll = null;
                  setLive(false);
                }
              })
              .catch(() => undefined);
          }, FOLLOW_POLL_MS);
        } else if (autoplay) player.play();
        else player.finish();
      })
      .catch((e: Error) => alive && (setError(e.message), setLoading(false)));
    return () => {
      alive = false;
      if (poll) clearInterval(poll);
      playerRef.current?.dispose();
      playerRef.current = null;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
    // speed and autoplay are read at load; later speed changes go through setSpeed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const player = playerRef.current;
  const liveRef = useRef(live);
  liveRef.current = live;
  const clock = useCallback(() => (liveRef.current ? Date.now() : (playerRef.current?.clock() ?? Date.now())), []);
  const finishedState = useMemo(
    () => (state && player?.finished && !live ? markIncomplete(state) : state),
    [state, player?.finished, live],
  );

  return {
    state: finishedState,
    live,
    loading,
    error,
    replay: player
      ? {
          playing: player.playing,
          finished: player.finished,
          speed: player.speed,
          position: player.position,
          length: player.length,
          play: () => player.play(),
          pause: () => player.pause(),
          restart: () => player.restart(),
          finish: () => player.finish(),
          setSpeed: (s) => player.setSpeed(s),
          clock,
        }
      : null,
  };
}

/** Re-renders every `ms` while `active`, returning the current time from `clock`. */
export function useTicker(active: boolean, clock: () => number, ms = 250): number {
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const [now, setNow] = useState(() => clock());
  useEffect(() => {
    if (!active) return;
    setNow(clockRef.current());
    const id = setInterval(() => setNow(clockRef.current()), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return active ? now : clock();
}

/* ---------- history (all recorded runs, fully folded) ---------- */

export interface HistoryEntry {
  file: string;
  state: RunState;
  summary: RunSummary;
}

export function useHistory(files: RunFile[]): { entries: HistoryEntry[]; loading: boolean } {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const key = files.map((f) => `${f.file}:${f.modified}`).join('|');
  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all(
      files.map(async (f) => {
        const reduced = reduceEvents(await fetchEvents(f.file));
        if (!reduced) return null;
        const state = markIncomplete(reduced);
        return { file: f.file, state, summary: summarize(state, environmentOf(state.config)) };
      }),
    )
      .then((list) => {
        if (!alive) return;
        setEntries(list.filter((e): e is HistoryEntry => e !== null).sort((a, b) => b.state.startTime - a.state.startTime));
        setLoading(false);
      })
      .catch(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { entries, loading };
}
