/**
 * Run settings: the project's Playwright config values next to the defaults for
 * runs from the dashboard, and which options the Run tests dialog shows.
 */
import { Eye, EyeOff, RotateCcw, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ENVIRONMENT_NAME } from '../../shared/api';
import {
  DEFAULT_RUN_SETTINGS,
  DEFAULT_VISIBLE,
  DIALOG_ITEMS,
  OPTION_GROUPS,
  RUN_OPTIONS,
  showOption,
  type DialogDefaults,
  type RunOptionValues,
  type RunSettings,
} from '../../shared/run-settings';
import { Button, Card, CardHeader, Empty, Input, Select } from '../components/ui';
import { Checks, PLATFORMS, TestData, type DataEdit, type DataRow } from '../components/RunControls';
import { OptionInput, fromConfig, fromText, toText } from '../components/RunOptions';
import { getRunSettings, saveRunSettings } from '../lib/api';
import { useControl } from '../lib/control';
import { cn } from '../lib/format';

/** The dialog defaults as edited on this page. */
interface DialogForm {
  projects: string[];
  tags: string[];
  files: string[];
  grep: string;
  dryRun: boolean;
  environment: string;
  testData: DataRow[];
}

const formOf = (g: DialogDefaults = {}): DialogForm => ({
  projects: g.projects ?? [],
  tags: g.tags ?? [],
  files: g.files ?? [],
  grep: g.grep ?? '',
  dryRun: !!g.dryRun,
  environment: g.environment ?? '',
  testData: (g.testData ?? []).map((r, i) => ({ ...r, id: i + 1 })),
});

/** The form as saved: empty parts left out. */
const defaultsOfForm = (f: DialogForm): DialogDefaults => ({
  ...(f.projects.length && { projects: f.projects }),
  ...(f.tags.length && { tags: f.tags }),
  ...(f.files.length && { files: f.files }),
  ...(f.grep && { grep: f.grep }),
  ...(f.dryRun && { dryRun: true }),
  ...(f.environment && { environment: f.environment }),
  ...(f.testData.length && { testData: f.testData.map(({ key, value, enabled }) => ({ key, value, enabled })) }),
});

const textsOf = (values: RunOptionValues) => Object.fromEntries(RUN_OPTIONS.map((o) => [o.key, toText(values[o.key])]));

function ShowToggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`Show ${label} in the Run dialog`}
      onClick={() => onChange(!on)}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs',
        on ? 'border-[color:var(--accent)] text-accent-ink' : 'border-line text-ink-2 hover:text-ink',
      )}
    >
      {on ? <Eye size={13} /> : <EyeOff size={13} />}
      {on ? 'Shown' : 'Hidden'}
    </button>
  );
}

