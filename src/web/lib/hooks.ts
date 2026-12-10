import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { summarize, type RunSummary } from '../../shared/analytics';
import type { BrowserSession, RunListItem, ServerStatus, StreamMessage } from '../../shared/api';
import type { MonitorEvent } from '../../shared/events';
import { applyEvent, environmentOf, markIncomplete, reduceEvents, type RunState } from '../../shared/run-state';
import { fetchEvents, fetchLog, listBrowsers, listRuns } from './api';
import { ReplayPlayer } from './replay';

/* ---------- settings (localStorage) ---------- */

export type ThemeChoice = 'system' | 'light' | 'dark';

export interface Settings {
  theme: ThemeChoice;
  replaySpeed: number;
  /** Seconds to wait after the stop signal before the runner is killed (used from Phase 5). */
  stopGraceSeconds: number;
  autoplay: boolean;
  /** The "Report · not live" banner above a recorded run (its × turns this off). */
  showReportBanner: boolean;
}

const DEFAULTS: Settings = { theme: 'system', replaySpeed: 1, stopGraceSeconds: 10, autoplay: true, showReportBanner: true };
const KEY = 'pw-dashboard.settings';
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

/* ---------- server connection: one event stream ---------- */

export type Connection = 'connecting' | 'open' | 'reconnecting';

export interface ServerView {
  connection: Connection;
  status: ServerStatus | null;
  /** The run streamed live (in progress, or the one that just ended). */
  live: RunState | null;
  liveRunId?: string;
  /** Runner output of the live run. */
  log: string;
  /** Changes whenever the list of stored runs may have changed. */
  runsVersion: number;
}

const MAX_LOG = 256 * 1024;

/**
 * Subscribes to /api/stream. EventSource reconnects on its own and sends the
 * last event id ("<runId>:<seq>"), so the server resends only what was missed.
 */
