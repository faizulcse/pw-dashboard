# pw-dashboard

A local dashboard for an existing Playwright project. Start, watch live and
stop test runs; see failures with their screenshots, videos and traces; browse
the history of runs; edit the project's environment variables; and produce a
go-live sign-off report (PDF). It adds its reporter without editing your
config, and runs on your computer only (`http://127.0.0.1:4500`).

- **Run tests** from the browser: pick projects, tags, files or a title
  filter, set workers, retries, slow motion and headed mode, choose a `.env`
  file. The dialog remembers your last run.
- **Watch live**: progress, timeline, workers and results update as tests run.
- **Investigate**: failure reasons, attempts, errors, source, screenshots,
  videos, traces, steps and output for every test.
- **Look back**: execution history with filters, trends, run comparison and
  replay with the real timing.
- **Sign off**: GO / GO WITH CONDITIONS / NO-GO against your criteria, as PDF.

## Contents

- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Command line](#command-line)
- [Using the dashboard](#using-the-dashboard)
  - [Pages](#pages)
  - [Running tests](#running-tests)
  - [Live and recorded runs](#live-and-recorded-runs)
  - [Browser sessions](#browser-sessions)
  - [Environment variables](#environment-variables)
  - [Test data](#test-data)
  - [Run configs](#run-settings)
  - [Phone OTP](#phone-otp)
  - [Terminal](#terminal)
  - [Go-live sign-off](#go-live-sign-off)
  - [Import Project](#import-project)
  - [Projects from GitHub](#projects-from-github)
  - [The server](#the-server)
- [Starting it with your tests](#starting-it-with-your-tests)
- [How it works](#how-it-works)
- [Security](#security)
- [Development](#development)
- [License](#license)

## Requirements

- Node.js 20.12 or newer
- macOS or Linux
- A Playwright project with `@playwright/test` installed. The dashboard uses
  the project's own Playwright version and browsers.

## Quick start

In your Playwright project folder:

```bash
npx pw-dashboard start
```

That starts the dashboard in the background and opens it in your browser.
Or install it, once per project or globally:

```bash
npm install --save-dev pw-dashboard     # then: npx pw-dashboard start
npm install --global pw-dashboard       # then: pw-dashboard start
```

## Command line

```bash
pw-dashboard start  [--project <folder>] [--config <file>] [--port <n>] [--no-open]
pw-dashboard status [--port <n>]
pw-dashboard stop   [--port <n>]
pw-dashboard --version
pw-dashboard --help
```

| Option               | What it does                                                  |
| -------------------- | ------------------------------------------------------------- |
| `--project <folder>` | The Playwright project to open                                |
| `--config <file>`    | Another config in that folder, e.g. `playwright.ci.config.ts` |
| `--port <n>`         | Another port (default 4500)                                   |
| `--no-open`          | Do not open the browser (`start` opens it by default)         |

**Which project opens:** `--project` if given; else the current folder when it
holds a `playwright.config.*`; else the project you used last. The very first
time, with none of these, the dashboard asks you to choose the folder (type it
or browse) and remembers it.

`start` returns once the dashboard answers; the server keeps running in the
background. If one is already running on the port, `start` just opens it.

| Environment variable     | What it does                                                   |
| ------------------------ | -------------------------------------------------------------- |
| `PW_DASHBOARD_NO_OPEN=1` | Same as `--no-open`                                            |
| `PW_DASHBOARD_PORT`      | Default port                                                   |
| `PW_DASHBOARD_DATA_DIR`  | Where runs and settings are stored (default `~/.pw-dashboard`) |

## Using the dashboard

### Pages

| Sidebar page          | What it shows                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Overview**          | KPIs, progress, timeline, status distribution, top failure reasons, workers, results by project, slowest tests          |
| **Live Execution**    | Tests as they run, with the browser and device each one uses (tick tests for **Run selected**), and [browser sessions](#browser-sessions) |
| **Test Explorer**     | Every test with its status; click one for attempts, error, source, screenshot, video, trace, steps and output           |
| **Failure Analysis**  | Top failure reasons, and the tests that were flaky (failed first, passed on retry)                                      |
| **Execution History** | Every run, filtered by environment, project, tag, status and date; trends; compare two runs                             |
| **Sign-off report**   | Tabs: **Sign off a run** (every run with its sign-off) and **Sign-off settings** (details and criteria)                 |
| **Import Project**    | Change the project, create or clone a project                                                                           |
| **Explorer Project**  | Tabs: [files](#explorer-project), Setup, Environment, Run configs, Playwright config, Run details, Terminal             |
| **Phone OTP**         | Read [SMS one-time codes](#phone-otp) from an Android phone on USB in tests                                             |
| **Settings**          | Theme, replay, the recorded-run banner, the stop grace period                                                           |
| **About**             | pw-dashboard's version and links, the server (address, process, Node.js, data and install folders) and the open project |

Overview to Sign-off report, the pages about a run, are grouped at the top.
The bottom of the sidebar shows the connection (with a spinner while a run is
in progress), the Playwright version and pw-dashboard's version (a link to
About), with **Restart** and **Stop server**.
Every page works in light and dark.

### Running tests

- **Start all** runs every test. **Run failed** re-runs the failed tests of the
  run you are viewing. **Run selected** runs the tests ticked in Live Execution.
- **Run…** opens the **Run tests** dialog:

  | Section         | Choices                                                                                                                 |
  | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
  | **Tests**       | Projects, tags and files (searchable, with counts and **Clear**), a title filter (regular expression)                   |
  | **Options**     | The Playwright options chosen in [Run configs](#run-settings) (by default workers, retries, slow motion, browser window) and **Dry run** |
  | **Environment** | The run's **Environment** (dev, test, uat), a [`.env` file](#environment-variables) for the run and its variables       |
  | **Test data**   | [Key / value rows](#test-data) the tests read from `TEST_DATA`: add, edit, delete, tick or untick                       |
  | **Command**     | The same run as a terminal command (`npx playwright test …`) with **Copy**                                              |

  An empty option uses the run config's default, or else the config; the field
  shows which (e.g. `2 (run config)`, `on-first-retry (config)`). The footer
  shows how many tests match. The Environment, Test data and Command sections
  fold away and show a one-line summary. The run config chooses which parts the
  dialog shows; a hidden part keeps its default.

- **Every run started from the dashboard asks first** (Start all, Run
  failed, Run selected or the Run dialog): **Start this run?** shows the run
  as a terminal command, values filled in, with **Copy**, and the run starts
  only on **Start run**. Cancel or Escape starts nothing, and the Run dialog
  stays open with your choices. Secret values are masked on screen; Copy
  includes them. **Change options…** goes to the Run tests dialog with the
  run's choices to change them first. A Run failed or Run selected run keeps
  its tests there (projects and options still apply; files, tags and the
  title filter are greyed) until **Use the filters instead**.

- **The dialog remembers your last run** for each project (in this browser):
  projects, tags, files, options, the `.env` file, the environment and the
  test data. **Reset** clears every choice and forgets the remembered run.
- **Dry run** lists the matching tests without running them (`--list`): no
  browser opens, the run is recorded with every test as Not run, and Live
  Execution says it was a dry run.
- **Environment** sets `ENVIRONMENT` and `TEST_ENV` for the run: dev, test
  or uat, or the project's current value (marked current). Choosing a
  `.env.<name>` file selects `<name>`. The Overview shows the run's
  environment (when the config's metadata names none) and its Base URL. A
  run typed on the Terminal page gets the run config's default environment unless the command
  sets `ENVIRONMENT` or `TEST_ENV` itself. Base URL is set in Run configs, not
  in the Run dialog.
- **Slow motion** and the other options without a CLI flag (browser options,
  action / navigation timeouts, screenshot, video, fully parallel, forbid only,
  ignore snapshots) apply to runs started from the dashboard only: the run's
  temporary wrapper config sets them on the config and every project. The
  Command section lists them under the terminal command.
- One run at a time. Only runs started from the dashboard are seen live:
  `npx playwright test` in a terminal does not report to it.
- **Stop** works like Ctrl+C: Playwright stops scheduling, ends running tests
  as interrupted and runs teardown. If it is still running after the grace
  period (Settings, default 10 s) its process group is killed. Results so far
  are kept; only the run's own processes are signalled.

### Live and recorded runs

When the dashboard opens and no run is in progress, it waits 5 seconds
("Checking for a new test run…") for one to start, then shows the most recent
run as a **Report**. A run in progress is shown under **Live monitoring**.

- Every screen updates as events arrive over one server-sent-events stream;
  after a dropped connection it resumes where it left off.
- A recorded run shows a **Report · not live** banner. Its **×** hides it;
  Settings → Recorded-run banner shows it again. It is always shown while
  another run is in progress, with a link to watch that one live.
- Stored runs can be replayed with their real timing (play, restart, 1× – 20×).

The Live Execution table's **Browser / device** column shows each test's
browser (Chromium, Chrome, Edge, Firefox, WebKit) and the Playwright device
preset its project uses (e.g. Desktop Chrome, Pixel 7), found by its user
agent; without a preset it shows Desktop or Mobile and the viewport.

### Live view

With **Run configs → Browser → Live view: On**, a running test in Chrome,
Edge or Chromium gets a **Watch** button on Live Execution. It opens, under
the test's row, the page the test drives as it happens: clicks, typing and
navigation, headed or headless, at the project's viewport (a Pixel 7 project
shows a phone-sized page). **Hide** closes it, and it closes by itself when
the test ends. Several tests can be watched at once. It is watch-only.

Firefox and WebKit have no such stream, so their tests have no Watch button.
For a look afterwards, use the test's trace or video.

How it works: the run's temporary config gives each Chromium-based browser
`--remote-debugging-port=0` (a random port on 127.0.0.1) and a marker naming
the run and the worker. The dashboard finds the browser by that marker and
streams its page with the DevTools screencast, only while someone watches.
Runs typed in the [Terminal](#terminal) follow the active run config's Live
view setting.

### Browser sessions

On Live Execution, **Browser sessions** lists the Playwright browsers running
on this computer (Chromium, Chrome, Edge, Firefox or WebKit; headless or
headed) with the run that opened them.

- A browser a run left open after it ended (a broken teardown, a killed
  worker) is marked **Left over after the run**, and a banner says so on
  every page.
- Browsers not started by the dashboard (playwright-cli, Playwright MCP, a
  terminal run) are marked **Not started by this dashboard**.
- **Close** (click twice to confirm) ends a browser and its helper processes.
  Any browser can be closed except the ones the run in progress uses.

### Environment variables

The **Environment** page edits the project's `.env` file, or another
`.env.<name>` next to it: Key, Value (masked), Reveal, Edit and Delete, with
**Add new environment variable** above. The project loads the file itself
(`process.loadEnvFile` or dotenv), so runs from the dashboard and from a
terminal both see the changes.

- **Folder:** the `.env` files are read from the project folder unless
  **Change** picks another one: type a path (relative to the project
  folder, or full) or choose one of the folders found with `.env` files. It
  must be inside the project's repository (or the project folder when it is
  not in one), e.g. a monorepo's root. The choice is kept per project. The
  Run dialog then offers that folder's files; the project itself loads a
  file there only if its config reads that folder.
- **New** creates an empty `.env.<name>` in the folder (mode 600), and
  **Delete** removes the chosen one after a confirmation, with its Run
  dialog choices.

- Comments, blank lines, order and `export` prefixes are kept; values are
  quoted so Node's loader reads them back exactly. A new file is readable by
  you only (mode 600).
- Values are fetched only for Reveal / Edit and never logged.
- A warning shows when the file is tracked by git or not in `.gitignore`.
- Names pw-dashboard or Node depend on (`PW_DASHBOARD_*`, `PATH`,
  `NODE_OPTIONS`, …) are read-only and cannot be added.

In the Run tests dialog, **.env file** chooses which variables a run gets:

| Choice                                       | The run gets                                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **None**                                     | No variables from `.env` files; the project loads its own as usual                                       |
| **Variables picked on the Environment tab** | The variables whose **Run dialog** column is Enabled (`.env` ones start enabled, `.env.*` ones disabled) |
| **`.env.<name>`**                            | That file's variables, and `ENVIRONMENT` / `TEST_ENV` set to `<name>`                                    |

Each listed variable has a checkbox: ticked gets the file's value, unticked is
left empty for that run. The
server reads the values; the page and the run's record keep only the names.
Setting `TEST_ENV` matters for configs that load `.env.${TEST_ENV}` themselves
with `override: true`: they then read the same file.

### Test data

The Run tests dialog's **Test data** section holds key / value pairs for the
tests: **Add test data**, then **Edit** (pencil), **Delete** (bin) and a
checkbox per row, with **All** / **None**. Enter saves a row, Esc cancels the
edit. The ticked rows reach the run as one JSON object in the `TEST_DATA`
environment variable; unticked rows stay in the list but are left out:

```ts
const data: Record<string, string> = JSON.parse(process.env.TEST_DATA ?? '{}');
await page.getByLabel('Username').fill(data.username ?? 'default-user');
```

Keys use letters, digits, `_ $ . -` (at most 64), values are text up to 2000
characters, at most 50 rows. Test data is not treated as secret: the run's
record keeps the rows, the dialog remembers them (ticked or not) for the next
run and the **Command** section shows them. Put passwords in
[environment variables](#environment-variables) instead. `TEST_DATA` cannot
be set as an environment variable in the dialog.

### Run settings

Run configs are the **Run configs** tab of Explorer Project. Next to it,
**Playwright config** shows the config's projects: one row per project
with only the settings that differ between them (the most common value
greyed, so the others stand out), then the settings they all share, once.
**Run details** shows what a run used (Playwright and Node.js versions, workers,
reporters, global setup, …) and the config's metadata; both have a run
dropdown to pick the run.

The **Run configs** tab keeps **run configs**: named sets of defaults such
as `default`, `smoke`, `sanity`, `regression` and `parallel`. Each is a file,
`<name>.json`, in the project's `run-configs` folder in the data folder. The
first time, the page creates `default` (from the earlier settings, if any)
and those four starters; change or delete them as you like.

- The row of configs at the top picks the one to edit. **New config** adds an
  empty one, **Save as copy** saves the page under a new name, **Rename** and
  **Delete** change the file. A config with unsaved changes must be saved or
  discarded before you switch.
- **Use for runs** makes a config **active**: Start all, Run failed and Run
  selected use its option defaults, and the Run tests dialog opens with it.
  The dialog's **Run config** list switches to another config for one run;
  the run records which one it used.

For the config being edited, the page lists the Playwright options a run can
change, in groups (Execution, Browser, Timeouts, Artifacts, Snapshots). Each
row shows:

- **Playwright config**: the project's value (the first project's, for
  per-project options), or *Playwright default* when the config sets none;
- **Default for dashboard runs**: empty uses the config; a value applies to
  every run from the dashboard (Start all, Run failed, Run selected and the
  Run tests dialog);
- **Run dialog**: **Shown** puts the option in the Run tests dialog, filled
  with that default, to change it for one run.

**Run dialog sections** sets what the rest of the dialog starts with, and
shows or hides each part: projects, tags, files, title filter, dry run,
environment, test data and the command. A hidden section uses its default.
These defaults apply to the Run tests dialog only; Start all still runs every
test.

The Run tests dialog opens filled with these defaults, options included. It
opens with your last run's choices instead when that run is newer than the
last save here; **Reset** in the dialog goes back to the defaults. **Save**
keeps the settings for the project (in the data folder); **Reset to config**
clears every default and shows the usual dialog. A stored run keeps the
options it used, defaults included.

### Phone OTP

Tests can read a one-time code from the SMS inbox of an **Android phone**
plugged into the machine that runs them, with USB debugging on. It needs
`adb` (Android platform-tools; on macOS `brew install --cask
android-platform-tools`) and pw-dashboard installed in the test project
(`npm install --save-dev pw-dashboard`). Without adb nothing else breaks:
the page shows how to install it, and `receiveOtp` fails the test with the
same explanation.

```ts
import { receiveOtp } from 'pw-dashboard/otp';

// Notes the newest SMS, clicks, then waits for a newer one and returns its code.
const otp = await receiveOtp(() => page.getByRole('button', { name: 'Send code' }).click());
await page.getByLabel('OTP').fill(otp);
```

The **Phone OTP** page (in the sidebar, after Explorer Project) shows whether
adb and the phone are ready and lets
adb read the SMS inbox, and keeps the settings every dashboard run gets
(as JSON in `PW_DASHBOARD_OTP`; the Command section includes it):

| Setting | Default |
|---|---|
| Phone | the only connected phone (an adb serial when several are plugged in) |
| Sender contains | any sender; one or more, comma-separated, any case |
| Message contains | any message |
| Code pattern | `\b(\d{4,8})\b`: the first 4–8 digit number (the first group is the code) |
| Timeout | 60 s |
| Check every | 1500 ms |
| adb path | found on `PATH`, `ANDROID_HOME`, `ANDROID_SDK_ROOT`, the usual SDK folders or Homebrew's folders; a path set here must be an executable file |

Options passed to `receiveOtp(send, options)` win over them; for more
control use `smsMark()` and `waitForOtp(mark, options)`. **Wait for the next
OTP** on the page tries the settings without a test.

- One phone serves one test at a time: tests on other workers wait for it.
- Message text is never logged; the code is filled like any value, so it
  shows in traces and reports.
- The sidebar shows **Active** next to Phone OTP while a phone is connected
  and its SMS inbox is readable, **Check** when a phone needs attention and
  **Off** when none is connected. It checks every 15 s, once the page has
  been opened in that browser.
- iPhones cannot be read over USB.

### Explorer Project

Explorer Project has four tabs: **Project** (the files, below), **Setup**
(dependencies and browsers, see [Import Project](#import-project)),
**Environment** and **Terminal**. Switching tabs keeps open files and the
shell's screen as they are.

**Explorer Project** shows the project folder as a tree on the left (`.git`
is left out) and opens files in tabs on the right, in Monaco, the editor of
VS Code: syntax colours, find and replace, multiple cursors, the minimap and
TypeScript syntax checks (the project's packages are not loaded, so imports
are not checked). Edit, then **Save** or Cmd/Ctrl+S. A dot marks unsaved
files; closing one asks first, and so does closing the browser tab. Open
files and unsaved edits stay while you visit other pages.

If a file changed on disk after you opened it (another editor, a git
checkout), Save says so and offers **Load the disk's version** or
**Overwrite with mine**. Files that are not text, or larger than 2 MB, are
not opened. Drag the line between the panels to resize the tree.

Only files inside the project folder can be read or saved: paths, and
symbolic links, that lead outside it are refused. Opening a `.env` file
shows its values.

### Terminal

The **Terminal** tab of Explorer Project is a zsh shell in the project folder, for example to
run `claude` (Claude Code) next to the dashboard. It runs in a **macOS
sandbox** (`sandbox-exec`): files under `/Users` and `/Volumes` are refused
except

- the project and the pw-dashboard app folder (read and write). A project
  inside a repository or monorepo gets the whole repository (the nearest
  folder above it with `.git` or a workspace file such as
  `pnpm-workspace.yaml`), since its packages are in the root
  `node_modules`;
- the folders the shell and Claude Code need: `~/.claude`, `~/.claude.json`,
  `~/.local`, `~/.npm`, `~/.cache`, `~/.config`, package manager stores and
  `~/Library/Caches` (read and write), and node version managers,
  `~/.gitconfig`, `~/Library/Keychains` (sign-in) and the dashboard's data
  folder (read only).

Looking a path up (`stat`) works everywhere, so `cd` and tools that walk up
the folders keep working; listing or reading another folder does not. The
shell starts with `zsh -f` (your `~/.zshrc` is outside the sandbox) and the
dashboard's `PATH`. It keeps running while you use other pages; **New shell**
starts a fresh one. Only the dashboard page can connect to it: the
WebSocket checks the host, the origin and a per-server token.

**Runs from the terminal show live.** In this terminal, `npx playwright test`
(also `pnpm exec playwright test`, `pnpm playwright test` and `yarn playwright
test`) inside the project goes through the dashboard: it shows on Live
Execution and in the history like a run started with **Run**, with the same
arguments, and its output stays in the terminal. **Stop** in the dashboard
and Ctrl+C both stop it. It runs as usual, not shown in the dashboard, when
a dashboard run is already going, outside the project, or with `--ui`,
`--debug`, `--config` or `--reporter` (the line before the output says why).
Run config defaults do not apply to it; the Phone OTP settings do. The
sandbox lets the shell write the project's own folder in the dashboard's
data folder, where the run keeps its results.

Restarting or stopping the dashboard server ends the shell. While a command
runs in it, **Restart** and **Stop server** name the command and ask first
(**Restart anyway** / **Stop anyway**); at the prompt they go ahead as usual.

The terminal needs macOS and the optional package `node-pty`, which npm
installs with pw-dashboard when it can; without it the page says how to add
it (`npm install node-pty`).

### Go-live sign-off

**Sign-off** (top right) on a finished run shows whether it meets the go-live
criteria and lets the QA tester decide **GO**, **GO WITH CONDITIONS** or
**NO-GO**, then **Download PDF** or **Print**.

The **Sign-off report** page has two tabs. **Sign off a run**, which opens
first, lists every run with its result and sign-off (decision, tester, date),
with Sign off… / Update…, PDF and Print per run. **Sign-off settings** sets the
tester, approver, product, release and other details, extra fields, the
criteria and the report sections per project. The PDF is made
with the project's own Playwright Chromium; when that is not installed, use
Print → Save as PDF.

### Import Project

**Import Project** chooses the project. Checking it and installing its
dependencies and browsers is on the **Setup** tab of Explorer Project (the
banner shown when the tests cannot be listed opens it too).

Every step shows the exact command and the folder it runs in, with **Copy**;
run it from the dashboard (live output, **Cancel**) or paste it into a
terminal.

- **Change the project:** type a path, pick a recent project, or browse
  folders in your home folder (folders with a Playwright config are marked).
  With several configs in a folder, choose one. Switching waits until no run
  is in progress; each project keeps its own runs.
- **Check the project:** config, `package.json` and lockfile, the installed
  `@playwright/test`, and which browsers the config uses and whether they are
  installed.
- **1. Install dependencies** runs the project's package manager from its
  lockfile (`npm ci`, `pnpm install --frozen-lockfile`, …), or adds
  `@playwright/test` when `package.json` does not list it; optionally without
  install scripts. In a monorepo it installs from the repository's root
  lockfile; it never installs outside the project's git repository or in your
  home folder.
- **2. Install browsers:** Chromium, Firefox, WebKit (the ones the config uses
  are marked), optionally `--force`, and on Linux `--with-deps`.
- **New project** creates one with Playwright's own `create-playwright`:
  folder, TypeScript or JavaScript, browsers, example tests, GitHub Actions
  workflow, whether to download the browsers now; then **Open project**.
- A folder without `@playwright/test` offers **Set up this folder**; when the
  tests cannot be listed, the Overview offers **Set up project**.

### Projects from GitHub

On the Import Project page (and the first-start screen), **GitHub repository**
clones a project instead of picking a folder:

1. Public repositories need no login. For private ones, **Use GitHub CLI
   login** (when `gh` is logged in) or **Paste a token**: a fine-grained
   personal access token with the repositories you need and Contents:
   Read-only. A pasted token is saved in the macOS Keychain (Linux: the Secret
   Service via `secret-tool`), else kept until the server restarts. It is
   never shown again, written to a file, or put on a command line.
2. Paste the repository URL (`https://github.com/owner/repo`, a
   `/tree/<branch>` link, `git@github.com:owner/repo.git` or `owner/repo`) and
   **Check**: pick the branch and the folder (default
   `~/pw-dashboard-projects/<owner>-<repo>`; a new or empty folder inside your
   home folder), then **Clone** (shallow).
3. The dashboard finds the `playwright.config.*` files (4 folders deep); with
   several, choose one. **Install dependencies** runs the project's package
   manager from its lockfile (install scripts off unless you untick it), then
   `playwright install` for the browsers the config uses. Nothing is installed
   until you click.
4. **Open project.** Cloned repositories are listed under "Cloned from
   GitHub" and marked in Recent projects.

Errors (bad URL, no access, rejected token, rate limit, network, clone or
install failures) say what to do and offer **Retry**.

### The server

- **Restart** (bottom of the sidebar) starts the server again on the same port
  with the current project and any newer build, and reloads the page.
- **Stop server** asks first, then stops the dashboard and shows the command
  to start it again.
- A run in progress keeps going either way, and the next server re-attaches
  to it. A run that ended while no server watched, or crashed, is settled
  with its results so far.

## Starting it with your tests

To have the dashboard running (and open) whenever you run tests locally, start
it from your Playwright config. `pw-dashboard start` returns as soon as the
dashboard answers, so keep the `webServer` command alive with
`tail -f /dev/null`; the dashboard keeps running after the tests end.

```ts
// playwright.config.ts
import { defineConfig } from "@playwright/test";

const isCI = !!process.env.CI;

export default defineConfig({
  // Starts the dashboard for this project, or reuses the one already running.
  webServer: isCI
    ? undefined
    : {
        command: `npx pw-dashboard start --project "${__dirname}" --no-open && tail -f /dev/null`,
        url: "http://127.0.0.1:4500/api/server",
        reuseExistingServer: true,
      },
  // ...
});
```

To open the dashboard in the browser on every run (also when it was already
running), use a `globalSetup` that opens `http://127.0.0.1:4500` and skips runs
the dashboard started itself (they have `PW_DASHBOARD_RUN_ID` set).

## How it works

**The reporter is added without editing your config.** For each run the
server writes `.pw-dashboard.config.ts` next to your config. It imports your
config, keeps your reporters, sends the HTML report and `outputDir` to the
run's folder, applies the run's slow motion if one was chosen, and appends the
pw-dashboard reporter. It is listed in `.git/info/exclude` and removed when
the run ends.

**Where data is stored.** Runs are in
`~/.pw-dashboard/projects/<project>-<hash>/runs/<run id>/` (events, runner
output, screenshots, videos, traces, HTML report), or under
`PW_DASHBOARD_DATA_DIR`. Dashboard settings (theme, replay, banner) and the
Run dialog's remembered choices are kept in your browser.

**The reporter on its own** writes every run as an NDJSON events file. You can
try it on any Playwright project:

```bash
npx playwright test --reporter=list,./node_modules/pw-dashboard/dist/reporter.cjs
```

Events go to `.pw-dashboard/runs/<run id>.ndjson` in the current folder, or to
the file in `PW_DASHBOARD_EVENTS_FILE`. `PW_DASHBOARD_STEPS` chooses which
steps are recorded: `user` (default: `test.step`, `expect`, `pw:api`), `all`
or `none`. (The `--reporter` flag replaces the reporters in your config; the
dashboard adds its reporter to them instead.)

## Security

- The server listens on 127.0.0.1 only and rejects other Host headers and
  cross-origin requests.
- Run options are checked against the discovered projects, files, tags and
  tests, and passed to Playwright as arguments without a shell.
- Configuration is reported through an allowlist; secrets in the config never
  reach the dashboard.
- `.env` values reach the page only when you ask (Reveal, Edit, Copy). The
  Run dialog's command masks them, and runs store variable names, never
  values.
- Only the browser kind, process id, start time and headless flag of browser
  sessions leave the server, never their command lines.
- [Explorer Project](#explorer-project) reads and saves files inside the
  project folder only (paths and links leading outside are refused, `.git`
  is never opened); saving is a POST, so it gets the same host, origin and
  content-type checks as every other change.
- [Live view](#live-view) is off unless turned on in a run config. While a
  run with it lasts, each Chromium-based browser listens on a random port of
  127.0.0.1, which other programs on the computer could reach. The
  dashboard's live view WebSocket checks host, origin and a per-server
  token, and only watches: it sends the page no input.

## Development

```bash
git clone https://github.com/faizulcse/pw-dashboard.git
cd pw-dashboard
npm install
npm run typecheck
npm run build                 # dist/reporter.cjs, dist/server.cjs, dist/web/
npm run serve                 # server on 4500 for sample-suite
npm run dev                   # UI with hot reload on 4510, /api forwarded to 4500
node scripts/pw-dashboard.mjs start --project sample-suite   # the command, from the checkout
# check an events file
npm run check:events -- ~/.pw-dashboard/projects/<project>/runs/<run id>/events.ndjson --forbid FAKE-PASSWORD
```

- `dist/` is not committed: it is built before publishing (`prepublishOnly`).
  Try the package as users get it with `npm pack`, then
  `npm install /path/to/pw-dashboard-<version>.tgz` in a Playwright project.
- To use a local checkout from another project without publishing, build it
  and start it with `node /path/to/pw-dashboard/scripts/pw-dashboard.mjs start --project .`.
- `sample-suite/` builds every page with `page.setContent`, so it needs no app
  or network. Its config holds fake credentials on purpose; they must never
  appear in events (`--forbid` checks that). To watch it slowly, choose slow
  motion and Headed in Run tests (or start the server with `SLOW_MO=400`,
  which its config reads).

## License

MIT
