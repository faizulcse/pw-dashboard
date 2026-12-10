import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  ENVIRONMENT_NAME,
  ENV_KEY,
  MAX_ENV_VALUE,
  MAX_ENV_VARS,
  reservedEnvKey,
  type EnvironmentInfo,
  type RunRequest,
} from '../../shared/api';
import type { RunState } from '../../shared/run-state';
import { getEnvFile, getEnvFileNames, getEnvRunList, getEnvironment, getRunCommand, reportUrl } from '../lib/api';
import { useControl } from '../lib/control';
import { cn } from '../lib/format';
import type { Settings } from '../lib/hooks';
import { Button, Dialog, Input, Select } from './ui';

const FAILING = new Set(['failed', 'timedOut', 'interrupted']);

export function failingCount(state: RunState | null): number {
  if (!state) return 0;
  return state.order.filter((id) => FAILING.has(state.tests[id].status)).length;
}

/** Start / Run failed / Run… / Stop, plus the stop countdown and report link. */
export function ExecutionButtons({ state, runId }: { state: RunState | null; runId?: string }) {
  const c = useControl();
  const phase = c.status?.phase ?? 'idle';
  const offline = c.connection !== 'open';
  const noDiscovery = !c.discovery || !!c.discoveryError;
  const failed = failingCount(state);
  const canRunFailed = !c.busy && !!runId && failed > 0 && state?.phase !== 'running';
  const why = offline
    ? 'Not connected to the server'
    : noDiscovery
      ? (c.discoveryError ?? 'Discovering tests…')
      : c.busy
        ? 'A run is in progress'
        : undefined;

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="default"
        disabled={c.busy || offline || noDiscovery}
        title={why ?? 'Run every test in the project'}
        onClick={() => void c.start({})}
      >
        <Play size={14} /> Start all
      </Button>
      <Button
        disabled={!canRunFailed || offline || noDiscovery}
        title={canRunFailed ? `Re-run the ${failed} failed tests of this run` : (why ?? 'No failed tests in the run you are viewing')}
        onClick={() => runId && void c.start({ failedFrom: runId })}
      >
        <RotateCcw size={14} /> Run failed{failed ? ` (${failed})` : ''}
      </Button>
      <Button
        disabled={c.busy || offline || noDiscovery}
        title={why ?? 'Choose projects, tags, files and options'}
        onClick={() => c.openRunDialog()}
      >
        <SlidersHorizontal size={14} /> Run…
      </Button>
      <Button
        variant="danger"
        disabled={!c.busy || phase === 'stopping' || offline}
        title={c.busy ? 'Stop the run in progress' : 'No run in progress'}
        onClick={c.requestStop}
      >
        <Square size={14} /> {phase === 'stopping' ? 'Stopping…' : 'Stop'}
      </Button>
    </div>
  );
}

