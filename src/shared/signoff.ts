/**
 * Go-live sign-off: the configurable report details (per project), the
 * criteria a run is measured against, and the decision record saved with a
 * run. Shared by the server (validation, the recommendation it stores) and
 * the UI (dialog, report), so both judge a run the same way.
 */
import { passRate, type RunState } from './run-state';

export interface SignoffCriteria {
  /** Lowest pass rate for GO, in percent (0–100). Flaky tests count as passed. */
  minPassRate: number;
  /** Most failed or timed-out tests for GO. */
  maxFailed: number;
  /** Most flaky tests for GO; null = no limit. */
  maxFlaky: number | null;
  /** The run must have finished on its own (not stopped, killed or crashed) with every test run. */
  requireCompleteRun: boolean;
}

export interface CustomField {
  label: string;
  value: string;
}

/** Report details kept per project and used as defaults for every sign-off. */
export interface SignoffProfile {
  organization: string;
  product: string;
  release: string;
  build: string;
  reference: string;
  tester: string;
  testerRole: string;
  approver: string;
  approverRole: string;
  custom: CustomField[];
  criteria: SignoffCriteria;
  sections: {
    failureReasons: boolean;
    failedTests: boolean;
    flakyTests: boolean;
    resultsByProject: boolean;
  };
}

export type Decision = 'go' | 'go-with-conditions' | 'no-go';
export type Recommendation = 'go' | 'no-go';

/** A sign-off of one run, saved in the run's folder. */
/** One run's sign-off, for the Sign-off report list. */
export interface SignoffSummary {
  runId: string;
  decision: Decision;
  recommendation: Recommendation;
  signedAt: number;
  tester: string;
}

export interface SignoffRecord {
  runId: string;
  decision: Decision;
  /** What the criteria said when it was signed. */
  recommendation: Recommendation;
  conditions: string;
  notes: string;
  signedAt: number;
  /** The details as used for this report (defaults, possibly edited for it). */
  profile: SignoffProfile;
}

export interface CriterionResult {
  label: string;
  expected: string;
  actual: string;
  met: boolean;
}

export const DEFAULT_PROFILE: SignoffProfile = {
  organization: '',
  product: '',
  release: '',
  build: '',
  reference: '',
  tester: '',
  testerRole: 'QA Engineer',
  approver: '',
  approverRole: '',
  custom: [],
  criteria: { minPassRate: 100, maxFailed: 0, maxFlaky: null, requireCompleteRun: true },
  sections: { failureReasons: true, failedTests: true, flakyTests: true, resultsByProject: true },
};

export const DECISION_LABEL: Record<Decision, string> = {
  go: 'GO',
  'go-with-conditions': 'GO WITH CONDITIONS',
  'no-go': 'NO-GO',
};

const pct = (v: number) => `${Math.round(v * 10) / 10}%`;

export function evaluate(state: RunState, c: SignoffCriteria): { recommendation: Recommendation; results: CriterionResult[] } {
  const counts = state.counts;
  const rate = passRate(counts);
  const failed = counts.failed + counts.timedOut;
  const results: CriterionResult[] = [
    {
      label: 'Pass rate',
      expected: `at least ${pct(c.minPassRate)}`,
      actual: rate === null ? 'no tests ran' : pct(rate * 100),
      met: rate !== null && rate * 100 + 1e-9 >= c.minPassRate,
    },
    {
      label: 'Failed tests',
      expected: c.maxFailed === 0 ? 'none' : `at most ${c.maxFailed}`,
      actual: String(failed),
      met: failed <= c.maxFailed,
    },
  ];
  if (c.maxFlaky !== null) {
    results.push({
      label: 'Flaky tests',
      expected: c.maxFlaky === 0 ? 'none' : `at most ${c.maxFlaky}`,
      actual: String(counts.flaky),
      met: counts.flaky <= c.maxFlaky,
    });
  }
  if (c.requireCompleteRun) {
    const finished = state.phase === 'passed' || state.phase === 'failed';
    const missing = counts.notRun + counts.interrupted;
    results.push({
      label: 'Run complete',
      expected: 'finished, every test ran',
      actual: !finished ? `run ${state.phase}` : missing ? `${missing} tests did not finish` : 'complete',
      met: finished && missing === 0,
    });
  }
  return { recommendation: results.every((r) => r.met) ? 'go' : 'no-go', results };
}

