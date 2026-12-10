import { ArrowUp, Check, Folder, FolderOpen, FolderSearch, GitFork, House, LoaderCircle, Wrench } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';
import type { FolderListing, RecentProject } from '../../shared/api';
import { getRecentProjects, listFolder, openProject } from '../lib/api';
import { ControlContext } from '../lib/control';
import { cn } from '../lib/format';
import { GitHubProject } from './GitHubProject';
import { NewProject, ProjectSetup } from './ProjectSetup';
import { Badge, Button, Card, CardHeader, Input, Segmented } from './ui';

/**
 * The project folder the dashboard works on: type a path, pick a recent
 * project, or browse to a folder with a Playwright config.
 */
/** onOpened: called once a project was opened (the first-start screen). */
export function ProjectPicker({ onOpened }: { onOpened?: () => void } = {}) {
  // Also shown before the dashboard has a project, outside ControlContext.
  const c = useContext(ControlContext);
  const project = c?.status?.project;
  const [dir, setDir] = useState(project?.dir ?? '');
  const [config, setConfig] = useState('');
  const [configs, setConfigs] = useState<string[]>([]);
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [browseError, setBrowseError] = useState<string>();
  const [error, setError] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [source, setSource] = useState<'local' | 'github' | 'new'>('local');
  const [setupDir, setSetupDir] = useState<string>();

  // Follow the current project (also after another tab switched it).
  useEffect(() => {
    if (!project) return;
    setDir(project.dir);
    setConfig(project.configFile.split('/').pop() ?? '');
    setError(undefined);
    getRecentProjects()
      .then(setRecent)
      .catch(() => undefined);
  }, [project?.dir, project?.configFile]);

  useEffect(() => {
    if (project) return;
    getRecentProjects()
      .then(setRecent)
      .catch(() => undefined);
  }, [project]);

  // Config files of the typed folder (shown when there is more than one).
  useEffect(() => {
    const path = dir.trim();
    if (!path) return setConfigs([]);
    let alive = true;
    const t = setTimeout(() => {
      listFolder(path)
        .then((l) => alive && setConfigs(l.configs))
        .catch(() => alive && setConfigs([]));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [dir]);

  const browse = (path?: string) => {
    setBrowseError(undefined);
    listFolder(path)
      .then(setListing)
      .catch((e: Error) => setBrowseError(e.message));
  };

  const currentConfig = project?.configFile.split('/').pop();
  // What the server would pick by itself: playwright.config.*, else the first.
  const chosenConfig = configs.includes(config)
    ? config
    : (configs.find((f) => /^playwright\.config\./.test(f)) ?? configs[0]);
  const unchanged = !!project && dir.trim() === project.dir && (!chosenConfig || chosenConfig === currentConfig);
  const blocked = c?.busy ? 'Stop the run in progress before switching projects.' : undefined;

  /** cfg undefined: the server picks the folder's own playwright.config.*. */
  const open = async (path: string, cfg: string | undefined) => {
    setOpening(true);
    setError(undefined);
    try {
      await openProject({ dir: path, ...(cfg && { config: cfg }) });
      setBrowsing(false);
      onOpened?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOpening(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Project"
        subtitle="The Playwright project the dashboard runs. Its runs and history are kept separately per project."
      />
      <div className="px-4 pb-3">
        <Segmented<'local' | 'github' | 'new'>
          label="Where the project is"
          value={source}
          onChange={setSource}
          options={[
            { value: 'local', label: 'Local folder' },
            { value: 'github', label: 'GitHub repository' },
            { value: 'new', label: 'New project' },
          ]}
        />
      </div>
      {source === 'github' ? (
        <div className="px-4 pb-4">
          <GitHubProject onOpened={onOpened} blocked={blocked} />
        </div>
      ) : source === 'new' ? (
        <div className="px-4 pb-4">
          <NewProject
            blocked={blocked}
            onOpen={async (newDir) => {
              await openProject({ dir: newDir });
              onOpened?.();
            }}
          />
        </div>
      ) : (
        <div className="space-y-3 px-4 pb-4">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void open(dir.trim(), configs.length > 1 ? chosenConfig : undefined);
            }}
          >
            <div>
              <label htmlFor="pwm-project-dir" className="mb-1.5 block text-xs font-medium text-ink-2">
                Project folder (holds playwright.config.*)
              </label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="pwm-project-dir"
                  list="pwm-recent-projects"
                  value={dir}
                  onChange={(e) => setDir(e.target.value)}
                  placeholder="/path/to/your/playwright/project"
                  spellCheck={false}
                  autoComplete="off"
                  className="min-w-0 flex-1 font-mono"
                />
                <datalist id="pwm-recent-projects">
                  {recent.map((r) => (
                    <option key={r.dir} value={r.dir}>
                      {r.name}
                    </option>
                  ))}
                </datalist>
                <Button
                  type="button"
                  onClick={() => {
                    const next = !browsing;
                    setBrowsing(next);
                    if (next) browse(dir.trim() || undefined);
                  }}
                  aria-expanded={browsing}
                >
                  <FolderSearch size={14} /> Browse…
                </Button>
                <Button type="submit" variant="default" disabled={!dir.trim() || unchanged || opening || !!blocked} title={blocked}>
                  {opening ? <LoaderCircle size={14} className="animate-spin" /> : <FolderOpen size={14} />} Open project
                </Button>
              </div>
            </div>

            {configs.length > 1 && (
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-ink-2">Config file</span>
                <select
                  value={chosenConfig}
                  onChange={(e) => setConfig(e.target.value)}
                  className="h-8 rounded-md border border-line bg-surface px-2 font-mono text-sm text-ink"
                >
                  {configs.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </form>

          {(error || blocked) && (
            <p role="alert" className="text-xs" style={{ color: error ? 'var(--st-failed)' : undefined }}>
              {error ?? blocked}
            </p>
          )}
          {/* A folder that cannot open yet: Playwright (or the whole node_modules) is not installed. */}
          {error && /is not installed|Playwright CLI not found/.test(error) && setupDir !== dir.trim() && (
            <Button type="button" onClick={() => setSetupDir(dir.trim())}>
              <Wrench size={14} /> Set up this folder
            </Button>
          )}
          {setupDir && setupDir === dir.trim() && (
            <div className="rounded-md border border-line p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Wrench size={14} /> Set up {setupDir}
                <button type="button" className="ml-auto text-xs font-normal text-ink-2 hover:text-ink" onClick={() => setSetupDir(undefined)}>
                  Close
                </button>
              </div>
              <ProjectSetup
                dir={setupDir}
                onChanged={(s) => {
                  // Open it as soon as Playwright is installed.
                  if (s.playwright && s.config) void open(setupDir, configs.length > 1 ? chosenConfig : undefined);
                }}
              />
            </div>
          )}

          {browsing && (
            <FolderBrowser
              listing={listing}
              error={browseError}
              onNavigate={browse}
              onPick={(path) => {
                setDir(path);
                void open(path, undefined);
              }}
              disabled={!!blocked || opening}
            />
          )}

          {project && (
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 border-t border-line pt-3 text-sm">
              <dt className="text-ink-2">Current project</dt>
              <dd className="font-medium text-ink">{project.name}</dd>
              <dt className="text-ink-2">Folder</dt>
              <dd className="font-mono text-xs break-all text-ink">{project.dir}</dd>
              <dt className="text-ink-2">Config</dt>
              <dd className="font-mono text-xs text-ink">{currentConfig}</dd>
              <dt className="text-ink-2">Playwright</dt>
              <dd className="text-ink">{project.playwrightVersion}</dd>
            </dl>
          )}

          {recent.filter((r) => r.dir !== project?.dir).length > 0 && (
            <div className="border-t border-line pt-3">
              <div className="mb-1.5 text-xs font-medium text-ink-2">Recent projects</div>
              <ul className="flex flex-wrap gap-1.5">
                {recent
                  .filter((r) => r.dir !== project?.dir)
                  .slice(0, 8)
                  .map((r) => (
                    <li key={r.dir}>
                      <button
                        type="button"
                        disabled={!!blocked || opening}
                        onClick={() => void open(r.dir, r.configFile.split('/').pop())}
                        title={r.remote ? `${r.dir}\nGitHub: ${r.remote.owner}/${r.remote.repo} (${r.remote.branch})` : r.dir}
                        className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-ink-2 hover:text-ink disabled:opacity-50"
                      >
                        {r.remote && <GitFork size={11} aria-label="from GitHub" />}
                        {r.name}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function FolderBrowser({
  listing,
  error,
  onNavigate,
  onPick,
  disabled,
}: {
  listing: FolderListing | null;
  error?: string;
  onNavigate: (path?: string) => void;
  onPick: (path: string) => void;
  disabled: boolean;
}) {
  const row = 'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-2';
  return (
    <div className="overflow-hidden rounded-md border border-line">
      <div className="flex items-center gap-2 border-b border-line bg-surface-2 px-3 py-2">
        <button type="button" onClick={() => onNavigate()} className="rounded p-1 text-ink-2 hover:text-ink" aria-label="Home folder">
          <House size={14} />
        </button>
        <button
          type="button"
          onClick={() => listing?.parent && onNavigate(listing.parent)}
          disabled={!listing?.parent}
          className="rounded p-1 text-ink-2 hover:text-ink disabled:opacity-40"
          aria-label="Up one folder"
        >
          <ArrowUp size={14} />
        </button>
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink" title={listing?.path}>
          {listing?.path ?? 'Loading…'}
        </span>
        {listing && listing.configs.length > 0 && (
          <Button size="sm" variant="default" disabled={disabled} onClick={() => onPick(listing.path)}>
            <Check size={13} /> Use this folder
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert" className="px-3 py-3 text-xs" style={{ color: 'var(--st-failed)' }}>
          {error}
        </p>
      ) : (
        <ul className="max-h-72 overflow-y-auto py-1" aria-label="Folders">
          {listing?.outsideHome ? (
            <li className="px-3 py-2 text-xs text-ink-2">Sub-folders are listed inside your home folder only.</li>
          ) : (
            listing?.folders.length === 0 && <li className="px-3 py-2 text-xs text-ink-2">No folders here.</li>
          )}
          {listing?.folders.map((f) => (
            <li key={f.path} className="flex items-center">
              <button type="button" className={cn(row, 'flex-1')} onClick={() => onNavigate(f.path)}>
                <Folder size={14} className={f.hasConfig ? 'text-accent' : 'text-ink-3'} />
                <span className="truncate">{f.name}</span>
                {f.hasConfig && <Badge>Playwright</Badge>}
              </button>
              {f.hasConfig && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPick(f.path)}
                  className="mr-2 rounded-md border border-line px-2 py-0.5 text-xs text-ink-2 hover:text-ink disabled:opacity-50"
                >
                  Open
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-line px-3 py-1.5 text-[11px] text-ink-2">
        Folders inside your home folder. Folders with a Playwright config come first. For other places, type the path.
      </p>
    </div>
  );
}