export function useServer(): ServerView {
  const [connection, setConnection] = useState<Connection>('connecting');
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [live, setLive] = useState<RunState | null>(null);
  const [liveRunId, setLiveRunId] = useState<string>();
  const [log, setLog] = useState('');
  const [runsVersion, setRunsVersion] = useState(0);
  const stateRef = useRef<RunState | null>(null);
  const runRef = useRef<string | undefined>(undefined);
  const frame = useRef<number | null>(null);
  const lastKey = useRef('');
  const projectRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const source = new EventSource('/api/stream');
    const flush = () => {
      frame.current = null;
      setLive(stateRef.current);
    };
    const schedule = () => {
      if (frame.current === null) frame.current = requestAnimationFrame(flush);
    };
    const switchRun = (runId: string) => {
      if (runRef.current === runId) return;
      runRef.current = runId;
      stateRef.current = null;
      setLiveRunId(runId);
      setLog('');
      void fetchLog(runId).then((text) => runRef.current === runId && setLog((cur) => (cur ? cur : text)));
    };

    source.onopen = () => setConnection('open');
    source.onerror = () => setConnection(source.readyState === EventSource.CLOSED ? 'connecting' : 'reconnecting');
    source.addEventListener('message', (m) => {
      const msg = JSON.parse((m as MessageEvent<string>).data) as StreamMessage;
      if (msg.kind === 'status') {
        // Another project: the live run of the previous one no longer applies.
        if (projectRef.current && projectRef.current !== msg.status.project.dir) {
          runRef.current = undefined;
          stateRef.current = null;
          setLiveRunId(undefined);
          setLog('');
          schedule();
        }
        projectRef.current = msg.status.project.dir;
        setStatus(msg.status);
        const key = `${msg.status.project.dir}|${msg.status.phase}|${msg.status.current?.runId}|${msg.status.current?.outcome}`;
        if (key !== lastKey.current) {
          lastKey.current = key;
          setRunsVersion((v) => v + 1);
        }
      } else if (msg.kind === 'reset') {
        switchRun(msg.runId);
        stateRef.current = null;
        schedule();
      } else if (msg.kind === 'log' && msg.runId === runRef.current) {
        setLog((cur) => (cur + msg.text).slice(-MAX_LOG));
      }
    });
    source.addEventListener('event', (m) => {
      const e = JSON.parse((m as MessageEvent<string>).data) as MonitorEvent;
      switchRun(e.runId);
      stateRef.current = applyEvent(stateRef.current, e);
      schedule();
    });
    return () => {
      source.close();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  return { connection, status, live, liveRunId, log, runsVersion };
}

/* ---------- run list ---------- */

export function useRunList(version: number): { runs: RunListItem[]; project?: string; error?: string } {
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [project, setProject] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let alive = true;
    listRuns()
      .then(({ project: dir, runs: r }) => {
        if (!alive) return;
        setProject(dir);
        setRuns((prev) => (JSON.stringify(prev) === JSON.stringify(r) ? prev : r));
        setError(undefined);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [version]);
  return { runs, project, error };
}

/* ---------- browser sessions ---------- */

/**
 * Polls the Playwright browsers on this computer: every 2 s while a run is in
 * progress or a left-over browser is shown, else every 6 s; not while the
 * tab is hidden.
 */
export function useBrowsers(busy: boolean): { browsers: BrowserSession[] | null; refresh: () => Promise<void> } {
  const [browsers, setBrowsers] = useState<BrowserSession[] | null>(null);
  const refresh = useCallback(async () => {
    try {
      const next = await listBrowsers();
      setBrowsers((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      // keep the last list; the connection indicator shows server trouble
    }
  }, []);
  const fast = busy || !!browsers?.some((b) => b.status === 'left-over');
  useEffect(() => {
    void refresh();
    const t = setInterval(() => document.visibilityState === 'visible' && void refresh(), fast ? 2000 : 6000);
    return () => clearInterval(t);
  }, [refresh, fast]);
  return { browsers, refresh };
}

/* ---------- replayed run ---------- */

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
  loading: boolean;
  error?: string;
  replay: ReplayControls | null;
}

/**
 * Replays one stored run through the shared reducer. Batches arriving within
 * a frame are folded together and rendered once. Pass no runId to disable.
 */
export function useReplayedRun(runId: string | undefined, speed: number, autoplay: boolean): RunView {
  const [state, setState] = useState<RunState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [, force] = useState(0);
  const playerRef = useRef<ReplayPlayer | null>(null);
  const stateRef = useRef<RunState | null>(null);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    playerRef.current?.dispose();
    playerRef.current = null;
    setState(null);
    stateRef.current = null;
    if (!runId) return;
    let alive = true;
    setLoading(true);
    setError(undefined);
    fetchEvents(runId)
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
        if (autoplay) player.play();
        else player.finish();
      })
      .catch((e: Error) => alive && (setError(e.message), setLoading(false)));
    return () => {
      alive = false;
      playerRef.current?.dispose();
      playerRef.current = null;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
    // speed and autoplay are read at load; later speed changes go through setSpeed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const player = playerRef.current;
  const clock = useCallback(() => playerRef.current?.clock() ?? Date.now(), []);
  const finishedState = useMemo(
    () => (state && player?.finished ? markIncomplete(state) : state),
    [state, player?.finished],
  );

  return {
    state: finishedState,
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

/* ---------- history (all stored runs, fully folded) ---------- */

export interface HistoryEntry {
  runId: string;
  item: RunListItem;
  state: RunState;
  summary: RunSummary;
}

const historyCache = new Map<string, HistoryEntry>();

export function useHistory(runs: RunListItem[], enabled: boolean): { entries: HistoryEntry[]; loading: boolean } {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const key = runs.map((r) => `${r.runId}:${r.size}:${r.outcome}`).join('|');
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setLoading(true);
    Promise.all(
      runs
        .filter((r) => r.outcome !== 'running')
        .map(async (r) => {
          const cacheKey = `${r.runId}:${r.size}:${r.outcome}`;
          const cached = historyCache.get(cacheKey);
          if (cached) return cached;
          const reduced = reduceEvents(await fetchEvents(r.runId));
          if (!reduced) return null;
          const state = markIncomplete(reduced);
          const entry = { runId: r.runId, item: r, state, summary: summarize(state, environmentOf(state.config)) };
          historyCache.set(cacheKey, entry);
          return entry;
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
  }, [key, enabled]);
  return { entries, loading };
}
