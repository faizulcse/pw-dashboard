import crypto from 'node:crypto';
import path from 'node:path';
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
  TestResult,
  TestStep,
} from '@playwright/test/reporter';
import {
  ENV,
  USER_STEP_CATEGORIES,
  type AttachmentRef,
  type StepsMode,
  type TestDescriptor,
} from '../shared/events';
import { location, projectDirOf, safeConfig, serializeError, stripAnsi } from './sanitize';
import { EventWriter } from './writer';

export interface MonitorReporterOptions {
  /** NDJSON file to append events to. Env PW_DASHBOARD_EVENTS_FILE wins. */
  outputFile?: string;
  /** Run id written on every event. Env PW_DASHBOARD_RUN_ID wins. */
  runId?: string;
  /** Which steps to record. Env PW_DASHBOARD_STEPS wins. Default `user`. */
  steps?: StepsMode;
}

const MAX_OUTPUT_CHUNK = 8 * 1024;
const MAX_OUTPUT_TOTAL = 5 * 1024 * 1024;
const MAX_INLINE_ATTACHMENT = 64 * 1024;

function newRunId(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `run-${stamp}-${crypto.randomBytes(2).toString('hex')}`;
}

function stepsMode(value: unknown): StepsMode {
  return value === 'none' || value === 'all' || value === 'user' ? value : 'user';
}

function suitePath(test: TestCase): string[] {
  const titles: string[] = [];
  for (let suite: Suite | undefined = test.parent; suite; suite = suite.parent) {
    if (suite.type === 'describe') titles.unshift(suite.title);
  }
  return titles;
}

function isTextual(contentType: string): boolean {
  return contentType.startsWith('text/') || contentType === 'application/json';
}

class MonitorReporter implements Reporter {
  private readonly writer: EventWriter;
  private readonly steps: StepsMode;
  /** Paths in events are relative to this (the config file's folder). */
  private projectDir = process.cwd();
  private readonly stepIds = new WeakMap<TestStep, string>();
  /** Recorded steps not ended yet, per attempt (`testId#retry`), in begin order. */
  private readonly openSteps = new Map<string, Map<string, number>>();
  private nextStepId = 0;
  private outputBytes = 0;
  private outputCapped = false;

  constructor(options: MonitorReporterOptions = {}) {
    const runId = process.env[ENV.runId] || options.runId || newRunId();
    const file =
      process.env[ENV.eventsFile] || options.outputFile || path.join(process.cwd(), '.pw-dashboard', 'runs', `${runId}.ndjson`);
    this.steps = stepsMode(process.env[ENV.steps] || options.steps);
    this.writer = new EventWriter(path.resolve(file), runId);
  }

  printsToStdio(): boolean {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.projectDir = projectDirOf(config);
    this.writer.open();
    const tests: TestDescriptor[] = suite.allTests().map((test) => ({
      testId: test.id,
      title: test.title,
      suitePath: suitePath(test),
      file: location(this.projectDir, test.location)?.file ?? '',
      line: test.location.line,
      column: test.location.column,
      project: test.parent.project()?.name ?? '',
      tags: [...test.tags],
      expectedStatus: test.expectedStatus,
      retries: test.retries,
      timeout: test.timeout,
      repeatEachIndex: test.repeatEachIndex,
      annotations: test.annotations.map(({ type, description }) => ({ type, description })),
    }));
    this.writer.write({
      type: 'run.begin',
      startTime: Date.now(),
      pid: process.pid,
      playwrightVersion: config.version,
      nodeVersion: process.version,
      platform: process.platform,
      config: safeConfig(config),
      tests,
      ...(process.env[ENV.dryRun] === '1' && { dryRun: true }),
    });
  }

  onTestBegin(test: TestCase, result: TestResult): void {
    this.writer.write({
      type: 'test.begin',
      testId: test.id,
      retry: result.retry,
      workerIndex: result.workerIndex,
      parallelIndex: result.parallelIndex,
      startTime: result.startTime.getTime(),
    });
  }

  onStepBegin(test: TestCase, result: TestResult, step: TestStep): void {
    if (!this.records(step)) return;
    const stepId = `s${++this.nextStepId}`;
    this.stepIds.set(step, stepId);
    const key = `${test.id}#${result.retry}`;
    if (!this.openSteps.has(key)) this.openSteps.set(key, new Map());
    this.openSteps.get(key)!.set(stepId, step.startTime.getTime());
    this.writer.write({
      type: 'step.begin',
      testId: test.id,
      retry: result.retry,
      stepId,
      parentStepId: this.parentStepId(step),
      title: step.title,
      category: step.category,
      startTime: step.startTime.getTime(),
      location: location(this.projectDir, step.location),
    });
  }

