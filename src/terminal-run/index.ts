/**
 * terminal-run: `npx playwright test …` typed in the dashboard's Terminal page.
 * Asks the dashboard to follow the run (it writes its config with the reporter
 * and shows the run on Live Execution), then runs Playwright here with the same
 * arguments, in this folder, with its output in the terminal. When the
 * dashboard cannot follow it, says why and runs Playwright as usual.
 *
 * This process stays until Playwright exits: the dashboard watches its pid,
 * and Stop signals its process group (this and Playwright).
 */
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const dim = (s: string) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);

/** Options the dashboard cannot follow: another config, another reporter, or an interactive mode. */
function unsupported(): string | undefined {
  for (const a of args) {
    const flag = a.split('=')[0];
    if (['--ui', '--ui-host', '--ui-port', '--debug', '--help', '-h'].includes(flag)) return `${flag} runs without the dashboard`;
    if (['-c', '--config'].includes(flag)) return 'a run with another config is not followed by the dashboard';
    if (flag === '--reporter') return '--reporter replaces the dashboard reporter';
  }
  return undefined;
}

function run(cmd: string, argv: string[], env: NodeJS.ProcessEnv): void {
  const child = spawn(cmd, argv, { stdio: 'inherit', env, shell: false });
  // Ctrl+C and the dashboard's Stop reach Playwright too (same process group): let it finish its own way.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => undefined);
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 130 : 1)));
  child.on('error', (e) => {
    console.error(e.message);
    process.exit(1);
  });
}

function plain(reason: string): void {
  console.log(dim(`[pw-dashboard] not shown in the dashboard: ${reason}.`));
  run('npx', ['playwright', 'test', ...args], process.env);
}

/**
 * The run's environment: the run config's defaults (ENVIRONMENT, TEST_ENV) lie under the command's own
 * values, so ENVIRONMENT=qa typed before the command always wins.
 */
function runEnv(server: Record<string, string>, defaults?: { env?: Record<string, string> }): NodeJS.ProcessEnv {
  return { ...defaults?.env, ...process.env, ...server };
}

async function main(): Promise<void> {
  const why = unsupported();
  if (why) return plain(why);
  const url = process.env.PW_DASHBOARD_URL;
  if (!url) return plain('not in the dashboard terminal');
  let res: Response;
  try {
    res = await fetch(`${url}/api/terminal/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: process.env.PW_DASHBOARD_TERMINAL_TOKEN, args, cwd: process.cwd(), pid: process.pid }),
    });
  } catch {
    return plain('the dashboard server does not answer');
  }
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    runId?: string;
    cli?: string;
    wrapper?: string;
    env?: Record<string, string>;
    defaults?: { env?: Record<string, string> };
  };
  if (!res.ok || !body.cli || !body.wrapper) return plain(body.error ?? `the dashboard answered ${res.status}`);
  console.log(dim(`[pw-dashboard] live in the dashboard as ${body.runId}: ${url}/#/live`));
  run(process.execPath, [body.cli, 'test', '-c', body.wrapper, ...args], runEnv(body.env ?? {}, body.defaults));
}

void main();
