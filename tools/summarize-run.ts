// Dev tool: folds an events file with the shared reducer and prints what the
// dashboard would show. Run: npm run summarize -- <events.ndjson>
import fs from 'node:fs';
import { failureGroups, resultsByProject, slowestTests } from '../src/shared/analytics';
import type { MonitorEvent } from '../src/shared/events';
import { markIncomplete, passRate, reduceEvents } from '../src/shared/run-state';

const file = process.argv[2];
if (!file) {
  console.error('usage: summarize-run <events.ndjson>');
  process.exit(2);
}
const events = fs
  .readFileSync(file, 'utf8')
  .split('\n')
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as MonitorEvent);
const reduced = reduceEvents(events);
if (!reduced) {
  console.error('no run.begin in file');
  process.exit(1);
}
const state = markIncomplete(reduced);
const rate = passRate(state.counts);
console.log(`${state.runId} · ${state.phase} · ${(((state.duration ?? 0) as number) / 1000).toFixed(1)}s · pass rate ${rate === null ? '-' : (rate * 100).toFixed(1) + '%'}`);
console.log('counts', JSON.stringify(state.counts));
console.log('timeline points', state.timeline.length, 'last', JSON.stringify(state.timeline.at(-1)));
console.log('\nfailure groups:');
for (const g of failureGroups(state)) {
  console.log(`  ${g.count}  ${(g.share * 100).toFixed(0)}%  ${g.category}  ← ${g.tests.map((t) => `${t.project}/${t.title}`).join(', ')}`);
  for (const f of g.fingerprints) console.log(`       ${f.count}× ${f.fingerprint}`);
}
console.log('\nby project:', resultsByProject(state).map((p) => `${p.project}(${p.browser}) ${p.counts.passed}/${p.counts.total}`).join(' · '));
console.log('slowest:', slowestTests(state, 3).map((t) => `${t.title} ${t.attemptDuration}ms`).join(' · '));
console.log('workers:', Object.values(state.workers).map((w) => `#${w.parallelIndex} ${w.testsRun} tests ${w.busyMs}ms`).join(' · '));
