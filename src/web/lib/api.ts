import type { AboutInfo, BrowserSession, ClonedRepo, Discovery, EnvironmentInfo, FolderListing, GitHubAuth, NoProjectStatus, OpenProjectRequest, RecentProject, RemoteJob, RepoInfo, RunListItem, RunMeta, RunRequest, ServerStatus, SetupCommand, SetupJob, SetupStatus, TerminalInfo } from '../../shared/api';
import type { MonitorEvent } from '../../shared/events';
import type { Decision, SignoffProfile, SignoffRecord, SignoffSummary } from '../../shared/signoff';
import type { RunConfigList, RunSettings } from '../../shared/run-settings';
import type { OtpResult, OtpSettings, PhoneStatus } from '../../shared/otp';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function json<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T;
  let message = `${res.status} ${res.statusText}`;
  try {
    message = ((await res.json()) as { error?: string }).error ?? message;
  } catch {
    // not JSON
  }
  throw new ApiError(message, res.status);
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

/** Stored runs of the current project, and which project that is. */
export async function listRuns(): Promise<{ project: string; runs: RunListItem[] }> {
  return json<{ project: string; runs: RunListItem[] }>(await fetch('/api/runs'));
}

export async function getRun(runId: string): Promise<RunMeta> {
  return json<RunMeta>(await fetch(`/api/runs/${encodeURIComponent(runId)}`));
}

export async function fetchEvents(runId: string): Promise<MonitorEvent[]> {
  const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/events`);
  if (!res.ok) throw new ApiError(`events of ${runId}: ${res.status}`, res.status);
  const events: MonitorEvent[] = [];
  for (const line of (await res.text()).split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as MonitorEvent);
    } catch {
      // half-written last line
    }
  }
  return events;
}

export async function fetchLog(runId: string): Promise<string> {
  const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/log`);
  return res.ok ? res.text() : '';
}

export async function getDiscovery(): Promise<Discovery> {
  return json<Discovery>(await fetch('/api/discovery'));
}

export async function refreshDiscovery(): Promise<Discovery> {
  return json<Discovery>(await post('/api/discovery/refresh', {}));
}

export async function startRun(request: RunRequest): Promise<RunMeta> {
  return json<RunMeta>(await post('/api/runs', request));
}

export async function stopRun(graceSeconds: number): Promise<RunMeta> {
  return json<RunMeta>(await post('/api/runs/current/stop', { graceSeconds }));
}

export function artifactUrl(runId: string, path: string): string {
  return `/api/artifact?run=${encodeURIComponent(runId)}&path=${encodeURIComponent(path)}`;
}

export function reportUrl(runId: string): string {
  return `/api/runs/${encodeURIComponent(runId)}/report/index.html`;
}

export async function getEnvironment(): Promise<EnvironmentInfo> {
  return json<EnvironmentInfo>(await fetch('/api/environment'));
}

export async function getRecentProjects(): Promise<RecentProject[]> {
  return (await json<{ projects: RecentProject[] }>(await fetch('/api/projects/recent'))).projects;
}

export async function listFolder(path?: string): Promise<FolderListing> {
  return json<FolderListing>(await fetch(`/api/folders${path ? `?path=${encodeURIComponent(path)}` : ''}`));
}

export async function openProject(request: OpenProjectRequest): Promise<ServerStatus> {
  return json<ServerStatus>(await post('/api/project', request));
}

/* ---------- go-live sign-off ---------- */

/** Status, or { noProject } before a project was chosen. */
export async function getServerState(): Promise<ServerStatus | NoProjectStatus> {
  return json<ServerStatus | NoProjectStatus>(await fetch('/api/status'));
}

export async function getStatus(): Promise<ServerStatus> {
  return json<ServerStatus>(await fetch('/api/status'));
}

export async function getSignoffProfile(): Promise<SignoffProfile> {
  return json<SignoffProfile>(await fetch('/api/signoff/profile'));
}

