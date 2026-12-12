# Changelog

## Unreleased

### Added

- Every run started from the dashboard (Start all, Run failed, Run
  selected, the Run dialog) asks first: **Start this run?** shows its
  terminal command with the values, and **Copy** (masked secrets included
  in the copy). Cancel starts nothing. **Change options…** opens the Run
  tests dialog with the run's choices; a Run failed or Run selected run
  keeps its tests there, with **Use the filters instead** to drop them.
- Dialogs are named by their title for screen readers.
- The Overview shows the run's **Base URL**, and its **Environment** when the
  config's metadata names none (from the run's `ENVIRONMENT` / `TEST_ENV`).
- `npx playwright test` typed on the Terminal page gets the run config's
  default environment; `ENVIRONMENT` or `TEST_ENV` typed before the command
  wins.

### Changed

- **Run app platform** is now called **Environment**, and comes first in the
  Run dialog's Environment section.
- Environment variable names are uppercased as they are typed (new and
  edited variables).
- **Playwright config** tab: one row per project with only the settings
  that differ between projects (browser and device marks, the most common
  value greyed), then the settings all projects share, once, in groups. It
  also shows the device preset, locale, time zone, color scheme, teardown
  and repeat each. Ten projects no longer make a table wider than the page.
- **Environment** tab: **Add variable** sits under the title and stays
  visible; each click opens one more row for a new variable, added or
  cancelled on its own.

### Fixed

- Dialogs had two scroll areas (the dialog itself and its body): the dialog
  could scroll its title and footer away and leave an empty band below the
  footer. Only the body scrolls now, and the footer never shrinks.

## 0.2.0 (2026-12-12)

A workspace for the project next to its runs: **Explorer Project** (files,
setup, environment, run configs, Playwright config, run details and a
sandboxed terminal), **Run settings** and named **run configs**, **Phone
OTP** for SMS codes in tests, **Live view** of a running test's browser, and
a reorganized sidebar.

### Added

- **Explorer Project** page, in tabs:
  - **Project**: the project folder as a tree, and files opened in tabs in
    Monaco (the editor of VS Code) to view, edit and save (Cmd/Ctrl+S). It
    warns before closing unsaved files and when a file changed on disk since
    it was opened. Reads and saves stay inside the project folder. Monaco
    loads only when the page is opened.
  - **Setup**: installs the project's dependencies and browsers ("Set up the
    project", formerly on Import Project).
  - **Environment**: the project's `.env` variables. Choose the folder of the
    `.env` files (inside the project's repository; folders with `.env` files
    are suggested), create or delete `.env.<name>` files, and add a variable
    with **Add variable**.
  - **Run configs** and the Run settings described below.
  - **Playwright config**: the config's projects side by side, and **Run
    details**: what a run used (Playwright and Node.js versions, workers,
    reporters, global setup, ...) and the config's metadata. Both have a run
    dropdown; a run that never started says why instead of loading forever.
  - **Terminal**: a zsh shell in the project, for example for the `claude`
    CLI, in a macOS sandbox that only lets it use the project, the
    pw-dashboard folder and the tool folders a shell and Claude Code need
    (for a project in a monorepo, the whole repository). The session keeps
    running across pages; **New shell** starts a fresh one. The WebSocket
    accepts only the dashboard page (host, origin and a per-server token).
    Needs macOS and the optional dependency `node-pty`. `npx playwright
    test` (and the pnpm and yarn forms) typed there inside the project shows
    live in the dashboard and in its history, with its output in the
    terminal. Restart and Stop server ask first while a command runs in the
    terminal, since they end the shell.
- **Run settings**: every Playwright option a run can change (workers,
  retries, repeat each, max failures, fully parallel, forbid only, browser
  window, slow motion, base URL, locale, time zone, color scheme, HTTPS
  errors, test id attribute, timeouts, trace, screenshot, video, snapshots)
  with the config's value, a project default for every dashboard run, and
  whether the Run dialog shows it. The Run dialog's options and sections
  follow it; a field shows what it inherits and can be changed for one run.
  Options without a CLI flag are set by the run's wrapper config and listed
  under the terminal command.
- **Run configs**: named sets of those defaults (default, smoke, sanity,
  regression, parallel to start with), one file each in the data folder.
  Add, rename, copy, delete and save them; the active one applies to Start
  all, Run failed and Run selected, and the Run dialog can pick another for
  one run. The run records the config it used.
