/**
 * Explorer Project: the project folder as a tree on the left, files open in tabs in
 * Monaco (the editor of VS Code) on the right. Edit, then Save (Cmd/Ctrl+S).
 *
 * Open files, unsaved edits, expanded folders and the sidebar width live in this
 * module, so they survive switching to another page and back. A save is refused
 * when the file changed on disk since it was opened; the page then offers to
 * overwrite it or load the disk's version.
 */
import {
  ChevronDown,
  ChevronRight,
  File,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Image,
  RefreshCw,
  Save,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { ApiError, listFiles, readFile, saveFile, type FileEntry } from '../lib/api';
import { cn } from '../lib/format';
import { Button, Dialog, Empty } from '../components/ui';
import { editorTheme, monaco } from './monaco';

interface Doc {
  path: string;
  /** Set for a file the editor does not open. */
  unsupported?: 'binary' | 'too-large';
  size: number;
  model?: monaco.editor.ITextModel;
  savedVersion: number;
  mtimeMs: number;
  view?: monaco.editor.ICodeEditorViewState | null;
  /** The file changed on disk since it was opened: Save was refused. */
  conflict?: boolean;
}

type Folder = FileEntry[] | { error: string } | 'loading';

/* ---------- module state: kept while the dashboard is open ---------- */

const store = {
  root: '',
  folders: new Map<string, Folder>(),
  expanded: new Set<string>(['']),
  docs: new Map<string, Doc>(),
  tabs: [] as string[],
  active: undefined as string | undefined,
  width: 260,
};
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

function useStore(): void {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    listeners.add(bump);
    return () => void listeners.delete(bump);
  }, []);
}

const dirty = (d: Doc | undefined) => !!d?.model && d.model.getAlternativeVersionId() !== d.savedVersion;
const anyDirty = () => [...store.docs.values()].some(dirty);

async function loadFolder(path: string): Promise<void> {
  if (!store.folders.has(path)) store.folders.set(path, 'loading');
  changed();
  try {
    const { root, entries } = await listFiles(path);
    if (store.root && root !== store.root) reset(); // another project was opened
    store.root = root;
    store.folders.set(path, entries);
  } catch (e) {
    store.folders.set(path, { error: e instanceof Error ? e.message : String(e) });
  }
  changed();
}

function reset(): void {
  for (const d of store.docs.values()) d.model?.dispose();
  store.docs.clear();
  store.tabs = [];
  store.active = undefined;
  store.folders.clear();
  store.expanded = new Set(['']);
}

async function openFile(path: string): Promise<void> {
  if (!store.docs.has(path)) {
    const f = await readFile(path);
    store.docs.set(path, {
      path,
      unsupported: f.unsupported,
      size: f.size,
      mtimeMs: f.mtimeMs,
      savedVersion: 0,
      model: f.content === undefined ? undefined : monaco.editor.createModel(f.content, undefined, monaco.Uri.file(`/${path}`)),
    });
    const d = store.docs.get(path)!;
    if (d.model) d.savedVersion = d.model.getAlternativeVersionId();
    d.model?.onDidChangeContent(changed);
  }
  if (!store.tabs.includes(path)) store.tabs.push(path);
  store.active = path;
  changed();
}

function closeTab(path: string): void {
  store.docs.get(path)?.model?.dispose();
  store.docs.delete(path);
  const i = store.tabs.indexOf(path);
  store.tabs = store.tabs.filter((p) => p !== path);
  if (store.active === path) store.active = store.tabs[Math.min(i, store.tabs.length - 1)];
  changed();
}

/** Saves a file; returns an error message, or undefined. */
async function save(path: string, overwrite = false): Promise<string | undefined> {
  const d = store.docs.get(path);
  if (!d?.model) return;
  const version = d.model.getAlternativeVersionId();
  try {
    const r = await saveFile(path, d.model.getValue(), d.mtimeMs, overwrite);
    d.mtimeMs = r.mtimeMs;
    d.size = r.size;
    d.savedVersion = version;
    d.conflict = false;
    changed();
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      d.conflict = true;
      changed();
      return;
    }
    return e instanceof Error ? e.message : String(e);
  }
}

/** Replaces the editor's text with the disk's version. */
async function reloadFromDisk(path: string): Promise<void> {
  const d = store.docs.get(path);
  if (!d?.model) return;
  const f = await readFile(path);
  if (f.content === undefined) return;
  d.model.setValue(f.content);
  d.mtimeMs = f.mtimeMs;
  d.size = f.size;
  d.savedVersion = d.model.getAlternativeVersionId();
  d.conflict = false;
  changed();
}

