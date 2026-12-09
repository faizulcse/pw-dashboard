"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/reporter/index.ts
var index_exports = {};
__export(index_exports, {
  default: () => index_default
});
module.exports = __toCommonJS(index_exports);
var import_node_crypto = __toESM(require("node:crypto"), 1);
var import_node_path3 = __toESM(require("node:path"), 1);

// src/shared/events.ts
var EVENT_SCHEMA_VERSION = 1;
var ENV = {
  eventsFile: "PW_MONITOR_EVENTS_FILE",
  runId: "PW_MONITOR_RUN_ID",
  steps: "PW_MONITOR_STEPS",
  /** The project's own config when the run uses the dashboard's wrapper config. */
  configFile: "PW_MONITOR_CONFIG_FILE"
};
var USER_STEP_CATEGORIES = ["test.step", "expect", "pw:api"];

// src/reporter/sanitize.ts
var import_node_path = __toESM(require("node:path"), 1);
var ANSI = /[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;
function stripAnsi(text) {
  return text.replace(ANSI, "");
}
var SECRET_KEY = /pass(word|wd)?|secret|token|api[-_]?key|auth|cookie|session|credential|private|bearer/i;
function toPosixRelative(rootDir, file) {
  const rel = import_node_path.default.relative(rootDir, file);
  return (rel.startsWith("..") || import_node_path.default.isAbsolute(rel) ? file : rel).split(import_node_path.default.sep).join("/");
}
function sanitizeUrl(raw) {
  if (typeof raw !== "string" || raw === "") return void 0;
  try {
    const url = new URL(raw);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return raw.split(/[?#]/)[0].replace(/\/\/[^/@]*@/, "//");
  }
}
function modeOf(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof value.mode === "string") {
    return value.mode;
  }
  return void 0;
}
function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : void 0;
}
function str(value) {
  return typeof value === "string" ? value : void 0;
}
function bool(value) {
  return typeof value === "boolean" ? value : void 0;
}
function regexList(value) {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value]).map(String).filter((r) => r !== "/.*/");
}
function safeUse(use) {
  const viewport = use.viewport;
  return {
    browserName: str(use.browserName) ?? str(use.defaultBrowserType),
    channel: str(use.channel),
    headless: bool(use.headless),
    viewport: viewport === null ? null : viewport && typeof viewport.width === "number" && typeof viewport.height === "number" ? { width: viewport.width, height: viewport.height } : void 0,
    deviceScaleFactor: num(use.deviceScaleFactor),
    isMobile: bool(use.isMobile),
    hasTouch: bool(use.hasTouch),
    baseURL: sanitizeUrl(use.baseURL),
    trace: modeOf(use.trace),
    screenshot: modeOf(use.screenshot),
    video: modeOf(use.video),
    actionTimeout: num(use.actionTimeout),
    navigationTimeout: num(use.navigationTimeout),
    testIdAttribute: str(use.testIdAttribute),
    locale: str(use.locale),
    timezoneId: str(use.timezoneId),
    colorScheme: use.colorScheme === null ? null : str(use.colorScheme),
    hasStorageState: use.storageState !== void 0 && use.storageState !== null,
    hasHttpCredentials: use.httpCredentials !== void 0 && use.httpCredentials !== null
  };
}
function safeProject(rootDir, project) {
  return {
    name: project.name,
    testDir: toPosixRelative(rootDir, project.testDir),
    outputDir: project.outputDir,
    retries: project.retries,
    timeout: project.timeout,
    repeatEach: project.repeatEach,
    dependencies: [...project.dependencies],
    teardown: project.teardown,
    grep: regexList(project.grep),
    grepInvert: regexList(project.grepInvert),
    use: safeUse(project.use)
  };
}
function safeMetadata(metadata) {
  const out = {};
  for (const [key, value] of Object.entries(metadata ?? {})) {
    if (SECRET_KEY.test(key)) continue;
    if (typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (typeof value === "string") out[key] = /^https?:\/\//i.test(value) ? sanitizeUrl(value) ?? "" : value;
  }
  return out;
}
function fileList(rootDir, value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.filter((v) => typeof v === "string").map((f) => toPosixRelative(rootDir, f));
}
function reporterName(entry) {
  const name = Array.isArray(entry) ? entry[0] : entry;
  if (typeof name !== "string") return "custom";
  return name.includes("/") || name.includes("\\") ? import_node_path.default.basename(name) : name;
}
function projectDirOf(config) {
  return config.configFile ? import_node_path.default.dirname(config.configFile) : config.rootDir;
}
function ownConfigFile(config) {
  const own = process.env[ENV.configFile];
  if (own && config.configFile && import_node_path.default.dirname(own) === import_node_path.default.dirname(config.configFile)) return own;
  return config.configFile;
}
function safeConfig(config) {
  const rootDir = projectDirOf(config);
  return {
    configFile: ownConfigFile(config),
    projectDir: rootDir,
    rootDir: config.rootDir,
    workers: config.workers,
    fullyParallel: config.fullyParallel,
    forbidOnly: config.forbidOnly,
    globalTimeout: config.globalTimeout,
    maxFailures: config.maxFailures,
    reporters: config.reporter.map(reporterName),
    shard: config.shard ? { current: config.shard.current, total: config.shard.total } : null,
    updateSnapshots: config.updateSnapshots,
    metadata: safeMetadata(config.metadata),
    hasWebServer: config.webServer !== null && config.webServer !== void 0,
    globalSetup: fileList(rootDir, config.globalSetup),
    globalTeardown: fileList(rootDir, config.globalTeardown),
    projects: config.projects.map((p) => safeProject(rootDir, p))
  };
}
function location(rootDir, loc) {
  if (!loc) return void 0;
  return { file: toPosixRelative(rootDir, loc.file), line: loc.line, column: loc.column };
}
var MAX_ERROR_TEXT = 2e4;
function cap(text) {
  if (text === void 0) return void 0;
  const clean = stripAnsi(text);
  return clean.length > MAX_ERROR_TEXT ? `${clean.slice(0, MAX_ERROR_TEXT)}
\u2026 (truncated)` : clean;
}
function serializeError(rootDir, error, depth = 0) {
  return {
    message: cap(error.message),
    stack: cap(error.stack),
    snippet: cap(error.snippet),
    value: cap(error.value),
    location: location(rootDir, error.location),
    cause: error.cause && depth < 3 ? serializeError(rootDir, error.cause, depth + 1) : void 0
  };
}

// src/reporter/writer.ts
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path2 = __toESM(require("node:path"), 1);
var EventWriter = class {
  constructor(file, runId) {
    this.file = file;
    this.runId = runId;
  }
  file;
  runId;
  fd = null;
  seq = 0;
  failed = false;
  open() {
    try {
      import_node_fs.default.mkdirSync(import_node_path2.default.dirname(this.file), { recursive: true });
      this.fd = import_node_fs.default.openSync(this.file, "w");
    } catch (error) {
      this.fail(error);
    }
  }
  write(payload) {
    if (this.fd === null || this.failed) return;
    const event = { v: EVENT_SCHEMA_VERSION, seq: this.seq + 1, ts: Date.now(), runId: this.runId, ...payload };
    try {
      import_node_fs.default.writeSync(this.fd, `${JSON.stringify(event)}
`);
      this.seq = event.seq;
    } catch (error) {
      this.fail(error);
    }
  }
  close() {
    if (this.fd === null) return;
    try {
      import_node_fs.default.closeSync(this.fd);
    } catch {
    }
    this.fd = null;
  }
  fail(error) {
    if (this.failed) return;
    this.failed = true;
    this.close();
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[pw-monitor] cannot write events to ${this.file}: ${reason}. Live monitoring is off for this run.
`);
  }
};

// src/reporter/index.ts
var MAX_OUTPUT_CHUNK = 8 * 1024;
var MAX_OUTPUT_TOTAL = 5 * 1024 * 1024;
var MAX_INLINE_ATTACHMENT = 64 * 1024;
function newRunId() {
  const now = /* @__PURE__ */ new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `run-${stamp}-${import_node_crypto.default.randomBytes(2).toString("hex")}`;
}
function stepsMode(value) {
  return value === "none" || value === "all" || value === "user" ? value : "user";
}
function suitePath(test) {
  const titles = [];
  for (let suite = test.parent; suite; suite = suite.parent) {
    if (suite.type === "describe") titles.unshift(suite.title);
  }
  return titles;
}
function isTextual(contentType) {
  return contentType.startsWith("text/") || contentType === "application/json";
}
var MonitorReporter = class {
  writer;
  steps;
  /** Paths in events are relative to this (the config file's folder). */
  projectDir = process.cwd();
  stepIds = /* @__PURE__ */ new WeakMap();
  /** Recorded steps not ended yet, per attempt (`testId#retry`), in begin order. */
  openSteps = /* @__PURE__ */ new Map();
  nextStepId = 0;
  outputBytes = 0;
  outputCapped = false;
  constructor(options = {}) {
    const runId = process.env[ENV.runId] || options.runId || newRunId();
    const file = process.env[ENV.eventsFile] || options.outputFile || import_node_path3.default.join(process.cwd(), ".pw-monitor", "runs", `${runId}.ndjson`);
    this.steps = stepsMode(process.env[ENV.steps] || options.steps);
    this.writer = new EventWriter(import_node_path3.default.resolve(file), runId);
  }
  printsToStdio() {
    return false;
  }
  onBegin(config, suite) {
    this.projectDir = projectDirOf(config);
    this.writer.open();
    const tests = suite.allTests().map((test) => ({
      testId: test.id,
      title: test.title,
      suitePath: suitePath(test),
      file: location(this.projectDir, test.location)?.file ?? "",
      line: test.location.line,
      column: test.location.column,
      project: test.parent.project()?.name ?? "",
      tags: [...test.tags],
      expectedStatus: test.expectedStatus,
      retries: test.retries,
      timeout: test.timeout,
      repeatEachIndex: test.repeatEachIndex,
      annotations: test.annotations.map(({ type, description }) => ({ type, description }))
    }));
    this.writer.write({
      type: "run.begin",
      startTime: Date.now(),
      pid: process.pid,
      playwrightVersion: config.version,
      nodeVersion: process.version,
      platform: process.platform,
      config: safeConfig(config),
      tests
    });
  }
  onTestBegin(test, result) {
    this.writer.write({
      type: "test.begin",
      testId: test.id,
      retry: result.retry,
      workerIndex: result.workerIndex,
      parallelIndex: result.parallelIndex,
      startTime: result.startTime.getTime()
    });
  }
  onStepBegin(test, result, step) {
    if (!this.records(step)) return;
    const stepId = `s${++this.nextStepId}`;
    this.stepIds.set(step, stepId);
    const key = `${test.id}#${result.retry}`;
    if (!this.openSteps.has(key)) this.openSteps.set(key, /* @__PURE__ */ new Map());
    this.openSteps.get(key).set(stepId, step.startTime.getTime());
    this.writer.write({
      type: "step.begin",
      testId: test.id,
      retry: result.retry,
      stepId,
      parentStepId: this.parentStepId(step),
      title: step.title,
      category: step.category,
      startTime: step.startTime.getTime(),
      location: location(this.projectDir, step.location)
    });
  }
  onStepEnd(test, result, step) {
    const stepId = this.stepIds.get(step);
    if (!stepId) return;
    this.openSteps.get(`${test.id}#${result.retry}`)?.delete(stepId);
    this.writer.write({
      type: "step.end",
      testId: test.id,
      retry: result.retry,
      stepId,
      duration: step.duration,
      error: step.error ? serializeError(this.projectDir, step.error) : void 0
    });
  }
  onTestEnd(test, result) {
    this.closeOpenSteps(`${test.id}#${result.retry}`);
    const willRetry = result.status !== "skipped" && result.status !== "interrupted" && result.status !== test.expectedStatus && result.retry < test.retries;
    this.writer.write({
      type: "test.end",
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
      annotations: result.annotations.map(({ type, description }) => ({ type, description }))
    });
  }
  onStdOut(chunk, test, result) {
    this.output("stdout", chunk, test, result);
  }
  onStdErr(chunk, test, result) {
    this.output("stderr", chunk, test, result);
  }
  onError(error) {
    this.writer.write({ type: "error", error: serializeError(this.projectDir, error) });
  }
  onEnd(result) {
    for (const key of [...this.openSteps.keys()]) this.closeOpenSteps(key);
    this.writer.write({
      type: "run.end",
      status: result.status,
      startTime: result.startTime.getTime(),
      duration: result.duration
    });
  }
  async onExit() {
    this.writer.close();
  }
  records(step) {
    if (this.steps === "none") return false;
    if (this.steps === "all") return true;
    return USER_STEP_CATEGORIES.includes(step.category);
  }
  /**
   * Playwright does not always end the running step of an interrupted test.
   * End any left open, innermost first, so readers never see a dangling step.
   */
  closeOpenSteps(key) {
    const open = this.openSteps.get(key);
    this.openSteps.delete(key);
    if (!open?.size) return;
    const sep = key.lastIndexOf("#");
    const testId = key.slice(0, sep);
    const retry = Number(key.slice(sep + 1));
    for (const [stepId, startTime] of [...open].reverse()) {
      this.writer.write({ type: "step.end", testId, retry, stepId, duration: Math.max(0, Date.now() - startTime), synthetic: true });
    }
  }
  parentStepId(step) {
    for (let parent = step.parent; parent; parent = parent.parent) {
      const id = this.stepIds.get(parent);
      if (id) return id;
    }
    return null;
  }
  attachment(a) {
    const ref = { name: a.name, contentType: a.contentType, path: a.path };
    if (a.body) {
      if (isTextual(a.contentType) && a.body.length <= MAX_INLINE_ATTACHMENT) ref.body = a.body.toString("utf8");
      else ref.bodyOmitted = true;
    }
    return ref;
  }
  output(stream, chunk, test, result) {
    if (this.outputCapped) return;
    let text = stripAnsi(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
    let truncated = false;
    if (text.length > MAX_OUTPUT_CHUNK) {
      text = text.slice(0, MAX_OUTPUT_CHUNK);
      truncated = true;
    }
    this.outputBytes += text.length;
    if (this.outputBytes > MAX_OUTPUT_TOTAL) {
      this.outputCapped = true;
      text = "[pw-monitor] output limit reached; further stdout/stderr is not recorded for this run.";
      truncated = true;
    }
    this.writer.write({
      type: "output",
      stream,
      testId: test ? test.id : void 0,
      retry: result ? result.retry : void 0,
      text,
      truncated: truncated || void 0
    });
  }
};
var index_default = MonitorReporter;
