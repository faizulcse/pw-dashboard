import { Play, RotateCcw, Square } from 'lucide-react';
import { durationStats, failureGroups, resultsByProject, slowestTests } from '../../shared/analytics';
import { elapsed, environmentOf, passRate } from '../../shared/run-state';
import { HBar, Legend, StackedCounts, StatusDistribution, StatusStackBar, TimelineChart, statusSegments } from '../components/charts';
import { Button, Card, CardHeader, Empty, KeyValues, StatusBadge } from '../components/ui';
import { formatDuration, formatPercent, formatTime } from '../lib/format';
import { STATUS } from '../lib/status';
import type { PageProps } from './types';

function Kpi({ label, value, hint, color }: { label: string; value: string | number; hint?: string; color?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <div className="flex items-center gap-1.5 text-xs text-ink-2">
        {color && <span className="size-2 rounded-full" style={{ background: color }} aria-hidden />}
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold text-ink">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-ink-2">{hint}</div>}
    </div>
  );
}

export function Overview({ state, now, openTest, go }: PageProps) {
  const c = state.counts;
  const rate = passRate(c);
  const progress = c.total ? c.done / c.total : 0;
  const duration = elapsed(state, now);
  const groups = failureGroups(state, 5);
  const running = state.order.map((id) => state.tests[id]).filter((t) => t.status === 'running');
  const lanes = Object.values(state.workers).sort((a, b) => a.parallelIndex - b.parallelIndex);
  const slow = slowestTests(state, 5);
  const stats = durationStats(state);
  const first = state.config.projects[0];
  const env = environmentOf(state.config);
  const isRunning = state.phase === 'running';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <Kpi label="Total tests" value={c.total} hint={`${state.config.projects.length} projects`} />
        <Kpi label="Passed" value={c.passed} color={STATUS.passed.color} />
        <Kpi label="Failed" value={c.failed + c.timedOut} color={STATUS.failed.color} hint={c.timedOut ? `${c.timedOut} timed out` : undefined} />
        <Kpi label="Flaky" value={c.flaky} color={STATUS.flaky.color} hint="passed on retry" />
        <Kpi label="Skipped" value={c.skipped} color={STATUS.skipped.color} />
        <Kpi label="Running" value={c.running + c.retrying} color={STATUS.running.color} hint={c.retrying ? `${c.retrying} retry queued` : undefined} />
        <Kpi
          label={isRunning ? 'Pending' : 'Not run'}
          value={isRunning ? c.pending : c.notRun + c.pending}
          color={STATUS.pending.color}
          hint={!isRunning && c.interrupted ? `${c.interrupted} interrupted` : undefined}
        />
        <Kpi label="Pass rate" value={formatPercent(rate)} hint="of tests that ran" />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Execution progress"
            subtitle={`${c.done} of ${c.total} tests finished · ${formatDuration(duration)} elapsed`}
            action={<span className="text-2xl font-semibold tabular">{formatPercent(progress)}</span>}
          />
          <div className="space-y-3 px-4 pb-4">
            <StatusStackBar counts={c} height={16} />
            <Legend
              items={statusSegments(c).map((s) => ({ color: STATUS[s.status].color, label: STATUS[s.status].label, value: String(s.count) }))}
            />
            <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3 sm:grid-cols-4">
              {[
                ['Started', formatTime(state.startTime)],
                [isRunning ? 'Elapsed' : 'Duration', formatDuration(duration)],
                ['Average per test', formatDuration(stats.measured ? stats.average : undefined)],
                isRunning
                  ? ['Estimated remaining', c.done ? `≈ ${formatDuration((duration / c.done) * (c.total - c.done))}` : '–']
                  : ['Finished', formatTime(state.endTime)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-ink-2">{k}</dt>
                  <dd className="mt-0.5 text-base font-semibold text-ink tabular">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Card>

        <Card>
          <CardHeader title="Execution controls" subtitle="Start and Stop drive Playwright from Phase 4 and 5" />
          <div className="space-y-3 px-4 pb-4">
            <div className="flex flex-wrap gap-2">
              <Button disabled title="Available when the server runs Playwright (Phase 4)">
                <Play size={14} /> Start all
              </Button>
              <Button disabled title="Available when the server runs Playwright (Phase 4)">
                <RotateCcw size={14} /> Run failed
              </Button>
              <Button variant="danger" disabled title="Available in Phase 5">
                <Square size={14} /> Stop
              </Button>
            </div>
            <KeyValues
              items={[
                ['Environment', env ?? 'not set'],
                ['Browser', [...new Set(state.config.projects.map((p) => p.use.browserName ?? 'chromium'))].join(', ')],
                ['Workers', state.config.workers],
                ['Retries', first?.retries ?? 0],
                ['Started', formatTime(state.startTime)],
                ['Duration', formatDuration(duration)],
              ]}
            />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Execution timeline" subtitle="Tests finished over run time, by result" />
          <div className="px-2 pb-4">
            <TimelineChart points={state.timeline} total={c.total} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Test status distribution" subtitle="Share of all tests in this run" />
          <div className="px-4 pb-4">
            <StatusDistribution counts={c} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Top failure reasons"
            subtitle="Failing tests grouped by error type"
            action={
              <Button size="sm" variant="ghost" onClick={() => go('failures')}>
                All reasons
              </Button>
            }
          />
          <div className="px-3 pb-3">
            {groups.length ? (
              <HBar
                rows={groups.map((g, i) => ({
                  key: g.category,
                  label: `${i + 1}. ${g.category}`,
                  value: g.count,
                  hint: `${g.count} failing tests · ${formatPercent(g.share, 0)} · e.g. ${g.sample}`,
                }))}
                format={(v) => String(v)}
                color="var(--st-failed)"
                onSelect={(category) => go('failures', category)}
              />
            ) : (
              <Empty>No failures {isRunning ? 'so far' : 'in this run'}.</Empty>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Workers" subtitle={`${lanes.filter((l) => l.testId).length} busy of ${state.config.workers}`} />
          <ul className="divide-y divide-line px-4 pb-3">
            {lanes.length === 0 && <Empty>No worker has started yet.</Empty>}
            {lanes.map((l) => {
              const t = l.testId ? state.tests[l.testId] : undefined;
              const busy = l.busyMs + (l.since ? Math.max(0, now - l.since) : 0);
              return (
                <li key={l.parallelIndex} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-16 shrink-0 text-ink-2">Worker {l.parallelIndex}</span>
                  {t ? (
                    <button className="min-w-0 flex-1 text-left" onClick={() => openTest(t.testId)}>
                      <span className="flex items-center gap-2">
                        <StatusBadge status="running" compact />
                        <span className="truncate font-medium text-ink">{t.title}</span>
                      </span>
                      <span className="block truncate pl-6 text-xs text-ink-2">{t.currentStep ?? t.file}</span>
                    </button>
                  ) : (
                    <span className="flex-1 text-ink-3">idle</span>
                  )}
                  <span className="shrink-0 text-right text-xs text-ink-2 tabular">
                    {l.testsRun} tests · {duration ? formatPercent(busy / duration, 0) : '–'} busy
                  </span>
                </li>
              );
            })}
          </ul>
          {running.length > lanes.filter((l) => l.testId).length && (
            <p className="px-4 pb-3 text-xs text-ink-2">{running.length} tests running.</p>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Results by project" subtitle="Browser and device projects side by side" />
          <div className="px-2 pb-4">
            <StackedCounts rows={resultsByProject(state).map((p) => ({ name: p.project, counts: p.counts }))} />
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Slowest tests"
            subtitle={`Average ${formatDuration(stats.average)} per attempt · fastest ${formatDuration(stats.fastest?.attemptDuration)}`}
          />
          <div className="px-3 pb-3">
            {slow.length ? (
              <HBar
                rows={slow.map((t) => ({ key: t.testId, label: `${t.title} · ${t.project}`, value: t.attemptDuration }))}
                format={formatDuration}
                onSelect={openTest}
              />
            ) : (
              <Empty>No finished tests yet.</Empty>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