  onStepEnd(test: TestCase, result: TestResult, step: TestStep): void {
    const stepId = this.stepIds.get(step);
    if (!stepId) return;
    this.openSteps.get(`${test.id}#${result.retry}`)?.delete(stepId);
    this.writer.write({
      type: 'step.end',
      testId: test.id,
      retry: result.retry,
      stepId,
      duration: step.duration,
      error: step.error ? serializeError(this.projectDir, step.error) : undefined,
    });
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.closeOpenSteps(`${test.id}#${result.retry}`);
    const willRetry =
      result.status !== 'skipped' &&
      result.status !== 'interrupted' &&
      result.status !== test.expectedStatus &&
      result.retry < test.retries;
    this.writer.write({
      type: 'test.end',
      testId: test.id,
      retry: result.retry,
      status: result.status,
      expectedStatus: test.expectedStatus,
      startTime: result.startTime.getTime(),
      duration: result.duration,
      workerIndex: result.workerIndex,
      parallelIndex: result.parallelIndex,
      outcome: test.outcome(),
      final: !willRetry,
      errors: result.errors.map((e) => serializeError(this.projectDir, e)),
      attachments: result.attachments.map((a) => this.attachment(a)),
      annotations: result.annotations.map(({ type, description }) => ({ type, description })),
    });
  }

  onStdOut(chunk: string | Buffer, test: void | TestCase, result: void | TestResult): void {
    this.output('stdout', chunk, test, result);
  }

  onStdErr(chunk: string | Buffer, test: void | TestCase, result: void | TestResult): void {
    this.output('stderr', chunk, test, result);
  }

  onError(error: TestError): void {
    this.writer.write({ type: 'error', error: serializeError(this.projectDir, error) });
  }

  onEnd(result: FullResult): void {
    for (const key of [...this.openSteps.keys()]) this.closeOpenSteps(key);
    this.writer.write({
      type: 'run.end',
      status: result.status,
      startTime: result.startTime.getTime(),
      duration: result.duration,
    });
  }

  async onExit(): Promise<void> {
    this.writer.close();
  }

  private records(step: TestStep): boolean {
    if (this.steps === 'none') return false;
    if (this.steps === 'all') return true;
    return (USER_STEP_CATEGORIES as readonly string[]).includes(step.category);
  }

  /**
   * Playwright does not always end the running step of an interrupted test.
   * End any left open, innermost first, so readers never see a dangling step.
   */
  private closeOpenSteps(key: string): void {
    const open = this.openSteps.get(key);
    this.openSteps.delete(key);
    if (!open?.size) return;
    const sep = key.lastIndexOf('#');
    const testId = key.slice(0, sep);
    const retry = Number(key.slice(sep + 1));
    for (const [stepId, startTime] of [...open].reverse()) {
      this.writer.write({ type: 'step.end', testId, retry, stepId, duration: Math.max(0, Date.now() - startTime), synthetic: true });
    }
  }

  private parentStepId(step: TestStep): string | null {
    for (let parent = step.parent; parent; parent = parent.parent) {
      const id = this.stepIds.get(parent);
      if (id) return id;
    }
    return null;
  }

  private attachment(a: TestResult['attachments'][number]): AttachmentRef {
    const ref: AttachmentRef = { name: a.name, contentType: a.contentType, path: a.path };
    if (a.body) {
      if (isTextual(a.contentType) && a.body.length <= MAX_INLINE_ATTACHMENT) ref.body = a.body.toString('utf8');
      else ref.bodyOmitted = true;
    }
    return ref;
  }

  private output(stream: 'stdout' | 'stderr', chunk: string | Buffer, test: void | TestCase, result: void | TestResult): void {
    if (this.outputCapped) return;
    let text = stripAnsi(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    let truncated = false;
    if (text.length > MAX_OUTPUT_CHUNK) {
      text = text.slice(0, MAX_OUTPUT_CHUNK);
      truncated = true;
    }
    this.outputBytes += text.length;
    if (this.outputBytes > MAX_OUTPUT_TOTAL) {
      this.outputCapped = true;
      text = '[pw-dashboard] output limit reached; further stdout/stderr is not recorded for this run.';
      truncated = true;
    }
    this.writer.write({
      type: 'output',
      stream,
      testId: test ? test.id : undefined,
      retry: result ? result.retry : undefined,
      text,
      truncated: truncated || undefined,
    });
  }
}

export default MonitorReporter;