export async function saveSignoffProfile(profile: SignoffProfile): Promise<SignoffProfile> {
  return json<SignoffProfile>(
    await fetch('/api/signoff/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) }),
  );
}

/** The run's sign-off, or null when it has none. */
/** Every run's sign-off (runs not signed off are left out). */
export async function listSignoffs(): Promise<SignoffSummary[]> {
  return json<SignoffSummary[]>(await fetch('/api/signoffs', { cache: 'no-store' }));
}

export async function getSignoff(runId: string): Promise<SignoffRecord | null> {
  return json<SignoffRecord | null>(await fetch(`/api/runs/${encodeURIComponent(runId)}/signoff`));
}

export interface SignoffInput {
  decision: Decision;
  conditions: string;
  notes: string;
  profile: SignoffProfile;
}

export async function saveSignoff(runId: string, input: SignoffInput): Promise<SignoffRecord> {
  return json<SignoffRecord>(await post(`/api/runs/${encodeURIComponent(runId)}/signoff`, input));
}

/** Asks the server for the PDF and saves it as a download. */
export async function downloadSignoffPdf(runId: string): Promise<void> {
  const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/signoff/pdf`);
  if (!res.ok) await json(res);
  const blob = await res.blob();
  const name = /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `signoff-${runId}.pdf`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The printable report of a run; `print` opens the browser's print dialog. */
export function printUrl(runId: string, print = false): string {
  return `./${print ? '?print=1' : ''}#/print/${encodeURIComponent(runId)}`;
}

/** Stops the dashboard server; returns how to start it again. */
/** force: even while a command runs in the Terminal page (stopping ends it). */
export async function stopServer(force = false): Promise<{ startCommand: string; runKeepsGoing: boolean }> {
  return json<{ startCommand: string; runKeepsGoing: boolean }>(await post('/api/server/stop', { force }));
}

/** The dashboard's version and where it runs. */
export async function getAbout(): Promise<AboutInfo> {
  return json<AboutInfo>(await fetch('/api/about', { cache: 'no-store' }));
}

/** Playwright browsers running on this computer. */
export async function listBrowsers(): Promise<BrowserSession[]> {
  return json<BrowserSession[]>(await fetch('/api/browsers'));
}

/** Closes browsers not in use by the run in progress (pid and start time identify each). */
export async function closeBrowsers(browsers: { pid: number; started: string }[]): Promise<number[]> {
  return (await json<{ closed: number[] }>(await post('/api/browsers/close', { browsers }))).closed;
}

/** Restarts the dashboard server; returns the old server's pid. */
/** force: even while a command runs in the Terminal page (restarting ends it). */
export async function restartServer(force = false): Promise<{ pid: number; startCommand: string }> {
  return json<{ pid: number; startCommand: string }>(await post('/api/server/restart', { force }));
}

/** The command running in the Terminal page's shell, or null. */
export async function getTerminalBusy(): Promise<{ command: string } | null> {
  try {
    return (await json<{ busy: { command: string } | null }>(await fetch('/api/terminal/busy', { cache: 'no-store' }))).busy;
  } catch {
    return null; // an older server, or no project: nothing to guard
  }
}

/** The server process that answers, or null while none does. */
export async function serverProcess(): Promise<{ pid: number; startedAt: number } | null> {
  try {
    const res = await fetch('/api/server', { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    return res.ok ? ((await res.json()) as { pid: number; startedAt: number }) : null;
  } catch {
    return null;
  }
}

/* ---------- projects from GitHub ---------- */

export async function getGitHubAuth(): Promise<GitHubAuth> {
  return json<GitHubAuth>(await fetch('/api/remote/auth'));
}

export async function connectGitHubToken(token: string): Promise<GitHubAuth> {
  return json<GitHubAuth>(await post('/api/remote/auth/token', { token }));
}

export async function connectGitHubCli(): Promise<GitHubAuth> {
  return json<GitHubAuth>(await post('/api/remote/auth/gh', {}));
}

export async function disconnectGitHub(): Promise<GitHubAuth> {
  return json<GitHubAuth>(await post('/api/remote/auth/disconnect', {}));
}

export async function setCloneRoot(dir: string): Promise<GitHubAuth> {
  return json<GitHubAuth>(await post('/api/remote/clone-root', { dir }));
}

export async function inspectRepo(url: string): Promise<RepoInfo> {
  return json<RepoInfo>(await post('/api/remote/inspect', { url }));
}

export async function cloneRepo(body: { owner: string; repo: string; branch: string; dest: string }): Promise<RemoteJob> {
  return json<RemoteJob>(await post('/api/remote/clone', body));
}

export async function installRepo(body: { dir: string; configDir: string; ignoreScripts: boolean }): Promise<RemoteJob> {
  return json<RemoteJob>(await post('/api/remote/install', body));
}

export async function getRemoteJob(id: string): Promise<RemoteJob> {
  return json<RemoteJob>(await fetch(`/api/remote/jobs/${encodeURIComponent(id)}`));
}

export async function cancelRemoteJob(id: string): Promise<void> {
  await json(await post(`/api/remote/jobs/${encodeURIComponent(id)}/cancel`, {}));
}

export async function listClones(): Promise<ClonedRepo[]> {
  return json<ClonedRepo[]>(await fetch('/api/remote/clones'));
}

/* ---------- the project's .env files ---------- */

export interface EnvFileView {
  dir: string;
  /** The env folder relative to the project folder ('' when it is the project folder). */
  folder: string;
  file: string;
  exists: boolean;
  files: string[];
  git: { ignored: boolean; tracked: boolean } | null;
  /** run: shown in the Run dialog; null: cannot be. */
  entries: { key: string; length: number; blocked?: string; run: boolean | null }[];
}

export interface EnvFolders {
  folder: string;
  dir: string;
  projectDir: string;
  /** The env folder must be inside this folder (the project's repository). */
  boundary: string;
  suggestions: { folder: string; files: string[] }[];
}

export async function getEnvFolders(): Promise<EnvFolders> {
  return json<EnvFolders>(await fetch('/api/env/folders', { cache: 'no-store' }));
}

/** Chooses the folder of the .env files (relative to the project folder, or absolute; '' = the project folder). */
export async function setEnvFolder(folder: string): Promise<EnvFileView> {
  return json<EnvFileView>(await post('/api/env/folder', { folder }));
}

export async function createEnvFile(file: string): Promise<EnvFileView> {
  return json<EnvFileView>(await post('/api/env/file-create', { file }));
}

export async function deleteEnvFile(file: string): Promise<EnvFileView> {
  return json<EnvFileView>(await post('/api/env/file-delete', { file }));
}

export async function getEnvFile(file: string): Promise<EnvFileView> {
  return json<EnvFileView>(await fetch(`/api/env?file=${encodeURIComponent(file)}`, { cache: 'no-store' }));
}

/** One value, only when asked for (Reveal / Edit). */
export async function getEnvValue(file: string, key: string): Promise<{ value: string }> {
  return json<{ value: string }>(await fetch(`/api/env/value?file=${encodeURIComponent(file)}&key=${encodeURIComponent(key)}`, { cache: 'no-store' }));
}

export async function setEnvVar(body: { file: string; key: string; value: string; previousKey?: string; create?: boolean }): Promise<EnvFileView> {
  return json<EnvFileView>(await post('/api/env/set', body));
}

export async function deleteEnvVar(body: { file: string; key: string }): Promise<EnvFileView> {
  return json<EnvFileView>(await post('/api/env/delete', body));
}

/** Turns a variable's Run column (shown in the Run dialog) on or off. */
export async function setEnvRun(body: { file: string; key: string; run: boolean }): Promise<EnvFileView> {
  return json<EnvFileView>(await post('/api/env/run', body));
}

/** The .env variables the Run dialog offers (names only). */
export async function getEnvRunList(): Promise<{ file: string; key: string }[]> {
  return json<{ file: string; key: string }[]>(await fetch('/api/env/run-list', { cache: 'no-store' }));
}

/** The project's .env files (names only), for the Run dialog's .env file choice. */
export async function getEnvFileNames(): Promise<string[]> {
  return json<string[]>(await fetch('/api/env/files', { cache: 'no-store' }));
}

/** The terminal command for a Run dialog choice; reveal includes the masked values (for Copy). */
export interface RunCommandInfo {
  command: string;
  secrets: number;
  /** Options a terminal run does not get (set by the dashboard's wrapper config). */
  dashboardOnly: string[];
}

export async function getRunCommand(request: RunRequest, reveal = false): Promise<RunCommandInfo> {
  return json<RunCommandInfo>(await post('/api/runs/command', { request, reveal }));
}

/* ---------- run settings ---------- */

export async function getRunConfigs(): Promise<RunConfigList> {
  return json<RunConfigList>(await fetch('/api/run-configs', { cache: 'no-store' }));
}

const configUrl = (name: string) => `/api/run-configs/${encodeURIComponent(name)}`;
const send = (url: string, body?: unknown, method = 'POST') =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

/** Creates or replaces a run config. */
export async function saveRunConfig(name: string, settings: RunSettings): Promise<RunConfigList> {
  return json<RunConfigList>(await send(configUrl(name), settings, 'PUT'));
}

export async function deleteRunConfig(name: string): Promise<RunConfigList> {
  return json<RunConfigList>(await send(configUrl(name), undefined, 'DELETE'));
}

export async function renameRunConfig(name: string, to: string): Promise<RunConfigList> {
  return json<RunConfigList>(await send(`${configUrl(name)}/rename`, { to }));
}

/** Makes a run config the one Start all, Run failed, Run selected and the Run dialog use. */
export async function activateRunConfig(name: string): Promise<RunConfigList> {
  return json<RunConfigList>(await send(`${configUrl(name)}/activate`));
}

/* ---------- phone OTP ---------- */

export async function getPhoneStatus(): Promise<PhoneStatus> {
  return json<PhoneStatus>(await fetch('/api/phone', { cache: 'no-store' }));
}

export async function getOtpSettings(): Promise<OtpSettings> {
  return json<OtpSettings>(await fetch('/api/otp-settings', { cache: 'no-store' }));
}

export async function saveOtpSettings(settings: OtpSettings): Promise<OtpSettings> {
  return json<OtpSettings>(await send('/api/otp-settings', settings, 'PUT'));
}

/** Waits for the next OTP SMS with these settings; abort to stop waiting. */
export async function waitForOtp(settings: OtpSettings, signal: AbortSignal): Promise<OtpResult> {
  return json<OtpResult>(
    await fetch('/api/phone/wait-otp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings), signal }),
  );
}

/* ---------- terminal ---------- */

export async function getTerminal(): Promise<TerminalInfo> {
  return json<TerminalInfo>(await fetch('/api/terminal', { cache: 'no-store' }));
}

/** Ends the shell; the page then connects to a new one. */
export async function restartTerminal(): Promise<TerminalInfo> {
  return json<TerminalInfo>(await send('/api/terminal/restart', undefined));
}

/* ---------- project setup ---------- */

export async function getSetupStatus(dir?: string): Promise<SetupStatus> {
  return json<SetupStatus>(await fetch(`/api/setup/status${dir ? `?dir=${encodeURIComponent(dir)}` : ''}`, { cache: 'no-store' }));
}

/** The command a setup step runs (step: deps, browsers or create, with its options). */
export async function getSetupCommand(body: Record<string, unknown>): Promise<SetupCommand> {
  return json<SetupCommand>(await post('/api/setup/command', body));
}

export async function runSetup(body: Record<string, unknown>): Promise<SetupJob> {
  return json<SetupJob>(await post('/api/setup/run', body));
}

export async function getSetupJob(id: string): Promise<SetupJob> {
  return json<SetupJob>(await fetch(`/api/setup/jobs/${encodeURIComponent(id)}`, { cache: 'no-store' }));
}

export async function cancelSetupJob(id: string): Promise<void> {
  await json<unknown>(await post(`/api/setup/jobs/${encodeURIComponent(id)}/cancel`, {}));
}

/** The token for Live view's WebSocket. */
export async function getLiveViewToken(): Promise<string> {
  return (await json<{ token: string }>(await fetch('/api/live-view', { cache: 'no-store' }))).token;
}

/* ---------- Explorer Project ---------- */

export interface FileEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size?: number;
}

export interface FileContent {
  path: string;
  content?: string;
  unsupported?: 'binary' | 'too-large';
  size: number;
  mtimeMs: number;
}

/** A folder of the project (path relative to the project folder; '' is the folder itself). */
export async function listFiles(path: string): Promise<{ root: string; entries: FileEntry[] }> {
  return json<{ root: string; entries: FileEntry[] }>(await fetch(`/api/files?${new URLSearchParams({ path })}`, { cache: 'no-store' }));
}

export async function readFile(path: string): Promise<FileContent> {
  return json<FileContent>(await fetch(`/api/files/read?${new URLSearchParams({ path })}`, { cache: 'no-store' }));
}

/** Saves a file. Refused with 409 when it changed on disk since baseMtimeMs, unless overwrite. */
export async function saveFile(path: string, content: string, baseMtimeMs: number | undefined, overwrite = false): Promise<{ mtimeMs: number; size: number }> {
  return json<{ mtimeMs: number; size: number }>(await post('/api/files/save', { path, content, baseMtimeMs, overwrite }));
}