export function RunSettingsPage() {
  const control = useControl();
  const discovery = control.discovery;
  const config = discovery?.config;
  const [saved, setSaved] = useState<RunSettings | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [visible, setVisible] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<DialogForm>(formOf());
  const [dataEdit, setDataEdit] = useState<DataEdit | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const load = (s: RunSettings) => {
    setSaved(s);
    setTexts(textsOf(s.values));
    setVisible(new Set(s.visible));
    setForm(formOf(s.dialog));
    setDataEdit(null);
  };

  useEffect(() => {
    getRunSettings()
      .then(load)
      .catch((e: Error) => setError(e.message));
  }, []);

  const parsed = useMemo(() => {
    const values: RunOptionValues = {};
    const errors: Record<string, string> = {};
    for (const o of RUN_OPTIONS) {
      const r = fromText(o.key, texts[o.key] ?? '');
      if (r.error) errors[o.key] = r.error;
      else if (r.value !== undefined) values[o.key] = r.value;
    }
    return { values, errors };
  }, [texts]);

  if (error && !saved) return <Empty>Cannot read the run settings: {error}</Empty>;
  if (!saved) return <Empty>Reading the run settings…</Empty>;

  const dialog = defaultsOfForm(form);
  let grepError: string | undefined;
  try {
    if (form.grep) new RegExp(form.grep);
  } catch {
    grepError = 'Not a valid regular expression.';
  }
  const invalid = Object.keys(parsed.errors).length > 0 || !!grepError || dataEdit !== null;
  const next: RunSettings = { values: parsed.values, visible: [...visible], ...(Object.keys(dialog).length && { dialog }) };
  const dirty =
    JSON.stringify(Object.entries(next.values).sort()) !== JSON.stringify(Object.entries(saved.values).sort()) ||
    [...visible].sort().join() !== [...saved.visible].sort().join() ||
    JSON.stringify(dialog) !== JSON.stringify(defaultsOfForm(formOf(saved.dialog)));
  const overridden = Object.keys(parsed.values).length + Object.keys(dialog).length;
  const setF = <K extends keyof DialogForm>(key: K, value: DialogForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  // The usual platforms, plus a saved one that is not among them.
  const platforms = [...new Set([...PLATFORMS, ...(form.environment && ENVIRONMENT_NAME.test(form.environment) ? [form.environment] : [])])];
  const sectionDefault = (key: string) => {
    if (!discovery) return <span className="text-xs text-ink-2">…</span>;
    switch (key) {
      case 'projects':
        return (
          <Checks
            label="Projects"
            options={discovery.projects.map((p) => ({ value: p.name, label: p.name, hint: p.browser }))}
            value={form.projects}
            onChange={(v) => setF('projects', v)}
          />
        );
      case 'tags':
        return discovery.tags.length ? (
          <Checks label="Tags" options={discovery.tags.map((t) => ({ value: t, label: t }))} value={form.tags} onChange={(v) => setF('tags', v)} />
        ) : (
          <span className="text-xs text-ink-2">The project has no tags.</span>
        );
      case 'files':
        return (
          <Checks
            label="Files"
            searchable
            options={discovery.files.map((f) => ({ value: f, label: f.split('/').pop() ?? f, hint: f }))}
            value={form.files}
            onChange={(v) => setF('files', v)}
          />
        );
      case 'grep':
        return (
          <>
            <Input
              aria-label="Default title filter"
              value={form.grep}
              onChange={(e) => setF('grep', e.target.value)}
              maxLength={200}
              placeholder="Empty: every title. A regular expression, e.g. checkout|cart"
              aria-invalid={!!grepError || undefined}
              className={cn('w-full font-mono', grepError && 'border-[color:var(--st-failed)]')}
            />
            {grepError && (
              <p className="mt-1 text-xs" style={{ color: 'var(--st-failed)' }}>
                {grepError}
              </p>
            )}
          </>
        );
      case 'dryRun':
        return (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.dryRun}
              onChange={(e) => setF('dryRun', e.target.checked)}
              className="size-4 accent-[var(--accent)]"
            />
            Start with Dry run ticked
          </label>
        );
      case 'environment':
        return (
          <Select
            label="Default run app platform"
            value={form.environment}
            onChange={(v) => setF('environment', v)}
            options={[{ value: '', label: "The project's current platform" }, ...platforms.map((p) => ({ value: p, label: p }))]}
            className="w-full font-mono"
          />
        );
      case 'testData':
        return (
          <TestData
            title="Default test data"
            rows={form.testData}
            setRows={(update) => setForm((f) => ({ ...f, testData: update(f.testData) }))}
            edit={dataEdit}
            setEdit={setDataEdit}
          />
        );
      default:
        return <span className="text-xs text-ink-2">No default: it follows the other choices.</span>;
    }
  };
  const show = (key: string, on: boolean) =>
    setVisible((cur) => {
      const n = new Set(cur);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      load(await saveRunSettings(next));
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex flex-wrap items-center gap-2 border-b border-line bg-page/95 px-5 py-3 backdrop-blur">
        <p className="mr-auto max-w-3xl text-xs text-ink-2">
          Defaults for every run started from the dashboard (Start all, Run failed, Run selected and the Run tests dialog). An empty
          field uses the project's Playwright config. The Run tests dialog shows the options and sections marked <b>Shown</b>, filled
          with these values, and can change them for one run.
        </p>
        {error && (
          <span className="text-xs" style={{ color: 'var(--st-failed)' }} role="alert">
            {error}
          </span>
        )}
        <Button
          variant="ghost"
          onClick={() => {
            setTexts(textsOf({}));
            setVisible(new Set(DEFAULT_VISIBLE));
            setForm(formOf());
            setDataEdit(null);
          }}
          disabled={!overridden && dataEdit === null && [...visible].sort().join() === [...DEFAULT_RUN_SETTINGS.visible].sort().join()}
          title="Clear every default (use the config) and show the usual dialog options"
        >
          <RotateCcw size={14} /> Reset to config
        </Button>
        <Button onClick={() => load(saved)} disabled={!dirty || busy}>
          Discard
        </Button>
        <Button
          variant="default"
          onClick={() => void save()}
          disabled={!dirty || invalid || busy}
          title={dataEdit ? 'Save or cancel the test data row you are editing first' : undefined}
        >
          <Save size={14} /> {done ? 'Saved' : 'Save'}
        </Button>
      </div>

      {OPTION_GROUPS.map((group) => (
        <Card key={group} className="overflow-hidden">
          <CardHeader title={group} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] table-fixed text-sm">
              <thead className="border-y border-line bg-surface-2/60 text-left text-[11px] tracking-wide text-ink-2 uppercase">
                <tr>
                  <th className="w-[32%] px-4 py-2 font-medium">Option</th>
                  <th className="w-[20%] px-3 py-2 font-medium">Playwright config</th>
                  <th className="px-3 py-2 font-medium">Default for dashboard runs</th>
                  <th className="w-28 px-4 py-2 font-medium">Run dialog</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {RUN_OPTIONS.filter((o) => o.group === group).map((o) => {
                  const cfg = fromConfig(o, config);
                  const err = parsed.errors[o.key];
                  return (
                    <tr key={o.key} className="align-top">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-ink">{o.label}</div>
                        <div className="text-xs text-ink-2">{o.help}</div>
                      </td>
                      <td className="truncate px-3 py-2.5 pt-3.5 font-mono text-xs text-ink-2">
                        {config ? (cfg.value === undefined ? <span className="font-sans italic">Playwright default</span> : showOption(o.key, cfg.value)) : '…'}
                      </td>
                      <td className="px-3 py-2">
                        <OptionInput
                          option={o}
                          text={texts[o.key] ?? ''}
                          onChange={(t) => setTexts((cur) => ({ ...cur, [o.key]: t }))}
                          inherited={cfg}
                          error={err}
                        />
                        {err && (
                          <p className="mt-1 text-xs" style={{ color: 'var(--st-failed)' }}>
                            {err}
                          </p>
                        )}
                        {!err && o.apply !== 'cli' && texts[o.key] && (
                          <p className="mt-1 text-[11px] text-ink-2">Dashboard runs only: a terminal run does not get it.</p>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <ShowToggle on={visible.has(o.key)} onChange={(on) => show(o.key, on)} label={o.label} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ))}

      <Card className="overflow-hidden">
        <CardHeader
          title="Run dialog sections"
          subtitle="What the Run tests dialog starts with, and whether it shows each section. A hidden section uses its default."
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] table-fixed text-sm">
            <thead className="border-y border-line bg-surface-2/60 text-left text-[11px] tracking-wide text-ink-2 uppercase">
              <tr>
                <th className="w-[32%] px-4 py-2 font-medium">Section</th>
                <th className="px-3 py-2 font-medium">Default in the Run dialog</th>
                <th className="w-28 px-4 py-2 font-medium">Run dialog</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {DIALOG_ITEMS.map((item) => (
                <tr key={item.key} className="align-top">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-ink">{item.label}</div>
                    <div className="text-xs text-ink-2">{item.help}</div>
                  </td>
                  <td className="min-w-0 px-3 py-2.5">{sectionDefault(item.key)}</td>
                  <td className="px-4 py-2">
                    <ShowToggle on={visible.has(item.key)} onChange={(on) => show(item.key, on)} label={item.label} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
