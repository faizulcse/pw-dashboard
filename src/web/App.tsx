import {
  Activity,
  FileCheck2,
  FastForward,
  FlaskConical,
  History as HistoryIcon,
  LayoutDashboard,
  ListChecks,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Sun,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Discovery, RunMeta, RunRequest } from '../shared/api';
import { ProjectPicker } from './components/ProjectPicker';
import { SignoffDialog } from './components/Signoff';
import { ExecutionButtons, RunDialog, StopDialog } from './components/RunControls';
import { TestDetail } from './components/TestDetail';
import { Empty, PhaseBadge, Segmented, Select } from './components/ui';
import { ApiError, getDiscovery, getRun, refreshDiscovery, startRun, stopRun } from './lib/api';
import { ControlContext, type Control } from './lib/control';
import { cn, formatDateTime } from './lib/format';
import { useApplyTheme, useHistory, useReplayedRun, useRunList, useServer, useSettings, useTicker } from './lib/hooks';
import { Config } from './pages/Config';
import { Explorer } from './pages/Explorer';
import { Failures } from './pages/Failures';
import { History } from './pages/History';
import { Live } from './pages/Live';
import { Overview } from './pages/Overview';
import { Settings } from './pages/Settings';
import type { PageId } from './pages/types';

const NAV: { id: PageId; label: string; icon: typeof Activity }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live', label: 'Live Execution', icon: Activity },
  { id: 'explorer', label: 'Test Explorer', icon: ListChecks },
  { id: 'failures', label: 'Failure Analysis', icon: TriangleAlert },
  { id: 'history', label: 'Execution History', icon: HistoryIcon },
  { id: 'config', label: 'Configuration', icon: SlidersHorizontal },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

const OUTCOME_LABEL: Record<string, string> = {
  running: 'running',
  passed: 'passed',
  failed: 'failed',
  timedout: 'timed out',
  interrupted: 'interrupted',
  stopped: 'stopped',
  killed: 'killed',
  crashed: 'crashed',
  error: 'error',
};

function readRoute(): { page: PageId; param?: string } {
  const [, page, param] = window.location.hash.split('/');
  const id = NAV.find((n) => n.id === page)?.id ?? 'overview';
  return { page: id, param: param ? decodeURIComponent(param) : undefined };
}

