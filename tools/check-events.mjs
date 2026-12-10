#!/usr/bin/env node
// Validates a pw-dashboard events file (NDJSON) and prints a summary.
//
//   node tools/check-events.mjs <events.ndjson> [--forbid TEXT]... [--allow-incomplete] [--expect-status STATUS]
//
// Checks: every line parses; v is 1; seq is contiguous from 1; one runId;
// run.begin first and run.end last (unless --allow-incomplete); every
// test.begin has a matching test.end and the other way round; test ids are
// known from run.begin; step begin/end pair up; each test has exactly one
// final attempt; none of the --forbid strings occur anywhere in the file.
// Exits 1 on any problem.

import fs from 'node:fs';

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !['--forbid', '--expect-status'].includes(args[i - 1]));
const forbid = args.flatMap((a, i) => (args[i - 1] === '--forbid' ? [a] : []));
const allowIncomplete = args.includes('--allow-incomplete');
const expectStatusAt = args.indexOf('--expect-status');
const expectStatus = expectStatusAt >= 0 ? args[expectStatusAt + 1] : undefined;

if (!file) {
  console.error('usage: check-events.mjs <events.ndjson> [--forbid TEXT]... [--allow-incomplete] [--expect-status STATUS]');
  process.exit(2);
}

const raw = fs.readFileSync(file, 'utf8');
const problems = [];
const problem = (msg) => problems.push(msg);

for (const text of forbid) if (raw.includes(text)) problem(`forbidden text found in events: ${JSON.stringify(text)}`);

const lines = raw.split('\n').filter((l) => l.trim() !== '');
const events = [];
lines.forEach((line, i) => {
  try {
    events.push(JSON.parse(line));
  } catch {
    problem(`line ${i + 1} is not valid JSON`);
  }
});

const runIds = new Set(events.map((e) => e.runId));
if (runIds.size !== 1) problem(`expected one runId, found ${[...runIds].join(', ')}`);
events.forEach((e, i) => {
  if (e.v !== 1) problem(`seq ${e.seq}: v is ${e.v}, expected 1`);
  if (e.seq !== i + 1) problem(`line ${i + 1}: seq ${e.seq}, expected ${i + 1}`);
});

const first = events[0];
const last = events.at(-1);
if (first?.type !== 'run.begin') problem(`first event is ${first?.type}, expected run.begin`);
if (!allowIncomplete && last?.type !== 'run.end') problem(`last event is ${last?.type}, expected run.end`);
if (expectStatus && last?.type === 'run.end' && last.status !== expectStatus) {
  problem(`run.end status is ${last.status}, expected ${expectStatus}`);
}

const tests = new Map((first?.tests ?? []).map((t) => [t.testId, t]));
const open = new Map(); // `${testId}#${retry}` -> begin event
const openSteps = new Map();
const finals = new Map();
const attempts = [];
let outputs = 0;

for (const e of events) {
  const key = `${e.testId}#${e.retry}`;
  if ('testId' in e && e.testId !== undefined && !tests.has(e.testId)) problem(`seq ${e.seq}: unknown testId ${e.testId}`);
  switch (e.type) {
    case 'test.begin':
      if (open.has(key)) problem(`seq ${e.seq}: ${key} began twice`);
      open.set(key, e);
      break;
    case 'test.end':
      if (!open.has(key) && e.status !== 'skipped') problem(`seq ${e.seq}: ${key} ended without beginning`);
      open.delete(key);
      attempts.push(e);
      if (e.final) finals.set(e.testId, (finals.get(e.testId) ?? 0) + 1);
      break;
    case 'step.begin':
      if (!open.has(key)) problem(`seq ${e.seq}: step ${e.stepId} outside a running test`);
      if (e.parentStepId && !openSteps.has(e.parentStepId)) problem(`seq ${e.seq}: step ${e.stepId} has closed parent ${e.parentStepId}`);
      openSteps.set(e.stepId, e);
      break;
    case 'step.end':
      if (!openSteps.has(e.stepId)) problem(`seq ${e.seq}: step ${e.stepId} ended without beginning`);
      openSteps.delete(e.stepId);
      break;
    case 'output':
      outputs++;
      break;
  }
}
if (!allowIncomplete) {
  for (const key of open.keys()) problem(`${key} began but never ended`);
  for (const id of openSteps.keys()) problem(`step ${id} began but never ended`);
  for (const [id, n] of finals) if (n > 1) problem(`${id} has ${n} final attempts`);
}

// Summary: the last attempt of each test decides its status.
const lastAttempt = new Map();
for (const a of attempts) lastAttempt.set(a.testId, a);
const counts = {};
for (const a of lastAttempt.values()) {
  const key = a.outcome === 'flaky' ? 'flaky' : a.status;
  counts[key] = (counts[key] ?? 0) + 1;
}
const notRun = tests.size - lastAttempt.size;

console.log(`file:      ${file}`);
console.log(`run:       ${first?.runId} · Playwright ${first?.playwrightVersion} · ${first?.config?.projects?.length} projects · ${first?.config?.workers} workers`);
console.log(`events:    ${events.length} (${attempts.length} attempts, ${outputs} output chunks)`);
console.log(`tests:     ${tests.size} · ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · ')}${notRun ? ` · not run ${notRun}` : ''}`);
console.log(`run.end:   ${last?.type === 'run.end' ? `${last.status} in ${(last.duration / 1000).toFixed(1)}s` : 'missing'}`);

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const p of problems.slice(0, 50)) console.log(`  - ${p}`);
  process.exit(1);
}
console.log('\nOK');
