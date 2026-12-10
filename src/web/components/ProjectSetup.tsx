import {
  Check,
  CircleCheck,
  CircleDashed,
  CircleX,
  Copy,
  LoaderCircle,
  MonitorDown,
  Package,
  Play,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { SetupCommand, SetupJob, SetupStatus } from '../../shared/api';
import { cancelSetupJob, getSetupCommand, getSetupJob, getSetupStatus, runSetup } from '../lib/api';
import { cn } from '../lib/format';
import { Button, Input } from './ui';

const BROWSER_LABEL: Record<string, string> = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };

/* ---------- shared pieces ---------- */

/** Polls a running job until it ends. */
function useSetupJob(onEnd: (job: SetupJob) => void) {
  const [job, setJob] = useState<SetupJob>();
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    if (!job || job.state !== 'running') return;
    const t = setTimeout(async () => {
      try {
        const next = await getSetupJob(job.id);
        setJob(next);
        if (next.state !== 'running') end.current(next);
      } catch (e) {
        setJob({ ...job, state: 'failed', error: (e as Error).message });
      }
    }, 700);
    return () => clearTimeout(t);
  }, [job]);
  return [job, setJob] as const;
}

/** The command for the current options, with Copy. */
function CommandBox({ body, enabled = true }: { body: Record<string, unknown>; enabled?: boolean }) {
  const key = JSON.stringify(body);
  const [cmd, setCmd] = useState<SetupCommand>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const t = setTimeout(() => {
      getSetupCommand(JSON.parse(key) as Record<string, unknown>)
        .then((c) => {
          if (!alive) return;
          setCmd(c);
          setError(undefined);
        })
        .catch((e: Error) => {
          if (!alive) return;
          setCmd(undefined);
          setError(e.message);
        });
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, enabled]);
  const text = cmd ? `cd ${/^[\w./~@:+-]+$/.test(cmd.cwd) ? cmd.cwd : `'${cmd.cwd.replace(/'/g, `'\\''`)}'`} && ${cmd.command}` : '';
  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <Terminal size={13} className="text-ink-2" />
        <span className="text-xs font-medium text-ink-2">Command</span>
        {cmd && <span className="truncate font-mono text-[11px] text-ink-2">in {cmd.cwd}</span>}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          disabled={!cmd}
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre
        className={cn(
          'overflow-x-auto rounded-md border border-line bg-surface-2 px-3 py-2 font-mono text-xs whitespace-pre-wrap break-all',
          error ? 'text-[color:var(--st-failed)]' : 'text-ink',
        )}
      >
        {error ?? cmd?.command ?? '…'}
      </pre>
    </div>
  );
}

function JobLog({ job, onCancel }: { job: SetupJob; onCancel: () => void }) {
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (pre.current) pre.current.scrollTop = pre.current.scrollHeight;
  }, [job.log]);
  const label = job.kind === 'deps' ? 'Installing dependencies' : job.kind === 'browsers' ? 'Installing browsers' : 'Creating the project';
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm" role="status">
        {job.state === 'running' ? (
          <LoaderCircle size={14} className="animate-spin" />
        ) : job.state === 'done' ? (
          <CircleCheck size={14} style={{ color: 'var(--st-passed)' }} />
        ) : (
          <CircleX size={14} style={{ color: 'var(--st-failed)' }} />
        )}
        <span className="font-medium">
          {label}
          {job.state === 'running' ? '…' : job.state === 'done' ? ': done' : job.state === 'cancelled' ? ': cancelled' : ': failed'}
        </span>
        {job.state === 'running' && (
          <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {job.error && job.state === 'failed' && (
        <p className="text-xs" style={{ color: 'var(--st-failed)' }}>
          {job.error}
        </p>
      )}
      <pre
        ref={pre}
        aria-label="Output"
        className="max-h-56 overflow-auto rounded-md bg-surface-2 px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2"
      >
        {job.log.split('\n').slice(-300).join('\n')}
      </pre>
    </div>
  );
}

