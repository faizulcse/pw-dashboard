import { ArrowRight, Download, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { compareRuns, type TestChange } from '../../shared/analytics';
import { StatusStackBar, TrendChart } from '../components/charts';
import { Badge, Button, Card, CardHeader, Empty, Input, PhaseBadge, Select, StatusBadge, Th } from '../components/ui';
import type { HistoryEntry } from '../lib/hooks';
import { download, toCsv, toJson } from '../lib/export';
import { cn, formatDateTime, formatDuration, formatPercent } from '../lib/format';
import { RUN_PHASE } from '../lib/status';
import type { SafeConfig } from '../../shared/events';
import { BrowserIcon } from '../components/BrowserIcon';
import { browserDevice } from './Live';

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

/* ---------- filters ---------- */

type DateRange = 'any' | 'today' | '7d' | '30d' | 'custom';

interface Filters {
  query: string;
  environment: string;
  project: string;
  tag: string;
  status: string;
  date: DateRange;
  from: string;
  to: string;
}

const NO_FILTERS: Filters = { query: '', environment: 'all', project: 'all', tag: 'all', status: 'all', date: 'any', from: '', to: '' };
const FILTERS_KEY = 'pw-dashboard.history-filters';
const NO_ENV = '(not set)';

function loadFilters(): Filters {
  try {
    return { ...NO_FILTERS, ...(JSON.parse(sessionStorage.getItem(FILTERS_KEY) ?? '{}') as Partial<Filters>) };
  } catch {
    return NO_FILTERS;
  }
}

const DAY = 86_400_000;

/** Start (inclusive) and end (exclusive) of the date filter, in local time. */
function dateBounds(f: Filters, now: number): [number, number] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const start = midnight.getTime();
  switch (f.date) {
    case 'today':
      return [start, Infinity];
    case '7d':
      return [start - 6 * DAY, Infinity];
    case '30d':
      return [start - 29 * DAY, Infinity];
    case 'custom': {
      const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : -Infinity;
      const to = f.to ? new Date(`${f.to}T00:00:00`).getTime() + DAY : Infinity;
      return [from, to];
    }
    default:
      return [-Infinity, Infinity];
  }
}

function matches(e: HistoryEntry, f: Filters, bounds: [number, number]): boolean {
  const s = e.summary;
  if (f.query && !e.runId.toLowerCase().includes(f.query.trim().toLowerCase())) return false;
  if (f.environment !== 'all' && (s.environment ?? NO_ENV) !== f.environment) return false;
  if (f.project !== 'all' && !s.projects.includes(f.project)) return false;
  if (f.tag !== 'all' && !s.tags.includes(f.tag)) return false;
  if (f.status !== 'all' && e.state.phase !== f.status) return false;
  return s.startTime >= bounds[0] && s.startTime < bounds[1];
}

const values = (list: (string | undefined)[]) => [...new Set(list.filter((v): v is string => !!v))].sort();

function FilterBar({
  entries,
  filters,
  set,
  shown,
}: {
  entries: HistoryEntry[];
  filters: Filters;
  set: (patch: Partial<Filters>) => void;
  shown: number;
}) {
  const envs = values(entries.map((e) => e.summary.environment ?? NO_ENV));
  const projects = values(entries.flatMap((e) => e.summary.projects));
  const tags = values(entries.flatMap((e) => e.summary.tags));
  const statuses = values(entries.map((e) => e.state.phase));
  const active = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
  const all = (label: string, list: string[], render: (v: string) => string = (v) => v) => [
    { value: 'all', label },
    ...list.map((v) => ({ value: v, label: render(v) })),
  ];

  return (
    <div className="flex flex-wrap items-center gap-2" role="search" aria-label="Filter executions">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
        <Input
          aria-label="Search by execution ID"
          value={filters.query}
          onChange={(e) => set({ query: e.target.value })}
          placeholder="Execution ID"
          className="w-48 pl-8"
        />
      </div>
      <Select label="Environment" value={filters.environment} onChange={(v) => set({ environment: v })} options={all('All environments', envs)} />
      <Select label="Project" value={filters.project} onChange={(v) => set({ project: v })} options={all('All projects', projects)} />
      {tags.length > 0 && <Select label="Tag" value={filters.tag} onChange={(v) => set({ tag: v })} options={all('All tags', tags)} />}
      <Select
        label="Status"
        value={filters.status}
        onChange={(v) => set({ status: v })}
        options={all('All statuses', statuses, (v) => RUN_PHASE[v as keyof typeof RUN_PHASE]?.label ?? v)}
      />
      <Select<DateRange>
        label="Date"
        value={filters.date}
        onChange={(v) => set({ date: v })}
        options={[
          { value: 'any', label: 'Any date' },
          { value: 'today', label: 'Today' },
          { value: '7d', label: 'Last 7 days' },
          { value: '30d', label: 'Last 30 days' },
          { value: 'custom', label: 'Date range…' },
        ]}
      />
      {filters.date === 'custom' && (
        <span className="flex items-center gap-1.5 text-xs text-ink-2">
          <Input type="date" aria-label="From date" value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          to
          <Input type="date" aria-label="To date" value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} />
        </span>
      )}
      <span className="ml-auto text-xs text-ink-2 tabular" aria-live="polite">
        {shown} of {entries.length} runs
      </span>
      {active && (
        <Button size="sm" variant="ghost" onClick={() => set(NO_FILTERS)}>
          <X size={13} /> Clear filters
        </Button>
      )}
    </div>
  );
}

