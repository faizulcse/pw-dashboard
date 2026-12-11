/**
 * Folds pw-dashboard events into the state the dashboard shows. Pure and
 * framework-free: the UI uses it for live and replayed runs, and the server
 * will use the same code, so both always agree on counts and statuses.
 *
 * Updates are immutable with structural sharing (a new object only for what
 * changed), so React can compare by reference.
 */
import type {
  AttachmentRef,
  MonitorEvent,
  RunStatus,
  SafeConfig,
  SerializedError,
  TestDescriptor,
  TestStatus,
} from './events';
import { classifyFailure, type FailureClass } from './failures';

/** Status of a test as the dashboard shows it. */
export type LiveStatus =
  | 'pending'
  | 'running'
  | 'retrying'
  | 'passed'
  | 'failed'
  | 'timedOut'
  | 'skipped'
  | 'interrupted'
  | 'flaky'
  | 'notRun';

/** The order statuses are stacked and listed in (validated for adjacent contrast). */
export const STATUS_ORDER: LiveStatus[] = [
  'passed',
  'flaky',
  'running',
  'retrying',
  'timedOut',
  'interrupted',
  'failed',
  'skipped',
  'pending',
  'notRun',
];

export interface StepState {
  stepId: string;
  parentStepId: string | null;
  title: string;
  category: string;
  startTime: number;
  duration?: number;
  error?: SerializedError;
  synthetic?: boolean;
}

export interface AttemptState {
  retry: number;
  status: TestStatus | 'running';
  startTime: number;
  duration?: number;
  workerIndex: number;
  parallelIndex: number;
  errors: SerializedError[];
  attachments: AttachmentRef[];
  steps: StepState[];
  output: { stream: 'stdout' | 'stderr'; text: string }[];
  failure?: FailureClass;
}

export interface TestState extends TestDescriptor {
  status: LiveStatus;
  attempts: AttemptState[];
  /** Title of the innermost step still running, while the test runs. */
  currentStep?: string;
  /** Sum of all attempts' durations. */
  duration: number;
  /** Duration of the last finished attempt: what "slow" is measured by. */
  attemptDuration: number;
  /** First line of the deciding error. */
  errorSummary?: string;
  failure?: FailureClass;
  /** Epoch ms the final result arrived. */
  finishedAt?: number;
}

export type RunPhase = RunStatus | 'running' | 'incomplete' | 'killed' | 'crashed';

export interface Counts {
  total: number;
  passed: number;
  failed: number;
  timedOut: number;
  interrupted: number;
  skipped: number;
  flaky: number;
  running: number;
  retrying: number;
  pending: number;
  notRun: number;
  /** Tests with a final result (or skipped / not run). */
  done: number;
}

export interface TimelinePoint {
  /** Milliseconds since the run started. */
  t: number;
  done: number;
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
}

export interface WorkerLane {
  parallelIndex: number;
  testId: string | null;
  since: number | null;
  busyMs: number;
  testsRun: number;
  failures: number;
}

export interface RunState {
  runId: string;
  phase: RunPhase;
  startTime: number;
  endTime?: number;
  /** Duration reported by Playwright at run end; otherwise elapsed so far. */
  duration?: number;
  playwrightVersion: string;
  nodeVersion: string;
  platform: string;
  config: SafeConfig;
  /** A dry run: the tests were listed, not run. */
  dryRun?: boolean;
  tests: Record<string, TestState>;
  /** Test ids in discovery order. */
  order: string[];
  counts: Counts;
  timeline: TimelinePoint[];
  workers: Record<number, WorkerLane>;
  globalErrors: SerializedError[];
  /** stdout / stderr not tied to a test. */
  output: { stream: 'stdout' | 'stderr'; text: string }[];
  lastSeq: number;
  lastEventTs: number;
}

const FINAL_DONE: LiveStatus[] = ['passed', 'failed', 'timedOut', 'interrupted', 'skipped', 'flaky', 'notRun'];

export function emptyCounts(): Counts {
  return {
    total: 0,
    passed: 0,
    failed: 0,
    timedOut: 0,
    interrupted: 0,
    skipped: 0,
    flaky: 0,
    running: 0,
    retrying: 0,
    pending: 0,
    notRun: 0,
    done: 0,
  };
}

export function countTests(tests: Iterable<TestState>): Counts {
  const c = emptyCounts();
  for (const t of tests) {
    c.total++;
    c[t.status]++;
    if (FINAL_DONE.includes(t.status)) c.done++;
  }
  return c;
}

export function firstLine(error?: SerializedError): string | undefined {
  const line = error?.message?.split('\n').find((l) => l.trim() !== '');
  return line?.replace(/^(Error|TimeoutError):\s*/, '').trim();
}

/** Final status of a test from its last attempt. */
function finalStatus(status: TestStatus, expectedStatus: TestStatus, outcome: string): LiveStatus {
  if (outcome === 'flaky') return 'flaky';
  if (outcome === 'skipped' || status === 'skipped') return 'skipped';
  if (outcome === 'expected') return 'passed';
  // unexpected
  if (status === 'passed' && expectedStatus === 'failed') return 'failed';
  return status === 'passed' ? 'failed' : status;
}

