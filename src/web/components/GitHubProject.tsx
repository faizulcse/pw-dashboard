import {
  CircleX,
  CloudDownload,
  ExternalLink,
  FolderOpen,
  GitBranch,
  GitFork,
  KeyRound,
  LoaderCircle,
  LogOut,
  Package,
  RotateCw,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClonedRepo, GitHubAuth, RemoteJob, RepoInfo } from '../../shared/api';
import {
  ApiError,
  cancelRemoteJob,
  cloneRepo,
  connectGitHubCli,
  connectGitHubToken,
  disconnectGitHub,
  getGitHubAuth,
  getRemoteJob,
  inspectRepo,
  installRepo,
  listClones,
  openProject,
} from '../lib/api';
import { Badge, Button, Input } from './ui';

const TOKEN_HELP = 'https://github.com/settings/personal-access-tokens/new';
const label = 'mb-1.5 block text-xs font-medium text-ink-2';

/** An error with a Retry button (every GitHub step can be retried). */
function Problem({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start gap-2 rounded-md border px-3 py-2 text-sm"
      style={{
        borderColor: 'var(--st-failed)',
        background: 'color-mix(in srgb, var(--st-failed) 8%, transparent)',
      }}
    >
      <CircleX size={15} className="mt-0.5 shrink-0" style={{ color: 'var(--st-failed)' }} />
      <span className="min-w-0 flex-1 whitespace-pre-wrap">{message}</span>
      {onRetry && (
        <Button type="button" onClick={onRetry}>
          <RotateCw size={13} /> Retry
        </Button>
      )}
    </div>
  );
}

/** Polls a clone/install job until it ends. */
function useJob(onEnd: (job: RemoteJob) => void) {
  const [job, setJob] = useState<RemoteJob>();
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    if (!job || job.state !== 'running') return;
    const t = setTimeout(async () => {
      try {
        const next = await getRemoteJob(job.id);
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

function JobLog({ job, onCancel }: { job: RemoteJob; onCancel: () => void }) {
  const pre = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (pre.current) pre.current.scrollTop = pre.current.scrollHeight;
  }, [job.log]);
  const lines = job.log.split('\n');
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm">
        {job.state === 'running' && <LoaderCircle size={14} className="animate-spin" />}
        <span className="font-medium">
          {job.kind === 'clone' ? 'Cloning' : 'Installing'}
          {job.state === 'running' ? '…' : job.state === 'done' ? ': done' : job.state === 'cancelled' ? ': cancelled' : ': failed'}
        </span>
        {job.state === 'running' && (
          <Button type="button" variant="ghost" className="ml-auto" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <pre
        ref={pre}
        className="max-h-48 overflow-auto rounded-md bg-surface-2 px-3 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2"
      >
        {lines.slice(-200).join('\n')}
      </pre>
    </div>
  );
}

/* ---------- account ---------- */

function Account({ auth, onChange }: { auth: GitHubAuth; onChange: (a: GitHubAuth) => void }) {
  const [pasting, setPasting] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const act = async (fn: () => Promise<GitHubAuth>) => {
    setBusy(true);
    setError(undefined);
    try {
      onChange(await fn());
      setPasting(false);
      setToken('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const where =
    auth.source === 'keychain'
      ? `token saved in the ${auth.keychain}`
      : auth.source === 'gh'
        ? 'GitHub CLI login'
        : 'token kept until the server restarts';

  return (
    <div className="space-y-2 rounded-md border border-line px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <KeyRound size={14} className="text-ink-2" />
        {auth.source ? (
          <>
            <span>
              Connected as <strong className="font-semibold">@{auth.login}</strong>
            </span>
            <span className="text-xs text-ink-2">({where})</span>
            <Button type="button" variant="ghost" className="ml-auto" disabled={busy} onClick={() => void act(disconnectGitHub)}>
              <LogOut size={13} /> Disconnect
            </Button>
          </>
        ) : (
          <>
            <span className="text-ink-2">Not connected. Public repositories work without it; private ones need a login.</span>
            <span className="ml-auto flex gap-2">
              {auth.ghAvailable && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void act(connectGitHubCli)}
                  title="Use the login of the GitHub CLI (gh) on this computer"
                >
                  Use GitHub CLI login
                </Button>
              )}
              <Button type="button" disabled={busy} onClick={() => setPasting((v) => !v)} aria-expanded={pasting}>
                Paste a token…
              </Button>
            </span>
          </>
        )}
      </div>
      {pasting && !auth.source && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => connectGitHubToken(token));
          }}
        >
          <div className="flex gap-2">
            <Input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="github_pat_… or ghp_…"
              autoComplete="off"
              spellCheck={false}
              aria-label="GitHub personal access token"
              className="min-w-0 flex-1 font-mono"
            />
            <Button type="submit" variant="default" disabled={!token.trim() || busy}>
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <KeyRound size={14} />} Connect
            </Button>
          </div>
          <p className="text-xs text-ink-2">
            Create a{' '}
            <a
              href={TOKEN_HELP}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-accent-ink hover:underline"
            >
              fine-grained token <ExternalLink size={11} />
            </a>{' '}
            with access to the repositories you need and <strong>Contents: Read-only</strong>.{' '}
            {auth.keychain ? `It is saved in the ${auth.keychain}` : 'It is kept in memory until the server restarts'} and never shown again
            or sent anywhere but GitHub.
          </p>
        </form>
      )}
      {error && <Problem message={error} />}
    </div>
  );
}