- **Run dialog defaults**: the projects, tags, files, title filter, dry run,
  run app platform and test data the Run tests dialog starts with. The
  dialog opens filled with them and with the option defaults, unless the
  last run is newer than the settings; a hidden section uses its default,
  and Reset goes back to them.
- **Phone OTP**: tests read one-time codes from the SMS inbox of an Android
  phone on USB through adb, with `receiveOtp` from `pw-dashboard/otp` (also
  `smsMark`, `waitForOtp`). Its page shows the phone's status, keeps the
  settings runs get (sender, message text, code pattern, timeout, phone, adb
  path) and tries them with **Wait for the next OTP**. One test uses a phone
  at a time. The package now has an `exports` map. The sidebar shows the
  phone's state next to Phone OTP (Active, Check or Off), checked every 15 s
  once the page has been opened. Without adb, the page explains how to
  install it or fix the adb path setting, and tests get the same message.
- **Live view**: with Run settings -> Live view: On, a running test in
  Chrome, Edge or Chromium has a **Watch** button on Live Execution that
  shows the page it drives, live, under its row (watch-only; the browser
  listens on a random port of 127.0.0.1 while the run lasts).
- **Sign-off report** page in two tabs: **Sign off a run** (the runs, open
  by default) and **Sign-off settings** (the details and go-live criteria).
- **About** page: the version, license, links, the server (process,
  Node.js, data and install folders) and the open project. The version in
  the sidebar's footer links to it.
- Run dialog:
  - **.env file** for a run (None, the Environment page's picks, or a
    file): a file gives the run its variables (tickable) and sets
    `ENVIRONMENT` and `TEST_ENV` from `.env.<name>`.
  - **Test data**: key / value rows to add, edit, delete and tick. The ticked
    ones reach the tests as one JSON object in `TEST_DATA`; all rows are
    kept with the run and remembered for the next one. The terminal command
    includes them.
  - **Run app platform** (dev, test, uat) in the Environment section, setting
    `ENVIRONMENT` and `TEST_ENV`.
  - **Dry run**: lists the matching tests with `--list`, records them as Not
    run and marks the run as a dry run.
  - **Slow motion** (0-5000 ms), applied to every project's
    `launchOptions.slowMo`.
  - The dialog reopens with the last run's choices for the project (this
    browser only; variable values are never saved).
- **Browser / device** column in Live Execution, with a browser mark and a
  desktop, phone or tablet icon: the browser and the Playwright device
  preset (e.g. Pixel 7) of each test's project.
- Browser sessions: browsers not started by this dashboard can be closed
  too; ones in use by the run in progress still cannot.
- The "Report · not live" banner has a close button; Settings can show it
  again.
- The sidebar shows a spinner next to "Connected" while a run is in
  progress.

### Changed

- The sidebar: Overview to Sign-off report are grouped in a light box;
  **Project setup** is now **Import Project**, followed by **Explorer
  Project** and **Phone OTP**. Terminal, Environment, Run settings and
  Configuration left the sidebar for Explorer Project's tabs (#/terminal,
  #/environment, #/runsettings and #/config still open them).
- The Run dialog has Tests and Options sections; Environment and Command
  fold away with a one-line summary; the file list is searchable, with
  counts; the footer shows how many tests match.
- Execution History shows a run's projects as compact chips (+N more).
- Dialog titles stay in place while the body scrolls.
- **Print** on a sign-off opens the report without starting the print
  dialog; its own Print button does.

### Fixed

- Chrome was sometimes labelled Microsoft Edge in Browser sessions.
- Absolutely positioned content (screen-reader labels, chart tooltips) made
  the whole page, sidebar included, scroll.
- Phone OTP showed a wrong adb path as found, with a raw spawn error; adb is
  also looked for in Homebrew's folders and as adb.exe on Windows.

### Removed

- The Run dialog's **Environment variables for this run** rows (the
  `ENVIRONMENT` row and variables added for one run); the platform picker
  and the .env file choice replace them.

## 0.1.0 (2026-12-10)

First release as an npm package, `pw-dashboard`, split from the pw-monitor
Claude Code plugin in qa-tools (history kept).

### Changed from the plugin

