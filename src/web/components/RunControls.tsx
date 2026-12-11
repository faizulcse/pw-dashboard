import {
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  History as HistoryIcon,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ENVIRONMENT_NAME,
  ENV_KEY,
  MAX_ENV_VALUE,
  MAX_ENV_VARS,
  MAX_TEST_DATA,
  MAX_TEST_DATA_VALUE,
  TEST_DATA_ENV,
  TEST_DATA_KEY,
  reservedEnvKey,
  type Discovery,
  type EnvironmentInfo,
  type RunRequest,
  type TestDataRow,
} from '../../shared/api';
import type { RunState } from '../../shared/run-state';
import { getEnvFile, getEnvFileNames, getEnvRunList, getEnvironment, getRunCommand, reportUrl } from '../lib/api';
import { useControl } from '../lib/control';
import { cn } from '../lib/format';
import type { Settings } from '../lib/hooks';
import { Button, Dialog, Input, Segmented, Select } from './ui';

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
  searchable,
}: {
  options: { value: string; label: string; hint?: string }[];
  value: string[];
  onChange: (v: string[]) => void;
  label: string;
  /** Shows a search box (long lists such as test files). */
  searchable?: boolean;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q)) : options;
  return (
    <fieldset>
      <legend className="mb-1.5 flex w-full items-center gap-2 text-xs font-medium text-ink-2">
        {label}
        <span className="font-normal tabular">{value.length ? `${value.length} of ${options.length}` : `all ${options.length}`}</span>
        {value.length > 0 && (
          <button type="button" className="ml-auto font-normal underline-offset-2 hover:text-ink hover:underline" onClick={() => onChange([])}>
            Clear
          </button>
        )}
      </legend>
      {searchable && options.length > 8 && (
        <div className="relative mb-1.5">
          <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${options.length} ${label.toLowerCase()}`}
            aria-label={`Search ${label.toLowerCase()}`}
            className="h-7 w-full pl-7 text-xs"
          />
        </div>
      )}
      <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
        {shown.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              type="button"
              key={o.value}
              aria-pressed={on}
              title={o.hint}
              onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              className={cn(
                'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors',
                on ? 'border-accent bg-accent/10 font-medium text-ink' : 'border-line text-ink-2 hover:border-ink-3 hover:text-ink',
              )}
            >
              {on && <Check size={11} />}
              {o.label}
            </button>
          );
        })}
        {shown.length === 0 && <span className="text-xs text-ink-3">Nothing matches “{query}”.</span>}
      </div>
    </fieldset>
  );
}

/** A titled block of the Run dialog. */
function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="text-[11px] font-semibold tracking-wide text-ink-2 uppercase">{title}</h3>
        <div className="h-px flex-1 bg-line" />
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A section that folds away; the summary says what is in it while folded. */
function Fold({ title, summary, children, defaultOpen }: { title: string; summary: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group rounded-lg border border-line">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 select-none hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} className="shrink-0 text-ink-2 transition-transform group-open:rotate-90" />
        <span className="text-sm font-medium text-ink">{title}</span>
        <span className="ml-auto min-w-0 truncate text-xs text-ink-2">{summary}</span>
      </summary>
      <div className="space-y-4 border-t border-line px-3 pt-3 pb-3.5">{children}</div>
    </details>
  );
}

const ENVIRONMENTS = ['local', 'test', 'staging', 'production'];

/** The .env file choice meaning "the variables picked on the Environment page" (not a file name: those start with a dot). */
const PICKED = '@picked';

const SLOW_MO_OPTIONS = [0, 100, 250, 500, 1000, 2000];

/* ---------- the last run's choices, per project (this browser only) ---------- */

/** What is remembered: the dialog's choices and test data, never variable values. */
type SavedRun = Omit<RunRequest, 'env' | 'testIds' | 'failedFrom' | 'stopGraceSeconds'> & { envKeys?: string[] };

const savedKey = (dir: string) => `pw-dashboard:last-run:${dir}`;

function loadSaved(dir: string | undefined, d: Discovery): SavedRun | undefined {
  if (!dir) return undefined;
  try {
    const raw = JSON.parse(localStorage.getItem(savedKey(dir)) ?? 'null') as SavedRun | null;
    if (!raw || typeof raw !== 'object') return undefined;
    // Drop what the project no longer has (renamed files, removed projects or tags).
    const keep = (list: string[] | undefined, known: string[]) => list?.filter((x) => known.includes(x));
    return {
      ...raw,
      projects: keep(raw.projects, d.projects.map((p) => p.name)),
      files: keep(raw.files, d.files),
      tags: keep(raw.tags, d.tags),
    };
  } catch {
    return undefined;
  }
}

function saveRun(dir: string | undefined, r: RunRequest, envKeys: string[]): void {
  if (!dir) return;
  const { env: _values, testIds: _ids, failedFrom: _from, stopGraceSeconds: _grace, ...rest } = r;
  const saved: SavedRun = { ...rest, ...(envKeys.length && { envKeys }) };
  try {
    localStorage.setItem(savedKey(dir), JSON.stringify(saved));
  } catch {
    // storage full or disabled: the dialog just starts from the defaults
  }
}

function forgetRun(dir: string | undefined): void {
  if (dir) localStorage.removeItem(savedKey(dir));
}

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
  const dir = c.status?.project.dir;
  const [projects, setProjects] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [files, setFiles] = useState<string[]>([]);
  const [grep, setGrep] = useState('');
  const [workers, setWorkers] = useState('');
  const [retries, setRetries] = useState('');
  const [headed, setHeaded] = useState(false);
  const [slowMo, setSlowMo] = useState(0);
  const [environment, setEnvironment] = useState('');
  const [current, setCurrent] = useState<EnvironmentInfo | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [envRows, setEnvRows] = useState<EnvRow[]>([]);
  const [fileVars, setFileVars] = useState<FileVar[] | null>(null);
  const [envFile, setEnvFile] = useState('');
  const [envFileNames, setEnvFileNames] = useState<string[]>([]);
  const [testData, setTestData] = useState<DataRow[]>([]);
  const [dataEdit, setDataEdit] = useState<DataEdit | null>(null);
  const [restored, setRestored] = useState(false);
  // Bumped by Reset so the variable list is read again with no earlier ticks.
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState(false);
  // Where the dialog's choices came from: a run to repeat, the last run, or nothing (defaults).
  const [base, setBase] = useState<SavedRun | undefined>();

  /** Puts the dialog's choices to `r` (undefined: the defaults). */
  const apply = (r: SavedRun | undefined, env?: Record<string, string>) => {
    setProjects(r?.projects ?? []);
    setTags(r?.tags ?? []);
    setFiles(r?.files ?? []);
    setGrep(r?.grep ?? '');
    setWorkers(r?.workers ? String(r.workers) : '');
    setRetries(r?.retries !== undefined ? String(r.retries) : '');
    setHeaded(r?.headed ?? false);
    setSlowMo(r?.slowMo ?? 0);
    setEnvironment(r?.environment ?? '');
    setRevealed(!!r?.environment);
    // A repeated run brings its values; a remembered one only the names (values are never saved).
    const rows = env ? Object.entries(env) : (r?.envKeys ?? []).map((k) => [k, ''] as [string, string]);
    setEnvRows(rows.map(([key, value], i) => ({ id: i + 1, key, value, hidden: !!value, needsValue: !env })));
    // A repeated or remembered run keeps its choice; otherwise the Environment page's picks (as before).
    setEnvFile(r?.envFile ?? (!r || r.fileEnv?.length ? PICKED : ''));
    setTestData((r?.testData ?? []).map((x, i) => ({ ...x, id: i + 1 })));
    setDataEdit(null);
    setBase(r);
  };

  useEffect(() => {
    if (!open || !d) return;
    const saved = prefill ? undefined : loadSaved(dir, d);
    apply(prefill ?? saved, prefill?.env);
    setRestored(!!saved);
    setCurrent(null);
    let alive = true;
    getEnvFileNames()
      .then((names) => alive && setEnvFileNames(names))
      .catch(() => alive && setEnvFileNames([]));
    getEnvironment()
      .then((info) => {
        if (!alive) return;
        setCurrent(info);
        if (!(prefill ?? saved)?.environment) setEnvironment(info.value ?? '');
      })
      .catch(() => alive && setCurrent({}));
    return () => {
      alive = false;
    };
    // The discovery object changes on every refresh: opening the dialog is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill, dir, !!d]);

  // The variable list: none; the ones enabled on the Environment page; or a chosen .env file's own
  // (so no other file's value wins over it). Ticked unless the run the dialog started from left one out.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setFileVars(null);
    const before = new Map((base?.fileEnv ?? []).map((x) => [`${x.file}\0${x.key}`, x.include]));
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
  }, [open, base, envFile, generation]);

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
  // A remembered row whose value was not typed again is left out (it would set the variable empty).
  const extraEnv = Object.fromEntries(
    envRows.filter((r) => r.key.trim() && !(r.needsValue && r.value === '')).map((r) => [r.key.trim(), r.value]),
  );
  const request: RunRequest = {
    ...(projects.length && { projects }),
    ...(tags.length && { tags }),
    ...(files.length && { files }),
    ...(grep && { grep }),
    ...(workers && { workers: Number(workers) }),
    ...(retries !== '' && { retries: Number(retries) }),
    ...(headed && { headed }),
    ...(slowMo > 0 && { slowMo }),
    ...(envOverride && { environment: envOverride }),
    ...(Object.keys(extraEnv).length && { env: extraEnv }),
    ...(fileVars?.length && { fileEnv: fileVars }),
    ...(envFile && envFile !== PICKED && { envFile }),
    ...(testData.length && { testData: testData.map(({ key, value, enabled }) => ({ key, value, enabled })) }),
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
  const reset = () => {
    forgetRun(dir);
    apply(undefined);
    setEnvironment(current?.value ?? '');
    setRevealed(false);
    setRestored(false);
    setGeneration((g) => g + 1);
  };

  const invalid = matching <= 0 || envInvalid || rowsInvalid || dataEdit !== null;
  const dataOn = testData.filter((r) => r.enabled).length;
  const ticked = fileVars?.filter((v) => v.include).length ?? 0;
  const envSummary = [
    envFile === '' ? 'no .env variables' : envFile === PICKED ? (fileVars?.length ? `${ticked} picked variables` : 'project default') : `${envFile} · ${ticked} variables`,
    envTrimmed ? `ENVIRONMENT ${envTrimmed}` : undefined,
    Object.keys(extraEnv).length ? `${Object.keys(extraEnv).length} added` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  const label = 'mb-1.5 block text-xs font-medium text-ink-2';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Run tests"
      size="lg"
      footer={
        <>
          <span className="mr-auto flex items-center gap-2 self-center text-xs tabular">
            {matching < 0 ? (
              <span style={{ color: 'var(--st-failed)' }}>Title filter is not a valid regular expression</span>
            ) : (
              <>
                <span className="font-semibold text-ink">{matching}</span>
                <span className="text-ink-2">of {d.tests.length} tests match</span>
              </>
            )}
          </span>
          <Button variant="ghost" onClick={reset} title="Clear every choice and forget the last run's settings">
            <RotateCcw size={14} /> Reset
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="default"
            disabled={busy || invalid}
            title={dataEdit ? 'Save or cancel the test data row you are editing first' : undefined}
            onClick={async () => {
              setBusy(true);
              const ok = await c.start(request);
              setBusy(false);
              if (ok) {
                saveRun(dir, request, Object.keys(extraEnv));
                onClose();
              }
            }}
          >
            <Play size={14} /> Run {matching > 0 ? matching : ''} tests
          </Button>
        </>
      }
    >
      <div className="space-y-5 pt-1 text-ink">
        {restored && (
          <div className="flex items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
            <HistoryIcon size={13} className="shrink-0" />
            Your last run's settings are filled in.
            <button type="button" className="ml-auto font-medium text-ink underline-offset-2 hover:underline" onClick={reset}>
              Reset to defaults
            </button>
          </div>
        )}

        <Section title="Tests">
          <Checks
            label="Projects"
            options={d.projects.map((p) => ({ value: p.name, label: p.name, hint: p.browser }))}
            value={projects}
            onChange={setProjects}
          />
          {d.tags.length > 0 && <Checks label="Tags" options={d.tags.map((t) => ({ value: t, label: t }))} value={tags} onChange={setTags} />}
          <Checks
            label="Files"
            searchable
            options={d.files.map((f) => ({ value: f, label: f.split('/').pop() ?? f, hint: f }))}
            value={files}
            onChange={setFiles}
          />
          <label className="block">
            <span className={label}>Title filter</span>
            <Input
              value={grep}
              onChange={(e) => setGrep(e.target.value)}
              maxLength={200}
              placeholder="Regular expression, e.g. checkout|cart"
              aria-invalid={matching < 0 || undefined}
              className={cn('w-full', matching < 0 && 'border-[color:var(--st-failed)]')}
            />
          </label>
        </Section>

        <Section title="Options">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label>
              <span className={label}>Workers</span>
              <Input
                type="number"
                min={1}
                max={64}
                value={workers}
                onChange={(e) => setWorkers(e.target.value)}
                placeholder={`${d.config.workers} (config)`}
                className="w-full"
              />
            </label>
            <label>
              <span className={label}>Retries</span>
              <Input
                type="number"
                min={0}
                max={10}
                value={retries}
                onChange={(e) => setRetries(e.target.value)}
                placeholder={`${d.config.projects[0]?.retries ?? 0} (config)`}
                className="w-full"
              />
            </label>
            <label>
              <span className={label}>Slow motion</span>
              <Select
                label="Slow motion"
                value={String(slowMo)}
                onChange={(v) => setSlowMo(Number(v))}
                options={[
                  ...SLOW_MO_OPTIONS.map((ms) => ({ value: String(ms), label: ms ? `${ms} ms` : 'Off (config)' })),
                  ...(SLOW_MO_OPTIONS.includes(slowMo) ? [] : [{ value: String(slowMo), label: `${slowMo} ms` }]),
                ]}
                className="w-full"
              />
            </label>
            <div>
              <span className={label}>Browser</span>
              <Segmented<'headless' | 'headed'>
                label="Browser window"
                value={headed ? 'headed' : 'headless'}
                onChange={(v) => setHeaded(v === 'headed')}
                options={[
                  { value: 'headless', label: 'Headless' },
                  { value: 'headed', label: 'Headed' },
                ]}
              />
            </div>
          </div>
          <p className="text-xs text-ink-2">
            Empty fields use the config. Slow motion pauses this long before each browser action
            {headed ? '' : ' (most useful with Headed)'}. Stop waits {settings.stopGraceSeconds} s before killing the runner.
          </p>
        </Section>

        <Fold title="Environment" summary={envSummary} defaultOpen={!!envFile && envFile !== PICKED}>
          {(envFileNames.length > 0 || (envFile && envFile !== PICKED)) && (
            <label className="block">
              <span className={label}>.env file</span>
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
        </Fold>

        <Fold
          title="Test data"
          summary={testData.length ? `${dataOn} of ${testData.length} on` : 'none'}
          defaultOpen={testData.length > 0}
        >
          <TestData rows={testData} setRows={setTestData} edit={dataEdit} setEdit={setDataEdit} />
        </Fold>

        <Fold title="Command" summary="the same run from a terminal">
          <RunCommand request={request} ready={fileVars !== null && !invalid} />
          {slowMo > 0 && <p className="text-xs text-ink-2">Slow motion applies to runs started here; the terminal command runs at the config's speed.</p>}
        </Fold>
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

interface DataRow extends TestDataRow {
  id: number;
}

/** The row being edited (or added: `id` not in the list yet), with its unsaved key and value. */
interface DataEdit {
  id: number;
  key: string;
  value: string;
  isNew: boolean;
}

/** Why a test data key cannot be saved, or undefined. */
function dataKeyError(key: string, id: number, rows: DataRow[]): string | undefined {
  if (!key) return 'Give the row a key.';
  if (!TEST_DATA_KEY.test(key)) return 'Keys use letters, digits, _ $ . and -, and start with a letter, _ or $ (at most 64).';
  if (rows.some((r) => r.key === key && r.id !== id)) return `${key} is already in the list.`;
  return undefined;
}

/** Key / value pairs the tests read as JSON from TEST_DATA: add, edit, delete, tick the ones this run gets. */
function TestData({
  rows,
  setRows,
  edit,
  setEdit,
}: {
  rows: DataRow[];
  setRows: (update: (rows: DataRow[]) => DataRow[]) => void;
  edit: DataEdit | null;
  setEdit: (e: DataEdit | null) => void;
}) {
  const iconButton =
    'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line px-2.5 text-xs text-ink-2 hover:text-ink disabled:opacity-50';
  const grid = 'grid grid-cols-[1.25rem_minmax(0,12rem)_minmax(0,1fr)_5.25rem] items-center gap-2';
  const on = rows.filter((r) => r.enabled).length;
  const error = edit ? dataKeyError(edit.key.trim(), edit.id, rows) : undefined;
  const valueError = edit && edit.value.length > MAX_TEST_DATA_VALUE ? `The value is longer than ${MAX_TEST_DATA_VALUE} characters.` : undefined;

  const save = () => {
    if (!edit || error || valueError) return;
    const key = edit.key.trim();
    setRows((all) =>
      edit.isNew
        ? [...all, { id: edit.id, key, value: edit.value, enabled: true }]
        : all.map((r) => (r.id === edit.id ? { ...r, key, value: edit.value } : r)),
    );
    setEdit(null);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      // Cancels the edit, not the dialog.
      e.preventDefault();
      e.stopPropagation();
      setEdit(null);
    }
  };
  const setAll = (enabled: boolean) => setRows((all) => all.map((r) => ({ ...r, enabled })));
  const add = () => setEdit({ id: Math.max(0, ...rows.map((r) => r.id)) + 1, key: '', value: '', isNew: true });

  const editor = (
    <div>
      <div className={grid}>
        <span />
        <Input
          aria-label="Test data key"
          autoFocus
          value={edit?.key ?? ''}
          onChange={(e) => edit && setEdit({ ...edit, key: e.target.value })}
          onKeyDown={keys}
          placeholder="username"
          maxLength={64}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={(!!edit?.key && !!error) || undefined}
          className={cn('w-full font-mono', edit?.key && error && 'border-[color:var(--st-failed)]')}
        />
        <Input
          aria-label={`Value of ${edit?.key || 'the new row'}`}
          value={edit?.value ?? ''}
          onChange={(e) => edit && setEdit({ ...edit, value: e.target.value })}
          onKeyDown={keys}
          placeholder="value"
          maxLength={MAX_TEST_DATA_VALUE}
          spellCheck={false}
          autoComplete="off"
          className="w-full font-mono"
        />
        <div className="flex gap-1.5">
          <button type="button" className={iconButton} onClick={save} disabled={!!error || !!valueError} aria-label="Save row" title="Save (Enter)">
            <Check size={13} />
          </button>
          <button type="button" className={iconButton} onClick={() => setEdit(null)} aria-label="Cancel editing" title="Cancel (Esc)">
            <Undo2 size={13} />
          </button>
        </div>
      </div>
      {edit?.key && (error || valueError) && (
        <p className="mt-1 pl-7 text-xs" style={{ color: 'var(--st-failed)' }} role="alert">
          {error ?? valueError}
        </p>
      )}
    </div>
  );

  return (
    <fieldset>
      <legend className="mb-1.5 flex w-full items-center gap-2 text-xs font-medium text-ink-2">
        Test data for this run
        {rows.length > 0 && (
          <>
            <span className="font-normal tabular">
              ({on} of {rows.length} on)
            </span>
            <span className="ml-auto flex gap-2 font-normal">
              <button type="button" className="underline-offset-2 hover:underline" onClick={() => setAll(true)}>
                All
              </button>
              <button type="button" className="underline-offset-2 hover:underline" onClick={() => setAll(false)}>
                None
              </button>
            </span>
          </>
        )}
      </legend>
      <div className="overflow-hidden rounded-md border border-line">
        <div className={cn(grid, 'border-b border-line bg-surface-2 px-2.5 py-1.5 text-[11px] font-medium tracking-wide text-ink-2 uppercase')}>
          <span>
            <span className="sr-only">Use</span>
          </span>
          <span>Key</span>
          <span>Value</span>
          <span className="sr-only">Actions</span>
        </div>
        <div className="space-y-2 p-2.5">
          {rows.length === 0 && !edit && <p className="py-1 text-xs text-ink-2">No test data yet.</p>}
          {rows.map((row) =>
            edit && !edit.isNew && edit.id === row.id ? (
              <div key={row.id}>{editor}</div>
            ) : (
              <div key={row.id} className={grid}>
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => setRows((all) => all.map((r) => (r.id === row.id ? { ...r, enabled: e.target.checked } : r)))}
                  className="size-4 accent-[var(--accent)]"
                  aria-label={`Use ${row.key} in this run`}
                />
                <span className={cn('truncate font-mono text-sm', !row.enabled && 'text-ink-2 line-through')} title={row.key}>
                  {row.key}
                </span>
                <span className={cn('truncate font-mono text-sm', row.enabled ? 'text-ink' : 'text-ink-2')} title={row.value}>
                  {row.value === '' ? <span className="text-ink-2 italic">empty</span> : row.value}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className={iconButton}
                    disabled={!!edit}
                    onClick={() => setEdit({ id: row.id, key: row.key, value: row.value, isNew: false })}
                    aria-label={`Edit ${row.key}`}
                    title="Edit"
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    className={iconButton}
                    disabled={!!edit}
                    onClick={() => setRows((all) => all.filter((r) => r.id !== row.id))}
                    aria-label={`Delete ${row.key}`}
                    title="Delete"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ),
          )}
          {edit?.isNew && editor}
          <button type="button" className={cn(iconButton, 'border-dashed')} disabled={!!edit || rows.length >= MAX_TEST_DATA} onClick={add}>
            <Plus size={13} /> Add test data
          </button>
        </div>
      </div>
      <p className="mt-1.5 text-xs text-ink-2">
        Ticked rows reach the tests as one JSON object in <code className="font-mono">{TEST_DATA_ENV}</code>, e.g.{' '}
        <code className="font-mono">JSON.parse(process.env.{TEST_DATA_ENV} ?? '{'{}'}')</code>. Test data is not treated as secret: it is
        kept with the run and remembered for the next one.
      </p>
    </fieldset>
  );
}

export interface EnvRow {
  id: number;
  key: string;
  value: string;
  hidden: boolean;
  /** Restored from the last run by name only: left out of the run until a value is typed. */
  needsValue?: boolean;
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
                    placeholder={row.needsValue ? 'not saved: type it again (left out until then)' : 'value'}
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