export function App() {
  const [settings, updateSettings] = useSettings();
  const theme = useApplyTheme(settings.theme);
  const [route, setRoute] = useState(readRoute);
  const [testId, setTestId] = useState<string>();
  const server = useServer();
  const { runs: listed, project: runsProject, error: runsError } = useRunList(server.runsVersion);
  const [selected, setSelected] = useState<string | undefined>(() => new URLSearchParams(window.location.search).get('run') ?? undefined);
  const [discovery, setDiscovery] = useState<Discovery>();
  const [toast, setToast] = useState<string>();
  const [stopOpen, setStopOpen] = useState(false);
  const [signoffOpen, setSignoffOpen] = useState(false);
  const [runDialog, setRunDialog] = useState<{ open: boolean; prefill?: RunRequest }>({ open: false });
  const [viewedMeta, setViewedMeta] = useState<RunMeta>();

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Discovery: load once the server has it, again after each refresh.
  const discoveryAt = server.status?.discovery?.at;
  const discoveryError = server.status?.discovery?.error;
  useEffect(() => {
    if (!discoveryAt) return;
    getDiscovery()
      .then(setDiscovery)
      .catch(() => undefined);
  }, [discoveryAt]);

  // Follow the live run: a new run is selected as soon as it starts.
  const liveRunId = server.status?.current?.runId;
  const busy = !!server.status && server.status.phase !== 'idle';
  const lastLive = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (liveRunId && busy && liveRunId !== lastLive.current) {
      lastLive.current = liveRunId;
      setSelected(liveRunId);
      setTestId(undefined);
    }
  }, [liveRunId, busy]);

  // Another project was opened: start over with its runs and tests.
  const projectDir = server.status?.project.dir;
  const runs = useMemo(() => (runsProject && runsProject === projectDir ? listed : []), [listed, runsProject, projectDir]);
  const lastProject = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!projectDir) return;
    if (lastProject.current && lastProject.current !== projectDir) {
      setSelected(undefined);
      setTestId(undefined);
      setDiscovery(undefined);
      setViewedMeta(undefined);
      lastLive.current = undefined;
      const url = new URL(window.location.href);
      url.searchParams.delete('run');
      window.history.replaceState(null, '', url);
    }
    lastProject.current = projectDir;
  }, [projectDir]);

  // Otherwise default to the newest stored run.
  // (A list of another project, while switching, is not used.)
  const runsReady = !!runsProject && runsProject === projectDir;
  useEffect(() => {
    if (!runsReady || (selected && selected === liveRunId)) return;
    if (!selected || !runs.some((r) => r.runId === selected)) setSelected(runs[0]?.runId);
  }, [runsReady, selected, runs, liveRunId]);

  useEffect(() => {
    if (!selected) return;
    const url = new URL(window.location.href);
    url.searchParams.set('run', selected);
    window.history.replaceState(null, '', url);
  }, [selected]);

  const current = server.status?.current;
  const viewingLive = !!selected && selected === server.liveRunId && !!server.live;
  // Only runs of the current project are loaded (a switch leaves the old id selected for a moment).
  const known = !!selected && (selected === current?.runId || runs.some((r) => r.runId === selected));
  const view = useReplayedRun(viewingLive || !known ? undefined : selected, settings.replaySpeed, settings.autoplay);
  const state = viewingLive ? server.live : view.state;
  const replay = viewingLive ? null : view.replay;

  // Meta of the viewed run (report link, outcome).
  const listedOutcome = runs.find((r) => r.runId === selected)?.outcome;
  useEffect(() => {
    if (!selected || !known) return setViewedMeta(undefined);
    if (current?.runId === selected) return setViewedMeta(current);
    let alive = true;
    getRun(selected)
      .then((m) => alive && setViewedMeta(m))
      .catch(() => alive && setViewedMeta(undefined));
    return () => {
      alive = false;
    };
  }, [selected, known, listedOutcome, current]);

  const clock = useCallback(() => replay?.clock() ?? Date.now(), [replay]);
  const ticking = viewingLive ? state?.phase === 'running' : !!replay?.playing;
  const ticked = useTicker(ticking, clock);
  // The ticker can lag the newest event by one tick; never show time before it.
  const now = Math.max(ticked, state?.lastEventTs ?? 0);
  const { entries, loading: historyLoading } = useHistory(runs, route.page === 'history');
  const selectedTest = state && testId ? state.tests[testId] : undefined;

  const go = useCallback((page: PageId, param?: string) => {
    window.location.hash = `/${page}${param ? `/${encodeURIComponent(param)}` : ''}`;
  }, []);

  const showError = useCallback((e: unknown) => {
    setToast(e instanceof ApiError || e instanceof Error ? e.message : String(e));
  }, []);

  const control: Control = useMemo(
    () => ({
      connection: server.connection,
      status: server.status,
      discovery,
      discoveryError,
      busy,
      viewedMeta,
      viewingLive,
      log: server.log,
      start: async (request) => {
        try {
          const meta = await startRun({ stopGraceSeconds: settings.stopGraceSeconds, ...request });
          lastLive.current = meta.runId;
          setSelected(meta.runId);
          setTestId(undefined);
          setToast(undefined);
          return true;
        } catch (e) {
          showError(e);
          return false;
        }
      },
      requestStop: () => setStopOpen(true),
      openRunDialog: (prefill) => setRunDialog({ open: true, prefill }),
      refreshDiscovery: async () => {
        try {
          setDiscovery(await refreshDiscovery());
        } catch (e) {
          showError(e);
        }
      },
    }),
    [server.connection, server.status, server.log, discovery, discoveryError, busy, viewedMeta, viewingLive, settings.stopGraceSeconds, showError],
  );

  const runOptions = useMemo(
    () =>
      runs.map((r) => ({
        value: r.runId,
        label: `${r.runId.replace(/^run-/, '')} · ${formatDateTime(r.startedAt)} · ${OUTCOME_LABEL[r.outcome] ?? r.outcome}`,
      })),
    [runs],
  );

  const page = NAV.find((n) => n.id === route.page)!;
  const props = state && selected ? { state, runId: selected, now, openTest: setTestId, go, param: route.param } : null;
  const grace = current?.request.stopGraceSeconds ?? settings.stopGraceSeconds;

  const connectionLabel =
    server.connection === 'open'
      ? busy
        ? 'Connected · run in progress'
        : 'Connected'
      : server.connection === 'reconnecting'
        ? 'Reconnecting… nothing is lost'
        : 'Connecting…';

  return (
    <ControlContext.Provider value={control}>
      <div className="flex h-full">
        <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface md:flex">
          <div className="flex items-center gap-2 px-4 py-4">
            <FlaskConical size={20} className="text-accent" />
            <div className="min-w-0">
              <div className="text-sm font-semibold">Playwright Monitor</div>
              <a
                href="#/config"
                className="block truncate text-[11px] text-ink-2 hover:text-ink hover:underline"
                title={`${server.status?.project.dir ?? ''}\nChange the project on the Configuration page`}
              >
                {server.status?.project.name ?? 'pw-monitor'}
              </a>
            </div>
          </div>
          <nav className="flex-1 space-y-0.5 px-2" aria-label="Sections">
            {NAV.map((n) => (
              <a
                key={n.id}
                href={`#/${n.id}`}
                aria-current={route.page === n.id ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm',
                  route.page === n.id ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
                )}
              >
                <n.icon size={16} />
                {n.label}
                {n.id === 'failures' && state && state.counts.failed + state.counts.timedOut > 0 && (
                  <span className="ml-auto rounded-full bg-surface-2 px-1.5 text-[11px] text-ink tabular">
                    {state.counts.failed + state.counts.timedOut}
                  </span>
                )}
              </a>
            ))}
          </nav>
          <div className="space-y-1 border-t border-line p-4 text-[11px] text-ink-2" role="status">
            <div className="flex items-center gap-1.5">
              <span
                className={cn('size-2 rounded-full', server.connection !== 'open' && 'pulse')}
                style={{
                  background: server.connection === 'open' ? (busy ? 'var(--st-running)' : 'var(--st-passed)') : 'var(--st-flaky)',
                }}
              />
              {connectionLabel}
            </div>
            {server.status && <div>Playwright {server.status.project.playwrightVersion}</div>}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-5 py-3">
            <div className="mr-auto min-w-0">
              <div className="flex items-center gap-3">
                <h1 className="text-lg font-semibold">{page.label}</h1>
                {state && <PhaseBadge phase={state.phase} />}
              </div>
              {state && <div className="mt-0.5 font-mono text-xs text-ink-2">Execution ID: {state.runId}</div>}
            </div>

            {runs.length > 0 && (
              <Select
                label="Run"
                value={selected ?? ''}
                onChange={(v) => {
                  setSelected(v);
                  setTestId(undefined);
                }}
                options={runOptions}
                className="w-96"
              />
            )}

            {viewingLive && state?.phase === 'running' && (
              <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs font-medium">
                <span className="pulse size-2 rounded-full" style={{ background: 'var(--st-running)' }} />
                Live
              </span>
            )}

            {replay && (
              <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-1.5 py-1">
                <button
                  onClick={replay.playing ? replay.pause : replay.play}
                  className="rounded p-1 text-ink hover:bg-surface"
                  aria-label={replay.playing ? 'Pause replay' : 'Replay this run'}
                >
                  {replay.playing ? <Pause size={15} /> : <Play size={15} />}
                </button>
                <button onClick={replay.restart} className="rounded p-1 text-ink hover:bg-surface" aria-label="Replay from the start">
                  <RotateCcw size={15} />
                </button>
                <button onClick={replay.finish} className="rounded p-1 text-ink hover:bg-surface" aria-label="Skip to the end">
                  <FastForward size={15} />
                </button>
                <Segmented<number>
                  label="Replay speed"
                  value={replay.speed}
                  onChange={(s) => {
                    replay.setSpeed(s);
                    updateSettings({ replaySpeed: s });
                  }}
                  options={[1, 2, 5, 20].map((s) => ({ value: s, label: `${s}×` }))}
                />
              </div>
            )}

            {state && selected && (
              <button
                onClick={() => setSignoffOpen(true)}
                disabled={busy && selected === current?.runId}
                title={busy && selected === current?.runId ? 'Available when the run has finished' : 'Go / no-go sign-off report (PDF) for this run'}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium text-ink hover:bg-surface-2 disabled:opacity-45"
              >
                <FileCheck2 size={15} /> Sign-off
              </button>
            )}

            <button
              onClick={() => updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' })}
              className="rounded-md border border-line p-2 text-ink-2 hover:text-ink"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </header>

          {toast && (
            <div role="alert" className="flex items-start gap-3 border-b border-line bg-[color:var(--st-failed)]/10 px-5 py-2.5 text-sm">
              <TriangleAlert size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--st-failed)' }} />
              <pre className="flex-1 font-sans whitespace-pre-wrap">{toast}</pre>
              <button onClick={() => setToast(undefined)} aria-label="Dismiss" className="text-ink-2 hover:text-ink">
                <X size={16} />
              </button>
            </div>
          )}

          {viewedMeta && (viewedMeta.outcome === 'error' || viewedMeta.outcome === 'crashed') && viewedMeta.message && (
            <div role="alert" className="border-b border-line bg-surface-2 px-5 py-2.5 text-sm">
              <strong className="font-semibold">{viewedMeta.outcome === 'error' ? 'The run did not start:' : 'The runner crashed:'}</strong>
              <pre className="mt-1 max-h-40 overflow-auto text-xs whitespace-pre-wrap text-ink-2">{viewedMeta.message}</pre>
            </div>
          )}

          <main className="flex-1 overflow-y-auto p-5">
            {route.page === 'settings' ? (
              <Settings settings={settings} update={updateSettings} />
            ) : route.page === 'history' ? (
              <History
                entries={entries}
                loading={historyLoading}
                currentRunId={selected}
                onOpen={(r) => {
                  setSelected(r);
                  go('overview');
                }}
              />
            ) : route.page === 'config' && !props ? (
              <div className="space-y-4">
                <ProjectPicker />
                <Empty>No runs in this project yet. The rest of the configuration shows after its first run.</Empty>
              </div>
            ) : runsError && !server.status ? (
              <Empty>Cannot reach the pw-monitor server: {runsError}</Empty>
            ) : !selected && !runs.length ? (
              <Empty>
                <p>No runs yet. Start one here, or use Run… to pick projects, tags or files.</p>
                <div className="mt-6 flex justify-center">
                  <ExecutionButtons state={null} />
                </div>
              </Empty>
            ) : viewedMeta?.outcome === 'error' && !state ? (
              <Empty>This run stopped before any test started. The reason is shown above.</Empty>
            ) : view.error && !viewingLive ? (
              <Empty>
                Could not load {selected}: {view.error}
              </Empty>
            ) : !props ? (
              <Empty>{busy && selected === current?.runId ? 'Starting Playwright…' : 'Loading run…'}</Empty>
            ) : route.page === 'overview' ? (
              <Overview {...props} />
            ) : route.page === 'live' ? (
              <Live {...props} />
            ) : route.page === 'explorer' ? (
              <Explorer {...props} />
            ) : route.page === 'failures' ? (
              <Failures {...props} />
            ) : (
              <Config {...props} />
            )}
          </main>
        </div>

        {selectedTest && state && selected && (
          <>
            <div className="fixed inset-0 z-30 bg-black/20" onClick={() => setTestId(undefined)} aria-hidden />
            <TestDetail run={state} runId={selected} test={selectedTest} now={now} onClose={() => setTestId(undefined)} />
          </>
        )}

        <StopDialog
          open={stopOpen}
          onClose={() => setStopOpen(false)}
          graceSeconds={grace}
          running={server.live?.counts.running ?? 0}
          onConfirm={() => void stopRun(grace).catch(showError)}
        />
        {selected && !(busy && selected === current?.runId) && (
          <SignoffDialog open={signoffOpen} onClose={() => setSignoffOpen(false)} runId={selected} />
        )}
        <RunDialog open={runDialog.open} prefill={runDialog.prefill} settings={settings} onClose={() => setRunDialog({ open: false })} />
      </div>
    </ControlContext.Provider>
  );
}
