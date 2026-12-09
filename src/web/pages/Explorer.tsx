import { ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import { resultsByTag } from '../../shared/analytics';
import { countTests, type TestState } from '../../shared/run-state';
import { StackedCounts } from '../components/charts';
import { Badge, Card, CardHeader, StatusBadge } from '../components/ui';
import { formatDuration } from '../lib/format';
import type { PageProps } from './types';

interface Row {
  key: string;
  title: string;
  line: number;
  tags: string[];
  /** One entry per project the test runs in. */
  instances: TestState[];
}

export function Explorer({ state, openTest }: PageProps) {
  const tests = useMemo(() => state.order.map((id) => state.tests[id]), [state.order, state.tests]);

  const tree = useMemo(() => {
    const files = new Map<string, Map<string, Map<string, Row>>>();
    for (const t of tests) {
      const describe = t.suitePath.join(' › ') || '(top level)';
      if (!files.has(t.file)) files.set(t.file, new Map());
      const suites = files.get(t.file)!;
      if (!suites.has(describe)) suites.set(describe, new Map());
      const rows = suites.get(describe)!;
      const key = `${t.line}:${t.title}`;
      if (!rows.has(key)) rows.set(key, { key, title: t.title, line: t.line, tags: t.tags, instances: [] });
      rows.get(key)!.instances.push(t);
    }
    return files;
  }, [tests]);

  const byFile = [...tree.keys()].map((file) => ({ name: file.split('/').pop() ?? file, counts: countTests(tests.filter((t) => t.file === file)) }));
  const byTag = resultsByTag(state).map((r) => ({ name: r.tag, counts: r.counts }));

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
      <Card className="overflow-hidden">
        <CardHeader title="Test tree" subtitle={`${tree.size} files · ${tests.length} tests across ${state.config.projects.length} projects`} />
        <div className="divide-y divide-line border-t border-line">
          {[...tree].map(([file, suites]) => (
            <details key={file} open className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-sm font-medium hover:bg-surface-2">
                <ChevronRight size={14} className="text-ink-3 transition-transform group-open:rotate-90" />
                <span className="font-mono">{file}</span>
                <span className="ml-auto text-xs font-normal text-ink-2 tabular">
                  {countTests([...suites.values()].flatMap((r) => [...r.values()].flatMap((x) => x.instances))).total} tests
                </span>
              </summary>
              {[...suites].map(([describe, rows]) => (
                <div key={describe} className="pb-2">
                  <div className="px-10 pt-1 pb-1 text-xs font-medium text-ink-2">{describe}</div>
                  <ul>
                    {[...rows.values()].map((r) => (
                      <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-10 py-1.5 text-sm hover:bg-surface-2">
                        <span className="min-w-0 flex-1 truncate text-ink">{r.title}</span>
                        {r.tags.map((tag) => (
                          <Badge key={tag}>{tag}</Badge>
                        ))}
                        <span className="flex items-center gap-3">
                          {r.instances.map((t) => (
                            <button
                              key={t.testId}
                              onClick={() => openTest(t.testId)}
                              className="inline-flex items-center gap-1 rounded px-1 text-xs text-ink-2 hover:text-ink"
                              title={`${t.project}: ${t.status}${t.duration ? ` in ${formatDuration(t.duration)}` : ''}`}
                            >
                              <StatusBadge status={t.status} compact />
                              {t.project}
                            </button>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </details>
          ))}
        </div>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardHeader title="By tag" subtitle="Smoke, regression and other suites" />
          <div className="px-2 pb-4">
            <StackedCounts rows={byTag} />
          </div>
        </Card>
        <Card>
          <CardHeader title="By file" />
          <div className="px-2 pb-4">
            <StackedCounts rows={byFile} />
          </div>
        </Card>
      </div>
    </div>
  );
}
