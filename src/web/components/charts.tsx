import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import type { Counts, LiveStatus, TimelinePoint } from '../../shared/run-state';
import { STATUS_ORDER } from '../../shared/run-state';
import { formatClock, formatPercent } from '../lib/format';
import { STATUS } from '../lib/status';
import { Swatch } from './ui';

/* ---------- shared tooltip ---------- */

type TipProps = TooltipContentProps<ValueType, NameType>;

interface TipRow {
  color: string;
  label: string;
  value: string;
}

function TipBox({ title, rows }: { title?: string; rows: TipRow[] }) {
  return (
    <div className="min-w-36 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink shadow-lg">
      {title && <div className="mb-1 font-semibold">{title}</div>}
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 py-0.5">
          <Swatch color={r.color} />
          <span className="flex-1 text-ink-2">{r.label}</span>
          <span className="tabular font-medium">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: string; value?: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          <Swatch color={i.color} />
          {i.label}
          {i.value !== undefined && <span className="tabular font-medium text-ink">{i.value}</span>}
        </li>
      ))}
    </ul>
  );
}

/* ---------- segmented progress bar (statuses in validated order) ---------- */

export function statusSegments(c: Counts): { status: LiveStatus; count: number }[] {
  return STATUS_ORDER.map((status) => ({ status, count: c[status] })).filter((s) => s.count > 0);
}

/** One horizontal bar split by status, 2px surface gaps between segments. */
export function StatusStackBar({ counts, height = 14 }: { counts: Counts; height?: number }) {
  const segments = statusSegments(counts);
  const total = counts.total || 1;
  return (
    <div className="flex w-full gap-[2px] overflow-hidden rounded" style={{ height }} role="img" aria-label="Test status breakdown">
      {segments.map((s) => (
        <div
          key={s.status}
          title={`${STATUS[s.status].label}: ${s.count} (${formatPercent(s.count / total)})`}
          className="h-full transition-[flex-grow] duration-500 first:rounded-l last:rounded-r"
          style={{ flexGrow: s.count, flexBasis: 0, background: STATUS[s.status].color }}
        />
      ))}
    </div>
  );
}

/* ---------- status distribution: one bar per status ---------- */