/* ---------- validation (server side; also used to normalise stored files) ---------- */

export class SignoffError extends Error {}

const TEXT = 200;
const LONG = 4000;

function text(v: unknown, name: string, max = TEXT): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new SignoffError(`${name} must be text`);
  if (v.length > max) throw new SignoffError(`${name} is longer than ${max} characters`);
  return v.trim();
}

function num(v: unknown, name: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new SignoffError(`${name} must be a number from ${min} to ${max}`);
  return v;
}

export function validateProfile(raw: unknown): SignoffProfile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SignoffError('expected an object');
  const r = raw as Record<string, unknown>;
  const c = (r.criteria ?? {}) as Record<string, unknown>;
  const s = (r.sections ?? {}) as Record<string, unknown>;
  const d = DEFAULT_PROFILE;
  if (r.custom !== undefined && (!Array.isArray(r.custom) || r.custom.length > 20)) throw new SignoffError('custom must be a list of at most 20 fields');
  const custom = ((r.custom as unknown[] | undefined) ?? [])
    .map((f, i) => {
      const o = (f ?? {}) as Record<string, unknown>;
      return { label: text(o.label, `custom field ${i + 1} label`, 60), value: text(o.value, `custom field ${i + 1} value`) };
    })
    .filter((f) => f.label || f.value);
  return {
    organization: text(r.organization, 'organization'),
    product: text(r.product, 'product'),
    release: text(r.release, 'release'),
    build: text(r.build, 'build'),
    reference: text(r.reference, 'reference'),
    tester: text(r.tester, 'tester'),
    testerRole: text(r.testerRole, 'tester role'),
    approver: text(r.approver, 'approver'),
    approverRole: text(r.approverRole, 'approver role'),
    custom,
    criteria: {
      minPassRate: c.minPassRate === undefined ? d.criteria.minPassRate : num(c.minPassRate, 'minimum pass rate', 0, 100),
      maxFailed: c.maxFailed === undefined ? d.criteria.maxFailed : Math.floor(num(c.maxFailed, 'maximum failed tests', 0, 100000)),
      maxFlaky: c.maxFlaky === undefined || c.maxFlaky === null ? null : Math.floor(num(c.maxFlaky, 'maximum flaky tests', 0, 100000)),
      requireCompleteRun: c.requireCompleteRun === undefined ? d.criteria.requireCompleteRun : c.requireCompleteRun === true,
    },
    sections: {
      failureReasons: s.failureReasons !== false,
      failedTests: s.failedTests !== false,
      flakyTests: s.flakyTests !== false,
      resultsByProject: s.resultsByProject !== false,
    },
  };
}

const DECISIONS = new Set<Decision>(['go', 'go-with-conditions', 'no-go']);

/** Checks a sign-off from the dialog. The recommendation is computed by the caller from the run itself. */
export function validateSignoff(
  raw: unknown,
  runId: string,
  recommendation: Recommendation,
): SignoffRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SignoffError('expected an object');
  const r = raw as Record<string, unknown>;
  if (typeof r.decision !== 'string' || !DECISIONS.has(r.decision as Decision)) throw new SignoffError('decision must be go, go-with-conditions or no-go');
  const decision = r.decision as Decision;
  const profile = validateProfile(r.profile ?? {});
  const conditions = text(r.conditions, 'conditions', LONG);
  const notes = text(r.notes, 'notes', LONG);
  if (!profile.tester) throw new SignoffError('enter the QA tester name');
  if (decision === 'go-with-conditions' && !conditions) throw new SignoffError('list the conditions for a GO with conditions');
  if (decision !== 'no-go' && recommendation === 'no-go' && !notes) {
    throw new SignoffError('the run does not meet the go-live criteria: explain in the notes why it is a GO');
  }
  return { runId, decision, recommendation, conditions, notes, signedAt: Date.now(), profile };
}
