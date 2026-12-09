# pw-monitor

**Status: in development (Phase 2 of 8).** See
[`docs/plans/pw-monitor.md`](../../docs/plans/pw-monitor.md).

A local dashboard for an existing Playwright project: start, watch live and
stop test runs, see the configuration in use, the top failure reasons, failed
tests with their artifacts, and the history of runs. It adds its reporter
without editing the project's config and runs on `127.0.0.1:4400`.

## What works now

**The dashboard, replaying recorded runs.** Every screen is built: Overview
(KPIs, progress, timeline, status distribution, top failure reasons,
workers, results by project, slowest tests), Live Execution (filter, search,
sort, CSV / JSON export), Test Explorer, Failure Analysis (top 10 reasons,
grouped messages, affected tests), Execution History (trends and run
comparison), Configuration and Settings, in light and dark. Click a test for
its attempts, error, source snippet, screenshot, video, trace, steps and
output.

Until the server exists (Phase 3) it runs from the Vite dev server and
replays the events files in `.pw-monitor/runs/` with their real timing:

```bash
cd plugins/pw-monitor
npm install
npm run sample -- --reporter=dot,$PWD/dist/reporter.cjs   # record a run
npm run dev                                               # http://127.0.0.1:4400
```

A run that is still being recorded is followed live: new runs appear in the
run picker within 2 s and the dashboard switches to them, then re-reads the
events every second until `run.end`. To watch one in slow motion:

```bash
SLOW_MO=400 npx playwright test -c sample-suite --headed --reporter=line,$PWD/dist/reporter.cjs
```

Start / Stop are shown but disabled: they drive Playwright from Phase 4 / 5.
Screenshots and videos are shown only while they are still on disk; the next
run of the same project replaces its output folder (per-run folders come
with the runner in Phase 4).

### The reporter

The reporter writes every run as an NDJSON events file. You can try it on
any Playwright project:

```bash
npx playwright test --reporter=list,/path/to/plugins/pw-monitor/dist/reporter.cjs
```

Events go to `.pw-monitor/runs/<run id>.ndjson` in the current folder, or to
the file in `PW_MONITOR_EVENTS_FILE`. `PW_MONITOR_STEPS` chooses which steps
are recorded: `user` (default: `test.step`, `expect`, `pw:api`), `all` or
`none`. (The `--reporter` flag replaces the reporters in your config; the
dashboard will add its reporter to them instead.)

## Development

Users need only Node 20.12+; the build output in `dist/` is committed.
To build it:

```bash
cd plugins/pw-monitor
npm install
npm run typecheck
npm run build                 # src/reporter -> dist/reporter.cjs
npm run sample -- --reporter=dot,$PWD/dist/reporter.cjs
# check the newest recorded run
npm run check:events -- "$(ls -t .pw-monitor/runs/*.ndjson | head -1)" --forbid FAKE-PASSWORD
```

`sample-suite/` builds every page with `page.setContent`, so it needs no app
or network. Its config holds fake credentials on purpose; they must never
appear in events (`--forbid` checks that).