- Command `pw-dashboard start|stop|status` (`npx pw-dashboard`), with
  `--help` and `--version`; no command shows the help.
- Default port 4500 (UI development 4510), so it runs next to the plugin
  on 4400.
- Data in `~/.pw-dashboard`, GitHub clones in `~/pw-dashboard-projects`,
  variables `PW_DASHBOARD_*`, the per-run wrapper `.pw-dashboard.config.ts`,
  the page title "Playwright Dashboard".
- "Start again" hints say `npx pw-dashboard start` when installed from npm.
- A project without runs offers one row, **Run all tests** and
  **Choose tests…**, instead of a Run tests… button above the whole run
  toolbar (two ways into the same dialog, and Run failed / Stop that
  could not do anything yet).
- `dist/` is built on publish instead of committed; the package holds
  only `dist/`, the launcher and the docs, and has no runtime dependencies.

### Added

- Project setup: a sidebar page that checks the project (config,
  package.json / lockfile, @playwright/test, the browsers its config uses)
  and installs the dependencies and the browsers, each step with its
  command (Copy) and options (skip install scripts; browsers, --force,
  --with-deps on Linux), run with a live log and Cancel. Installs stay in
  the project or its git repository, never the home folder. A folder that
  cannot open for lack of @playwright/test gets "Set up this folder" in
  the project picker; "New project" creates one with create-playwright
  (language, browsers, examples, GitHub Actions, browser download); a
  failed test discovery offers "Set up project". The Project card
  (Local folder / GitHub repository / New project) moved here from the
  Configuration page, which now shows only the run's configuration; the
  project name under the sidebar title links here.
- Sign-off report page (sidebar): every run with its result and sign-off
  (decision, tester, date), with Sign off… / Update…, PDF and Print per
  run, and the project's sign-off defaults and criteria (moved here from
  Settings). Its header and the Environment page's leave out the run
  picker, run badge and replay controls.
- Run dialog: the equivalent terminal command (`npx playwright test …`
  with its variables), updated as options change, with Copy. Secret
  values are masked on screen and fetched only for the copy.
- Environment page (sidebar): the project's .env as a table (Key, masked
  Value, Reveal, Edit, Delete) with Add new environment variable above
  it; rename and change in place, delete with a second click. Keeps the
  file's comments, order and export prefixes, quotes values so
  process.loadEnvFile reads them back exactly, writes atomically (new
  files mode 600), warns when the file is tracked or not git-ignored,
  and refuses names pw-dashboard or Node depend on. A Run dialog column
  (Enabled / Disabled) lists variables in the Run dialog, where each run
  ticks the ones it gets; unticked ones are empty for that run, values
  are read by the server and never stored.
- Projects from GitHub: a GitHub repository option next to Local folder
  checks a repository URL (branches and default branch through git, so no
  API rate limit), clones the chosen branch into a folder inside home
  (default ~/pw-dashboard-projects), finds its Playwright configs, installs
  its dependencies and browsers only when asked (install scripts off by
  default), and opens it. Private repositories through the GitHub CLI login
  or a fine-grained token kept in the macOS Keychain / Secret Service; the
  token reaches git through an environment variable and a one-off
  credential helper, never a URL or command line, and git never prompts
  (also not through an inherited editor askpass). Clones are listed and
  marked in Recent projects; every failure explains itself with Retry.
- Restart button at the bottom left of the sidebar: a new server process starts on the same
  port with the current project and the build on disk, the page reloads
  when it answers (or shows the start command after 30 s). A run in
  progress keeps going and is re-attached.
- Browser sessions on Live Execution: the Playwright browsers running on
  this computer, with an icon per browser, headless / headed, start time
  and the run that opened them. The runner records the browsers its runs
  open; one still running after its run ended is "left over", flagged by a
  banner on every page, and can be closed (confirm click; SIGTERM to its
  process group, SIGKILL after 3 s). Other Playwright browsers are listed
  but never closed. Browsers are matched by pid and start time, and no
  command line leaves the server.
- `start` works from any folder without `--project`: it opens the current
  folder when it holds a Playwright config, else the project used last;
  the first time, the dashboard shows a project picker and remembers the
  choice. `start` opens the dashboard in the default browser (`--no-open`
  to skip).