function updateTest(state: RunState, testId: string, update: (t: TestState) => TestState): RunState {
  const test = state.tests[testId];
  if (!test) return state;
  return { ...state, tests: { ...state.tests, [testId]: update(test) } };
}

function updateAttempt(test: TestState, retry: number, update: (a: AttemptState) => AttemptState): TestState {
  const index = test.attempts.findIndex((a) => a.retry === retry);
  if (index < 0) return test;
  const attempts = test.attempts.slice();
  attempts[index] = update(attempts[index]);
  return { ...test, attempts };
}

function innermostOpenStep(attempt: AttemptState): string | undefined {
  for (let i = attempt.steps.length - 1; i >= 0; i--) {
    const step = attempt.steps[i];
    if (step.duration === undefined && step.category !== 'pw:api') return step.title;
  }
  for (let i = attempt.steps.length - 1; i >= 0; i--) {
    if (attempt.steps[i].duration === undefined) return attempt.steps[i].title;
  }
  return undefined;
}

const MAX_OUTPUT_LINES = 500;

export function initialState(begin: Extract<MonitorEvent, { type: 'run.begin' }>): RunState {
  const tests: Record<string, TestState> = {};
  for (const d of begin.tests) tests[d.testId] = { ...d, status: 'pending', attempts: [], duration: 0, attemptDuration: 0 };
  const order = begin.tests.map((t) => t.testId);
  return {
    runId: begin.runId,
    phase: 'running',
    startTime: begin.startTime,
    playwrightVersion: begin.playwrightVersion,
    nodeVersion: begin.nodeVersion,
    platform: begin.platform,
    config: begin.config,
    ...(begin.dryRun && { dryRun: true }),
    tests,
    order,
    counts: countTests(Object.values(tests)),
    timeline: [{ t: 0, done: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 }],
    workers: {},
    globalErrors: [],
    output: [],
    lastSeq: begin.seq,
    lastEventTs: begin.ts,
  };
}

/**
 * Applies one event. Events must arrive in seq order; a repeated or older
 * seq is ignored, so replaying a file twice is harmless.
 */
