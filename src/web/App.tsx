import {
  Activity,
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
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TestDetail } from './components/TestDetail';
import { Empty, PhaseBadge, Segmented, Select } from './components/ui';
import { cn, formatDateTime } from './lib/format';
import { useApplyTheme, useHistory, useReplayedRun, useRunFiles, useSettings, useTicker } from './lib/hooks';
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

function readRoute(): { page: PageId; param?: string } {
  const [, page, param] = window.location.hash.split('/');
  const id = NAV.find((n) => n.id === page)?.id ?? 'overview';
  return { page: id, param: param ? decodeURIComponent(param) : undefined };
}

function readRun(): string | undefined {
  return new URLSearchParams(window.location.search).get('run') ?? undefined;
}

export function App() {
  const [settings, updateSettings] = useSettings();
  const theme = useApplyTheme(settings.theme);
  const [route, setRoute] = useState(readRoute);
  const [testId, setTestId] = useState<string>();
  const { files, error: filesError } = useRunFiles();
  const [file, setFile] = useState<string | undefined>(readRun);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Default to the newest recorded run, and follow a new run when one starts
  // while the newest run was being viewed.
  const newestRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const newest = files[0]?.file;
    if (!newest) return;
    if (!file || (newestRef.current && newest !== newestRef.current && file === newestRef.current)) setFile(newest);
    newestRef.current = newest;
  }, [file, files]);

  useEffect(() => {
    if (!file) return;
    const url = new URL(window.location.href);
    url.searchParams.set('run', file);
    window.history.replaceState(null, '', url);
    setTestId(undefined);
  }, [file]);

  const go = useCallback((page: PageId, param?: string) => {
    window.location.hash = `/${page}${param ? `/${encodeURIComponent(param)}` : ''}`;
  }, []);

  const view = useReplayedRun(file, settings.replaySpeed, settings.autoplay);
  const replay = view.replay;
  const clock = useCallback(() => replay?.clock() ?? Date.now(), [replay]);
  const ticked = useTicker(!!replay?.playing || view.live, clock);
  const { entries, loading: historyLoading } = useHistory(route.page === 'history' ? files : []);
  const state = view.state;
  // The ticker can lag the newest event by one tick; never show time before it.
  const now = Math.max(ticked, state?.lastEventTs ?? 0);
  const selectedTest = state && testId ? state.tests[testId] : undefined;

  const runOptions = useMemo(
    () => files.map((f) => ({ value: f.file, label: `${f.file.replace(/\.ndjson$/, '')} · ${formatDateTime(f.modified)}` })),
    [files],
  );

  const current = NAV.find((n) => n.id === route.page)!;
  const props = state && file ? { state, file, now, openTest: setTestId, go, param: route.param } : null;

  return (
    <div className="flex h-full">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface md:flex">
        <div className="flex items-center gap-2 px-4 py-4">
          <FlaskConical size={20} className="text-accent" />
          <div>
            <div className="text-sm font-semibold">Playwright Monitor</div>
            <div className="text-[11px] text-ink-2">pw-monitor</div>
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
        <div className="space-y-1 border-t border-line p-4 text-[11px] text-ink-2">
          <div className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-full"
              style={{ background: filesError ? 'var(--st-failed)' : view.live ? 'var(--st-running)' : 'var(--st-passed)' }}
            />
            {filesError ? 'Server unreachable' : view.live ? 'Connected · following a live run' : 'Connected · recorded runs'}
          </div>
          <div>{view.live ? 'New events every second.' : 'New runs appear here as they start.'}</div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-5 py-3">
          <div className="mr-auto min-w-0">
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-semibold">{current.label}</h1>
              {state && <PhaseBadge phase={state.phase} />}
            </div>
            {state && <div className="mt-0.5 font-mono text-xs text-ink-2">Execution ID: {state.runId}</div>}
          </div>

          {files.length > 0 && (
            <Select label="Recorded run" value={file ?? ''} onChange={setFile} options={runOptions} className="w-80" />
          )}

          {view.live && (
            <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs font-medium">
              <span className="pulse size-2 rounded-full" style={{ background: 'var(--st-running)' }} />
              Following live run
            </span>
          )}

          {replay && !view.live && (
            <div className="flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-1.5 py-1">
              <button
                onClick={replay.playing ? replay.pause : replay.play}
                className="rounded p-1 text-ink hover:bg-surface"
                aria-label={replay.playing ? 'Pause replay' : 'Play replay'}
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
              <span className="w-24 px-1 text-right text-[11px] text-ink-2 tabular">
                {replay.finished ? 'replayed' : `event ${replay.position}/${replay.length}`}
              </span>
            </div>
          )}

          <button
            onClick={() => updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' })}
            className="rounded-md border border-line p-2 text-ink-2 hover:text-ink"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </header>

        <main className="flex-1 overflow-y-auto p-5">
          {route.page === 'settings' ? (
            <Settings settings={settings} update={updateSettings} />
          ) : route.page === 'history' ? (
            <History
              entries={entries}
              loading={historyLoading}
              currentFile={file}
              onOpen={(f) => {
                setFile(f);
                go('overview');
              }}
            />
          ) : filesError ? (
            <Empty>Cannot reach the pw-monitor server: {filesError}</Empty>
          ) : !files.length ? (
            <Empty>
              No recorded runs yet. Run your tests with the pw-monitor reporter, then reload.
              <br />
              <code className="mt-2 inline-block rounded bg-surface-2 px-2 py-1 text-xs">npm run sample -- --reporter=dot,$PWD/dist/reporter.cjs</code>
            </Empty>
          ) : view.error ? (
            <Empty>Could not load {file}: {view.error}</Empty>
          ) : !props ? (
            <Empty>Loading run…</Empty>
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

      {selectedTest && state && file && (
        <>
          <div className="fixed inset-0 z-30 bg-black/20" onClick={() => setTestId(undefined)} aria-hidden />
          <TestDetail run={state} file={file} test={selectedTest} now={now} onClose={() => setTestId(undefined)} />
        </>
      )}
    </div>
  );
}