- On opening, with no run in progress, a 5-second "Checking for a new test
  run…" countdown, then the most recent run's final results. Banners tell
  **Live monitoring** from a recorded **Report**, with a link to a run in
  progress. A project without runs shows "No test execution history
  found" with **Run tests…**.
- **Stop server** in the sidebar stops the dashboard server after a
  confirmation and shows the command to start it again.
- Server (`dist/server.cjs`, Express) on 127.0.0.1:4400 and a launcher
  (`scripts/pw-dashboard.mjs start|stop|status`). Discovers projects, files,
  tags and tests with `playwright test --list`; stores each run in its own
  folder (events, runner output, artifacts, HTML report).
- Start all, Run failed, Run… (projects, tags, files, title filter, workers,
  retries, headed, environment variables) and Run selected, validated against
  discovery and run without a shell; one run at a time.
- Environment variables in Run…, as key / value rows: ENVIRONMENT shows the
  current value (from the server's environment, the project's `.env` or the
  config metadata), hidden until revealed and editable for the run; "Add
  variable" creates new ones for that run only. Names that change how Node
  or the runner work (`NODE_OPTIONS`, `PATH`, `LD_*`, `DYLD_*`,
  `PW_DASHBOARD_*`) are refused; values are never stored (the run keeps the
  names).
- Switch projects on the Configuration page: type a folder, pick a recent
  project or browse folders in the home folder, and choose the config file
  when there are several. Allowed while no run is in progress; each project
  keeps its own runs and discovery.
- Go-live sign-off: a Sign-off button for any finished run shows whether it
  meets the project's go-live criteria (minimum pass rate, most failed and
  flaky tests, run complete) and records the tester's decision: GO, GO WITH
  CONDITIONS or NO-GO. Overriding a NO-GO needs a justification; conditions
  are required for a conditional GO. Download PDF renders an A4 report with
  Chromium from the project's own Playwright (decision, details, results,
  criteria, notes, results by project, failure reasons, failed and flaky
  tests, signature lines); Print opens the same report for the browser's
  "Save as PDF". Report details (QA tester, approver, organization,
  product, release, build, reference, any extra fields), criteria and
  sections are set per project in Settings. The sign-off is saved in the
  run's folder; criteria always come from the project's settings.
- Filters on Execution History: execution ID, environment, project, tag,
  status and date (today, last 7 / 30 days, or a from–to range). They
  apply to the run table, the trend charts and the compare lists, and are
  kept for the browser session. A run's projects and tags are those of the
  tests that ran, not every project in the config.
- Live updates over server-sent events, resuming after a reconnect.
- Stop: SIGINT to the run's process group, SIGKILL after the grace period.
  Runs survive a server restart and are re-attached; killed or crashed runs
  get a synthetic `run.end` (`synthetic`, `reason`) and keep their results.
- Temporary `.pw-dashboard.config.ts` that keeps the project's reporters and
  adds ours, excluded from git and removed after the run.
- Dashboard UI (`src/web/`, built to `dist/web/`): Overview, Live Execution,
  Test Explorer, Failure Analysis, Execution History, Configuration and
  Settings, light and dark, with a test detail panel (attempts, error,
  snippet, stack, screenshot, video, trace, steps, output). Replays recorded
  events files with their real timing at 1×–20×.
- `SLOW_MO=<ms>` in the sample suite runs browsers in slow motion, with
  timeouts stretched so failures stay the same.
- Shared run-state reducer (`src/shared/run-state.ts`) that folds events into
  what the dashboard shows; the server will use the same code.
- Failure classifier (`src/shared/failures.ts`): strict mode, not visible,
  not found, assertion, API response, network, auth, navigation, timeouts,
  browser crash, test data, and "Other" for anything unrecognized.
- Analytics (`src/shared/analytics.ts`): top failure reasons, results by
  project and tag, slowest tests, run comparison by test id.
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

### Fixed

- Sign-off of a run that was signed off before showed the details saved
  with that sign-off, so values changed in Settings did not reach the PDF.
  The dialog now starts from the current Settings (keeping the earlier
  decision, conditions and notes) and offers the earlier details instead.
  Settings says when changes are not saved yet, and section headings no
  longer end a PDF page on their own.
- Run failed / Run selected in a single project: test locations came after
  `--project`, which takes several values, so Playwright read them as project
  names. Locations now come first and options use `--name=value`.
- The run's config showed the temporary wrapper's name instead of the
  project's own config file.
