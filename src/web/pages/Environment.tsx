import { Check, CircleX, Eye, EyeOff, FilePlus2, FolderOpen, LoaderCircle, Pencil, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ENV_KEY } from '../../shared/api';
import { cn } from '../lib/format';
import { Button, Card, CopyButton, Input, Th } from '../components/ui';
import {
  createEnvFile,
  deleteEnvFile,
  deleteEnvVar,
  getEnvFile,
  getEnvFolders,
  getEnvValue,
  setEnvFolder,
  setEnvRun,
  setEnvVar,
  type EnvFileView,
  type EnvFolders,
} from '../lib/api';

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
            onChange={(e) => setEditing({ ...editing, key: e.target.value.toUpperCase() })}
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
  const [changeAsked, setChangeAsked] = useState(0);
  const [folderPanel, setFolderPanel] = useState(false);
  const [view, setView] = useState<EnvFileView>();
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();
  // Rows for new variables: each click of Add variable opens one more; each is added or cancelled on its own.
  const [drafts, setDrafts] = useState<{ id: number; key: string; value: string; adding?: boolean }[]>([]);
  const nextDraft = useRef(1);
  const openDraft = () => setDrafts((d) => [...d, { id: nextDraft.current++, key: '', value: '' }]);
  const changeDraft = (id: number, change: Partial<{ key: string; value: string; adding: boolean }>) =>
    setDrafts((d) => d.map((x) => (x.id === id ? { ...x, ...change } : x)));
  const closeDraft = (id: number) => setDrafts((d) => d.filter((x) => x.id !== id));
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

  const add = async (id: number, key: string, value: string) => {
    changeDraft(id, { adding: true });
    setError(undefined);
    try {
      onSaved(await setEnvVar({ file, key, value, create: true }), `Added ${key} to ${file}.`);
      closeDraft(id);
    } catch (e) {
      setError((e as Error).message);
      changeDraft(id, { adding: false });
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

  /** Why a new row's key cannot be added yet, or undefined. */
  const draftProblem = (id: number, key: string) =>
    keyError(key) ??
    (view.entries.some((e) => e.key === key)
      ? 'Already in the table: edit it there'
      : drafts.some((x) => x.id !== id && x.key.trim() === key && key)
        ? 'Also in another new row'
        : undefined);
  const unsafe = view.git && (view.git.tracked || !view.git.ignored);

  const fullPath = `${view.dir}/${view.file}`;
  return (
    <div className="max-w-4xl space-y-4">
      <Card>
        {/* The file: its full path, then the folder and file controls. */}
        {/* The title on the left; the path row and the file row in one column, so they start at the same place. */}
        <div className="flex items-start gap-2 border-b border-line px-4 py-3">
          {/* The title, and under it Add variable, level with the file row. */}
          <div className="shrink-0 space-y-3">
            <div className="flex h-8 items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">Environment variables</h2>
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2 tabular">{view.entries.length}</span>
            </div>
            <div className="flex h-8 items-center">
              <Button size="sm" variant="accent" onClick={openDraft} title={`Add a variable to ${file}: each click opens one more row`}>
                <Plus size={13} /> Add variable
              </Button>
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex items-center gap-2">
              {/* Read-only: looks like a disabled field. The start is cut when too long, so the file name stays visible. */}
              <div
                className="flex h-8 min-w-0 flex-1 cursor-default items-center gap-2 rounded-md border border-line bg-surface-2 px-2.5 text-ink-3 select-all"
                title={fullPath}
                aria-label="File path"
                aria-disabled="true"
              >
                <code className="min-w-0 flex-1 truncate text-left font-mono text-xs" dir="rtl">
                  <bdi>{fullPath}</bdi>
                </code>
                {!view.exists && <span className="shrink-0 text-[11px] italic">not created yet</span>}
              </div>
              {!folderPanel && (
                <Button size="sm" variant="ghost" onClick={() => setChangeAsked((n) => n + 1)} title="Change the folder of the .env files">
                  <FolderOpen size={13} /> Change
                </Button>
              )}
              <CopyButton text={fullPath} label="Copy" />
            </div>
            <FileBar
              changeAsked={changeAsked}
              onFolderPanel={setFolderPanel}
              view={view}
              file={file}
              setFile={setFile}
              onView={(v, note) => {
                setFile(v.file);
                onSaved(v, note);
              }}
              onError={setError}
            />
          </div>
        </div>

        <div className="space-y-3 p-4">
          {unsafe && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md px-3 py-1.5 text-xs"
              style={{ background: 'color-mix(in srgb, var(--st-flaky) 14%, transparent)' }}
            >
              <ShieldAlert size={14} className="shrink-0" style={{ color: 'var(--st-flaky)' }} />
              {view.git?.tracked ? `${view.file} is tracked by git: saved values end up in commits.` : `${view.file} is not in .gitignore: saved values could be committed.`}
            </div>
          )}

          {/* New variables: one row per click of Add variable, each added or cancelled on its own. */}
          {drafts.map((d) => {
            const key = d.key.trim();
            const problem = draftProblem(d.id, key);
            return (
              <form
                key={d.id}
                className="flex flex-wrap items-start gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (key && !problem && !d.adding) void add(d.id, key, d.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') closeDraft(d.id);
                }}
              >
                <div className="w-full sm:w-64">
                  <Input
                    value={d.key}
                    onChange={(e) => changeDraft(d.id, { key: e.target.value.toUpperCase() })}
                    placeholder="NEW_VARIABLE"
                    aria-label="New variable name"
                    autoFocus
                    spellCheck={false}
                    autoComplete="off"
                    className="w-full font-mono"
                  />
                  {key && problem && (
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--st-failed)' }}>
                      {problem}
                    </p>
                  )}
                </div>
                <SecretInput value={d.value} onChange={(v) => changeDraft(d.id, { value: v })} label="New variable value" />
                <Button type="submit" size="sm" variant="accent" className="h-8 px-3" disabled={!key || !!problem || d.adding}>
                  {d.adding ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />} Add
                </Button>
                <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => closeDraft(d.id)}>
                  Cancel
                </Button>
              </form>
            );
          })}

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
                  <Th className="w-32">
                    <span title="On: listed in the Run dialog, where a run can leave it out. Off: not listed; the project still loads it from its .env.">
                      Run dialog
                    </span>
                  </Th>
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
              <p className="px-4 py-6 text-center text-sm text-ink-2">{view.exists ? 'No variables yet.' : 'Add a variable to create this file.'}</p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