/* ---------- page ---------- */

export default function ProjectExplorerPage() {
  useStore();
  const [error, setError] = useState<string>();
  const [closing, setClosing] = useState<string>();
  // Fills the window below where the page starts (banners above it come and go).
  const frame = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const fit = () => {
      // Hidden (another tab is shown): measured again when it is shown.
      if (!frame.current || !frame.current.offsetParent) return;
      setHeight(Math.max(420, window.innerHeight - frame.current.getBoundingClientRect().top - 20));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(document.body);
    if (frame.current?.parentElement) ro.observe(frame.current.parentElement);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);

  useEffect(() => {
    // The root on every visit (the project may have changed); expanded folders again.
    void loadFolder('').then(() => [...store.expanded].filter((p) => p).forEach((p) => void loadFolder(p)));
  }, []);

  // Unsaved edits: the browser asks before the tab is closed or reloaded.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (anyDirty()) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const open = useCallback((path: string) => {
    setError(undefined);
    openFile(path).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const doSave = useCallback(async (path: string, overwrite = false) => {
    setError(await save(path, overwrite));
  }, []);

  const refresh = () => {
    store.folders.clear();
    void loadFolder('').then(() => [...store.expanded].filter((p) => p).forEach((p) => void loadFolder(p)));
  };

  const active = store.active ? store.docs.get(store.active) : undefined;
  const rootFolder = store.folders.get('');
  const rootName = store.root.split('/').filter(Boolean).at(-1) ?? 'Project';

  return (
    <div ref={frame} className="flex h-[calc(100vh-8.5rem)] min-h-[420px] overflow-hidden rounded-lg border border-line bg-surface" style={height ? { height } : undefined}>
      {/* folder tree */}
      <div className="flex shrink-0 flex-col border-r border-line" style={{ width: store.width }}>
        <div className="flex items-center gap-1 border-b border-line px-3 py-2">
          <span className="min-w-0 flex-1 truncate text-xs font-semibold tracking-wide text-ink-2 uppercase" title={store.root}>
            {rootName}
          </span>
          <button type="button" onClick={refresh} className="rounded p-1 text-ink-2 hover:bg-surface-2 hover:text-ink" title="Refresh" aria-label="Refresh the folder tree">
            <RefreshCw size={13} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-1 text-[13px]" role="tree" aria-label="Project files">
          {rootFolder === undefined || rootFolder === 'loading' ? (
            <p className="px-3 py-2 text-xs text-ink-2">Loading…</p>
          ) : 'error' in rootFolder ? (
            <p className="px-3 py-2 text-xs text-[color:var(--st-failed)]">{rootFolder.error}</p>
          ) : (
            <Tree entries={rootFolder} depth={0} onOpen={open} />
          )}
        </div>
      </div>
      <Splitter />

      {/* editor */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Tabs onClose={(p) => (dirty(store.docs.get(p)) ? setClosing(p) : closeTab(p))} />
        {active?.conflict && (
          <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm" style={{ background: 'color-mix(in srgb, var(--st-flaky) 12%, transparent)' }}>
            <TriangleAlert size={15} style={{ color: 'var(--st-flaky)' }} />
            <span className="mr-auto">This file changed on disk after you opened it.</span>
            <Button size="sm" onClick={() => void reloadFromDisk(active.path)}>
              Load the disk's version
            </Button>
            <Button size="sm" variant="danger" onClick={() => void doSave(active.path, true)}>
              Overwrite with mine
            </Button>
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-center gap-2 border-b border-line px-3 py-2 text-sm text-[color:var(--st-failed)]">
            <TriangleAlert size={15} /> <span className="mr-auto">{error}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setError(undefined)}>
              <X size={14} />
            </button>
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          {!active ? (
            <Empty>Choose a file on the left to open it.</Empty>
          ) : active.unsupported ? (
            <Empty>{active.unsupported === 'binary' ? 'This file is not text, so it is not opened here.' : 'This file is larger than 2 MB, so it is not opened here.'}</Empty>
          ) : null}
          <Editor doc={active?.model ? active : undefined} onSave={(p) => void doSave(p)} />
        </div>
        <StatusBar doc={active} onSave={(p) => void doSave(p)} />
      </div>

      <Dialog
        open={!!closing}
        onClose={() => setClosing(undefined)}
        title={`Save changes to ${closing?.split('/').at(-1)}?`}
        footer={
          <>
            <Button onClick={() => setClosing(undefined)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (closing) closeTab(closing);
                setClosing(undefined);
              }}
            >
              Don't save
            </Button>
            <Button
              variant="default"
              onClick={async () => {
                const p = closing!;
                setClosing(undefined);
                const err = await save(p);
                if (err) setError(err);
                else if (!store.docs.get(p)?.conflict) closeTab(p);
              }}
            >
              <Save size={14} /> Save
            </Button>
          </>
        }
      >
        <p>Your changes are lost if you close the file without saving.</p>
      </Dialog>
    </div>
  );
}

function Tree({ entries, depth, onOpen }: { entries: FileEntry[]; depth: number; onOpen: (path: string) => void }) {
  return (
    <ul role="group">
      {entries.map((e) => (
        <TreeItem key={e.path} entry={e} depth={depth} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function TreeItem({ entry, depth, onOpen }: { entry: FileEntry; depth: number; onOpen: (path: string) => void }) {
  const isDir = entry.type === 'dir';
  const open = isDir && store.expanded.has(entry.path);
  const children = isDir ? store.folders.get(entry.path) : undefined;
  const doc = store.docs.get(entry.path);
  const toggle = () => {
    if (!isDir) return onOpen(entry.path);
    if (open) store.expanded.delete(entry.path);
    else {
      store.expanded.add(entry.path);
      if (!store.folders.has(entry.path)) void loadFolder(entry.path);
    }
    changed();
  };
  return (
    <li role="treeitem" aria-expanded={isDir ? open : undefined} aria-selected={store.active === entry.path}>
      <button
        type="button"
        onClick={toggle}
        title={entry.path}
        className={cn(
          'flex w-full items-center gap-1 py-[3px] pr-2 text-left whitespace-nowrap hover:bg-surface-2',
          store.active === entry.path && 'bg-[color:var(--accent)]/10 text-ink',
          !isDir && store.active !== entry.path && 'text-ink-2',
        )}
        style={{ paddingLeft: 8 + depth * 14 }}
      >
        {isDir ? (open ? <ChevronDown size={13} className="shrink-0" /> : <ChevronRight size={13} className="shrink-0" />) : <span className="w-[13px] shrink-0" />}
        {isDir ? (
          open ? (
            <FolderOpen size={14} className="shrink-0 text-accent-ink" />
          ) : (
            <Folder size={14} className="shrink-0 text-accent-ink" />
          )
        ) : (
          <FileIcon name={entry.name} />
        )}
        <span className="truncate">{entry.name}</span>
        {dirty(doc) && <span className="ml-auto size-2 shrink-0 rounded-full bg-ink-2" aria-label="unsaved" />}
      </button>
      {open &&
        (children === undefined || children === 'loading' ? (
          <p className="py-[3px] text-xs text-ink-2" style={{ paddingLeft: 30 + depth * 14 }}>
            Loading…
          </p>
        ) : 'error' in children ? (
          <p className="py-[3px] text-xs text-[color:var(--st-failed)]" style={{ paddingLeft: 30 + depth * 14 }}>
            {children.error}
          </p>
        ) : children.length === 0 ? (
          <p className="py-[3px] text-xs text-ink-2 italic" style={{ paddingLeft: 30 + depth * 14 }}>
            empty
          </p>
        ) : (
          <Tree entries={children} depth={depth + 1} onOpen={onOpen} />
        ))}
    </li>
  );
}

function FileIcon({ name }: { name: string }) {
  const ext = name.includes('.') ? name.split('.').at(-1)!.toLowerCase() : '';
  const cls = 'shrink-0';
  if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts'].includes(ext)) return <FileCode2 size={14} className={cls} style={{ color: ext.startsWith('t') || ext === 'mts' || ext === 'cts' ? '#3178c6' : '#d4a017' }} />;
  if (ext === 'json') return <FileJson size={14} className={cls} style={{ color: '#b8860b' }} />;
  if (['md', 'txt', 'env', 'yml', 'yaml', 'csv'].includes(ext) || name.startsWith('.env')) return <FileText size={14} className={cls} />;
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico'].includes(ext)) return <Image size={14} className={cls} />;
  return <File size={14} className={cls} />;
}

function Tabs({ onClose }: { onClose: (path: string) => void }) {
  if (!store.tabs.length) return <div className="h-9 shrink-0 border-b border-line bg-surface-2/60" />;
  return (
    <div className="flex h-9 shrink-0 overflow-x-auto border-b border-line bg-surface-2/60" role="tablist" aria-label="Open files">
      {store.tabs.map((p) => {
        const d = store.docs.get(p);
        const on = store.active === p;
        const name = p.split('/').at(-1)!;
        return (
          <div
            key={p}
            role="tab"
            aria-selected={on}
            title={p}
            onClick={() => {
              store.active = p;
              changed();
            }}
            onAuxClick={(e) => e.button === 1 && onClose(p)}
            className={cn(
              'group flex shrink-0 cursor-pointer items-center gap-1.5 border-r border-line px-3 text-[13px]',
              on ? 'bg-surface text-ink shadow-[inset_0_2px_0_var(--accent)]' : 'text-ink-2 hover:bg-surface',
            )}
          >
            <FileIcon name={name} />
            <span className="whitespace-nowrap">{name}</span>
            <button
              type="button"
              aria-label={`Close ${name}`}
              onClick={(e) => {
                e.stopPropagation();
                onClose(p);
              }}
              className="ml-1 grid size-4 place-items-center rounded hover:bg-surface-2"
            >
              {dirty(d) ? <span className="size-2 rounded-full bg-ink-2 group-hover:hidden" /> : null}
              <X size={12} className={cn(dirty(d) ? 'hidden group-hover:block' : 'opacity-0 group-hover:opacity-100', on && !dirty(d) && 'opacity-100')} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** One Monaco editor; the open file's model is swapped in, with its scroll and cursor. */
function Editor({ doc, onSave }: { doc?: Doc; onSave: (path: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>(undefined);
  const current = useRef<Doc | undefined>(undefined);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;

  useEffect(() => {
    const e = monaco.editor.create(host.current!, {
      automaticLayout: true,
      theme: editorTheme(),
      fontSize: 13,
      minimap: { enabled: true },
      scrollBeyondLastLine: false,
      tabSize: 2,
      renderWhitespace: 'selection',
      smoothScrolling: true,
    });
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => current.current && saveRef.current(current.current.path));
    e.onDidChangeCursorPosition(changed);
    editor.current = e;
    // Follows the dashboard's light / dark theme.
    const watch = new MutationObserver(() => monaco.editor.setTheme(editorTheme()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      if (current.current) current.current.view = e.saveViewState();
      watch.disconnect();
      e.dispose();
    };
  }, []);

  useEffect(() => {
    const e = editor.current;
    if (!e) return;
    if (current.current && current.current !== doc) current.current.view = e.saveViewState();
    current.current = doc;
    e.setModel(doc?.model ?? null);
    if (doc?.view) e.restoreViewState(doc.view);
    if (doc) e.focus();
  }, [doc]);

  return <div ref={host} className={cn('absolute inset-0', !doc && 'invisible')} />;
}

function StatusBar({ doc, onSave }: { doc?: Doc; onSave: (path: string) => void }) {
  const editor = monaco.editor.getEditors()[0];
  const pos = doc?.model && editor?.getModel() === doc.model ? editor.getPosition() : null;
  const isDirty = dirty(doc);
  return (
    <div className="flex h-8 shrink-0 items-center gap-3 border-t border-line bg-surface-2/60 px-3 text-xs text-ink-2">
      {doc ? (
        <>
          <span className="min-w-0 truncate font-mono" title={doc.path}>
            {doc.path}
          </span>
          {doc.model && (
            <>
              <span className="ml-auto shrink-0 tabular">{pos ? `Ln ${pos.lineNumber}, Col ${pos.column}` : ''}</span>
              <span className="shrink-0">{doc.model.getLanguageId()}</span>
              <span className="shrink-0" aria-live="polite">
                {isDirty ? 'Unsaved' : 'Saved'}
              </span>
              <Button size="sm" variant={isDirty ? 'default' : 'ghost'} disabled={!isDirty} onClick={() => onSave(doc.path)} title="Save (Cmd/Ctrl+S)">
                <Save size={13} /> Save
              </Button>
            </>
          )}
        </>
      ) : (
        <span>Cmd/Ctrl+S saves the open file.</span>
      )}
    </div>
  );
}

/** Drag to resize the folder tree. */
function Splitter() {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the folder tree"
      className="w-1 shrink-0 cursor-col-resize hover:bg-[color:var(--accent)]/40"
      onPointerDown={(e) => {
        const startX = e.clientX;
        const startW = store.width;
        const move = (m: PointerEvent) => {
          store.width = Math.min(600, Math.max(160, startW + m.clientX - startX));
          changed();
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}
