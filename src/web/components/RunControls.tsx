import {
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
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
  MAX_TEST_DATA,
  MAX_TEST_DATA_VALUE,
  TEST_DATA_ENV,
  TEST_DATA_KEY,
  type Discovery,
  type EnvironmentInfo,
  type RunRequest,
  type TestDataRow,
} from '../../shared/api';
import type { RunState } from '../../shared/run-state';
import { getEnvFile, getEnvFileNames, getEnvRunList, getEnvironment, getRunCommand, getRunConfigs, reportUrl, type RunCommandInfo } from '../lib/api';
import { DEFAULT_RUN_SETTINGS, RUN_OPTIONS, type DialogDefaults, type RunConfigList, type RunOptionValues, type RunSettings } from '../../shared/run-settings';
import { OptionInput, fromConfig, fromText, toText } from './RunOptions';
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

export function Checks({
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

/** The app platforms a run can target: ENVIRONMENT and TEST_ENV. */
export const PLATFORMS = ['dev', 'test', 'uat'];

/** The .env file choice meaning "the variables picked on the Environment page" (not a file name: those start with a dot). */
const PICKED = '@picked';


/* ---------- the last run's choices, per project (this browser only) ---------- */

/** What is remembered: the dialog's choices and test data, never variable values. */
type SavedRun = Omit<RunRequest, 'env' | 'envKeys' | 'testIds' | 'failedFrom' | 'stopGraceSeconds'> & { savedAt?: number };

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

function saveRun(dir: string | undefined, r: RunRequest): void {
  if (!dir) return;
  const { env: _values, envKeys: _keys, testIds: _ids, failedFrom: _from, stopGraceSeconds: _grace, ...rest } = r;
  const saved: SavedRun = { ...rest, savedAt: Date.now() };
  try {
    localStorage.setItem(savedKey(dir), JSON.stringify(saved));
  } catch {
    // storage full or disabled: the dialog just starts from the defaults
  }
}

/** The Run settings defaults as dialog choices: sections from `dialog`, options prefilled from `values`. */
function defaultsOf(rs: RunSettings, d: Discovery): SavedRun {
  const g: DialogDefaults = rs.dialog ?? {};
  const keep = (list: string[] | undefined, known: string[]) => list?.filter((x) => known.includes(x));
  return {
    projects: keep(g.projects, d.projects.map((p) => p.name)),
    tags: keep(g.tags, d.tags),
    files: keep(g.files, d.files),
    grep: g.grep,
    dryRun: g.dryRun,
    environment: g.environment,
    testData: g.testData,
    options: rs.values,
  };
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
  // Option overrides for this run, as field text ('' inherits from Run settings or the config).
  const [optTexts, setOptTexts] = useState<Record<string, string>>({});
  const [runSettings, setRunSettings] = useState<RunSettings>(DEFAULT_RUN_SETTINGS);
  // The run configs (Run settings page) and the one this run uses.
  const [configs, setConfigs] = useState<RunConfigList | null>(null);
  const [configName, setConfigName] = useState('');
  const [environment, setEnvironment] = useState('');
  const [current, setCurrent] = useState<EnvironmentInfo | null>(null);
  const [dryRun, setDryRun] = useState(false);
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
  // Tests picked by id (Run failed, Run selected) when the dialog was opened to change such a run: kept, since
  // the dialog has no field for them. The server takes them with projects, not with files, tags or a title filter.
  const [pick, setPick] = useState<{ testIds?: string[]; failedFrom?: string }>();

  /** Puts the dialog's choices to `r` (undefined: the defaults). */
  const apply = (r: SavedRun | undefined) => {
    setProjects(r?.projects ?? []);
    setTags(r?.tags ?? []);
    setFiles(r?.files ?? []);
    setGrep(r?.grep ?? '');
    // Options, or the fields of their own that earlier versions of the dialog sent.
    const legacy: RunOptionValues = {
      ...(r?.workers !== undefined && { workers: r.workers }),
      ...(r?.retries !== undefined && { retries: r.retries }),
      ...(r?.headed && { headed: true }),
      ...(r?.slowMo && { slowMo: r.slowMo }),
    };
    const opts = { ...legacy, ...r?.options };
    setOptTexts(Object.fromEntries(Object.entries(opts).map(([k, v]) => [k, toText(v)])));
    setDryRun(r?.dryRun ?? false);
    setEnvironment(r?.environment ?? '');
    // A repeated or remembered run keeps its choice; otherwise the Environment page's picks (as before).
    setEnvFile(r?.envFile ?? (!r || r.fileEnv?.length ? PICKED : ''));
    setTestData((r?.testData ?? []).map((x, i) => ({ ...x, id: i + 1 })));
    setDataEdit(null);
    setBase(r);
  };

  useEffect(() => {
    if (!open || !d) return;
    if (prefill) apply(prefill);
    setPick(prefill && (prefill.testIds?.length || prefill.failedFrom) ? { testIds: prefill.testIds, failedFrom: prefill.failedFrom } : undefined);
    setRestored(false);
    setCurrent(null);
    let alive = true;
    getEnvFileNames()
      .then((names) => alive && setEnvFileNames(names))
      .catch(() => alive && setEnvFileNames([]));
    // The defaults and the parts shown come from a run config (Run settings page). The dialog starts from the
    // run to repeat, else the remembered last run (unless its config was saved or another chosen since), else
    // the active config's defaults.
    void Promise.all([
      getRunConfigs().catch((): RunConfigList => ({ active: '', configs: [] })),
      getEnvironment().catch((): EnvironmentInfo => ({})),
    ]).then(([list, info]) => {
      if (!alive) return;
      setConfigs(list);
      setCurrent(info);
      const find = (name?: string) => list.configs.find((c) => c.name === name);
      let saved = prefill ? undefined : loadSaved(dir, d);
      const savedConfig = find(saved?.runConfig) ?? find(list.active);
      if (saved && !((saved.savedAt ?? 0) > Math.max(savedConfig?.settings.updatedAt ?? 0, list.changedAt ?? 0))) saved = undefined;
      const chosen = find(prefill?.runConfig) ?? (saved ? savedConfig : undefined) ?? find(list.active);
      const rs = chosen?.settings ?? DEFAULT_RUN_SETTINGS;
      setConfigName(chosen?.name ?? '');
      setRunSettings(rs);
      const start = prefill ?? saved ?? defaultsOf(rs, d);
      if (!prefill) apply(start);
      setRestored(!!saved);
      if (!start.environment) setEnvironment(info.value ?? '');
    });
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

  // What the dialog shows (Run settings page); a hidden part keeps its default, as Start all does.
  const shown = useMemo(() => new Set(runSettings.visible), [runSettings]);
  // A hidden section keeps its Run settings default.
  const dflt = useMemo(() => (d ? defaultsOf(runSettings, d) : undefined), [runSettings, d]);
  const vProjects = shown.has('projects') ? projects : (dflt?.projects ?? []);
  const vTags = shown.has('tags') ? tags : (dflt?.tags ?? []);
  const vFiles = shown.has('files') ? files : (dflt?.files ?? []);
  const vGrep = shown.has('grep') ? grep : (dflt?.grep ?? '');

  const matching = useMemo(() => {
    if (!d) return 0;
    let re: RegExp | null = null;
    try {
      re = vGrep ? new RegExp(vGrep) : null;
    } catch {
      return -1;
    }
    return d.tests.filter(
      (t) =>
        (!vProjects.length || vProjects.includes(t.project)) &&
        (!vFiles.length || vFiles.includes(t.file)) &&
        (!vTags.length || t.tags.some((g) => vTags.includes(g))) &&
        (!re || re.test([...t.suitePath, t.title, ...t.tags].join(' '))),
    ).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, vProjects.join('\0'), vFiles.join('\0'), vTags.join('\0'), vGrep]);

  if (!d) return null;
  const envTrimmed = environment.trim();
  const envInvalid = envTrimmed !== '' && !ENVIRONMENT_NAME.test(envTrimmed);
  // Sent only when it differs from what the run would get anyway.
  const envOverride = envTrimmed && envTrimmed !== (current?.value ?? '') ? envTrimmed : '';
  const showEnv = shown.has('environment');
  const showData = shown.has('testData');
  const vDryRun = shown.has('dryRun') ? dryRun : !!dflt?.dryRun;
  const hiddenEnv = !showEnv && dflt?.environment && dflt.environment !== (current?.value ?? '') ? dflt.environment : '';
  const vTestData = showData ? testData : (dflt?.testData ?? []);
  // Options shown in the dialog: a typed value overrides the Run settings default (or the config) for this run.
  // Base URL is set on the Run settings page only: the dialog does not show it.
  const shownOptions = RUN_OPTIONS.filter((o) => shown.has(o.key) && o.key !== 'baseURL');
  const optErrors: Record<string, string> = {};
  const overrides: RunOptionValues = {};
  for (const o of shownOptions) {
    const r = fromText(o.key, optTexts[o.key] ?? '');
    if (r.error) optErrors[o.key] = r.error;
    else if (r.value !== undefined) overrides[o.key] = r.value;
  }
  const inherited = (key: string) => {
    const o = RUN_OPTIONS.find((x) => x.key === key)!;
    const v = runSettings.values[key];
    return v !== undefined ? { value: v, source: 'run config' } : fromConfig(o, d.config);
  };
  const request: RunRequest = {
    ...(vProjects.length && { projects: vProjects }),
    ...(vTags.length && { tags: vTags }),
    ...(vFiles.length && { files: vFiles }),
    ...(vGrep && { grep: vGrep }),
    ...(Object.keys(overrides).length && { options: overrides }),
    ...(vDryRun && { dryRun: true }),
    ...(configName && { runConfig: configName }),
    ...(showEnv && envOverride && { environment: envOverride }),
    ...(hiddenEnv && { environment: hiddenEnv }),
    ...(showEnv && fileVars?.length && { fileEnv: fileVars }),
    ...(showEnv && envFile && envFile !== PICKED && { envFile }),
    ...(vTestData.length && { testData: vTestData.map(({ key, value, enabled }) => ({ key, value, enabled })) }),
  };
  // With picked tests, the run is those tests (in the chosen projects): files, tags and the title filter do not apply.
  const sent: RunRequest = pick
    ? {
        ...Object.fromEntries(Object.entries(request).filter(([k]) => !['files', 'tags', 'grep'].includes(k))),
        ...(pick.testIds?.length && { testIds: pick.testIds }),
        ...(pick.failedFrom && { failedFrom: pick.failedFrom }),
      }
    : request;
  const pickLabel = pick
    ? pick.failedFrom
      ? `the failed tests of run ${pick.failedFrom.replace(/^run-/, '')}`
      : `the ${pick.testIds?.length ?? 0} selected test${pick.testIds?.length === 1 ? '' : 's'}`
    : '';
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
    } else if (was && environment.trim() === was) {
      setEnvironment(current?.value ?? '');
    }
  };
  /** Another run config: its defaults replace the dialog's choices. */
  const chooseConfig = (name: string) => {
    const rs = configs?.configs.find((c) => c.name === name)?.settings;
    if (!rs) return;
    setConfigName(name);
    setRunSettings(rs);
    const start = defaultsOf(rs, d);
    apply(start);
    setEnvironment(start.environment ?? current?.value ?? '');
    setRestored(false);
    setGeneration((g) => g + 1);
  };
  const reset = () => {
    forgetRun(dir);
    const start = defaultsOf(runSettings, d);
    apply(start);
    setEnvironment(start.environment ?? current?.value ?? '');
    setRestored(false);
    setGeneration((g) => g + 1);
  };

  const invalid = matching <= 0 || (showEnv && envInvalid) || (showData && dataEdit !== null) || Object.keys(optErrors).length > 0;
  const dataOn = testData.filter((r) => r.enabled).length;
  const ticked = fileVars?.filter((v) => v.include).length ?? 0;
  const envSummary = [
    envFile === '' ? 'no .env variables' : envFile === PICKED ? (fileVars?.length ? `${ticked} picked variables` : 'project default') : `${envFile} · ${ticked} variables`,
    envTrimmed ? `platform ${envTrimmed}` : undefined,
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
            {pick ? (
              <span className="text-ink-2">
                Runs <span className="font-medium text-ink">{pickLabel}</span>
              </span>
            ) : matching < 0 ? (
              <span style={{ color: 'var(--st-failed)' }}>Title filter is not a valid regular expression</span>
            ) : (
              <>
                <span className="font-semibold text-ink">{matching}</span>
                <span className="text-ink-2">of {d.tests.length} tests match</span>
              </>
            )}
          </span>
          <Button variant="ghost" onClick={reset} title="Go back to the run config's defaults and forget the last run's choices">
            <RotateCcw size={14} /> Reset
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="default"
            disabled={busy || invalid}
            title={dataEdit ? 'Save or cancel the test data row you are editing first' : undefined}
            onClick={async () => {
              setBusy(true);
              const ok = await c.start(sent);
              setBusy(false);
              if (ok) {
                saveRun(dir, request);
                onClose();
              }
            }}
          >
            <Play size={14} /> {vDryRun ? 'Dry run' : 'Run'}{' '}
            {pick ? (pick.failedFrom ? 'failed' : (pick.testIds?.length ?? '')) : matching > 0 ? matching : ''} tests
          </Button>
        </>
      }
    >
      <div className="space-y-5 pt-1 text-ink">
        {pick && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
            <span>
              Only <span className="font-medium text-ink">{pickLabel}</span>: projects and options below apply; files, tags and the title
              filter do not.
            </span>
            <button type="button" className="font-medium text-accent-ink hover:underline" onClick={() => setPick(undefined)}>
              Use the filters instead
            </button>
          </div>
        )}
        {restored && (
          <div className="flex items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
            <HistoryIcon size={13} className="shrink-0" />
            Your last run's settings are filled in.
            <button type="button" className="ml-auto font-medium text-ink underline-offset-2 hover:underline" onClick={reset}>
              Reset to defaults
            </button>
          </div>
        )}

        {configs && configs.configs.length > 0 && (
          <label className="block">
            <span className={label}>Run config</span>
            <Select
              label="Run config"
              value={configName}
              onChange={chooseConfig}
              options={configs.configs.map((x) => ({ value: x.name, label: x.name === configs.active ? `${x.name} (active)` : x.name }))}
              className="w-full font-mono"
            />
            <span className="mt-1 block text-xs text-ink-2">
              {runSettings.description ? `${runSettings.description} ` : ''}Choosing one fills the dialog with its defaults. Edit them in{' '}
              <a href="#/runsettings" onClick={onClose} className="text-accent-ink hover:underline">
                Explorer Project → Run configs
              </a>
              .
            </span>
          </label>
        )}

        {['projects', 'tags', 'files', 'grep'].some((k) => shown.has(k)) && (
        <Section title="Tests">
          {shown.has('projects') && (
            <Checks
              label="Projects"
              options={d.projects.map((p) => ({ value: p.name, label: p.name, hint: p.browser }))}
              value={projects}
              onChange={setProjects}
            />
          )}
          {/* Picked tests (Run failed, Run selected) replace these filters: shown greyed and not editable. */}
          <fieldset
            disabled={!!pick}
            className={cn('space-y-3', pick && 'opacity-50')}
            title={pick ? 'Not used while the run keeps its picked tests: Use the filters instead, above' : undefined}
          >
            {shown.has('tags') && d.tags.length > 0 && (
              <Checks label="Tags" options={d.tags.map((t) => ({ value: t, label: t }))} value={tags} onChange={setTags} />
            )}
            {shown.has('files') && (
              <Checks
                label="Files"
                searchable
                options={d.files.map((f) => ({ value: f, label: f.split('/').pop() ?? f, hint: f }))}
                value={files}
                onChange={setFiles}
              />
            )}
            {shown.has('grep') && (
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
            )}
          </fieldset>
        </Section>
        )}

        {(shownOptions.length > 0 || shown.has('dryRun')) && (
          <Section title="Options">
            {shownOptions.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {shownOptions.map((o) => (
                  <label key={o.key} className="block min-w-0" title={o.help}>
                    <span className={cn(label, 'truncate')}>{o.label}</span>
                    <OptionInput
                      option={o}
                      text={optTexts[o.key] ?? ''}
                      onChange={(t) => setOptTexts((cur) => ({ ...cur, [o.key]: t }))}
                      inherited={inherited(o.key)}
                      error={optErrors[o.key]}
                    />
                    {optErrors[o.key] && (
                      <span className="mt-1 block text-xs" style={{ color: 'var(--st-failed)' }}>
                        {optErrors[o.key]}
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
            {shown.has('dryRun') && (
              <label className="flex items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={dryRun}
                  onChange={(e) => setDryRun(e.target.checked)}
                  className="mt-0.5 size-4 accent-[var(--accent)]"
                />
                <span>
                  <span className="font-medium text-ink">Dry run</span>
                  <span className="block text-xs text-ink-2">
                    List the matching tests without running them (<code className="font-mono">--list</code>): no browser opens, every
                    test shows as Not run.
                  </span>
                </span>
              </label>
            )}
            <p className="text-xs text-ink-2">
              Fields start with the{' '}
              <a href="#/runsettings" onClick={onClose} className="text-accent-ink hover:underline">
                run config's
              </a>{' '}
              defaults; an empty field uses the default there, or the config. Choose there which options this dialog shows. Stop waits {settings.stopGraceSeconds} s before
              killing the runner.
            </p>
          </Section>
        )}

        {showEnv && (
        <Fold title="Environment" summary={envSummary} defaultOpen={!!envFile && envFile !== PICKED}>
          <AppPlatform value={envTrimmed} onChange={setEnvironment} current={current} override={envOverride} />
          {(envFileNames.length > 0 || (envFile && envFile !== PICKED)) && (
            <label className="block">
              <span className={label}>.env file</span>
              <Select
                label=".env file for this run"
                value={envFile}
                onChange={chooseEnvFile}
                options={[
                  { value: '', label: 'None: the project loads its own' },
                  { value: PICKED, label: 'Variables picked on the Environment tab' },
                  ...[...new Set([...envFileNames, ...(envFile && envFile !== PICKED ? [envFile] : [])])].map((f) => ({ value: f, label: f })),
                ]}
                className="w-full font-mono"
              />
              <span className="mt-1 block text-xs text-ink-2">
                {envFile === ''
                  ? 'No variables from .env files are set for this run; the project loads its own as usual.'
                  : envFile === PICKED
                    ? 'The run gets the variables ticked below, as enabled on the Environment tab.'
                    : `The run gets the variables of ${envFile} ticked below${envOf(envFile) ? `, and the environment ${envOf(envFile)}` : ''}.`}
              </span>
            </label>
          )}
          {fileVars && fileVars.length > 0 && (
            <FileVariables
              vars={fileVars}
              setVars={setFileVars}
              file={envFile && envFile !== PICKED ? envFile : undefined}
            />
          )}
        </Fold>
        )}

        {showData && (
        <Fold
          title="Test data"
          summary={testData.length ? `${dataOn} of ${testData.length} on` : 'none'}
          defaultOpen={testData.length > 0}
        >
          <TestData rows={testData} setRows={setTestData} edit={dataEdit} setEdit={setDataEdit} />
        </Fold>
        )}

        {shown.has('command') && (
          <Fold title="Command" summary="the same run from a terminal">
            <RunCommand request={sent} ready={(!showEnv || fileVars !== null) && !invalid} />
          </Fold>
        )}
      </div>
    </Dialog>
  );
}

/** The terminal command for the current choices, with a Copy button (also in the confirmation before a run starts). */
export function RunCommand({ request, ready }: { request: RunRequest; ready: boolean }) {
  const key = JSON.stringify(request);
  const [cmd, setCmd] = useState<RunCommandInfo | null>(null);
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
      {ready && !error && cmd && cmd.dashboardOnly.length > 0 && (
        <p className="mt-1 text-xs text-ink-2">
          Runs from the dashboard only (a terminal run does not get them): {cmd.dashboardOnly.join(' · ')}.
        </p>
      )}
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
  file,
}: {
  vars: FileVar[];
  setVars: (v: FileVar[]) => void;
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
            <span className="ml-auto font-mono text-[11px] text-ink-2">{v.file}</span>
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-ink-2">
        Unticked variables are left empty for this run.
        {file ? '' : ' Choose which variables are listed on the Environment tab.'}
      </p>
    </fieldset>
  );
}

export interface DataRow extends TestDataRow {
  id: number;
}

/** The row being edited (or added: `id` not in the list yet), with its unsaved key and value. */
export interface DataEdit {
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
export function TestData({
  rows,
  setRows,
  edit,
  setEdit,
  title = 'Test data for this run',
}: {
  title?: string;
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
        {title}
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

/** The app platform the run targets: sets ENVIRONMENT and TEST_ENV. */
function AppPlatform({
  value,
  onChange,
  current,
  override,
}: {
  value: string;
  onChange: (v: string) => void;
  current: EnvironmentInfo | null;
  override: string;
}) {
  const now = current?.value;
  const where = current?.source ? `${current.variable} in the ${current.source}` : undefined;
  // The usual platforms, plus the current value or one set by a .env.<name> file.
  const values = [...new Set([...PLATFORMS, ...(now ? [now] : []), ...(value ? [value] : [])])];
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-ink-2">Environment</span>
      <Select
        label="Environment"
        value={value}
        onChange={onChange}
        options={[
          ...(now ? [] : [{ value: '', label: current === null ? 'Reading the current value…' : 'Not set: the project decides' }]),
          ...values.map((v) => ({ value: v, label: v === now ? `${v} (current)` : v })),
        ]}
        className="w-full font-mono"
      />
      <span className="mt-1 block text-xs text-ink-2" aria-live="polite">
        {override
          ? `This run targets ${override} instead of ${now ? `${now} (${where})` : "the project's default"}. Sets ENVIRONMENT and TEST_ENV.`
          : now
            ? `Current platform from ${where}. Sets ENVIRONMENT and TEST_ENV.`
            : (current?.unshown ?? 'Sets ENVIRONMENT and TEST_ENV for this run.')}
      </span>
    </label>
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
