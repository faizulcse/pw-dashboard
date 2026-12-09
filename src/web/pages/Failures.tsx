import { useState } from 'react';
import { failureGroups, failingTests } from '../../shared/analytics';
import { HBar } from '../components/charts';
import { Card, CardHeader, CopyButton, Empty, StatusBadge, Th } from '../components/ui';
import { cn, formatPercent, formatTime } from '../lib/format';
import type { PageProps } from './types';

export function Failures({ state, openTest, param }: PageProps) {
  const groups = failureGroups(state, 10);
  const [open, setOpen] = useState<string | undefined>(param ?? groups[0]?.category);
  const failing = failingTests(state);
  const flaky = state.order.map((id) => state.tests[id]).filter((t) => t.status === 'flaky');
  const selected = groups.find((g) => g.category === open);

  if (!groups.length) {
    return (
      <Card>
        <Empty>
          No failing tests {state.phase === 'running' ? 'so far' : 'in this run'}.
          {flaky.length > 0 && ` ${flaky.length} flaky tests passed on retry.`}
        </Empty>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <CardHeader title="Top failure reasons" subtitle={`${failing.length} failing tests in ${groups.length} categories`} />
          <div className="px-3 pb-3">
            <HBar
              rows={groups.map((g, i) => ({ key: g.category, label: `${i + 1}. ${g.category}`, value: g.count }))}
              format={(v) => String(v)}
              color="var(--st-failed)"
              onSelect={setOpen}
            />
          </div>
          <p className="px-4 pb-4 text-xs text-ink-2">
            Errors are grouped by type from Playwright's message. Anything no rule recognizes goes to "Other" rather than a wrong group.
          </p>
        </Card>

        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-surface-2/60">
              <tr>
                <Th>Reason</Th>
                <Th className="text-right">Tests</Th>
                <Th className="text-right">Share</Th>
                <Th>First</Th>
                <Th>Latest</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {groups.map((g) => (
                <tr
                  key={g.category}
                  onClick={() => setOpen(g.category)}
                  className={cn('cursor-pointer hover:bg-surface-2', g.category === open && 'bg-surface-2')}
                  aria-selected={g.category === open}
                >
                  <td className="px-3 py-2">
                    <div className="font-medium">{g.category}</div>
                    <div className="max-w-[360px] truncate text-xs text-ink-2" title={g.sample}>
                      {g.sample}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular">{g.count}</td>
                  <td className="px-3 py-2 text-right tabular">{formatPercent(g.share, 0)}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-2 tabular">{formatTime(g.firstAt)}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-ink-2 tabular">{formatTime(g.latestAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      {selected && (
        <Card>
          <CardHeader
            title={`${selected.category} · ${selected.count} tests`}
            subtitle={`${selected.fingerprints.length} distinct ${selected.fingerprints.length === 1 ? 'message' : 'messages'}`}
          />
          <div className="space-y-4 px-4 pb-4">
            {selected.fingerprints.map((f) => (
              <div key={f.fingerprint} className="rounded-lg border border-line">
                <div className="flex items-start justify-between gap-3 border-b border-line px-3 py-2">
                  <pre className="min-w-0 flex-1 text-xs whitespace-pre-wrap text-ink">{f.sample}</pre>
                  <span className="shrink-0 text-xs text-ink-2 tabular">{f.count}×</span>
                  <CopyButton text={f.sample} />
                </div>
                <ul className="divide-y divide-line">
                  {selected.tests
                    .filter((t) => t.failure?.fingerprint === f.fingerprint)
                    .map((t) => (
                      <li key={t.testId}>
                        <button onClick={() => openTest(t.testId)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2">
                          <StatusBadge status={t.status} compact />
                          <span className="min-w-0 flex-1 truncate">{t.title}</span>
                          <span className="text-xs text-ink-2">{t.project}</span>
                          <span className="font-mono text-xs text-ink-2">
                            {t.file}:{t.line}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      {flaky.length > 0 && (
        <Card>
          <CardHeader title="Flaky in this run" subtitle="Failed first, passed on retry. Not counted as failures above." />
          <ul className="divide-y divide-line px-1 pb-2">
            {flaky.map((t) => (
              <li key={t.testId}>
                <button onClick={() => openTest(t.testId)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2">
                  <StatusBadge status="flaky" compact />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  <span className="text-xs text-ink-2">{t.project}</span>
                  <span className="max-w-[40%] truncate text-xs text-ink-2">{t.failure?.category ?? t.errorSummary}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