export function StopProgress() {
  const c = useControl();
  const meta = c.status?.current;
  const [now, setNow] = useState(Date.now());
  const stopping = c.status?.phase === 'stopping';
  useEffect(() => {
    if (!stopping) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [stopping]);
  if (!stopping || !meta?.stopRequestedAt) return null;
  const grace = (meta.request.stopGraceSeconds ?? 10) * 1000;
  const left = Math.max(0, meta.stopRequestedAt + grace - now);
  return (
    <p className="rounded-md bg-surface-2 px-3 py-2 text-xs text-ink-2">
      {meta.killedAt
        ? 'The runner did not stop in time and was killed. Results collected so far are kept.'
        : `Stop signal sent. Playwright is finishing the running tests and teardown; it is killed in ${Math.ceil(left / 1000)} s if still running.`}
    </p>
  );
}

export function ReportLink({ runId }: { runId?: string }) {
  const c = useControl();
  if (!runId || !c.viewedMeta?.hasReport || c.viewedMeta.runId !== runId) return null;
  return (
    <a
      href={reportUrl(runId)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-xs font-medium text-accent-ink hover:underline"
    >
      Playwright HTML report <ExternalLink size={12} />
    </a>
  );
}

/* ---------- stop confirmation ---------- */

export function StopDialog({
  open,
  onClose,
  onConfirm,
  graceSeconds,
  running,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  graceSeconds: number;
  running: number;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Stop this run?"
      footer={
        <>
          <Button onClick={onClose}>Keep running</Button>
          <Button
            variant="danger"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            <Square size={14} /> Stop run
          </Button>
        </>
      }
    >
      <p>
        Playwright stops starting new tests and ends the {running ? `${running} running ` : ''}tests as interrupted, then runs teardown. If
        it is still running after {graceSeconds} s, it is killed.
      </p>
      <p className="mt-2">Results collected so far are kept.</p>
    </Dialog>
  );
}

/* ---------- run dialog ---------- */

function Checks({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: string; label: string; hint?: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  label: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-medium text-ink-2">{label}</legend>
      <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              type="button"
              key={o.value}
              aria-pressed={on}
              title={o.hint}
              onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              className={cn(
                'rounded-md border px-2 py-1 text-xs',
                on ? 'border-accent bg-accent/10 text-ink' : 'border-line text-ink-2 hover:text-ink',
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

const ENVIRONMENTS = ['local', 'test', 'staging', 'production'];

/** The .env file choice meaning "the variables picked on the Environment page" (not a file name: those start with a dot). */
const PICKED = '@picked';

export function RunDialog({
  open,
  onClose,
  prefill,
  settings,
}: {
  open: boolean;
  onClose: () => void;
  prefill?: RunRequest;
  settings: Settings;
}) {
  const c = useControl();
  const d = c.discovery;
  const [projects, setProjects] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [files, setFiles] = useState<string[]>([]);
  const [grep, setGrep] = useState('');
  const [workers, setWorkers] = useState('');
  const [retries, setRetries] = useState('');
  const [headed, setHeaded] = useState(false);
  const [environment, setEnvironment] = useState('');
  const [current, setCurrent] = useState<EnvironmentInfo | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [envRows, setEnvRows] = useState<EnvRow[]>([]);
  const [fileVars, setFileVars] = useState<FileVar[] | null>(null);
  const [envFile, setEnvFile] = useState('');
  const [envFileNames, setEnvFileNames] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProjects(prefill?.projects ?? []);
    setTags(prefill?.tags ?? []);
    setFiles(prefill?.files ?? []);
    setGrep(prefill?.grep ?? '');
    setWorkers(prefill?.workers ? String(prefill.workers) : '');
    setRetries(prefill?.retries !== undefined ? String(prefill.retries) : '');
    setHeaded(prefill?.headed ?? false);
    setEnvironment(prefill?.environment ?? '');
    setRevealed(!!prefill?.environment);
    setEnvRows(Object.entries(prefill?.env ?? {}).map(([key, value], i) => ({ id: i + 1, key, value, hidden: true })));
    setCurrent(null);
    setFileVars(null);
    // A repeated run keeps its choice; a new one starts with the Environment page's picks (as before).
    setEnvFile(prefill?.envFile ?? (!prefill || prefill.fileEnv?.length ? PICKED : ''));
    let alive = true;
    getEnvFileNames()
      .then((names) => alive && setEnvFileNames(names))
      .catch(() => alive && setEnvFileNames([]));
    getEnvironment()
      .then((info) => {
        if (!alive) return;
        setCurrent(info);
        if (!prefill?.environment) setEnvironment(info.value ?? '');
      })
      .catch(() => alive && setCurrent({}));
    return () => {
      alive = false;
    };
  }, [open, prefill]);

  // The variable list: none; the ones enabled on the Environment page; or a chosen .env file's own
  // (so no other file's value wins over it). Ticked unless the repeated run left one out.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setFileVars(null);
    const before = new Map((prefill?.fileEnv ?? []).map((c) => [`${c.file}\0${c.key}`, c.include]));
    const list: Promise<{ file: string; key: string }[]> =
      envFile === ''
        ? Promise.resolve([])
        : envFile === PICKED
          ? getEnvRunList()
          : getEnvFile(envFile).then((v) => v.entries.filter((e) => e.run !== null).map((e) => ({ file: envFile, key: e.key })));
    list
      .then((vars) => alive && setFileVars(vars.map((v) => ({ ...v, include: before.get(`${v.file}\0${v.key}`) ?? true }))))
      .catch(() => alive && setFileVars([]));
    return () => {
      alive = false;
    };
  }, [open, prefill, envFile]);

  const matching = useMemo(() => {
    if (!d) return 0;
    let re: RegExp | null = null;
    try {
      re = grep ? new RegExp(grep) : null;
    } catch {
      return -1;
    }
    return d.tests.filter(
      (t) =>
        (!projects.length || projects.includes(t.project)) &&
        (!files.length || files.includes(t.file)) &&
        (!tags.length || t.tags.some((g) => tags.includes(g))) &&
        (!re || re.test([...t.suitePath, t.title, ...t.tags].join(' '))),
    ).length;
  }, [d, projects, files, tags, grep]);

  if (!d) return null;
  const envTrimmed = environment.trim();
  const envInvalid = envTrimmed !== '' && !ENVIRONMENT_NAME.test(envTrimmed);
  // Sent only when it differs from what the run would get anyway.
  const envOverride = envTrimmed && envTrimmed !== (current?.value ?? '') ? envTrimmed : '';
  const rowsInvalid = envRows.some((r) => envRowError(r, envRows));
  const extraEnv = Object.fromEntries(envRows.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.value]));
  const request: RunRequest = {
    ...(projects.length && { projects }),
    ...(tags.length && { tags }),
    ...(files.length && { files }),
    ...(grep && { grep }),
    ...(workers && { workers: Number(workers) }),
    ...(retries !== '' && { retries: Number(retries) }),
    ...(headed && { headed }),
    ...(envOverride && { environment: envOverride }),
    ...(Object.keys(extraEnv).length && { env: extraEnv }),
    ...(fileVars?.length && { fileEnv: fileVars }),
    ...(envFile && envFile !== PICKED && { envFile }),
  };
  const envOf = (file: string) => {
    const name = /^\.env\.(.+)$/.exec(file)?.[1];
    return name && ENVIRONMENT_NAME.test(name) ? name : undefined;
  };
  // .env.<name> also sets ENVIRONMENT (and TEST_ENV) to <name>: projects that load .env.${TEST_ENV} then read
  // the same file. Leaving that file puts back the current value, unless ENVIRONMENT was edited since.
  const chooseEnvFile = (file: string) => {
    const was = envOf(envFile);
    const name = envOf(file);
    setEnvFile(file);
    if (name) {
      setEnvironment(name);
      setRevealed(true);
    } else if (was && environment.trim() === was) {
      setEnvironment(current?.value ?? '');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Run tests"
      size="lg"
      footer={
        <>
          <span className="mr-auto self-center text-xs text-ink-2 tabular">
            {matching < 0 ? 'Title filter is not a valid regular expression' : `${matching} of ${d.tests.length} tests match`}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="default"
            disabled={busy || matching <= 0 || envInvalid || rowsInvalid}
            onClick={async () => {
              setBusy(true);
              const ok = await c.start(request);
              setBusy(false);
              if (ok) onClose();
            }}
          >
            <Play size={14} /> Run {matching > 0 ? matching : ''} tests
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-ink">
        <Checks
          label="Projects (browser / device)"
          options={d.projects.map((p) => ({ value: p.name, label: `${p.name} · ${p.browser}` }))}
          value={projects}
          onChange={setProjects}
        />
        {d.tags.length > 0 && <Checks label="Tags" options={d.tags.map((t) => ({ value: t, label: t }))} value={tags} onChange={setTags} />}
        <Checks
          label="Files"
          options={d.files.map((f) => ({ value: f, label: f.split('/').pop() ?? f, hint: f }))}
          value={files}
          onChange={setFiles}
        />
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-ink-2">Title filter (regular expression, optional)</span>
          <Input
            value={grep}
            onChange={(e) => setGrep(e.target.value)}
            maxLength={200}
            placeholder="e.g. checkout|cart"
            className="w-full"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="mb-1.5 block text-xs font-medium text-ink-2">Workers</span>
            <Input
              type="number"
              min={1}
              max={64}
              value={workers}
              onChange={(e) => setWorkers(e.target.value)}
              placeholder={String(d.config.workers)}
              className="w-full"
            />
          </label>
          <label>
            <span className="mb-1.5 block text-xs font-medium text-ink-2">Retries</span>
            <Input
              type="number"
              min={0}
              max={10}
              value={retries}
              onChange={(e) => setRetries(e.target.value)}
              placeholder={String(d.config.projects[0]?.retries ?? 0)}
              className="w-full"
            />
          </label>
        </div>
        {(envFileNames.length > 0 || (envFile && envFile !== PICKED)) && (
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-ink-2">.env file</span>
            <Select
              label=".env file for this run"
              value={envFile}
              onChange={chooseEnvFile}
              options={[
                { value: '', label: 'None: the project loads its own' },
                { value: PICKED, label: 'Variables picked on the Environment page' },
                ...[...new Set([...envFileNames, ...(envFile && envFile !== PICKED ? [envFile] : [])])].map((f) => ({ value: f, label: f })),
              ]}
              className="w-full font-mono"
            />
            <span className="mt-1 block text-xs text-ink-2">
              {envFile === ''
                ? 'No variables from .env files are set for this run; the project loads its own as usual.'
                : envFile === PICKED
                  ? 'The run gets the variables ticked below, as enabled on the Environment page.'
                  : `The run gets the variables of ${envFile} ticked below${envOf(envFile) ? `, and ENVIRONMENT / TEST_ENV ${envOf(envFile)}` : ''}. Variables added below win over it.`}
            </span>
          </label>
        )}
        {fileVars && fileVars.length > 0 && (
          <FileVariables
            vars={fileVars}
            setVars={setFileVars}
            overridden={new Set(Object.keys(extraEnv))}
            file={envFile && envFile !== PICKED ? envFile : undefined}
          />
        )}
        <EnvironmentVariables
          value={environment}
          onChange={setEnvironment}
          current={current}
          revealed={revealed}
          onReveal={setRevealed}
          invalid={envInvalid}
          override={envOverride}
          rows={envRows}
          setRows={setEnvRows}
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={headed} onChange={(e) => setHeaded(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          Show the browsers (headed)
        </label>
        <p className="text-xs text-ink-2">Stop waits {settings.stopGraceSeconds} s before killing the runner (Settings).</p>
        <RunCommand request={request} ready={fileVars !== null && matching > 0 && !envInvalid && !rowsInvalid} />
      </div>
    </Dialog>
  );
}

/** The terminal command for the current choices, with a Copy button. */
function RunCommand({ request, ready }: { request: RunRequest; ready: boolean }) {
  const key = JSON.stringify(request);
  const [cmd, setCmd] = useState<{ command: string; secrets: number } | null>(null);
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const t = setTimeout(() => {
      getRunCommand(JSON.parse(key) as RunRequest)
        .then((c) => {
          if (!alive) return;
          setCmd(c);
          setError(undefined);
        })
        .catch((e: Error) => alive && setError(e.message));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, ready]);

  const copy = async () => {
    // Fetched only now, so masked values reach the page just for the copy.
    const full = cmd?.secrets
      ? getRunCommand(JSON.parse(key) as RunRequest, true).then((c) => c.command)
      : Promise.resolve(cmd?.command ?? '');
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        // A promise keeps the click's permission while the value is fetched (Safari).
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': full.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      } else {
        await navigator.clipboard.writeText(await full);
      }
      setCopied('ok');
    } catch {
      setCopied('failed');
    }
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <section aria-label="Run command">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-xs font-medium text-ink-2">Command</span>
        <span className="text-[11px] text-ink-2">the same run from a terminal in the project folder</span>
        <Button size="sm" variant="ghost" className="ml-auto" disabled={!cmd || !ready || !!error} onClick={() => void copy()}>
          {copied === 'ok' ? <Check size={13} /> : <Copy size={13} />}
          {copied === 'ok' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy'}
        </Button>
      </div>
      <pre className="max-h-32 overflow-auto rounded-md border border-line bg-surface-2 px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap text-ink">
        {!ready ? 'Fix the choices above to see the command.' : error ? error : (cmd?.command ?? '…')}
      </pre>
      {ready && !error && cmd && cmd.secrets > 0 && (
        <p className="mt-1 text-xs text-ink-2">
          {cmd.secrets} value{cmd.secrets === 1 ? ' is' : 's are'} masked here; Copy includes {cmd.secrets === 1 ? 'it' : 'them'}.
        </p>
      )}
    </section>
  );
}

interface FileVar {
  file: string;
  key: string;
  include: boolean;
}

/** The chosen .env file's variables, or those enabled on the Environment page: tick the ones this run gets. */
function FileVariables({
  vars,
  setVars,
  overridden,
  file,
}: {
  vars: FileVar[];
  setVars: (v: FileVar[]) => void;
  overridden: Set<string>;
  file?: string;
}) {
  const on = vars.filter((v) => v.include).length;
  const toggle = (i: number, include: boolean) => setVars(vars.map((v, j) => (j === i ? { ...v, include } : v)));
  return (
    <fieldset>
      <legend className="mb-1.5 flex w-full items-center gap-2 text-xs font-medium text-ink-2">
        Variables from {file ?? '.env files'}
        <span className="font-normal tabular">
          ({on} of {vars.length} on)
        </span>
        <span className="ml-auto flex gap-2 font-normal">
          <button
            type="button"
            className="underline-offset-2 hover:underline"
            onClick={() => setVars(vars.map((v) => ({ ...v, include: true })))}
          >
            All
          </button>
          <button
            type="button"
            className="underline-offset-2 hover:underline"
            onClick={() => setVars(vars.map((v) => ({ ...v, include: false })))}
          >
            None
          </button>
        </span>
      </legend>
      <div className="max-h-44 overflow-y-auto rounded-md border border-line">
        {vars.map((v, i) => (
          <label
            key={`${v.file}/${v.key}`}
            className="flex items-center gap-2.5 border-b border-line/60 px-2.5 py-1.5 text-sm last:border-0 hover:bg-surface-2"
          >
            <input
              type="checkbox"
              checked={v.include}
              onChange={(e) => toggle(i, e.target.checked)}
              className="size-4 accent-[var(--accent)]"
              aria-label={`Use ${v.key} from ${v.file} in this run`}
            />
            <span className={cn('font-mono', !v.include && 'text-ink-2 line-through')}>{v.key}</span>
            {overridden.has(v.key) && <span className="text-[11px] text-ink-2">(set below for this run)</span>}
            <span className="ml-auto font-mono text-[11px] text-ink-2">{v.file}</span>
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-ink-2">
        Unticked variables are left empty for this run.
        {file ? '' : ' Choose which variables are listed on the Environment page.'}
      </p>
    </fieldset>
  );
}

export interface EnvRow {
  id: number;
  key: string;
  value: string;
  hidden: boolean;
}

/** Why a variable row cannot be used, or undefined. */
export function envRowError(row: EnvRow, rows: EnvRow[]): string | undefined {
  const key = row.key.trim();
  if (!key) return row.value ? 'Give the variable a name.' : undefined;
  if (!ENV_KEY.test(key)) return 'Names use letters, digits and underscore, and do not start with a digit.';
  const why = reservedEnvKey(key);
  if (why) return `${key} cannot be set here: ${why}.`;
  if (rows.find((r) => r.key.trim() === key)!.id !== row.id) return `${key} is already in the list.`;
  if (/[\r\n]/.test(row.value)) return 'The value must be one line.';
  if (row.value.length > MAX_ENV_VALUE) return `The value is longer than ${MAX_ENV_VALUE} characters.`;
  return undefined;
}

function EnvironmentVariables({
  value,
  onChange,
  current,
  revealed,
  onReveal,
  invalid,
  override,
  rows,
  setRows,
}: {
  value: string;
  onChange: (v: string) => void;
  current: EnvironmentInfo | null;
  revealed: boolean;
  onReveal: (v: boolean) => void;
  invalid: boolean;
  override: string;
  rows: EnvRow[];
  setRows: (update: (rows: EnvRow[]) => EnvRow[]) => void;
}) {
  const has = !!current?.value;
  const where = current?.source ? `${current.variable} in the ${current.source}` : undefined;
  const iconButton =
    'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line px-2.5 text-xs text-ink-2 hover:text-ink disabled:opacity-50';
  // Same columns on every row, so keys and values line up.
  const grid = 'grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_10.5rem] items-start gap-2';
  const update = (id: number, patch: Partial<EnvRow>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const nextId = () => Math.max(0, ...rows.map((r) => r.id)) + 1;
  const masked = '[-webkit-text-security:disc]';

  return (
    <fieldset>
      <legend className="mb-1.5 text-xs font-medium text-ink-2">Environment variables for this run</legend>
      <div className="overflow-hidden rounded-md border border-line">
        <div
          className={cn(grid, 'border-b border-line bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium tracking-wide text-ink-2 uppercase')}
        >
          <span>Key</span>
          <span>Value</span>
          <span className="sr-only">Actions</span>
        </div>

        <div className="space-y-2 p-2.5">
          {/* ENVIRONMENT: current value, hidden until revealed. */}
          <div>
            <div className={grid}>
              <div className="flex h-8 items-center truncate font-mono text-sm text-ink" title="Also sets TEST_ENV">
                ENVIRONMENT
              </div>
              {revealed || !has ? (
                <>
                  <Input
                    aria-label="Value of ENVIRONMENT"
                    list="pwm-envs"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={current === null ? 'Reading the current value…' : 'not set: the project decides'}
                    maxLength={40}
                    spellCheck={false}
                    autoComplete="off"
                    aria-invalid={invalid || undefined}
                    className={cn('w-full font-mono', invalid && 'border-[color:var(--st-failed)]')}
                  />
                  <datalist id="pwm-envs">
                    {ENVIRONMENTS.map((e) => (
                      <option key={e} value={e} />
                    ))}
                  </datalist>
                </>
              ) : (
                <div
                  aria-label="Value of ENVIRONMENT, hidden"
                  className="flex h-8 w-full items-center rounded-md border border-line bg-surface-2 px-2.5 font-mono text-sm tracking-widest text-ink-2 select-none"
                >
                  ••••••••
                </div>
              )}
              <div className="flex gap-2">
                {has && (
                  <button type="button" className={iconButton} onClick={() => onReveal(!revealed)} aria-pressed={revealed}>
                    {revealed ? <EyeOff size={13} /> : <Eye size={13} />}
                    {revealed ? 'Hide' : 'Reveal'}
                  </button>
                )}
                {override && has && (
                  <button type="button" className={iconButton} onClick={() => onChange(current!.value!)} title={`Back to ${where}`}>
                    <Undo2 size={13} /> Reset
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 text-xs text-ink-2" aria-live="polite">
              {invalid
                ? 'Use letters, digits, dot, dash and underscore only (at most 40).'
                : override
                  ? `This run uses ${override} instead of ${has ? `the current value (${where})` : "the project's default"}. Also sets TEST_ENV.`
                  : has
                    ? `Current value from ${where}. ${revealed ? 'Edit it to use another one for this run.' : 'Reveal it to see or change it.'}`
                    : (current?.unshown ?? (current ? 'Not set anywhere the dashboard can see; your project uses its own default.' : ''))}
            </p>
          </div>

          {/* Variables added for this run. */}
          {rows.map((row) => {
            const error = envRowError(row, rows);
            return (
              <div key={row.id}>
                <div className={grid}>
                  <Input
                    aria-label="Variable name"
                    value={row.key}
                    onChange={(e) => update(row.id, { key: e.target.value })}
                    placeholder="API_URL"
                    maxLength={64}
                    spellCheck={false}
                    autoComplete="off"
                    aria-invalid={!!error || undefined}
                    className={cn('w-full font-mono', error && 'border-[color:var(--st-failed)]')}
                  />
                  <Input
                    aria-label={`Value of ${row.key || 'the new variable'}`}
                    value={row.value}
                    onChange={(e) => update(row.id, { value: e.target.value })}
                    placeholder="value"
                    maxLength={MAX_ENV_VALUE}
                    spellCheck={false}
                    autoComplete="off"
                    className={cn('w-full font-mono', row.hidden && masked)}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={iconButton}
                      onClick={() => update(row.id, { hidden: !row.hidden })}
                      aria-pressed={!row.hidden}
                      aria-label={row.hidden ? `Reveal ${row.key || 'value'}` : `Hide ${row.key || 'value'}`}
                      title={row.hidden ? 'Reveal' : 'Hide'}
                    >
                      {row.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    <button
                      type="button"
                      className={iconButton}
                      onClick={() => setRows((all) => all.filter((r) => r.id !== row.id))}
                      aria-label={`Remove ${row.key || 'this variable'}`}
                      title="Remove"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                {error && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--st-failed)' }} role="alert">
                    {error}
                  </p>
                )}
              </div>
            );
          })}

          <button
            type="button"
            className={cn(iconButton, 'border-dashed')}
            disabled={rows.length >= MAX_ENV_VARS}
            onClick={() => setRows((all) => [...all, { id: nextId(), key: '', value: '', hidden: false }])}
          >
            <Plus size={13} /> Add variable
          </button>
        </div>
      </div>
      <p className="mt-1.5 text-xs text-ink-2">
        Added variables apply to this run only. Values are not saved: the run's record keeps the names.
      </p>
    </fieldset>
  );
}

export function DiscoveryBadge() {
  const c = useControl();
  const info = c.status?.discovery;
  return (
    <span className="inline-flex items-center gap-2 text-xs text-ink-2">
      {c.discoveryError ? (
        <span className="text-bad-ink" title={c.discoveryError}>
          Discovery failed
        </span>
      ) : info ? (
        `${info.tests} tests discovered`
      ) : (
        'Discovering tests…'
      )}
      <button
        onClick={() => void c.refreshDiscovery()}
        className="rounded p-1 hover:bg-surface-2 hover:text-ink"
        aria-label="Discover tests again"
      >
        <RefreshCw size={12} />
      </button>
    </span>
  );
}
