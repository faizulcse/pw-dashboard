import type { RunState, TestState } from '../../shared/run-state';

const COLUMNS: [string, (t: TestState) => string | number][] = [
  ['test', (t) => t.title],
  ['suite', (t) => t.suitePath.join(' > ')],
  ['file', (t) => `${t.file}:${t.line}`],
  ['project', (t) => t.project],
  ['tags', (t) => t.tags.join(' ')],
  ['status', (t) => t.status],
  ['attempts', (t) => t.attempts.length],
  ['duration_ms', (t) => t.duration],
  ['failure_category', (t) => t.failure?.category ?? ''],
  ['error', (t) => t.errorSummary ?? ''],
];

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(tests: TestState[]): string {
  const rows = [COLUMNS.map(([h]) => h).join(',')];
  for (const t of tests) rows.push(COLUMNS.map(([, get]) => csvCell(get(t))).join(','));
  return `${rows.join('\n')}\n`;
}

export function toJson(state: RunState, tests: TestState[]): string {
  return JSON.stringify(
    {
      runId: state.runId,
      status: state.phase,
      startTime: new Date(state.startTime).toISOString(),
      durationMs: state.duration ?? null,
      playwrightVersion: state.playwrightVersion,
      counts: state.counts,
      tests: tests.map((t) => ({
        testId: t.testId,
        title: t.title,
        suitePath: t.suitePath,
        file: t.file,
        line: t.line,
        project: t.project,
        tags: t.tags,
        status: t.status,
        durationMs: t.duration,
        failure: t.failure ?? null,
        attempts: t.attempts.map((a) => ({
          retry: a.retry,
          status: a.status,
          durationMs: a.duration ?? null,
          errors: a.errors.map((e) => e.message),
        })),
      })),
    },
    null,
    2,
  );
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
