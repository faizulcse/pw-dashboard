import { ArrowRight, Download } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { compareRuns, type TestChange } from '../../shared/analytics';
import { StatusStackBar, TrendChart } from '../components/charts';
import { Badge, Button, Card, CardHeader, Empty, PhaseBadge, Select, StatusBadge, Th } from '../components/ui';
import type { HistoryEntry } from '../lib/hooks';
import { download, toCsv, toJson } from '../lib/export';
import { cn, formatDateTime, formatDuration, formatPercent } from '../lib/format';

function shortId(runId: string): string {
  return runId.replace(/^run-/, '');
}

function ChangeList({ title, items, empty, note }: { title: string; items: TestChange[]; empty: string; note?: (c: TestChange) => string }) {
  return (
    <div>
      <h3 className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
        {title} <span className="font-normal text-ink-2 tabular">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-ink-2">{empty}</p>
      ) : (
        <ul className="space-y-1">
          {items.slice(0, 12).map((c) => (
            <li key={c.testId} className="flex items-center gap-2 text-sm">
              {c.before && <StatusBadge status={c.before.status} compact />}
              {c.before && c.after && <ArrowRight size={12} className="text-ink-3" />}
              {c.after && <StatusBadge status={c.after.status} compact />}
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              <span className="text-xs text-ink-2">{note ? note(c) : c.project}</span>
            </li>
          ))}
          {items.length > 12 && <li className="text-xs text-ink-2">and {items.length - 12} more</li>}
        </ul>
      )}
    </div>
  );
}

