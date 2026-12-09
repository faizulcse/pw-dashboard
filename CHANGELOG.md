# Changelog

## Unreleased

### Added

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
