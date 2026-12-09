/** Derived views over RunState used by several screens. Pure functions. */
import type { FailureCategory } from './failures';
import { countTests, passRate, type Counts, type RunState, type TestState } from './run-state';

export interface FailureGroup {
  category: FailureCategory;
  count: number;
  /** Share of all failing tests (0..1). */
  share: number;
  tests: TestState[];
  firstAt: number;
  latestAt: number;
  sample: string;
  /** Distinct normalized messages inside the category. */
  fingerprints: { fingerprint: string; count: number; sample: string }[];
}

const FAILING = new Set(['failed', 'timedOut', 'interrupted']);

/** Tests whose final result is a failure. Flaky tests are counted separately. */
export function failingTests(state: RunState): TestState[] {
  return state.order.map((id) => state.tests[id]).filter((t) => FAILING.has(t.status) && t.failure);
}

export function failureGroups(state: RunState, limit = 10): FailureGroup[] {
  const failing = failingTests(state);
  const groups = new Map<FailureCategory, FailureGroup>();
  for (const t of failing) {
    const f = t.failure!;
    const at = t.finishedAt ?? state.lastEventTs;
    let g = groups.get(f.category);
    if (!g) {
      g = { category: f.category, count: 0, share: 0, tests: [], firstAt: at, latestAt: at, sample: f.summary, fingerprints: [] };
      groups.set(f.category, g);
    }
    g.count++;
    g.tests.push(t);
    g.firstAt = Math.min(g.firstAt, at);
    g.latestAt = Math.max(g.latestAt, at);
    const fp = g.fingerprints.find((x) => x.fingerprint === f.fingerprint);
    if (fp) fp.count++;
    else g.fingerprints.push({ fingerprint: f.fingerprint, count: 1, sample: f.summary });
  }
  const list = [...groups.values()];
  for (const g of list) {
    g.share = failing.length ? g.count / failing.length : 0;
    g.fingerprints.sort((a, b) => b.count - a.count);
  }
  return list.sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)).slice(0, limit);
}

export interface ProjectResult {
  project: string;
  browser: string;
  counts: Counts;
  passRate: number | null;
}

export function resultsByProject(state: RunState): ProjectResult[] {
  return state.config.projects.map((p) => {
    const tests = state.order.map((id) => state.tests[id]).filter((t) => t.project === p.name);
    const counts = countTests(tests);
    return {
      project: p.name || '(default)',
      browser: p.use.browserName ?? 'chromium',
      counts,
      passRate: passRate(counts),
    };
  });
}

export interface TagResult {
  tag: string;
  counts: Counts;
}

export function resultsByTag(state: RunState): TagResult[] {
  const byTag = new Map<string, TestState[]>();
  for (const id of state.order) {
    const t = state.tests[id];
    for (const tag of t.tags.length ? t.tags : ['(untagged)']) {
      if (!byTag.has(tag)) byTag.set(tag, []);
      byTag.get(tag)!.push(t);
    }
  }
  return [...byTag].map(([tag, tests]) => ({ tag, counts: countTests(tests) })).sort((a, b) => b.counts.total - a.counts.total);
}

export function slowestTests(state: RunState, limit = 10): TestState[] {
  return state.order
    .map((id) => state.tests[id])
    .filter((t) => t.attempts.some((a) => a.duration !== undefined) && t.status !== 'skipped')
    .sort((a, b) => b.attemptDuration - a.attemptDuration)
    .slice(0, limit);
}

export function durationStats(state: RunState): { average: number; fastest?: TestState; slowest?: TestState; measured: number } {
  const measured = state.order
    .map((id) => state.tests[id])
    .filter((t) => t.status !== 'skipped' && t.attempts.some((a) => a.duration !== undefined));
  if (!measured.length) return { average: 0, measured: 0 };
  const sorted = [...measured].sort((a, b) => a.attemptDuration - b.attemptDuration);
  return {
    average: measured.reduce((s, t) => s + t.attemptDuration, 0) / measured.length,
    fastest: sorted[0],
    slowest: sorted.at(-1),
    measured: measured.length,
  };
}

/** Run-level summary for history lists. */
export interface RunSummary {
  runId: string;
  startTime: number;
  duration: number;
  phase: RunState['phase'];
  environment?: string;
  /** Projects with tests in this run (a run may be limited to some). */
  projects: string[];
  browsers: string[];
  /** Tags of the tests in this run. */
  tags: string[];
  counts: Counts;
  passRate: number | null;
}

export function summarize(state: RunState, environment?: string): RunSummary {
  const inRun = new Set(state.order.map((id) => state.tests[id].project));
  const ranProjects = state.config.projects.map((p) => p.name).filter((n) => inRun.has(n));
  return {
    runId: state.runId,
    startTime: state.startTime,
    duration: state.duration ?? state.lastEventTs - state.startTime,
    phase: state.phase,
    environment,
    projects: ranProjects,
    browsers: [
      ...new Set(state.config.projects.filter((p) => ranProjects.includes(p.name)).map((p) => p.use.browserName ?? 'chromium')),
    ],
    tags: [...new Set(state.order.flatMap((id) => state.tests[id].tags))].sort(),
    counts: state.counts,
    passRate: passRate(state.counts),
  };
}

export interface TestChange {
  testId: string;
  title: string;
  project: string;
  file: string;
  before?: TestState;
  after?: TestState;
}

export interface RunComparison {
  newFailures: TestChange[];
  fixed: TestChange[];
  stillFailing: TestChange[];
  added: TestChange[];
  removed: TestChange[];
  /** Tests that ran in both, with the largest duration change first. */
  durationChanges: (TestChange & { delta: number })[];
}

const isFail = (t?: TestState) => !!t && FAILING.has(t.status);
const isPass = (t?: TestState) => !!t && (t.status === 'passed' || t.status === 'flaky');

/** Compares a baseline run with a later run by stable test id. */
export function compareRuns(baseline: RunState, current: RunState): RunComparison {
  const ids = new Set([...baseline.order, ...current.order]);
  const result: RunComparison = { newFailures: [], fixed: [], stillFailing: [], added: [], removed: [], durationChanges: [] };
  for (const id of ids) {
    const before = baseline.tests[id];
    const after = current.tests[id];
    const ref = after ?? before;
    const change: TestChange = { testId: id, title: ref.title, project: ref.project, file: ref.file, before, after };
    if (!before) result.added.push(change);
    else if (!after) result.removed.push(change);
    if (isFail(after) && !isFail(before)) {
      if (before) result.newFailures.push(change);
    } else if (isPass(after) && isFail(before)) result.fixed.push(change);
    else if (isFail(after) && isFail(before)) result.stillFailing.push(change);
    if (before && after && isPass(before) && isPass(after)) {
      result.durationChanges.push({ ...change, delta: after.attemptDuration - before.attemptDuration });
    }
  }
  result.durationChanges.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return result;
}