/** A run's projects: the first two as chips with their browser, the rest behind "+N more". */
function ProjectList({ names, config }: { names: string[]; config?: SafeConfig }) {
  const [open, setOpen] = useState(false);
  if (!names.length) return <span className="text-xs text-ink-2">–</span>;
  const LIMIT = 2;
  const shown = open ? names : names.slice(0, LIMIT);
  const more = names.length - LIMIT;
  const chip = (name: string) => {
    const kind = browserDevice(config?.projects.find((p) => p.name === name)).browserKind;
    return (
      <span key={name} className="inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-surface-2/60 px-1.5 py-0.5 text-xs text-ink">
        {kind && <BrowserIcon kind={kind} size={12} className="shrink-0" />}
        <span className="truncate">{name}</span>
      </span>
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-1" title={names.join(', ')}>
      {shown.map(chip)}
      {more > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="rounded-md px-1 py-0.5 text-xs font-medium whitespace-nowrap text-accent-ink hover:underline"
        >
          {open ? 'Show less' : `+${more} more`}
        </button>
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
  const [filters, setFilters] = useState<Filters>(loadFilters);
  const set = (patch: Partial<Filters>) =>
    setFilters((f) => {
      const next = { ...f, ...patch };
      sessionStorage.setItem(FILTERS_KEY, JSON.stringify(next));
      return next;
    });
  const shown = useMemo(() => {
    const bounds = dateBounds(filters, Date.now());
    return entries.filter((e) => matches(e, filters, bounds));
  }, [entries, filters]);

  const [baseline, setBaseline] = useState<string>('');
  const [current, setCurrent] = useState<string>('');
  // Compare within the filtered runs: newest vs the one before it by default.
  useEffect(() => {
    const ids = shown.map((e) => e.runId);
    if (shown.length >= 2 && (!ids.includes(baseline) || !ids.includes(current))) {
      setCurrent(shown[0].runId);
      setBaseline(shown[1].runId);
    }
  }, [shown, baseline, current]);

  const trend = useMemo(
    () =>
      [...shown].reverse().map((e) => ({
        name: shortId(e.state.runId).slice(-11),
        passRate: e.summary.passRate ?? 0,
        duration: e.summary.duration,
        failures: e.summary.counts.failed + e.summary.counts.timedOut,
      })),
    [shown],
  );

  const a = shown.find((e) => e.runId === baseline);
  const b = shown.find((e) => e.runId === current);
  const diff = a && b && a !== b ? compareRuns(a.state, b.state) : null;

  if (loading && !entries.length) return <Empty>Loading runs…</Empty>;
  if (!entries.length) return <Empty>No recorded runs yet.</Empty>;

  return (
    <div className="space-y-4">
      <FilterBar entries={entries} filters={filters} set={set} shown={shown.length} />
      <Card className="overflow-hidden">
        <CardHeader title="Executions" subtitle={`${shown.length} runs, newest first. Open one to replay it.`} />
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
              {shown.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-sm text-ink-2">
                    No runs match these filters.{' '}
                    <button className="font-medium text-accent-ink hover:underline" onClick={() => set(NO_FILTERS)}>
                      Clear filters
                    </button>
                  </td>
                </tr>
              )}
              {shown.map((e) => {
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
                    <td className="max-w-[260px] px-3 py-2">
                      <ProjectList names={e.summary.projects} config={e.state.config} />
                    </td>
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

      {shown.length > 1 && (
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

      {shown.length > 1 && (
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
                  options={shown.map((e) => ({ value: e.runId, label: shortId(e.state.runId) }))}
                />
                <ArrowRight size={14} className="text-ink-3" />
                <Select
                  label="Compared run"
                  value={current}
                  onChange={setCurrent}
                  options={shown.map((e) => ({ value: e.runId, label: shortId(e.state.runId) }))}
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
