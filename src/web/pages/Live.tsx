import { BrowserIcon, DeviceIcon, type BrowserKind, type DeviceKind } from '../components/BrowserIcon';
import { Download, Eye, EyeOff, Play, Search } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import type { SafeProject } from '../../shared/events';
import type { LiveStatus, TestState } from '../../shared/run-state';
import { STATUS_ORDER } from '../../shared/run-state';
import { Button, Card, Empty, Input, Select, StatusBadge, Th } from '../components/ui';
import { cn, formatDuration, formatTime } from '../lib/format';
import { STATUS } from '../lib/status';
import { download, toCsv, toJson } from '../lib/export';
import { useControl } from '../lib/control';
import { BrowserSessions } from '../components/Browsers';
import { LiveScreen } from '../components/LiveScreen';
import type { PageProps } from './types';

type SortKey = 'order' | 'title' | 'duration' | 'status' | 'start';

const STATUS_RANK = Object.fromEntries(STATUS_ORDER.map((s, i) => [s, i])) as Record<LiveStatus, number>;

/** The browser and the device (preset name, or desktop / mobile with the viewport) a project runs its tests in. */
export function browserDevice(project?: SafeProject): { browser: string; device: string; browserKind?: BrowserKind; deviceKind?: DeviceKind } {
  const use = project?.use;
  if (!use) return { browser: '–', device: '' };
  const channel = use.channel ?? '';
  const browserKind: BrowserKind = channel.startsWith('chrome')
    ? 'chrome'
    : channel.startsWith('msedge')
      ? 'edge'
      : use.browserName === 'firefox'
        ? 'firefox'
        : use.browserName === 'webkit'
          ? 'webkit'
          : 'chromium';
  const deviceKind: DeviceKind = /ipad|tablet|\btab\b|galaxy tab|nexus (7|9|10)|kindle/i.test(use.deviceName ?? '')
    ? 'tablet'
    : use.isMobile
      ? 'mobile'
      : 'desktop';
  const browser = channel.startsWith('chrome')
    ? `Chrome${channel === 'chrome' ? '' : ` ${channel.slice(7)}`}`
    : channel.startsWith('msedge')
      ? `Edge${channel === 'msedge' ? '' : ` ${channel.slice(7)}`}`
      : ({ chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' } as Record<string, string>)[use.browserName ?? 'chromium'] ??
        use.browserName ??
        'Chromium';
  const size = use.viewport ? `${use.viewport.width}×${use.viewport.height}` : '';
  const device = use.deviceName ?? [use.isMobile ? 'Mobile' : 'Desktop', size].filter(Boolean).join(' ');
  return { browser, device, browserKind, deviceKind };
}

function startOf(t: TestState): number {
  return t.attempts[0]?.startTime ?? Number.MAX_SAFE_INTEGER;
}

export function Live({ state, now, openTest, param }: PageProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string>(param ?? 'all');
  const [project, setProject] = useState('all');
  const [file, setFile] = useState('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'order', dir: 'asc' });
  const control = useControl();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Live view is on for the run in progress: its Chromium-based browsers can be watched.
  const liveView = control.status?.current?.runId === state.runId && control.status.current.request.options?.liveView === true;
  // Running tests whose browser is shown under their row (Live view).
  const [watching, setWatching] = useState<Set<string>>(new Set());
  const toggleWatch = (id: string) =>
    setWatching((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const known = control.discovery ? new Set(control.discovery.tests.map((t) => t.testId)) : null;
  const pick = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const tests = useMemo(() => state.order.map((id) => state.tests[id]), [state.order, state.tests]);
  const files = useMemo(() => [...new Set(tests.map((t) => t.file))].sort(), [tests]);
  const projects = state.config.projects.map((p) => p.name);
  const devices = useMemo(
    () => new Map(state.config.projects.map((p) => [p.name, browserDevice(p)])),
    [state.config.projects],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = tests.filter(
      (t) =>
        (status === 'all' ||
          t.status === status ||
          (status === 'failedAny' && (t.status === 'failed' || t.status === 'timedOut' || t.status === 'interrupted'))) &&
        (project === 'all' || t.project === project) &&
        (file === 'all' || t.file === file) &&
        (!q ||
          t.title.toLowerCase().includes(q) ||
          t.suitePath.join(' ').toLowerCase().includes(q) ||
          t.file.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q)) ||
          (t.errorSummary ?? '').toLowerCase().includes(q)),
    );
    const dir = sort.dir === 'asc' ? 1 : -1;
    const by: Record<SortKey, (a: TestState, b: TestState) => number> = {
      order: () => 0,
      title: (a, b) => a.title.localeCompare(b.title),
      duration: (a, b) => a.duration - b.duration,
      status: (a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status],
      start: (a, b) => startOf(a) - startOf(b),
    };
    return sort.key === 'order' ? filtered : [...filtered].sort((a, b) => by[sort.key](a, b) * dir);
  }, [tests, query, status, project, file, sort]);

  const toggle = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'duration' ? 'desc' : 'asc' }));
  const sorted = (key: SortKey) => (sort.key === key ? sort.dir : false);
  const current = tests.filter((t) => t.status === 'running');

  return (
    <div className="space-y-4">
      {state.dryRun && (
        <div className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
          <span className="font-semibold text-ink">Dry run.</span> The tests below were listed (<code className="font-mono">--list</code>), not
          run: no browser opened and every test shows as Not run.
        </div>
      )}
      {current.length > 0 && (
        <Card className="border-[color:var(--st-running)]/40">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm">
            <span className="text-xs font-semibold tracking-wide text-ink-2 uppercase">Now running</span>
            {current.slice(0, 6).map((t) => (
              <button key={t.testId} onClick={() => openTest(t.testId)} className="flex min-w-0 items-center gap-2 text-left">
                <StatusBadge status="running" compact />
                <span className="truncate font-medium">{t.title}</span>
                <span className="text-xs text-ink-2 tabular">{formatDuration(now - (t.attempts.at(-1)?.startTime ?? now))}</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tests, tags, errors"
            aria-label="Search tests"
            className="w-64 pl-8"
          />
        </div>
        <Select
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: 'All statuses' },
            { value: 'failedAny', label: 'Any failure' },
            ...STATUS_ORDER.map((s) => ({ value: s, label: STATUS[s].label })),
          ]}
        />
        <Select
          label="Project"
          value={project}
          onChange={setProject}
          options={[{ value: 'all', label: 'All projects' }, ...projects.map((p) => ({ value: p, label: p }))]}
        />
        <Select
          label="File"
          value={file}
          onChange={setFile}
          className="max-w-56"
          options={[{ value: 'all', label: 'All files' }, ...files.map((f) => ({ value: f, label: f }))]}
        />
        <span className="ml-auto text-xs text-ink-2 tabular">
          {rows.length} of {tests.length} tests
        </span>
        {picked.size > 0 && (
          <>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
              Clear ({picked.size})
            </Button>
            <Button
              size="sm"
              variant="default"
              disabled={control.busy || control.connection !== 'open'}
              title={control.busy ? 'A run is in progress' : 'Run the selected tests in their projects'}
              onClick={() => void control.start({ testIds: [...picked] }).then((ok) => ok && setPicked(new Set()))}
            >
              <Play size={13} /> Run selected ({picked.size})
            </Button>
          </>
        )}
        <Button size="sm" onClick={() => download(`${state.runId}.csv`, toCsv(rows), 'text/csv')}>
          <Download size={13} /> CSV
        </Button>
        <Button size="sm" onClick={() => download(`${state.runId}.json`, toJson(state, rows), 'application/json')}>
          <Download size={13} /> JSON
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] text-sm">
            <thead className="border-b border-line bg-surface-2/60">
              <tr>
                <Th className="w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all shown tests"
                    className="size-4 accent-[var(--accent)]"
                    checked={rows.length > 0 && rows.every((t) => picked.has(t.testId))}
                    onChange={(e) =>
                      setPicked(e.target.checked ? new Set(rows.filter((t) => !known || known.has(t.testId)).map((t) => t.testId)) : new Set())
                    }
                  />
                </Th>
                <Th onClick={() => toggle('title')} sorted={sorted('title')}>
                  Test
                </Th>
                <Th>Project</Th>
                <Th>Browser / device</Th>
                <Th onClick={() => toggle('status')} sorted={sorted('status')}>
                  Status
                </Th>
                <Th>Worker</Th>
                <Th onClick={() => toggle('start')} sorted={sorted('start')}>
                  Start
                </Th>
                <Th onClick={() => toggle('duration')} sorted={sorted('duration')} className="text-right">
                  Duration
                </Th>
                <Th className="text-right">Retry</Th>
                <Th>Error</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((t) => {
                const last = t.attempts.at(-1);
                const running = t.status === 'running';
                const duration = running && last ? Math.max(0, now - last.startTime) : t.duration;
                const kind = devices.get(t.project)?.browserKind;
                // Live view streams Chromium-based browsers only.
                const watchable = liveView && running && !!last && last.workerIndex >= 0 && (kind === 'chromium' || kind === 'chrome' || kind === 'edge');
                const watched = watchable && watching.has(t.testId);
                return (
                  <Fragment key={t.testId}>
                    <tr
                      onClick={() => openTest(t.testId)}
                      className={cn('cursor-pointer hover:bg-surface-2', running && 'bg-[color:var(--st-running)]/[0.07]')}
                      style={running ? { boxShadow: 'inset 3px 0 0 var(--st-running)' } : undefined}
                    >
                      <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${t.title}`}
                          className="size-4 accent-[var(--accent)]"
                          disabled={!!known && !known.has(t.testId)}
                          title={known && !known.has(t.testId) ? 'This test no longer exists in the project' : undefined}
                          checked={picked.has(t.testId)}
                          onChange={() => pick(t.testId)}
                        />
                      </td>
                      <td className="max-w-[340px] px-3 py-2">
                        <div className="truncate font-medium text-ink">{t.title}</div>
                        <div className="truncate text-xs text-ink-2">
                          {running && t.currentStep ? (
                            <span className="text-accent-ink">▸ {t.currentStep}</span>
                          ) : (
                            <>
                              <span className="font-mono">
                                {t.file}:{t.line}
                              </span>
                              {t.suitePath.length > 0 && ` · ${t.suitePath.join(' › ')}`}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-ink-2">{t.project}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {(() => {
                          const bd = devices.get(t.project);
                          return (
                            <>
                              <div className="flex items-center gap-1.5 text-ink">
                                {bd?.browserKind && <BrowserIcon kind={bd.browserKind} className="shrink-0" />}
                                <span className="truncate">{bd?.browser ?? '–'}</span>
                              </div>
                              {bd?.device && (
                                <div className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2">
                                  {bd.deviceKind && <DeviceIcon kind={bd.deviceKind} className="ml-px shrink-0" />}
                                  <span className="truncate">{bd.device}</span>
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={t.status} />
                          {watchable && (
                            <button
                              type="button"
                              aria-expanded={watched}
                              aria-label={`${watched ? 'Stop watching' : 'Watch'} ${t.title}`}
                              title={watched ? 'Hide the live view' : 'Watch the browser of this test'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWatch(t.testId);
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-accent-ink hover:bg-surface-2"
                            >
                              {watched ? <EyeOff size={12} /> : <Eye size={12} />}
                              {watched ? 'Hide' : 'Watch'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-ink-2 tabular">{last && last.parallelIndex >= 0 ? `#${last.parallelIndex}` : '–'}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-ink-2 tabular">{formatTime(t.attempts[0]?.startTime)}</td>
                      <td className="px-3 py-2 text-right text-ink tabular">{last ? formatDuration(duration) : '–'}</td>
                      <td className="px-3 py-2 text-right text-ink-2 tabular">{Math.max(0, t.attempts.length - 1) || '–'}</td>
                      <td className="max-w-[320px] truncate px-3 py-2 text-xs text-ink-2" title={t.errorSummary}>
                        {t.errorSummary ?? ''}
                      </td>
                    </tr>
                    {watched && (
                      <tr className="bg-[color:var(--st-running)]/[0.04]">
                        <td colSpan={10} className="px-3 py-3">
                          <LiveScreen runId={state.runId} worker={last.workerIndex} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && <Empty>No tests match these filters.</Empty>}
        </div>
      </Card>
      <BrowserSessions />
    </div>
  );
}