/** The .env file shown and its folder: pick, create or delete a file, change the folder. */
function FileBar({
  changeAsked,
  onFolderPanel,
  view,
  file,
  setFile,
  onView,
  onError,
}: {
  /** Counts the Change button's clicks (the button sits in the path row): each opens the folder panel. */
  changeAsked: number;
  onFolderPanel: (open: boolean) => void;
  view: EnvFileView;
  file: string;
  setFile: (f: string) => void;
  onView: (v: EnvFileView, note: string) => void;
  onError: (e: string | undefined) => void;
}) {
  const [folders, setFolders] = useState<EnvFolders>();
  const [folderDraft, setFolderDraft] = useState<string>();
  const [newName, setNewName] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setConfirmDelete(false), [file]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    onError(undefined);
    try {
      await fn();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openFolders = () =>
    act(async () => {
      const f = await getEnvFolders();
      setFolders(f);
      setFolderDraft(f.dir);
      setNewName(undefined);
    });
  const useFolder = (folder: string) =>
    act(async () => {
      const v = await setEnvFolder(folder);
      setFolderDraft(undefined);
      onView(v, `Folder: ${v.dir}`);
    });
  useEffect(() => {
    if (changeAsked > 0) void openFolders();
    // openFolders is remade each render; only a new click should open the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeAsked]);
  const panelOpen = folderDraft !== undefined;
  useEffect(() => onFolderPanel(panelOpen), [panelOpen, onFolderPanel]);
  const fullName = `.env${newName ? `.${newName}` : ''}`;
  const nameOk = /^\.env(\.[A-Za-z0-9_.-]{1,40})?$/.test(fullName);
  const taken = view.files.includes(fullName) && (fullName !== '.env' || view.exists);
  const create = () =>
    act(async () => {
      const v = await createEnvFile(fullName);
      setNewName(undefined);
      onView(v, `Created ${fullName}.`);
    });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={file}
          onChange={(e) => setFile(e.target.value)}
          aria-label=".env file"
          // Locked while its deletion is confirmed.
          disabled={confirmDelete}
          className="h-8 rounded-md border border-line bg-surface px-2 font-mono text-sm text-ink disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-3"
        >
          {view.files.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>

        {newName !== undefined ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (newName && nameOk && !taken) void create();
            }}
          >
            <span className="font-mono text-sm text-ink-2">.env.</span>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value.replace(/^\.?env\.?/, ''))}
              placeholder="staging"
              aria-label="New .env file name"
              spellCheck={false}
              autoFocus
              className="h-8 w-36 font-mono"
            />
            <Button type="submit" size="sm" className="h-8" disabled={busy || !newName || !nameOk || taken}>
              Create
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setNewName(undefined)}>
              Cancel
            </Button>
            {newName && (taken || !nameOk) && (
              <span className="text-[11px]" style={{ color: 'var(--st-failed)' }}>
                {taken ? 'Already exists' : 'Letters, digits, . - _'}
              </span>
            )}
          </form>
        ) : confirmDelete ? (
          <span className="flex items-center gap-1.5 text-xs">
            <span>
              Delete{' '}
              <code
                aria-disabled="true"
                className="cursor-default rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-ink-3"
              >
                {file}
              </code>
              {view.entries.length ? ` (${view.entries.length} variable${view.entries.length === 1 ? '' : 's'})` : ''}?
            </span>
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const v = await deleteEnvFile(file);
                  setConfirmDelete(false);
                  onView(v, `Deleted ${file}.`);
                })
              }
            >
              Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </span>
        ) : (
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setNewName('')} title="Create a .env file in this folder">
              <FilePlus2 size={13} /> New
            </Button>
            <Button size="sm" variant="ghost" disabled={busy || !view.exists} onClick={() => setConfirmDelete(true)} title={view.exists ? `Delete ${file}` : `${file} does not exist`}>
              <Trash2 size={13} /> Delete
            </Button>
          </>
        )}
      </div>

      {folderDraft !== undefined && folders && (
        <div className="space-y-2 rounded-md bg-surface-2/60 p-2">
          <form
            className="flex flex-wrap gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void useFolder(folderDraft);
            }}
          >
            <Input
              value={folderDraft}
              onChange={(e) => setFolderDraft(e.target.value)}
              placeholder={`A folder inside ${folders.boundary}`}
              aria-label="Env folder"
              title={`Full path, or relative to ${folders.projectDir}. Must be inside ${folders.boundary}.`}
              spellCheck={false}
              autoFocus
              className="h-8 min-w-0 flex-1 font-mono text-xs"
            />
            <Button type="submit" size="sm" className="h-8" disabled={busy}>
              Use
            </Button>
            <Button type="button" size="sm" className="h-8" disabled={busy} onClick={() => void useFolder('')}>
              Project folder
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setFolderDraft(undefined)}>
              Cancel
            </Button>
          </form>
          {folders.suggestions.length > 0 && (
            <ul className="max-h-40 overflow-auto">
              {folders.suggestions.map((f) => {
                const dir = f.folder ? `${folders.projectDir}/${f.folder}` : folders.projectDir;
                return (
                  <li key={f.folder}>
                    <button
                      type="button"
                      onClick={() => void useFolder(f.folder)}
                      title={dir}
                      className={cn(
                        'flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-surface',
                        f.folder === folders.folder && 'bg-surface font-medium',
                      )}
                    >
                      <FolderOpen size={13} className="shrink-0 text-accent-ink" />
                      <code className="min-w-0 truncate font-mono">{normalize(dir)}</code>
                      <span className="ml-auto shrink-0 font-mono text-ink-2">{f.files.join(' ')}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** /a/b/../c as /a/c, for showing a folder's full path. */
function normalize(p: string): string {
  const out: string[] = [];
  for (const part of p.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && (part || !out.length)) out.push(part);
  }
  return out.join('/') || '/';
}
