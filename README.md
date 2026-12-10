# pw-dashboard

A local dashboard for an existing Playwright project: start, watch live and
stop test runs, see the configuration in use, the top failure reasons, failed
tests with their screenshots, videos and traces, the history of runs, the
project's environment variables and a go-live sign-off report (PDF). It adds
its reporter without editing your config, and runs on your computer only
(`127.0.0.1:4500`).

## Requirements

- Node.js 20.12 or newer
- macOS or Linux
- A Playwright project with `@playwright/test` installed: the dashboard uses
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

## Start it

```bash
pw-dashboard start  [--project <folder>] [--config <file>] [--port <n>] [--no-open]
pw-dashboard status [--port <n>]
pw-dashboard stop   [--port <n>]
pw-dashboard --help
```

`start` opens the dashboard (http://127.0.0.1:4500) in your default browser
(`--no-open` or `PW_DASHBOARD_NO_OPEN=1` to skip). Which project it opens:
`--project <folder>` if given; else the current folder when it holds a
`playwright.config.*`; else the project you used last. The very first
time, with none of these, the dashboard asks you to choose the project
folder (type it or browse) and remembers it. `--config <file>` picks
another config in the folder, `--port` another port.

When the dashboard opens and no run is in progress, it waits 5 seconds
("Checking for a new test run…") for one to start, then shows the most
recent run as a **Report** (a banner says it is a recorded run, not live).
A run in progress is shown under **Live monitoring**. A project without
runs shows **Run tests…**: choose files, browsers (projects), tags, the
environment, headed / headless, workers and retries; the dashboard
switches to live monitoring when the run starts. Only runs started from
the dashboard are seen live: `npx playwright test` in a terminal does not
report to it. **Browser sessions** (on Live Execution) lists the Playwright browsers
running on this computer: Chromium, Chrome, Edge, Firefox or WebKit,
headless or headed, with the run that opened them. A browser a run left
open after it ended (a broken teardown, a killed worker) is marked "left
over"; a banner says so on every page, and **Close** ends it (and its
helper processes). Browsers not opened by the dashboard's runs
(playwright-cli, MCP, a terminal run) are only listed, never closed.
**Restart** (bottom left of the sidebar) starts the server again on the
same port with the current project and any newer build, and reloads the
page. **Stop server** (next to it) asks first, then stops the dashboard and
shows the command to start it again. A run in progress keeps going either
way and is picked up again.

To work on another project later, change the folder on the
Project setup page: type a path, pick a recent project, or browse folders
in your home folder (folders with a Playwright config are marked). When the
folder has several configs (e.g. `playwright.ci.config.ts`), choose one.
Switching waits until no run is in progress; each project keeps its own
runs. The project needs its own `@playwright/test` installed; the
dashboard uses that version. Runs are stored in
`~/.pw-dashboard/projects/<project>-<hash>/runs/<run id>/` (events, runner
output, screenshots / videos / traces, HTML report), or under
`PW_DASHBOARD_DATA_DIR`.

### Project setup

Every step shows the exact command and the folder it runs in, with
**Copy**; run it from the dashboard (live output, **Cancel**) or paste it
into a terminal.

- **Project setup** (sidebar) checks the open project: config,
  `package.json` and lockfile, the installed `@playwright/test`, and which
  browsers the config's projects use and whether they are installed.
  **1. Install dependencies** runs the project's package manager from its
  lockfile (`npm ci`, `pnpm install --frozen-lockfile`, …), or adds
  `@playwright/test` when `package.json` does not list it; optionally
  without install scripts. In a monorepo it installs from the repository's
  root lockfile; it never installs outside the project's git repository or
  in your home folder. **2. Install browsers**: tick Chromium, Firefox,
  WebKit (the ones the config uses are marked), optionally `--force`, and
  on Linux `--with-deps`.
- A folder that cannot open because `@playwright/test` is not installed
  offers **Set up this folder** right there, and opens once it is.
- **New project** (next to Local folder and GitHub repository) creates a
  project with Playwright's own `create-playwright`: folder, TypeScript or
  JavaScript, browsers, example tests, GitHub Actions workflow, whether to
  download the browsers now; then **Open project**.
- When the tests cannot be listed, the Overview offers **Set up project**.

### Environment variables

The **Environment** page in the sidebar edits the project's `.env` file (or
another `.env.<name>` next to it): a table of Key, Value (masked), Reveal,
Edit and Delete, with **Add new environment variable** above it. The project
loads the file itself (`process.loadEnvFile` or dotenv), so runs from the
dashboard and from a terminal both see the changes; the Run dialog's
variables still override them for one run.

- Comments, blank lines, order and `export` prefixes in the file are kept;
  values are quoted as needed so Node's loader reads them back exactly.
- Values are fetched only for Reveal / Edit and never logged. A new file is
  readable by you only (mode 600).
- The **Run dialog** column (Enabled / Disabled) chooses which variables the
  Run dialog lists under "Variables from .env files", each with a checkbox:
  a ticked one gets the file's value, an unticked one is left empty for that
  run (the project's `.env` loading does not overwrite a variable that is
  already set). `.env` variables start enabled; those in other `.env.*`
  files start disabled, and when enabled and ticked they are passed to the
  run by the server. The choice is kept in the dashboard's data, not in the
  file; a run's record keeps only the names and ticks.
- A warning shows when the file is tracked by git or not in `.gitignore`.
- Names pw-dashboard or Node depend on (`PW_DASHBOARD_*`, `PATH`, `NODE_OPTIONS`,
  …) are shown read-only and cannot be added.