export function applyEvent(state: RunState | null, event: MonitorEvent): RunState | null {
  if (event.type === 'run.begin') return initialState(event);
  if (!state || event.runId !== state.runId || event.seq <= state.lastSeq) return state;

  let next: RunState = { ...state, lastSeq: event.seq, lastEventTs: event.ts };

  switch (event.type) {
    case 'test.begin': {
      next = updateTest(next, event.testId, (t) => ({
        ...t,
        status: 'running',
        currentStep: undefined,
        attempts: [
          ...t.attempts.filter((a) => a.retry !== event.retry),
          {
            retry: event.retry,
            status: 'running',
            startTime: event.startTime,
            workerIndex: event.workerIndex,
            parallelIndex: event.parallelIndex,
            errors: [],
            attachments: [],
            steps: [],
            output: [],
          },
        ],
      }));
      const lane = next.workers[event.parallelIndex];
      if (event.parallelIndex < 0) break; // skipped before reaching a worker
      next.workers = {
        ...next.workers,
        [event.parallelIndex]: {
          parallelIndex: event.parallelIndex,
          testId: event.testId,
          since: event.startTime,
          busyMs: lane?.busyMs ?? 0,
          testsRun: lane?.testsRun ?? 0,
          failures: lane?.failures ?? 0,
        },
      };
      break;
    }

    case 'step.begin': {
      next = updateTest(next, event.testId, (t) => {
        const updated = updateAttempt(t, event.retry, (a) => ({
          ...a,
          steps: [
            ...a.steps,
            {
              stepId: event.stepId,
              parentStepId: event.parentStepId,
              title: event.title,
              category: event.category,
              startTime: event.startTime,
            },
          ],
        }));
        const attempt = updated.attempts.find((a) => a.retry === event.retry);
        return { ...updated, currentStep: attempt ? innermostOpenStep(attempt) : updated.currentStep };
      });
      break;
    }

    case 'step.end': {
      next = updateTest(next, event.testId, (t) => {
        const updated = updateAttempt(t, event.retry, (a) => ({
          ...a,
          steps: a.steps.map((s) =>
            s.stepId === event.stepId ? { ...s, duration: event.duration, error: event.error, synthetic: event.synthetic } : s,
          ),
        }));
        const attempt = updated.attempts.find((a) => a.retry === event.retry);
        return { ...updated, currentStep: attempt ? innermostOpenStep(attempt) : undefined };
      });
      break;
    }

    case 'output': {
      const line = { stream: event.stream, text: event.text };
      if (event.testId !== undefined && event.retry !== undefined && next.tests[event.testId]) {
        const retry = event.retry;
        next = updateTest(next, event.testId, (t) =>
          updateAttempt(t, retry, (a) => ({ ...a, output: [...a.output, line].slice(-MAX_OUTPUT_LINES) })),
        );
      } else {
        next.output = [...next.output, line].slice(-MAX_OUTPUT_LINES);
      }
      break;
    }

    case 'test.end': {
      const failure = event.errors.length && event.status !== 'passed' ? classifyFailure(event.errors[0]) : undefined;
      const status = event.final ? finalStatus(event.status, event.expectedStatus, event.outcome) : 'retrying';
      next = updateTest(next, event.testId, (t) => {
        let updated = t;
        if (!t.attempts.some((a) => a.retry === event.retry)) {
          // Tests skipped before running end without beginning.
          updated = {
            ...t,
            attempts: [
              ...t.attempts,
              {
                retry: event.retry,
                status: 'running',
                startTime: event.startTime,
                workerIndex: event.workerIndex,
                parallelIndex: event.parallelIndex,
                errors: [],
                attachments: [],
                steps: [],
                output: [],
              },
            ],
          };
        }
        updated = updateAttempt(updated, event.retry, (a) => ({
          ...a,
          status: event.status,
          duration: event.duration,
          errors: event.errors,
          attachments: event.attachments,
          failure,
        }));
        const deciding = event.final ? updated.attempts.at(-1) : undefined;
        const decidingFailure =
          status === 'flaky' ? updated.attempts.find((a) => a.failure)?.failure : (deciding?.failure ?? undefined);
        return {
          ...updated,
          status,
          currentStep: undefined,
          duration: updated.attempts.reduce((sum, a) => sum + (a.duration ?? 0), 0),
          attemptDuration: event.duration,
          errorSummary: firstLine(event.errors[0]) ?? (status === 'flaky' ? firstLine(updated.attempts[0]?.errors[0]) : undefined),
          failure: decidingFailure,
          finishedAt: event.final ? event.ts : undefined,
        };
      });
      const lane = next.workers[event.parallelIndex];
      if (lane && lane.testId === event.testId) {
        next.workers = {
          ...next.workers,
          [event.parallelIndex]: {
            ...lane,
            testId: null,
            since: null,
            busyMs: lane.busyMs + event.duration,
            testsRun: lane.testsRun + 1,
            failures: lane.failures + (event.status === 'failed' || event.status === 'timedOut' ? 1 : 0),
          },
        };
      }
      break;
    }

    case 'error':
      next.globalErrors = [...next.globalErrors, event.error];
      break;

    case 'run.end': {
      const tests: Record<string, TestState> = {};
      for (const [id, t] of Object.entries(next.tests)) {
        if (t.status === 'running') tests[id] = { ...t, status: 'interrupted', currentStep: undefined };
        else if (t.status === 'retrying') tests[id] = { ...t, status: t.attempts.at(-1)?.status === 'timedOut' ? 'timedOut' : 'failed' };
        else if (t.status === 'pending') tests[id] = { ...t, status: 'notRun' };
        else tests[id] = t;
      }
      next.tests = tests;
      next.phase = event.reason ?? event.status;
      next.endTime = event.startTime + event.duration;
      next.duration = event.duration;
      const lanes: Record<number, WorkerLane> = {};
      for (const [k, lane] of Object.entries(next.workers)) lanes[Number(k)] = { ...lane, testId: null, since: null };
      next.workers = lanes;
      break;
    }
  }

  const counts = countTests(Object.values(next.tests));
  next.counts = counts;
  if (counts.done !== state.counts.done || event.type === 'run.end') {
    next.timeline = [
      ...next.timeline,
      {
        t: Math.max(0, event.ts - next.startTime),
        done: counts.done,
        passed: counts.passed,
        failed: counts.failed + counts.timedOut + counts.interrupted,
        flaky: counts.flaky,
        skipped: counts.skipped,
      },
    ];
  }
  return next;
}

/** A run whose events stopped without run.end: the runner was killed or crashed. */
export function markIncomplete(state: RunState): RunState {
  if (state.phase !== 'running') return state;
  return { ...state, phase: 'incomplete' };
}

/** Folds a whole list of events. */
export function reduceEvents(events: MonitorEvent[]): RunState | null {
  let state: RunState | null = null;
  for (const e of events) state = applyEvent(state, e);
  return state;
}

/** Pass rate over tests that ran to a result (skipped and not-run excluded). */
export function passRate(c: Counts): number | null {
  const ran = c.passed + c.flaky + c.failed + c.timedOut + c.interrupted;
  return ran === 0 ? null : (c.passed + c.flaky) / ran;
}

export function elapsed(state: RunState, now: number): number {
  return state.duration ?? Math.max(0, now - state.startTime);
}

/** Environment label: metadata.testEnv / environment / env, if the project sets one. */
export function environmentOf(config: SafeConfig): string | undefined {
  const m = config.metadata;
  const value = m.testEnv ?? m.environment ?? m.env ?? m.ENVIRONMENT;
  return value === undefined ? undefined : String(value);
}
