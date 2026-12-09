# pw-monitor

**Status: in development (Phase 1 of 8).** See
[`docs/plans/pw-monitor.md`](../../docs/plans/pw-monitor.md).

A local dashboard for an existing Playwright project: start, watch live and
stop test runs, see the configuration in use, the top failure reasons, failed
tests with their artifacts, and the history of runs. It adds its reporter
without editing the project's config and runs on `127.0.0.1:4400`.

## What works now: the reporter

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
npm run check:events -- .pw-monitor/runs/<run id>.ndjson --forbid FAKE-PASSWORD
```

`sample-suite/` builds every page with `page.setContent`, so it needs no app
or network. Its config holds fake credentials on purpose; they must never
appear in events (`--forbid` checks that).
