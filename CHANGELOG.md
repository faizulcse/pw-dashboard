# Changelog

## Unreleased

### Added

- Dashboard UI (`src/web/`, built to `dist/web/`): Overview, Live Execution,
  Test Explorer, Failure Analysis, Execution History, Configuration and
  Settings, light and dark, with a test detail panel (attempts, error,
  snippet, stack, screenshot, video, trace, steps, output). Replays recorded
  events files with their real timing at 1×–20×.
- Live follow mode: new runs appear on their own and a run still being
  recorded is re-read every second; a run idle for 60 s counts as killed.
- `SLOW_MO=<ms>` in the sample suite runs browsers in slow motion, with
  timeouts stretched so failures stay the same.
- Shared run-state reducer (`src/shared/run-state.ts`) that folds events into
  what the dashboard shows; the server will use the same code.
- Failure classifier (`src/shared/failures.ts`): strict mode, not visible,
  not found, assertion, API response, network, auth, navigation, timeouts,
  browser crash, test data, and "Other" for anything unrecognized.
- Analytics (`src/shared/analytics.ts`): top failure reasons, results by
  project and tag, slowest tests, run comparison by test id.
- Dev API (`tools/dev-api.ts`) serving recorded runs and their artifacts,
  only from the output folders the run reported.
- Event schema v1 (`src/shared/events.ts`): run, test, step, output, error
  and run-end events with a contiguous sequence number.
- Playwright reporter (`dist/reporter.cjs`) that writes one NDJSON events
  file per run. Configuration is reported through an allowlist: `baseURL`
  loses user info and query string, metadata keys that look like secrets are
  dropped, and `storageState` / `httpCredentials` show only whether they are
  set. Steps left open by an interrupted test are closed and marked
  `synthetic`.
- Sample suite (`sample-suite/`) with a pass, five typical failure types, a
  flaky test, a slow test, skip / fixme and tags.
- `tools/check-events.mjs` to validate an events file.
