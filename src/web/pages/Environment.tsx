import { Check, CircleX, Eye, EyeOff, LoaderCircle, Pencil, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ENV_KEY } from '../../shared/api';
import { Button, Card, CardHeader, Input, Th } from '../components/ui';
import { deleteEnvVar, getEnvFile, getEnvValue, setEnvRun, setEnvVar, type EnvFileView } from '../lib/api';

const MASK = '••••••••••';
const iconBtn =
  'inline-flex size-8 items-center justify-center rounded-md border border-line text-ink-2 hover:text-ink disabled:opacity-40';

function keyError(key: string): string | undefined {
  if (!key) return undefined;
  return ENV_KEY.test(key) ? undefined : 'Letters, digits and _, starting with a letter or _';
}

/** A value field with its own show / hide toggle. */
function SecretInput({
  value,
  onChange,
  label,
  autoFocus,
  onEnter,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  autoFocus?: boolean;
  onEnter?: () => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex min-w-0 flex-1 gap-1.5">
      <Input
        type={shown ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder="value"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
        className="min-w-0 flex-1 font-mono"
      />
      <button type="button" className={iconBtn} onClick={() => setShown((s) => !s)} aria-label={shown ? 'Hide value' : 'Show value'}>
        {shown ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

interface Row {
  key: string;
  length: number;
  blocked?: string;
  run: boolean | null;
}

/** On / off switch for the Run column. */
function RunToggle({
  row,
  file,
  onSaved,
  onError,
}: {
  row: Row;
  file: string;
  onSaved: (v: EnvFileView, note?: string) => void;
  onError: (m: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  if (row.run === null) {
    const why = row.blocked ? 'cannot be set for a run' : 'has its own row in the Run dialog';
    return (
      <span className="text-xs text-ink-2" title={`${row.key} ${why}`}>
        —
      </span>
    );
  }
  const on = row.run;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`Show ${row.key} in the Run dialog`}
      title={on ? 'Shown in the Run dialog' : 'Not shown in the Run dialog'}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          onSaved(
            await setEnvRun({ file, key: row.key, run: !on }),
            `${row.key} ${on ? 'is no longer shown' : 'is shown'} in the Run dialog.`,
          );
        } catch (e) {
          onError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
      className="inline-flex items-center gap-2 text-xs disabled:opacity-50"
    >
      <span
        className="relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors"
        style={{ background: on ? 'var(--accent)' : 'var(--border)' }}
      >
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
      <span className={on ? '' : 'text-ink-2'}>{on ? 'Enabled' : 'Disabled'}</span>
    </button>
  );
}

function VariableRow({
  row,
  file,
  onSaved,
  onError,
}: {
  row: Row;
  file: string;
  onSaved: (v: EnvFileView, note?: string) => void;
  onError: (m: string) => void;
}) {
  const [revealed, setRevealed] = useState<string>();
  const [editing, setEditing] = useState<{ key: string; value: string }>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Hide again when the file or the row changes.
  useEffect(() => {
    setRevealed(undefined);
    setEditing(undefined);
  }, [file, row.key, row.length]);

  const load = async () => (await getEnvValue(file, row.key)).value;
  const reveal = async () => {
    if (revealed !== undefined) return setRevealed(undefined);
    try {
      setRevealed(await load());
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const edit = async () => {
    try {
      setEditing({ key: row.key, value: revealed ?? (await load()) });
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      onSaved(await setEnvVar({ file, key: editing.key.trim(), value: editing.value, previousKey: row.key }));
      setEditing(undefined);
      setRevealed(undefined);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      timer.current = setTimeout(() => setConfirmDelete(false), 4000);
      return;
    }
    clearTimeout(timer.current);
    setBusy(true);
    try {
      onSaved(await deleteEnvVar({ file, key: row.key }));
    } catch (e) {
      onError((e as Error).message);
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  if (editing) {
    const err = keyError(editing.key.trim());
    return (
      <tr className="border-b border-line/60 bg-surface-2/60">
        <td className="px-3 py-2 align-top">
          <Input
            value={editing.key}
            onChange={(e) => setEditing({ ...editing, key: e.target.value })}
            aria-label="Name"
            spellCheck={false}
            className="w-full font-mono"
          />
          {err && (
            <p className="mt-1 text-[11px]" style={{ color: 'var(--st-failed)' }}>
              {err}
            </p>
          )}
        </td>
        <td className="px-3 py-2 align-top" colSpan={3}>
          <SecretInput
            value={editing.value}
            onChange={(v) => setEditing({ ...editing, value: v })}
            label={`Value of ${row.key}`}
            autoFocus
            onEnter={() => !err && void save()}
          />
        </td>
        <td className="px-3 py-2 text-right align-top whitespace-nowrap" colSpan={2}>
          <span className="inline-flex gap-1.5">
            <Button type="button" variant="default" disabled={busy || !editing.key.trim() || !!err} onClick={() => void save()}>
              {busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />} Save
            </Button>
            <Button type="button" onClick={() => setEditing(undefined)}>
              <X size={14} /> Cancel
            </Button>
          </span>
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-b border-line/60 last:border-0">
      <td className="px-3 py-2 font-mono text-sm font-medium break-all">
        {row.key}
        {row.blocked && <div className="font-sans text-[11px] font-normal text-ink-2">Read-only here: {row.blocked}</div>}
      </td>
      <td className="max-w-[28rem] px-3 py-2 font-mono text-sm break-all">
        {revealed !== undefined ? (
          revealed === '' ? (
            <span className="font-sans text-xs text-ink-2 italic">empty</span>
          ) : (
            <span className="whitespace-pre-wrap">{revealed}</span>
          )
        ) : row.length === 0 ? (
          <span className="font-sans text-xs text-ink-2 italic">empty</span>
        ) : (
          <span className="text-ink-2">{MASK}</span>
        )}
      </td>
      <td className="px-3 py-2 whitespace-nowrap">
        <RunToggle row={row} file={file} onSaved={onSaved} onError={onError} />
      </td>
      <td className="px-3 py-2">
        <button
          type="button"
          className={iconBtn}
          disabled={row.length === 0}
          onClick={() => void reveal()}
          aria-label={revealed !== undefined ? `Hide ${row.key}` : `Reveal ${row.key}`}
          title={revealed !== undefined ? 'Hide' : 'Reveal'}
        >
          {revealed !== undefined ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </td>
      <td className="px-3 py-2">
        <button
          type="button"
          className={iconBtn}
          disabled={!!row.blocked}
          onClick={() => void edit()}
          aria-label={`Edit ${row.key}`}
          title="Edit"
        >
          <Pencil size={14} />
        </button>
      </td>
      <td className="px-3 py-2 text-right">
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          aria-label={confirmDelete ? `Confirm delete ${row.key}` : `Delete ${row.key}`}
          title={confirmDelete ? 'Click again to delete' : 'Delete'}
          className={confirmDelete ? 'inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-white' : iconBtn}
          style={confirmDelete ? { background: 'var(--st-failed)' } : undefined}
        >
          <Trash2 size={14} />
          {confirmDelete && 'Delete?'}
        </button>
      </td>
    </tr>
  );
}

/** Environment variables of the project's .env file: add, reveal, edit, delete. */
export function Environment({ projectDir }: { projectDir?: string }) {
  const [file, setFile] = useState('.env');
  const [view, setView] = useState<EnvFileView>();
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState<string>();

  const load = useCallback(() => {
    setLoadError(undefined);
    getEnvFile(file)
      .then(setView)
      .catch((e: Error) => setLoadError(e.message));
  }, [file]);
  useEffect(load, [load, projectDir]);

  const onSaved = (v: EnvFileView, note?: string) => {
    setView(v);
    setError(undefined);
    setSaved(note ?? `Saved to ${v.file}.`);
    setTimeout(() => setSaved(undefined), 3000);
  };

  const add = async () => {
    setAdding(true);
    setError(undefined);
    try {
      onSaved(await setEnvVar({ file, key: newKey.trim(), value: newValue, create: true }), `Added ${newKey.trim()} to ${file}.`);
      setNewKey('');
      setNewValue('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
    }
  };

  if (loadError) {
    return (
      <Card>
        <div className="flex items-center gap-2 p-4 text-sm" role="alert">
          <CircleX size={16} style={{ color: 'var(--st-failed)' }} />
          <span className="flex-1">Cannot read the environment variables: {loadError}</span>
          <Button onClick={load}>Retry</Button>
        </div>
      </Card>
    );
  }
  if (!view) return <p className="text-sm text-ink-2">Loading…</p>;

  const newKeyError = keyError(newKey.trim());
  const exists = view.entries.some((e) => e.key === newKey.trim());
  const unsafe = view.git && (view.git.tracked || !view.git.ignored);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Card>
        <CardHeader
          title="Environment variables"
          subtitle={
            <>
              Stored in{' '}
              <code className="font-mono">
                {view.dir}/{view.file}
              </code>
              , which the project loads (process.loadEnvFile or dotenv). Runs from the dashboard and from a terminal both use it; values set
              in the Run dialog override them for one run.
            </>
          }
          action={
            view.files.length > 1 ? (
              <label className="flex items-center gap-2 text-xs text-ink-2">
                File
                <select
                  value={file}
                  onChange={(e) => setFile(e.target.value)}
                  className="h-8 rounded-md border border-line bg-surface px-2 font-mono text-sm text-ink"
                >
                  {view.files.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
            ) : undefined
          }
        />

        <div className="space-y-3 px-4 pb-4">
          {unsafe && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md px-3 py-2 text-sm"
              style={{ background: 'color-mix(in srgb, var(--st-flaky) 14%, transparent)' }}
            >
              <ShieldAlert size={16} className="mt-0.5 shrink-0" style={{ color: 'var(--st-flaky)' }} />
              <span>
                {view.git?.tracked
                  ? `${view.file} is tracked by git: values saved here end up in commits. Keep secrets out of it, or remove it from git and add it to .gitignore.`
                  : `${view.file} is not in .gitignore: values saved here could be committed. Add ${view.file} to .gitignore.`}
              </span>
            </div>
          )}

          {/* Add a new variable, above the table. */}
          <form
            className="rounded-md border border-line bg-surface-2/50 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newKeyError && !exists && newKey.trim()) void add();
            }}
          >
            <div className="mb-2 text-sm font-medium">Add new environment variable</div>
            <div className="flex flex-wrap items-start gap-2">
              <div className="w-full sm:w-64">
                <Input
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="NAME (e.g. BASE_URL)"
                  aria-label="New variable name"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full font-mono"
                />
                {(newKeyError || exists) && (
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--st-failed)' }}>
                    {newKeyError ?? 'Already in the table: edit it there'}
                  </p>
                )}
              </div>
              <SecretInput value={newValue} onChange={setNewValue} label="New variable value" />
              <Button type="submit" variant="default" disabled={!newKey.trim() || !!newKeyError || exists || adding}>
                {adding ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />} Add variable
              </Button>
            </div>
          </form>

          {error && (
            <div role="alert" className="flex items-start gap-2 text-sm" style={{ color: 'var(--st-failed)' }}>
              <CircleX size={15} className="mt-0.5 shrink-0" /> <span className="flex-1">{error}</span>
              <button onClick={() => setError(undefined)} aria-label="Dismiss" className="text-ink-2 hover:text-ink">
                <X size={14} />
              </button>
            </div>
          )}
          {saved && (
            <p role="status" className="text-xs" style={{ color: 'var(--st-passed)' }}>
              {saved}
            </p>
          )}

          <div className="overflow-x-auto rounded-md border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-surface-2 text-left">
                  <Th className="w-[30%]">Key</Th>
                  <Th>Value</Th>
                  <Th className="w-32">Run dialog</Th>
                  <Th className="w-16">Reveal</Th>
                  <Th className="w-16">Edit</Th>
                  <Th className="w-24 text-right">Delete</Th>
                </tr>
              </thead>
              <tbody>
                {view.entries.map((row) => (
                  <VariableRow key={row.key} row={row} file={view.file} onSaved={onSaved} onError={setError} />
                ))}
              </tbody>
            </table>
            {view.entries.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-ink-2">
                {view.exists ? `${view.file} has no variables yet.` : `There is no ${view.file} yet: adding a variable creates it.`}
              </p>
            )}
          </div>
          <p className="text-xs text-ink-2">
            {view.entries.length} variable{view.entries.length === 1 ? '' : 's'}. Comments and blank lines in the file are kept. Changes
            apply to the next run. Enabled variables are listed in the Run dialog, where each run can leave them out (they are then empty
            for that run); disabled ones are not listed, but the project still loads them from .env.
          </p>
        </div>
      </Card>
    </div>
  );
}