function Check2({
  checked,
  onChange,
  children,
  disabled,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <label className={cn('flex items-start gap-2 text-sm', disabled && 'opacity-50')}>
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-[var(--accent)]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {children}
        {hint && <span className="block text-xs text-ink-2">{hint}</span>}
      </span>
    </label>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <section className="rounded-md border border-line p-3">
      <h3 className="mb-2.5 flex items-center gap-2 text-sm font-semibold">
        <span
          className="inline-flex size-5 items-center justify-center rounded-full text-[11px] font-bold text-white"
          style={{ background: done ? 'var(--st-passed)' : 'var(--accent)' }}
        >
          {done ? <Check size={12} /> : n}
        </span>
        {title}
      </h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/* ---------- setting up an existing project folder ---------- */

/**
 * Status, dependencies and browsers of a project folder.
 * @param dir the folder; undefined: the open project
 * @param onChanged after a step finishes (reload discovery, retry opening…)
 */
export function ProjectSetup({ dir, onChanged }: { dir?: string; onChanged?: (status: SetupStatus) => void }) {
  const [status, setStatus] = useState<SetupStatus>();
  const [loadError, setLoadError] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [ignoreScripts, setIgnoreScripts] = useState(false);
  const [browsers, setBrowsers] = useState<string[]>([]);
  const [withDeps, setWithDeps] = useState(false);
  const [force, setForce] = useState(false);
  const [startError, setStartError] = useState<string>();
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const load = useCallback(
    async (after?: boolean) => {
      setChecking(true);
      setLoadError(undefined);
      try {
        const s = await getSetupStatus(dir);
        setStatus(s);
        // Preselect what the config needs and is missing, else what it needs.
        const missing = s.browsers.filter((b) => b.needed && b.installed === false).map((b) => b.name);
        setBrowsers(missing.length ? missing : s.browsers.filter((b) => b.needed).map((b) => b.name));
        if (after) changed.current?.(s);
      } catch (e) {
        setLoadError((e as Error).message);
      } finally {
        setChecking(false);
      }
    },
    [dir],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const [job, setJob] = useSetupJob(() => void load(true));

  const start = async (body: Record<string, unknown>) => {
    setStartError(undefined);
    try {
      setJob(await runSetup(body));
    } catch (e) {
      setStartError((e as Error).message);
    }
  };

  if (loadError) {
    return (
      <div role="alert" className="flex items-center gap-2 text-sm" style={{ color: 'var(--st-failed)' }}>
        <CircleX size={15} /> <span className="flex-1">Cannot check the project: {loadError}</span>
        <Button size="sm" onClick={() => void load()}>
          Retry
        </Button>
      </div>
    );
  }
  if (!status) return <p className="text-sm text-ink-2">Checking the project…</p>;

  const running = job?.state === 'running';
  const depsOk = !!status.playwright;
  const neededMissing = status.browsers.filter((b) => b.needed && b.installed === false);
  const browsersOk = depsOk && neededMissing.length === 0;
  const depsBody = { step: 'deps', dir: status.dir, ignoreScripts };
  const browsersBody = { step: 'browsers', dir: status.dir, browsers, withDeps, force };

  return (
    <div className="space-y-3">
      {/* Status */}
      <div className="rounded-md bg-surface-2 px-3 py-2.5 text-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="font-mono text-xs break-all">{status.dir}</span>
          <button
            className="ml-auto inline-flex items-center gap-1 text-xs text-ink-2 hover:text-ink"
            onClick={() => void load()}
            disabled={checking || running}
          >
            <RefreshCw size={12} className={checking ? 'animate-spin' : ''} /> Check again
          </button>
        </div>
        <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
          <StatusItem ok={!!status.config} label={status.config ? `Config: ${status.config}` : 'No playwright.config.* in this folder'} />
          <StatusItem
            ok={!!status.packageDir}
            label={
              status.packageDir
                ? `${status.packageManager}${status.lockfile ? ' with lockfile' : ''}${status.packageDir !== status.dir ? ` (in ${status.packageDir})` : ''}`
                : 'No package.json'
            }
          />
          <StatusItem ok={depsOk} label={depsOk ? `@playwright/test ${status.playwright!.version}` : '@playwright/test is not installed'} />
          <StatusItem
            ok={browsersOk}
            pending={!depsOk}
            label={
              !depsOk
                ? 'Browsers: install the dependencies first'
                : browsersOk
                  ? 'Browsers the config uses are installed'
                  : `Missing: ${neededMissing.map((b) => BROWSER_LABEL[b.name]).join(', ')}`
            }
          />
        </ul>
      </div>

      {startError && (
        <p role="alert" className="text-sm" style={{ color: 'var(--st-failed)' }}>
          {startError}
        </p>
      )}

      <Step n={1} title="Install dependencies" done={depsOk}>
        <p className="text-xs text-ink-2">
          {!status.packageDir
            ? 'This folder has no package.json, so there is nothing to install. Use New project to create a Playwright project.'
            : status.listsPlaywright
              ? `Installs the packages in package.json${status.lockfile ? ' exactly as the lockfile lists them' : ''}, including @playwright/test.`
              : 'package.json does not list @playwright/test: this adds it as a dev dependency.'}
        </p>
        {status.packageDir && (
          <>
            <Check2
              checked={ignoreScripts}
              onChange={setIgnoreScripts}
              hint="For a project you do not trust yet. Some packages need their scripts to work."
            >
              Skip the packages' install scripts (--ignore-scripts)
            </Check2>
            <CommandBox body={depsBody} />
            <Button variant={depsOk ? 'ghost' : 'default'} disabled={running} onClick={() => void start(depsBody)}>
              <Package size={14} /> {depsOk ? 'Install again' : 'Install dependencies'}
            </Button>
          </>
        )}
      </Step>

      <Step n={2} title="Install browsers" done={browsersOk}>
        {!depsOk ? (
          <p className="text-xs text-ink-2">
            Available once @playwright/test is installed (step 1): it decides which browser versions to download.
          </p>
        ) : (
          <>
            <p className="text-xs text-ink-2">
              Downloads the browser builds this Playwright version uses (shared by all projects on this computer).{' '}
              {status.neededFrom === 'config'
                ? 'Marked: the browsers your config’s projects use.'
                : 'The config could not be read, so Chromium is suggested.'}
            </p>
            <fieldset className="flex flex-wrap gap-2" aria-label="Browsers">
              {status.browsers.map((b) => {
                const on = browsers.includes(b.name);
                return (
                  <label
                    key={b.name}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm',
                      on ? 'border-[color:var(--accent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]' : 'border-line',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--accent)]"
                      checked={on}
                      onChange={(e) => setBrowsers((all) => (e.target.checked ? [...all, b.name] : all.filter((x) => x !== b.name)))}
                    />
                    {BROWSER_LABEL[b.name]}
                    {b.needed && <span className="text-[10px] font-semibold text-accent-ink uppercase">used</span>}
                    <span className={cn('text-[11px]', b.installed ? 'text-[color:var(--st-passed)]' : 'text-ink-2')}>
                      {b.installed ? 'installed' : 'not installed'}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <div className="space-y-2">
              <Check2
                checked={withDeps}
                onChange={setWithDeps}
                disabled={status.platform !== 'linux'}
                hint={
                  status.platform === 'linux'
                    ? 'Installs the system libraries the browsers need (apt). Needs sudo without a password prompt; else copy the command and run it in a terminal.'
                    : 'Linux only: macOS needs no extra system libraries.'
                }
              >
                Also install system dependencies (--with-deps)
              </Check2>
              <Check2
                checked={force}
                onChange={setForce}
                hint="Downloads again even when already installed (a broken or partial download)."
              >
                Reinstall (--force)
              </Check2>
            </div>
            <CommandBox body={browsersBody} enabled={browsers.length > 0} />
            <Button
              variant={browsersOk ? 'ghost' : 'default'}
              disabled={running || browsers.length === 0}
              onClick={() => void start(browsersBody)}
            >
              <MonitorDown size={14} /> Install {browsers.length ? browsers.map((b) => BROWSER_LABEL[b]).join(', ') : 'browsers'}
            </Button>
          </>
        )}
      </Step>

      {job && (job.kind === 'deps' || job.kind === 'browsers') && (
        <JobLog job={job} onCancel={() => void cancelSetupJob(job.id).catch(() => undefined)} />
      )}
    </div>
  );
}

function StatusItem({ ok, pending, label }: { ok: boolean; pending?: boolean; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      {pending ? (
        <CircleDashed size={13} className="shrink-0 text-ink-2" />
      ) : ok ? (
        <CircleCheck size={13} className="shrink-0" style={{ color: 'var(--st-passed)' }} />
      ) : (
        <CircleX size={13} className="shrink-0" style={{ color: 'var(--st-failed)' }} />
      )}
      <span className={pending ? 'text-ink-2' : ''}>{label}</span>
    </li>
  );
}

/* ---------- creating a new project ---------- */

/** Creates a Playwright project with create-playwright, then offers to open it. */
export function NewProject({ onOpen, blocked }: { onOpen: (dir: string) => Promise<void> | void; blocked?: string }) {
  const [dir, setDir] = useState('~/playwright-tests');
  const [lang, setLang] = useState<'ts' | 'js'>('ts');
  const [browsers, setBrowsers] = useState<string[]>(['chromium']);
  const [examples, setExamples] = useState(true);
  const [gha, setGha] = useState(false);
  const [installBrowsers, setInstallBrowsers] = useState(true);
  const [withDeps, setWithDeps] = useState(false);
  const [startError, setStartError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [job, setJob] = useSetupJob(() => undefined);
  const linux = navigator.platform.toLowerCase().includes('linux');

  const body = { step: 'create', dir: dir.trim(), lang, browsers, examples, gha, installBrowsers, withDeps };
  const running = job?.state === 'running';

  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-2">
        Creates a Playwright project with Playwright&apos;s own setup (create-playwright): package.json, playwright.config, example tests
        and @playwright/test, then the browsers. Packages come from the npm registry.
      </p>
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium text-ink-2">
          Folder (new, or an existing one without a Playwright config; inside your home folder)
        </span>
        <Input
          value={dir}
          onChange={(e) => setDir(e.target.value)}
          spellCheck={false}
          className="w-full font-mono"
          aria-label="Project folder"
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink-2">Language</span>
          <div className="flex gap-3 text-sm">
            {(['ts', 'js'] as const).map((l) => (
              <label key={l} className="flex items-center gap-1.5">
                <input type="radio" name="pwd-lang" checked={lang === l} onChange={() => setLang(l)} className="accent-[var(--accent)]" />
                {l === 'ts' ? 'TypeScript' : 'JavaScript'}
              </label>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1.5 block text-xs font-medium text-ink-2">Test folder</span>
          <p className="text-sm">
            <code className="font-mono">tests/</code> <span className="text-xs text-ink-2">(or e2e/ when tests/ already exists)</span>
          </p>
        </div>
      </div>
      <div>
        <span className="mb-1.5 block text-xs font-medium text-ink-2">Browsers in the config</span>
        <div className="flex flex-wrap gap-3 text-sm">
          {['chromium', 'firefox', 'webkit'].map((b) => (
            <label key={b} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                className="size-4 accent-[var(--accent)]"
                checked={browsers.includes(b)}
                onChange={(e) => setBrowsers((all) => (e.target.checked ? [...all, b] : all.filter((x) => x !== b)))}
                aria-label={BROWSER_LABEL[b]}
              />
              {BROWSER_LABEL[b]}
            </label>
          ))}
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Check2 checked={examples} onChange={setExamples}>
          Example tests
        </Check2>
        <Check2 checked={gha} onChange={setGha}>
          GitHub Actions workflow
        </Check2>
        <Check2 checked={installBrowsers} onChange={setInstallBrowsers}>
          Download the browsers now
        </Check2>
        <Check2 checked={withDeps} onChange={setWithDeps} disabled={!linux} hint={linux ? undefined : 'Linux only'}>
          System dependencies (--install-deps)
        </Check2>
      </div>
      <CommandBox body={body} enabled={!!dir.trim() && browsers.length > 0} />
      {(startError || blocked) && (
        <p role="alert" className="text-sm" style={{ color: startError ? 'var(--st-failed)' : undefined }}>
          {startError ?? blocked}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          variant="default"
          disabled={running || !dir.trim() || browsers.length === 0}
          onClick={async () => {
            setStartError(undefined);
            try {
              setJob(await runSetup(body));
            } catch (e) {
              setStartError((e as Error).message);
            }
          }}
        >
          <Play size={14} /> Create project
        </Button>
        {job?.state === 'done' && (
          <Button
            variant="default"
            disabled={opening || !!blocked}
            onClick={async () => {
              setOpening(true);
              setStartError(undefined);
              try {
                await onOpen(job.dir);
              } catch (e) {
                setStartError((e as Error).message);
              } finally {
                setOpening(false);
              }
            }}
          >
            {opening ? <LoaderCircle size={14} className="animate-spin" /> : <CircleCheck size={14} />} Open project
          </Button>
        )}
      </div>
      {job && <JobLog job={job} onCancel={() => void cancelSetupJob(job.id).catch(() => undefined)} />}
    </div>
  );
}