export function History({
  entries,
  loading,
  currentRunId,
  onOpen,
}: {
  entries: HistoryEntry[];
  loading: boolean;
  currentRunId?: string;
  onOpen: (runId: string) => void;
}) {
  const [baseline, setBaseline] = useState<string>('');
  const [current, setCurrent] = useState<string>('');
  useEffect(() => {
    if (entries.length >= 2 && (!baseline || !current)) {
      setCurrent(entries[0].runId);
      setBaseline(entries[1].runId);
    }
  }, [entries, baseline, current]);

  const trend = useMemo(
    () =>
      [...entries].reverse().map((e) => ({
        name: shortId(e.state.runId).slice(-11),
        passRate: e.summary.passRate ?? 0,
        duration: e.summary.duration,
        failures: e.summary.counts.failed + e.summary.counts.timedOut,
      })),
    [entries],
  );

  const a = entries.find((e) => e.runId === baseline);
  const b = entries.find((e) => e.runId === current);
  const diff = a && b && a !== b ? compareRuns(a.state, b.state) : null;

  if (loading && !entries.length) return <Empty>Loading runs…</Empty>;
  if (!entries.length) return <Empty>No recorded runs yet.</Empty>;

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <CardHeader title="Executions" subtitle={`${entries.length} recorded runs, newest first. Open one to replay it.`} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-y border-line bg-surface-2/60">
              <tr>
                <Th>Execution</Th>
                <Th>Status</Th>
                <Th>Environment</Th>
                <Th>Projects</Th>
                <Th className="w-48">Results</Th>
                <Th className="text-right">Tests</Th>
                <Th className="text-right">Pass rate</Th>
                <Th className="text-right">Duration</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {entries.map((e) => {
                const c = e.summary.counts;
                return (
                  <tr key={e.runId} className={cn(e.runId === currentRunId && 'bg-surface-2')}>
                    <td className="px-3 py-2">
                      <div className="font-mono text-xs text-ink">{e.state.runId}</div>
                      <div className="text-xs text-ink-2">{formatDateTime(e.state.startTime)}</div>
                    </td>
                    <td className="px-3 py-2">
                      <PhaseBadge phase={e.state.phase} />
                    </td>
                    <td className="px-3 py-2 text-ink-2">{e.summary.environment ?? '–'}</td>
                    <td className="px-3 py-2 text-xs text-ink-2">{e.summary.projects.join(', ')}</td>
                    <td className="px-3 py-2">
                      <StatusStackBar counts={c} height={8} />
                      <div className="mt-1 text-[11px] text-ink-2 tabular">
                        {c.passed} passed · {c.failed + c.timedOut} failed · {c.flaky} flaky · {c.skipped} skipped
                        {c.notRun ? ` · ${c.notRun} not run` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular">{c.total}</td>
                    <td className="px-3 py-2 text-right tabular">{formatPercent(e.summary.passRate)}</td>
                    <td className="px-3 py-2 text-right tabular">{formatDuration(e.summary.duration)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <Button size="sm" variant="ghost" onClick={() => onOpen(e.runId)}>
                        Open
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Download ${e.state.runId} as JSON`}
                        onClick={() =>
                          download(`${e.state.runId}.json`, toJson(e.state, e.state.order.map((id) => e.state.tests[id])), 'application/json')
                        }
                      >
                        <Download size={13} /> JSON
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Download ${e.state.runId} as CSV`}
                        onClick={() => download(`${e.state.runId}.csv`, toCsv(e.state.order.map((id) => e.state.tests[id])), 'text/csv')}
                      >
                        CSV
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {entries.length > 1 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader title="Pass rate" subtitle="Per execution, oldest to newest" />
            <div className="px-2 pb-3">
              <TrendChart data={trend} dataKey="passRate" label="Pass rate" format={(v) => formatPercent(v, 0)} domain={[0, 1]} color="var(--st-passed)" />
            </div>
          </Card>
          <Card>
            <CardHeader title="Failures" subtitle="Failing tests per execution" />
            <div className="px-2 pb-3">
              <TrendChart data={trend} dataKey="failures" label="Failures" format={(v) => String(Math.round(v))} color="var(--st-failed)" />
            </div>
          </Card>
          <Card>
            <CardHeader title="Duration" subtitle="Wall time per execution" />
            <div className="px-2 pb-3">
              <TrendChart data={trend} dataKey="duration" label="Duration" format={formatDuration} />
            </div>
          </Card>
        </div>
      )}

      {entries.length > 1 && (
        <Card>
          <CardHeader
            title="Compare executions"
            subtitle="Tests are matched by their Playwright id (file, title path and project)"
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  label="Baseline run"
                  value={baseline}
                  onChange={setBaseline}
                  options={entries.map((e) => ({ value: e.runId, label: shortId(e.state.runId) }))}
                />
                <ArrowRight size={14} className="text-ink-3" />
                <Select
                  label="Compared run"
                  value={current}
                  onChange={setCurrent}
                  options={entries.map((e) => ({ value: e.runId, label: shortId(e.state.runId) }))}
                />
              </div>
            }
          />
          <div className="px-4 pb-4">
            {!diff ? (
              <p className="text-sm text-ink-2">Pick two different runs.</p>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap gap-2">
                  <Badge>pass rate {formatPercent(a!.summary.passRate)} → {formatPercent(b!.summary.passRate)}</Badge>
                  <Badge>duration {formatDuration(a!.summary.duration)} → {formatDuration(b!.summary.duration)}</Badge>
                </div>
                <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                  <ChangeList title="New failures" items={diff.newFailures} empty="No test started failing." />
                  <ChangeList title="Fixed" items={diff.fixed} empty="No failing test was fixed." />
                  <ChangeList title="Still failing" items={diff.stillFailing} empty="Nothing failing in both." />
                  <ChangeList title="Added tests" items={diff.added} empty="No new tests." />
                  <ChangeList title="Removed tests" items={diff.removed} empty="No tests removed." />
                  <ChangeList
                    title="Largest duration changes"
                    items={diff.durationChanges.filter((d) => Math.abs(d.delta) >= 100)}
                    empty="No test changed by 100 ms or more."
                    note={(c) => {
                      const d = (c as TestChange & { delta: number }).delta;
                      return `${d > 0 ? '+' : '−'}${formatDuration(Math.abs(d))}`;
                    }}
                  />
                </div>
              </>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