/* ---------- after cloning: config, install, open ---------- */

function CloneSetup({
  clone,
  onChanged,
  onOpened,
  blocked,
}: {
  clone: ClonedRepo;
  onChanged: (c: ClonedRepo) => void;
  onOpened?: () => void;
  blocked?: string;
}) {
  const [configIdx, setConfigIdx] = useState(0);
  const [ignoreScripts, setIgnoreScripts] = useState(true);
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [job, setJob] = useJob((j) => {
    if (j.state === 'done' && j.repo) onChanged(j.repo);
    if (j.state === 'failed') setError(j.error ?? 'The install failed.');
  });
  const config = clone.configs[configIdx];
  const rel = (p: string) => (p === clone.dir ? '.' : p.slice(clone.dir.length + 1));

  const install = async () => {
    setError(undefined);
    try {
      setJob(
        await installRepo({
          dir: clone.dir,
          configDir: config.dir,
          ignoreScripts,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const open = async () => {
    setOpening(true);
    setError(undefined);
    try {
      await openProject({ dir: config.dir, config: config.file });
      onOpened?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOpening(false);
    }
  };

  if (!clone.configs.length) {
    return (
      <Problem
        message={`No playwright.config.* was found in ${clone.owner}/${clone.repo} (searched 4 folders deep). Choose another branch or repository.`}
      />
    );
  }
  const pm = clone.packageManager ?? 'npm';
  const installed = config.installed;
  return (
    <div className="space-y-3 rounded-md border border-line px-3 py-3">
      <div className="text-sm font-medium">Playwright project in this repository</div>
      {clone.configs.length > 1 ? (
        <label className="block">
          <span className={label}>{clone.configs.length} configs found: choose one</span>
          <select
            value={configIdx}
            onChange={(e) => setConfigIdx(Number(e.target.value))}
            className="h-9 w-full rounded-md border border-line bg-surface px-2 font-mono text-sm"
          >
            {clone.configs.map((c, i) => (
              <option key={`${c.dir}/${c.file}`} value={i}>
                {rel(`${c.dir}/${c.file}`)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="font-mono text-sm">{rel(`${config.dir}/${config.file}`)}</p>
      )}

      {!installed && !(job?.state === 'done') && (
        <div className="space-y-2 rounded-md bg-surface-2 px-3 py-2.5 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <ShieldAlert size={15} style={{ color: 'var(--st-flaky)' }} /> Dependencies are not installed yet
          </div>
          <p className="text-ink-2">
            Install runs{' '}
            <code className="font-mono">
              {config.installCommand ?? `${pm} install`}
              {ignoreScripts && !/--immutable/.test(config.installCommand ?? '') ? ' --ignore-scripts' : ''}
            </code>{' '}
            in <code className="font-mono">{rel(config.installDir ?? config.dir)}</code>, then downloads the browsers the config uses with{' '}
            <code className="font-mono">playwright install</code>. Packages come from the npm registry.
          </p>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={ignoreScripts} onChange={(e) => setIgnoreScripts(e.target.checked)} className="mt-0.5" />
            <span>Don't run the repository's install scripts (safer; untick only if the project needs them)</span>
          </label>
          <div className="flex gap-2">
            <Button type="button" variant="default" disabled={job?.state === 'running'} onClick={() => void install()}>
              <Package size={14} /> Install dependencies
            </Button>
          </div>
        </div>
      )}
      {job && <JobLog job={job} onCancel={() => void cancelRemoteJob(job.id)} />}
      {error && <Problem message={error} onRetry={job?.kind === 'install' ? () => void install() : undefined} />}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant={installed || job?.state === 'done' ? 'default' : 'outline'}
          disabled={opening || !!blocked || job?.state === 'running'}
          title={blocked}
          onClick={() => void open()}
        >
          {opening ? <LoaderCircle size={14} className="animate-spin" /> : <FolderOpen size={14} />} Open project
        </Button>
        {!installed && job?.state !== 'done' && (
          <span className="text-xs text-ink-2">Opening without installing works once you install the dependencies yourself.</span>
        )}
      </div>
    </div>
  );
}

/* ---------- the GitHub tab ---------- */

export function GitHubProject({ onOpened, blocked }: { onOpened?: () => void; blocked?: string }) {
  const [auth, setAuth] = useState<GitHubAuth>();
  const [authError, setAuthError] = useState<string>();
  const [url, setUrl] = useState('');
  const [checking, setChecking] = useState(false);
  const [info, setInfo] = useState<RepoInfo>();
  const [branch, setBranch] = useState('');
  const [dest, setDest] = useState('');
  const [error, setError] = useState<{ message: string; retry?: () => void }>();
  const [clone, setClone] = useState<ClonedRepo>();
  const [clones, setClones] = useState<ClonedRepo[]>([]);

  const loadAuth = useCallback(() => {
    setAuthError(undefined);
    getGitHubAuth()
      .then(setAuth)
      .catch((e: Error) =>
        setAuthError(
          // The page is newer than the running server (it loads from disk; the server keeps the code it started with).
          e instanceof ApiError && e.status === 404
            ? 'The running server was started before GitHub support was added. Click Restart (bottom left of the sidebar), then Retry.'
            : `Cannot load the GitHub settings: ${e.message}`,
        ),
      );
  }, []);
  const loadClones = useCallback(() => {
    listClones()
      .then(setClones)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadAuth();
    loadClones();
  }, [loadAuth, loadClones]);

  const [job, setJob] = useJob((j) => {
    if (j.state === 'done' && j.repo) {
      setClone(j.repo);
      loadClones();
    } else if (j.state === 'failed')
      setError({
        message: j.error ?? 'The clone failed.',
        retry: () => void startClone(),
      });
  });

  const check = async () => {
    setChecking(true);
    setError(undefined);
    setInfo(undefined);
    setClone(undefined);
    setJob(undefined);
    try {
      const i = await inspectRepo(url);
      setInfo(i);
      setBranch(i.defaultBranch);
      setDest(i.dest);
    } catch (e) {
      setError({ message: (e as Error).message, retry: () => void check() });
    } finally {
      setChecking(false);
    }
  };

  const startClone = async () => {
    if (!info) return;
    setError(undefined);
    setClone(undefined);
    try {
      setJob(await cloneRepo({ owner: info.owner, repo: info.repo, branch, dest }));
    } catch (e) {
      setError({
        message: (e as Error).message,
        retry: () => void startClone(),
      });
    }
  };

  // A new branch suggests its own folder (unless the user typed one).
  const suggested = info && (branch === info.defaultBranch ? info.dest : `${info.dest}-${branch.replace(/[^\w.-]+/g, '-')}`);
  useEffect(() => {
    if (suggested && info && (dest === info.dest || dest.startsWith(`${info.dest}-`))) setDest(suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggested]);

  if (authError) return <Problem message={authError} onRetry={loadAuth} />;
  if (!auth) return <p className="text-sm text-ink-2">Loading…</p>;

  return (
    <div className="space-y-3">
      <Account auth={auth} onChange={setAuth} />

      <form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <label htmlFor="pwm-repo-url" className={label}>
          GitHub repository
        </label>
        <div className="flex gap-2">
          <Input
            id="pwm-repo-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 font-mono"
          />
          <Button type="submit" variant="default" disabled={!url.trim() || checking}>
            {checking ? <LoaderCircle size={14} className="animate-spin" /> : <GitFork size={14} />} Check
          </Button>
        </div>
      </form>

      {info && !clone && (
        <div className="space-y-3 rounded-md border border-line px-3 py-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <GitFork size={15} className="text-ink-2" />
            <strong className="font-semibold">
              {info.owner}/{info.repo}
            </strong>
            {info.private !== undefined && <Badge>{info.private ? 'Private' : 'Public'}</Badge>}
            {info.description && <span className="w-full text-xs text-ink-2">{info.description}</span>}
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
            <label className="block">
              <span className={label}>
                <GitBranch size={12} className="mr-1 inline" />
                Branch ({info.branches.length})
              </span>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm"
              >
                {info.branches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                    {b === info.defaultBranch ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={label}>Clone into (a new or empty folder inside your home folder)</span>
              <Input value={dest} onChange={(e) => setDest(e.target.value)} spellCheck={false} className="w-full font-mono" />
            </label>
          </div>
          {!job || job.state !== 'running' ? (
            <Button type="button" variant="default" disabled={!dest.trim()} onClick={() => void startClone()}>
              <CloudDownload size={14} /> Clone
            </Button>
          ) : null}
          {job && <JobLog job={job} onCancel={() => void cancelRemoteJob(job.id)} />}
        </div>
      )}

      {error && <Problem message={error.message} onRetry={error.retry} />}

      {clone && (
        <CloneSetup
          clone={clone}
          blocked={blocked}
          onOpened={onOpened}
          onChanged={(c) => {
            setClone(c);
            loadClones();
          }}
        />
      )}

      {clones.length > 0 && (
        <div className="border-t border-line pt-3">
          <div className="mb-1.5 text-xs font-medium text-ink-2">Cloned from GitHub</div>
          <ul className="space-y-1">
            {clones.map((c) => (
              <li key={c.dir} className="flex flex-wrap items-center gap-2 text-sm">
                <GitFork size={13} className="text-ink-2" />
                <span className="font-medium">
                  {c.owner}/{c.repo}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-ink-2">
                  <GitBranch size={11} />
                  {c.branch}
                </span>
                <span className="truncate font-mono text-xs text-ink-3" title={c.dir}>
                  {c.dir}
                </span>
                <span
                  className="text-xs"
                  style={{
                    color: c.installed ? 'var(--st-passed)' : 'var(--st-flaky)',
                  }}
                >
                  {!c.configs.length ? 'no Playwright config' : c.installed ? 'ready' : 'needs install'}
                </span>
                <Button
                  type="button"
                  className="ml-auto"
                  onClick={() => {
                    setInfo(undefined);
                    setJob(undefined);
                    setError(undefined);
                    setClone(c);
                  }}
                >
                  Set up / open
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