export function StatusDistribution({ counts }: { counts: Counts }) {
  const rows = statusSegments(counts).map((s) => ({
    name: STATUS[s.status].label,
    status: s.status,
    count: s.count,
    share: counts.total ? s.count / counts.total : 0,
  }));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.status} className="grid grid-cols-[96px_1fr_88px] items-center gap-3 text-sm">
          <span className="text-ink-2">{r.name}</span>
          <span className="h-3.5 w-full" title={`${r.name}: ${r.count}`}>
            <span
              className="block h-full rounded-r transition-[width] duration-500"
              style={{ width: `${Math.max(r.share * 100, 0.8)}%`, background: STATUS[r.status].color }}
            />
          </span>
          <span className="text-right tabular">
            <span className="font-medium text-ink">{r.count}</span>
            <span className="ml-1.5 text-ink-2">{formatPercent(r.share)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ---------- execution timeline: cumulative results over run time ---------- */

const TIMELINE_SERIES = [
  { key: 'passed', label: 'Passed', color: 'var(--st-passed)' },
  { key: 'failed', label: 'Failed', color: 'var(--st-failed)' },
  { key: 'flaky', label: 'Flaky', color: 'var(--st-flaky)' },
] as const;

/** Number of evenly spaced samples the timeline is drawn from. */
const TIMELINE_SAMPLES = 24;

/**
 * Resamples the cumulative timeline at even intervals (value = the count
 * reached by that moment), so finishes close together merge into one smooth
 * rise instead of a staircase of micro-steps. The last real point is kept so
 * the line ends on the exact final counts.
 */
export function resampleTimeline(points: TimelinePoint[], samples = TIMELINE_SAMPLES): TimelinePoint[] {
  if (points.length < 2) return points;
  const end = points.at(-1)!.t;
  if (end <= 0) return points;
  const step = end / samples;
  const out: TimelinePoint[] = [];
  let i = 0;
  for (let n = 0; n <= samples; n++) {
    const t = n === samples ? end : n * step;
    while (i + 1 < points.length && points[i + 1].t <= t) i++;
    out.push({ ...points[i], t });
  }
  out[out.length - 1] = { ...points.at(-1)! };
  return out;
}

export function TimelineChart({ points, total }: { points: TimelinePoint[]; total: number }) {
  const data = resampleTimeline(points).map((p) => ({ ...p, progress: total ? p.done / total : 0 }));
  const tip = ({ active, payload, label }: TipProps) => {
    if (!active || !payload?.length) return null;
    const p = payload[0].payload as TimelinePoint & { progress: number };
    return (
      <TipBox
        title={`At ${formatClock(Number(label))}`}
        rows={[
          ...TIMELINE_SERIES.map((s) => ({ color: s.color, label: s.label, value: String(p[s.key]) })),
          { color: 'var(--axis)', label: 'Progress', value: formatPercent(p.progress, 0) },
        ]}
      />
    );
  };
  return (
    <div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              domain={[0, 'dataMax']}
              tickFormatter={formatClock}
              tickLine={false}
              minTickGap={32}
            />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
            <Tooltip content={tip} isAnimationActive={false} />
            {TIMELINE_SERIES.map((s) => (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                stroke={s.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill={s.color}
                fillOpacity={0.1}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: s.color }}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 px-1">
        <Legend items={TIMELINE_SERIES.map((s) => ({ color: s.color, label: s.label }))} />
      </div>
    </div>
  );
}

/* ---------- stacked horizontal bars per category (project, tag, ...) ---------- */

const STACK_KEYS: { key: keyof Counts; status: LiveStatus }[] = [
  { key: 'passed', status: 'passed' },
  { key: 'flaky', status: 'flaky' },
  { key: 'running', status: 'running' },
  { key: 'timedOut', status: 'timedOut' },
  { key: 'interrupted', status: 'interrupted' },
  { key: 'failed', status: 'failed' },
  { key: 'skipped', status: 'skipped' },
  { key: 'pending', status: 'pending' },
];

export function StackedCounts({ rows, height }: { rows: { name: string; counts: Counts }[]; height?: number }) {
  const data = rows.map((r) => ({ name: r.name, ...r.counts, pending: r.counts.pending + r.counts.notRun + r.counts.retrying }));
  const present = STACK_KEYS.filter((k) => data.some((d) => (d[k.key] as number) > 0));
  const tip = ({ active, payload, label }: TipProps) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload as Counts & { name: string };
    return (
      <TipBox
        title={String(label)}
        rows={present
          .filter((k) => (d[k.key] as number) > 0)
          .map((k) => ({ color: STATUS[k.status].color, label: STATUS[k.status].label, value: String(d[k.key]) }))}
      />
    );
  };
  return (
    <div>
      <div style={{ height: height ?? Math.max(120, rows.length * 40 + 30) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }} barCategoryGap="30%">
            <CartesianGrid horizontal={false} />
            <XAxis type="number" allowDecimals={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={false} />
            <Tooltip content={tip} cursor={{ fill: 'var(--surface-2)' }} isAnimationActive={false} />
            {present.map((k, i) => (
              <Bar
                key={k.key}
                dataKey={k.key}
                stackId="s"
                fill={STATUS[k.status].color}
                stroke="var(--surface)"
                strokeWidth={2}
                maxBarSize={24}
                radius={i === present.length - 1 ? [0, 4, 4, 0] : 0}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 px-1">
        <Legend items={present.map((k) => ({ color: STATUS[k.status].color, label: STATUS[k.status].label }))} />
      </div>
    </div>
  );
}

/* ---------- single-series horizontal bars (counts, durations) ---------- */

export function HBar({
  rows,
  format,
  color = 'var(--accent)',
  onSelect,
}: {
  rows: { key: string; label: string; value: number; hint?: string }[];
  format: (v: number) => string;
  color?: string;
  onSelect?: (key: string) => void;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-1">
      {rows.map((r) => (
        <li key={r.key}>
          <button
            disabled={!onSelect}
            onClick={() => onSelect?.(r.key)}
            title={r.hint ?? `${r.label}: ${format(r.value)}`}
            className="grid w-full grid-cols-[minmax(0,1fr)_minmax(80px,38%)_64px] items-center gap-3 rounded-md px-1.5 py-1 text-left text-sm enabled:hover:bg-surface-2"
          >
            <span className="truncate text-ink">{r.label}</span>
            <span className="h-3">
              <span className="block h-full rounded-r" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
            </span>
            <span className="text-right text-ink tabular">{format(r.value)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ---------- history trend (one measure per chart, never dual-axis) ---------- */

export function TrendChart({
  data,
  dataKey,
  label,
  format,
  color = 'var(--accent)',
  domain,
}: {
  data: { name: string; [k: string]: number | string }[];
  dataKey: string;
  label: string;
  format: (v: number) => string;
  color?: string;
  domain?: [number, number];
}) {
  const tip = ({ active, payload }: TipProps) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload as { name: string; [k: string]: number | string };
    return <TipBox title={d.name} rows={[{ color, label, value: format(Number(d[dataKey])) }]} />;
  };
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="name" tickLine={false} minTickGap={16} />
          <YAxis tickFormatter={(v: number) => format(v)} tickLine={false} axisLine={false} width={48} domain={domain} />
          <Tooltip content={tip} isAnimationActive={false} />
          <Line
            dataKey={dataKey}
            stroke={color}
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: color }}
            activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface)' }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