### Projects from GitHub

On the Project setup page (and the first-start screen), **GitHub repository**
next to **Local folder** clones a project instead of picking a folder:

1. Public repositories need no login. For private ones, **Use GitHub CLI
   login** (when `gh` is logged in) or **Paste a token**: a fine-grained
   personal access token with the repositories you need and Contents:
   Read-only. A pasted token is saved in the macOS Keychain (Linux: the
   Secret Service via `secret-tool`), else kept until the server restarts.
   It is never shown again, written to a file, or put on a command line.
2. Paste the repository URL (`https://github.com/owner/repo`, a `/tree/<branch>`
   link, `git@github.com:owner/repo.git` or `owner/repo`) and **Check**:
   pick the branch and the folder (default `~/pw-dashboard-projects/<owner>-<repo>`;
   a new or empty folder inside your home folder), then **Clone** (shallow).
3. The dashboard finds the `playwright.config.*` files (4 folders deep); with
   several, choose one. **Install dependencies** runs the project's own
   package manager from its lockfile (install scripts off unless you untick
   it), then `playwright install` for the browsers the config uses. Nothing
   is installed until you click.
4. **Open project**. Cloned repositories are listed under "Cloned from
   GitHub", and marked in Recent projects.

Errors (bad URL, no access, rejected token, rate limit, network, clone or
install failures) say what to do and offer **Retry**.

## What works now

- **Run:** Start all; Run failed (the failed tests of the run you are
  viewing); Run… (projects, tags, files, title filter, workers, retries,
  headed, environment variables); Run selected (tick tests in Live Execution). One run
  at a time. The Run… dialog shows the same run as a terminal command
  (`npx playwright test …`, built by the server from the same checks) with
  **Copy**; values from `.env.*` files and added variables are masked on
  screen and fetched only when you copy.
- **Environment variables:** Run… lists them as key / value rows. The
  `ENVIRONMENT` row shows the current value, hidden until you reveal it, and
  can be changed for the run (it also sets `TEST_ENV`). **Add variable**
  creates new ones for that run only. Values are not saved; the run's record
  keeps the names. Variables that change how Node or the runner work are
  refused.
- **Go-live sign-off:** **Sign-off** (top right) on a finished run shows
  whether it meets the go-live criteria and lets the QA tester decide GO,
  GO WITH CONDITIONS or NO-GO, then **Download PDF** or **Print**. The
  **Sign-off report** page in the sidebar lists every run with its result
  and sign-off (decision, tester, date), with Sign off… / Update…, PDF and
  Print per run. Set the tester, approver, product, release and other
  details, extra fields, the criteria and the report sections per project
  on that page as well. The PDF is made with the project's own Playwright Chromium; when
  that is not installed, use Print → Save as PDF.
- **Watch live:** every screen updates as events arrive over one
  server-sent-events stream; after a dropped connection it resumes where it
  left off.
- **Stop:** like Ctrl+C. Playwright stops scheduling, ends running tests as
  interrupted and runs teardown; if it is still running after the grace
  period (Settings, default 10 s) its process group is killed. Results so far
  are kept. Only the run's own processes are signalled.
- **Server restarts:** stopping the server leaves a run going; the next start
  re-attaches to it. A run that ended while no server watched, or crashed,
  is settled with its results so far.
- **Every screen:** Overview (KPIs, progress, timeline, status distribution,
  top failure reasons, workers, results by project, slowest tests), Live
  Execution, Test Explorer, Failure Analysis, Execution History (filter
  by environment, project, tag, status and date; trends; compare two runs), Configuration and Settings, in light and dark. Click a
  test for its attempts, error, source snippet, screenshot, video, trace,
  steps and output. Stored runs can be replayed with their real timing.

**How the reporter is added.** For each run the server writes
`.pw-dashboard.config.ts` next to your config. It imports your config, keeps
your reporters, sends the HTML report and `outputDir` to the run's folder and
appends the pw-dashboard reporter. It is listed in `.git/info/exclude` and
removed when the run ends.

**Security.** The server listens on 127.0.0.1 only and rejects other Host
headers and cross-origin requests. Run options are checked against the
discovered projects, files, tags and tests and passed to Playwright as
arguments without a shell. Configuration is reported through an allowlist;
secrets in the config never reach the dashboard.

### The reporter

The reporter writes every run as an NDJSON events file. You can try it on
any Playwright project:

```bash
npx playwright test --reporter=list,./node_modules/pw-dashboard/dist/reporter.cjs
```

Events go to `.pw-dashboard/runs/<run id>.ndjson` in the current folder, or to
the file in `PW_DASHBOARD_EVENTS_FILE`. `PW_DASHBOARD_STEPS` chooses which steps
are recorded: `user` (default: `test.step`, `expect`, `pw:api`), `all` or
`none`. (The `--reporter` flag replaces the reporters in your config; the
dashboard will add its reporter to them instead.)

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

`dist/` is not committed: it is built before publishing (`prepublishOnly`).
Try the package as users get it with `npm pack`, then
`npm install /path/to/pw-dashboard-<version>.tgz` in a Playwright project.

To slow the sample suite down, start the server with `SLOW_MO=400` in its
environment and choose "headed" in Run….

`sample-suite/` builds every page with `page.setContent`, so it needs no app
or network. Its config holds fake credentials on purpose; they must never
appear in events (`--forbid` checks that).

## License

MIT
